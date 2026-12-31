import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Brush,
  CheckSquare,
  Clock,
  ExternalLink,
  Layers,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Power,
  Search,
  Square,
  Thermometer,
  Terminal,
} from 'lucide-react';
import { api, formatUptime } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import type { BatchCommandResult, FleetSummaryItem, PowerAction } from '../types';

interface FleetPageProps {
  onOpenDevice: (deviceId: string) => void;
  onAddDevice: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export function FleetPage({ onOpenDevice, onAddDevice, onNotify }: FleetPageProps) {
  const [items, setItems] = useState<FleetSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [command, setCommand] = useState('uname -r && df -h / | tail -n1');
  const [runningBatch, setRunningBatch] = useState(false);
  const [batchResults, setBatchResults] = useState<BatchCommandResult[] | null>(null);
  const [pendingBatchPower, setPendingBatchPower] = useState<PowerAction | null>(null);

  const loadFleet = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getFleetSummary();
      setItems(data);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat status Fleet STB');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadFleet();
  }, [loadFleet]);

  const groups = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => {
      if (it.device.group) set.add(it.device.group);
    });
    return ['ALL', ...Array.from(set).sort()];
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (groupFilter !== 'ALL' && (it.device.group || '') !== groupFilter) return false;
      if (!q) return true;
      return (
        it.device.name.toLowerCase().includes(q) ||
        it.device.host.toLowerCase().includes(q) ||
        (it.device.group || '').toLowerCase().includes(q) ||
        it.hostname.toLowerCase().includes(q)
      );
    });
  }, [items, query, groupFilter]);

  const onlineCount = items.filter((i) => i.online).length;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    const visibleOnline = filtered.filter((i) => i.online).map((i) => i.device.id);
    if (visibleOnline.length === 0) return;
    const allSelected = visibleOnline.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) visibleOnline.forEach((id) => next.delete(id));
      else visibleOnline.forEach((id) => next.add(id));
      return next;
    });
  };

  const handleBatchCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      onNotify('error', 'Pilih minimal satu STB terlebih dahulu');
      return;
    }
    setRunningBatch(true);
    try {
      const res = await api.runBatchCommand(ids, command);
      setBatchResults(res.results);
      const okCount = res.results.filter((r) => r.ok).length;
      onNotify('success', `Batch command selesai: ${okCount}/${res.results.length} berhasil`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menjalankan batch command');
    } finally {
      setRunningBatch(false);
    }
  };

  const executeBatchPower = async (action: PowerAction) => {
    const ids = Array.from(selectedIds);
    setRunningBatch(true);
    try {
      const res = await api.runBatchPower(ids, action);
      const okCount = res.results.filter((r) => r.ok).length;
      onNotify('success', `Aksi ${action} dikirim ke ${okCount}/${res.results.length} STB`);
      if (action === 'reboot' || action === 'shutdown') {
        void loadFleet();
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal batch power');
    } finally {
      setRunningBatch(false);
      setPendingBatchPower(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-cyan-500/15 p-2.5 text-cyan-400">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Multi-STB Fleet Control ({onlineCount}/{items.length} Online)
            </h2>
            <p className="text-xs text-slate-400">
              Pantau dan kendalikan banyak STB sekaligus dari satu halaman.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={loadFleet}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Probe Semua
          </button>
          <button
            onClick={onAddDevice}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah / Import STB
          </button>
        </div>
      </div>

      {/* Filters & Batch Selection */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari STB / IP / grup..."
              className="w-56 rounded-lg border border-slate-700 bg-slate-900 py-1.5 pl-8 pr-3 text-xs text-slate-100 outline-none focus:border-cyan-500"
            />
          </div>
          {groups.length > 1 && (
            <div className="flex flex-wrap gap-1">
              {groups.map((g) => (
                <button
                  key={g}
                  onClick={() => setGroupFilter(g)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    groupFilter === g
                      ? 'bg-cyan-600 text-white'
                      : 'border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={selectAllVisible}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <CheckSquare className="h-3.5 w-3.5 text-cyan-400" />
          Pilih Semua Online ({selectedIds.size} dipilih)
        </button>
      </div>

      {/* STB Grid */}
      {loading && items.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl border border-slate-800 bg-[#0f172a]/70"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-[#0f172a]/90 p-8 text-center text-sm text-slate-400">
          Tidak ada STB yang cocok. Klik <strong>Tambah / Import STB</strong> untuk menambahkan perangkat baru.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => {
            const isSelected = selectedIds.has(item.device.id);
            return (
              <div
                key={item.device.id}
                className={`flex flex-col justify-between rounded-2xl border bg-[#0f172a]/90 p-4 transition ${
                  isSelected
                    ? 'border-cyan-500/70 ring-1 ring-cyan-500/30'
                    : 'border-slate-800/90 hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <button
                        onClick={() => toggleSelect(item.device.id)}
                        className="mt-0.5 text-slate-400 hover:text-cyan-400"
                        title="Pilih untuk aksi batch"
                      >
                        {isSelected ? (
                          <CheckSquare className="h-4 w-4 text-cyan-400" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-sm font-semibold text-slate-100">
                            {item.device.name}
                          </h3>
                          {item.device.group && (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                              {item.device.group}
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-slate-400">
                          {item.device.username}@{item.device.host}:{item.device.port}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        item.online
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {item.online ? `Online ${item.latencyMs}ms` : 'Offline'}
                    </span>
                  </div>

                  {item.online ? (
                    <div className="mt-4 space-y-2.5">
                      <div className="grid grid-cols-3 gap-2 text-center text-xs">
                        <div className="rounded-lg bg-slate-900/80 p-2">
                          <div className="text-[10px] text-slate-500">RAM</div>
                          <div className="font-mono font-bold text-slate-100">
                            {item.ramPercent.toFixed(0)}%
                          </div>
                        </div>
                        <div className="rounded-lg bg-slate-900/80 p-2">
                          <div className="text-[10px] text-slate-500">Disk /</div>
                          <div
                            className={`font-mono font-bold ${
                              item.diskPercent >= 85
                                ? 'text-rose-400'
                                : item.diskPercent >= 70
                                  ? 'text-amber-400'
                                  : 'text-emerald-400'
                            }`}
                          >
                            {item.diskPercent}%
                          </div>
                        </div>
                        <div className="rounded-lg bg-slate-900/80 p-2">
                          <div className="text-[10px] text-slate-500">Temp</div>
                          <div className="inline-flex items-center gap-0.5 font-mono font-bold text-amber-300">
                            <Thermometer className="h-3 w-3" />
                            {item.tempC !== null ? `${item.tempC}°` : '-'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="truncate">{item.os}</span>
                        <span className="inline-flex shrink-0 items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatUptime(item.uptimeSec)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                      {item.error || 'Tidak dapat terhubung'}
                    </p>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3">
                  <span className="truncate text-[10px] text-slate-500">
                    {item.device.notes || `Load: ${item.load1m.toFixed(2)}`}
                  </span>
                  <button
                    onClick={() => onOpenDevice(item.device.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-cyan-600/20 px-3 py-1.5 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-600 hover:text-white"
                  >
                    Kelola
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Batch Command & Power Control */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Kendali Massal ({selectedIds.size} STB dipilih)
            </h3>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              disabled={runningBatch || selectedIds.size === 0}
              onClick={() => executeBatchPower('drop_caches')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <Brush className="h-3 w-3 text-cyan-400" />
              Drop Cache
            </button>
            <button
              disabled={runningBatch || selectedIds.size === 0}
              onClick={() => executeBatchPower('sync_ntp')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <Clock className="h-3 w-3 text-emerald-400" />
              Sync NTP
            </button>
            <button
              disabled={runningBatch || selectedIds.size === 0}
              onClick={() => setPendingBatchPower('reboot')}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-300 hover:bg-amber-500/20 disabled:opacity-40"
            >
              <RotateCw className="h-3 w-3" />
              Reboot
            </button>
            <button
              disabled={runningBatch || selectedIds.size === 0}
              onClick={() => setPendingBatchPower('shutdown')}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
            >
              <Power className="h-3 w-3" />
              Shutdown
            </button>
          </div>
        </div>

        <form onSubmit={handleBatchCommand} className="flex flex-wrap gap-2">
          <input
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="Perintah shell untuk dijalankan serentak di STB terpilih..."
            className="min-w-[260px] flex-1 rounded-lg border border-slate-700 bg-[#070b14] px-3 py-2 font-mono text-xs text-emerald-200 outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={runningBatch || selectedIds.size === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {runningBatch ? 'Menjalankan...' : 'Jalankan Serentak'}
          </button>
        </form>

        {batchResults && (
          <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
            {batchResults.map((r) => (
              <div
                key={r.deviceId}
                className="overflow-hidden rounded-xl border border-slate-800 bg-[#070b14]"
              >
                <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-200">
                    {r.name} <span className="font-mono text-[10px] text-slate-500">({r.host})</span>
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      r.ok
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {r.error ? 'ERR' : `exit ${r.code}`} • {r.durationMs}ms
                  </span>
                </div>
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap p-3 font-mono text-[11px] text-slate-300">
                  {r.error || (r.stdout + (r.stderr ? `\n${r.stderr}` : '')).trim() || '(no output)'}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(pendingBatchPower)}
        title={`${pendingBatchPower === 'reboot' ? 'Reboot' : 'Shutdown'} ${selectedIds.size} STB sekaligus?`}
        message="Perintah ini akan dikirim serentak ke seluruh STB yang sedang dipilih."
        confirmLabel={pendingBatchPower === 'reboot' ? 'Reboot Semua' : 'Shutdown Semua'}
        danger
        loading={runningBatch}
        onCancel={() => setPendingBatchPower(null)}
        onConfirm={async () => {
          if (!pendingBatchPower) return;
          await executeBatchPower(pendingBatchPower);
        }}
      />
    </div>
  );
}
