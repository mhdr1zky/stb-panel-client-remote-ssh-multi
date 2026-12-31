import { Router } from 'express';
import {
  checkDeploymentUpdates,
  getGitCommits,
  initDeployment,
  isDeploying,
  rollbackDeployment,
  runDeployment,
} from '../deploy/deployer';
import { sshPool } from '../ssh/sshPool';
import { deployStore, toPublicDeployment } from '../store/deployStore';

const router = Router();

// List all deployments for a device
router.get('/:id/deploy', (req, res) => {
  try {
    const items = deployStore.listByDevice(req.params.id).map((item) => ({
      ...item,
      status: isDeploying(item.id) ? 'deploying' : item.status,
    }));
    res.json({ deployments: items });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat daftar deploy' });
  }
});

// Create a new GitHub deployment config
router.post('/:id/deploy', (req, res) => {
  try {
    const created = deployStore.create({
      deviceId: req.params.id,
      name: String(req.body?.name || ''),
      siteName: req.body?.siteName ? String(req.body.siteName) : undefined,
      repoUrl: String(req.body?.repoUrl || ''),
      branch: String(req.body?.branch || 'main'),
      targetPath: String(req.body?.targetPath || ''),
      authMode: req.body?.authMode,
      token: req.body?.token ? String(req.body.token) : undefined,
      deployKeyPath: req.body?.deployKeyPath ? String(req.body.deployKeyPath) : undefined,
      chownUser: req.body?.chownUser ? String(req.body.chownUser) : undefined,
      preservePaths: Array.isArray(req.body?.preservePaths) ? req.body.preservePaths : undefined,
      postDeployCommands: Array.isArray(req.body?.postDeployCommands)
        ? req.body.postDeployCommands
        : undefined,
      autoCheckEnabled: Boolean(req.body?.autoCheckEnabled),
      autoCheckIntervalSec: req.body?.autoCheckIntervalSec,
      autoDeploy: Boolean(req.body?.autoDeploy),
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat konfigurasi deploy' });
  }
});

// Generate or read ed25519 Deploy Key on STB (read-only key for GitHub Repo Deploy Keys)
router.post('/:id/deploy/generate-key', async (req, res) => {
  try {
    const cmd = [
      'set -e',
      'KEY="$HOME/.ssh/stbpanel_deploy_ed25519"',
      'mkdir -p "$HOME/.ssh"',
      'chmod 700 "$HOME/.ssh"',
      'if [ ! -f "$KEY" ]; then',
      '  ssh-keygen -t ed25519 -N "" -C "stbpanel-deploy@$(hostname)" -f "$KEY" >/dev/null 2>&1',
      'fi',
      'chmod 600 "$KEY"',
      'chmod 644 "$KEY.pub"',
      'echo "KEY_PATH:~/.ssh/stbpanel_deploy_ed25519"',
      'echo "===PUBKEY==="',
      'cat "$KEY.pub"',
      'echo "===FP==="',
      'ssh-keygen -lf "$KEY.pub" 2>/dev/null || true',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 15000);
    if (result.code !== 0) {
      res.status(400).json({ error: `Gagal membuat SSH Deploy Key: ${result.stderr || result.stdout}` });
      return;
    }

    const pubKey = (result.stdout.match(/===PUBKEY===\n([\s\S]*?)===FP===/)?.[1] || '').trim();
    const fp = (result.stdout.match(/===FP===\n([\s\S]*)$/)?.[1] || '').trim();
    res.json({
      ok: true,
      keyPath: '~/.ssh/stbpanel_deploy_ed25519',
      publicKey: pubKey,
      fingerprint: fp,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat deploy key' });
  }
});

// Update deployment config
router.put('/:id/deploy/:depId', (req, res) => {
  try {
    const existing = deployStore.getRawById(req.params.depId);
    if (!existing || existing.deviceId !== req.params.id) {
      res.status(404).json({ error: 'Konfigurasi deploy tidak ditemukan' });
      return;
    }
    const updated = deployStore.update(req.params.depId, {
      name: req.body?.name,
      siteName: req.body?.siteName,
      repoUrl: req.body?.repoUrl,
      branch: req.body?.branch,
      targetPath: req.body?.targetPath,
      authMode: req.body?.authMode,
      token: req.body?.token,
      clearToken: req.body?.clearToken,
      deployKeyPath: req.body?.deployKeyPath,
      chownUser: req.body?.chownUser,
      preservePaths: req.body?.preservePaths,
      postDeployCommands: req.body?.postDeployCommands,
      autoCheckEnabled: req.body?.autoCheckEnabled,
      autoCheckIntervalSec: req.body?.autoCheckIntervalSec,
      autoDeploy: req.body?.autoDeploy,
    });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui konfigurasi' });
  }
});

// Delete deployment config (does not delete website files on STB)
router.delete('/:id/deploy/:depId', (req, res) => {
  try {
    const existing = deployStore.getRawById(req.params.depId);
    if (!existing || existing.deviceId !== req.params.id) {
      res.status(404).json({ error: 'Konfigurasi deploy tidak ditemukan' });
      return;
    }
    deployStore.delete(req.params.depId);
    res.json({ ok: true, id: req.params.depId });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus konfigurasi' });
  }
});

// Clone fresh or safely adopt an existing folder on STB
router.post('/:id/deploy/:depId/init', async (req, res) => {
  try {
    const existing = deployStore.getRawById(req.params.depId);
    if (!existing || existing.deviceId !== req.params.id) {
      res.status(404).json({ error: 'Konfigurasi deploy tidak ditemukan' });
      return;
    }
    const adoptExisting = req.body?.adoptExisting !== false;
    const entry = await initDeployment(req.params.depId, adoptExisting);
    const updated = deployStore.getRawById(req.params.depId);
    res.status(entry.ok ? 200 : 400).json({
      ok: entry.ok,
      entry,
      deployment: updated ? toPublicDeployment(updated) : null,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal init/adopt repo' });
  }
});

// Check for new commits on GitHub
router.post('/:id/deploy/:depId/check', async (req, res) => {
  try {
    const existing = deployStore.getRawById(req.params.depId);
    if (!existing || existing.deviceId !== req.params.id) {
      res.status(404).json({ error: 'Konfigurasi deploy tidak ditemukan' });
      return;
    }
    const check = await checkDeploymentUpdates(req.params.depId);
    const updated = deployStore.getRawById(req.params.depId);
    res.json({
      ...check,
      deployment: updated ? toPublicDeployment(updated) : null,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memeriksa update GitHub' });
  }
});

// Pull & deploy latest commit
router.post('/:id/deploy/:depId/run', async (req, res) => {
  try {
    const existing = deployStore.getRawById(req.params.depId);
    if (!existing || existing.deviceId !== req.params.id) {
      res.status(404).json({ error: 'Konfigurasi deploy tidak ditemukan' });
      return;
    }
    const entry = await runDeployment(req.params.depId, 'manual');
    const updated = deployStore.getRawById(req.params.depId);
    res.status(entry.ok ? 200 : 400).json({
      ok: entry.ok,
      entry,
      deployment: updated ? toPublicDeployment(updated) : null,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menjalankan deploy' });
  }
});

// Rollback to previous commit or selected SHA
router.post('/:id/deploy/:depId/rollback', async (req, res) => {
  try {
    const existing = deployStore.getRawById(req.params.depId);
    if (!existing || existing.deviceId !== req.params.id) {
      res.status(404).json({ error: 'Konfigurasi deploy tidak ditemukan' });
      return;
    }
    const sha = req.body?.sha ? String(req.body.sha) : undefined;
    const entry = await rollbackDeployment(req.params.depId, sha);
    const updated = deployStore.getRawById(req.params.depId);
    res.status(entry.ok ? 200 : 400).json({
      ok: entry.ok,
      entry,
      deployment: updated ? toPublicDeployment(updated) : null,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal rollback repo' });
  }
});

// Get deploy history + recent git commits from STB
router.get('/:id/deploy/:depId/history', async (req, res) => {
  try {
    const existing = deployStore.getRawById(req.params.depId);
    if (!existing || existing.deviceId !== req.params.id) {
      res.status(404).json({ error: 'Konfigurasi deploy tidak ditemukan' });
      return;
    }
    const commits = await getGitCommits(existing).catch(() => []);
    res.json({
      history: existing.history || [],
      commits,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memuat riwayat deploy' });
  }
});

export default router;
