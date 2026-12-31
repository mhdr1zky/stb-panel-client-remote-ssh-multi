import { useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Brush,
  Clock,
  Container,
  Cpu,
  Database,
  FileText,
  Globe,
  HardDrive,
  Network,
  Play,
  RotateCw,
  Square,
  Thermometer,
  Wifi,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatBytes, formatRate } from '../api';
import { RingGauge } from '../components/RingGauge';
import type {
  MetricHistoryPoint,
  NavTab,
  PowerAction,
  ServiceAction,
  SystemMetrics,
} from '../types';

interface HomePageProps {
  metrics: SystemMetrics | null;
  history: MetricHistoryPoint[];
  error: string | null;
  busyKey: string | null;
  activeStackMode?: 'web' | 'casaos' | 'hybrid' | 'idle' | null;
  onSetGovernor: (gov: string) => void;
  onQuickPower: (action: PowerAction) => void;
  onServiceAction: (unit: string, action: ServiceAction) => void;
  onOpenLogs: (unit: string) => void;
  onNavigate: (tab: NavTab) => void;
}

export function HomePage({
  metrics,
  history,
  error,
  busyKey,
  activeStackMode,
  onSetGovernor,
  onQuickPower,
  onServiceAction,
  onOpenLogs,
  onNavigate,
}: HomePageProps) {
  const [selectedIface, setSelectedIface] = useState<string>('eth0');

  const interfaces = metrics?.network.interfaces || [];
  const activeIfaceName = useMemo(() => {
    if (interfaces.some((i) => i.name === selectedIface)) return selectedIface;
    return interfaces[0]?.name || 'eth0';
  }, [interfaces, selectedIface]);

  const activeIface = interfaces.find((i) => i.name === activeIfaceName);

  const netChartData = useMemo(
    () =>
      history.map((pt) => ({
        time: pt.time,
        rx: pt.netByIface[activeIfaceName]?.rxKB ?? 0,
        tx: pt.netByIface[activeIfaceName]?.txKB ?? 0,
      })),
    [history, activeIfaceName]
  );

  if (error && !metrics) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-rose-200">
        <h2 className="text-base font-semibold">Gagal Terhubung ke STB</h2>
        <p className="mt-1 text-sm text-rose-300/90">{error}</p>
        <p className="mt-3 text-xs text-slate-300">
          Pastikan perangkat online (Tailscale/LAN aktif) dan kredensial SSH di menu{' '}
          <button
            onClick={() => onNavigate('settings')}
            className="font-semibold text-cyan-300 underline"
          >
            Servers &amp; Settings
          </button>{' '}
          sudah benar.
        </p>
      </div>
    );
  }

  if (!metrics) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-48 animate-pulse rounded-2xl border border-slate-800 bg-[#0f172a]/70"
          />
        ))}
      </div>
    );
  }

  const loadPercent = Math.min(100, (metrics.loadAvg[0] / Math.max(1, metrics.coreCount)) * 100);
  const ramPercent =
    metrics.memory.totalBytes > 0
      ? (metrics.memory.usedBytes / metrics.memory.totalBytes) * 100
      : 0;
  const swapPercent =
    metrics.memory.swapTotalBytes > 0
      ? (metrics.memory.swapUsedBytes / metrics.memory.swapTotalBytes) * 100
      : 0;
  const rootDisk = metrics.disks.find((d) => d.mount === '/') || metrics.disks[0];
  const primaryTemp = metrics.thermal[0]?.tempC;

  return (
    <div className="space-y-5">
      {activeStackMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-cyan-200">
            <ArrowLeftRight className="h-4 w-4 text-cyan-400" />
            <span>
              Plugin <strong>Web ↔ CasaOS</strong> aktif — Mode saat ini:{' '}
              <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 font-bold uppercase tracking-wider text-cyan-100">
                {activeStackMode}
              </span>
            </span>
          </div>
          <button
            onClick={() => onNavigate('plugins')}
            className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-500/25"
          >
            Switch Mode
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          Peringatan koneksi: {error} (menampilkan data terakhir)
        </div>
      )}

      {/* Row 1: aaPanel Ring Gauges */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <RingGauge
          title="Load Status"
          percent={loadPercent}
          centerLabel={metrics.loadAvg[0].toFixed(2)}
          subtitle={`${metrics.loadAvg[0].toFixed(2)} / ${metrics.loadAvg[1].toFixed(2)} / ${metrics.loadAvg[2].toFixed(2)}`}
          detail={`${metrics.coreCount} Core (${metrics.arch})`}
        />
        <RingGauge
          title="CPU Usage"
          percent={metrics.cpu.totalPercent}
          subtitle={
            metrics.cpu.freqMhz ? `${metrics.cpu.freqMhz} MHz` : `${metrics.coreCount} Cores`
          }
          detail={metrics.cpu.governor ? `Governor: ${metrics.cpu.governor}` : undefined}
        />
        <RingGauge
          title="RAM Usage"
          percent={ramPercent}
          subtitle={`${formatBytes(metrics.memory.usedBytes)} / ${formatBytes(metrics.memory.totalBytes)}`}
          detail={
            metrics.memory.swapTotalBytes > 0
              ? `Swap/ZRAM: ${formatBytes(metrics.memory.swapUsedBytes)} / ${formatBytes(metrics.memory.swapTotalBytes)} (${Math.round(swapPercent)}%)`
              : `Cached: ${formatBytes(metrics.memory.cachedBytes)}`
          }
        />
        <RingGauge
          title="Storage (/)"
          percent={rootDisk?.usePercent ?? 0}
          subtitle={
            rootDisk
              ? `${formatBytes(rootDisk.usedBytes)} / ${formatBytes(rootDisk.sizeBytes)}`
              : '-'
          }
          detail={
            rootDisk ? `Tersisa ${formatBytes(rootDisk.availBytes)} (${rootDisk.filesystem})` : ''
          }
          warnAt={70}
          critAt={85}
        />
      </div>

      {/* Row 2: aaPanel Counters + Thermal & Quick Controls */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:col-span-6">
          <button
            onClick={() => onNavigate('websites')}
            className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4 text-left transition hover:border-cyan-500/40"
          >
            <div className="flex items-center justify-between text-cyan-400">
              <Globe className="h-4 w-4" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Nginx
              </span>
            </div>
            <div className="mt-3 text-2xl font-bold text-slate-100">
              {metrics.counts.websitesEnabled}
            </div>
            <div className="text-xs text-slate-400">Websites</div>
          </button>

          <button
            onClick={() => onNavigate('databases')}
            className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4 text-left transition hover:border-emerald-500/40"
          >
            <div className="flex items-center justify-between text-emerald-400">
              <Database className="h-4 w-4" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                MariaDB
              </span>
            </div>
            <div className="mt-3 text-2xl font-bold text-slate-100">{metrics.counts.databases}</div>
            <div className="text-xs text-slate-400">Databases</div>
          </button>

          <button
            onClick={() => onNavigate('docker')}
            className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4 text-left transition hover:border-sky-500/40"
          >
            <div className="flex items-center justify-between text-sky-400">
              <Container className="h-4 w-4" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Docker
              </span>
            </div>
            <div className="mt-3 text-2xl font-bold text-slate-100">
              {metrics.counts.dockerRunning}
              <span className="text-sm font-medium text-slate-500">
                /{metrics.counts.dockerTotal}
              </span>
            </div>
            <div className="text-xs text-slate-400">Containers</div>
          </button>

          <button
            onClick={() => onNavigate('services')}
            className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4 text-left transition hover:border-amber-500/40"
          >
            <div className="flex items-center justify-between text-amber-400">
              <Activity className="h-4 w-4" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Systemd
              </span>
            </div>
            <div className="mt-3 text-2xl font-bold text-slate-100">
              {metrics.counts.servicesRunning}
            </div>
            <div className="text-xs text-slate-400">Active Services</div>
          </button>
        </div>

        {/* Thermal + CPU Governor + Quick Actions */}
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4 xl:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`rounded-xl p-2.5 ${
                  primaryTemp !== undefined && primaryTemp >= 75
                    ? 'bg-rose-500/15 text-rose-400'
                    : primaryTemp !== undefined && primaryTemp >= 65
                      ? 'bg-amber-500/15 text-amber-400'
                      : 'bg-emerald-500/15 text-emerald-400'
                }`}
              >
                <Thermometer className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xs text-slate-400">Suhu SoC (thermal_zone0)</div>
                <div className="text-xl font-bold text-slate-100">
                  {primaryTemp !== undefined ? `${primaryTemp.toFixed(1)} °C` : 'N/A'}
                </div>
              </div>
            </div>

            {metrics.cpu.availableGovernors.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 flex items-center gap-1 text-[11px] font-medium text-slate-400">
                  <Cpu className="h-3.5 w-3.5" />
                  Governor:
                </span>
                {metrics.cpu.availableGovernors.map((gov) => {
                  const active = metrics.cpu.governor === gov;
                  const busy = busyKey === `gov:${gov}`;
                  return (
                    <button
                      key={gov}
                      onClick={() => onSetGovernor(gov)}
                      disabled={active || busy}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        active
                          ? 'bg-cyan-600 text-white shadow-sm'
                          : 'border border-slate-700 bg-slate-800/80 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200'
                      } disabled:cursor-default`}
                    >
                      {gov}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
            <span className="mr-auto text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Quick Actions
            </span>
            <button
              onClick={() => onQuickPower('drop_caches')}
              disabled={busyKey === 'power:drop_caches'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/40 hover:bg-slate-700 disabled:opacity-50"
            >
              <Brush className="h-3.5 w-3.5 text-cyan-400" />
              Drop RAM Cache
            </button>
            <button
              onClick={() => onQuickPower('sync_ntp')}
              disabled={busyKey === 'power:sync_ntp'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-500/40 hover:bg-slate-700 disabled:opacity-50"
            >
              <Clock className="h-3.5 w-3.5 text-emerald-400" />
              Sync NTP
            </button>
            <button
              onClick={() => onQuickPower('restart_network')}
              disabled={busyKey === 'power:restart_network'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-amber-500/40 hover:bg-slate-700 disabled:opacity-50"
            >
              <Wifi className="h-3.5 w-3.5 text-amber-400" />
              Restart Network
            </button>
          </div>
        </div>
      </div>

      {/* Row 3: Live Charts */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">CPU &amp; Suhu Real-time</h2>
              <p className="text-xs text-slate-400">
                Per-core: {metrics.cpu.cores.map((c, idx) => `C${idx} ${Math.round(c)}%`).join(' • ')}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="flex items-center gap-1 text-cyan-300">
                <span className="h-2 w-2 rounded-full bg-cyan-400" />
                CPU %
              </span>
              <span className="flex items-center gap-1 text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                Temp °C
              </span>
            </div>
          </div>

          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history}>
                <defs>
                  <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#22d3ee" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="tempGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="time" stroke="#64748b" fontSize={10} tickLine={false} />
                <YAxis domain={[0, 100]} stroke="#64748b" fontSize={10} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cpu"
                  name="CPU (%)"
                  stroke="#22d3ee"
                  strokeWidth={2}
                  fill="url(#cpuGrad)"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="temp"
                  name="Suhu (°C)"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  fill="url(#tempGrad)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Network className="h-4 w-4 text-emerald-400" />
                Trafik Jaringan
              </h2>
              <p className="text-xs text-slate-400">
                RX {formatRate(activeIface?.rxBytesPerSec || 0)} • TX{' '}
                {formatRate(activeIface?.txBytesPerSec || 0)}
                {activeIface ? ` • Total ${formatBytes(activeIface.rxTotalBytes)} / ${formatBytes(activeIface.txTotalBytes)}` : ''}
              </p>
            </div>

            <select
              value={activeIfaceName}
              onChange={(e) => setSelectedIface(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-mono text-slate-200 outline-none focus:border-cyan-500"
            >
              {interfaces.map((iface) => (
                <option key={iface.name} value={iface.name}>
                  {iface.name} ({iface.state})
                </option>
              ))}
            </select>
          </div>

          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={netChartData}>
                <defs>
                  <linearGradient id="rxGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="txGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#818cf8" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#818cf8" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="time" stroke="#64748b" fontSize={10} tickLine={false} />
                <YAxis stroke="#64748b" fontSize={10} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="rx"
                  name="RX (KB/s)"
                  stroke="#10b981"
                  strokeWidth={2}
                  fill="url(#rxGrad)"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="tx"
                  name="TX (KB/s)"
                  stroke="#818cf8"
                  strokeWidth={2}
                  fill="url(#txGrad)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 4: Pinned Services + Storage Table */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5 xl:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Pinned Services</h2>
              <p className="text-xs text-slate-400">
                Kontrol cepat layanan penting STB Anda
              </p>
            </div>
            <button
              onClick={() => onNavigate('services')}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              Kelola Semua →
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {metrics.pinnedServices.map((svc) => {
              const isActive = svc.active === 'active';
              const shortName = svc.unit.replace(/\.service$/, '');
              const rowBusy = busyKey?.startsWith(`svc:${svc.unit}:`);
              return (
                <div
                  key={svc.unit}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5 transition hover:border-slate-700"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isActive
                            ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                            : svc.active === 'failed'
                              ? 'bg-rose-400'
                              : 'bg-slate-500'
                        }`}
                      />
                      <span className="truncate font-mono text-xs font-semibold text-slate-200">
                        {shortName}
                      </span>
                    </div>
                    <span className="pl-4 text-[10px] uppercase tracking-wider text-slate-500">
                      {svc.active}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {isActive ? (
                      <button
                        title="Stop"
                        disabled={rowBusy}
                        onClick={() => onServiceAction(svc.unit, 'stop')}
                        className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                      >
                        <Square className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        title="Start"
                        disabled={rowBusy}
                        onClick={() => onServiceAction(svc.unit, 'start')}
                        className="rounded-md p-1.5 text-slate-400 transition hover:bg-emerald-500/15 hover:text-emerald-300 disabled:opacity-40"
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      title="Restart"
                      disabled={rowBusy}
                      onClick={() => onServiceAction(svc.unit, 'restart')}
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-amber-500/15 hover:text-amber-300 disabled:opacity-40"
                    >
                      <RotateCw className={`h-3.5 w-3.5 ${rowBusy ? 'animate-spin' : ''}`} />
                    </button>
                    <button
                      title="Lihat Log"
                      onClick={() => onOpenLogs(svc.unit)}
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-cyan-500/15 hover:text-cyan-300"
                    >
                      <FileText className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5 xl:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <HardDrive className="h-4 w-4 text-cyan-400" />
                Storage &amp; ZRAM
              </h2>
              <p className="text-xs text-slate-400">
                Pantau partisi eMMC, boot, ZRAM /var/log &amp; USB
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {metrics.disks.map((d) => {
              const barColor =
                d.usePercent >= 85
                  ? 'bg-rose-500'
                  : d.usePercent >= 70
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';
              return (
                <div
                  key={d.mount}
                  className="rounded-xl border border-slate-800 bg-slate-900/70 p-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-200">{d.mount}</span>
                    <span className="font-medium text-slate-300">
                      {formatBytes(d.usedBytes)} / {formatBytes(d.sizeBytes)} ({d.usePercent}%)
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                      style={{ width: `${Math.min(100, d.usePercent)}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-mono">{d.filesystem}</span>
                    <span>Sisa {formatBytes(d.availBytes)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
