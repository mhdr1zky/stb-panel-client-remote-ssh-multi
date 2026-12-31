import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  Server,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  AuthType,
  DeviceFormPayload,
  DeviceProfile,
  TestConnectionResponse,
} from '../types';

interface DeviceModalProps {
  open: boolean;
  editingDevice?: DeviceProfile | null;
  onClose: () => void;
  onSaved: (device: DeviceProfile) => void;
  onBulkSaved?: (count: number) => void;
}

const PRESETS: Array<{
  label: string;
  name: string;
  hostPlaceholder: string;
  port: string;
  username: string;
  group: string;
}> = [
  {
    label: 'Armbian Tailscale',
    name: 'STB Armbian',
    hostPlaceholder: '100.x.x.x',
    port: '22',
    username: 'root',
    group: 'Tailscale',
  },
  {
    label: 'Armbian LAN',
    name: 'STB LAN',
    hostPlaceholder: '192.168.1.x',
    port: '22',
    username: 'root',
    group: 'LAN',
  },
  {
    label: 'OpenWrt',
    name: 'STB OpenWrt',
    hostPlaceholder: '192.168.1.1',
    port: '22',
    username: 'root',
    group: 'Router',
  },
  {
    label: 'Linux VPS',
    name: 'VPS Node',
    hostPlaceholder: 'server.example.com',
    port: '22',
    username: 'ubuntu',
    group: 'Cloud',
  },
];

export function DeviceModal({
  open,
  editingDevice,
  onClose,
  onSaved,
  onBulkSaved,
}: DeviceModalProps) {
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('root');
  const [group, setGroup] = useState('');
  const [notes, setNotes] = useState('');
  const [authType, setAuthType] = useState<AuthType>('password');
  const [secret, setSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');

  // Bulk import state
  const [bulkText, setBulkText] = useState('');
  const [bulkDefaultGroup, setBulkDefaultGroup] = useState('STB Fleet');
  const [bulkSummary, setBulkSummary] = useState<string | null>(null);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTestResult(null);
    setBulkSummary(null);
    if (editingDevice) {
      setMode('single');
      setName(editingDevice.name);
      setHost(editingDevice.host);
      setPort(String(editingDevice.port));
      setUsername(editingDevice.username);
      setGroup(editingDevice.group || '');
      setNotes(editingDevice.notes || '');
      setAuthType(editingDevice.authType);
      setSecret('');
      setPassphrase('');
    } else {
      setName('');
      setHost('');
      setPort('22');
      setUsername('root');
      setGroup('');
      setNotes('');
      setAuthType('password');
      setSecret('');
      setPassphrase('');
    }
  }, [open, editingDevice]);

  if (!open) return null;

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    if (!name.trim()) setName(p.name);
    setPort(p.port);
    setUsername(p.username);
    setGroup(p.group);
    setError(null);
  };

  const handleKeyFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setSecret(String(reader.result || ''));
    reader.readAsText(file);
  };

  const handleTest = async () => {
    setTesting(true);
    setError(null);
    setTestResult(null);
    try {
      const res = await api.testConnection({
        name,
        host: host.trim(),
        port: Number(port) || 22,
        username: username.trim(),
        authType,
        secret: secret || undefined,
        passphrase: passphrase || undefined,
        deviceId: editingDevice?.id,
      });
      setTestResult(res);
      if (!name.trim()) {
        setName(res.hostname);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal tes koneksi SSH');
    } finally {
      setTesting(false);
    }
  };

  const handleSubmitSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload: DeviceFormPayload = {
        name: name.trim() || `${username.trim()}@${host.trim()}`,
        host: host.trim(),
        port: Number(port) || 22,
        username: username.trim(),
        group: group.trim(),
        notes: notes.trim(),
        authType,
        secret: secret || undefined,
        passphrase: authType === 'privateKey' ? passphrase : undefined,
      };
      const saved = editingDevice
        ? await api.updateDevice(editingDevice.id, payload)
        : await api.createDevice(payload);
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan profil server');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitBulk = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setBulkSummary(null);
    try {
      const lines = bulkText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'));

      const parsed: DeviceFormPayload[] = lines.map((line) => {
        // Format: name,host,port,username,password[,group]
        const cols = line.split(',').map((c) => c.trim());
        if (cols.length === 3) {
          // shortcut: host,username,password
          return {
            name: cols[0],
            host: cols[0],
            port: 22,
            username: cols[1],
            authType: 'password',
            secret: cols[2],
            group: bulkDefaultGroup.trim(),
          };
        }
        return {
          name: cols[0] || cols[1] || 'STB',
          host: cols[1] || '',
          port: Number(cols[2]) || 22,
          username: cols[3] || 'root',
          authType: 'password',
          secret: cols[4] || '',
          group: cols[5] || bulkDefaultGroup.trim(),
        };
      });

      if (parsed.length === 0) {
        throw new Error('Masukkan minimal satu baris server STB');
      }

      const res = await api.bulkCreateDevices(parsed);
      if (res.created.length > 0) {
        onBulkSaved?.(res.created.length);
      }
      if (res.errors.length === 0) {
        setBulkText('');
        onClose();
      } else {
        setBulkSummary(
          `Berhasil: ${res.created.length} server. Gagal: ${res.errors
            .map((er) => `#${er.index} (${er.host || '-'}): ${er.error}`)
            .join('; ')}`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal bulk import STB');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0f172a] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-cyan-500/15 p-2 text-cyan-400">
              <Server className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                {editingDevice ? 'Edit Server STB' : 'Setup Koneksi STB Baru'}
              </h2>
              <p className="text-xs text-slate-400">
                Fleksibel untuk banyak STB • kredensial dienkripsi AES-256-GCM
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!editingDevice && (
          <div className="flex gap-1.5 border-b border-slate-800 bg-slate-900/50 px-6 py-2.5">
            <button
              type="button"
              onClick={() => {
                setMode('single');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === 'single'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Server className="h-3.5 w-3.5" />
              Single Setup
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('bulk');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === 'bulk'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Bulk Import (Banyak STB)
            </button>
          </div>
        )}

        <div className="overflow-y-auto p-6">
          {mode === 'single' ? (
            <form onSubmit={handleSubmitSingle} className="space-y-4">
              {!editingDevice && (
                <div>
                  <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Template Cepat
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => applyPreset(p)}
                        className="rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Label Server
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: STB Ruang Tamu"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Grup / Lokasi (Opsional)
                  </label>
                  <input
                    type="text"
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                    placeholder="Misal: Rumah, Kantor, Tailscale"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Host / IP / Domain
                  </label>
                  <input
                    type="text"
                    required
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="100.x.x.x atau 192.168.1.x"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">Port SSH</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={65535}
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Username SSH
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="root"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Autentikasi
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 p-1">
                    <button
                      type="button"
                      onClick={() => setAuthType('password')}
                      className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
                        authType === 'password'
                          ? 'bg-cyan-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Password
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthType('privateKey')}
                      className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
                        authType === 'privateKey'
                          ? 'bg-cyan-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      SSH Key
                    </button>
                  </div>
                </div>
              </div>

              {authType === 'password' ? (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Password SSH{' '}
                    {editingDevice && (
                      <span className="font-normal text-slate-500">
                        (kosongkan jika tidak diubah)
                      </span>
                    )}
                  </label>
                  <input
                    type="password"
                    required={!editingDevice}
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    placeholder={editingDevice ? '••••••••' : 'Masukkan password SSH'}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-300">
                        Private Key (OpenSSH / PEM)
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-cyan-300 hover:bg-slate-700">
                        <Upload className="h-3 w-3" />
                        Pilih File Key
                        <input type="file" onChange={handleKeyFile} className="hidden" />
                      </label>
                    </div>
                    <textarea
                      rows={4}
                      required={!editingDevice}
                      value={secret}
                      onChange={(e) => setSecret(e.target.value)}
                      placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-300">
                      Passphrase (Opsional)
                    </label>
                    <input
                      type="password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder="Kosongkan jika key tanpa passphrase"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Catatan (Opsional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Misal: B860H, fungsi proxy & database"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                  {error}
                </div>
              )}

              {testResult && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-4 w-4" />
                    Koneksi Berhasil ({testResult.latencyMs} ms)
                  </div>
                  <p className="mt-1 text-emerald-200/80">
                    {testResult.hostname} • {testResult.os} • {testResult.model}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing || saving}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testing ? 'animate-spin' : ''}`} />
                  {testing ? 'Menguji...' : 'Test Connection'}
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-slate-700 bg-transparent px-4 py-2 text-sm font-medium text-slate-300 transition hover:bg-slate-800"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-cyan-500 disabled:opacity-50"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan Server'}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSubmitBulk} className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-400">
                <div className="font-semibold text-slate-200">
                  Format CSV (1 baris = 1 STB):
                </div>
                <code className="mt-1 block text-cyan-300">
                  nama,host,port,username,password,grup
                </code>
                <div className="mt-1 text-[11px] text-slate-500">
                  Atau versi singkat: <code>host,username,password</code> (port otomatis 22).
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Grup Default
                </label>
                <input
                  value={bulkDefaultGroup}
                  onChange={(e) => setBulkDefaultGroup(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Daftar STB
                </label>
                <textarea
                  rows={7}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={`# Contoh:\nSTB-RuangTamu,192.168.1.12,22,root,password123,Rumah\nSTB-Kantor,100.80.10.5,22,root,password456,Kantor`}
                  className="w-full rounded-lg border border-slate-700 bg-[#070b14] p-3 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                  {error}
                </div>
              )}

              {bulkSummary && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                  {bulkSummary}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  <Layers className="h-4 w-4" />
                  {saving ? 'Mengimpor...' : 'Import Semua STB'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
