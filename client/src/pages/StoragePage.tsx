import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Link2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Usb,
  Wrench,
  X,
} from 'lucide-react';
import { api, formatBytes } from '../api';
import type {
  BlockDevice,
  BlockPartition,
  MigrationMode,
  StorageDisksResponse,
  WebRootCandidate,
} from '../types';

interface StoragePageProps {
  deviceId: string;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onOpenFilesPath?: (path: string) => void;
}

type SubTab = 'disks' | 'web' | 'tools';

export function StoragePage({ deviceId, onNotify, onOpenFilesPath }: StoragePageProps) {
  const [tab, setTab] = useState<SubTab>('disks');
  const [diskData, setDiskData] = useState<StorageDisksResponse | null>(null);
  const [candidates, setCandidates] = useState<WebRootCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Format modal
  const [formatTarget, setFormatTarget] = useState<{
    path: string;
    scope: 'partition' | 'disk';
    sizeBytes: number;
    fstype: string;
    diskPath: string;
  } | null>(null);
  const [formatLabel, setFormatLabel] = useState('stb-web');
  const [formatConfirm, setFormatConfirm] = useState('');

  // Mount modal
  const [mountTarget, setMountTarget] = useState<{
    path: string;
    uuid: string;
    fstype: string;
    suggestedSlug: string;
  } | null>(null);
  const [mountSlug, setMountSlug] = useState('usb-web');
  const [mountAutoFstab, setMountAutoFstab] = useState(true);

  // Unmount confirm
  const [unmountTarget, setUnmountTarget] = useState<{
    mountPoint: string;
    inFstab: boolean;
  } | null>(null);
  const [removeFstabOnUnmount, setRemoveFstabOnUnmount] = useState(false);

  // Prepare web dir
  const [prepMount, setPrepMount] = useState('');
  const [prepSubdir, setPrepSubdir] = useState('www');
  const [prepBackups, setPrepBackups] = useState(true);

  // Migration modal
  const [migrateTarget, setMigrateTarget] = useState<WebRootCandidate | null>(null);
  const [migMount, setMigMount] = useState('');
  const [migWebBase, setMigWebBase] = useState('www');
  const [migSubdir, setMigSubdir] = useState('');
  const [migMode, setMigMode] = useState<MigrationMode>('nginx_root');
  const [migChown, setMigChown] = useState(true);

  // Delete backup modal
  const [deleteBackupTarget, setDeleteBackupTarget] = useState<{
    backupPath: string;
    sourcePath: string;
  } | null>(null);
  const [deleteBackupConfirm, setDeleteBackupConfirm] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [disksRes, candRes] = await Promise.all([
        api.listStorageDisks(deviceId),
        api.listWebRootCandidates(deviceId),
      ]);
      setDiskData(disksRes);
      setCandidates(candRes.candidates);
      const firstMount = disksRes.mountedExternal[0]?.mountPoint || '';
      setPrepMount((cur) =>
        disksRes.mountedExternal.some((m) => m.mountPoint === cur) ? cur : firstMount
      );
      setMigMount((cur) =>
        disksRes.mountedExternal.some((m) => m.mountPoint === cur) ? cur : firstMount
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat informasi storage');
    } finally {
      setLoading(false);
    }
  }, [deviceId, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const externalDisks = useMemo(
    () => (diskData?.devices || []).filter((d) => !d.protected && d.isExternal),
    [diskData]
  );

  const missingPkgs = useMemo(() => {
    const pkgs = new Set<string>();
    for (const t of diskData?.tools || []) {
      if (!t.available) pkgs.add(t.pkg);
    }
    return Array.from(pkgs);
  }, [diskData]);

  const copyText = (text: string, label: string) => {
    navigator.clipboard.writeText(text).then(
      () => onNotify('success', `${label} disalin`),
      () => onNotify('error', 'Gagal menyalin ke clipboard')
    );
  };

  const handleFormat = async () => {
    if (!formatTarget) return;
    setBusy(true);
    try {
      const res = await api.formatStorageDevice(deviceId, {
        targetPath: formatTarget.path,
        scope: formatTarget.scope,
        label: formatLabel.trim() || undefined,
        confirmPath: formatConfirm.trim(),
      });
      onNotify('success', `Berhasil format ${res.formattedPath} ke ext4`);
      setFormatTarget(null);
      setFormatConfirm('');
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memformat perangkat');
    } finally {
      setBusy(false);
    }
  };

  const handleMount = async () => {
    if (!mountTarget) return;
    setBusy(true);
    try {
      const mp = `/mnt/${mountSlug.trim()}`;
      const res = await api.mountStorageDevice(deviceId, {
        devicePath: mountTarget.path,
        mountPoint: mp,
        autoMount: mountAutoFstab,
      });
      onNotify(
        'success',
        `Berhasil mount ${res.devicePath} ke ${res.mountPoint}${res.fstabUpdated ? ' (+ fstab nofail)' : ''}`
      );
      setMountTarget(null);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mount perangkat');
    } finally {
      setBusy(false);
    }
  };

  const handleUnmount = async () => {
    if (!unmountTarget) return;
    setBusy(true);
    try {
      await api.unmountStorageDevice(deviceId, {
        mountPoint: unmountTarget.mountPoint,
        removeFstab: removeFstabOnUnmount,
      });
      onNotify('success', `Berhasil unmount ${unmountTarget.mountPoint}`);
      setUnmountTarget(null);
      setRemoveFstabOnUnmount(false);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal unmount perangkat');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleFstab = async (part: BlockPartition) => {
    const mp = part.mountpoints[0] || part.fstabMountPoint;
    if (!part.uuid || !mp || !mp.startsWith('/mnt/')) {
      onNotify('error', 'Partisi harus memiliki UUID dan di-mount di /mnt/* terlebih dahulu');
      return;
    }
    setBusy(true);
    try {
      await api.toggleStorageFstab(deviceId, {
        uuid: part.uuid,
        mountPoint: mp,
        enabled: !part.inFstab,
      });
      onNotify(
        'success',
        !part.inFstab
          ? `Auto-mount (nofail) diaktifkan untuk ${mp}`
          : `Entri fstab dihapus untuk ${mp}`
      );
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengubah fstab');
    } finally {
      setBusy(false);
    }
  };

  const handlePrepareWeb = async () => {
    if (!prepMount) {
      onNotify('error', 'Belum ada disk eksternal yang ter-mount di /mnt/*');
      return;
    }
    setBusy(true);
    try {
      const res = await api.prepareWebStorage(deviceId, {
        mountPoint: prepMount,
        subdir: prepSubdir.trim() || 'www',
        createBackupsDir: prepBackups,
      });
      onNotify('success', `Ruang web siap: ${res.webDir}`);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyiapkan ruang web');
    } finally {
      setBusy(false);
    }
  };

  const openMigrateModal = (cand: WebRootCandidate) => {
    setMigrateTarget(cand);
    const defaultName = cand.siteName || cand.name;
    setMigSubdir(defaultName.replace(/[^a-zA-Z0-9._-]/g, '-'));
    setMigMode(cand.siteName ? 'nginx_root' : 'symlink');
    setMigChown(true);
  };

  const handleMigrate = async () => {
    if (!migrateTarget || !migMount) return;
    setBusy(true);
    try {
      const res = await api.migrateWebStorage(deviceId, {
        sourcePath: migrateTarget.sourcePath,
        siteName: migrateTarget.siteName,
        targetMount: migMount,
        webBase: migWebBase.trim() || 'www',
        targetSubdir: migSubdir.trim(),
        mode: migMode,
        updateOwner: migChown,
      });
      onNotify('success', res.message);
      setMigrateTarget(null);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal migrasi penyimpanan web');
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (cand: WebRootCandidate) => {
    const latestBackup = cand.backupPaths[cand.backupPaths.length - 1] || null;
    if (!latestBackup && !cand.hasNginxBackup) {
      onNotify('error', 'Tidak ditemukan backup untuk rollback');
      return;
    }
    setBusy(true);
    try {
      await api.rollbackWebStorage(deviceId, {
        sourcePath: cand.sourcePath,
        backupPath: latestBackup,
        siteName: cand.siteName,
      });
      onNotify('success', `Rollback selesai untuk ${cand.name}`);
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal rollback migrasi');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBackup = async () => {
    if (!deleteBackupTarget) return;
    setBusy(true);
    try {
      await api.deleteWebMigrationBackup(deviceId, {
        backupPath: deleteBackupTarget.backupPath,
        confirmPath: deleteBackupConfirm.trim(),
      });
      onNotify('success', `Backup ${deleteBackupTarget.backupPath} dihapus`);
      setDeleteBackupTarget(null);
      setDeleteBackupConfirm('');
      await loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus backup');
    } finally {
      setBusy(false);
    }
  };

  const openFormatDisk = (disk: BlockDevice) => {
    setFormatTarget({
      path: disk.path,
      scope: 'disk',
      sizeBytes: disk.sizeBytes,
      fstype: disk.fstype || 'raw',
      diskPath: disk.path,
    });
    setFormatLabel('stb-web');
    setFormatConfirm('');
  };

  const openFormatPart = (part: BlockPartition) => {
    setFormatTarget({
      path: part.path,
      scope: 'partition',
      sizeBytes: part.sizeBytes,
      fstype: part.fstype || 'raw',
      diskPath: part.parentPath,
    });
    setFormatLabel(part.label || 'stb-web');
    setFormatConfirm('');
  };

  const openMountPart = (part: BlockPartition) => {
    const slug = (part.label || 'usb-web')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .slice(0, 24) || 'usb-web';
    setMountTarget({
      path: part.path,
      uuid: part.uuid,
      fstype: part.fstype,
      suggestedSlug: slug,
    });
    setMountSlug(slug);
    setMountAutoFstab(true);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-xl font-bold text-slate-100">
            <HardDrive className="h-5 w-5 text-cyan-400" />
            Storage &amp; Disks (USB / Eksternal)
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Kelola flashdisk/HDD USB dengan proteksi penuh eMMC sistem, auto-mount UUID{' '}
            <code className="text-cyan-300">nofail</code>, dan migrasi web root Nginx.
          </p>
        </div>
        <button
          onClick={() => void loadAll()}
          disabled={loading || busy}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>eMMC Sistem (/)</span>
            <Lock className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-100">
              {diskData ? `${diskData.rootDisk.usePercent}%` : '-'}
            </span>
            <span className="text-xs text-slate-500">
              {diskData
                ? `${formatBytes(diskData.rootDisk.usedBytes)} / ${formatBytes(diskData.rootDisk.sizeBytes)}`
                : ''}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full ${
                (diskData?.rootDisk.usePercent || 0) >= 85
                  ? 'bg-rose-500'
                  : (diskData?.rootDisk.usePercent || 0) >= 70
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.min(100, diskData?.rootDisk.usePercent || 0)}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Disk USB / Eksternal</span>
            <Usb className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-100">{externalDisks.length}</span>
            <span className="text-xs text-slate-500">perangkat terdeteksi</span>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            {diskData?.mountedExternal.length || 0} ter-mount di <code>/mnt/*</code>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Status Keamanan</span>
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-sm font-semibold text-emerald-300">
            {diskData?.protectedPaths.length || 0} path sistem terkunci
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            <code>mmcblk*</code>, <code>/</code>, <code>/boot</code>, dan ZRAM tidak dapat diformat.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800/90 pb-2">
        {[
          { id: 'disks' as SubTab, label: 'Disk & Partisi', icon: HardDrive },
          { id: 'web' as SubTab, label: 'Alokasi & Migrasi Web', icon: FolderPlus },
          {
            id: 'tools' as SubTab,
            label: `Diagnostik Tool${missingPkgs.length > 0 ? ` (${missingPkgs.length})` : ''}`,
            icon: Wrench,
          },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-inset ring-cyan-500/30'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Disks & Partitions */}
      {tab === 'disks' && (
        <div className="space-y-4">
          {loading && !diskData ? (
            <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-8 text-center text-sm text-slate-400">
              Memindai block devices STB...
            </div>
          ) : externalDisks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-[#0f172a]/70 p-6 text-center">
              <Usb className="mx-auto h-8 w-8 text-slate-500" />
              <h3 className="mt-3 text-sm font-semibold text-slate-200">
                Belum Ada Flashdisk / HDD USB Terdeteksi
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Colokkan flashdisk atau HDD eksternal ke port USB STB, lalu klik{' '}
                <strong>Refresh</strong>.
              </p>
            </div>
          ) : null}

          {(diskData?.devices || []).map((disk) => (
            <div
              key={disk.path}
              className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`rounded-xl p-2 ${
                      disk.protected
                        ? 'bg-amber-500/15 text-amber-400'
                        : 'bg-cyan-500/15 text-cyan-400'
                    }`}
                  >
                    {disk.protected ? (
                      <Lock className="h-4 w-4" />
                    ) : (
                      <Usb className="h-4 w-4" />
                    )}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-100">
                        {disk.path}
                      </span>
                      <span className="text-xs font-semibold text-slate-300">
                        {formatBytes(disk.sizeBytes)}
                      </span>
                      {disk.protected ? (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                          System / Protected
                        </span>
                      ) : (
                        <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                          USB / External
                        </span>
                      )}
                      {disk.tran && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                          {disk.tran}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {[disk.vendor, disk.model].filter(Boolean).join(' ') || 'Storage Device'}
                      {disk.protectedReason ? ` — ${disk.protectedReason}` : ''}
                    </p>
                  </div>
                </div>

                {!disk.protected && disk.isExternal && (
                  <button
                    onClick={() => openFormatDisk(disk)}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    Inisialisasi Disk (GPT + ext4)
                  </button>
                )}
              </div>

              {disk.partitions.length === 0 ? (
                <div className="px-4 py-3 text-xs text-slate-400">
                  {disk.protected
                    ? 'Tidak ada partisi turunan yang ditampilkan.'
                    : 'Disk belum memiliki tabel partisi. Klik "Inisialisasi Disk (GPT + ext4)" untuk menyiapkan 1 partisi penuh.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800/80 bg-slate-900/50 text-[11px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Partisi</th>
                        <th className="px-4 py-2.5">Ukuran</th>
                        <th className="px-4 py-2.5">FS / Label</th>
                        <th className="px-4 py-2.5">UUID</th>
                        <th className="px-4 py-2.5">Mount Point</th>
                        <th className="px-4 py-2.5">fstab</th>
                        <th className="px-4 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {disk.partitions.map((part) => {
                        const primaryMount = part.mountpoints[0] || '';
                        const isMountedExternal =
                          !part.protected && primaryMount.startsWith('/mnt/');
                        return (
                          <tr key={part.path} className="hover:bg-slate-800/30">
                            <td className="px-4 py-2.5 font-mono font-medium text-slate-200">
                              {part.path}
                            </td>
                            <td className="px-4 py-2.5 text-slate-300">
                              <div>{formatBytes(part.sizeBytes)}</div>
                              {primaryMount && part.usedBytes > 0 && (
                                <div className="text-[10px] text-slate-500">
                                  Terpakai {part.usePercent}%
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">
                                {part.fstype || 'raw'}
                              </span>
                              {part.label && (
                                <span className="ml-1.5 text-slate-400">{part.label}</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400">
                              {part.uuid ? (
                                <button
                                  onClick={() => copyText(part.uuid, 'UUID')}
                                  className="inline-flex items-center gap-1 hover:text-cyan-300"
                                  title={part.uuid}
                                >
                                  {part.uuid.slice(0, 13)}…
                                  <Copy className="h-3 w-3" />
                                </button>
                              ) : (
                                '-'
                              )}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[11px]">
                              {primaryMount ? (
                                <span
                                  className={
                                    part.protected ? 'text-amber-300' : 'text-emerald-300'
                                  }
                                >
                                  {primaryMount}
                                </span>
                              ) : (
                                <span className="text-slate-500">Tidak ter-mount</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              {part.inFstab ? (
                                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                  Auto-mount
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-500">-</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {part.protected ? (
                                <span className="inline-flex items-center gap-1 text-[11px] text-amber-400/80">
                                  <Lock className="h-3 w-3" />
                                  Terkunci
                                </span>
                              ) : (
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  {!primaryMount && part.fstype && (
                                    <button
                                      onClick={() => openMountPart(part)}
                                      disabled={busy}
                                      className="rounded-lg bg-cyan-600/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 ring-1 ring-inset ring-cyan-500/30 hover:bg-cyan-600/30"
                                    >
                                      Mount
                                    </button>
                                  )}
                                  {isMountedExternal && (
                                    <>
                                      {onOpenFilesPath && (
                                        <button
                                          onClick={() => onOpenFilesPath(primaryMount)}
                                          className="rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                                          title="Buka di Files (SFTP)"
                                        >
                                          <FolderOpen className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      <button
                                        onClick={() => void handleToggleFstab(part)}
                                        disabled={busy}
                                        className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                                      >
                                        {part.inFstab ? 'Hapus fstab' : 'Auto-mount'}
                                      </button>
                                      <button
                                        onClick={() => {
                                          setUnmountTarget({
                                            mountPoint: primaryMount,
                                            inFstab: part.inFstab,
                                          });
                                          setRemoveFstabOnUnmount(false);
                                        }}
                                        disabled={busy}
                                        className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
                                      >
                                        Unmount
                                      </button>
                                    </>
                                  )}
                                  <button
                                    onClick={() => openFormatPart(part)}
                                    disabled={busy}
                                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                                  >
                                    Format ext4
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Tab 2: Web Allocation & Migration */}
      {tab === 'web' && (
        <div className="space-y-6">
          {/* Prepare web storage card */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-5">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-100">
              <FolderPlus className="h-4 w-4 text-cyan-400" />
              Siapkan Ruang Penyimpanan Web Baru
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Membuat folder tujuan di disk eksternal dengan kepemilikan{' '}
              <code className="text-cyan-300">www-data:www-data</code> dan permission{' '}
              <code>755</code>.
            </p>

            {(diskData?.mountedExternal.length || 0) === 0 ? (
              <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                Belum ada disk eksternal yang ter-mount di <code>/mnt/*</code>. Silakan mount
                flashdisk/HDD terlebih dahulu di tab <strong>Disk &amp; Partisi</strong>.
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Disk Eksternal
                  </label>
                  <select
                    value={prepMount}
                    onChange={(e) => setPrepMount(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
                  >
                    {diskData?.mountedExternal.map((m) => (
                      <option key={m.mountPoint} value={m.mountPoint}>
                        {m.mountPoint} ({formatBytes(m.availBytes)} kosong)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Nama Subfolder
                  </label>
                  <input
                    value={prepSubdir}
                    onChange={(e) => setPrepSubdir(e.target.value)}
                    placeholder="www"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={prepBackups}
                      onChange={(e) => setPrepBackups(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-800 text-cyan-500"
                    />
                    Buat folder <code>backups</code>
                  </label>
                </div>
                <div className="flex items-end">
                  <button
                    onClick={() => void handlePrepareWeb()}
                    disabled={busy || !prepMount}
                    className="w-full rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-cyan-500 disabled:opacity-50"
                  >
                    Siapkan Folder Web
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Existing web roots list */}
          <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a]">
            <div className="border-b border-slate-800/80 px-4 py-3">
              <h2 className="text-sm font-bold text-slate-100">
                Site Nginx &amp; Folder <code>/var/www</code>
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Pilih situs atau folder web yang ingin dipindahkan ke flashdisk/HDD eksternal.
              </p>
            </div>

            {candidates.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Tidak ada site Nginx berbasis <code>root</code> atau folder <code>/var/www</code>{' '}
                yang ditemukan.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800/80 bg-slate-900/50 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Nama</th>
                      <th className="px-4 py-2.5">Tipe</th>
                      <th className="px-4 py-2.5">Lokasi Root Saat Ini</th>
                      <th className="px-4 py-2.5">Ukuran</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {candidates.map((cand) => (
                      <tr key={cand.id} className="hover:bg-slate-800/30">
                        <td className="px-4 py-2.5 font-semibold text-slate-100">
                          {cand.name}
                          {cand.siteName && (
                            <span
                              className={`ml-2 rounded px-1.5 py-0.5 text-[10px] ${
                                cand.siteEnabled
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {cand.siteEnabled ? 'aktif' : 'nonaktif'}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                            {cand.siteMode}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-300">
                          <div>{cand.sourcePath}</div>
                          {cand.isSymlink && cand.symlinkTarget && (
                            <div className="mt-0.5 flex items-center gap-1 text-[10px] text-cyan-400">
                              <Link2 className="h-3 w-3" />
                              {cand.symlinkTarget}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">
                          {formatBytes(cand.sizeBytes)}
                        </td>
                        <td className="px-4 py-2.5">
                          {cand.onExternal ? (
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              Di Eksternal
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                              Di eMMC
                            </span>
                          )}
                          {cand.backupPaths.length > 0 && (
                            <div className="mt-1 text-[10px] text-slate-500">
                              {cand.backupPaths.length} backup lama
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {!cand.isSymlink && !cand.onExternal && (
                              <button
                                onClick={() => openMigrateModal(cand)}
                                disabled={busy || (diskData?.mountedExternal.length || 0) === 0}
                                className="inline-flex items-center gap-1 rounded-lg bg-cyan-600/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 ring-1 ring-inset ring-cyan-500/30 hover:bg-cyan-600/30 disabled:opacity-40"
                              >
                                Migrasi <ArrowRight className="h-3 w-3" />
                              </button>
                            )}
                            {(cand.backupPaths.length > 0 || cand.hasNginxBackup) &&
                              cand.onExternal && (
                                <button
                                  onClick={() => void handleRollback(cand)}
                                  disabled={busy}
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Rollback
                                </button>
                              )}
                            {cand.backupPaths.length > 0 && (
                              <button
                                onClick={() => {
                                  setDeleteBackupTarget({
                                    backupPath: cand.backupPaths[cand.backupPaths.length - 1],
                                    sourcePath: cand.sourcePath,
                                  });
                                  setDeleteBackupConfirm('');
                                }}
                                disabled={busy}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                                title="Hapus folder backup lama di eMMC"
                              >
                                <Trash2 className="h-3 w-3" />
                                Hapus Backup
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Tool Diagnostics */}
      {tab === 'tools' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-5">
            <h2 className="text-sm font-bold text-slate-100">Ketersediaan Tool Disk di STB</h2>
            <p className="mt-1 text-xs text-slate-400">
              Tool sistem yang digunakan STBPanel untuk membaca, memformat, me-mount, dan
              memigrasikan data.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {(diskData?.tools || []).map((t) => (
                <div
                  key={t.name}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2.5"
                >
                  <div>
                    <div className="font-mono text-xs font-semibold text-slate-200">{t.name}</div>
                    <div className="text-[10px] text-slate-500">
                      paket: <code>{t.pkg}</code> {t.required ? '(wajib)' : '(opsional)'}
                    </div>
                  </div>
                  {t.available ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                  )}
                </div>
              ))}
            </div>

            {missingPkgs.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                <div className="font-semibold">Paket belum terpasang:</div>
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-3 py-2 font-mono text-[11px] text-slate-200">
                  <span>apt update &amp;&amp; apt install -y {missingPkgs.join(' ')}</span>
                  <button
                    onClick={() =>
                      copyText(
                        `apt update && apt install -y ${missingPkgs.join(' ')}`,
                        'Perintah apt'
                      )
                    }
                    className="rounded p-1 text-cyan-400 hover:bg-slate-800"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Format ext4 */}
      {formatTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-[#0f172a] p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5 text-rose-400">
                <AlertTriangle className="h-5 w-5" />
                <h3 className="text-base font-bold text-slate-100">
                  {formatTarget.scope === 'disk'
                    ? 'Inisialisasi Disk (GPT + ext4)'
                    : 'Format Partisi ke ext4'}
                </h3>
              </div>
              <button
                onClick={() => setFormatTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-300">
              Seluruh data di{' '}
              <code className="font-bold text-rose-300">{formatTarget.path}</code> (
              {formatBytes(formatTarget.sizeBytes)}, saat ini <code>{formatTarget.fstype}</code>)
              akan <strong>dihapus permanen</strong>.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  Label Volume (opsional, maks 16 karakter)
                </label>
                <input
                  value={formatLabel}
                  onChange={(e) => setFormatLabel(e.target.value)}
                  maxLength={16}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  Ketik <code className="text-rose-300">{formatTarget.path}</code> untuk konfirmasi
                </label>
                <input
                  value={formatConfirm}
                  onChange={(e) => setFormatConfirm(e.target.value)}
                  placeholder={formatTarget.path}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-rose-500"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setFormatTarget(null)}
                disabled={busy}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Batal
              </button>
              <button
                onClick={() => void handleFormat()}
                disabled={busy || formatConfirm.trim() !== formatTarget.path}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-40"
              >
                {busy ? 'Memformat...' : 'Format Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Mount */}
      {mountTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <h3 className="text-base font-bold text-slate-100">Mount {mountTarget.path}</h3>
              <button
                onClick={() => setMountTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  Nama Mount Point (di dalam <code>/mnt/</code>)
                </label>
                <div className="flex items-center overflow-hidden rounded-lg border border-slate-700 bg-slate-900">
                  <span className="border-r border-slate-700 bg-slate-800/80 px-3 py-2 font-mono text-xs text-slate-400">
                    /mnt/
                  </span>
                  <input
                    value={mountSlug}
                    onChange={(e) => setMountSlug(e.target.value)}
                    className="w-full bg-transparent px-3 py-2 font-mono text-xs text-slate-100 outline-none"
                  />
                </div>
              </div>
              <label className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={mountAutoFstab}
                  onChange={(e) => setMountAutoFstab(e.target.checked)}
                  className="mt-0.5 rounded border-slate-600 bg-slate-800 text-cyan-500"
                />
                <span>
                  Auto-mount saat STB boot via <code>/etc/fstab</code> (memakai{' '}
                  <strong>UUID</strong> + opsi aman <code>nofail</code> agar STB tetap bisa boot
                  walau disk dicabut).
                </span>
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setMountTarget(null)}
                disabled={busy}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Batal
              </button>
              <button
                onClick={() => void handleMount()}
                disabled={busy || !mountSlug.trim()}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
              >
                {busy ? 'Mounting...' : 'Mount Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Unmount */}
      {unmountTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] p-6 shadow-2xl">
            <h3 className="text-base font-bold text-slate-100">
              Unmount {unmountTarget.mountPoint}?
            </h3>
            <p className="mt-2 text-xs text-slate-400">
              Pastikan tidak ada website aktif, terminal, atau service yang sedang mengakses file
              di mount point ini.
            </p>
            {unmountTarget.inFstab && (
              <label className="mt-4 flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={removeFstabOnUnmount}
                  onChange={(e) => setRemoveFstabOnUnmount(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-800 text-cyan-500"
                />
                Hapus juga entri auto-mount di <code>/etc/fstab</code>
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setUnmountTarget(null)}
                disabled={busy}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200"
              >
                Batal
              </button>
              <button
                onClick={() => void handleUnmount()}
                disabled={busy}
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500"
              >
                {busy ? 'Memproses...' : 'Unmount'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Migrate Web */}
      {migrateTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0f172a] p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-100">
                  Migrasi {migrateTarget.name} ke Disk Eksternal
                </h3>
                <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                  Sumber: {migrateTarget.sourcePath} ({formatBytes(migrateTarget.sizeBytes)})
                </p>
              </div>
              <button
                onClick={() => setMigrateTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Disk Tujuan
                  </label>
                  <select
                    value={migMount}
                    onChange={(e) => setMigMount(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
                  >
                    {diskData?.mountedExternal.map((m) => (
                      <option key={m.mountPoint} value={m.mountPoint}>
                        {m.mountPoint}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Base Folder
                  </label>
                  <input
                    value={migWebBase}
                    onChange={(e) => setMigWebBase(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Nama Subfolder
                  </label>
                  <input
                    value={migSubdir}
                    onChange={(e) => setMigSubdir(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 font-mono text-[11px] text-cyan-300">
                Tujuan: {migMount}/{migWebBase || 'www'}/{migSubdir || migrateTarget.name}
              </div>

              <div className="space-y-2">
                <label className="block text-[11px] font-medium text-slate-400">
                  Strategi Migrasi
                </label>
                {migrateTarget.siteName && (
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-300">
                    <input
                      type="radio"
                      checked={migMode === 'nginx_root'}
                      onChange={() => setMigMode('nginx_root')}
                      className="mt-0.5 text-cyan-500"
                    />
                    <span>
                      <strong className="text-slate-100">Update Nginx root (Direkomendasikan)</strong>
                      <br />
                      Backup config <code>.bak</code>, ganti directive <code>root</code>, validasi{' '}
                      <code>nginx -t</code>, reload Nginx. Folder lama disimpan sebagai backup.
                    </span>
                  </label>
                )}
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-300">
                  <input
                    type="radio"
                    checked={migMode === 'symlink'}
                    onChange={() => setMigMode('symlink')}
                    className="mt-0.5 text-cyan-500"
                  />
                  <span>
                    <strong className="text-slate-100">Symlink Mode</strong>
                    <br />
                    Salin file, rename folder lama ke <code>.bak-migrated-*</code>, lalu buat
                    symlink ke disk eksternal (cocok jika path di-hardcode di PHP/cron).
                  </span>
                </label>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={migChown}
                  onChange={(e) => setMigChown(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-800 text-cyan-500"
                />
                Set kepemilikan <code>www-data:www-data</code> pada folder tujuan
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setMigrateTarget(null)}
                disabled={busy}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200"
              >
                Batal
              </button>
              <button
                onClick={() => void handleMigrate()}
                disabled={busy || !migMount || !migSubdir.trim()}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
              >
                {busy ? 'Menyalin & Migrasi...' : 'Mulai Migrasi'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Delete Backup */}
      {deleteBackupTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-[#0f172a] p-6 shadow-2xl">
            <h3 className="text-base font-bold text-slate-100">Hapus Backup Migrasi?</h3>
            <p className="mt-2 text-xs text-slate-300">
              Pastikan website Anda di disk eksternal sudah berjalan normal. Menghapus{' '}
              <code className="text-rose-300">{deleteBackupTarget.backupPath}</code> akan
              membebaskan ruang eMMC secara permanen dan menonaktifkan rollback folder ini.
            </p>
            <div className="mt-4">
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                Ketik <code className="text-rose-300">{deleteBackupTarget.backupPath}</code>
              </label>
              <input
                value={deleteBackupConfirm}
                onChange={(e) => setDeleteBackupConfirm(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-rose-500"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setDeleteBackupTarget(null)}
                disabled={busy}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200"
              >
                Batal
              </button>
              <button
                onClick={() => void handleDeleteBackup()}
                disabled={busy || deleteBackupConfirm.trim() !== deleteBackupTarget.backupPath}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
              >
                {busy ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
