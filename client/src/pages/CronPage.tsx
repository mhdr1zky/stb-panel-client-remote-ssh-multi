import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  KeyRound,
  Play,
  Plus,
  Power,
  RefreshCw,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import type { CronJobItem, DeviceProfile, OpenPortItem } from '../types';

interface CronPageProps {
  device: DeviceProfile;
  onDeviceUpdated: (device: DeviceProfile) => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

const SCHEDULE_PRESETS = [
  { label: 'Tiap Menit', value: '* * * * *' },
  { label: 'Tiap 5 Menit', value: '*/5 * * * *' },
  { label: 'Tiap Jam', value: '0 * * * *' },
  { label: 'Harian (00:00)', value: '0 0 * * *' },
  { label: 'Mingguan', value: '0 3 * * 0' },
];

export function CronPage({ device, onDeviceUpdated, onNotify }: CronPageProps) {
  const [subTab, setSubTab] = useState<'cron' | 'ports' | 'sshkey'>('cron');

  // Cron state
  const [jobs, setJobs] = useState<CronJobItem[]>([]);
  const [loadingCron, setLoadingCron] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [schedule, setSchedule] = useState('0 3 * * *');
  const [command, setCommand] = useState('');
  const [runOutput, setRunOutput] = useState<{ title: string; output: string; ok: boolean } | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<CronJobItem | null>(null);
  const [busy, setBusy] = useState(false);

  // Open Ports & Diagnostics state
  const [ports, setPorts] = useState<OpenPortItem[]>([]);
  const [loadingPorts, setLoadingPorts] = useState(false);
  const [diagTool, setDiagTool] = useState<'ping' | 'traceroute'>('ping');
  const [diagTarget, setDiagTarget] = useState('1.1.1.1');
  const [diagOutput, setDiagOutput] = useState<string | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);

  // SSH Key wizard state
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyResult, setKeyResult] = useState<{
    latencyMs: number;
    publicKeyFingerprint: string;
    publicKey: string;
  } | null>(null);
  const [confirmKeySetup, setConfirmKeySetup] = useState(false);

  const loadCron = useCallback(async () => {
    setLoadingCron(true);
    try {
      const res = await api.listCronJobs(device.id);
      setJobs(res.jobs);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat cron jobs');
    } finally {
      setLoadingCron(false);
    }
  }, [device.id, onNotify]);

  const loadPorts = useCallback(async () => {
    setLoadingPorts(true);
    try {
      const res = await api.listOpenPorts(device.id);
      setPorts(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat open ports');
    } finally {
      setLoadingPorts(false);
    }
  }, [device.id, onNotify]);

  useEffect(() => {
    if (subTab === 'cron') void loadCron();
    if (subTab === 'ports') void loadPorts();
  }, [subTab, loadCron, loadPorts]);

  const handleAddCron = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.addCronJob(device.id, schedule, command);
      onNotify('success', 'Cron job ditambahkan');
      setAddOpen(false);
      setCommand('');
      await loadCron();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menambah cron');
    } finally {
      setBusy(false);
    }
  };

  const handleRunCron = async (job: CronJobItem) => {
    setBusy(true);
    try {
      const res = await api.runCronJob(device.id, job.command);
      setRunOutput({
        title: `${job.command} (exit ${res.code} • ${res.durationMs}ms)`,
        output: res.output,
        ok: res.ok,
      });
      onNotify(res.ok ? 'success' : 'error', `Cron dieksekusi (exit ${res.code})`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menjalankan cron');
    } finally {
      setBusy(false);
    }
  };

  const handleDiag = async (e: React.FormEvent) => {
    e.preventDefault();
    setDiagBusy(true);
    try {
      const res = await api.runNetDiag(device.id, diagTool, diagTarget.trim() || '1.1.1.1');
      setDiagOutput(res.output);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal diagnostik');
    } finally {
      setDiagBusy(false);
    }
  };

  const handleSetupKey = async () => {
    setKeyBusy(true);
    try {
      const res = await api.setupSshKey(device.id);
      setKeyResult({
        latencyMs: res.latencyMs,
        publicKeyFingerprint: res.publicKeyFingerprint,
        publicKey: res.publicKey,
      });
      onDeviceUpdated(res.device);
      onNotify('success', 'SSH Key ed25519 terpasang & terverifikasi!');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal setup SSH Key');
    } finally {
      setKeyBusy(false);
      setConfirmKeySetup(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setSubTab('cron')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'cron'
                ? 'bg-cyan-600 text-white'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            Cron Jobs
          </button>
          <button
            onClick={() => setSubTab('ports')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'ports'
                ? 'bg-cyan-600 text-white'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
            Open Ports &amp; Diagnostics
          </button>
          <button
            onClick={() => setSubTab('sshkey')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'sshkey'
                ? 'bg-cyan-600 text-white'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            1-Klik SSH Key Setup
          </button>
        </div>

        {subTab === 'cron' && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Cron
            </button>
            <button
              onClick={loadCron}
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
            >
              <RefreshCw className={`h-4 w-4 ${loadingCron ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: CRON */}
      {subTab === 'cron' && (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a]/90">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Schedule</th>
                    <th className="px-4 py-3">Command</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {loadingCron && jobs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                        Memuat crontab...
                      </td>
                    </tr>
                  ) : jobs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                        Belum ada jadwal cron untuk user {device.username}.
                      </td>
                    </tr>
                  ) : (
                    jobs.map((job) => (
                      <tr key={`${job.lineIndex}-${job.raw}`} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              job.enabled
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-slate-700/70 text-slate-400'
                            }`}
                          >
                            {job.enabled ? 'Active' : 'Paused'}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-cyan-300">
                          {job.schedule}
                        </td>
                        <td className="max-w-md truncate px-4 py-3 font-mono text-slate-200">
                          {job.command}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              disabled={busy}
                              onClick={() => handleRunCron(job)}
                              title="Execute Now"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-emerald-300 hover:bg-slate-700"
                            >
                              <Play className="h-3 w-3" />
                              Run
                            </button>
                            <button
                              disabled={busy}
                              onClick={async () => {
                                try {
                                  await api.toggleCronJob(device.id, job.lineIndex, !job.enabled);
                                  onNotify('success', job.enabled ? 'Cron dijeda' : 'Cron diaktifkan');
                                  await loadCron();
                                } catch (err) {
                                  onNotify('error', err instanceof Error ? err.message : 'Gagal toggle');
                                }
                              }}
                              title={job.enabled ? 'Pause' : 'Enable'}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-amber-500/15 hover:text-amber-300"
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => setDeleteTarget(job)}
                              title="Hapus"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {runOutput && (
            <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#070b14]">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-xs">
                <span className={runOutput.ok ? 'text-emerald-300' : 'text-rose-300'}>
                  {runOutput.title}
                </span>
                <button
                  onClick={() => setRunOutput(null)}
                  className="text-slate-500 hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap p-4 font-mono text-xs text-slate-300">
                {runOutput.output}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: OPEN PORTS & DIAGNOSTICS */}
      {subTab === 'ports' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 xl:col-span-7">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <span className="text-sm font-semibold text-slate-100">
                Open Listening Ports ({ports.length})
              </span>
              <button
                onClick={loadPorts}
                disabled={loadingPorts}
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingPorts ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <div className="max-h-[460px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-800 bg-slate-900 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Proto</th>
                    <th className="px-4 py-2.5">Port</th>
                    <th className="px-4 py-2.5">Local Address</th>
                    <th className="px-4 py-2.5">Process</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {ports.map((p, idx) => (
                    <tr key={`${p.proto}-${p.localAddr}-${idx}`} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2 uppercase text-cyan-300">{p.proto}</td>
                      <td className="px-4 py-2 font-bold text-slate-100">{p.port || '-'}</td>
                      <td className="px-4 py-2 text-slate-400">{p.localAddr}</td>
                      <td className="px-4 py-2 text-emerald-300">{p.process}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5 xl:col-span-5">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Activity className="h-4 w-4 text-cyan-400" />
              Network Diagnostics
            </div>
            <form onSubmit={handleDiag} className="space-y-3">
              <div className="flex gap-2">
                <select
                  value={diagTool}
                  onChange={(e) => setDiagTool(e.target.value as 'ping' | 'traceroute')}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 outline-none"
                >
                  <option value="ping">Ping</option>
                  <option value="traceroute">Traceroute</option>
                </select>
                <input
                  value={diagTarget}
                  onChange={(e) => setDiagTarget(e.target.value)}
                  placeholder="1.1.1.1 atau google.com"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <button
                type="submit"
                disabled={diagBusy}
                className="w-full rounded-lg bg-cyan-600 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {diagBusy ? 'Menjalankan...' : `Jalankan ${diagTool}`}
              </button>
            </form>

            {diagOutput && (
              <pre className="mt-4 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-[#070b14] p-3 font-mono text-[11px] text-slate-300">
                {diagOutput}
              </pre>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: 1-CLICK SSH KEY SETUP */}
      {subTab === 'sshkey' && (
        <div className="mx-auto max-w-2xl rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-6">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-emerald-500/15 p-3 text-emerald-400">
              <KeyRound className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                Wizard 1-Klik Setup SSH Key (ed25519)
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Saat ini server <strong>{device.name}</strong> login menggunakan metode{' '}
                <code className="text-cyan-300">{device.authType}</code>. Wizard ini akan membuat
                pasangan kunci <strong>ed25519</strong> baru, memasang public key ke{' '}
                <code>~/.ssh/authorized_keys</code> di STB, menguji koneksinya, lalu otomatis
                menyimpan private key terenkripsi (AES-256-GCM) di profil server ini.
              </p>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs">
              <div className="font-semibold text-slate-200">
                {device.username}@{device.host}:{device.port}
              </div>
              <div className="mt-0.5 text-slate-500">
                Status autentikasi saat ini:{' '}
                <span className="font-semibold uppercase text-cyan-300">{device.authType}</span>
              </div>
            </div>
            <button
              disabled={keyBusy}
              onClick={() => setConfirmKeySetup(true)}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {keyBusy ? 'Memasang Key...' : 'Buat & Pasang SSH Key'}
            </button>
          </div>

          {keyResult && (
            <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                SSH Key aktif &amp; terverifikasi ({keyResult.latencyMs} ms)
              </div>
              <div className="mt-2 font-mono text-[11px] text-slate-300">
                Tag: {keyResult.publicKeyFingerprint}
              </div>
              <pre className="mt-2 overflow-auto rounded-lg bg-[#070b14] p-2.5 font-mono text-[10px] text-emerald-200">
                {keyResult.publicKey}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Add Cron Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Tambah Cron Job</h3>
              <button
                onClick={() => setAddOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAddCron} className="mt-4 space-y-3">
              <div className="flex flex-wrap gap-1">
                {SCHEDULE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setSchedule(p.value)}
                    className="rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-300 hover:bg-cyan-600/20 hover:text-cyan-300"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Cron Expression</label>
                <input
                  required
                  value={schedule}
                  onChange={(e) => setSchedule(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Command</label>
                <input
                  required
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="/usr/bin/apt-get clean"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-cyan-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Cron Job?"
        message={`Hapus jadwal "${deleteTarget?.schedule} ${deleteTarget?.command}" dari crontab?`}
        confirmLabel="Hapus"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await api.deleteCronJob(device.id, deleteTarget.lineIndex);
            onNotify('success', 'Cron job dihapus');
            await loadCron();
          } catch (err) {
            onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus cron');
          } finally {
            setDeleteTarget(null);
          }
        }}
      />

      <ConfirmModal
        open={confirmKeySetup}
        title="Generate & Pasang SSH Key ed25519?"
        message="Public key baru akan ditambahkan ke ~/.ssh/authorized_keys di STB dan profil server ini akan otomatis beralih menggunakan SSH Key setelah terverifikasi."
        confirmLabel="Pasang Sekarang"
        loading={keyBusy}
        onCancel={() => setConfirmKeySetup(false)}
        onConfirm={handleSetupKey}
      />
    </div>
  );
}
