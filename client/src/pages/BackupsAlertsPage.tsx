import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Bell,
  CheckCircle2,
  CloudUpload,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatBytes } from '../api';
import type { AlertConfig, BackupConfig } from '../types';

interface BackupsAlertsPageProps {
  deviceId: string;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export function BackupsAlertsPage({ deviceId, onNotify }: BackupsAlertsPageProps) {
  const [subTab, setSubTab] = useState<'backups' | 'alerts'>('backups');
  const [backups, setBackups] = useState<BackupConfig[]>([]);
  const [targets, setTargets] = useState<{
    rcloneInstalled: boolean;
    rcloneRemotes: string[];
    mounts: Array<{ mountPoint: string; fstype: string; source: string }>;
  }>({ rcloneInstalled: false, rcloneRemotes: [], mounts: [] });
  const [alertCfg, setAlertCfg] = useState<AlertConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // New backup modal
  const [newOpen, setNewOpen] = useState(false);
  const [bkpName, setBkpName] = useState('Backup Harian STB');
  const [bkpSchedule, setBkpSchedule] = useState<'daily' | 'weekly'>('daily');
  const [bkpHour, setBkpHour] = useState(2);
  const [bkpDbs, setBkpDbs] = useState('');
  const [bkpNginx, setBkpNginx] = useState(true);
  const [bkpEnv, setBkpEnv] = useState('/var/www/saham/.env\n/var/www/html/umpeg/.env');
  const [bkpMount, setBkpMount] = useState('');
  const [bkpRclone, setBkpRclone] = useState('');
  const [bkpKeep, setBkpKeep] = useState(7);

  // Alert secret inputs
  const [tgToken, setTgToken] = useState('');
  const [discordUrl, setDiscordUrl] = useState('');
  const [watchedText, setWatchedText] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, tRes, aRes] = await Promise.all([
        api.listBackups(deviceId),
        api.getBackupTargets(deviceId).catch(() => ({
          rcloneInstalled: false,
          rcloneRemotes: [],
          mounts: [],
        })),
        api.getAlertConfig(deviceId),
      ]);
      setBackups(bRes.backups);
      setTargets(tRes);
      setAlertCfg(aRes);
      setWatchedText(aRes.watchedServices.join('\n'));
      if (!bkpMount && tRes.mounts[0]) setBkpMount(tRes.mounts[0].mountPoint);
      if (!bkpRclone && tRes.rcloneRemotes[0]) setBkpRclone(`${tRes.rcloneRemotes[0]}stb-backups`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat Backups & Alerts');
    } finally {
      setLoading(false);
    }
  }, [deviceId, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createBackup(deviceId, {
        name: bkpName.trim(),
        enabled: true,
        schedule: bkpSchedule,
        hour: bkpHour,
        minute: 0,
        databases: bkpDbs
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        includeNginx: bkpNginx,
        includeEnvPaths: bkpEnv
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        targetLocalMount: bkpMount || undefined,
        rcloneRemote: bkpRclone.trim() || undefined,
        keepLast: bkpKeep,
      });
      setNewOpen(false);
      onNotify('success', 'Jadwal auto-backup disimpan');
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat backup config');
    } finally {
      setBusy(false);
    }
  };

  const handleRunBackup = async (id: string) => {
    setBusy(true);
    try {
      const res = await api.runBackupNow(deviceId, id);
      if (res.ok) {
        onNotify('success', `Backup selesai: ${res.entry.fileName} (${formatBytes(res.entry.sizeBytes)})`);
      } else {
        onNotify('error', `Backup gagal: ${res.entry.output.slice(0, 120)}`);
      }
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menjalankan backup');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAlert = async () => {
    if (!alertCfg) return;
    setBusy(true);
    try {
      const saved = await api.saveAlertConfig(deviceId, {
        ...alertCfg,
        watchedServices: watchedText
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        telegramToken: tgToken.trim() || undefined,
        discordWebhook: discordUrl.trim() || undefined,
      });
      setAlertCfg(saved);
      setTgToken('');
      setDiscordUrl('');
      onNotify('success', 'Pengaturan Alert & Watchdog disimpan');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan alert');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-100">
            <Archive className="h-5 w-5 text-cyan-400" />
            Backups &amp; Alerts
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Auto-backup MariaDB + Nginx + <code>.env</code> ke USB/rclone &amp; watchdog notifikasi
            Telegram/Discord.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {subTab === 'backups' && (
            <button
              onClick={() => setNewOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Jadwal
            </button>
          )}
          <button
            onClick={() => void loadAll()}
            disabled={loading}
            className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex gap-2 border-b border-slate-800 pb-2">
        <button
          onClick={() => setSubTab('backups')}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            subTab === 'backups'
              ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-inset ring-cyan-500/30'
              : 'text-slate-400 hover:bg-slate-800'
          }`}
        >
          <CloudUpload className="h-3.5 w-3.5" />
          Auto-Backup ({backups.length})
        </button>
        <button
          onClick={() => setSubTab('alerts')}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            subTab === 'alerts'
              ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-inset ring-cyan-500/30'
              : 'text-slate-400 hover:bg-slate-800'
          }`}
        >
          <Bell className="h-3.5 w-3.5" />
          Alerts &amp; Watchdog
        </button>
      </div>

      {subTab === 'backups' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4 text-xs">
              <div className="font-semibold text-slate-200">rclone Cloud Remote</div>
              <div className="mt-1 text-slate-400">
                {targets.rcloneInstalled
                  ? targets.rcloneRemotes.length > 0
                    ? `Terdeteksi: ${targets.rcloneRemotes.join(', ')}`
                    : 'rclone terpasang, belum ada remote (jalankan rclone config di Terminal)'
                  : 'rclone belum terpasang di STB'}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4 text-xs">
              <div className="font-semibold text-slate-200">Mount USB Aktif (/mnt/*)</div>
              <div className="mt-1 text-slate-400">
                {targets.mounts.length > 0
                  ? targets.mounts.map((m) => m.mountPoint).join(', ')
                  : 'Belum ada disk USB ter-mount'}
              </div>
            </div>
          </div>

          {backups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-[#0f172a]/70 p-8 text-center text-xs text-slate-400">
              Belum ada jadwal auto-backup. Klik <strong>Tambah Jadwal</strong> untuk mulai.
            </div>
          ) : (
            backups.map((b) => (
              <div
                key={b.id}
                className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-100">{b.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          b.enabled
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {b.enabled ? `${b.schedule} @ ${String(b.hour).padStart(2, '0')}:00` : 'Paused'}
                      </span>
                    </div>
                    <div className="mt-1 space-x-3 font-mono text-[11px] text-slate-400">
                      <span>DB: {b.databases.length ? b.databases.join(', ') : 'Semua Non-Sistem'}</span>
                      {b.targetLocalMount && <span>USB: {b.targetLocalMount}/{b.targetLocalSubdir}</span>}
                      {b.rcloneRemote && <span>Cloud: {b.rcloneRemote}</span>}
                    </div>
                    {b.history[0] && (
                      <div className="mt-1.5 text-[11px] text-slate-500">
                        Terakhir: {b.history[0].ok ? '✅' : '❌'} {b.history[0].fileName} (
                        {formatBytes(b.history[0].sizeBytes)})
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => void handleRunBackup(b.id)}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Backup Now
                    </button>
                    <button
                      onClick={async () => {
                        await api.deleteBackup(deviceId, b.id);
                        onNotify('success', 'Jadwal backup dihapus');
                        await loadAll();
                      }}
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        alertCfg && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <input
                    type="checkbox"
                    checked={alertCfg.enabled}
                    onChange={(e) => setAlertCfg({ ...alertCfg, enabled: e.target.checked })}
                    className="accent-cyan-500"
                  />
                  Aktifkan Monitoring Watchdog
                </label>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const r = await api.checkAlertsNow(deviceId);
                        setAlertCfg(r.config);
                        onNotify(
                          'success',
                          `Cek selesai: ${r.tempC ?? '-'}°C • eMMC ${r.rootPercent}% • /var/log ${r.varLogPercent ?? '-'}%`
                        );
                      } catch (err) {
                        onNotify('error', err instanceof Error ? err.message : 'Gagal cek watchdog');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    disabled={busy}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    Cek Sekarang
                  </button>
                  <button
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const r = await api.testAlertNotification(deviceId);
                        onNotify('success', `Notifikasi tes terkirim ke: ${r.sentTo.join(', ')}`);
                        await loadAll();
                      } catch (err) {
                        onNotify('error', err instanceof Error ? err.message : 'Gagal kirim tes');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    disabled={busy}
                    className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Tes Notif
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Batas Suhu (°C)</label>
                  <input
                    type="number"
                    value={alertCfg.maxTempC}
                    onChange={(e) => setAlertCfg({ ...alertCfg, maxTempC: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Batas eMMC (%)</label>
                  <input
                    type="number"
                    value={alertCfg.maxDiskPercent}
                    onChange={(e) =>
                      setAlertCfg({ ...alertCfg, maxDiskPercent: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Batas /var/log (%)</label>
                  <input
                    type="number"
                    value={alertCfg.maxVarLogPercent}
                    onChange={(e) =>
                      setAlertCfg({ ...alertCfg, maxVarLogPercent: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Cooldown (menit)</label>
                  <input
                    type="number"
                    value={alertCfg.cooldownMin}
                    onChange={(e) =>
                      setAlertCfg({ ...alertCfg, cooldownMin: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    Telegram Bot Token{' '}
                    {alertCfg.hasTelegramToken && (
                      <span className="text-emerald-400">(tersimpan terenkripsi)</span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={tgToken}
                    onChange={(e) => setTgToken(e.target.value)}
                    placeholder="123456:ABC..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Telegram Chat ID</label>
                  <input
                    value={alertCfg.telegramChatId}
                    onChange={(e) => setAlertCfg({ ...alertCfg, telegramChatId: e.target.value })}
                    placeholder="mis. 987654321"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] text-slate-400">
                    Discord Webhook URL{' '}
                    {alertCfg.hasDiscordWebhook && (
                      <span className="text-emerald-400">(tersimpan terenkripsi)</span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={discordUrl}
                    onChange={(e) => setDiscordUrl(e.target.value)}
                    placeholder="https://discord.com/api/webhooks/..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-[11px] text-slate-400">
                    Service yang Dipantau (1 per baris)
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-amber-200">
                    <input
                      type="checkbox"
                      checked={alertCfg.autoRestartServices}
                      onChange={(e) =>
                        setAlertCfg({ ...alertCfg, autoRestartServices: e.target.checked })
                      }
                      className="accent-amber-500"
                    />
                    Auto-restart jika mati
                  </label>
                </div>
                <textarea
                  rows={3}
                  value={watchedText}
                  onChange={(e) => setWatchedText(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 font-mono text-xs text-slate-100"
                />
              </div>

              <div className="flex justify-end">
                <button
                  onClick={() => void handleSaveAlert()}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Simpan Pengaturan Alert
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-200">
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                Riwayat Alert ({alertCfg.events.length})
              </div>
              {alertCfg.events.length === 0 ? (
                <div className="text-xs text-slate-500">Belum ada kejadian alert.</div>
              ) : (
                <div className="max-h-60 space-y-1.5 overflow-y-auto">
                  {alertCfg.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-300"
                    >
                      <span className="text-[10px] text-slate-500">
                        {new Date(ev.timestamp).toLocaleString('id-ID')}
                      </span>{' '}
                      — {ev.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      )}

      {newOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreateBackup}
            className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0f172a] p-6 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-100">Tambah Jadwal Auto-Backup</h3>
              <button type="button" onClick={() => setNewOpen(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              required
              value={bkpName}
              onChange={(e) => setBkpName(e.target.value)}
              placeholder="Nama jadwal"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={bkpSchedule}
                onChange={(e) => setBkpSchedule(e.target.value as 'daily' | 'weekly')}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-100"
              >
                <option value="daily">Harian</option>
                <option value="weekly">Mingguan (Minggu)</option>
              </select>
              <input
                type="number"
                min={0}
                max={23}
                value={bkpHour}
                onChange={(e) => setBkpHour(Number(e.target.value))}
                placeholder="Jam (0-23)"
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-100"
              />
              <input
                type="number"
                min={1}
                max={60}
                value={bkpKeep}
                onChange={(e) => setBkpKeep(Number(e.target.value))}
                placeholder="Keep N"
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-100"
              />
            </div>
            <input
              value={bkpDbs}
              onChange={(e) => setBkpDbs(e.target.value)}
              placeholder="Database (pisah koma, kosong = semua non-sistem)"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100"
            />
            <input
              value={bkpMount}
              onChange={(e) => setBkpMount(e.target.value)}
              placeholder="Mount USB opsional, mis. /mnt/usb-web"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100"
            />
            <input
              value={bkpRclone}
              onChange={(e) => setBkpRclone(e.target.value)}
              placeholder="rclone remote opsional, mis. gdrive:stb-backups"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100"
            />
            <textarea
              rows={2}
              value={bkpEnv}
              onChange={(e) => setBkpEnv(e.target.value)}
              placeholder="Path file .env (1 per baris)"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 font-mono text-xs text-slate-100"
            />
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={bkpNginx}
                onChange={(e) => setBkpNginx(e.target.checked)}
                className="accent-cyan-500"
              />
              Sertakan konfigurasi <code>/etc/nginx</code>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs text-slate-200"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                Simpan Jadwal
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
