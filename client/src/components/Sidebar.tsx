import {
  Activity,
  Archive,
  ChevronDown,
  Clock,
  Container,
  Cpu,
  Database,
  FolderOpen,
  GitBranch,
  Globe,
  HardDrive,
  Home,
  Layers,
  Network,
  Plus,
  Puzzle,
  Server,
  Settings,
  Terminal,
  X,
} from 'lucide-react';
import type { DeviceProfile, NavTab } from '../types';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  devices: DeviceProfile[];
  activeDeviceId: string | null;
  onSelectDevice: (id: string) => void;
  onAddDevice: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface MenuItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  phase?: string;
}

const MENU_ITEMS: MenuItem[] = [
  { id: 'fleet', label: 'Fleet (All STBs)', icon: Layers },
  { id: 'home', label: 'Home', icon: Home },
  { id: 'websites', label: 'Websites', icon: Globe },
  { id: 'deploy', label: 'GitHub Deploy', icon: GitBranch },
  { id: 'databases', label: 'Databases', icon: Database },
  { id: 'backups', label: 'Backups & Alerts', icon: Archive },
  { id: 'network', label: 'Network & Cleanup', icon: Network },
  { id: 'storage', label: 'Storage & Disks', icon: HardDrive },
  { id: 'health', label: 'Health & Processes', icon: Cpu },
  { id: 'services', label: 'Services', icon: Activity },
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'files', label: 'Files', icon: FolderOpen },
  { id: 'docker', label: 'Docker', icon: Container },
  { id: 'plugins', label: 'Plugins', icon: Puzzle },
  { id: 'cron', label: 'Cron & Security', icon: Clock },
  { id: 'settings', label: 'Servers & Settings', icon: Settings },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  devices,
  activeDeviceId,
  onSelectDevice,
  onAddDevice,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const content = (
    <div className="flex h-full flex-col border-r border-slate-800/90 bg-[#0d1424]">
      {/* Brand */}
      <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-emerald-500 text-white shadow-lg shadow-cyan-500/20">
            <Server className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-wide text-slate-100">STB Panel</div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-cyan-400">
              Client-Remote SSH-Multi
            </div>
          </div>
        </div>
        <button
          onClick={onCloseMobile}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Device Switcher */}
      <div className="border-b border-slate-800/80 p-3">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Target Server
          </span>
          <button
            onClick={onAddDevice}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-cyan-400 transition hover:bg-cyan-500/10"
          >
            <Plus className="h-3 w-3" />
            Add
          </button>
        </div>

        <div className="relative">
          <select
            value={activeDeviceId || ''}
            onChange={(e) => onSelectDevice(e.target.value)}
            disabled={devices.length === 0}
            className="w-full appearance-none rounded-lg border border-slate-700/80 bg-slate-900/90 py-2 pl-3 pr-8 text-xs font-medium text-slate-200 outline-none focus:border-cyan-500 disabled:opacity-60"
          >
            {devices.length === 0 ? (
              <option value="">Belum ada server</option>
            ) : (
              devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.host})
                </option>
              ))
            )}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        </div>
      </div>

      {/* Menu */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {MENU_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
                active
                  ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-inset ring-cyan-500/30'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon className={`h-4 w-4 ${active ? 'text-cyan-400' : 'text-slate-500'}`} />
                {item.label}
              </span>
              {item.phase && (
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                  {item.phase}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="border-t border-slate-800/80 px-4 py-3 text-[11px] text-slate-500">
        <div className="flex items-center justify-between">
          <span>Fase 4 Complete</span>
          <span className="text-emerald-400/90">AES-256-GCM</span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-64 shrink-0 lg:block">{content}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm" onClick={onCloseMobile} />
          <aside className="relative z-50 w-64 max-w-[80vw]">{content}</aside>
        </div>
      )}
    </>
  );
}
