import { Router } from 'express';
import { sshPool } from '../ssh/sshPool';
import {
  assertSafeUnixPath,
  assertValidSiteName,
  shellQuote,
} from '../utils/sanitize';

const router = Router();

interface NginxSiteSummary {
  name: string;
  enabled: boolean;
  hasBackup: boolean;
  serverNames: string[];
  listenPorts: string[];
  mode: 'proxy' | 'php' | 'static' | 'unknown';
  target: string;
  publicUrl: string | null;
  sizeBytes: number;
  modifiedAt: string;
}

function parseTailscaleFunnelPortMap(raw: string): Map<string, string> {
  const map = new Map<string, string>();
  let currentBase = '';
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const baseMatch = trimmed.match(/^(https?:\/\/[^\s(]+)/i);
    if (baseMatch) {
      currentBase = baseMatch[1].replace(/\/+$/, '');
      continue;
    }
    if (!currentBase) continue;
    const routeMatch = trimmed.match(/^\|--\s+(\/\S*)\s+proxy\s+https?:\/\/(?:127\.0\.0\.1|localhost):(\d+)/i);
    if (routeMatch) {
      const routePath = routeMatch[1] === '/' ? '/' : routeMatch[1].replace(/\/+$/, '');
      const port = routeMatch[2];
      map.set(port, `${currentBase}${routePath}`);
    }
  }
  return map;
}

function extractPortNumber(listenPorts: string[]): string | null {
  for (const entry of listenPorts) {
    const colonMatch = entry.match(/:(\d{1,5})\b/);
    if (colonMatch) return colonMatch[1];
    const plainMatch = entry.match(/^\s*(\d{1,5})\b/);
    if (plainMatch) return plainMatch[1];
  }
  return null;
}

function resolvePublicUrl(
  listenPorts: string[],
  serverNames: string[],
  funnelMap: Map<string, string>
): string | null {
  const port = extractPortNumber(listenPorts);
  if (port && funnelMap.has(port)) {
    return funnelMap.get(port) || null;
  }
  const realDomain = serverNames.find(
    (s) => s && s !== '_' && s !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(s)
  );
  if (realDomain) {
    const isSsl = listenPorts.some((p) => /\bssl\b/i.test(p) || p.includes('443'));
    const scheme = isSsl ? 'https' : 'http';
    const showPort = port && port !== '80' && port !== '443' ? `:${port}` : '';
    return `${scheme}://${realDomain}${showPort}`;
  }
  return null;
}

function detectSiteMeta(content: string): {
  serverNames: string[];
  listenPorts: string[];
  mode: NginxSiteSummary['mode'];
  target: string;
} {
  const serverNames = Array.from(content.matchAll(/^\s*server_name\s+([^;]+);/gm))
    .flatMap((m) => m[1].trim().split(/\s+/))
    .filter(Boolean);

  const listenPorts = Array.from(content.matchAll(/^\s*listen\s+([^;]+);/gm))
    .map((m) => m[1].trim())
    .filter(Boolean);

  const proxyMatch = content.match(/proxy_pass\s+([^;]+);/);
  if (proxyMatch) {
    return {
      serverNames: Array.from(new Set(serverNames)),
      listenPorts: Array.from(new Set(listenPorts)),
      mode: 'proxy',
      target: proxyMatch[1].trim(),
    };
  }

  const rootMatch = content.match(/^\s*root\s+([^;]+);/m);
  if (/fastcgi_pass\s+/m.test(content)) {
    return {
      serverNames: Array.from(new Set(serverNames)),
      listenPorts: Array.from(new Set(listenPorts)),
      mode: 'php',
      target: rootMatch ? rootMatch[1].trim() : '-',
    };
  }

  if (rootMatch) {
    return {
      serverNames: Array.from(new Set(serverNames)),
      listenPorts: Array.from(new Set(listenPorts)),
      mode: 'static',
      target: rootMatch[1].trim(),
    };
  }

  return {
    serverNames: Array.from(new Set(serverNames)),
    listenPorts: Array.from(new Set(listenPorts)),
    mode: 'unknown',
    target: '-',
  };
}

function buildNginxConfig(opts: {
  name: string;
  mode: 'proxy' | 'php' | 'static';
  serverName: string;
  listenPort: number;
  rootPath?: string;
  proxyPass?: string;
}): string {
  const safeServerName = opts.serverName.trim() || '_';
  const port = Math.max(1, Math.min(65535, Math.floor(opts.listenPort || 80)));

  if (opts.mode === 'proxy') {
    const proxyUrl = (opts.proxyPass || 'http://127.0.0.1:8080').trim();
    if (!/^https?:\/\/[^\s;]+$/i.test(proxyUrl)) {
      throw new Error('URL proxy_pass tidak valid (harus diawali http:// atau https://)');
    }
    return `server {
    listen ${port};
    server_name ${safeServerName};

    access_log /var/log/nginx/${opts.name}_access.log;
    error_log /var/log/nginx/${opts.name}_error.log;

    location / {
        proxy_pass ${proxyUrl};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
`;
  }

  const root = assertSafeUnixPath(opts.rootPath || `/var/www/${opts.name}`);
  if (opts.mode === 'php') {
    return `server {
    listen ${port};
    server_name ${safeServerName};
    root ${root};
    index index.php index.html index.htm;

    access_log /var/log/nginx/${opts.name}_access.log;
    error_log /var/log/nginx/${opts.name}_error.log;

    location / {
        try_files $uri $uri/ /index.php?$query_string;
    }

    location ~ \\.php$ {
        include snippets/fastcgi-php.conf;
        fastcgi_pass unix:/run/php/php8.2-fpm.sock;
    }

    location ~ /\\.ht {
        deny all;
    }
}
`;
  }

  return `server {
    listen ${port};
    server_name ${safeServerName};
    root ${root};
    index index.html index.htm;

    access_log /var/log/nginx/${opts.name}_access.log;
    error_log /var/log/nginx/${opts.name}_error.log;

    location / {
        try_files $uri $uri/ =404;
    }
}
`;
}

async function writeFileViaSsh(deviceId: string, remotePath: string, content: string): Promise<void> {
  const client = await sshPool.getClient(deviceId);
  await new Promise<void>((resolve, reject) => {
    client.sftp((err, sftp) => {
      if (err) return reject(err);
      const stream = sftp.createWriteStream(remotePath, { mode: 0o644 });
      stream.on('error', (sErr: Error) => {
        sftp.end();
        reject(sErr);
      });
      stream.on('close', () => {
        sftp.end();
        resolve();
      });
      stream.end(Buffer.from(content, 'utf8'));
    });
  });
}

// List all Nginx sites
router.get('/:id/nginx/sites', async (req, res) => {
  try {
    const cmd = [
      'echo "===ENABLED==="',
      'ls -1 /etc/nginx/sites-enabled 2>/dev/null || true',
      'echo "===AVAILABLE==="',
      'for f in /etc/nginx/sites-available/*; do',
      '  [ -f "$f" ] || continue',
      '  base=$(basename "$f")',
      '  echo "===SITE_START:$base==="',
      '  stat -c "%s|%Y" "$f" 2>/dev/null || echo "0|0"',
      '  echo "---CONTENT---"',
      '  cat "$f"',
      '  echo ""',
      '  echo "===SITE_END==="',
      'done',
      'echo "===STATUS==="',
      'systemctl is-active nginx 2>/dev/null || echo inactive',
      'echo "===TS_SERVE==="',
      'command -v tailscale >/dev/null 2>&1 && tailscale serve status 2>/dev/null || true',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 15000);
    const enabledMatch = result.stdout.match(/===ENABLED===\n([\s\S]*?)===AVAILABLE===/);
    const enabledSet = new Set(
      (enabledMatch?.[1] || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
    );

    const statusMatch = result.stdout.match(/===STATUS===\n([^\n]+)/);
    const nginxStatus = statusMatch?.[1]?.trim() || 'unknown';
    const tsServeRaw = result.stdout.match(/===TS_SERVE===\n([\s\S]*)$/)?.[1] || '';
    const funnelMap = parseTailscaleFunnelPortMap(tsServeRaw);

    const rawNames = new Set<string>();
    const siteBlocks: Array<{ name: string; statLine: string; content: string }> = [];

    const blockRegex = /===SITE_START:([^=]+)===\n([\s\S]*?)\n?===SITE_END===/g;
    let m: RegExpExecArray | null;
    while ((m = blockRegex.exec(result.stdout)) !== null) {
      const name = m[1].trim();
      rawNames.add(name);
      const body = m[2];
      const sepIdx = body.indexOf('---CONTENT---\n');
      const statLine = sepIdx >= 0 ? body.slice(0, sepIdx).trim() : '0|0';
      const content = sepIdx >= 0 ? body.slice(sepIdx + '---CONTENT---\n'.length) : '';
      siteBlocks.push({ name, statLine, content });
    }

    const sites: NginxSiteSummary[] = siteBlocks
      .filter((b) => !b.name.endsWith('.bak'))
      .map((b) => {
        const [sizeStr, mtimeStr] = b.statLine.split('|');
        const meta = detectSiteMeta(b.content);
        const mtimeSec = Number(mtimeStr) || 0;
        return {
          name: b.name,
          enabled: enabledSet.has(b.name),
          hasBackup: rawNames.has(`${b.name}.bak`),
          serverNames: meta.serverNames,
          listenPorts: meta.listenPorts,
          mode: meta.mode,
          target: meta.target,
          publicUrl: resolvePublicUrl(meta.listenPorts, meta.serverNames, funnelMap),
          sizeBytes: Number(sizeStr) || 0,
          modifiedAt: mtimeSec > 0 ? new Date(mtimeSec * 1000).toISOString() : '',
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    res.json({ nginxStatus, sites });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat site Nginx' });
  }
});

// Get single site config
router.get('/:id/nginx/sites/:name', async (req, res) => {
  try {
    const name = assertValidSiteName(req.params.name);
    const avail = shellQuote(`/etc/nginx/sites-available/${name}`);
    const enabled = shellQuote(`/etc/nginx/sites-enabled/${name}`);
    const cmd = `if [ ! -f ${avail} ]; then echo "NOT_FOUND"; exit 44; fi; echo "ENABLED:$( [ -e ${enabled} ] && echo 1 || echo 0 )"; echo "---CONTENT---"; cat ${avail}`;
    const result = await sshPool.exec(req.params.id, cmd, 10000);
    if (result.code === 44) {
      res.status(404).json({ error: `Site ${name} tidak ditemukan` });
      return;
    }
    const idx = result.stdout.indexOf('---CONTENT---\n');
    const header = idx >= 0 ? result.stdout.slice(0, idx) : '';
    const content = idx >= 0 ? result.stdout.slice(idx + '---CONTENT---\n'.length) : result.stdout;
    res.json({
      name,
      enabled: /ENABLED:1/.test(header),
      content,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membaca config Nginx' });
  }
});

// Create new site
router.post('/:id/nginx/sites', async (req, res) => {
  try {
    const name = assertValidSiteName(String(req.body?.name || ''));
    const mode = req.body?.mode as 'proxy' | 'php' | 'static';
    if (!['proxy', 'php', 'static'].includes(mode)) {
      res.status(400).json({ error: 'Mode site harus proxy, php, atau static' });
      return;
    }
    const serverName = String(req.body?.serverName || '_').trim();
    if (/[\n\r;]/.test(serverName)) {
      res.status(400).json({ error: 'server_name mengandung karakter tidak valid' });
      return;
    }
    const listenPort = Number(req.body?.listenPort) || 80;
    const enabled = req.body?.enabled !== false;
    const content =
      typeof req.body?.content === 'string' && req.body.content.trim().length > 0
        ? req.body.content
        : buildNginxConfig({
            name,
            mode,
            serverName,
            listenPort,
            rootPath: req.body?.rootPath ? String(req.body.rootPath) : undefined,
            proxyPass: req.body?.proxyPass ? String(req.body.proxyPass) : undefined,
          });

    const availPath = `/etc/nginx/sites-available/${name}`;
    const enabledPath = `/etc/nginx/sites-enabled/${name}`;
    const qAvail = shellQuote(availPath);
    const qEnabled = shellQuote(enabledPath);

    const existsCheck = await sshPool.exec(req.params.id, `[ -e ${qAvail} ] && echo EXISTS || echo OK`, 8000);
    if (existsCheck.stdout.trim() === 'EXISTS') {
      res.status(409).json({ error: `Site "${name}" sudah ada` });
      return;
    }

    await writeFileViaSsh(req.params.id, availPath, content);
    if (enabled) {
      await sshPool.exec(req.params.id, `ln -sf ${qAvail} ${qEnabled}`, 8000);
    }

    const testRes = await sshPool.exec(req.params.id, 'nginx -t 2>&1', 10000);
    if (testRes.code !== 0) {
      await sshPool.exec(req.params.id, `rm -f ${qEnabled} ${qAvail}`, 8000);
      res.status(400).json({ error: `Validasi nginx -t gagal (rollback otomatis):\n${testRes.stdout}${testRes.stderr}` });
      return;
    }

    await sshPool.exec(req.params.id, 'systemctl reload nginx 2>&1', 10000);
    res.status(201).json({ ok: true, name, enabled, testOutput: testRes.stdout.trim() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat site Nginx' });
  }
});

// Update site config (with automatic .bak + nginx -t validation + rollback)
router.put('/:id/nginx/sites/:name', async (req, res) => {
  try {
    const name = assertValidSiteName(req.params.name);
    const content = req.body?.content;
    if (typeof content !== 'string' || !content.trim()) {
      res.status(400).json({ error: 'Isi config Nginx tidak boleh kosong' });
      return;
    }

    const availPath = `/etc/nginx/sites-available/${name}`;
    const qAvail = shellQuote(availPath);
    const qBak = shellQuote(`${availPath}.bak`);

    const bakRes = await sshPool.exec(
      req.params.id,
      `if [ ! -f ${qAvail} ]; then exit 44; fi; cp -f ${qAvail} ${qBak}`,
      10000
    );
    if (bakRes.code === 44) {
      res.status(404).json({ error: `Site ${name} tidak ditemukan` });
      return;
    }

    await writeFileViaSsh(req.params.id, availPath, content);
    const testRes = await sshPool.exec(req.params.id, 'nginx -t 2>&1', 10000);
    if (testRes.code !== 0) {
      await sshPool.exec(req.params.id, `cp -f ${qBak} ${qAvail}`, 8000);
      res.status(400).json({
        error: `Validasi nginx -t gagal (config dikembalikan ke backup .bak):\n${testRes.stdout}${testRes.stderr}`,
      });
      return;
    }

    await sshPool.exec(req.params.id, 'systemctl reload nginx 2>&1', 10000);
    res.json({ ok: true, name, testOutput: testRes.stdout.trim() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan config Nginx' });
  }
});

// Toggle site enable/disable
router.post('/:id/nginx/sites/:name/toggle', async (req, res) => {
  try {
    const name = assertValidSiteName(req.params.name);
    const enable = Boolean(req.body?.enable);
    const qAvail = shellQuote(`/etc/nginx/sites-available/${name}`);
    const qEnabled = shellQuote(`/etc/nginx/sites-enabled/${name}`);

    const cmd = enable
      ? `if [ ! -f ${qAvail} ]; then exit 44; fi; ln -sf ${qAvail} ${qEnabled}`
      : `rm -f ${qEnabled}`;

    const linkRes = await sshPool.exec(req.params.id, cmd, 8000);
    if (linkRes.code === 44) {
      res.status(404).json({ error: `Site ${name} tidak ditemukan` });
      return;
    }

    const testRes = await sshPool.exec(req.params.id, 'nginx -t 2>&1', 10000);
    if (testRes.code !== 0) {
      // revert toggle
      const revert = enable ? `rm -f ${qEnabled}` : `ln -sf ${qAvail} ${qEnabled}`;
      await sshPool.exec(req.params.id, revert, 8000);
      res.status(400).json({ error: `Validasi nginx -t gagal:\n${testRes.stdout}${testRes.stderr}` });
      return;
    }

    await sshPool.exec(req.params.id, 'systemctl reload nginx 2>&1', 10000);
    res.json({ ok: true, name, enabled: enable });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengubah status site' });
  }
});

// Delete site
router.delete('/:id/nginx/sites/:name', async (req, res) => {
  try {
    const name = assertValidSiteName(req.params.name);
    const qAvail = shellQuote(`/etc/nginx/sites-available/${name}`);
    const qEnabled = shellQuote(`/etc/nginx/sites-enabled/${name}`);
    await sshPool.exec(
      req.params.id,
      `rm -f ${qEnabled} ${qAvail}; nginx -t 2>&1 && systemctl reload nginx 2>&1`,
      12000
    );
    res.json({ ok: true, name });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus site Nginx' });
  }
});

// Test or reload Nginx
router.post('/:id/nginx/test', async (req, res) => {
  try {
    const result = await sshPool.exec(req.params.id, 'nginx -t 2>&1', 10000);
    res.json({ ok: result.code === 0, output: `${result.stdout}${result.stderr}`.trim() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menjalankan nginx -t' });
  }
});

router.post('/:id/nginx/reload', async (req, res) => {
  try {
    const testRes = await sshPool.exec(req.params.id, 'nginx -t 2>&1', 10000);
    if (testRes.code !== 0) {
      res.status(400).json({ error: `nginx -t gagal:\n${testRes.stdout}${testRes.stderr}` });
      return;
    }
    await sshPool.exec(req.params.id, 'systemctl reload nginx 2>&1', 10000);
    res.json({ ok: true, output: `${testRes.stdout}\nNginx reloaded successfully.`.trim() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal reload Nginx' });
  }
});

// Nginx logs (global or per-site)
router.get('/:id/nginx/logs', async (req, res) => {
  try {
    const type = req.query.type === 'access' ? 'access' : 'error';
    const rawLines = Number(req.query.lines || 100);
    const lines = Number.isFinite(rawLines) ? Math.max(10, Math.min(500, Math.floor(rawLines))) : 100;
    const siteParam = req.query.site ? assertValidSiteName(String(req.query.site)) : null;

    const candidate = siteParam
      ? `/var/log/nginx/${siteParam}_${type}.log`
      : `/var/log/nginx/${type}.log`;
    const fallback = `/var/log/nginx/${type}.log`;

    const cmd = `if [ -f ${shellQuote(candidate)} ]; then echo "FILE:${candidate}"; tail -n ${lines} ${shellQuote(candidate)} 2>&1; elif [ -f ${shellQuote(fallback)} ]; then echo "FILE:${fallback}"; tail -n ${lines} ${shellQuote(fallback)} 2>&1; else echo "FILE:none"; echo "Log file tidak ditemukan."; fi`;
    const result = await sshPool.exec(req.params.id, cmd, 12000);
    const firstNewline = result.stdout.indexOf('\n');
    const fileLine = firstNewline >= 0 ? result.stdout.slice(0, firstNewline).trim() : '';
    const logs = firstNewline >= 0 ? result.stdout.slice(firstNewline + 1) : result.stdout;
    res.json({
      file: fileLine.replace(/^FILE:/, ''),
      logs,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membaca log Nginx' });
  }
});

export default router;
