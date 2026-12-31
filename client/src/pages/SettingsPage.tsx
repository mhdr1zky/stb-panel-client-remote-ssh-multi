import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  KeyRound,
  Lock,
  Plus,
  Plug,
  Server,
  ShieldCheck,
  Trash2,
  Unplug,
  Upload,
} from 'lucide-react';
import { api } from '../api';
import type { DeviceProfile } from '../types';

interface SettingsPageProps {
  devices: DeviceProfile[];
  activeDeviceId: string | null;
  onSelectDevice: (id: string) => void;
  onAddDevice: () => void;
  onEditDevice: (device: DeviceProfile) => void;
  onDeleteDevice: (device: DeviceProfile) => void;
  onConnect: (device: DeviceProfile) => void;
  onDisconnect: (device: DeviceProfile) => void;
}

export function SettingsPage({
  devices,
  activeDeviceId,
  onSelectDevice,
  onAddDevice,
  onEditDevice,
  onDeleteDevice,
  onConnect,
  onDisconnect,
}: SettingsPageProps) {
  const [passphrase, setPassphrase] = useState('');
  const [portMsg, setPortMsg] = useState<string | null>(null);
  const [portBusy, setPortBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleExport = async () => {
    setPortBusy(true);
    setPortMsg(null);
    try {
      const payload = await api.exportConfig(passphrase);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stbpanel-backup-${new Date().toISOString().slice(0, 10)}.stbpanel.enc`;
      a.click();
      URL.revokeObjectURL(url);
      setPortMsg('Backup terenkripsi berhasil diunduh.');
    } catch (err) {
      setPortMsg(err instanceof Error ? err.message : 'Gagal export');
    } finally {
      setPortBusy(false);
    }
  };

  const handleImportFile = async (file: File) => {
    setPortBusy(true);
    setPortMsg(null);
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const res = await api.importConfig(passphrase, payload);
      setPortMsg(`Import berhasil (${res.restored.join(', ')}). Muat ulang halaman untuk melihat perubahan.`);
    } catch (err) {
      setPortMsg(err instanceof Error ? err.message : 'Gagal import');
    } finally {
      setPortBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Manajemen Server STB</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Kelola satu atau beberapa perangkat Linux/STB melalui koneksi SSH persistent.
          </p>
        </div>
        <button
          onClick={onAddDevice}
          className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-cyan-500"
        >
          <Plus className="h-4 w-4" />
          Tambah Server STB
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {devices.map((device) => {
          const isSelected = device.id === activeDeviceId;
          const isConnected = device.status === 'connected';
          return (
            <div
              key={device.id}
              className={`rounded-2xl border bg-[#0f172a]/90 p-5 transition ${
                isSelected ? 'border-cyan-500/50 ring-1 ring-cyan-500/20' : 'border-slate-800/90'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="rounded-xl bg-cyan-500/10 p-2.5 text-cyan-400">
                    <Server className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-100">{device.name}</h3>
                      {isSelected && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                          <CheckCircle2 className="h-3 w-3" />
                          Aktif
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-400">
                      {device.username}@{device.host}:{device.port}
                    </p>
                    <div className="mt-2 flex items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                        {device.authType === 'privateKey' ? (
                          <KeyRound className="h-3 w-3 text-cyan-400" />
                        ) : (
                          <Lock className="h-3 w-3 text-amber-400" />
                        )}
                        {device.authType === 'privateKey' ? 'SSH Key' : 'Password'}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 font-semibold uppercase ${
                          isConnected
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {device.status}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                <div className="flex items-center gap-2">
                  {!isSelected && (
                    <button
                      onClick={() => onSelectDevice(device.id)}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                    >
                      Pilih
                    </button>
                  )}
                  {isConnected ? (
                    <button
                      onClick={() => onDisconnect(device)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-slate-700"
                    >
                      <Unplug className="h-3.5 w-3.5" />
                      Disconnect
                    </button>
                  ) : (
                    <button
                      onClick={() => onConnect(device)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <Plug className="h-3.5 w-3.5" />
                      Connect
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onEditDevice(device)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    onClick={() => onDeleteDevice(device)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl border border-slate-800/90 bg-[#0f172a] p-5">
        <h3 className="text-sm font-semibold text-slate-100">
          Export / Import Konfigurasi Terenkripsi
        </h3>
        <p className="mt-1 text-xs text-slate-400">
          Backup daftar STB, konfigurasi GitHub Deploy, jadwal Backup, dan Alert ke 1 file
          terenkripsi (<strong>AES-256-GCM</strong>) dengan passphrase pilihan Anda.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Passphrase (min 6 karakter)"
            className="min-w-[220px] flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
          />
          <button
            onClick={() => void handleExport()}
            disabled={portBusy || passphrase.length < 6}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".enc,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={portBusy || passphrase.length < 6}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <Upload className="h-3.5 w-3.5" />
            Import
          </button>
        </div>
        {portMsg && <p className="mt-2 text-xs text-cyan-300">{portMsg}</p>}
      </div>

      <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 text-emerald-400" />
          <div>
            <h3 className="text-sm font-semibold text-emerald-200">Keamanan Lokal Aktif</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Password &amp; SSH Private Key dienkripsi menggunakan <strong>AES-256-GCM</strong>{' '}
              di <code>server/data/devices.json</code> dengan kunci acak lokal di{' '}
              <code>server/data/.master.key</code> (tidak pernah di-commit ke Git dan tidak pernah
              dikirim balik ke browser). Server backend hanya mengikat ke{' '}
              <code>127.0.0.1:4100</code>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
