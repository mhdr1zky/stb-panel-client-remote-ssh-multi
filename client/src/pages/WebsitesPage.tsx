import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Plus,
  Power,
  RefreshCw,
  RotateCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import type { NginxSiteSummary } from '../types';

interface WebsitesPageProps {
  deviceId: string;
  deviceHost?: string;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onOpenFolder?: (path: string) => void;
}

function getVisitUrl(site: NginxSiteSummary, deviceHost?: string): string | null {
  if (site.publicUrl) return site.publicUrl;
  if (!deviceHost) return null;
  const firstPort = site.listenPorts[0] || '';
  const m = firstPort.match(/:(\d{1,5})\b/) || firstPort.match(/^\s*(\d{1,5})\b/);
  const port = m ? m[1] : '80';
  const isSsl = /\bssl\b/i.test(firstPort) || port === '443';
  const scheme = isSsl ? 'https' : 'http';
  const suffix = port === '80' || port === '443' ? '' : `:${port}`;
  return `${scheme}://${deviceHost}${suffix}`;
}

export function WebsitesPage({ deviceId, deviceHost, onNotify, onOpenFolder }: WebsitesPageProps) {
  const [sites, setSites] = useState<NginxSiteSummary[]>([]);
  const [nginxStatus, setNginxStatus] = useState('unknown');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMode, setNewMode] = useState<'proxy' | 'php' | 'static'>('proxy');
  const [newServerName, setNewServerName] = useState('_');
  const [newPort, setNewPort] = useState('80');
  const [newProxyPass, setNewProxyPass] = useState('http://127.0.0.1:8080');
  const [newRootPath, setNewRootPath] = useState('/var/www/html');

  // Editor modal
  const [editingName, setEditingName] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  // Logs modal
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logSite, setLogSite] = useState<string | undefined>(undefined);
  const [logType, setLogType] = useState<'error' | 'access'>('error');
  const [logFile, setLogFile] = useState('');
  const [logContent, setLogContent] = useState('');
  const [logLoading, setLogLoading] = useState(false);

  // Confirm delete
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const loadSites = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listNginxSites(deviceId);
      setSites(res.sites);
      setNginxStatus(res.nginxStatus);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat site Nginx');
    } finally {
      setLoading(false);
    }
  }, [deviceId, onNotify]);

  useEffect(() => {
    void loadSites();
  }, [loadSites]);

  const openEditor = async (name: string) => {
    try {
      const res = await api.getNginxSite(deviceId, name);
      setEditingName(name);
      setEditorContent(res.content);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuka config');
    }
  };

  const handleSaveConfig = async () => {
    if (!editingName) return;
    setSavingConfig(true);
    try {
      await api.updateNginxSite(deviceId, editingName, editorContent);
      onNotify('success', `Config ${editingName} disimpan, lolos nginx -t & Nginx di-reload`);
      setEditingName(null);
      await loadSites();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan config');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createNginxSite(deviceId, {
        name: newName.trim(),
        mode: newMode,
        serverName: newServerName.trim() || '_',
        listenPort: Number(newPort) || 80,
        proxyPass: newMode === 'proxy' ? newProxyPass.trim() : undefined,
        rootPath: newMode !== 'proxy' ? newRootPath.trim() : undefined,
        enabled: true,
      });
      onNotify('success', `Site "${newName.trim()}" dibuat & aktif`);
      setCreateOpen(false);
      setNewName('');
      await loadSites();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat site');
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (site: NginxSiteSummary) => {
    setBusy(true);
    try {
      await api.toggleNginxSite(deviceId, site.name, !site.enabled);
      onNotify('success', `${site.name} ${!site.enabled ? 'diaktifkan' : 'dinonaktifkan'}`);
      await loadSites();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal toggle site');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    try {
      const res = await api.testNginx(deviceId);
      onNotify(res.ok ? 'success' : 'error', res.output || (res.ok ? 'nginx -t OK' : 'nginx -t gagal'));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal tes Nginx');
    } finally {
      setBusy(false);
    }
  };

  const handleReload = async () => {
    setBusy(true);
    try {
      await api.reloadNginx(deviceId);
      onNotify('success', 'Nginx lolos validasi & berhasil di-reload');
      await loadSites();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal reload Nginx');
    } finally {
      setBusy(false);
    }
  };

  const fetchLogs = useCallback(
    async (type: 'error' | 'access', site?: string) => {
      setLogLoading(true);
      try {
        const res = await api.getNginxLogs(deviceId, type, site, 120);
        setLogFile(res.file);
        setLogContent(res.logs || '(Log kosong)');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Gagal membaca log Nginx');
      } finally {
        setLogLoading(false);
      }
    },
    [deviceId, onNotify]
  );

  const openLogs = (site?: string) => {
    setLogSite(site);
    setLogType('error');
    setLogModalOpen(true);
    void fetchLogs('error', site);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-cyan-500/15 p-2.5 text-cyan-400">
            <Globe className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-100">Websites (Nginx)</h2>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  nginxStatus === 'active'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {nginxStatus}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Edit config otomatis membuat backup <code>.bak</code> &amp; validasi{' '}
              <code>nginx -t</code> sebelum reload.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => openLogs(undefined)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <FileText className="h-3.5 w-3.5 text-cyan-400" />
            Global Logs
          </button>
          <button
            onClick={handleTest}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            Test Config
          </button>
          <button
            onClick={handleReload}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <RotateCw className="h-3.5 w-3.5 text-amber-400" />
            Reload
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Site
          </button>
          <button
            onClick={loadSites}
            disabled={loading}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a]/90">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Site</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3">Port</th>
                <th className="hidden px-4 py-3 md:table-cell">Target / Root</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading && sites.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Memuat daftar virtual host Nginx...
                  </td>
                </tr>
              ) : sites.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Tidak ada site di /etc/nginx/sites-available.
                  </td>
                </tr>
              ) : (
                sites.map((site) => (
                  <tr key={site.name} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-mono font-semibold text-slate-100">{site.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {site.serverNames.join(', ') || '_'}
                        {site.hasBackup && (
                          <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                            .bak
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                          site.enabled
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-slate-700/70 text-slate-400'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            site.enabled ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                        />
                        {site.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
                        {site.mode}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">
                      {site.listenPorts.join(', ') || '-'}
                    </td>
                    <td className="hidden max-w-xs truncate px-4 py-3 font-mono text-slate-400 md:table-cell">
                      {site.target.startsWith('/') && onOpenFolder ? (
                        <button
                          onClick={() => onOpenFolder(site.target)}
                          className="truncate text-left text-slate-400 transition hover:text-cyan-300 hover:underline"
                          title={`Buka folder ${site.target}`}
                        >
                          {site.target}
                        </button>
                      ) : (
                        site.target
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {site.enabled && (() => {
                          const url = getVisitUrl(site, deviceHost);
                          if (!url) return null;
                          return (
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Kunjungi ${url}`}
                              className="rounded-md p-1.5 text-emerald-400 transition hover:bg-emerald-500/15 hover:text-emerald-300"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          );
                        })()}
                        {site.target.startsWith('/') && onOpenFolder && (
                          <button
                            onClick={() => onOpenFolder(site.target)}
                            title={`Buka Folder Root (${site.target})`}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-cyan-500/15 hover:text-cyan-300"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => handleToggle(site)}
                          disabled={busy}
                          title={site.enabled ? 'Nonaktifkan' : 'Aktifkan'}
                          className={`rounded-md p-1.5 transition ${
                            site.enabled
                              ? 'text-emerald-400 hover:bg-rose-500/15 hover:text-rose-300'
                              : 'text-slate-500 hover:bg-emerald-500/15 hover:text-emerald-300'
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => openEditor(site.name)}
                          title="Edit Config"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-cyan-500/15 hover:text-cyan-300"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => openLogs(site.name)}
                          title="Lihat Logs"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-amber-500/15 hover:text-amber-300"
                        >
                          <FileText className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => setDeleteTarget(site.name)}
                          title="Hapus Site"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Site Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0f172a] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-100">Tambah Site Nginx Baru</h3>
              <button
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Nama Config</label>
                  <input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="misal: myapp"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Listen Port</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={65535}
                    value={newPort}
                    onChange={(e) => setNewPort(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Tipe Site</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['proxy', 'php', 'static'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setNewMode(m)}
                      className={`rounded-lg border py-2 text-xs font-semibold uppercase transition ${
                        newMode === m
                          ? 'border-cyan-500 bg-cyan-500/15 text-cyan-300'
                          : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m === 'proxy' ? 'Reverse Proxy' : m === 'php' ? 'PHP 8.2' : 'Static'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Server Name</label>
                <input
                  value={newServerName}
                  onChange={(e) => setNewServerName(e.target.value)}
                  placeholder="_ atau domain.local"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>

              {newMode === 'proxy' ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Target Proxy URL (proxy_pass)
                  </label>
                  <input
                    required
                    value={newProxyPass}
                    onChange={(e) => setNewProxyPass(e.target.value)}
                    placeholder="http://127.0.0.1:8080"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Document Root Directory
                  </label>
                  <input
                    required
                    value={newRootPath}
                    onChange={(e) => setNewRootPath(e.target.value)}
                    placeholder="/var/www/myapp"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  {busy ? 'Menyimpan...' : 'Buat & Aktifkan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Config Editor Modal */}
      {editingName && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-700 bg-[#0f172a] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <div>
                <h3 className="font-mono text-sm font-semibold text-slate-100">
                  /etc/nginx/sites-available/{editingName}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Otomatis backup ke <code>.bak</code> &amp; rollback jika <code>nginx -t</code> gagal.
                </p>
              </div>
              <button
                onClick={() => setEditingName(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              value={editorContent}
              onChange={(e) => setEditorContent(e.target.value)}
              spellCheck={false}
              className="min-h-[380px] flex-1 bg-[#070b14] p-4 font-mono text-xs leading-relaxed text-emerald-200 outline-none"
            />
            <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3">
              <button
                onClick={() => setEditingName(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={handleSaveConfig}
                disabled={savingConfig}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingConfig ? 'Memvalidasi...' : 'Simpan & Reload'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Logs Modal */}
      {logModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-700 bg-[#0f172a] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Nginx Logs {logSite ? `(${logSite})` : '(Global)'}
                </h3>
                <p className="font-mono text-[11px] text-slate-500">{logFile}</p>
              </div>
              <div className="flex items-center gap-2">
                {(['error', 'access'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      setLogType(t);
                      void fetchLogs(t, logSite);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold uppercase ${
                      logType === t
                        ? 'bg-cyan-600 text-white'
                        : 'border border-slate-700 bg-slate-800 text-slate-300'
                    }`}
                  >
                    {t}
                  </button>
                ))}
                <button
                  onClick={() => fetchLogs(logType, logSite)}
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${logLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  onClick={() => setLogModalOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-[#070b14] p-4">
              <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-300">
                {logLoading ? 'Memuat log...' : logContent}
              </pre>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Hapus site Nginx "${deleteTarget}"?`}
        message="File config dan symlink akan dihapus dari Nginx, lalu Nginx di-reload."
        confirmLabel="Hapus Site"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await api.deleteNginxSite(deviceId, deleteTarget);
            onNotify('success', `Site "${deleteTarget}" dihapus`);
            await loadSites();
          } catch (err) {
            onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus site');
          } finally {
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}
