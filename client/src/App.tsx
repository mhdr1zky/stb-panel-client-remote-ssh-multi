import { useCallback, useEffect, useState } from 'react';
import { Plus, Server, ShieldCheck } from 'lucide-react';
import { api, buildWsUrl } from './api';
import { ConfirmModal } from './components/ConfirmModal';
import { DeviceModal } from './components/DeviceModal';
import { LogModal } from './components/LogModal';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { BackupsAlertsPage } from './pages/BackupsAlertsPage';
import { ComingSoonPage } from './pages/ComingSoonPage';
import { CronPage } from './pages/CronPage';
import { DatabasesPage } from './pages/DatabasesPage';
import { DeployPage } from './pages/DeployPage';
import { DockerPage } from './pages/DockerPage';
import { FilesPage } from './pages/FilesPage';
import { FleetPage } from './pages/FleetPage';
import { HealthPage } from './pages/HealthPage';
import { HomePage } from './pages/HomePage';
import { NetworkPage } from './pages/NetworkPage';
import { PluginsPage } from './pages/PluginsPage';
import { ServicesPage } from './pages/ServicesPage';
import { SettingsPage } from './pages/SettingsPage';
import { StoragePage } from './pages/StoragePage';
import { TerminalPage } from './pages/TerminalPage';
import { WebsitesPage } from './pages/WebsitesPage';
import type {
  DeviceProfile,
  MetricHistoryPoint,
  NavTab,
  PowerAction,
  ServiceAction,
  SystemMetrics,
} from './types';

interface Toast {
  id: number;
  type: 'success' | 'error';
  message: string;
}

const MAX_HISTORY = 30;
const ACTIVE_DEVICE_KEY = 'stbpanel_active_device_id';

export default function App() {
  const [devices, setDevices] = useState<DeviceProfile[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [filesInitialPath, setFilesInitialPath] = useState<string | null>(null);
  const [activeStackMode, setActiveStackMode] = useState<'web' | 'casaos' | 'hybrid' | 'idle' | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [history, setHistory] = useState<MetricHistoryPoint[]>([]);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [wsState, setWsState] = useState<'connected' | 'connecting' | 'disconnected' | 'error'>(
    'disconnected'
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<DeviceProfile | null>(null);
  const [logTargetUnit, setLogTargetUnit] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      const list = await api.listDevices();
      setDevices(list);
      setActiveDeviceId((current) => {
        if (current && list.some((d) => d.id === current)) return current;
        const stored = localStorage.getItem(ACTIVE_DEVICE_KEY);
        if (stored && list.some((d) => d.id === stored)) return stored;
        return list[0]?.id || null;
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memuat daftar server');
    } finally {
      setLoadingDevices(false);
    }
  }, [notify]);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  useEffect(() => {
    if (activeDeviceId) {
      localStorage.setItem(ACTIVE_DEVICE_KEY, activeDeviceId);
    }
  }, [activeDeviceId]);

  const activeDevice = devices.find((d) => d.id === activeDeviceId) || null;

  const refreshActiveStackMode = useCallback(async (devId: string | null) => {
    if (!devId) {
      setActiveStackMode(null);
      return;
    }
    try {
      const res = await api.listPlugins(devId);
      const wc = res.plugins.find((p) => p.id === 'web-casaos');
      if (wc && wc.installed && wc.enabled && wc.live) {
        setActiveStackMode(wc.live.activeMode);
      } else {
        setActiveStackMode(null);
      }
    } catch {
      setActiveStackMode(null);
    }
  }, []);

  useEffect(() => {
    void refreshActiveStackMode(activeDeviceId);
  }, [activeDeviceId, refreshActiveStackMode]);

  // Live metrics WebSocket stream
  useEffect(() => {
    setMetrics(null);
    setHistory([]);
    setMetricsError(null);

    if (!activeDeviceId) {
      setWsState('disconnected');
      return;
    }

    setWsState('connecting');
    const ws = new WebSocket(buildWsUrl({ type: 'metrics', deviceId: activeDeviceId }));

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'metrics') {
          const data = msg.data as SystemMetrics;
          setWsState('connected');
          setMetricsError(null);
          setMetrics(data);

          const label = new Date(data.timestamp).toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          const ramPct =
            data.memory.totalBytes > 0
              ? Math.round((data.memory.usedBytes / data.memory.totalBytes) * 1000) / 10
              : 0;
          const netByIface: Record<string, { rxKB: number; txKB: number }> = {};
          for (const iface of data.network.interfaces) {
            netByIface[iface.name] = {
              rxKB: Math.round((iface.rxBytesPerSec / 1024) * 10) / 10,
              txKB: Math.round((iface.txBytesPerSec / 1024) * 10) / 10,
            };
          }

          setHistory((prev) => [
            ...prev.slice(-(MAX_HISTORY - 1)),
            {
              time: label,
              cpu: data.cpu.totalPercent,
              temp: data.thermal[0]?.tempC ?? 0,
              ram: ramPct,
              netByIface,
            },
          ]);
        } else if (msg.type === 'error') {
          setWsState('error');
          setMetricsError(msg.message || 'Gagal membaca metrik STB');
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      setWsState('error');
    };

    ws.onclose = () => {
      setWsState((prev) => (prev === 'error' ? 'error' : 'disconnected'));
    };

    return () => {
      ws.close();
    };
  }, [activeDeviceId]);

  const handleSetGovernor = async (gov: string) => {
    if (!activeDeviceId) return;
    setBusyKey(`gov:${gov}`);
    try {
      await api.setGovernor(activeDeviceId, gov);
      notify('success', `CPU governor diubah ke ${gov}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mengubah CPU governor');
    } finally {
      setBusyKey(null);
    }
  };

  const executePower = async (action: PowerAction) => {
    if (!activeDeviceId) return;
    setBusyKey(`power:${action}`);
    try {
      await api.powerAction(activeDeviceId, action);
      notify('success', `Perintah ${action} berhasil dikirim`);
      if (action === 'reboot' || action === 'shutdown') {
        void refreshDevices();
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : `Gagal menjalankan ${action}`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickPower = (action: PowerAction) => {
    if (action === 'restart_network') {
      setConfirmState({
        title: 'Restart Networking STB?',
        message: 'Koneksi SSH/Tailscale dapat terputus sesaat ketika layanan jaringan di-restart.',
        confirmLabel: 'Restart Network',
        onConfirm: () => executePower(action),
      });
      return;
    }
    if (action === 'reboot') {
      setConfirmState({
        title: `Reboot ${activeDevice?.name || 'STB'}?`,
        message: 'Semua layanan akan berhenti sementara dan perangkat akan menyala ulang.',
        confirmLabel: 'Reboot Sekarang',
        danger: true,
        onConfirm: () => executePower(action),
      });
      return;
    }
    if (action === 'shutdown') {
      setConfirmState({
        title: `Shutdown ${activeDevice?.name || 'STB'}?`,
        message:
          'STB akan dimatikan sepenuhnya. Anda harus menyalakan ulang secara fisik untuk mengaksesnya kembali.',
        confirmLabel: 'Matikan STB',
        danger: true,
        onConfirm: () => executePower(action),
      });
      return;
    }
    void executePower(action);
  };

  const handleServiceAction = async (unit: string, action: ServiceAction) => {
    if (!activeDeviceId) return;
    const run = async () => {
      setBusyKey(`svc:${unit}:${action}`);
      try {
        const res = await api.serviceAction(activeDeviceId, unit, action);
        notify('success', `${unit}: ${action} → ${res.active}`);
        setMetrics((prev) =>
          prev
            ? {
                ...prev,
                pinnedServices: prev.pinnedServices.map((s) =>
                  s.unit === unit ? { ...s, active: res.active } : s
                ),
              }
            : prev
        );
      } catch (err) {
        notify('error', err instanceof Error ? err.message : `Gagal ${action} ${unit}`);
      } finally {
        setBusyKey(null);
      }
    };

    if (action === 'stop') {
      setConfirmState({
        title: `Hentikan ${unit}?`,
        message: 'Layanan akan dihentikan sampai Anda menjalankannya kembali.',
        confirmLabel: 'Stop Service',
        danger: true,
        onConfirm: run,
      });
      return;
    }
    await run();
  };

  const handleConfirmRun = async () => {
    if (!confirmState) return;
    setConfirmLoading(true);
    try {
      await confirmState.onConfirm();
    } finally {
      setConfirmLoading(false);
      setConfirmState(null);
    }
  };

  return (
    <div className="flex h-screen overflow-hidden bg-[#0b1120] text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        devices={devices}
        activeDeviceId={activeDeviceId}
        onSelectDevice={(id) => {
          setActiveDeviceId(id);
          setActiveTab((prev) => (prev === 'settings' ? 'settings' : prev));
        }}
        onAddDevice={() => {
          setEditingDevice(null);
          setDeviceModalOpen(true);
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar
          device={activeDevice}
          metrics={metrics}
          wsState={wsState}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onReboot={() => handleQuickPower('reboot')}
          onShutdown={() => handleQuickPower('shutdown')}
        />

        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          {loadingDevices ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              Memuat konfigurasi STBPanel...
            </div>
          ) : !activeDevice && activeTab !== 'settings' && activeTab !== 'fleet' ? (
            <div className="mx-auto mt-10 max-w-xl rounded-3xl border border-slate-800/90 bg-[#0f172a]/90 p-8 text-center shadow-2xl">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 text-cyan-400 ring-1 ring-cyan-500/30">
                <Server className="h-7 w-7" />
              </div>
              <h2 className="mt-5 text-xl font-bold text-slate-100">
                Selamat Datang di STB Panel Client-Remote SSH-Multi
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Panel pengendali STB bergaya <strong>aaPanel</strong> di sisi client via SSH &amp;
                SFTP tanpa memasang agent apa pun di STB Anda.
              </p>
              <button
                onClick={() => {
                  setEditingDevice(null);
                  setDeviceModalOpen(true);
                }}
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-cyan-600/20 transition hover:bg-cyan-500"
              >
                <Plus className="h-4 w-4" />
                Tambah Server STB Pertama
              </button>
              <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Kredensial dienkripsi lokal dengan AES-256-GCM
              </div>
            </div>
          ) : activeTab === 'fleet' ? (
            <FleetPage
              onOpenDevice={(id) => {
                setActiveDeviceId(id);
                setActiveTab('home');
              }}
              onAddDevice={() => {
                setEditingDevice(null);
                setDeviceModalOpen(true);
              }}
              onNotify={notify}
            />
          ) : activeTab === 'home' ? (
            <HomePage
              metrics={metrics}
              history={history}
              error={metricsError}
              busyKey={busyKey}
              activeStackMode={activeStackMode}
              onSetGovernor={handleSetGovernor}
              onQuickPower={handleQuickPower}
              onServiceAction={handleServiceAction}
              onOpenLogs={(unit) => setLogTargetUnit(unit)}
              onNavigate={setActiveTab}
            />
          ) : activeTab === 'websites' && activeDevice ? (
            <WebsitesPage
              deviceId={activeDevice.id}
              deviceHost={activeDevice.host}
              onNotify={notify}
              onOpenFolder={(folderPath) => {
                setFilesInitialPath(folderPath);
                setActiveTab('files');
              }}
            />
          ) : activeTab === 'deploy' && activeDevice ? (
            <DeployPage
              deviceId={activeDevice.id}
              onNotify={notify}
              onOpenFilesPath={(folderPath) => {
                setFilesInitialPath(folderPath);
                setActiveTab('files');
              }}
            />
          ) : activeTab === 'databases' && activeDevice ? (
            <DatabasesPage deviceId={activeDevice.id} onNotify={notify} />
          ) : activeTab === 'backups' && activeDevice ? (
            <BackupsAlertsPage deviceId={activeDevice.id} onNotify={notify} />
          ) : activeTab === 'health' && activeDevice ? (
            <HealthPage deviceId={activeDevice.id} onNotify={notify} />
          ) : activeTab === 'network' && activeDevice ? (
            <NetworkPage deviceId={activeDevice.id} onNotify={notify} />
          ) : activeTab === 'storage' && activeDevice ? (
            <StoragePage
              deviceId={activeDevice.id}
              onNotify={notify}
              onOpenFilesPath={(folderPath) => {
                setFilesInitialPath(folderPath);
                setActiveTab('files');
              }}
            />
          ) : activeTab === 'files' && activeDevice ? (
            <FilesPage
              deviceId={activeDevice.id}
              initialPath={filesInitialPath}
              onNotify={notify}
            />
          ) : activeTab === 'docker' && activeDevice ? (
            <DockerPage deviceId={activeDevice.id} onNotify={notify} />
          ) : activeTab === 'plugins' && activeDevice ? (
            <PluginsPage
              deviceId={activeDevice.id}
              onNotify={notify}
              onPluginsChanged={() => void refreshActiveStackMode(activeDevice.id)}
            />
          ) : activeTab === 'cron' && activeDevice ? (
            <CronPage
              device={activeDevice}
              onDeviceUpdated={(updated) => {
                setDevices((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
              }}
              onNotify={notify}
            />
          ) : activeTab === 'services' && activeDevice ? (
            <ServicesPage
              deviceId={activeDevice.id}
              pinnedServices={activeDevice.pinnedServices}
              onPinnedChange={(services) => {
                setDevices((prev) =>
                  prev.map((d) =>
                    d.id === activeDevice.id ? { ...d, pinnedServices: services } : d
                  )
                );
              }}
              onOpenLogs={(unit) => setLogTargetUnit(unit)}
              onNotify={notify}
            />
          ) : activeTab === 'terminal' && activeDevice ? (
            <TerminalPage
              deviceId={activeDevice.id}
              deviceLabel={`${activeDevice.name} (${activeDevice.username}@${activeDevice.host})`}
            />
          ) : activeTab === 'settings' ? (
            <SettingsPage
              devices={devices}
              activeDeviceId={activeDeviceId}
              onSelectDevice={setActiveDeviceId}
              onAddDevice={() => {
                setEditingDevice(null);
                setDeviceModalOpen(true);
              }}
              onEditDevice={(device) => {
                setEditingDevice(device);
                setDeviceModalOpen(true);
              }}
              onDeleteDevice={(device) => {
                setConfirmState({
                  title: `Hapus ${device.name}?`,
                  message:
                    'Profil server dan kredensial terenkripsi akan dihapus dari komputer ini.',
                  confirmLabel: 'Hapus',
                  danger: true,
                  onConfirm: async () => {
                    await api.deleteDevice(device.id);
                    notify('success', `${device.name} dihapus`);
                    await refreshDevices();
                  },
                });
              }}
              onConnect={async (device) => {
                try {
                  await api.connectDevice(device.id);
                  notify('success', `Terhubung ke ${device.name}`);
                  await refreshDevices();
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'Gagal terhubung');
                }
              }}
              onDisconnect={async (device) => {
                await api.disconnectDevice(device.id);
                notify('success', `Koneksi ${device.name} diputus`);
                await refreshDevices();
              }}
            />
          ) : (
            <ComingSoonPage tab={activeTab} />
          )}
        </main>
      </div>

      {/* Modals */}
      <DeviceModal
        open={deviceModalOpen}
        editingDevice={editingDevice}
        onClose={() => setDeviceModalOpen(false)}
        onSaved={(saved) => {
          notify('success', `Server ${saved.name} disimpan`);
          setActiveDeviceId(saved.id);
          void refreshDevices();
        }}
        onBulkSaved={(count) => {
          notify('success', `${count} server STB berhasil diimpor`);
          setActiveTab('fleet');
          void refreshDevices();
        }}
      />

      <LogModal
        open={Boolean(logTargetUnit)}
        deviceId={activeDeviceId}
        unit={logTargetUnit}
        onClose={() => setLogTargetUnit(null)}
      />

      <ConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel}
        danger={confirmState?.danger}
        loading={confirmLoading}
        onConfirm={handleConfirmRun}
        onCancel={() => setConfirmState(null)}
      />

      {/* Toasts */}
      <div className="fixed bottom-4 right-4 z-[60] flex max-w-sm flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur ${
              t.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-200'
                : 'border-rose-500/40 bg-rose-950/90 text-rose-200'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}
