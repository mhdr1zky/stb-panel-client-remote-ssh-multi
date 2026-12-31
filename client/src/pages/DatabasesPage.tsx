import { useCallback, useEffect, useState } from 'react';
import {
  Database,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import type { DatabaseItem, DatabaseUserItem } from '../types';

interface DatabasesPageProps {
  deviceId: string;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export function DatabasesPage({ deviceId, onNotify }: DatabasesPageProps) {
  const [status, setStatus] = useState('unknown');
  const [version, setVersion] = useState('');
  const [databases, setDatabases] = useState<DatabaseItem[]>([]);
  const [users, setUsers] = useState<DatabaseUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showSystem, setShowSystem] = useState(false);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [dbName, setDbName] = useState('');
  const [createUser, setCreateUser] = useState(true);
  const [dbUser, setDbUser] = useState('');
  const [dbPassword, setDbPassword] = useState('');
  const [userHost, setUserHost] = useState<'localhost' | '%'>('localhost');
  const [busy, setBusy] = useState(false);

  // Import modal
  const [importTarget, setImportTarget] = useState<string | null>(null);
  const [sqlText, setSqlText] = useState('');

  // Confirm delete
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  // phpMyAdmin (auto-login over local SSH loopback tunnel)
  const [pmaBusy, setPmaBusy] = useState(false);
  const [pmaInstallOpen, setPmaInstallOpen] = useState(false);
  const [pmaPendingDb, setPmaPendingDb] = useState<string | undefined>(undefined);
  const [pmaInstalling, setPmaInstalling] = useState(false);

  const handleOpenPma = async (targetDb?: string) => {
    setPmaBusy(true);
    try {
      const res = await api.openPhpMyAdmin(deviceId, targetDb);
      if (res.needsInstall) {
        setPmaPendingDb(targetDb);
        setPmaInstallOpen(true);
        return;
      }
      if (res.url) {
        window.open(res.url, '_blank', 'noopener,noreferrer');
        onNotify(
          'success',
          `phpMyAdmin terbuka otomatis via tunnel lokal (tanpa login)${targetDb ? ` → ${targetDb}` : ''}`
        );
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuka phpMyAdmin');
    } finally {
      setPmaBusy(false);
    }
  };

  const handleInstallPma = async () => {
    setPmaInstalling(true);
    try {
      await api.installPhpMyAdmin(deviceId);
      setPmaInstallOpen(false);
      onNotify('success', 'phpMyAdmin berhasil dipasang! Membuka sesi otomatis...');
      await handleOpenPma(pmaPendingDb);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memasang phpMyAdmin');
    } finally {
      setPmaInstalling(false);
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listDatabases(deviceId);
      setStatus(res.serviceStatus);
      setVersion(res.version);
      setDatabases(res.databases);
      setUsers(res.users);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat MariaDB');
    } finally {
      setLoading(false);
    }
  }, [deviceId, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createDatabase(deviceId, {
        name: dbName.trim(),
        createUser,
        username: createUser ? (dbUser.trim() || dbName.trim()) : undefined,
        password: createUser ? dbPassword : undefined,
        userHost,
      });
      onNotify('success', `Database "${dbName.trim()}" berhasil dibuat`);
      setCreateOpen(false);
      setDbName('');
      setDbUser('');
      setDbPassword('');
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat database');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!importTarget) return;
    setBusy(true);
    try {
      await api.importDatabaseSql(deviceId, importTarget, sqlText);
      onNotify('success', `Import SQL ke "${importTarget}" selesai`);
      setImportTarget(null);
      setSqlText('');
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal import SQL');
    } finally {
      setBusy(false);
    }
  };

  const visibleDbs = databases.filter((d) => showSystem || !d.isSystem);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-400">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-100">Databases (MariaDB)</h2>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  status === 'active'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {status}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Versi: <span className="font-mono text-slate-300">{version || '-'}</span> • Backup{' '}
              <code>.sql.gz</code> di-stream langsung ke browser.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={showSystem}
              onChange={(e) => setShowSystem(e.target.checked)}
              className="accent-cyan-500"
            />
            DB Sistem
          </label>
          <button
            onClick={() => void handleOpenPma()}
            disabled={pmaBusy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3.5 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
            title="Buka phpMyAdmin tanpa login melalui SSH tunnel lokal (127.0.0.1)"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {pmaBusy ? 'Membuka...' : 'Open phpMyAdmin'}
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Buat Database
          </button>
          <button
            onClick={loadData}
            disabled={loading}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 xl:col-span-8">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">Database</th>
                  <th className="px-4 py-3 text-right">Tabel</th>
                  <th className="px-4 py-3 text-right">Ukuran</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {loading && databases.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                      Memuat daftar database MariaDB...
                    </td>
                  </tr>
                ) : visibleDbs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                      Tidak ada database pengguna.
                    </td>
                  </tr>
                ) : (
                  visibleDbs.map((db) => (
                    <tr key={db.name} className="hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-200">
                        {db.name}
                        {db.isSystem && (
                          <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-normal uppercase text-slate-500">
                            system
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300">{db.tables}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300">
                        {db.sizeMb.toFixed(2)} MB
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => void handleOpenPma(db.name)}
                            disabled={pmaBusy}
                            title={`Buka ${db.name} di phpMyAdmin (tanpa login)`}
                            className="inline-flex items-center gap-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
                          >
                            <ExternalLink className="h-3 w-3" />
                            PMA
                          </button>
                          <a
                            href={api.getDatabaseBackupUrl(deviceId, db.name)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-slate-700"
                          >
                            <Download className="h-3 w-3" />
                            Backup
                          </a>
                          {!db.isSystem && (
                            <>
                              <button
                                onClick={() => {
                                  setImportTarget(db.name);
                                  setSqlText('');
                                }}
                                title="Import SQL"
                                className="rounded-md p-1.5 text-slate-400 hover:bg-cyan-500/15 hover:text-cyan-300"
                              >
                                <Upload className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => setDeleteTarget(db.name)}
                                title="Hapus Database"
                                className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5 xl:col-span-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Users className="h-4 w-4 text-cyan-400" />
            Akun MariaDB ({users.length})
          </div>
          <div className="max-h-96 space-y-1.5 overflow-y-auto">
            {users.map((u, idx) => (
              <div
                key={`${u.user}@${u.host}-${idx}`}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-mono"
              >
                <span className="font-semibold text-slate-200">{u.user}</span>
                <span className="text-slate-500">@{u.host}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Create DB Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-100">Buat Database Baru</h3>
              <button
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4 p-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Nama Database
                </label>
                <input
                  required
                  value={dbName}
                  onChange={(e) => setDbName(e.target.value)}
                  placeholder="misal: app_stb"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-emerald-500"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={createUser}
                  onChange={(e) => setCreateUser(e.target.checked)}
                  className="accent-emerald-500"
                />
                Sekaligus buat user khusus dengan akses penuh ke DB ini
              </label>

              {createUser && (
                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="mb-1 block text-[11px] text-slate-400">Username</label>
                      <input
                        value={dbUser}
                        onChange={(e) => setDbUser(e.target.value)}
                        placeholder={dbName || 'user_db'}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-400">Host</label>
                      <select
                        value={userHost}
                        onChange={(e) => setUserHost(e.target.value as 'localhost' | '%')}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs text-slate-100 outline-none"
                      >
                        <option value="localhost">localhost</option>
                        <option value="%">%</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Password</label>
                    <input
                      type="password"
                      required
                      value={dbPassword}
                      onChange={(e) => setDbPassword(e.target.value)}
                      placeholder="Password kuat untuk user DB"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500"
                    />
                  </div>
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
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {busy ? 'Membuat...' : 'Buat Database'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import SQL Modal */}
      {importTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-700 bg-[#0f172a] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-slate-100">
                Import SQL ke <span className="font-mono text-cyan-300">{importTarget}</span>
              </h3>
              <button
                onClick={() => setImportTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4">
              <input
                type="file"
                accept=".sql,.txt"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setSqlText(String(reader.result || ''));
                  reader.readAsText(file);
                }}
                className="mb-3 block w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-cyan-300 hover:file:bg-slate-700"
              />
              <textarea
                rows={12}
                value={sqlText}
                onChange={(e) => setSqlText(e.target.value)}
                placeholder="Tempel perintah SQL di sini atau pilih file .sql di atas..."
                className="w-full rounded-xl border border-slate-700 bg-[#070b14] p-3 font-mono text-xs text-slate-200 outline-none focus:border-cyan-500"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">
              <button
                onClick={() => setImportTarget(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                onClick={handleImport}
                disabled={busy || !sqlText.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {busy ? 'Mengimpor...' : 'Jalankan Import'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Hapus database "${deleteTarget}"?`}
        message="Seluruh tabel dan data di dalam database ini akan hilang permanen. Sebaiknya Backup terlebih dahulu."
        confirmLabel="Hapus Database"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await api.deleteDatabase(deviceId, deleteTarget);
            onNotify('success', `Database "${deleteTarget}" dihapus`);
            await loadData();
          } catch (err) {
            onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus database');
          } finally {
            setDeleteTarget(null);
          }
        }}
      />

      {pmaInstallOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5 text-cyan-400">
                <Database className="h-5 w-5" />
                <h3 className="text-base font-bold text-slate-100">
                  phpMyAdmin Belum Terpasang
                </h3>
              </div>
              <button
                onClick={() => setPmaInstallOpen(false)}
                disabled={pmaInstalling}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-300">
              STBPanel dapat memasang paket resmi <code>phpmyadmin</code> (~35 MB) di STB tanpa
              mengubah konfigurasi Nginx Anda.
            </p>
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-[11px] text-emerald-200">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                <strong>Aman:</strong> phpMyAdmin hanya dijalankan di loopback lokal{' '}
                <code>127.0.0.1:18080</code> via SSH tunnel — tidak pernah dibuka ke LAN/Tailscale.
              </span>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setPmaInstallOpen(false)}
                disabled={pmaInstalling}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200"
              >
                Batal
              </button>
              <button
                onClick={() => void handleInstallPma()}
                disabled={pmaInstalling}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {pmaInstalling ? 'Memasang (~30-60 dtk)...' : 'Pasang & Buka phpMyAdmin'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
