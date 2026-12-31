import { Clock, Menu, Power, RotateCw, Thermometer, Wifi, WifiOff } from 'lucide-react';
import { formatUptime } from '../api';
import type { DeviceProfile, SystemMetrics } from '../types';

interface TopbarProps {
  device: DeviceProfile | null;
  metrics: SystemMetrics | null;
  wsState: 'connected' | 'connecting' | 'disconnected' | 'error';
  onOpenMobileMenu: () => void;
  onReboot: () => void;
  onShutdown: () => void;
}

export function Topbar({
  device,
  metrics,
  wsState,
  onOpenMobileMenu,
  onReboot,
  onShutdown,
}: TopbarProps) {
  const tempC = metrics?.thermal?.[0]?.tempC;
  const tempColor =
    tempC === undefined
      ? 'text-slate-400 border-slate-700 bg-slate-800/60'
      : tempC >= 75
        ? 'text-rose-300 border-rose-500/40 bg-rose-500/10'
        : tempC >= 65
          ? 'text-amber-300 border-amber-500/40 bg-amber-500/10'
          : 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10';

  const tailscaleIp = metrics?.network.interfaces.find((i) => i.name === 'tailscale0')?.ips[0];
  const lanIp = metrics?.network.interfaces.find((i) => i.name === 'eth0' || i.name === 'wlan0')
    ?.ips[0];

  const statusBadge =
    wsState === 'connected'
      ? { label: 'Live', icon: Wifi, cls: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30' }
      : wsState === 'connecting'
        ? { label: 'Connecting', icon: RotateCw, cls: 'text-amber-300 bg-amber-500/10 border-amber-500/30' }
        : { label: 'Offline', icon: WifiOff, cls: 'text-rose-300 bg-rose-500/10 border-rose-500/30' };

  const StatusIcon = statusBadge.icon;

  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0d1424]/95 px-4 backdrop-blur lg:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          onClick={onOpenMobileMenu}
          className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-sm font-semibold text-slate-100 sm:text-base">
              {device ? device.name : 'STBPanel Dashboard'}
            </h1>
            {device && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadge.cls}`}
              >
                <StatusIcon className={`h-3 w-3 ${wsState === 'connecting' ? 'animate-spin' : ''}`} />
                {statusBadge.label}
              </span>
            )}
          </div>
          <p className="truncate text-[11px] text-slate-400">
            {metrics
              ? `${metrics.os} • ${metrics.model || metrics.arch}`
              : device
                ? `${device.username}@${device.host}:${device.port}`
                : 'Tambahkan server STB untuk mulai memonitor'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {tailscaleIp && (
          <span className="hidden rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 font-mono text-[11px] text-cyan-300 xl:inline-flex">
            TS {tailscaleIp.split('/')[0]}
          </span>
        )}
        {lanIp && (
          <span className="hidden rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 font-mono text-[11px] text-slate-300 xl:inline-flex">
            LAN {lanIp.split('/')[0]}
          </span>
        )}
        {tempC !== undefined && (
          <span
            className={`hidden items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold sm:inline-flex ${tempColor}`}
          >
            <Thermometer className="h-3.5 w-3.5" />
            {tempC.toFixed(1)}°C
          </span>
        )}
        {metrics && (
          <span className="hidden items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800/60 px-2.5 py-1 text-xs text-slate-300 md:inline-flex">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            {formatUptime(metrics.uptimeSec)}
          </span>
        )}

        {device && (
          <div className="ml-1 flex items-center gap-1.5">
            <button
              onClick={onReboot}
              title="Reboot STB"
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reboot</span>
            </button>
            <button
              onClick={onShutdown}
              title="Shutdown STB"
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
            >
              <Power className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Shutdown</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
