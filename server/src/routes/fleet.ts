import { Router } from 'express';
import { deviceStore } from '../store/deviceStore';
import { sshPool } from '../ssh/sshPool';
import { assertValidPowerAction } from '../utils/sanitize';

const router = Router();
const statusFn = (id: string) => sshPool.getStatus(id);

// Probe all saved STBs concurrently for Fleet Overview
router.get('/summary', async (_req, res) => {
  const devices = deviceStore.listPublic(statusFn);

  const probeCmd = [
    'hostname 2>/dev/null || echo unknown',
    '(grep -m1 "^PRETTY_NAME=" /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d \'"\') || uname -s',
    'cat /proc/uptime 2>/dev/null | awk \'{print $1}\' || echo 0',
    'cat /proc/loadavg 2>/dev/null | awk \'{print $1}\' || echo 0',
    'awk \'/MemTotal/{t=$2} /MemAvailable/{a=$2} END{if(t>0) printf "%.1f", ((t-a)/t)*100; else print 0}\' /proc/meminfo 2>/dev/null || echo 0',
    'df -P / 2>/dev/null | tail -n1 | awk \'{gsub("%","",$5); print $5}\' || echo 0',
    'cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || echo ""',
    'ip -brief addr 2>/dev/null | awk \'/tailscale0|eth0|wlan0/{print $1":"$3}\' | tr \'\\n\' \',\' || echo ""',
  ].join('; echo "---F---"; ');

  const results = await Promise.allSettled(
    devices.map(async (device) => {
      const started = Date.now();
      const execRes = await sshPool.exec(device.id, probeCmd, 8000);
      const latencyMs = Date.now() - started;
      const parts = execRes.stdout.split('---F---').map((s) => s.trim());
      const rawTemp = Number(parts[6]);
      const tempC =
        Number.isFinite(rawTemp) && rawTemp > 0
          ? Math.round((rawTemp > 1000 ? rawTemp / 1000 : rawTemp) * 10) / 10
          : null;

      return {
        device,
        online: true,
        latencyMs,
        hostname: parts[0] || device.host,
        os: parts[1] || 'Linux',
        uptimeSec: Math.floor(Number(parts[2]) || 0),
        load1m: Number(parts[3]) || 0,
        ramPercent: Number(parts[4]) || 0,
        diskPercent: Number(parts[5]) || 0,
        tempC,
        ips: (parts[7] || '').split(',').filter(Boolean),
        error: null as string | null,
      };
    })
  );

  const summary = results.map((r, idx) => {
    if (r.status === 'fulfilled') return r.value;
    return {
      device: devices[idx],
      online: false,
      latencyMs: null,
      hostname: devices[idx].host,
      os: '',
      uptimeSec: 0,
      load1m: 0,
      ramPercent: 0,
      diskPercent: 0,
      tempC: null,
      ips: [],
      error: r.reason instanceof Error ? r.reason.message : 'Offline / tidak terjangkau',
    };
  });

  res.json(summary);
});

// Run a shell command concurrently on multiple STBs
router.post('/batch-command', async (req, res) => {
  try {
    const deviceIds: string[] = Array.isArray(req.body?.deviceIds)
      ? req.body.deviceIds.map(String)
      : [];
    const command = String(req.body?.command || '').trim();

    if (deviceIds.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu STB' });
      return;
    }
    if (!command) {
      res.status(400).json({ error: 'Perintah tidak boleh kosong' });
      return;
    }

    const devices = deviceStore.listPublic(statusFn);
    const byId = new Map(devices.map((d) => [d.id, d]));

    const settled = await Promise.all(
      deviceIds.map(async (id) => {
        const meta = byId.get(id);
        const name = meta?.name || id;
        const started = Date.now();
        try {
          const out = await sshPool.exec(id, command, 30000);
          return {
            deviceId: id,
            name,
            host: meta?.host || '',
            ok: out.code === 0,
            code: out.code,
            stdout: out.stdout,
            stderr: out.stderr,
            durationMs: Date.now() - started,
            error: null as string | null,
          };
        } catch (err) {
          return {
            deviceId: id,
            name,
            host: meta?.host || '',
            ok: false,
            code: -1,
            stdout: '',
            stderr: '',
            durationMs: Date.now() - started,
            error: err instanceof Error ? err.message : 'Gagal eksekusi',
          };
        }
      })
    );

    res.json({ command, results: settled });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal batch command' });
  }
});

// Run allowlisted power action concurrently on multiple STBs
router.post('/batch-power', async (req, res) => {
  try {
    const deviceIds: string[] = Array.isArray(req.body?.deviceIds)
      ? req.body.deviceIds.map(String)
      : [];
    const action = assertValidPowerAction(String(req.body?.action || ''));

    if (deviceIds.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu STB' });
      return;
    }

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

    const devices = deviceStore.listPublic(statusFn);
    const byId = new Map(devices.map((d) => [d.id, d]));

    const results = await Promise.all(
      deviceIds.map(async (id) => {
        const meta = byId.get(id);
        const name = meta?.name || id;
        try {
          await sshPool.exec(id, cmd, 10000);
          if (action === 'reboot' || action === 'shutdown') {
            sshPool.disconnect(id);
          }
          return { deviceId: id, name, ok: true, error: null as string | null };
        } catch (err) {
          return {
            deviceId: id,
            name,
            ok: false,
            error: err instanceof Error ? err.message : 'Gagal mengirim aksi',
          };
        }
      })
    );

    res.json({ action, results });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal batch power' });
  }
});

export default router;
