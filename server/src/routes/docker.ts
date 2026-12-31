import { Router } from 'express';
import { sshPool } from '../ssh/sshPool';
import {
  assertValidDockerAction,
  assertValidDockerRef,
  shellQuote,
} from '../utils/sanitize';

const router = Router();

// List containers, stats, and images
router.get('/:id/docker', async (req, res) => {
  try {
    const cmd = [
      'if ! command -v docker >/dev/null 2>&1; then echo "NO_DOCKER"; exit 0; fi',
      'echo "===STATUS==="',
      'systemctl is-active docker 2>/dev/null || echo inactive',
      'echo "===VERSION==="',
      'docker version --format "{{.Server.Version}}" 2>/dev/null || echo unknown',
      'echo "===CONTAINERS==="',
      'docker ps -a --format "{{.ID}}|{{.Names}}|{{.Image}}|{{.State}}|{{.Status}}|{{.Ports}}" 2>/dev/null || true',
      'echo "===STATS==="',
      'docker stats --no-stream --format "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}" 2>/dev/null || true',
      'echo "===IMAGES==="',
      'docker images --format "{{.ID}}|{{.Repository}}|{{.Tag}}|{{.Size}}|{{.CreatedSince}}" 2>/dev/null || true',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 20000);
    if (result.stdout.trim() === 'NO_DOCKER') {
      res.json({ available: false, serviceStatus: 'not-installed', version: '', containers: [], images: [] });
      return;
    }

    const statusMatch = result.stdout.match(/===STATUS===\n([^\n]+)/);
    const versionMatch = result.stdout.match(/===VERSION===\n([^\n]+)/);
    const cMatch = result.stdout.match(/===CONTAINERS===\n([\s\S]*?)===STATS===/);
    const sMatch = result.stdout.match(/===STATS===\n([\s\S]*?)===IMAGES===/);
    const iMatch = result.stdout.match(/===IMAGES===\n([\s\S]*)$/);

    const statsMap = new Map<string, { cpu: string; memUsage: string; memPerc: string }>();
    for (const line of (sMatch?.[1] || '').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const [name, cpu, memUsage, memPerc] = trimmed.split('|');
      if (name) {
        statsMap.set(name, { cpu: cpu || '0%', memUsage: memUsage || '-', memPerc: memPerc || '0%' });
      }
    }

    const containers = (cMatch?.[1] || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [id, name, image, state, status, ports] = line.split('|');
        const st = statsMap.get(name || '');
        return {
          id,
          name,
          image,
          state,
          status,
          ports: ports || '',
          cpu: st?.cpu || '-',
          memUsage: st?.memUsage || '-',
          memPerc: st?.memPerc || '-',
        };
      });

    const images = (iMatch?.[1] || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [id, repository, tag, size, created] = line.split('|');
        return { id, repository, tag, size, created };
      });

    res.json({
      available: true,
      serviceStatus: statusMatch?.[1]?.trim() || 'unknown',
      version: versionMatch?.[1]?.trim() || 'unknown',
      containers,
      images,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat Docker' });
  }
});

// Container action
router.post('/:id/docker/containers/:ref/action', async (req, res) => {
  try {
    const ref = assertValidDockerRef(req.params.ref);
    const action = assertValidDockerAction(String(req.body?.action || ''));
    const dockerCmd =
      action === 'remove' ? `docker rm -f ${shellQuote(ref)} 2>&1` : `docker ${action} ${shellQuote(ref)} 2>&1`;
    const result = await sshPool.exec(req.params.id, dockerCmd, 30000);
    if (result.code !== 0) {
      res.status(400).json({ error: result.stdout.trim() || result.stderr.trim() || 'Aksi container gagal' });
      return;
    }
    res.json({ ok: true, ref, action, output: result.stdout.trim() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menjalankan aksi container' });
  }
});

// Container logs
router.get('/:id/docker/containers/:ref/logs', async (req, res) => {
  try {
    const ref = assertValidDockerRef(req.params.ref);
    const rawLines = Number(req.query.lines || 150);
    const lines = Number.isFinite(rawLines) ? Math.max(20, Math.min(500, Math.floor(rawLines))) : 150;
    const result = await sshPool.exec(
      req.params.id,
      `docker logs --tail ${lines} ${shellQuote(ref)} 2>&1`,
      15000
    );
    res.json({ ref, lines, logs: result.stdout });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membaca log container' });
  }
});

// Remove image
router.delete('/:id/docker/images/:imageId', async (req, res) => {
  try {
    const imageId = assertValidDockerRef(req.params.imageId);
    const result = await sshPool.exec(req.params.id, `docker rmi ${shellQuote(imageId)} 2>&1`, 20000);
    if (result.code !== 0) {
      res.status(400).json({ error: result.stdout.trim() || result.stderr.trim() || 'Gagal menghapus image' });
      return;
    }
    res.json({ ok: true, imageId });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus image' });
  }
});

export default router;
