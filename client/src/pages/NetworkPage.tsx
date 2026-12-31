import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Brush,
  HardDrive,
  Network,
  RefreshCw,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, formatBytes } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import type { CleanupAction, NetworkInsights, StorageAnalysis } from '../types';

interface NetworkPageProps {
  deviceId: string;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

const CLEANUP_ITEMS: Array<{
  action: CleanupAction;
  label: string;
  desc: string;
}> = [
  {
    action: 'apt_clean',
    label: 'APT Cache Clean',
    desc: 'Hapus arsip paket .deb di /var/cache/apt/archives',
  },
  {
    action: 'apt_autoremove',
    label: 'APT Autoremove',
    desc: 'Hapus paket dependensi lama yang sudah tidak terpakai',
  },
  {
    action: 'journal_vacuum',
    label: 'Journal Vacuum (50M)',
    desc: 'Pangkas ukuran log systemd journal agar maksimal 50 MB',
  },
  {
    action: 'docker_prune',
    label: 'Docker System Prune',
    desc: 'Hapus container berhenti, dangling images & build cache',
  },
  {
    action: 'tmp_clean',
    label: 'Bersihkan /tmp Lama',
    desc: 'Hapus file sementara di /tmp yang lebih tua dari 1 hari',
  },
];

export function NetworkPage({ deviceId, onNotify }: NetworkPageProps) {
  const [insights, setInsights] = useState<NetworkInsights | null>(null);
  const [storage, setStorage] = useState<StorageAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedIface, setSelectedIface] = useState('eth0');
  const [vnMode, setVnMode] = useState<'day' | 'month'>('day');
  const [cleanupOutput, setCleanupOutput] = useState<string | null>(null);
  const [pendingCleanup, setPendingCleanup] = useState<{
    action: CleanupAction;
    label: string;
  } | null>(null);
  const [cleanupBusy, setCleanupBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [netRes, storRes] = await Promise.all([
        api.getNetworkInsights(deviceId),
        api.analyzeStorage(deviceId),
      ]);
      setInsights(netRes);
      setStorage(storRes);
      const firstIface = netRes.vnstat?.interfaces?.[0]?.name;
      if (firstIface) {
        setSelectedIface((cur) =>
          netRes.vnstat?.interfaces?.some((i) => i.name === cur) ? cur : firstIface
        );
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat data jaringan & storage');
    } finally {
      setLoading(false);
    }
  }, [deviceId, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeVnIface = insights?.vnstat?.interfaces?.find((i) => i.name === selectedIface);

  const vnChartData = useMemo(() => {
    if (!activeVnIface) return [];
    const list =
      vnMode === 'day' ? activeVnIface.traffic.day || [] : activeVnIface.traffic.month || [];
    return list.slice(-14).map((entry) => {
      const label =
        vnMode === 'day'
          ? `${entry.date.day}/${entry.date.month}`
          : `${entry.date.month}/${entry.date.year}`;
      return {
        label,
        rxMB: Math.round((entry.rx / 1024 / 1024) * 10) / 10,
        txMB: Math.round((entry.tx / 1024 / 1024) * 10) / 10,
      };
    });
  }, [activeVnIface, vnMode]);

  const runCleanup = async (action: CleanupAction, label: string) => {
    setCleanupBusy(true);
    try {
      const res = await api.runCleanup(deviceId, action);
      setCleanupOutput(`[${label}]\n${res.output}`);
      onNotify(res.ok ? 'success' : 'error', `${label} selesai`);
      const updated = await api.analyzeStorage(deviceId);
      setStorage(updated);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal cleanup');
    } finally {
      setCleanupBusy(false);
      setPendingCleanup(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-cyan-500/15 p-2.5 text-cyan-400">
            <Network className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Network (vnStat &amp; Tailscale) &amp; eMMC Cleanup
            </h2>
            <p className="text-xs text-slate-400">
              Statistik bandwidth historis, status peer Tailscale, dan optimasi ruang eMMC.
            </p>
          </div>
        </div>
        <button
          onClick={loadAll}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Row 1: vnStat + Tailscale */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5 xl:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Bandwidth vnStat {insights?.vnstat ? `(v${insights.vnstat.vnstatversion})` : ''}
              </h3>
              {activeVnIface && (
                <p className="text-xs text-slate-400">
                  Total: RX {formatBytes(activeVnIface.traffic.total.rx)} • TX{' '}
                  {formatBytes(activeVnIface.traffic.total.tx)}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              {insights?.vnstat && (
                <select
                  value={selectedIface}
                  onChange={(e) => setSelectedIface(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-slate-200 outline-none"
                >
                  {insights.vnstat.interfaces.map((i) => (
                    <option key={i.name} value={i.name}>
                      {i.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs">
                <button
                  onClick={() => setVnMode('day')}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    vnMode === 'day' ? 'bg-cyan-600 text-white' : 'text-slate-400'
                  }`}
                >
                  Harian
                </button>
                <button
                  onClick={() => setVnMode('month')}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    vnMode === 'month' ? 'bg-cyan-600 text-white' : 'text-slate-400'
                  }`}
                >
                  Bulanan
                </button>
              </div>
            </div>
          </div>

          {!insights?.vnstat ? (
            <div className="py-12 text-center text-xs text-slate-500">
              {loading ? 'Memuat vnStat...' : 'Data vnStat tidak tersedia di perangkat ini.'}
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={vnChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="label" stroke="#64748b" fontSize={10} />
                  <YAxis stroke="#64748b" fontSize={10} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '0.75rem',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="rxMB" name="RX (MB)" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="txMB" name="TX (MB)" fill="#6366f1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5 xl:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">Tailscale Mesh</h3>
            </div>
            {insights?.tailscale && (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                {insights.tailscale.backendState}
              </span>
            )}
          </div>

          {!insights?.tailscale ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {loading ? 'Memuat status Tailscale...' : 'Tailscale tidak aktif di perangkat ini.'}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-cyan-200">
                    {insights.tailscale.self?.hostName || 'STB Node'} (This Node)
                  </span>
                  <span className="font-mono text-[11px] text-cyan-300">
                    v{insights.tailscale.version.split('-')[0]}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-300">
                  {insights.tailscale.ips.join(' • ')}
                </div>
              </div>

              <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
                {insights.tailscale.peers.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada peer terdeteksi.</p>
                ) : (
                  insights.tailscale.peers.map((peer) => (
                    <div
                      key={peer.id}
                      className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              peer.online ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                          />
                          <span className="truncate font-semibold text-slate-200">
                            {peer.hostName}
                          </span>
                          <span className="text-[10px] uppercase text-slate-500">{peer.os}</span>
                        </div>
                        <div className="pl-4 font-mono text-[11px] text-slate-400">
                          {peer.ips[0] || '-'}
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-500">
                        {peer.curAddr ? 'Direct' : peer.relay ? `Relay ${peer.relay}` : peer.online ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: eMMC Analyzer & 1-Click Cleanup */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5 xl:col-span-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">Analisis Folder eMMC (/)</h3>
            </div>
            {storage && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  storage.rootDisk.usePercent >= 85
                    ? 'bg-rose-500/15 text-rose-300'
                    : storage.rootDisk.usePercent >= 70
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {storage.rootDisk.usePercent}% Terpakai ({formatBytes(storage.rootDisk.usedBytes)} /{' '}
                {formatBytes(storage.rootDisk.sizeBytes)})
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            {!storage ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Menganalisis direktori eMMC (bisa memakan beberapa detik)...
              </div>
            ) : (
              storage.topDirs.map((dir) => {
                const pct =
                  storage.rootDisk.sizeBytes > 0
                    ? Math.min(100, (dir.sizeBytes / storage.rootDisk.sizeBytes) * 100)
                    : 0;
                return (
                  <div key={dir.path} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-slate-200">{dir.path}</span>
                      <span className="font-mono text-slate-400">{formatBytes(dir.sizeBytes)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-cyan-500/80"
                        style={{ width: `${Math.max(1, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5 xl:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Brush className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">1-Klik Safe Cleanup</h3>
            </div>
            {storage && (
              <span className="text-[11px] text-slate-400">
                APT Cache: {formatBytes(storage.cleanable.aptCacheBytes)} • Journal:{' '}
                {storage.cleanable.journalUsage}
              </span>
            )}
          </div>

          <div className="space-y-2">
            {CLEANUP_ITEMS.map((item) => (
              <div
                key={item.action}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-200">{item.label}</div>
                  <div className="text-[11px] text-slate-500">{item.desc}</div>
                </div>
                <button
                  disabled={cleanupBusy}
                  onClick={() => setPendingCleanup({ action: item.action, label: item.label })}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Bersihkan
                </button>
              </div>
            ))}
          </div>

          {cleanupOutput && (
            <pre className="mt-3 max-h-36 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-[#070b14] p-3 font-mono text-[11px] text-emerald-300">
              {cleanupOutput}
            </pre>
          )}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(pendingCleanup)}
        title={`Jalankan ${pendingCleanup?.label}?`}
        message="Tindakan ini akan membersihkan cache/berkas sementara yang aman dihapus untuk mengosongkan ruang eMMC."
        confirmLabel="Jalankan Cleanup"
        loading={cleanupBusy}
        onCancel={() => setPendingCleanup(null)}
        onConfirm={async () => {
          if (!pendingCleanup) return;
          await runCleanup(pendingCleanup.action, pendingCleanup.label);
        }}
      />
    </div>
  );
}
