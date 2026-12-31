import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Container,
  Download,
  Globe,
  HardDrive,
  Layers,
  Power,
  PowerOff,
  Puzzle,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatBytes } from '../api';
import type { PluginItem, StackMode, WebCasaOsConfig, WebCasaOsLiveProbe } from '../types';

interface PluginsPageProps {
  deviceId: string;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onPluginsChanged?: () => void;
}

type FilterTab = 'all' | 'installed' | 'active';

function statusBadge(status: PluginItem['status']) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Active
      </span>
    );
  }
  if (status === 'disabled') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
        Disabled
      </span>
    );
  }
  if (status === 'coming_soon') {
    return (
      <span className="inline-flex items-center rounded-full border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
        Segera Hadir
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
      Belum Terpasang
    </span>
  );
}

function servicePill(label: string, state: string) {
  const active = state === 'active';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
        active
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
          : 'border-slate-700/80 bg-slate-900/80 text-slate-400'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-400' : 'bg-slate-600'}`} />
      {label}: {active ? 'ON' : 'OFF'}
    </span>
  );
}

export function PluginsPage({ deviceId, onNotify, onPluginsChanged }: PluginsPageProps) {
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lastLog, setLastLog] = useState<{ title: string; output: string } | null>(null);

  // Install modal state
  const [installOpen, setInstallOpen] = useState(false);
  const [preflight, setPreflight] = useState<WebCasaOsLiveProbe | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [usbMount, setUsbMount] = useState('');
  const [casaosPort, setCasaosPort] = useState(81);
  const [installDocker, setInstallDocker] = useState(false);
  const [installCasaos, setInstallCasaos] = useState(false);
  const [configureDockerUsb, setConfigureDockerUsb] = useState(false);
  const [adoptLegacyPath, setAdoptLegacyPath] = useState('');

  // Disable modal state
  const [disableTarget, setDisableTarget] = useState<PluginItem | null>(null);
  const [switchToWebOnDisable, setSwitchToWebOnDisable] = useState(true);

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState<PluginItem | null>(null);
  const [purgeApps, setPurgeApps] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  // Switch options & config editor for active Web <-> CasaOS plugin
  const [dropCache, setDropCache] = useState(true);
  const [updateBoot, setUpdateBoot] = useState(false);
  const [switchingMode, setSwitchingMode] = useState<StackMode | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [cfgPort, setCfgPort] = useState(81);
  const [cfgBoot, setCfgBoot] = useState<'keep' | StackMode>('keep');
  const [cfgRemember, setCfgRemember] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);

  const loadPlugins = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listPlugins(deviceId);
      setPlugins(res.plugins);
      const wc = res.plugins.find((p) => p.id === 'web-casaos');
      if (wc) {
        const cfg = wc.config as WebCasaOsConfig;
        setCfgPort(cfg?.casaosPort || wc.live?.casaosPort || 81);
        setCfgBoot(cfg?.bootDefault || 'keep');
        setCfgRemember(cfg?.rememberContainers !== false);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat daftar plugin');
    } finally {
      setLoading(false);
    }
  }, [deviceId, onNotify]);

  useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  const openInstallModal = async () => {
    setInstallOpen(true);
    setPreflightLoading(true);
    setPreflight(null);
    try {
      const pf = await api.getWebCasaOsPreflight(deviceId);
      setPreflight(pf);
      setCasaosPort(pf.casaosPort && pf.casaosPort !== 80 ? pf.casaosPort : 81);
      setUsbMount(pf.usbMounts[0]?.mount || '');
      setInstallDocker(!pf.dockerInstalled);
      setInstallCasaos(!pf.casaosInstalled);
      setConfigureDockerUsb(Boolean(pf.usbMounts[0]?.mount && !pf.dockerDataRoot));
      setAdoptLegacyPath(pf.legacyScripts[0] || '');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Pre-flight check gagal');
    } finally {
      setPreflightLoading(false);
    }
  };

  const handleInstall = async () => {
    setBusyId('web-casaos:install');
    try {
      const res = await api.installPlugin(deviceId, 'web-casaos', {
        usbMount: usbMount || undefined,
        casaosPort,
        installDocker,
        installCasaos,
        configureDockerUsb: Boolean(configureDockerUsb && usbMount),
        adoptLegacyPath: adoptLegacyPath || undefined,
      });
      setInstallOpen(false);
      setLastLog({ title: 'Log Install Web ↔ CasaOS Switcher', output: res.output });
      onNotify('success', 'Plugin Web ↔ CasaOS berhasil dipasang & diaktifkan');
      await loadPlugins();
      onPluginsChanged?.();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memasang plugin');
    } finally {
      setBusyId(null);
    }
  };

  const handleEnable = async (pluginId: string) => {
    setBusyId(`${pluginId}:enable`);
    try {
      await api.enablePlugin(deviceId, pluginId);
      onNotify('success', 'Plugin diaktifkan');
      await loadPlugins();
      onPluginsChanged?.();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengaktifkan plugin');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDisable = async () => {
    if (!disableTarget) return;
    setBusyId(`${disableTarget.id}:disable`);
    try {
      const res = await api.disablePlugin(
        deviceId,
        disableTarget.id,
        disableTarget.id === 'web-casaos' ? switchToWebOnDisable : false
      );
      setDisableTarget(null);
      if (res.output) {
        setLastLog({ title: `Log Disable ${disableTarget.shortName}`, output: res.output });
      }
      onNotify('success', `Plugin ${disableTarget.shortName} dinonaktifkan`);
      await loadPlugins();
      onPluginsChanged?.();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menonaktifkan plugin');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (purgeApps && confirmText !== 'HAPUS') {
      onNotify('error', 'Ketik HAPUS untuk konfirmasi penghapusan CasaOS');
      return;
    }
    setBusyId(`${deleteTarget.id}:delete`);
    try {
      const res = await api.deletePlugin(deviceId, deleteTarget.id, {
        purgeApps,
        confirmText,
      });
      setDeleteTarget(null);
      setPurgeApps(false);
      setConfirmText('');
      setLastLog({ title: `Log Hapus ${deleteTarget.shortName}`, output: res.output });
      onNotify('success', `Plugin ${deleteTarget.shortName} dihapus`);
      await loadPlugins();
      onPluginsChanged?.();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus plugin');
    } finally {
      setBusyId(null);
    }
  };

  const handleSwitchMode = async (mode: StackMode) => {
    setSwitchingMode(mode);
    try {
      const res = await api.switchWebCasaOsMode(deviceId, {
        mode,
        dropCache,
        updateBoot,
      });
      const deltaMb = Math.round(res.ramDeltaBytes / (1024 * 1024));
      const deltaNote =
        deltaMb > 0 ? ` (+${deltaMb} MB RAM bebas)` : deltaMb < 0 ? ` (${deltaMb} MB RAM)` : '';
      onNotify('success', `Berhasil pindah ke ${mode.toUpperCase()} Mode${deltaNote}`);
      setLastLog({
        title: `Log Switch → ${mode.toUpperCase()} Mode`,
        output: res.output || `Mode aktif sekarang: ${mode}`,
      });
      await loadPlugins();
      onPluginsChanged?.();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal berpindah mode');
    } finally {
      setSwitchingMode(null);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      const res = await api.updateWebCasaOsConfig(deviceId, {
        casaosPort: cfgPort,
        bootDefault: cfgBoot,
        rememberContainers: cfgRemember,
        applyBootDefault: true,
      });
      onNotify('success', 'Pengaturan plugin disimpan');
      if (res.output) {
        setLastLog({ title: 'Log Simpan Pengaturan', output: res.output });
      }
      setShowConfig(false);
      await loadPlugins();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan');
    } finally {
      setSavingConfig(false);
    }
  };

  const filtered = plugins.filter((p) => {
    if (filter === 'installed') return p.installed;
    if (filter === 'active') return p.enabled;
    return true;
  });

  const webCasaOs = plugins.find((p) => p.id === 'web-casaos');
  const webCasaOsActive = Boolean(webCasaOs?.installed && webCasaOs?.enabled);
  const live = webCasaOs?.live || null;
  const wcConfig = (webCasaOs?.config as WebCasaOsConfig) || null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#0f172a]/90 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 text-cyan-300 ring-1 ring-cyan-500/30">
            <Puzzle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-100">Plugin Manager</h2>
            <p className="text-xs text-slate-400">
              Pasang, aktifkan, nonaktifkan, atau hapus fitur tambahan per STB secara modular.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl border border-slate-800 bg-slate-950/70 p-1 text-xs">
            {(
              [
                ['all', 'Semua'],
                ['installed', 'Terpasang'],
                ['active', 'Aktif'],
              ] as Array<[FilterTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setFilter(key)}
                className={`rounded-lg px-3 py-1.5 font-medium transition ${
                  filter === key
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={() => void loadPlugins()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Active Web <-> CasaOS Management Panel */}
      {webCasaOsActive && live && (
        <section className="rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-[#0f172a] via-[#0e1a2d] to-[#0d1f22] p-5 shadow-lg shadow-cyan-950/20">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  Kontrol Mode: Web Stack ↔ CasaOS
                </h3>
                <span className="rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-200">
                  Mode: {live.activeMode}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                RAM bebas: <span className="font-semibold text-slate-200">{formatBytes(live.memAvailBytes)}</span> / {formatBytes(live.memTotalBytes)} · eMMC `/`:{' '}
                <span className="font-semibold text-slate-200">{formatBytes(live.rootDisk.availBytes)} bebas</span> ({live.rootDisk.usePercent}%)
                {wcConfig?.casaosPort ? ` · Port CasaOS: :${wcConfig.casaosPort}` : ''}
                {live.dockerDataRoot ? ` · Docker: ${live.dockerDataRoot}` : ''}
              </p>
            </div>
            <button
              onClick={() => setShowConfig((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Settings className="h-3.5 w-3.5" />
              Pengaturan
            </button>
          </div>

          {/* Service pills */}
          <div className="mt-4 flex flex-wrap gap-2">
            {servicePill('Nginx', live.services.nginx)}
            {servicePill('MariaDB', live.services.mariadb)}
            {servicePill('Docker', live.services.docker)}
            {servicePill('CasaOS', live.services.casaos)}
          </div>

          {/* Warnings */}
          {live.warnings.length > 0 && (
            <div className="mt-3 space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              {live.warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Switch Mode Buttons */}
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {(
              [
                {
                  mode: 'web' as StackMode,
                  title: 'Web Mode',
                  desc: 'Nginx, PHP-FPM, MariaDB ON · Docker & CasaOS OFF (hemat RAM).',
                  icon: Globe,
                  accent: 'emerald',
                },
                {
                  mode: 'casaos' as StackMode,
                  title: 'CasaOS Mode',
                  desc: 'Docker & CasaOS ON (restore container terakhir) · Web Stack OFF.',
                  icon: Container,
                  accent: 'cyan',
                },
                {
                  mode: 'hybrid' as StackMode,
                  title: 'Hybrid Mode',
                  desc: 'Keduanya aktif bersamaan (pastikan port CasaOS bukan :80).',
                  icon: Layers,
                  accent: 'violet',
                },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const isCurrent = live.activeMode === opt.mode;
              const isBusy = switchingMode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  onClick={() => void handleSwitchMode(opt.mode)}
                  disabled={switchingMode !== null}
                  className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition ${
                    isCurrent
                      ? 'border-cyan-400/60 bg-cyan-500/15 ring-1 ring-cyan-400/30'
                      : 'border-slate-700/80 bg-slate-900/70 hover:border-slate-500 hover:bg-slate-800/80'
                  } disabled:opacity-60`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-100">
                      <Icon className="h-4 w-4 text-cyan-300" />
                      {opt.title}
                    </span>
                    {isBusy ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-cyan-300" />
                    ) : isCurrent ? (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        Aktif
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Switch Options */}
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={dropCache}
                onChange={(e) => setDropCache(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-cyan-500"
              />
              Drop cache RAM setelah switch
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={updateBoot}
                onChange={(e) => setUpdateBoot(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-cyan-500"
              />
              Jadikan boot default (`systemctl enable/disable`)
            </label>
            {wcConfig?.lastContainers && wcConfig.lastContainers.length > 0 && (
              <span className="text-[11px] text-slate-400">
                Container diingat: {wcConfig.lastContainers.join(', ')}
              </span>
            )}
          </div>

          {/* Config Editor Drawer */}
          {showConfig && (
            <div className="mt-4 rounded-xl border border-slate-700/80 bg-slate-950/70 p-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-xs text-slate-300">
                  <span className="mb-1 block font-medium">Port CasaOS</span>
                  <input
                    type="number"
                    min={80}
                    max={65535}
                    value={cfgPort}
                    onChange={(e) => setCfgPort(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </label>
                <label className="text-xs text-slate-300">
                  <span className="mb-1 block font-medium">Boot Default</span>
                  <select
                    value={cfgBoot}
                    onChange={(e) => setCfgBoot(e.target.value as 'keep' | StackMode)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-cyan-500"
                  >
                    <option value="keep">Biarkan seperti saat ini</option>
                    <option value="web">Web Mode saat boot</option>
                    <option value="casaos">CasaOS Mode saat boot</option>
                    <option value="hybrid">Hybrid Mode saat boot</option>
                  </select>
                </label>
                <label className="flex items-end pb-1.5 text-xs text-slate-300">
                  <span className="inline-flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={cfgRemember}
                      onChange={(e) => setCfgRemember(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-900 text-cyan-500"
                    />
                    Remember last containers
                  </span>
                </label>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  onClick={() => setShowConfig(false)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  onClick={() => void handleSaveConfig()}
                  disabled={savingConfig}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-60"
                >
                  {savingConfig && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  Simpan Pengaturan
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Plugin Cards Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {filtered.map((plugin) => {
          const isComingSoon = Boolean(plugin.comingSoon);
          return (
            <div
              key={plugin.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#0f172a]/90 p-5 transition hover:border-slate-700"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-100">{plugin.name}</h3>
                      <span className="text-[10px] text-slate-500">v{plugin.version}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      {statusBadge(plugin.status)}
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-slate-400">
                        {plugin.category}
                      </span>
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-400">{plugin.description}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {plugin.requirements.map((req) => (
                    <span
                      key={req}
                      className="rounded-md border border-slate-800 bg-slate-950/60 px-2 py-0.5 text-[10px] text-slate-400"
                    >
                      {req}
                    </span>
                  ))}
                </div>
                {plugin.id === 'web-casaos' && plugin.live && (
                  <div className="mt-3 flex flex-wrap gap-2 text-[10px] text-slate-400">
                    <span>Docker: {plugin.live.dockerInstalled ? '✓' : '✗'}</span>
                    <span>CasaOS: {plugin.live.casaosInstalled ? '✓' : '✗'}</span>
                    <span>Nginx: {plugin.live.nginxInstalled ? '✓' : '✗'}</span>
                    <span>Mode: <strong className="text-slate-200 uppercase">{plugin.live.activeMode}</strong></span>
                    {plugin.live.switchPanelKind === 'legacy' && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-300">
                        CLI lama: {plugin.live.switchPanelPath}
                      </span>
                    )}
                    {plugin.live.switchPanelKind === 'plugin' && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-300">
                        CLI v2 aktif
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
                {isComingSoon ? (
                  <span className="text-[11px] text-slate-500">Menunggu rilis berikutnya</span>
                ) : !plugin.installed ? (
                  <button
                    onClick={() => void openInstallModal()}
                    disabled={busyId !== null}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-cyan-500 disabled:opacity-60"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {plugin.id === 'web-casaos' && plugin.live?.switchPanelKind === 'legacy'
                      ? 'Adopt & Upgrade'
                      : 'Install'}
                  </button>
                ) : (
                  <>
                    {plugin.enabled ? (
                      <button
                        onClick={() => {
                          setDisableTarget(plugin);
                          setSwitchToWebOnDisable(true);
                        }}
                        disabled={busyId !== null}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-60"
                      >
                        <PowerOff className="h-3.5 w-3.5" />
                        Disable
                      </button>
                    ) : (
                      <button
                        onClick={() => void handleEnable(plugin.id)}
                        disabled={busyId !== null}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
                      >
                        <Power className="h-3.5 w-3.5" />
                        Active
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setDeleteTarget(plugin);
                        setPurgeApps(false);
                        setConfirmText('');
                      }}
                      disabled={busyId !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Last Log Viewer */}
      {lastLog && (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200">{lastLog.title}</span>
            <button
              onClick={() => setLastLog(null)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <pre className="max-h-56 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-emerald-300 whitespace-pre-wrap">
            {lastLog.output}
          </pre>
        </div>
      )}

      {/* Install Modal */}
      {installOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0f172a] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-100">
                Install Plugin: Web ↔ CasaOS Switcher
              </h3>
              <button
                onClick={() => setInstallOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {preflightLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-400">
                <RefreshCw className="h-4 w-4 animate-spin text-cyan-400" />
                Menjalankan pre-flight check di STB...
              </div>
            ) : preflight ? (
              <div className="mt-4 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-[11px]">
                  <div>OS: <strong className="text-slate-200">{preflight.os}</strong></div>
                  <div>Arch: <strong className="text-slate-200">{preflight.arch}</strong></div>
                  <div>RAM Bebas: <strong className="text-slate-200">{formatBytes(preflight.memAvailBytes)}</strong></div>
                  <div>eMMC Bebas: <strong className="text-slate-200">{formatBytes(preflight.rootDisk.availBytes)}</strong></div>
                  <div>Docker: <strong className={preflight.dockerInstalled ? 'text-emerald-300' : 'text-amber-300'}>{preflight.dockerInstalled ? 'Terpasang' : 'Belum ada'}</strong></div>
                  <div>CasaOS: <strong className={preflight.casaosInstalled ? 'text-emerald-300' : 'text-amber-300'}>{preflight.casaosInstalled ? 'Terpasang' : 'Belum ada'}</strong></div>
                </div>

                {preflight.legacyScripts.length > 0 && (
                  <label className="block text-slate-300">
                    <span className="mb-1 block font-medium text-cyan-300">
                      Script switch lama terdeteksi (Adopt)
                    </span>
                    <select
                      value={adoptLegacyPath}
                      onChange={(e) => setAdoptLegacyPath(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    >
                      <option value="">Buat standar baru tanpa adopt</option>
                      {preflight.legacyScripts.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block text-slate-300">
                  <span className="mb-1 block font-medium">Port CasaOS (hindari :80 jika pakai Nginx)</span>
                  <input
                    type="number"
                    min={80}
                    max={65535}
                    value={casaosPort}
                    onChange={(e) => setCasaosPort(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  />
                </label>

                {preflight.usbMounts.length > 0 && (
                  <label className="block text-slate-300">
                    <span className="mb-1 inline-flex items-center gap-1.5 font-medium">
                      <HardDrive className="h-3.5 w-3.5 text-cyan-400" />
                      Penyimpanan USB Eksternal (`/mnt/*`)
                    </span>
                    <select
                      value={usbMount}
                      onChange={(e) => setUsbMount(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    >
                      <option value="">Tidak pakai USB (gunakan eMMC)</option>
                      {preflight.usbMounts.map((m) => (
                        <option key={m.mount} value={m.mount}>
                          {m.mount} ({formatBytes(m.availBytes)} bebas)
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  {!preflight.dockerInstalled && (
                    <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={installDocker}
                        onChange={(e) => setInstallDocker(e.target.checked)}
                      />
                      Auto-install Docker Engine (`get.docker.com`)
                    </label>
                  )}
                  {!preflight.casaosInstalled && (
                    <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={installCasaos}
                        onChange={(e) => setInstallCasaos(e.target.checked)}
                      />
                      Auto-install CasaOS (`get.casaos.io`)
                    </label>
                  )}
                  {usbMount && (
                    <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={configureDockerUsb}
                        onChange={(e) => setConfigureDockerUsb(e.target.checked)}
                      />
                      Arahkan Docker `data-root` ke <code>{usbMount}/docker</code>
                    </label>
                  )}
                  {preflight.dockerInstalled && preflight.casaosInstalled && !usbMount && (
                    <div className="flex items-center gap-2 text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Docker &amp; CasaOS sudah terpasang — hanya akan memasang helper switcher.
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setInstallOpen(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={() => void handleInstall()}
                disabled={preflightLoading || busyId !== null}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-60"
              >
                {busyId === 'web-casaos:install' && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                Pasang &amp; Aktifkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Disable Modal */}
      {disableTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-100">
              Nonaktifkan {disableTarget.name}?
            </h3>
            <p className="mt-2 text-xs text-slate-400">
              Plugin akan dinonaktifkan sementara tanpa menghapus file atau konfigurasi di STB.
            </p>
            {disableTarget.id === 'web-casaos' && (
              <label className="mt-4 flex cursor-pointer items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={switchToWebOnDisable}
                  onChange={(e) => setSwitchToWebOnDisable(e.target.checked)}
                />
                Kembalikan ke Web Mode sebelum disable (hemat RAM &amp; jaga web live)
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setDisableTarget(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={() => void handleConfirmDisable()}
                disabled={busyId !== null}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-60"
              >
                Disable Plugin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-[#0f172a] p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-rose-200">
              Hapus {deleteTarget.name}?
            </h3>
            <p className="mt-2 text-xs text-slate-400">
              Secara default hanya menghapus helper switcher plugin dari STB Panel. Web Stack (Nginx, PHP, MariaDB) tidak akan pernah dihapus.
            </p>
            {deleteTarget.id === 'web-casaos' && (
              <div className="mt-4 space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
                <label className="flex cursor-pointer items-center gap-2 text-rose-200">
                  <input
                    type="checkbox"
                    checked={purgeApps}
                    onChange={(e) => setPurgeApps(e.target.checked)}
                  />
                  Hapus juga CasaOS dari STB (opsional)
                </label>
                {purgeApps && (
                  <label className="block text-slate-300">
                    <span className="mb-1 block text-[11px]">
                      Ketik <strong>HAPUS</strong> untuk konfirmasi uninstall CasaOS:
                    </span>
                    <input
                      type="text"
                      value={confirmText}
                      onChange={(e) => setConfirmText(e.target.value)}
                      placeholder="HAPUS"
                      className="w-full rounded-lg border border-rose-500/40 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-rose-400"
                    />
                  </label>
                )}
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={() => void handleConfirmDelete()}
                disabled={busyId !== null || (purgeApps && confirmText !== 'HAPUS')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                Hapus Plugin
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
