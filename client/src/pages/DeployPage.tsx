import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Edit3,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  History,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import type {
  DeployHistoryEntry,
  DeploymentItem,
  GitAuthMode,
  GitCommitInfo,
  NginxSiteSummary,
} from '../types';

interface DeployPageProps {
  deviceId: string;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onOpenFilesPath?: (path: string) => void;
}

const POST_DEPLOY_PRESETS: Array<{ label: string; cmds: string[] }> = [
  { label: 'Static / PHP Native', cmds: [] },
  { label: 'Reload Nginx', cmds: ['nginx -t && systemctl reload nginx'] },
  {
    label: 'Laravel / Composer',
    cmds: [
      'composer install --no-dev --optimize-autoloader',
      'php artisan migrate --force',
      'php artisan optimize',
    ],
  },
  { label: 'Node.js / Vite', cmds: ['npm ci', 'npm run build'] },
  { label: 'Docker Compose', cmds: ['docker compose up -d --build'] },
];

const STATUS_BADGE: Record<DeploymentItem['status'], { label: string; cls: string }> = {
  synced: { label: 'Synced', cls: 'bg-emerald-500/15 text-emerald-300' },
  update_available: { label: 'Update Tersedia', cls: 'bg-amber-500/20 text-amber-300' },
  deploying: { label: 'Deploying...', cls: 'bg-cyan-500/20 text-cyan-300' },
  failed: { label: 'Failed', cls: 'bg-rose-500/15 text-rose-300' },
  uninitialized: { label: 'Belum Di-clone', cls: 'bg-slate-700/70 text-slate-300' },
};

export function DeployPage({ deviceId, onNotify, onOpenFilesPath }: DeployPageProps) {
  const [deployments, setDeployments] = useState<DeploymentItem[]>([]);
  const [nginxSites, setNginxSites] = useState<NginxSiteSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DeploymentItem | null>(null);
  const [name, setName] = useState('');
  const [siteName, setSiteName] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [branch, setBranch] = useState('main');
  const [targetPath, setTargetPath] = useState('/var/www/');
  const [authMode, setAuthMode] = useState<GitAuthMode>('none');
  const [token, setToken] = useState('');
  const [chownUser, setChownUser] = useState('www-data:www-data');
  const [preserveText, setPreserveText] = useState('.env');
  const [postCmdText, setPostCmdText] = useState('');
  const [autoCheckEnabled, setAutoCheckEnabled] = useState(true);
  const [autoCheckIntervalSec, setAutoCheckIntervalSec] = useState(300);
  const [autoDeploy, setAutoDeploy] = useState(false);
  const [saving, setSaving] = useState(false);

  // Deploy key display
  const [deployKeyInfo, setDeployKeyInfo] = useState<{
    publicKey: string;
    fingerprint: string;
    keyPath: string;
  } | null>(null);
  const [genKeyBusy, setGenKeyBusy] = useState(false);

  // History modal
  const [historyTarget, setHistoryTarget] = useState<DeploymentItem | null>(null);
  const [historyList, setHistoryList] = useState<DeployHistoryEntry[]>([]);
  const [commitList, setCommitList] = useState<GitCommitInfo[]>([]);
  const [selectedLog, setSelectedLog] = useState<DeployHistoryEntry | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Confirm delete
  const [deleteTarget, setDeleteTarget] = useState<DeploymentItem | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [depRes, siteRes] = await Promise.all([
        api.listDeployments(deviceId),
        api.listNginxSites(deviceId).catch(() => ({ nginxStatus: 'unknown', sites: [] })),
      ]);
      setDeployments(depRes.deployments);
      setNginxSites(siteRes.sites.filter((s) => s.target.startsWith('/')));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat daftar GitHub Deploy');
    } finally {
      setLoading(false);
    }
  }, [deviceId, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const stats = useMemo(() => {
    const updates = deployments.filter((d) => d.status === 'update_available').length;
    const autoCount = deployments.filter((d) => d.autoDeploy).length;
    const synced = deployments.filter((d) => d.status === 'synced').length;
    return { total: deployments.length, updates, autoCount, synced };
  }, [deployments]);

  const resetForm = (item?: DeploymentItem) => {
    if (item) {
      setEditing(item);
      setName(item.name);
      setSiteName(item.siteName || '');
      setRepoUrl(item.repoUrl);
      setBranch(item.branch);
      setTargetPath(item.targetPath);
      setAuthMode(item.authMode);
      setToken('');
      setChownUser(item.chownUser || '');
      setPreserveText((item.preservePaths || ['.env']).join('\n'));
      setPostCmdText((item.postDeployCommands || []).join('\n'));
      setAutoCheckEnabled(item.autoCheckEnabled);
      setAutoCheckIntervalSec(item.autoCheckIntervalSec || 300);
      setAutoDeploy(item.autoDeploy);
    } else {
      setEditing(null);
      setName('');
      setSiteName('');
      setRepoUrl('');
      setBranch('main');
      setTargetPath('/var/www/');
      setAuthMode('none');
      setToken('');
      setChownUser('www-data:www-data');
      setPreserveText('.env');
      setPostCmdText('');
      setAutoCheckEnabled(true);
      setAutoCheckIntervalSec(300);
      setAutoDeploy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        siteName: siteName.trim() || null,
        repoUrl: repoUrl.trim(),
        branch: branch.trim() || 'main',
        targetPath: targetPath.trim(),
        authMode,
        token: authMode === 'pat' && token.trim() ? token.trim() : undefined,
        chownUser: chownUser.trim() || undefined,
        preservePaths: preserveText
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        postDeployCommands: postCmdText
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        autoCheckEnabled,
        autoCheckIntervalSec,
        autoDeploy,
      };
      if (editing) {
        await api.updateDeployment(deviceId, editing.id, payload);
        onNotify('success', `Repo ${payload.name} diperbarui`);
      } else {
        await api.createDeployment(deviceId, payload);
        onNotify('success', `Repo ${payload.name} ditambahkan`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi repo');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateKey = async () => {
    setGenKeyBusy(true);
    try {
      const res = await api.generateDeployKey(deviceId);
      setDeployKeyInfo(res);
      onNotify('success', 'SSH Deploy Key siap disalin ke GitHub');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat deploy key');
    } finally {
      setGenKeyBusy(false);
    }
  };

  const handleCheck = async (dep: DeploymentItem) => {
    setBusyId(`check:${dep.id}`);
    try {
      const res = await api.checkDeployment(deviceId, dep.id);
      if (res.error) {
        onNotify('error', res.error);
      } else if (res.status === 'uninitialized') {
        onNotify('success', `Remote terhubung (${res.remoteSha.slice(0, 7)}). Siap Init/Clone.`);
      } else if (res.hasUpdate) {
        onNotify(
          'success',
          `Update tersedia! ${res.localSha.slice(0, 7)} → ${res.remoteSha.slice(0, 7)}`
        );
      } else {
        onNotify('success', `${dep.name} sudah up-to-date (${res.localSha.slice(0, 7)})`);
      }
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memeriksa update');
    } finally {
      setBusyId(null);
    }
  };

  const handleInit = async (dep: DeploymentItem) => {
    setBusyId(`init:${dep.id}`);
    try {
      const res = await api.initDeployment(deviceId, dep.id, true);
      if (res.ok) {
        onNotify('success', `${dep.name} berhasil di-clone/adopt (${res.entry.newSha.slice(0, 7)})`);
      } else {
        onNotify('error', `Init gagal. Lihat History & Log untuk detail.`);
      }
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal init repo');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeploy = async (dep: DeploymentItem) => {
    setBusyId(`run:${dep.id}`);
    try {
      const res = await api.runDeployment(deviceId, dep.id);
      if (res.ok) {
        onNotify(
          'success',
          `${dep.name} berhasil di-deploy (${res.entry.newSha.slice(0, 7)}) dalam ${(
            res.entry.durationMs / 1000
          ).toFixed(1)}s`
        );
      } else {
        onNotify('error', `Deploy ${dep.name} gagal. Buka History & Log.`);
      }
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menjalankan deploy');
    } finally {
      setBusyId(null);
    }
  };

  const handleRollback = async (dep: DeploymentItem, sha?: string) => {
    setBusyId(`rb:${dep.id}`);
    try {
      const res = await api.rollbackDeployment(deviceId, dep.id, sha);
      if (res.ok) {
        onNotify('success', `Rollback ${dep.name} ke ${res.entry.newSha.slice(0, 7)} selesai`);
        if (historyTarget?.id === dep.id) {
          await openHistory(dep);
        }
      } else {
        onNotify('error', 'Rollback gagal. Lihat output log.');
      }
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal rollback');
    } finally {
      setBusyId(null);
    }
  };

  const openHistory = async (dep: DeploymentItem) => {
    setHistoryTarget(dep);
    setHistoryLoading(true);
    setSelectedLog(null);
    try {
      const res = await api.getDeploymentHistory(deviceId, dep.id);
      setHistoryList(res.history);
      setCommitList(res.commits);
      setSelectedLog(res.history[0] || null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat riwayat deploy');
    } finally {
      setHistoryLoading(false);
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard.writeText(text).then(
      () => onNotify('success', `${label} disalin`),
      () => onNotify('error', 'Gagal menyalin')
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-xl font-bold text-slate-100">
            <GitBranch className="h-5 w-5 text-cyan-400" />
            GitHub Deploy Manager
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Push perubahan dari lokal ke GitHub, lalu tarik &amp; deploy otomatis ke STB dengan
            proteksi <code>.env</code> dan rollback 1-klik.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void handleGenerateKey()}
            disabled={genKeyBusy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
          >
            <KeyRound className="h-3.5 w-3.5 text-amber-400" />
            {genKeyBusy ? 'Membuat...' : 'Deploy Key'}
          </button>
          <button
            onClick={() => {
              resetForm();
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-cyan-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Repo
          </button>
          <button
            onClick={() => void loadAll()}
            disabled={loading}
            className="rounded-xl border border-slate-700/80 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-4">
          <div className="text-[11px] text-slate-400">Total Repo</div>
          <div className="mt-1 text-2xl font-bold text-slate-100">{stats.total}</div>
        </div>
        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-4">
          <div className="text-[11px] text-slate-400">Update Tersedia</div>
          <div className="mt-1 text-2xl font-bold text-amber-300">{stats.updates}</div>
        </div>
        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-4">
          <div className="text-[11px] text-slate-400">Synced</div>
          <div className="mt-1 text-2xl font-bold text-emerald-300">{stats.synced}</div>
        </div>
        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-4">
          <div className="text-[11px] text-slate-400">Auto-Deploy Aktif</div>
          <div className="mt-1 text-2xl font-bold text-cyan-300">{stats.autoCount}</div>
        </div>
      </div>

      {/* List */}
      {loading && deployments.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-8 text-center text-sm text-slate-400">
          Memuat konfigurasi GitHub Deploy...
        </div>
      ) : deployments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-[#0f172a]/70 p-8 text-center">
          <GitBranch className="mx-auto h-9 w-9 text-slate-500" />
          <h3 className="mt-3 text-sm font-semibold text-slate-200">
            Belum Ada Repo GitHub Terhubung
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Hubungkan folder web seperti <code>/var/www/saham</code> atau project baru ke repo
            GitHub Anda untuk update sekali klik.
          </p>
          <button
            onClick={() => {
              resetForm();
              setModalOpen(true);
            }}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Hubungkan Repo Pertama
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {deployments.map((dep) => {
            const badge = STATUS_BADGE[dep.status] || STATUS_BADGE.uninitialized;
            const isBusy = busyId?.endsWith(`:${dep.id}`);
            return (
              <div
                key={dep.id}
                className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-4 transition hover:border-slate-700"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-100">{dep.name}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                        {dep.branch}
                      </span>
                      {dep.autoDeploy && (
                        <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                          Auto-Deploy
                        </span>
                      )}
                      {dep.autoCheckEnabled && !dep.autoDeploy && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                          Poll {Math.round(dep.autoCheckIntervalSec / 60)}m
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-slate-400">
                      <span className="truncate">{dep.repoUrl}</span>
                      <button
                        onClick={() => onOpenFilesPath?.(dep.targetPath)}
                        className="inline-flex items-center gap-1 text-slate-300 hover:text-cyan-300 hover:underline"
                      >
                        <FolderOpen className="h-3 w-3" />
                        {dep.targetPath}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <GitCommitHorizontal className="h-3.5 w-3.5 text-slate-500" />
                        Lokal: {dep.lastLocalSha ? dep.lastLocalSha.slice(0, 7) : '-'}
                        {dep.lastRemoteSha && ` → Remote: ${dep.lastRemoteSha.slice(0, 7)}`}
                      </span>
                      {dep.lastCommitMsg && (
                        <span className="truncate text-slate-400">"{dep.lastCommitMsg}"</span>
                      )}
                    </div>

                    {dep.lastError && (
                      <div className="mt-1 flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span className="line-clamp-2">{dep.lastError}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() => void handleCheck(dep)}
                      disabled={Boolean(isBusy)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${busyId === `check:${dep.id}` ? 'animate-spin' : ''}`}
                      />
                      Check
                    </button>

                    {dep.status === 'uninitialized' ? (
                      <button
                        onClick={() => void handleInit(dep)}
                        disabled={Boolean(isBusy)}
                        className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Init / Adopt
                      </button>
                    ) : (
                      <button
                        onClick={() => void handleDeploy(dep)}
                        disabled={Boolean(isBusy)}
                        className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                          dep.status === 'update_available'
                            ? 'bg-amber-600 hover:bg-amber-500'
                            : 'bg-cyan-600 hover:bg-cyan-500'
                        }`}
                      >
                        <Play className="h-3.5 w-3.5" />
                        Pull &amp; Deploy
                      </button>
                    )}

                    <button
                      onClick={() => void openHistory(dep)}
                      title="History & Log"
                      className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:bg-slate-700"
                    >
                      <History className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        resetForm(dep);
                        setModalOpen(true);
                      }}
                      title="Edit"
                      className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:bg-slate-700"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(dep)}
                      title="Hapus Konfigurasi"
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Deploy Key */}
      {deployKeyInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0f172a] p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-100">
                <KeyRound className="h-4 w-4 text-amber-400" />
                SSH Deploy Key (Read-Only)
              </h3>
              <button
                onClick={() => setDeployKeyInfo(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Tempel public key berikut ke GitHub Repo →{' '}
              <strong>Settings → Deploy keys → Add deploy key</strong> (biarkan{' '}
              <em>Allow write access</em> tidak dicentang).
            </p>
            <textarea
              readOnly
              value={deployKeyInfo.publicKey}
              rows={4}
              className="mt-3 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-[11px] text-emerald-300 outline-none"
            />
            <div className="mt-2 text-[11px] text-slate-500">{deployKeyInfo.fingerprint}</div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => copyText(deployKeyInfo.publicKey, 'Public Deploy Key')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin Public Key
              </button>
              <button
                onClick={() => setDeployKeyInfo(null)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add / Edit Repo */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSave}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-[#0f172a] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between">
              <h3 className="text-base font-bold text-slate-100">
                {editing ? `Edit Repo: ${editing.name}` : 'Hubungkan Repo GitHub'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  Nama Project
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="mis. saham-app"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  Site Nginx (Opsional)
                </label>
                <select
                  value={siteName}
                  onChange={(e) => {
                    const selected = e.target.value;
                    setSiteName(selected);
                    const found = nginxSites.find((s) => s.name === selected);
                    if (found && !editing) {
                      setTargetPath(found.target);
                      if (!name) setName(found.name);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
                >
                  <option value="">-- Tidak terikat site --</option>
                  {nginxSites.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name} ({s.target})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  URL Repository GitHub
                </label>
                <input
                  required
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/username/repo.git atau git@github.com:username/repo.git"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">Branch</label>
                <input
                  required
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="main"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  Folder Target di STB
                </label>
                <input
                  required
                  value={targetPath}
                  onChange={(e) => setTargetPath(e.target.value)}
                  placeholder="/var/www/saham"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  Autentikasi Repo
                </label>
                <select
                  value={authMode}
                  onChange={(e) => setAuthMode(e.target.value as GitAuthMode)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
                >
                  <option value="none">Repo Publik (Tanpa Auth)</option>
                  <option value="pat">Token GitHub / PAT (Terenkripsi)</option>
                  <option value="ssh_key">SSH Deploy Key (ed25519)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  Ownership (chown)
                </label>
                <input
                  value={chownUser}
                  onChange={(e) => setChownUser(e.target.value)}
                  placeholder="www-data:www-data"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>

              {authMode === 'pat' && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    GitHub Personal Access Token{' '}
                    {editing?.hasToken && (
                      <span className="text-emerald-400">(kosongkan untuk tetap pakai token lama)</span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    required={!editing?.hasToken}
                    placeholder="github_pat_... (fine-grained, read-only Contents)"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  File Lokal Dilindungi (1 per baris)
                </label>
                <textarea
                  value={preserveText}
                  onChange={(e) => setPreserveText(e.target.value)}
                  rows={3}
                  placeholder=".env&#10;uploads"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-[11px] font-medium text-slate-400">
                    Post-Deploy Commands
                  </label>
                </div>
                <textarea
                  value={postCmdText}
                  onChange={(e) => setPostCmdText(e.target.value)}
                  rows={3}
                  placeholder="npm ci&#10;npm run build"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {POST_DEPLOY_PRESETS.map((p) => (
                    <button
                      type="button"
                      key={p.label}
                      onClick={() => setPostCmdText(p.cmds.join('\n'))}
                      className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-2 grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-3 sm:grid-cols-3">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={autoCheckEnabled}
                    onChange={(e) => setAutoCheckEnabled(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-800 text-cyan-500"
                  />
                  Auto-Check GitHub
                </label>
                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <span>Interval:</span>
                  <select
                    value={autoCheckIntervalSec}
                    onChange={(e) => setAutoCheckIntervalSec(Number(e.target.value))}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs"
                  >
                    <option value={60}>1 menit</option>
                    <option value={300}>5 menit</option>
                    <option value={900}>15 menit</option>
                    <option value={3600}>1 jam</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-xs text-amber-200">
                  <input
                    type="checkbox"
                    checked={autoDeploy}
                    onChange={(e) => setAutoDeploy(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-800 text-amber-500"
                  />
                  Auto-Deploy otomatis
                </label>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Tambahkan Repo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: History & Rollback */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#0f172a] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-100">
                  History &amp; Rollback — {historyTarget.name}
                </h3>
                <p className="font-mono text-[11px] text-slate-400">{historyTarget.targetPath}</p>
              </div>
              <button
                onClick={() => setHistoryTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-800 overflow-y-auto md:grid-cols-2 md:divide-x md:divide-y-0">
              <div className="space-y-4 overflow-y-auto p-4">
                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Riwayat Deploy STBPanel
                  </div>
                  {historyLoading ? (
                    <div className="text-xs text-slate-400">Memuat...</div>
                  ) : historyList.length === 0 ? (
                    <div className="text-xs text-slate-500">Belum ada riwayat deploy.</div>
                  ) : (
                    <div className="space-y-1.5">
                      {historyList.map((h) => (
                        <button
                          key={h.id}
                          onClick={() => setSelectedLog(h)}
                          className={`flex w-full items-start justify-between rounded-xl border p-2.5 text-left text-xs transition ${
                            selectedLog?.id === h.id
                              ? 'border-cyan-500/50 bg-cyan-500/10'
                              : 'border-slate-800 bg-slate-900/60 hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {h.ok ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                              )}
                              <span className="font-mono font-semibold text-slate-200">
                                {h.newSha ? h.newSha.slice(0, 7) : h.trigger}
                              </span>
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                                {h.trigger}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-slate-400">
                              {h.commitMessage}
                            </div>
                          </div>
                          <span className="shrink-0 text-[10px] text-slate-500">
                            {(h.durationMs / 1000).toFixed(1)}s
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {commitList.length > 0 && (
                  <div>
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Commit Git Lokal (Rollback Target)
                    </div>
                    <div className="space-y-1.5">
                      {commitList.map((c, idx) => (
                        <div
                          key={c.sha}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/50 px-2.5 py-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-mono text-cyan-300">
                              {c.shortSha}{' '}
                              <span className="text-slate-300">{c.subject}</span>
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {c.author} • {c.date.slice(0, 16)}
                            </div>
                          </div>
                          {idx > 0 && (
                            <button
                              onClick={() => void handleRollback(historyTarget, c.sha)}
                              disabled={busyId === `rb:${historyTarget.id}`}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Rollback
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-col bg-slate-950/60 p-4">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Output Log Deploy
                </div>
                <pre className="min-h-[260px] flex-1 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-300 whitespace-pre-wrap">
                  {selectedLog?.output || 'Pilih salah satu riwayat deploy di sebelah kiri.'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Hapus konfigurasi ${deleteTarget?.name || ''}?`}
        message="Konfigurasi GitHub Deploy akan dihapus dari STBPanel. File website di STB TIDAK akan dihapus."
        confirmLabel="Hapus Konfigurasi"
        danger
        onConfirm={async () => {
          if (!deleteTarget) return;
          await api.deleteDeployment(deviceId, deleteTarget.id);
          onNotify('success', `Konfigurasi ${deleteTarget.name} dihapus`);
          setDeleteTarget(null);
          await loadAll();
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
