import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  Globe,
  Lock,
  RefreshCw,
  Skull,
  Trash2,
} from 'lucide-react';
import { api, formatBytes } from '../api';
import type { ProcessItem } from '../types';

interface HealthPageProps {
  deviceId: string;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export function HealthPage({ deviceId, onNotify }: HealthPageProps) {
  const [subTab, setSubTab] = useState<'processes' | 'tuning' | 'tunnels'>('processes');
  const [sortBy, setSortBy] = useState<'mem' | 'cpu'>('mem');
  const [processes, setProcesses] = useState<ProcessItem[]>([]);
  const [tuning, setTuning] = useState<{
    varlogDisk: { sizeBytes: number; usedBytes: number; availBytes: number; usePercent: number } | null;
    varlogFiles: Array<{ sizeBytes: number; path: string }>;
    phpFpm: Record<string, string>;
    phpIni: Record<string, string>;
    mariadb: Record<string, string>;
  } | null>(null);
  const [tunnels, setTunnels] = useState<{
    tailscaleServeAvailable: boolean;
    tailscaleServeStatus: string;
    cloudflaredInstalled: boolean;
    cloudflaredStatus: string;
    enabledSites: string[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, tRes, tunRes] = await Promise.all([
        api.listProcesses(deviceId, sortBy),
        api.getHealthTuning(deviceId),
        api.getTunnelsStatus(deviceId),
      ]);
      setProcesses(pRes.processes);
      setTuning(tRes);
      setTunnels(tunRes);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat Health & Processes');
    } finally {
      setLoading(false);
    }
  }, [deviceId, sortBy, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleKill = async (p: ProcessItem) => {
    try {
      await api.killProcess(deviceId, p.pid, 'SIGTERM');
      onNotify('success', `SIGTERM dikirim ke ${p.comm} (PID ${p.pid})`);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghentikan proses');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-100">
            <Cpu className="h-5 w-5 text-cyan-400" />
            Health, Processes &amp; HTTPS
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Pantau proses hidup, optimasi PHP 8.2 / MariaDB / ZRAM <code>/var/log</code>, dan status
            tunnel HTTPS.
          </p>
        </div>
        <button
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-2">
        {[
          { id: 'processes' as const, label: 'Process Manager', icon: Activity },
          { id: 'tuning' as const, label: 'Performance & /var/log', icon: Cpu },
          { id: 'tunnels' as const, label: 'HTTPS & Tunnel', icon: Globe },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                subTab === item.id
                  ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-inset ring-cyan-500/30'
                  : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {subTab === 'processes' && (
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0f172a]">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 text-xs">
            <span className="font-semibold text-slate-200">Top {processes.length} Proses</span>
            <div className="flex gap-1.5">
              <button
                onClick={() => setSortBy('mem')}
                className={`rounded-lg px-2.5 py-1 ${
                  sortBy === 'mem' ? 'bg-cyan-600 text-white' : 'bg-slate-800 text-slate-300'
                }`}
              >
                Urut RAM
              </button>
              <button
                onClick={() => setSortBy('cpu')}
                className={`rounded-lg px-2.5 py-1 ${
                  sortBy === 'cpu' ? 'bg-cyan-600 text-white' : 'bg-slate-800 text-slate-300'
                }`}
              >
                Urut CPU
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900/60 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">PID</th>
                  <th className="px-4 py-2">User</th>
                  <th className="px-4 py-2">CPU</th>
                  <th className="px-4 py-2">RAM</th>
                  <th className="px-4 py-2">Proses</th>
                  <th className="px-4 py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {processes.map((p) => (
                  <tr key={p.pid} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2 font-mono text-slate-300">{p.pid}</td>
                    <td className="px-4 py-2 text-slate-400">{p.user}</td>
                    <td className="px-4 py-2 font-mono text-cyan-300">{p.cpuPercent.toFixed(1)}%</td>
                    <td className="px-4 py-2 font-mono text-emerald-300">
                      {p.memPercent.toFixed(1)}% ({formatBytes(p.rssKb * 1024)})
                    </td>
                    <td className="max-w-md truncate px-4 py-2 font-mono text-[11px] text-slate-300">
                      {p.args}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {p.protected ? (
                        <span className="inline-flex items-center gap-1 text-[10px] text-amber-400/80">
                          <Lock className="h-3 w-3" />
                          Sistem
                        </span>
                      ) : (
                        <button
                          onClick={() => void handleKill(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/20"
                        >
                          <Skull className="h-3 w-3" />
                          Kill
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'tuning' && tuning && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4">
              <div className="mb-2 text-sm font-bold text-slate-100">PHP 8.2-FPM &amp; INI</div>
              <div className="space-y-1 font-mono text-[11px] text-slate-300">
                {Object.entries({ ...tuning.phpFpm, ...tuning.phpIni }).map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-slate-800/60 py-1">
                    <span className="text-slate-400">{k}</span>
                    <span className="text-cyan-300">{v}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4">
              <div className="mb-2 text-sm font-bold text-slate-100">MariaDB Key Variables</div>
              <div className="space-y-1 font-mono text-[11px] text-slate-300">
                {Object.entries(tuning.mariadb).map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-slate-800/60 py-1">
                    <span className="text-slate-400">{k}</span>
                    <span className="text-emerald-300">
                      {k === 'innodb_buffer_pool_size' ? formatBytes(Number(v)) : v}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-sm font-bold text-slate-100">ZRAM /var/log Guard</div>
              {tuning.varlogDisk && (
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] text-amber-300">
                  {tuning.varlogDisk.usePercent}% ({formatBytes(tuning.varlogDisk.usedBytes)} /{' '}
                  {formatBytes(tuning.varlogDisk.sizeBytes)})
                </span>
              )}
            </div>
            <div className="space-y-1.5">
              {tuning.varlogFiles.map((f) => (
                <div
                  key={f.path}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-xs"
                >
                  <span className="truncate font-mono text-[11px] text-slate-300">{f.path}</span>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-slate-400">{formatBytes(f.sizeBytes)}</span>
                    <button
                      onClick={async () => {
                        await api.truncateVarLog(deviceId, f.path);
                        onNotify('success', `Log ${f.path} dikosongkan`);
                        await loadAll();
                      }}
                      className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20"
                    >
                      <Trash2 className="h-3 w-3" />
                      Truncate
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'tunnels' && tunnels && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5">
            <div className="text-sm font-bold text-slate-100">Tailscale Serve</div>
            <pre className="mt-3 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
              {tunnels.tailscaleServeAvailable
                ? tunnels.tailscaleServeStatus || 'Belum ada mapping tailscale serve aktif.'
                : 'Tailscale tidak tersedia.'}
            </pre>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-slate-100">Cloudflare Tunnel (cloudflared)</div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  tunnels.cloudflaredStatus === 'active'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {tunnels.cloudflaredInstalled ? tunnels.cloudflaredStatus : 'Belum Terpasang'}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Site Nginx aktif: <code className="text-cyan-300">{tunnels.enabledSites.join(', ') || '-'}</code>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
