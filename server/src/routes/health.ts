import { Router } from 'express';
import { sshPool } from '../ssh/sshPool';
import { shellQuote } from '../utils/sanitize';

const router = Router();

// 1) Live Process Manager (top 40 by CPU/RAM)
router.get('/:id/health/processes', async (req, res) => {
  try {
    const sortBy = req.query.sort === 'cpu' ? '-pcpu' : '-pmem';
    const cmd = `ps -eo pid,ppid,user,%cpu,%mem,rss,comm,args --sort=${sortBy} | head -n 41`;
    const result = await sshPool.exec(req.params.id, cmd, 10000);
    const lines = result.stdout.split(/\r?\n/).slice(1).filter(Boolean);

    const processes = lines.map((line) => {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s*(.*)$/);
      if (!m) return null;
      const pid = Number(m[1]);
      const comm = m[7];
      const protectedProc =
        pid <= 1 || ['sshd', 'systemd', 'systemd-journald', 'init'].includes(comm);
      return {
        pid,
        ppid: Number(m[2]),
        user: m[3],
        cpuPercent: Number(m[4]),
        memPercent: Number(m[5]),
        rssKb: Number(m[6]),
        comm,
        args: (m[8] || comm).slice(0, 140),
        protected: protectedProc,
      };
    }).filter(Boolean);

    res.json({ processes });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat daftar proses' });
  }
});

// Kill process safely (PID 1 / sshd / systemd protected)
router.post('/:id/health/processes/kill', async (req, res) => {
  try {
    const pid = Math.floor(Number(req.body?.pid));
    const signal = req.body?.signal === 'SIGKILL' ? '9' : '15';
    if (!Number.isInteger(pid) || pid <= 1) {
      res.status(400).json({ error: 'PID sistem tidak boleh dihentikan' });
      return;
    }
    const check = await sshPool.exec(req.params.id, `ps -p ${pid} -o comm= 2>/dev/null || echo ""`, 6000);
    const comm = check.stdout.trim();
    if (!comm) {
      res.status(404).json({ error: `Proses PID ${pid} tidak ditemukan` });
      return;
    }
    if (['sshd', 'systemd', 'systemd-journald', 'init'].includes(comm)) {
      res.status(403).json({ error: `Proses kritis "${comm}" tidak boleh dihentikan` });
      return;
    }
    await sshPool.exec(req.params.id, `kill -${signal} ${pid} 2>&1`, 8000);
    res.json({ ok: true, pid, comm, signal: signal === '9' ? 'SIGKILL' : 'SIGTERM' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghentikan proses' });
  }
});

// 2) Performance & /var/log ZRAM Guard inspection
router.get('/:id/health/tuning', async (req, res) => {
  try {
    const cmd = [
      'echo "===VARLOG_DF==="',
      'df -P -B1 /var/log 2>/dev/null | tail -n 1 || true',
      'echo "===VARLOG_FILES==="',
      'find /var/log -type f -printf "%s|%p\\n" 2>/dev/null | sort -t"|" -k1 -rn | head -n 15 || true',
      'echo "===PHP_FPM==="',
      'grep -E "^(pm|pm\\.max_children|pm\\.start_servers|pm\\.min_spare_servers|pm\\.max_spare_servers)\\s*=" /etc/php/8.2/fpm/pool.d/www.conf 2>/dev/null || true',
      'echo "===PHP_INI==="',
      'grep -E "^(memory_limit|upload_max_filesize|post_max_size|max_execution_time)\\s*=" /etc/php/8.2/fpm/php.ini 2>/dev/null || true',
      'echo "===MARIADB==="',
      `mysql -N -e "SHOW VARIABLES WHERE Variable_name IN ('innodb_buffer_pool_size','max_connections','slow_query_log','long_query_time','query_cache_size');" 2>/dev/null || true`,
      'echo "===MEM==="',
      'free -b 2>/dev/null | sed -n "2p" || true',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 12000);
    const varlogDfLine = (result.stdout.match(/===VARLOG_DF===\n([^\n]+)/)?.[1] || '').trim();
    const dfParts = varlogDfLine.split(/\s+/);
    const varlogDisk =
      dfParts.length >= 6
        ? {
            sizeBytes: Number(dfParts[1]) || 0,
            usedBytes: Number(dfParts[2]) || 0,
            availBytes: Number(dfParts[3]) || 0,
            usePercent:
              Number(dfParts[1]) > 0
                ? Math.round((Number(dfParts[2]) / Number(dfParts[1])) * 1000) / 10
                : 0,
          }
        : null;

    const parseKv = (block: string, sep = '=') => {
      const out: Record<string, string> = {};
      for (const line of block.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const idx = trimmed.indexOf(sep);
        if (idx === -1) continue;
        out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
      }
      return out;
    };

    const varlogFiles = (result.stdout.match(/===VARLOG_FILES===\n([\s\S]*?)===PHP_FPM===/)?.[1] || '')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => {
        const [sz, ...rest] = l.split('|');
        return { sizeBytes: Number(sz) || 0, path: rest.join('|') };
      })
      .filter((f) => f.path.startsWith('/var/log/'));

    const phpFpm = parseKv(result.stdout.match(/===PHP_FPM===\n([\s\S]*?)===PHP_INI===/)?.[1] || '');
    const phpIni = parseKv(result.stdout.match(/===PHP_INI===\n([\s\S]*?)===MARIADB===/)?.[1] || '');
    const mariadb = parseKv(
      result.stdout.match(/===MARIADB===\n([\s\S]*?)===MEM===/)?.[1] || '',
      '\t'
    );

    res.json({ varlogDisk, varlogFiles, phpFpm, phpIni, mariadb });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat data performa' });
  }
});

// Truncate single log file safely inside /var/log/
router.post('/:id/health/logs/truncate', async (req, res) => {
  try {
    const logPath = String(req.body?.path || '').trim();
    if (!logPath.startsWith('/var/log/') || logPath.includes('..')) {
      res.status(400).json({ error: 'Hanya file log di dalam /var/log/ yang boleh dikosongkan' });
      return;
    }
    const q = shellQuote(logPath);
    const result = await sshPool.exec(
      req.params.id,
      `if [ ! -f ${q} ]; then exit 44; fi; truncate -s 0 ${q}`,
      8000
    );
    if (result.code === 44) {
      res.status(404).json({ error: 'File log tidak ditemukan' });
      return;
    }
    res.json({ ok: true, path: logPath });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal truncate log' });
  }
});

// 3) HTTPS / Tunnel Status (Tailscale Serve + Cloudflared)
router.get('/:id/health/tunnels', async (req, res) => {
  try {
    const cmd = [
      'echo "===TS_SERVE==="',
      'command -v tailscale >/dev/null 2>&1 && tailscale serve status 2>&1 || echo "__NO_TS__"',
      'echo "===CF==="',
      'command -v cloudflared >/dev/null 2>&1 && echo "INSTALLED:1" || echo "INSTALLED:0"',
      'systemctl is-active cloudflared 2>/dev/null || echo inactive',
      'echo "===NGINX_SITES==="',
      'ls -1 /etc/nginx/sites-enabled 2>/dev/null || true',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 12000);
    const tsServe = (result.stdout.match(/===TS_SERVE===\n([\s\S]*?)===CF===/)?.[1] || '').trim();
    const cfBlock = result.stdout.match(/===CF===\n([\s\S]*?)===NGINX_SITES===/)?.[1] || '';
    const sitesBlock = result.stdout.match(/===NGINX_SITES===\n([\s\S]*)$/)?.[1] || '';

    res.json({
      tailscaleServeAvailable: tsServe !== '__NO_TS__',
      tailscaleServeStatus: tsServe === '__NO_TS__' ? '' : tsServe,
      cloudflaredInstalled: /INSTALLED:1/.test(cfBlock),
      cloudflaredStatus: /^active$/m.test(cfBlock.replace(/INSTALLED:\d/, '').trim())
        ? 'active'
        : 'inactive',
      enabledSites: sitesBlock
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memeriksa status HTTPS/tunnel' });
  }
});

export default router;
