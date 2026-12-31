import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Play,
  RefreshCw,
  RotateCw,
  Search,
  Square,
  Star,
} from 'lucide-react';
import { api } from '../api';
import type { ServiceAction, ServiceItem } from '../types';

interface ServicesPageProps {
  deviceId: string;
  pinnedServices: string[];
  onPinnedChange: (services: string[]) => void;
  onOpenLogs: (unit: string) => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

type FilterMode = 'all' | 'pinned' | 'running' | 'inactive';

export function ServicesPage({
  deviceId,
  pinnedServices,
  onPinnedChange,
  onOpenLogs,
  onNotify,
}: ServicesPageProps) {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [busyUnit, setBusyUnit] = useState<string | null>(null);

  const loadServices = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.listServices(deviceId);
      setServices(data);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat services');
    } finally {
      setLoading(false);
    }
  }, [deviceId, onNotify]);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  const pinnedSet = useMemo(() => new Set(pinnedServices), [pinnedServices]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return services.filter((svc) => {
      const isPinned = pinnedSet.has(svc.unit);
      if (filter === 'pinned' && !isPinned) return false;
      if (filter === 'running' && svc.active !== 'active') return false;
      if (filter === 'inactive' && svc.active === 'active') return false;
      if (!q) return true;
      return (
        svc.unit.toLowerCase().includes(q) ||
        svc.description.toLowerCase().includes(q)
      );
    });
  }, [services, query, filter, pinnedSet]);

  const handleAction = async (unit: string, action: ServiceAction) => {
    setBusyUnit(`${unit}:${action}`);
    try {
      const res = await api.serviceAction(deviceId, unit, action);
      onNotify('success', `${unit}: ${action} (${res.active})`);
      await loadServices();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : `Gagal ${action} ${unit}`);
    } finally {
      setBusyUnit(null);
    }
  };

  const handleTogglePin = async (unit: string) => {
    const next = pinnedSet.has(unit)
      ? pinnedServices.filter((u) => u !== unit)
      : [...pinnedServices, unit];
    try {
      await api.updatePinnedServices(deviceId, next);
      onPinnedChange(next);
      onNotify(
        'success',
        pinnedSet.has(unit) ? `${unit} dilepas dari Home` : `${unit} disematkan ke Home`
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pin service');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari layanan (nginx, aikey, docker...)"
              className="w-full rounded-lg border border-slate-700 bg-slate-900/90 py-2 pl-9 pr-3 text-xs text-slate-100 outline-none focus:border-cyan-500"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/80 p-1">
            {(
              [
                ['all', 'All'],
                ['pinned', 'Pinned'],
                ['running', 'Running'],
                ['inactive', 'Inactive'],
              ] as Array<[FilterMode, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setFilter(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  filter === key
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={loadServices}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a]/90">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="w-10 px-4 py-3 text-center">Pin</th>
                <th className="px-4 py-3">Unit</th>
                <th className="px-4 py-3">Status</th>
                <th className="hidden px-4 py-3 md:table-cell">Deskripsi</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading && services.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    Memuat daftar layanan systemd...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Tidak ada layanan yang cocok.
                  </td>
                </tr>
              ) : (
                filtered.map((svc) => {
                  const isPinned = pinnedSet.has(svc.unit);
                  const isActive = svc.active === 'active';
                  const rowBusy = busyUnit?.startsWith(`${svc.unit}:`);
                  return (
                    <tr key={svc.unit} className="transition hover:bg-slate-800/40">
                      <td className="px-4 py-3 text-center">
                        <button
                          onClick={() => handleTogglePin(svc.unit)}
                          title={isPinned ? 'Lepas dari Home' : 'Sematkan ke Home'}
                          className={`rounded p-1 transition ${
                            isPinned
                              ? 'text-amber-400 hover:bg-amber-500/15'
                              : 'text-slate-600 hover:bg-slate-700 hover:text-slate-300'
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${isPinned ? 'fill-amber-400' : ''}`} />
                        </button>
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-200">
                        {svc.unit}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                            isActive
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : svc.active === 'failed'
                                ? 'bg-rose-500/15 text-rose-300'
                                : 'bg-slate-700/70 text-slate-300'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isActive
                                ? 'bg-emerald-400'
                                : svc.active === 'failed'
                                  ? 'bg-rose-400'
                                  : 'bg-slate-400'
                            }`}
                          />
                          {svc.active} ({svc.sub})
                        </span>
                      </td>
                      <td className="hidden max-w-md truncate px-4 py-3 text-slate-400 md:table-cell">
                        {svc.description}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {isActive ? (
                            <button
                              disabled={rowBusy}
                              onClick={() => handleAction(svc.unit, 'stop')}
                              title="Stop"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                            >
                              <Square className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              disabled={rowBusy}
                              onClick={() => handleAction(svc.unit, 'start')}
                              title="Start"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-emerald-500/15 hover:text-emerald-300 disabled:opacity-40"
                            >
                              <Play className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            disabled={rowBusy}
                            onClick={() => handleAction(svc.unit, 'restart')}
                            title="Restart"
                            className="rounded-md p-1.5 text-slate-400 hover:bg-amber-500/15 hover:text-amber-300 disabled:opacity-40"
                          >
                            <RotateCw className={`h-3.5 w-3.5 ${rowBusy ? 'animate-spin' : ''}`} />
                          </button>
                          <button
                            onClick={() => onOpenLogs(svc.unit)}
                            title="Lihat journalctl logs"
                            className="rounded-md p-1.5 text-slate-400 hover:bg-cyan-500/15 hover:text-cyan-300"
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
