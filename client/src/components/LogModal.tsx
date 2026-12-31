import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Terminal, X } from 'lucide-react';
import { api } from '../api';

interface LogModalProps {
  open: boolean;
  deviceId: string | null;
  unit: string | null;
  onClose: () => void;
}

export function LogModal({ open, deviceId, unit, onClose }: LogModalProps) {
  const [lines, setLines] = useState(100);
  const [logs, setLogs] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    if (!deviceId || !unit) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getServiceLogs(deviceId, unit, lines);
      setLogs(res.logs || '(Log kosong)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca log');
    } finally {
      setLoading(false);
    }
  }, [deviceId, unit, lines]);

  useEffect(() => {
    if (open) {
      void fetchLogs();
    }
  }, [open, fetchLogs]);

  if (!open || !unit) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-700/80 bg-[#0f172a] shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Terminal className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Log Layanan: <span className="font-mono text-cyan-300">{unit}</span>
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={lines}
              onChange={(e) => setLines(Number(e.target.value))}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-cyan-500"
            >
              <option value={50}>50 baris</option>
              <option value={100}>100 baris</option>
              <option value={250}>250 baris</option>
            </select>
            <button
              onClick={fetchLogs}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-[#070b14] p-4">
          {error ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              {error}
            </div>
          ) : (
            <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-300">
              {loading && !logs ? 'Memuat journalctl...' : logs}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
