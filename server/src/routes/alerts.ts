import { Router } from 'express';
import { evaluateDeviceAlerts, sendAlertNotification } from '../alerts/watchdog';
import { alertStore } from '../store/alertStore';

const router = Router();

router.get('/:id/alerts', (req, res) => {
  res.json(alertStore.getPublic(req.params.id));
});

router.put('/:id/alerts', (req, res) => {
  try {
    const saved = alertStore.save(req.params.id, req.body || {});
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan alert' });
  }
});

router.post('/:id/alerts/test', async (req, res) => {
  try {
    const cfg = alertStore.getRaw(req.params.id);
    const msg = `[STBPanel] ✅ Tes notifikasi berhasil (${new Date().toLocaleString('id-ID')})`;
    const sentTo = await sendAlertNotification(cfg, msg);
    if (sentTo.length === 0) {
      res.status(400).json({
        error: 'Belum ada kanal notifikasi aktif atau gagal kirim. Isi Telegram Bot Token + Chat ID atau Discord Webhook.',
      });
      return;
    }
    alertStore.recordEvent(req.params.id, null, {
      severity: 'recovery',
      kind: 'test',
      message: msg,
      sentTo,
    });
    res.json({ ok: true, sentTo });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal kirim tes notifikasi' });
  }
});

router.post('/:id/alerts/check', async (req, res) => {
  try {
    const result = await evaluateDeviceAlerts(req.params.id);
    res.json({ ...result, config: alertStore.getPublic(req.params.id) });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal menjalankan pemeriksaan watchdog' });
  }
});

export default router;
