import crypto from 'crypto';
import net from 'net';
import { sshPool } from '../ssh/sshPool';
import { shellQuote } from '../utils/sanitize';

const REMOTE_PMA_PORT = 18080;
const PMA_DIR = '/opt/stbpanel-pma';
const PMA_PID_FILE = `${PMA_DIR}/pma.pid`;

interface TunnelEntry {
  server: net.Server;
  localPort: number;
  deviceId: string;
}

const activeTunnels = new Map<string, TunnelEntry>();

export async function getPmaStatus(deviceId: string): Promise<{
  installed: boolean;
  pmaPath: string | null;
  remoteRunning: boolean;
  localPort: number | null;
  url: string | null;
}> {
  const cmd = [
    'PMA_PATH=""',
    'for d in /usr/share/phpmyadmin /var/www/phpmyadmin /var/www/html/phpmyadmin /var/www/pma /var/www/html/pma; do',
    '  if [ -f "$d/index.php" ]; then PMA_PATH="$d"; break; fi',
    'done',
    'echo "PMA_PATH:$PMA_PATH"',
    `if [ -f ${shellQuote(PMA_PID_FILE)} ] && [ ! -L ${shellQuote(`${PMA_DIR}/web/libraries/vendor_config.php`)} ] && grep -q ${shellQuote(`${PMA_DIR}/web/config.inc.php`)} ${shellQuote(`${PMA_DIR}/web/libraries/vendor_config.php`)} 2>/dev/null && kill -0 "$(cat ${shellQuote(PMA_PID_FILE)} 2>/dev/null)" 2>/dev/null; then`,
    '  echo "RUNNING:1"',
    'else',
    '  echo "RUNNING:0"',
    'fi',
  ].join('\n');

  const res = await sshPool.exec(deviceId, cmd, 12000);
  const pmaPath = (res.stdout.match(/PMA_PATH:([^\r\n]*)/)?.[1] || '').trim() || null;
  const remoteRunning = /RUNNING:1/.test(res.stdout);
  const existing = activeTunnels.get(deviceId);

  return {
    installed: Boolean(pmaPath),
    pmaPath,
    remoteRunning,
    localPort: existing ? existing.localPort : null,
    url: existing ? `http://127.0.0.1:${existing.localPort}/` : null,
  };
}

export async function installPmaOnStb(deviceId: string): Promise<{ ok: boolean; output: string }> {
  const cmd = [
    'set -e',
    'export DEBIAN_FRONTEND=noninteractive',
    'echo "phpmyadmin phpmyadmin/reconfigure-webserver multiselect" | debconf-set-selections 2>/dev/null || true',
    'echo "phpmyadmin phpmyadmin/dbconfig-install boolean false" | debconf-set-selections 2>/dev/null || true',
    'apt-get update -qq 2>&1',
    'apt-get install -y --no-install-recommends phpmyadmin 2>&1',
    'echo "INSTALL_OK"',
  ].join('\n');

  const res = await sshPool.exec(deviceId, cmd, 180000);
  return {
    ok: res.code === 0 && /INSTALL_OK/.test(res.stdout),
    output: `${res.stdout}\n${res.stderr}`.trim(),
  };
}

async function ensureRemotePmaServer(deviceId: string, pmaPath: string): Promise<void> {
  const secret = crypto.randomBytes(24).toString('hex');
  const configPhp = `<?php
declare(strict_types=1);
$cfg['blowfish_secret'] = '${secret}';
$cfg['TempDir'] = '${PMA_DIR}/tmp';
$i = 1;
$cfg['Servers'][$i]['auth_type'] = 'config';
$cfg['Servers'][$i]['host'] = 'localhost';
$cfg['Servers'][$i]['user'] = 'root';
$cfg['Servers'][$i]['password'] = '';
$cfg['Servers'][$i]['AllowNoPassword'] = true;
$cfg['Servers'][$i]['compress'] = false;
$cfg['SendErrorReports'] = 'never';
$cfg['ShowCreateDb'] = true;
$cfg['LoginCookieValidity'] = 86400;
`;

  const indexWrapperPhp = `<?php
declare(strict_types=1);
define('ROOT_PATH', '${PMA_DIR}/web/');
require '${pmaPath}/index.php';
`;

  const startCmd = [
    'set -e',
    `mkdir -p ${shellQuote(PMA_DIR)} ${shellQuote(`${PMA_DIR}/tmp`)} ${shellQuote(`${PMA_DIR}/web`)}`,
    `chmod 700 ${shellQuote(PMA_DIR)} ${shellQuote(`${PMA_DIR}/tmp`)}`,
    // Symlink all phpMyAdmin files into /opt/stbpanel-pma/web except config.inc.php, index.php, libraries
    `rm -rf ${shellQuote(`${PMA_DIR}/web`)}/*`,
    `for item in ${shellQuote(pmaPath)}/*; do`,
    '  base=$(basename "$item")',
    '  case "$base" in config.inc.php|index.php|libraries) continue;; esac',
    `  ln -sf "$item" ${shellQuote(`${PMA_DIR}/web`)}/"$base"`,
    'done',
    // Real libraries dir so vendor_config.php points to our loopback config.inc.php
    `mkdir -p ${shellQuote(`${PMA_DIR}/web/libraries`)}`,
    `for item in ${shellQuote(pmaPath)}/libraries/*; do`,
    '  base=$(basename "$item")',
    '  [ "$base" = "vendor_config.php" ] && continue',
    `  ln -sf "$item" ${shellQuote(`${PMA_DIR}/web/libraries`)}/"$base"`,
    'done',
    `sed -e "s|/etc/phpmyadmin/config.inc.php|${PMA_DIR}/web/config.inc.php|g" -e "s|/var/lib/phpmyadmin/tmp/|${PMA_DIR}/tmp/|g" ${shellQuote(pmaPath)}/libraries/vendor_config.php > ${shellQuote(`${PMA_DIR}/web/libraries/vendor_config.php`)}`,
    `cat <<'EOF' > ${shellQuote(`${PMA_DIR}/web/index.php`)}`,
    indexWrapperPhp.trimEnd(),
    'EOF',
    `cat <<'EOF' > ${shellQuote(`${PMA_DIR}/web/config.inc.php`)}`,
    configPhp.trimEnd(),
    'EOF',
    `chmod 600 ${shellQuote(`${PMA_DIR}/web/config.inc.php`)}`,
    // Stop previous loopback php -S if running
    `if [ -f ${shellQuote(PMA_PID_FILE)} ]; then kill "$(cat ${shellQuote(PMA_PID_FILE)} 2>/dev/null)" 2>/dev/null || true; sleep 0.3; fi`,
    // Start strictly on STB loopback 127.0.0.1:18080 (never exposed to LAN/Tailscale!)
    `nohup php -S 127.0.0.1:${REMOTE_PMA_PORT} -t ${shellQuote(`${PMA_DIR}/web`)} >/dev/null 2>&1 &`,
    `echo $! > ${shellQuote(PMA_PID_FILE)}`,
    'sleep 0.6',
    `kill -0 "$(cat ${shellQuote(PMA_PID_FILE)})" 2>/dev/null`,
    'echo "PMA_STARTED"',
  ].join('\n');

  const res = await sshPool.exec(deviceId, startCmd, 20000);
  if (res.code !== 0 || !/PMA_STARTED/.test(res.stdout)) {
    throw new Error(`Gagal menjalankan phpMyAdmin loopback di STB: ${res.stderr || res.stdout}`);
  }
}

async function ensureLocalTunnel(deviceId: string): Promise<number> {
  const existing = activeTunnels.get(deviceId);
  if (existing && existing.server.listening) {
    return existing.localPort;
  }

  return new Promise<number>((resolve, reject) => {
    const server = net.createServer((socket) => {
      sshPool
        .getClient(deviceId)
        .then((client) => {
          client.forwardOut(
            socket.remoteAddress || '127.0.0.1',
            socket.remotePort || 0,
            '127.0.0.1',
            REMOTE_PMA_PORT,
            (err, stream) => {
              if (err) {
                socket.destroy();
                return;
              }
              socket.pipe(stream).pipe(socket);
              socket.on('error', () => stream.destroy());
              stream.on('error', () => socket.destroy());
            }
          );
        })
        .catch(() => {
          socket.destroy();
        });
    });

    server.on('error', reject);
    // Listen strictly on local PC loopback 127.0.0.1 with ephemeral port
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close();
        reject(new Error('Gagal membuka port lokal untuk tunnel phpMyAdmin'));
        return;
      }
      activeTunnels.set(deviceId, { server, localPort: addr.port, deviceId });
      resolve(addr.port);
    });
  });
}

export async function openPmaSession(
  deviceId: string,
  dbName?: string
): Promise<{
  needsInstall?: boolean;
  url?: string;
  localPort?: number;
}> {
  const status = await getPmaStatus(deviceId);
  if (!status.installed || !status.pmaPath) {
    return { needsInstall: true };
  }

  if (!status.remoteRunning) {
    await ensureRemotePmaServer(deviceId, status.pmaPath);
  }

  const localPort = await ensureLocalTunnel(deviceId);
  const query = dbName
    ? `index.php?route=/database/structure&db=${encodeURIComponent(dbName)}`
    : '';
  return {
    needsInstall: false,
    localPort,
    url: `http://127.0.0.1:${localPort}/${query}`,
  };
}

export async function stopPmaSession(deviceId: string): Promise<void> {
  const existing = activeTunnels.get(deviceId);
  if (existing) {
    existing.server.close();
    activeTunnels.delete(deviceId);
  }
  await sshPool
    .exec(
      deviceId,
      `if [ -f ${shellQuote(PMA_PID_FILE)} ]; then kill "$(cat ${shellQuote(PMA_PID_FILE)} 2>/dev/null)" 2>/dev/null || true; rm -f ${shellQuote(PMA_PID_FILE)}; fi`,
      10000
    )
    .catch(() => undefined);
}
