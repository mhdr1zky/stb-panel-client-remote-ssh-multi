import { Router } from 'express';
import { getPluginDefinition, PLUGIN_REGISTRY } from '../plugins/registry';
import { sshPool } from '../ssh/sshPool';
import {
  defaultWebCasaOsConfig,
  pluginStore,
  sanitizeWebCasaOsConfig,
  type StackMode,
  type WebCasaOsConfig,
} from '../store/pluginStore';
import { assertValidMountPoint, shellQuote } from '../utils/sanitize';

const router = Router();

const PLUGIN_DIR = '/usr/local/lib/stbpanel-plugins/web-casaos';
const HELPER_PATH = `${PLUGIN_DIR}/switcher.sh`;
const CLI_PATH = '/usr/local/bin/switch-panel';
const CLI_BACKUP_PATH = '/usr/local/bin/switch-panel.orig.bak';
const PLUGIN_MARKER = '# STBPanel-Plugin: web-casaos';

function parseBool(v: string | undefined): boolean {
  return v?.trim() === '1' || v?.trim() === 'yes' || v?.trim() === 'true';
}

function parseKeyValues(block: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    map[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return map;
}

function extractSection(stdout: string, name: string): string {
  const lines = stdout.split(/\r?\n/);
  const marker = `===${name}===`;
  const start = lines.findIndex((l) => l.trim() === marker);
  if (start < 0) return '';
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^===[A-Z0-9_]+===$/.test(lines[i].trim())) break;
    out.push(lines[i]);
  }
  return out.join('\n').trim();
}

function computeActiveMode(
  webActive: boolean,
  casaosActive: boolean,
  dockerActive: boolean
): 'web' | 'casaos' | 'hybrid' | 'idle' {
  const casaOrDocker = casaosActive || dockerActive;
  if (webActive && casaOrDocker) return 'hybrid';
  if (webActive) return 'web';
  if (casaOrDocker) return 'casaos';
  return 'idle';
}

function normalizeSvcState(raw: string | undefined): string {
  const first = (raw || '').split(/\s+/)[0]?.trim();
  return first || 'inactive';
}

async function probeWebCasaOs(deviceId: string) {
  const cmd = [
    'svc_state() { systemctl is-active "$1" 2>/dev/null | head -n 1 || echo inactive; }',
    'echo "===HOST==="',
    'echo "os=$(. /etc/os-release 2>/dev/null && echo "${PRETTY_NAME:-Linux}" || echo Linux)"',
    'echo "arch=$(uname -m)"',
    'echo "memTotalKb=$(awk \'/MemTotal/{print $2}\' /proc/meminfo)"',
    'echo "memAvailKb=$(awk \'/MemAvailable/{print $2}\' /proc/meminfo)"',
    `echo "helper=$( [ -x ${shellQuote(HELPER_PATH)} ] && echo 1 || echo 0 )"`,
    `if [ -e ${shellQuote(CLI_PATH)} ] || [ -L ${shellQuote(CLI_PATH)} ]; then`,
    `  if grep -q ${shellQuote(PLUGIN_MARKER)} ${shellQuote(CLI_PATH)} 2>/dev/null; then`,
    '    echo "switchPanelKind=plugin"',
    '  else',
    '    echo "switchPanelKind=legacy"',
    '  fi',
    'else',
    '  echo "switchPanelKind=none"',
    'fi',
    `echo "cliBackupExists=$( [ -f ${shellQuote(CLI_BACKUP_PATH)} ] && echo 1 || echo 0 )"`,
    'echo "dockerInstalled=$( command -v docker >/dev/null 2>&1 && echo 1 || echo 0 )"',
    'echo "casaosInstalled=$( (command -v casaos >/dev/null 2>&1 || [ -f /etc/casaos/gateway.ini ]) && echo 1 || echo 0 )"',
    'echo "nginxInstalled=$( command -v nginx >/dev/null 2>&1 && echo 1 || echo 0 )"',
    'echo "mariadbInstalled=$( (command -v mariadbd >/dev/null 2>&1 || command -v mysqld >/dev/null 2>&1) && echo 1 || echo 0 )"',
    'phpUnit=$(ls /lib/systemd/system/php*-fpm.service /etc/systemd/system/php*-fpm.service 2>/dev/null | head -n 1 | xargs -r basename | sed "s/\\.service$//")',
    'echo "phpFpmUnit=${phpUnit:-php8.2-fpm}"',
    'echo "nginxActive=$(svc_state nginx)"',
    'mariadbSt=$(svc_state mariadb)',
    'if [ "$mariadbSt" = "inactive" ]; then mariadbSt=$(svc_state mysql); fi',
    'echo "mariadbActive=$mariadbSt"',
    'echo "dockerActive=$(svc_state docker)"',
    'casaSt=$(svc_state casaos)',
    'if [ "$casaSt" = "inactive" ]; then casaSt=$(svc_state casaos-gateway); fi',
    'echo "casaosActive=$casaSt"',
    'echo "casaosMsgBusActive=$(svc_state casaos-message-bus)"',
    'echo "casaosLocalStorageActive=$(svc_state casaos-local-storage)"',
    'echo "casaosPort=$( grep -E "^port[[:space:]]*=" /etc/casaos/gateway.ini 2>/dev/null | head -n 1 | cut -d= -f2 | tr -d " \\t\\r\\n" )"',
    'echo "dockerDataRoot=$( if [ -f /etc/docker/daemon.json ]; then grep -o \'"data-root"[[:space:]]*:[[:space:]]*"[^"]*"\' /etc/docker/daemon.json 2>/dev/null | cut -d\'"\' -f4; fi )"',
    'echo "===ROOT_DF==="',
    'df -P -B1 / 2>/dev/null | tail -n 1 || true',
    'echo "===USB_MOUNTS==="',
    'df -P -B1 2>/dev/null | awk \'$6 ~ /^\\/mnt\\// {print $6"|"$2"|"$3"|"$4"|"$5}\' || true',
    'echo "===PORTS==="',
    'ss -tlnp 2>/dev/null | awk \'NR>1 {print $4"|"$6}\' | grep -E ":(80|443|81|8080)\\|" || true',
    'echo "===CONTAINERS==="',
    'if command -v docker >/dev/null 2>&1 && [ "$(svc_state docker)" = "active" ]; then timeout 4 docker ps --format "{{.Names}}" 2>/dev/null || true; fi',
    'echo "===LEGACY==="',
    `for f in ${shellQuote(CLI_PATH)} /usr/local/bin/*casa* /usr/local/bin/*switch* /usr/local/bin/*mode* /root/*casa* /root/*switch*; do`,
    `  if [ -f "$f" ] && [ ! -L "$f" ] && [ "$f" != ${shellQuote(CLI_BACKUP_PATH)} ]; then`,
    `    if ! grep -q ${shellQuote(PLUGIN_MARKER)} "$f" 2>/dev/null; then echo "$f"; fi`,
    '  fi',
    'done 2>/dev/null | sort -u || true',
    'echo "===CASAOS_UNITS==="',
    'for u in casaos-message-bus casaos-local-storage casaos-user-service casaos-app-management casaos-gateway casaos; do',
    '  if [ -f "/lib/systemd/system/${u}.service" ] || [ -f "/etc/systemd/system/${u}.service" ]; then echo "$u"; fi',
    'done',
  ].join('\n');

  const res = await sshPool.exec(deviceId, cmd, 30000);
  const host = parseKeyValues(extractSection(res.stdout, 'HOST'));
  const rootParts = extractSection(res.stdout, 'ROOT_DF').split(/\s+/);
  const rootSize = Number(rootParts[1]) || 0;
  const rootUsed = Number(rootParts[2]) || 0;
  const rootAvail = Number(rootParts[3]) || 0;
  const rootUsePercent =
    rootSize > 0 ? Math.round((rootUsed / rootSize) * 1000) / 10 : 0;

  const usbMounts = extractSection(res.stdout, 'USB_MOUNTS')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [mount, size, used, avail, pct] = line.split('|');
      return {
        mount,
        sizeBytes: Number(size) || 0,
        usedBytes: Number(used) || 0,
        availBytes: Number(avail) || 0,
        usePercent: parseFloat(String(pct || '0').replace('%', '')) || 0,
      };
    });

  const busyPorts = extractSection(res.stdout, 'PORTS')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [addr, proc] = line.split('|');
      const portMatch = addr?.match(/:(\d+)$/);
      const procMatch = proc?.match(/"([^"]+)"/);
      return {
        port: portMatch ? Number(portMatch[1]) : 0,
        address: addr || '',
        process: procMatch ? procMatch[1] : proc || 'unknown',
      };
    })
    .filter((p) => p.port > 0);

  const runningContainers = extractSection(res.stdout, 'CONTAINERS')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const legacyScripts = extractSection(res.stdout, 'LEGACY')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const casaosUnits = extractSection(res.stdout, 'CASAOS_UNITS')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const nginxState = normalizeSvcState(host.nginxActive);
  const mariadbState = normalizeSvcState(host.mariadbActive);
  const dockerState = normalizeSvcState(host.dockerActive);
  const casaosState = normalizeSvcState(host.casaosActive);
  const casaosMsgBusState = normalizeSvcState(host.casaosMsgBusActive);

  const nginxActive = nginxState === 'active';
  const mariadbActive = mariadbState === 'active';
  const dockerActive = dockerState === 'active';
  const casaosActive = casaosState === 'active';
  const phpFpmUnit = host.phpFpmUnit || 'php8.2-fpm';

  const switchPanelKind =
    host.switchPanelKind === 'plugin' || host.switchPanelKind === 'legacy'
      ? host.switchPanelKind
      : 'none';

  const warnings: string[] = [];
  const port80 = busyPorts.find((p) => p.port === 80);
  const casaosPort = Number(host.casaosPort) || 0;
  if (port80 && casaosPort === 80 && host.nginxInstalled === '1') {
    warnings.push(
      'Port 80 dipakai oleh Nginx dan di /etc/casaos/gateway.ini juga port=80. Ubah port CasaOS ke :81 jika ingin mode Hybrid.'
    );
  }
  if (casaosMsgBusState === 'activating' && !casaosActive) {
    warnings.push(
      'Terdeteksi casaos-message-bus masih "activating" saat CasaOS mati (sisa script lama). Akan dirapikan saat Install / Switch ke Web Mode.'
    );
  }
  if (switchPanelKind === 'legacy') {
    warnings.push(
      `Ditemukan script lama ${CLI_PATH} — klik Install / Upgrade untuk membakukan ke format Plugin (backup otomatis disimpan ke ${CLI_BACKUP_PATH}).`
    );
  }
  if (rootAvail > 0 && rootAvail < 1024 * 1024 * 1024) {
    warnings.push(
      'Ruang kosong eMMC / kurang dari 1 GB — sangat disarankan pakai USB /mnt/* untuk Docker/CasaOS.'
    );
  }

  return {
    os: host.os || 'Linux',
    arch: host.arch || 'unknown',
    memTotalBytes: (Number(host.memTotalKb) || 0) * 1024,
    memAvailBytes: (Number(host.memAvailKb) || 0) * 1024,
    rootDisk: {
      sizeBytes: rootSize,
      usedBytes: rootUsed,
      availBytes: rootAvail,
      usePercent: rootUsePercent,
    },
    usbMounts,
    helperInstalled: parseBool(host.helper) && switchPanelKind === 'plugin',
    switchPanelPath: switchPanelKind === 'none' ? null : CLI_PATH,
    switchPanelKind,
    cliBackupExists: parseBool(host.cliBackupExists),
    dockerInstalled: parseBool(host.dockerInstalled),
    casaosInstalled: parseBool(host.casaosInstalled),
    nginxInstalled: parseBool(host.nginxInstalled),
    mariadbInstalled: parseBool(host.mariadbInstalled),
    phpFpmUnit,
    services: {
      nginx: nginxState,
      mariadb: mariadbState,
      docker: dockerState,
      casaos: casaosState,
    },
    casaosPort: casaosPort || null,
    dockerDataRoot: host.dockerDataRoot || null,
    runningContainers,
    legacyScripts,
    casaosUnits,
    busyPorts,
    warnings,
    activeMode: computeActiveMode(nginxActive || mariadbActive, casaosActive, dockerActive),
  };
}

function buildHelperScript(cfg: WebCasaOsConfig): string {
  const webSvcs = cfg.webServices.join(' ');
  const casaSvcs = cfg.casaosServices.join(' ');
  return `#!/usr/bin/env bash
${PLUGIN_MARKER}
# Version: 2.0.0
# Kompatibel dengan CLI lama (switch-panel web|casaos|casa|status) dan STB Panel Plugin.
set -e

PLUGIN_DIR="${PLUGIN_DIR}"
STATE_FILE="\${PLUGIN_DIR}/state.env"
CONTAINERS_FILE="\${PLUGIN_DIR}/last_containers.txt"
WEB_SERVICES="${webSvcs}"
CASAOS_SERVICES="${casaSvcs}"

action="\${1:-status}"
shift || true

DO_BOOT=0
DO_DROP_CACHE=0
for arg in "\$@"; do
  case "\$arg" in
    --boot) DO_BOOT=1 ;;
    --drop-cache) DO_DROP_CACHE=1 ;;
  esac
done

unit_exists() {
  local u="\$1"
  [ -f "/lib/systemd/system/\${u}.service" ] || \\
  [ -f "/etc/systemd/system/\${u}.service" ] || \\
  [ -f "/lib/systemd/system/\${u}.socket" ] || \\
  [ -f "/etc/systemd/system/\${u}.socket" ] || \\
  [ -f "/lib/systemd/system/\${u}" ] || \\
  [ -f "/etc/systemd/system/\${u}" ]
}

svc_active() {
  systemctl is-active "\$1" 2>/dev/null | head -n 1 || echo inactive
}

svc_do() {
  local op="\$1"
  shift
  for s in "\$@"; do
    if unit_exists "\$s"; then
      systemctl "\$op" "\$s" 2>/dev/null || true
    fi
  done
}

save_containers() {
  if command -v docker >/dev/null 2>&1 && [ "\$(svc_active docker)" = "active" ]; then
    mkdir -p "\$PLUGIN_DIR"
    timeout 5 docker ps --format '{{.Names}}' > "\$CONTAINERS_FILE" 2>/dev/null || true
  fi
}

restore_containers() {
  if [ -f "\$CONTAINERS_FILE" ] && command -v docker >/dev/null 2>&1 && [ "\$(svc_active docker)" = "active" ]; then
    while IFS= read -r c; do
      [ -n "\$c" ] && timeout 15 docker start "\$c" >/dev/null 2>&1 || true
    done < "\$CONTAINERS_FILE"
  fi
}

detect_mode() {
  local ng db dk cs web_on=0 casa_on=0
  ng=\$(svc_active nginx)
  db=\$(svc_active mariadb)
  dk=\$(svc_active docker)
  cs=\$(svc_active casaos)
  [ "\$cs" = "inactive" ] && cs=\$(svc_active casaos-gateway)
  if [ "\$ng" = "active" ] || [ "\$db" = "active" ]; then web_on=1; fi
  if [ "\$cs" = "active" ] || [ "\$dk" = "active" ]; then casa_on=1; fi
  if [ "\$web_on" = "1" ] && [ "\$casa_on" = "1" ]; then echo "hybrid"
  elif [ "\$web_on" = "1" ]; then echo "web"
  elif [ "\$casa_on" = "1" ]; then echo "casaos"
  else echo "idle"
  fi
}

write_state() {
  mkdir -p "\$PLUGIN_DIR"
  {
    echo "mode=\$1"
    echo "updated_at=\$(date -Iseconds)"
  } > "\$STATE_FILE"
}

show_status() {
  local mode cs_port ng db dk cs
  mode=\$(detect_mode)
  ng=\$(svc_active nginx)
  db=\$(svc_active mariadb)
  dk=\$(svc_active docker)
  cs=\$(svc_active casaos)
  [ "\$cs" = "inactive" ] && cs=\$(svc_active casaos-gateway)
  cs_port=\$(grep -E "^port[[:space:]]*=" /etc/casaos/gateway.ini 2>/dev/null | head -n 1 | cut -d= -f2 | tr -d " \\t\\r\\n")

  echo "=== STATUS PANEL (STBPanel Plugin v2) ==="
  echo "Mode Aktif : \${mode^^}"
  echo "Nginx      : \$ng"
  echo "MariaDB    : \$db"
  echo "Docker     : \$dk"
  echo "CasaOS     : \$cs (port: \${cs_port:-n/a})"
  echo "RAM & Disk :"
  free -h | grep -E "Mem|Swap"
  df -h / | tail -n 1
}

show_json() {
  local mode cs_port
  mode=\$(detect_mode)
  cs_port=\$(grep -E "^port[[:space:]]*=" /etc/casaos/gateway.ini 2>/dev/null | head -n 1 | cut -d= -f2 | tr -d " \\t\\r\\n")
  printf '{"plugin":"web-casaos","version":"2.0.0","mode":"%s","nginx":"%s","mariadb":"%s","docker":"%s","casaos":"%s","casaosPort":%s}\\n' \\
    "\$mode" "\$(svc_active nginx)" "\$(svc_active mariadb)" "\$(svc_active docker)" "\$(svc_active casaos)" "\${cs_port:-null}"
}

case "\$action" in
  web|nginx|php|aapanel)
    echo ">>> Beralih ke WEB Mode..."
    save_containers
    svc_do stop \$CASAOS_SERVICES
    if [ "\$DO_BOOT" = "1" ]; then
      svc_do disable \$CASAOS_SERVICES
      svc_do enable \$WEB_SERVICES
    fi
    svc_do start \$WEB_SERVICES
    [ "\$DO_DROP_CACHE" = "1" ] && sync && echo 3 > /proc/sys/vm/drop_caches && echo "Cache RAM dibersihkan."
    write_state "web"
    show_status
    ;;
  casa|casaos)
    echo ">>> Beralih ke CASAOS Mode..."
    svc_do stop \$WEB_SERVICES
    if [ "\$DO_BOOT" = "1" ]; then
      svc_do disable \$WEB_SERVICES
      svc_do enable \$CASAOS_SERVICES
    fi
    svc_do start \$CASAOS_SERVICES
    restore_containers
    [ "\$DO_DROP_CACHE" = "1" ] && sync && echo 3 > /proc/sys/vm/drop_caches && echo "Cache RAM dibersihkan."
    write_state "casaos"
    show_status
    ;;
  hybrid)
    echo ">>> Beralih ke HYBRID Mode..."
    if [ "\$DO_BOOT" = "1" ]; then
      svc_do enable \$WEB_SERVICES \$CASAOS_SERVICES
    fi
    svc_do start \$WEB_SERVICES
    svc_do start \$CASAOS_SERVICES
    restore_containers
    [ "\$DO_DROP_CACHE" = "1" ] && sync && echo 3 > /proc/sys/vm/drop_caches && echo "Cache RAM dibersihkan."
    write_state "hybrid"
    show_status
    ;;
  status|"")
    show_status
    ;;
  json)
    show_json
    ;;
  *)
    echo "Pemakaian: switch-panel [web | casaos | casa | hybrid | status | json] [--boot] [--drop-cache]" >&2
    exit 1
    ;;
esac
`;
}

async function deployHelperScript(
  deviceId: string,
  cfg: WebCasaOsConfig
): Promise<string[]> {
  const logs: string[] = [];
  const helperContent = buildHelperScript(cfg);
  const helperB64 = Buffer.from(helperContent, 'utf8').toString('base64');

  const cmd = [
    `mkdir -p ${shellQuote(PLUGIN_DIR)}`,
    // Preserve original non-plugin /usr/local/bin/switch-panel once
    `if [ -f ${shellQuote(CLI_PATH)} ] && [ ! -L ${shellQuote(CLI_PATH)} ] && ! grep -q ${shellQuote(PLUGIN_MARKER)} ${shellQuote(CLI_PATH)} 2>/dev/null; then`,
    `  if [ ! -f ${shellQuote(CLI_BACKUP_PATH)} ]; then`,
    `    cp -a ${shellQuote(CLI_PATH)} ${shellQuote(CLI_BACKUP_PATH)}`,
    `    echo "LEGACY_BACKED_UP=${CLI_BACKUP_PATH}"`,
    '  fi',
    'fi',
    `echo ${shellQuote(helperB64)} | base64 -d > ${shellQuote(HELPER_PATH)}`,
    `chmod 755 ${shellQuote(HELPER_PATH)}`,
    `ln -sf ${shellQuote(HELPER_PATH)} ${shellQuote(CLI_PATH)}`,
    `echo "HELPER_LINKED"`,
  ].join('\n');

  const res = await sshPool.exec(deviceId, cmd, 20000);
  if (res.code !== 0) {
    throw new Error(res.stderr || res.stdout || 'Gagal memasang script switcher');
  }
  if (res.stdout.includes('LEGACY_BACKED_UP=')) {
    logs.push(`Script lama dibackup ke ${CLI_BACKUP_PATH}`);
  }
  logs.push(`Helper plugin dipasang di ${HELPER_PATH}`);
  logs.push(`Symlink CLI aktif: ${CLI_PATH} -> ${HELPER_PATH}`);
  return logs;
}

async function applyBootDefault(
  deviceId: string,
  bootDefault: 'keep' | StackMode,
  cfg: WebCasaOsConfig
): Promise<string[]> {
  if (bootDefault === 'keep') return [];
  const enableList =
    bootDefault === 'web'
      ? cfg.webServices
      : bootDefault === 'casaos'
      ? cfg.casaosServices
      : Array.from(new Set([...cfg.webServices, ...cfg.casaosServices]));
  const disableList =
    bootDefault === 'web'
      ? cfg.casaosServices
      : bootDefault === 'casaos'
      ? cfg.webServices
      : [];

  const cmds: string[] = [];
  for (const s of enableList) {
    cmds.push(
      `([ -f /lib/systemd/system/${shellQuote(s)}.service ] || [ -f /etc/systemd/system/${shellQuote(s)}.service ] || [ -f /lib/systemd/system/${shellQuote(s)}.socket ]) && systemctl enable ${shellQuote(s)} 2>/dev/null || true`
    );
  }
  for (const s of disableList) {
    cmds.push(
      `([ -f /lib/systemd/system/${shellQuote(s)}.service ] || [ -f /etc/systemd/system/${shellQuote(s)}.service ] || [ -f /lib/systemd/system/${shellQuote(s)}.socket ]) && systemctl disable ${shellQuote(s)} 2>/dev/null || true`
    );
  }
  if (cmds.length > 0) {
    await sshPool.exec(deviceId, cmds.join('\n'), 25000);
  }
  return [`Boot default diatur ke: ${bootDefault}`];
}

// 1) List all plugins for a device (catalog + saved state + live status probe)
router.get('/:id/plugins', async (req, res) => {
  const deviceId = req.params.id;
  const savedList = pluginStore.listByDevice(deviceId);
  const savedMap = new Map(savedList.map((s) => [s.pluginId, s]));

  let webCasaOsProbe: Awaited<ReturnType<typeof probeWebCasaOs>> | null = null;
  let probeError: string | null = null;
  try {
    webCasaOsProbe = await probeWebCasaOs(deviceId);
  } catch (err) {
    probeError = err instanceof Error ? err.message : 'Gagal membaca status STB';
  }

  const plugins = PLUGIN_REGISTRY.map((def) => {
    const saved = savedMap.get(def.id) || null;
    if (def.id === 'web-casaos') {
      const installed = Boolean(saved?.installed);
      const enabled = installed && Boolean(saved?.enabled);
      return {
        ...def,
        installed,
        enabled,
        status: !installed ? 'not_installed' : enabled ? 'active' : 'disabled',
        installedAt: saved?.installedAt || null,
        updatedAt: saved?.updatedAt || null,
        config: (saved?.config as WebCasaOsConfig) || defaultWebCasaOsConfig(),
        live: webCasaOsProbe,
        probeError,
      };
    }
    return {
      ...def,
      installed: Boolean(saved?.installed),
      enabled: Boolean(saved?.enabled),
      status: def.comingSoon
        ? 'coming_soon'
        : saved?.installed
        ? saved.enabled
          ? 'active'
          : 'disabled'
        : 'not_installed',
      installedAt: saved?.installedAt || null,
      updatedAt: saved?.updatedAt || null,
      config: saved?.config || {},
      live: null,
      probeError: null,
    };
  });

  res.json({ plugins });
});

// 2) Pre-flight check for Web <-> CasaOS Switcher
router.get('/:id/plugins/web-casaos/preflight', async (req, res) => {
  try {
    const probe = await probeWebCasaOs(req.params.id);
    res.json(probe);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gagal menjalankan pre-flight check',
    });
  }
});

// 3) Install or Adopt/Upgrade plugin
router.post('/:id/plugins/:pluginId/install', async (req, res) => {
  const deviceId = req.params.id;
  const pluginId = req.params.pluginId;
  const def = getPluginDefinition(pluginId);
  if (!def || def.comingSoon) {
    res.status(404).json({ error: `Plugin "${pluginId}" belum tersedia untuk dipasang` });
    return;
  }

  try {
    const logs: string[] = [];
    const probe = await probeWebCasaOs(deviceId);

    const rawUsbMount = String(req.body?.usbMount || '').trim();
    const usbMount = rawUsbMount ? assertValidMountPoint(rawUsbMount) : undefined;
    const rawPort = Number(req.body?.casaosPort ?? 81);
    const casaosPort =
      Number.isInteger(rawPort) && rawPort >= 80 && rawPort <= 65535 ? rawPort : 81;
    const installDocker = Boolean(req.body?.installDocker);
    const installCasaos = Boolean(req.body?.installCasaos);
    const configureDockerUsb = Boolean(req.body?.configureDockerUsb && usbMount);
    const adoptLegacyPath = req.body?.adoptLegacyPath
      ? String(req.body.adoptLegacyPath).trim()
      : probe.switchPanelKind === 'legacy'
      ? CLI_PATH
      : undefined;

    const phpUnit = probe.phpFpmUnit || 'php8.2-fpm';
    const webServices = ['nginx', 'mariadb', phpUnit];
    const casaosServices = Array.from(
      new Set([
        'docker',
        'docker.socket',
        'containerd',
        ...(probe.casaosUnits.length > 0
          ? probe.casaosUnits
          : [
              'casaos-message-bus',
              'casaos-local-storage',
              'casaos-user-service',
              'casaos-app-management',
              'casaos-gateway',
              'casaos',
            ]),
      ])
    );

    const cfg = sanitizeWebCasaOsConfig({
      casaosPort,
      usbMount,
      bootDefault: 'keep',
      rememberContainers: true,
      lastContainers: probe.runningContainers,
      lastMode: probe.activeMode === 'idle' ? undefined : probe.activeMode,
      webServices,
      casaosServices,
      legacyScriptPath: adoptLegacyPath,
      dockerDataRoot:
        configureDockerUsb && usbMount
          ? `${usbMount}/docker`
          : probe.dockerDataRoot || undefined,
    });

    // Install upgraded switcher.sh & link /usr/local/bin/switch-panel
    const helperLogs = await deployHelperScript(deviceId, cfg);
    logs.push(...helperLogs);
    if (adoptLegacyPath) {
      logs.push(`Adopt/upgrade dari script lama: ${adoptLegacyPath}`);
    }

    // Clean up any leftover stuck casaos-message-bus / local-storage when currently in web mode
    if (probe.activeMode === 'web') {
      await sshPool.exec(
        deviceId,
        'systemctl stop casaos-message-bus casaos-local-storage 2>/dev/null || true; systemctl disable casaos-message-bus casaos-local-storage 2>/dev/null || true',
        15000
      );
      logs.push('Sisa service CasaOS (message-bus/local-storage) dirapikan karena saat ini Web Mode.');
    }

    // Optional Docker auto-install
    if (installDocker && !probe.dockerInstalled) {
      logs.push('Menginstall Docker Engine via get.docker.com ...');
      const dRes = await sshPool.exec(
        deviceId,
        'curl -fsSL https://get.docker.com | sh 2>&1',
        300000
      );
      if (dRes.code !== 0) {
        throw new Error(`Install Docker gagal:\n${dRes.stdout || dRes.stderr}`);
      }
      logs.push('Docker Engine berhasil dipasang.');
    }

    // Optional Docker data-root on USB
    if (configureDockerUsb && usbMount) {
      const dataRoot = `${usbMount}/docker`;
      logs.push(`Mengarahkan Docker data-root ke ${dataRoot} ...`);
      const rootCmd = [
        `mkdir -p /etc/docker ${shellQuote(dataRoot)}`,
        `if [ -f /etc/docker/daemon.json ]; then cp /etc/docker/daemon.json /etc/docker/daemon.json.stbpanel.bak; fi`,
        `python3 -c "import json, os; p='/etc/docker/daemon.json'; d=json.load(open(p)) if os.path.exists(p) and os.path.getsize(p)>0 else {}; d['data-root']=${JSON.stringify(dataRoot)}; open(p,'w').write(json.dumps(d, indent=2))" 2>/dev/null || echo '{"data-root": "${dataRoot}"}' > /etc/docker/daemon.json`,
        'if systemctl is-active docker >/dev/null 2>&1; then systemctl restart docker 2>/dev/null || true; fi',
      ].join('\n');
      await sshPool.exec(deviceId, rootCmd, 30000);
      logs.push(`Docker data-root diarahkan ke ${dataRoot}.`);
    }

    // Optional CasaOS auto-install
    if (installCasaos && !probe.casaosInstalled) {
      if (probe.rootDisk.availBytes > 0 && probe.rootDisk.availBytes < 512 * 1024 * 1024) {
        throw new Error(
          'Ruang kosong eMMC / kurang dari 512 MB. Kosongkan ruang terlebih dahulu sebelum install CasaOS.'
        );
      }
      logs.push('Menginstall CasaOS via get.casaos.io ...');
      const cRes = await sshPool.exec(
        deviceId,
        'curl -fsSL https://get.casaos.io | bash 2>&1',
        360000
      );
      if (cRes.code !== 0) {
        throw new Error(`Install CasaOS gagal:\n${cRes.stdout || cRes.stderr}`);
      }
      logs.push('CasaOS berhasil dipasang.');
    }

    // Apply custom CasaOS gateway port (matches both `port=80` and `port = 80`)
    if (casaosPort !== 80) {
      const portCmd = [
        'if [ -f /etc/casaos/gateway.ini ]; then',
        '  if [ ! -f /etc/casaos/gateway.ini.stbpanel.bak ]; then cp /etc/casaos/gateway.ini /etc/casaos/gateway.ini.stbpanel.bak; fi',
        `  sed -i -E 's/^port[[:space:]]*=.*/port=${casaosPort}/' /etc/casaos/gateway.ini`,
        '  if systemctl is-active --quiet casaos-gateway 2>/dev/null; then systemctl restart casaos-gateway 2>/dev/null || true; fi',
        `  echo "PORT_UPDATED=${casaosPort}"`,
        'fi',
      ].join('\n');
      const pRes = await sshPool.exec(deviceId, portCmd, 15000);
      if (pRes.stdout.includes('PORT_UPDATED=')) {
        logs.push(`Port CasaOS diatur ke :${casaosPort} (bebas bentrok dengan Nginx :80).`);
      }
    }

    const stored = pluginStore.upsert({
      deviceId,
      pluginId,
      installed: true,
      enabled: true,
      version: def.version,
      config: cfg,
    });

    const refreshed = await probeWebCasaOs(deviceId).catch(() => probe);
    res.json({
      ok: true,
      plugin: stored,
      live: refreshed,
      output: logs.join('\n'),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal memasang plugin',
    });
  }
});

// 4) Enable (Active) plugin
router.post('/:id/plugins/:pluginId/enable', async (req, res) => {
  const { id: deviceId, pluginId } = req.params;
  const saved = pluginStore.get(deviceId, pluginId);
  if (!saved || !saved.installed) {
    res.status(400).json({ error: 'Plugin belum terpasang. Silakan Install terlebih dahulu.' });
    return;
  }
  const updated = pluginStore.upsert({
    ...saved,
    enabled: true,
  });
  res.json({ ok: true, plugin: updated });
});

// 5) Disable plugin (optional switchToWeb to keep live sites safe)
router.post('/:id/plugins/:pluginId/disable', async (req, res) => {
  const { id: deviceId, pluginId } = req.params;
  const saved = pluginStore.get(deviceId, pluginId);
  if (!saved || !saved.installed) {
    res.status(400).json({ error: 'Plugin belum terpasang.' });
    return;
  }
  const logs: string[] = [];
  if (pluginId === 'web-casaos' && req.body?.switchToWeb) {
    const swRes = await sshPool.exec(
      deviceId,
      `if [ -x ${shellQuote(HELPER_PATH)} ]; then ${shellQuote(HELPER_PATH)} web --boot 2>&1; fi`,
      60000
    );
    logs.push(swRes.stdout.trim() || 'Dialihkan ke Web Mode sebelum disable.');
  }
  const updated = pluginStore.upsert({
    ...saved,
    enabled: false,
  });
  res.json({ ok: true, plugin: updated, output: logs.join('\n') });
});

// 6) Delete (Uninstall) plugin & restore legacy switch-panel backup if present
router.delete('/:id/plugins/:pluginId', async (req, res) => {
  const { id: deviceId, pluginId } = req.params;
  const purgeApps = Boolean(req.body?.purgeApps);
  const confirmText = String(req.body?.confirmText || '').trim();

  if (purgeApps && confirmText !== 'HAPUS') {
    res.status(400).json({
      error: 'Untuk menghapus CasaOS beserta plugin, ketik HAPUS sebagai konfirmasi.',
    });
    return;
  }

  const logs: string[] = [];
  try {
    if (pluginId === 'web-casaos') {
      if (purgeApps) {
        logs.push('Menghentikan dan menghapus CasaOS (Web Stack tetap aman)...');
        const purgeCmd = [
          'systemctl stop casaos casaos-gateway casaos-app-management casaos-local-storage casaos-user-service casaos-message-bus 2>/dev/null || true',
          'if command -v casaos-uninstall >/dev/null 2>&1; then yes | casaos-uninstall 2>&1 || true; fi',
          'echo "PURGE_DONE"',
        ].join('\n');
        const pRes = await sshPool.exec(deviceId, purgeCmd, 120000);
        if (pRes.stdout.trim()) logs.push(pRes.stdout.trim());
      }
      const cleanCmd = [
        `if [ -L ${shellQuote(CLI_PATH)} ]; then rm -f ${shellQuote(CLI_PATH)}; fi`,
        `if [ -f ${shellQuote(CLI_BACKUP_PATH)} ]; then`,
        `  mv ${shellQuote(CLI_BACKUP_PATH)} ${shellQuote(CLI_PATH)}`,
        `  echo "LEGACY_RESTORED"`,
        'fi',
        `rm -rf ${shellQuote(PLUGIN_DIR)}`,
        'echo "CLEAN_DONE"',
      ].join('\n');
      const cRes = await sshPool.exec(deviceId, cleanCmd, 15000);
      if (cRes.stdout.includes('LEGACY_RESTORED')) {
        logs.push(`Script lama ${CLI_PATH} dikembalikan dari backup.`);
      }
      logs.push(`Direktori plugin ${PLUGIN_DIR} dibersihkan.`);
    }

    pluginStore.remove(deviceId, pluginId);
    res.json({ ok: true, output: logs.join('\n') || 'Plugin dihapus.' });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal menghapus plugin',
    });
  }
});

// 7) Switch mode (web | casaos | hybrid)
router.post('/:id/plugins/web-casaos/switch', async (req, res) => {
  const deviceId = req.params.id;
  const saved = pluginStore.get(deviceId, 'web-casaos');
  if (!saved || !saved.installed || !saved.enabled) {
    res.status(400).json({ error: 'Plugin Web ↔ CasaOS belum aktif.' });
    return;
  }
  const mode = String(req.body?.mode || '') as StackMode;
  if (!['web', 'casaos', 'hybrid'].includes(mode)) {
    res.status(400).json({ error: 'Mode tidak valid (web / casaos / hybrid).' });
    return;
  }
  const dropCache = Boolean(req.body?.dropCache);
  const updateBoot = Boolean(req.body?.updateBoot);

  try {
    const cfg = sanitizeWebCasaOsConfig(saved.config as Partial<WebCasaOsConfig>);
    const before = await probeWebCasaOs(deviceId);
    const logs: string[] = [];

    if (mode === 'web' && cfg.rememberContainers && before.runningContainers.length > 0) {
      cfg.lastContainers = before.runningContainers;
      logs.push(
        `Menyimpan ${before.runningContainers.length} container aktif: ${before.runningContainers.join(', ')}`
      );
    }

    // Ensure helper & symlink are up to date
    await deployHelperScript(deviceId, cfg);

    if (
      (mode === 'casaos' || mode === 'hybrid') &&
      cfg.rememberContainers &&
      cfg.lastContainers.length > 0
    ) {
      const cB64 = Buffer.from(cfg.lastContainers.join('\n') + '\n', 'utf8').toString('base64');
      await sshPool.exec(
        deviceId,
        `echo ${shellQuote(cB64)} | base64 -d > ${shellQuote(`${PLUGIN_DIR}/last_containers.txt`)}`,
        10000
      );
    }

    const flags = [updateBoot ? '--boot' : '', dropCache ? '--drop-cache' : '']
      .filter(Boolean)
      .join(' ');
    const swRes = await sshPool.exec(
      deviceId,
      `${shellQuote(HELPER_PATH)} ${mode} ${flags} 2>&1`,
      90000
    );
    if (swRes.stdout.trim()) logs.push(swRes.stdout.trim());
    if (swRes.code !== 0) {
      throw new Error(swRes.stderr || swRes.stdout || 'Gagal melakukan switch mode');
    }

    if (updateBoot) {
      cfg.bootDefault = mode;
    }
    cfg.lastMode = mode;
    pluginStore.upsert({ ...saved, config: cfg });

    const after = await probeWebCasaOs(deviceId);
    const ramDeltaBytes = after.memAvailBytes - before.memAvailBytes;

    res.json({
      ok: true,
      mode,
      live: after,
      config: cfg,
      ramDeltaBytes,
      output: logs.join('\n'),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal berpindah mode',
    });
  }
});

// 8) Update plugin settings (port, boot default, rememberContainers, services)
router.put('/:id/plugins/web-casaos/config', async (req, res) => {
  const deviceId = req.params.id;
  const saved = pluginStore.get(deviceId, 'web-casaos');
  if (!saved || !saved.installed) {
    res.status(400).json({ error: 'Plugin Web ↔ CasaOS belum terpasang.' });
    return;
  }

  try {
    const nextCfg = sanitizeWebCasaOsConfig(
      req.body || {},
      saved.config as Partial<WebCasaOsConfig>
    );
    const logs = await deployHelperScript(deviceId, nextCfg);

    if (nextCfg.casaosPort) {
      const pRes = await sshPool.exec(
        deviceId,
        [
          'if [ -f /etc/casaos/gateway.ini ]; then',
          '  if [ ! -f /etc/casaos/gateway.ini.stbpanel.bak ]; then cp /etc/casaos/gateway.ini /etc/casaos/gateway.ini.stbpanel.bak; fi',
          `  sed -i -E 's/^port[[:space:]]*=.*/port=${nextCfg.casaosPort}/' /etc/casaos/gateway.ini`,
          '  if systemctl is-active --quiet casaos-gateway 2>/dev/null; then systemctl restart casaos-gateway 2>/dev/null || true; fi',
          `  echo "PORT_UPDATED"`,
          'fi',
        ].join('\n'),
        15000
      );
      if (pRes.stdout.includes('PORT_UPDATED')) {
        logs.push(`Port CasaOS diperbarui ke :${nextCfg.casaosPort}.`);
      }
    }

    if (req.body?.applyBootDefault) {
      const bootLogs = await applyBootDefault(deviceId, nextCfg.bootDefault, nextCfg);
      logs.push(...bootLogs);
    }

    const updated = pluginStore.upsert({ ...saved, config: nextCfg });
    const live = await probeWebCasaOs(deviceId).catch(() => null);
    res.json({ ok: true, plugin: updated, live, output: logs.join('\n') });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi plugin',
    });
  }
});

export default router;
