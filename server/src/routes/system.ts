import { Router } from 'express';
import { collectMetrics } from '../metrics/collector';
import { deviceStore } from '../store/deviceStore';
import { sshPool } from '../ssh/sshPool';
import type { ServiceItem } from '../types';
import {
  assertValidGovernor,
  assertValidPowerAction,
  assertValidServiceAction,
  assertValidServiceName,
  shellQuote,
} from '../utils/sanitize';

const router = Router();

router.get('/:id/overview', async (req, res) => {
  try {
    const profile = deviceStore.getById(req.params.id);
    if (!profile) {
      res.status(404).json({ error: 'Server tidak ditemukan' });
      return;
    }
    const metrics = await collectMetrics(profile.id, profile.pinnedServices);
    res.json(metrics);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal mengambil metrik STB' });
  }
});

router.post('/:id/governor', async (req, res) => {
  try {
    const governor = assertValidGovernor(String(req.body?.governor || ''));
    const qGov = shellQuote(governor);
    const cmd = `for f in /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor; do [ -w "$f" ] && echo ${qGov} > "$f"; done; cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor 2>/dev/null`;
    const result = await sshPool.exec(req.params.id, cmd, 10000);
    if (result.code !== 0) {
      throw new Error(result.stderr.trim() || 'Gagal mengganti CPU governor');
    }
    res.json({ ok: true, governor: result.stdout.trim() || governor });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengganti CPU governor' });
  }
});

router.post('/:id/power', async (req, res) => {
  try {
    const action = assertValidPowerAction(String(req.body?.action || ''));
    let cmd = '';
    switch (action) {
      case 'drop_caches':
        cmd = 'sync && echo 3 > /proc/sys/vm/drop_caches';
        break;
      case 'sync_ntp':
        cmd = 'chronyc makestep 2>/dev/null || timedatectl set-ntp true 2>/dev/null || echo "Synced"';
        break;
      case 'restart_network':
        cmd =
          "nohup sh -c 'sleep 1; systemctl restart NetworkManager 2>/dev/null || systemctl restart networking' >/dev/null 2>&1 &";
        break;
      case 'reboot':
        cmd = "nohup sh -c 'sleep 1; reboot' >/dev/null 2>&1 &";
        break;
      case 'shutdown':
        cmd = "nohup sh -c 'sleep 1; poweroff' >/dev/null 2>&1 &";
        break;
    }

    const result = await sshPool.exec(req.params.id, cmd, 10000);
    if (action === 'reboot' || action === 'shutdown') {
      sshPool.disconnect(req.params.id);
    }
    res.json({
      ok: true,
      action,
      output: result.stdout.trim() || result.stderr.trim() || 'Perintah berhasil dikirim',
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menjalankan aksi power' });
  }
});

router.get('/:id/services', async (req, res) => {
  try {
    const profile = deviceStore.getById(req.params.id);
    if (!profile) {
      res.status(404).json({ error: 'Server tidak ditemukan' });
      return;
    }
    const pinnedSet = new Set(profile.pinnedServices);
    const cmd = 'systemctl list-units --type=service --all --no-pager --no-legend --plain 2>/dev/null';
    const result = await sshPool.exec(req.params.id, cmd, 15000);

    const services: ServiceItem[] = [];
    for (const line of result.stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const match = trimmed.match(/^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/);
      if (!match) continue;
      const unit = match[1];
      services.push({
        unit,
        load: match[2],
        active: match[3],
        sub: match[4],
        description: match[5] || '',
        pinned: pinnedSet.has(unit),
      });
    }

    services.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.active === 'failed' && b.active !== 'failed') return -1;
      if (b.active === 'failed' && a.active !== 'failed') return 1;
      if (a.active === 'active' && b.active !== 'active') return -1;
      if (b.active === 'active' && a.active !== 'active') return 1;
      return a.unit.localeCompare(b.unit);
    });

    res.json(services);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat daftar layanan' });
  }
});

router.post('/:id/services/:unit/action', async (req, res) => {
  try {
    const unit = assertValidServiceName(req.params.unit);
    const action = assertValidServiceAction(String(req.body?.action || ''));
    const cmd = `systemctl ${action} ${shellQuote(unit)} 2>&1; echo "STATE:$(systemctl is-active ${shellQuote(unit)} 2>/dev/null || echo unknown)"`;
    const result = await sshPool.exec(req.params.id, cmd, 20000);
    const stateMatch = result.stdout.match(/STATE:(\S+)/);
    const state = stateMatch ? stateMatch[1] : 'unknown';

    if (result.code !== 0 && state === 'unknown') {
      throw new Error(result.stdout.trim() || result.stderr.trim() || 'Aksi gagal');
    }

    res.json({
      ok: true,
      unit,
      action,
      active: state,
      output: result.stdout.replace(/STATE:\S+/g, '').trim(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menjalankan aksi service' });
  }
});

router.get('/:id/services/:unit/logs', async (req, res) => {
  try {
    const unit = assertValidServiceName(req.params.unit);
    const rawLines = Number(req.query.lines || 100);
    const lines = Number.isFinite(rawLines) ? Math.max(10, Math.min(500, Math.floor(rawLines))) : 100;
    const cmd = `journalctl -u ${shellQuote(unit)} -n ${lines} --no-pager 2>&1`;
    const result = await sshPool.exec(req.params.id, cmd, 15000);
    res.json({ unit, lines, logs: result.stdout });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membaca log service' });
  }
});

export default router;
