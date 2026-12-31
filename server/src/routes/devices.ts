import { Router } from 'express';
import { deviceStore } from '../store/deviceStore';
import { sshPool } from '../ssh/sshPool';
import { assertValidServiceName } from '../utils/sanitize';

const router = Router();
const statusFn = (id: string) => sshPool.getStatus(id);

router.get('/', (_req, res) => {
  res.json(deviceStore.listPublic(statusFn));
});

router.post('/test', async (req, res) => {
  try {
    const { host, port = 22, username, authType = 'password', secret, passphrase, deviceId } = req.body ?? {};
    let resolvedSecret = secret;
    let resolvedPassphrase = passphrase;

    if ((!resolvedSecret || resolvedSecret.length === 0) && deviceId) {
      const existing = deviceStore.getById(String(deviceId));
      if (!existing) {
        res.status(404).json({ error: 'Server tidak ditemukan' });
        return;
      }
      resolvedSecret = existing.secret;
      if (resolvedPassphrase === undefined) {
        resolvedPassphrase = existing.passphrase;
      }
    }

    if (!host || !username || !resolvedSecret) {
      res.status(400).json({ error: 'Host, username, dan password/private key wajib diisi' });
      return;
    }

    const result = await sshPool.testConnection({
      host: String(host),
      port: Number(port),
      username: String(username),
      authType: authType === 'privateKey' ? 'privateKey' : 'password',
      secret: String(resolvedSecret),
      passphrase: resolvedPassphrase ? String(resolvedPassphrase) : undefined,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal terhubung ke SSH' });
  }
});

router.post('/', (req, res) => {
  try {
    const {
      name,
      host,
      port = 22,
      username,
      authType = 'password',
      secret,
      passphrase,
      group,
      notes,
      pinnedServices,
    } = req.body ?? {};
    const created = deviceStore.create(
      {
        name: String(name || ''),
        host: String(host || ''),
        port: Number(port),
        username: String(username || ''),
        authType: authType === 'privateKey' ? 'privateKey' : 'password',
        secret: String(secret || ''),
        passphrase: passphrase ? String(passphrase) : undefined,
        group: group ? String(group) : '',
        notes: notes ? String(notes) : '',
        pinnedServices: Array.isArray(pinnedServices) ? pinnedServices.map(String) : undefined,
      },
      statusFn
    );
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan server' });
  }
});

router.post('/bulk', (req, res) => {
  try {
    const items = req.body?.devices;
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Daftar server bulk tidak boleh kosong' });
      return;
    }
    const created: ReturnType<typeof deviceStore.create>[] = [];
    const errors: Array<{ index: number; host?: string; error: string }> = [];

    items.forEach((raw, idx) => {
      try {
        const entry = deviceStore.create(
          {
            name: String(raw?.name || ''),
            host: String(raw?.host || ''),
            port: Number(raw?.port || 22),
            username: String(raw?.username || 'root'),
            authType: raw?.authType === 'privateKey' ? 'privateKey' : 'password',
            secret: String(raw?.secret || ''),
            passphrase: raw?.passphrase ? String(raw.passphrase) : undefined,
            group: raw?.group ? String(raw.group) : '',
            notes: raw?.notes ? String(raw.notes) : '',
          },
          statusFn
        );
        created.push(entry);
      } catch (err) {
        errors.push({
          index: idx + 1,
          host: raw?.host ? String(raw.host) : undefined,
          error: err instanceof Error ? err.message : 'Gagal menambah server',
        });
      }
    });

    res.status(201).json({ created, errors });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal bulk import server' });
  }
});

router.put('/:id', (req, res) => {
  try {
    const { name, host, port, username, authType, secret, passphrase, group, notes, pinnedServices } =
      req.body ?? {};
    sshPool.disconnect(req.params.id);
    const updated = deviceStore.update(
      req.params.id,
      {
        name: name !== undefined ? String(name) : undefined,
        host: host !== undefined ? String(host) : undefined,
        port: port !== undefined ? Number(port) : undefined,
        username: username !== undefined ? String(username) : undefined,
        authType: authType !== undefined ? (authType === 'privateKey' ? 'privateKey' : 'password') : undefined,
        secret: secret !== undefined && String(secret).length > 0 ? String(secret) : undefined,
        passphrase: passphrase !== undefined ? String(passphrase) : undefined,
        group: group !== undefined ? String(group) : undefined,
        notes: notes !== undefined ? String(notes) : undefined,
        pinnedServices: Array.isArray(pinnedServices) ? pinnedServices.map(String) : undefined,
      },
      statusFn
    );
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui server' });
  }
});

router.put('/:id/pinned-services', (req, res) => {
  try {
    const raw = req.body?.services;
    if (!Array.isArray(raw)) {
      res.status(400).json({ error: 'Field services harus berupa array' });
      return;
    }
    const clean = raw.map((s) => assertValidServiceName(String(s)));
    const updated = deviceStore.updatePinnedServices(req.params.id, clean, statusFn);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui pinned services' });
  }
});

router.delete('/:id', (req, res) => {
  sshPool.disconnect(req.params.id);
  const removed = deviceStore.delete(req.params.id);
  if (!removed) {
    res.status(404).json({ error: 'Server tidak ditemukan' });
    return;
  }
  res.json({ ok: true });
});

router.post('/:id/connect', async (req, res) => {
  try {
    await sshPool.getClient(req.params.id);
    res.json({ ok: true, status: sshPool.getStatus(req.params.id) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal terhubung' });
  }
});

router.post('/:id/disconnect', (req, res) => {
  sshPool.disconnect(req.params.id);
  res.json({ ok: true, status: sshPool.getStatus(req.params.id) });
});

export default router;
