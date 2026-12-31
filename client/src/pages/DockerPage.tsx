import { useCallback, useEffect, useState } from 'react';
import {
  Container,
  FileText,
  Layers,
  Play,
  RefreshCw,
  RotateCw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import type { DockerAction, DockerContainerItem, DockerImageItem } from '../types';

interface DockerPageProps {
  deviceId: string;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export function DockerPage({ deviceId, onNotify }: DockerPageProps) {
  const [available, setAvailable] = useState(true);
  const [status, setStatus] = useState('unknown');
  const [version, setVersion] = useState('');
  const [containers, setContainers] = useState<DockerContainerItem[]>([]);
  const [images, setImages] = useState<DockerImageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyRef, setBusyRef] = useState<string | null>(null);

  const [logTarget, setLogTarget] = useState<string | null>(null);
  const [logContent, setLogContent] = useState('');
  const [logLoading, setLogLoading] = useState(false);
  const [serviceBusy, setServiceBusy] = useState(false);

  const [confirmRemove, setConfirmRemove] = useState<{
    kind: 'container' | 'image';
    ref: string;
    label: string;
  } | null>(null);

  const loadDocker = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getDockerOverview(deviceId);
      setAvailable(res.available);
      setStatus(res.serviceStatus);
      setVersion(res.version);
      setContainers(res.containers);
      setImages(res.images);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat Docker');
    } finally {
      setLoading(false);
    }
  }, [deviceId, onNotify]);

  useEffect(() => {
    void loadDocker();
  }, [loadDocker]);

  const handleAction = async (ref: string, action: DockerAction) => {
    setBusyRef(`${ref}:${action}`);
    try {
      await api.dockerAction(deviceId, ref, action);
      onNotify('success', `Container ${ref}: ${action} selesai`);
      await loadDocker();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : `Gagal ${action} ${ref}`);
    } finally {
      setBusyRef(null);
    }
  };

  const handleToggleDockerService = async () => {
    setServiceBusy(true);
    try {
      if (status === 'active') {
        await api.serviceAction(deviceId, 'docker.service', 'stop');
        await api.serviceAction(deviceId, 'docker.socket', 'stop').catch(() => undefined);
        await api.serviceAction(deviceId, 'containerd.service', 'stop').catch(() => undefined);
        await api.serviceAction(deviceId, 'docker.service', 'disable').catch(() => undefined);
        await api.serviceAction(deviceId, 'docker.socket', 'disable').catch(() => undefined);
        await api.serviceAction(deviceId, 'containerd.service', 'disable').catch(() => undefined);
        onNotify('success', 'Docker dihentikan & dinonaktifkan saat boot (hemat RAM)');
      } else {
        await api.serviceAction(deviceId, 'docker.service', 'start');
        onNotify('success', 'Docker Engine diaktifkan');
      }
      await loadDocker();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengubah status Docker');
    } finally {
      setServiceBusy(false);
    }
  };

  const openLogs = async (ref: string) => {
    setLogTarget(ref);
    setLogLoading(true);
    try {
      const res = await api.getDockerLogs(deviceId, ref, 150);
      setLogContent(res.logs || '(Log kosong)');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membaca log container');
    } finally {
      setLogLoading(false);
    }
  };

  if (!available) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-[#0f172a]/90 p-8 text-center">
        <Container className="mx-auto h-8 w-8 text-slate-500" />
        <h3 className="mt-3 text-base font-semibold text-slate-200">Docker Tidak Terdeteksi</h3>
        <p className="mt-1 text-xs text-slate-400">
          Perintah <code>docker</code> tidak tersedia pada server STB ini.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-sky-500/15 p-2.5 text-sky-400">
            <Container className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-100">Docker Manager</h2>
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
              Docker Engine <span className="font-mono text-slate-300">{version || '-'}</span> •{' '}
              {containers.length} container • {images.length} image
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void handleToggleDockerService()}
            disabled={serviceBusy || loading}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
              status === 'active'
                ? 'border border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                : 'bg-emerald-600 text-white hover:bg-emerald-500'
            }`}
          >
            {status === 'active' ? (
              <>
                <Square className="h-3.5 w-3.5" />
                {serviceBusy ? 'Memproses...' : 'Nonaktifkan Docker'}
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                {serviceBusy ? 'Mengaktifkan...' : 'Aktifkan Docker'}
              </>
            )}
          </button>
          <button
            onClick={loadDocker}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Containers */}
      <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a]/90">
        <div className="border-b border-slate-800 px-4 py-3 text-sm font-semibold text-slate-100">
          Containers ({containers.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Nama / Image</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">CPU / RAM</th>
                <th className="hidden px-4 py-3 md:table-cell">Ports</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading && containers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    Memuat container Docker...
                  </td>
                </tr>
              ) : containers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Belum ada container Docker di STB ini.
                  </td>
                </tr>
              ) : (
                containers.map((c) => {
                  const running = c.state === 'running';
                  const rowBusy = busyRef?.startsWith(`${c.name}:`);
                  return (
                    <tr key={c.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-slate-100">{c.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{c.image}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                            running
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-slate-700/70 text-slate-400'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              running ? 'bg-emerald-400' : 'bg-slate-500'
                            }`}
                          />
                          {c.state}
                        </span>
                        <div className="mt-0.5 text-[10px] text-slate-500">{c.status}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-300">
                        <div>CPU: {c.cpu}</div>
                        <div className="text-slate-500">{c.memUsage}</div>
                      </td>
                      <td className="hidden max-w-xs truncate px-4 py-3 font-mono text-[11px] text-slate-400 md:table-cell">
                        {c.ports || '-'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {running ? (
                            <button
                              disabled={rowBusy}
                              onClick={() => handleAction(c.name, 'stop')}
                              title="Stop"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Square className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              disabled={rowBusy}
                              onClick={() => handleAction(c.name, 'start')}
                              title="Start"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-emerald-500/15 hover:text-emerald-300"
                            >
                              <Play className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            disabled={rowBusy}
                            onClick={() => handleAction(c.name, 'restart')}
                            title="Restart"
                            className="rounded-md p-1.5 text-slate-400 hover:bg-amber-500/15 hover:text-amber-300"
                          >
                            <RotateCw className={`h-3.5 w-3.5 ${rowBusy ? 'animate-spin' : ''}`} />
                          </button>
                          <button
                            onClick={() => openLogs(c.name)}
                            title="Logs"
                            className="rounded-md p-1.5 text-slate-400 hover:bg-cyan-500/15 hover:text-cyan-300"
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              setConfirmRemove({ kind: 'container', ref: c.name, label: c.name })
                            }
                            title="Hapus Container"
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Images */}
      <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a]/90">
        <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3 text-sm font-semibold text-slate-100">
          <Layers className="h-4 w-4 text-sky-400" />
          Images ({images.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Repository:Tag</th>
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5 text-right">Ukuran</th>
                <th className="hidden px-4 py-2.5 md:table-cell">Dibuat</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {images.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    Tidak ada Docker image tersimpan.
                  </td>
                </tr>
              ) : (
                images.map((img) => (
                  <tr key={img.id + img.tag} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-200">
                      {img.repository}:{img.tag}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{img.id}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-300">{img.size}</td>
                    <td className="hidden px-4 py-2.5 text-slate-500 md:table-cell">
                      {img.created}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() =>
                          setConfirmRemove({
                            kind: 'image',
                            ref: img.id,
                            label: `${img.repository}:${img.tag}`,
                          })
                        }
                        className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Container Logs Modal */}
      {logTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-700 bg-[#0f172a] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-slate-100">
                Docker Logs: <span className="font-mono text-sky-300">{logTarget}</span>
              </h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openLogs(logTarget)}
                  className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${logLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  onClick={() => setLogTarget(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-[#070b14] p-4">
              <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-300">
                {logLoading ? 'Memuat log container...' : logContent}
              </pre>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmRemove)}
        title={`Hapus ${confirmRemove?.kind} "${confirmRemove?.label}"?`}
        message="Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus"
        danger
        onCancel={() => setConfirmRemove(null)}
        onConfirm={async () => {
          if (!confirmRemove) return;
          try {
            if (confirmRemove.kind === 'container') {
              await api.dockerAction(deviceId, confirmRemove.ref, 'remove');
            } else {
              await api.removeDockerImage(deviceId, confirmRemove.ref);
            }
            onNotify('success', `${confirmRemove.label} dihapus`);
            await loadDocker();
          } catch (err) {
            onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus');
          } finally {
            setConfirmRemove(null);
          }
        }}
      />
    </div>
  );
}
