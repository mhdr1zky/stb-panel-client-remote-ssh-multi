import { Router } from 'express';
import { sshPool } from '../ssh/sshPool';
import { assertValidCleanupAction } from '../utils/sanitize';

const router = Router();

// Network insights: Tailscale status + vnStat JSON
router.get('/:id/network/insights', async (req, res) => {
  try {
    const cmd = [
      'echo "===TAILSCALE==="',
      'tailscale status --json 2>/dev/null || echo "{}"',
      'echo ""',
      'echo "===VNSTAT==="',
      'vnstat --json 2>/dev/null || echo "{}"',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 15000);
    const tsMatch = result.stdout.match(/===TAILSCALE===\n([\s\S]*?)===VNSTAT===/);
    const vnMatch = result.stdout.match(/===VNSTAT===\n([\s\S]*)$/);

    let tailscale: unknown = null;
    let vnstat: unknown = null;
    try {
      const parsed = JSON.parse((tsMatch?.[1] || '{}').trim());
      if (parsed && parsed.BackendState) {
        const peers = parsed.Peer
          ? Object.values(parsed.Peer).map((p: any) => ({
              id: p.ID,
              hostName: p.HostName,
              dnsName: p.DNSName,
              os: p.OS,
              ips: p.TailscaleIPs || [],
              online: Boolean(p.Online),
              active: Boolean(p.Active),
              relay: p.Relay || '',
              curAddr: p.CurAddr || '',
              rxBytes: p.RxBytes || 0,
              txBytes: p.TxBytes || 0,
            }))
          : [];
        tailscale = {
          version: parsed.Version || '',
          backendState: parsed.BackendState,
          ips: parsed.TailscaleIPs || [],
          self: parsed.Self
            ? {
                hostName: parsed.Self.HostName,
                dnsName: parsed.Self.DNSName,
                os: parsed.Self.OS,
                online: Boolean(parsed.Self.Online),
              }
            : null,
          peers,
        };
      }
    } catch {
      tailscale = null;
    }

    try {
      const parsedVn = JSON.parse((vnMatch?.[1] || '{}').trim());
      if (parsedVn && Array.isArray(parsedVn.interfaces)) {
        vnstat = parsedVn;
      }
    } catch {
      vnstat = null;
    }

    res.json({ tailscale, vnstat });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat data jaringan' });
  }
});

// eMMC Storage analyzer (top directories on / without crossing filesystems)
router.get('/:id/storage/analyze', async (req, res) => {
  try {
    const cmd = [
      'echo "===ROOT_DF==="',
      'df -P -B1 / 2>/dev/null | tail -n 1',
      'echo "===DIRS==="',
      'du -x -B1 --max-depth=1 / 2>/dev/null | sort -rn | head -n 12',
      'echo "===CLEANABLE==="',
      'echo "apt_cache|$(du -sb /var/cache/apt/archives 2>/dev/null | awk \'{print $1}\' || echo 0)"',
      'echo "journal|$(journalctl --disk-usage 2>/dev/null | grep -oE "[0-9.]+[KMGT]?" | head -n1 || echo 0)"',
      'echo "tmp|$(du -sb /tmp 2>/dev/null | awk \'{print $1}\' || echo 0)"',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 30000);
    const dfMatch = result.stdout.match(/===ROOT_DF===\n([^\n]+)/);
    const dirsMatch = result.stdout.match(/===DIRS===\n([\s\S]*?)===CLEANABLE===/);
    const cleanMatch = result.stdout.match(/===CLEANABLE===\n([\s\S]*)$/);

    let rootDisk = { sizeBytes: 0, usedBytes: 0, availBytes: 0, usePercent: 0 };
    if (dfMatch?.[1]) {
      const p = dfMatch[1].trim().split(/\s+/);
      const sizeBytes = Number(p[1]) || 0;
      const usedBytes = Number(p[2]) || 0;
      const availBytes = Number(p[3]) || 0;
      rootDisk = {
        sizeBytes,
        usedBytes,
        availBytes,
        usePercent: sizeBytes > 0 ? Math.round((usedBytes / sizeBytes) * 1000) / 10 : 0,
      };
    }

    const topDirs = (dirsMatch?.[1] || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [bytesStr, pathStr] = l.split(/\s+/, 2);
        return { path: pathStr || '/', sizeBytes: Number(bytesStr) || 0 };
      })
      .filter((d) => d.path !== '/' && d.sizeBytes > 0);

    const cleanable: Record<string, string> = {};
    for (const line of (cleanMatch?.[1] || '').split(/\r?\n/)) {
      const [k, v] = line.trim().split('|');
      if (k) cleanable[k] = v || '0';
    }

    res.json({
      rootDisk,
      topDirs,
      cleanable: {
        aptCacheBytes: Number(cleanable.apt_cache) || 0,
        journalUsage: cleanable.journal || '0',
        tmpBytes: Number(cleanable.tmp) || 0,
      },
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal menganalisis eMMC' });
  }
});

// 1-Click Safe Cleanup
router.post('/:id/storage/cleanup', async (req, res) => {
  try {
    const action = assertValidCleanupAction(String(req.body?.action || ''));
    let cmd = '';
    switch (action) {
      case 'apt_clean':
        cmd = 'apt-get clean 2>&1 && echo "APT cache dibersihkan."';
        break;
      case 'apt_autoremove':
        cmd = 'DEBIAN_FRONTEND=noninteractive apt-get autoremove -y 2>&1';
        break;
      case 'journal_vacuum':
        cmd = 'journalctl --vacuum-size=50M 2>&1';
        break;
      case 'docker_prune':
        cmd = 'command -v docker >/dev/null 2>&1 && docker system prune -f 2>&1 || echo "Docker tidak terpasang."';
        break;
      case 'tmp_clean':
        cmd = 'find /tmp -mindepth 1 -maxdepth 1 -mtime +1 -exec rm -rf {} + 2>&1 && echo "File /tmp lama (>1 hari) dibersihkan."';
        break;
    }

    const result = await sshPool.exec(req.params.id, cmd, 60000);
    res.json({
      ok: result.code === 0,
      action,
      output: `${result.stdout}${result.stderr}`.trim() || 'Selesai.',
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menjalankan cleanup' });
  }
});

export default router;
