import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Router } from 'express';
import { deviceStore } from '../store/deviceStore';
import { sshPool } from '../ssh/sshPool';
import { assertValidHost, shellQuote } from '../utils/sanitize';

const router = Router();
const statusFn = (id: string) => sshPool.getStatus(id);

interface ParsedCronLine {
  lineIndex: number;
  schedule: string;
  command: string;
  enabled: boolean;
  raw: string;
}

function parseCrontab(raw: string): { lines: string[]; jobs: ParsedCronLine[] } {
  const lines = raw.split(/\r?\n/);
  const jobs: ParsedCronLine[] = [];

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    // Disabled cron entry created by panel (#DISABLED# schedule command)
    if (trimmed.startsWith('#DISABLED# ')) {
      const rest = trimmed.slice('#DISABLED# '.length).trim();
      const m = rest.match(/^(\S+\s+\S+\s+\S+\s+\S+\s+\S+|@\S+)\s+(.+)$/);
      if (m) {
        jobs.push({
          lineIndex: idx,
          schedule: m[1],
          command: m[2],
          enabled: false,
          raw: line,
        });
      }
      return;
    }

    if (trimmed.startsWith('#')) return;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(trimmed)) return;

    const m = trimmed.match(/^(\S+\s+\S+\s+\S+\s+\S+\s+\S+|@\S+)\s+(.+)$/);
    if (m) {
      jobs.push({
        lineIndex: idx,
        schedule: m[1],
        command: m[2],
        enabled: true,
        raw: line,
      });
    }
  });

  return { lines, jobs };
}

async function readCrontab(deviceId: string): Promise<string> {
  const res = await sshPool.exec(deviceId, 'crontab -l 2>/dev/null || true', 10000);
  return res.stdout;
}

async function writeCrontab(deviceId: string, content: string): Promise<void> {
  const normalized = content.endsWith('\n') ? content : `${content}\n`;
  const client = await sshPool.getClient(deviceId);
  const res = await new Promise<{ code: number; stderr: string }>((resolve, reject) => {
    client.exec('crontab - 2>&1', (err, stream) => {
      if (err) return reject(err);
      let stderr = '';
      stream.on('data', (d: Buffer) => {
        stderr += d.toString('utf8');
      });
      stream.stderr.on('data', (d: Buffer) => {
        stderr += d.toString('utf8');
      });
      stream.on('close', (code: number | null) => {
        resolve({ code: code ?? 0, stderr });
      });
      stream.end(normalized);
    });
  });

  if (res.code !== 0) {
    throw new Error(res.stderr.trim() || 'Gagal memperbarui crontab');
  }
}

// List cron jobs
router.get('/:id/cron', async (req, res) => {
  try {
    const raw = await readCrontab(req.params.id);
    const { jobs } = parseCrontab(raw);
    res.json({ jobs, raw });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal membaca crontab' });
  }
});

// Add cron job
router.post('/:id/cron', async (req, res) => {
  try {
    const schedule = String(req.body?.schedule || '').trim();
    const command = String(req.body?.command || '').trim();
    if (!schedule || !command) {
      res.status(400).json({ error: 'Schedule dan command wajib diisi' });
      return;
    }
    if (/[\r\n]/.test(schedule) || /[\r\n]/.test(command)) {
      res.status(400).json({ error: 'Schedule/command tidak boleh mengandung baris baru' });
      return;
    }
    const raw = await readCrontab(req.params.id);
    const trimmed = raw.trimEnd();
    const next = `${trimmed ? `${trimmed}\n` : ''}${schedule} ${command}\n`;
    await writeCrontab(req.params.id, next);
    res.status(201).json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah cron job' });
  }
});

// Toggle cron job enable/disable
router.post('/:id/cron/toggle', async (req, res) => {
  try {
    const lineIndex = Number(req.body?.lineIndex);
    const enable = Boolean(req.body?.enable);
    const raw = await readCrontab(req.params.id);
    const { lines } = parseCrontab(raw);

    if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= lines.length) {
      res.status(400).json({ error: 'Index cron job tidak valid' });
      return;
    }

    const current = lines[lineIndex].trim();
    if (enable && current.startsWith('#DISABLED# ')) {
      lines[lineIndex] = current.slice('#DISABLED# '.length);
    } else if (!enable && !current.startsWith('#DISABLED# ')) {
      lines[lineIndex] = `#DISABLED# ${current}`;
    }

    await writeCrontab(req.params.id, lines.join('\n'));
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal toggle cron job' });
  }
});

// Delete cron job
router.delete('/:id/cron', async (req, res) => {
  try {
    const lineIndex = Number(req.body?.lineIndex ?? req.query.lineIndex);
    const raw = await readCrontab(req.params.id);
    const { lines } = parseCrontab(raw);

    if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= lines.length) {
      res.status(400).json({ error: 'Index cron job tidak valid' });
      return;
    }

    lines.splice(lineIndex, 1);
    await writeCrontab(req.params.id, lines.join('\n'));
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus cron job' });
  }
});

// Execute cron command now
router.post('/:id/cron/run', async (req, res) => {
  try {
    const command = String(req.body?.command || '').trim();
    if (!command) {
      res.status(400).json({ error: 'Command tidak boleh kosong' });
      return;
    }
    const started = Date.now();
    const result = await sshPool.exec(req.params.id, command, 30000);
    res.json({
      ok: result.code === 0,
      code: result.code,
      durationMs: Date.now() - started,
      output: `${result.stdout}${result.stderr}`.trim() || '(no output)',
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menjalankan cron job' });
  }
});

// Open Ports viewer (ss -tulpn)
router.get('/:id/security/ports', async (req, res) => {
  try {
    const result = await sshPool.exec(req.params.id, 'ss -tulpnH 2>/dev/null || ss -tulpn 2>/dev/null', 10000);
    const ports = result.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('Netid'))
      .map((line) => {
        const parts = line.split(/\s+/);
        const proto = parts[0] || '';
        const state = parts[1] || '';
        const localAddr = parts[4] || '';
        const portMatch = localAddr.match(/:(\d+)$/);
        const procPart = parts.slice(6).join(' ');
        const procMatch = procPart.match(/\("([^"]+)"/);
        return {
          proto,
          state,
          localAddr,
          port: portMatch ? Number(portMatch[1]) : 0,
          process: procMatch ? procMatch[1] : procPart || '-',
        };
      })
      .sort((a, b) => a.port - b.port);

    res.json(ports);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal membaca open ports' });
  }
});

// Network diagnostics (ping / traceroute)
router.post('/:id/security/diag', async (req, res) => {
  try {
    const tool = req.body?.tool === 'traceroute' ? 'traceroute' : 'ping';
    const target = assertValidHost(String(req.body?.target || '1.1.1.1'));
    const qTarget = shellQuote(target);
    const cmd =
      tool === 'traceroute'
        ? `(command -v traceroute >/dev/null 2>&1 && traceroute -m 12 -w 2 ${qTarget}) || (command -v tracepath >/dev/null 2>&1 && tracepath -m 12 ${qTarget}) || echo "traceroute/tracepath tidak terpasang."`
        : `ping -c 4 -W 2 ${qTarget} 2>&1`;
    const result = await sshPool.exec(req.params.id, cmd, 25000);
    res.json({
      tool,
      target,
      ok: result.code === 0,
      output: `${result.stdout}${result.stderr}`.trim(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal diagnostik jaringan' });
  }
});

// 1-Click SSH Key Setup Wizard (generates ed25519 keypair, installs to authorized_keys, switches device profile)
router.post('/:id/security/setup-ssh-key', async (req, res) => {
  const profile = deviceStore.getById(req.params.id);
  if (!profile) {
    res.status(404).json({ error: 'Server tidak ditemukan' });
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stbpanel-key-'));
  const privPath = path.join(tmpDir, 'id_ed25519');
  const pubPath = `${privPath}.pub`;

  try {
    const comment = `stbpanel-${crypto.randomBytes(3).toString('hex')}`;
    await new Promise<void>((resolve, reject) => {
      execFile(
        'ssh-keygen',
        ['-t', 'ed25519', '-N', '', '-C', comment, '-f', privPath],
        (err) => {
          if (err) return reject(err);
          resolve();
        }
      );
    });

    const privateKey = fs.readFileSync(privPath, 'utf8');
    const publicKey = fs.readFileSync(pubPath, 'utf8').trim();
    const qPub = shellQuote(publicKey);

    const installCmd = [
      'mkdir -p ~/.ssh',
      'chmod 700 ~/.ssh',
      'touch ~/.ssh/authorized_keys',
      'chmod 600 ~/.ssh/authorized_keys',
      `grep -qxF ${qPub} ~/.ssh/authorized_keys || echo ${qPub} >> ~/.ssh/authorized_keys`,
    ].join(' && ');

    const installRes = await sshPool.exec(profile.id, installCmd, 12000);
    if (installRes.code !== 0) {
      throw new Error(installRes.stderr.trim() || 'Gagal menambahkan public key ke STB');
    }

    // Verify key authentication works BEFORE overwriting stored credentials
    const verify = await sshPool.testConnection({
      host: profile.host,
      port: profile.port,
      username: profile.username,
      authType: 'privateKey',
      secret: privateKey,
    });

    sshPool.disconnect(profile.id);
    const updated = deviceStore.update(
      profile.id,
      { authType: 'privateKey', secret: privateKey, passphrase: '' },
      statusFn
    );

    res.json({
      ok: true,
      latencyMs: verify.latencyMs,
      publicKeyFingerprint: comment,
      publicKey,
      device: updated,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal setup SSH Key' });
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
});

export default router;
