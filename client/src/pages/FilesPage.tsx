import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Download,
  Edit3,
  File,
  FilePlus,
  Folder,
  FolderPlus,
  RefreshCw,
  Save,
  TextCursorInput,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, formatBytes } from '../api';
import {
  CODE_LANG_OPTIONS,
  CodeEditor,
  type CodeLangId,
  detectCodeLanguage,
} from '../components/CodeEditor';
import { ConfirmModal } from '../components/ConfirmModal';
import type { FileEntry } from '../types';

interface FilesPageProps {
  deviceId: string;
  initialPath?: string | null;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

const BOOKMARKS = ['/root', '/etc/nginx', '/var/www', '/var/log', '/etc/systemd/system', '/'];

export function FilesPage({ deviceId, initialPath, onNotify }: FilesPageProps) {
  const startPath = initialPath && initialPath.startsWith('/') ? initialPath : '/root';
  const [currentPath, setCurrentPath] = useState(startPath);
  const [pathInput, setPathInput] = useState(startPath);
  const [parentPath, setParentPath] = useState<string | null>('/');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  // Inline code editor
  const [editorPath, setEditorPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [editorLang, setEditorLang] = useState<CodeLangId>('plain');
  const [savingFile, setSavingFile] = useState(false);

  // Prompts
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [chmodTarget, setChmodTarget] = useState<FileEntry | null>(null);
  const [chmodMode, setChmodMode] = useState('644');
  const [renameTarget, setRenameTarget] = useState<FileEntry | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<FileEntry | null>(null);

  const loadDir = useCallback(
    async (target: string) => {
      setLoading(true);
      try {
        const res = await api.listFiles(deviceId, target);
        setCurrentPath(res.path);
        setPathInput(res.path);
        setParentPath(res.parent);
        setEntries(res.entries);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Gagal membuka direktori');
      } finally {
        setLoading(false);
      }
    },
    [deviceId, onNotify]
  );

  useEffect(() => {
    void loadDir(initialPath && initialPath.startsWith('/') ? initialPath : '/root');
  }, [loadDir, initialPath]);

  const openEditor = async (filePath: string) => {
    try {
      const res = await api.readFileContent(deviceId, filePath);
      setEditorPath(res.path);
      setEditorContent(res.content);
      setEditorLang(detectCodeLanguage(res.path));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membaca file');
    }
  };

  const handleSaveEditor = async () => {
    if (!editorPath) return;
    setSavingFile(true);
    try {
      await api.saveFileContent(deviceId, editorPath, editorContent);
      onNotify('success', `File ${editorPath} disimpan`);
      setEditorPath(null);
      await loadDir(currentPath);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan file');
    } finally {
      setSavingFile(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      onNotify('error', 'Ukuran upload maksimal 10 MB');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
        await api.uploadFile(deviceId, currentPath, file.name, base64);
        onNotify('success', `File "${file.name}" berhasil di-upload`);
        await loadDir(currentPath);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Gagal upload file');
      }
    };
    reader.readAsDataURL(file);
  };

  const joinPath = (dir: string, name: string) =>
    dir === '/' ? `/${name}` : `${dir.replace(/\/+$/, '')}/${name}`;

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={!parentPath}
            onClick={() => parentPath && loadDir(parentPath)}
            title="Naik satu folder"
            className="rounded-lg border border-slate-700 bg-slate-800 p-2 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <ArrowUp className="h-4 w-4" />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadDir(pathInput.trim() || '/');
            }}
            className="flex min-w-[200px] flex-1 gap-2"
          >
            <input
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Go
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => {
                setNewName('');
                setMkdirOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <FolderPlus className="h-3.5 w-3.5 text-amber-400" />
              Folder
            </button>
            <button
              onClick={() => {
                setNewName('');
                setNewFileOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <FilePlus className="h-3.5 w-3.5 text-cyan-400" />
              File
            </button>
            <input ref={uploadInputRef} type="file" onChange={handleUpload} className="hidden" />
            <button
              onClick={() => uploadInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload
            </button>
            <button
              onClick={() => loadDir(currentPath)}
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Shortcuts:
          </span>
          {BOOKMARKS.map((bm) => (
            <button
              key={bm}
              onClick={() => loadDir(bm)}
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition ${
                currentPath === bm
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
              }`}
            >
              {bm}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0f172a]/90">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Nama</th>
                <th className="px-4 py-3 text-right">Ukuran</th>
                <th className="px-4 py-3 text-center">Perm</th>
                <th className="hidden px-4 py-3 md:table-cell">Diubah</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading && entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    Memuat direktori via SFTP...
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Folder kosong.
                  </td>
                </tr>
              ) : (
                entries.map((item) => (
                  <tr key={item.path} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <button
                        onClick={() => (item.isDir ? loadDir(item.path) : openEditor(item.path))}
                        className="flex items-center gap-2 text-left font-mono text-xs text-slate-200 hover:text-cyan-300"
                      >
                        {item.isDir ? (
                          <Folder className="h-4 w-4 shrink-0 text-amber-400" />
                        ) : (
                          <File className="h-4 w-4 shrink-0 text-slate-400" />
                        )}
                        <span className="truncate">{item.name}</span>
                        {item.isSymlink && (
                          <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] text-cyan-400">
                            link
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                      {item.isDir ? '-' : formatBytes(item.sizeBytes)}
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono text-slate-400">
                      <button
                        onClick={() => {
                          setChmodTarget(item);
                          setChmodMode(item.mode);
                        }}
                        className="rounded px-1.5 py-0.5 hover:bg-slate-700 hover:text-cyan-300"
                      >
                        {item.mode}
                      </button>
                    </td>
                    <td className="hidden px-4 py-2.5 text-slate-500 md:table-cell">
                      {item.modifiedAt ? new Date(item.modifiedAt).toLocaleString('id-ID') : '-'}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        {!item.isDir && (
                          <>
                            <button
                              onClick={() => openEditor(item.path)}
                              title="Edit"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-cyan-500/15 hover:text-cyan-300"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <a
                              href={api.getFileDownloadUrl(deviceId, item.path)}
                              title="Download"
                              className="rounded-md p-1.5 text-slate-400 hover:bg-emerald-500/15 hover:text-emerald-300"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          </>
                        )}
                        <button
                          onClick={() => {
                            setRenameTarget(item);
                            setRenameValue(item.name);
                          }}
                          title="Ganti Nama"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-amber-500/15 hover:text-amber-300"
                        >
                          <TextCursorInput className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => setDeleteTarget(item)}
                          title="Hapus"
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

      {/* Inline Code Editor */}
      {editorPath && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#0f172a] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3">
              <h3 className="truncate font-mono text-sm font-semibold text-cyan-300">
                {editorPath}
              </h3>
              <div className="flex items-center gap-2">
                <select
                  value={editorLang}
                  onChange={(e) => setEditorLang(e.target.value as CodeLangId)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 outline-none focus:border-cyan-500"
                  title="Pilih syntax highlighting"
                >
                  {CODE_LANG_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span className="hidden text-[10px] text-slate-500 sm:inline">
                  Ctrl+S simpan • Ctrl+F cari
                </span>
                <button
                  onClick={() => setEditorPath(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <CodeEditor
              value={editorContent}
              onChange={setEditorContent}
              language={editorLang}
              onSaveShortcut={handleSaveEditor}
            />
            <div className="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">
              <button
                onClick={() => setEditorPath(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
              >
                Tutup
              </button>
              <button
                onClick={handleSaveEditor}
                disabled={savingFile}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingFile ? 'Menyimpan...' : 'Simpan File'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Folder / New File Modals */}
      {(mkdirOpen || newFileOpen) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0f172a] p-5 shadow-2xl">
            <h3 className="text-sm font-semibold text-slate-100">
              {mkdirOpen ? 'Buat Folder Baru' : 'Buat File Baru'}
            </h3>
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={mkdirOpen ? 'nama-folder' : 'config.yml'}
              className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => {
                  setMkdirOpen(false);
                  setNewFileOpen(false);
                }}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
              >
                Batal
              </button>
              <button
                onClick={async () => {
                  const trimmed = newName.trim();
                  if (!trimmed) return;
                  const target = joinPath(currentPath, trimmed);
                  try {
                    if (mkdirOpen) {
                      await api.mkdir(deviceId, target);
                      onNotify('success', `Folder ${trimmed} dibuat`);
                    } else {
                      await api.saveFileContent(deviceId, target, '');
                      onNotify('success', `File ${trimmed} dibuat`);
                    }
                    setMkdirOpen(false);
                    setNewFileOpen(false);
                    await loadDir(currentPath);
                  } catch (err) {
                    onNotify('error', err instanceof Error ? err.message : 'Gagal membuat item');
                  }
                }}
                className="rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                Buat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chmod Modal */}
      {chmodTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0f172a] p-5 shadow-2xl">
            <h3 className="text-sm font-semibold text-slate-100">Ubah Permission (chmod)</h3>
            <p className="mt-1 truncate font-mono text-[11px] text-slate-400">{chmodTarget.path}</p>
            <input
              autoFocus
              value={chmodMode}
              onChange={(e) => setChmodMode(e.target.value)}
              placeholder="644 atau 755"
              className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setChmodTarget(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
              >
                Batal
              </button>
              <button
                onClick={async () => {
                  try {
                    await api.chmodFile(deviceId, chmodTarget.path, chmodMode);
                    onNotify('success', `Permission diubah ke ${chmodMode}`);
                    setChmodTarget(null);
                    await loadDir(currentPath);
                  } catch (err) {
                    onNotify('error', err instanceof Error ? err.message : 'Gagal chmod');
                  }
                }}
                className="rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                Terapkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0f172a] p-5 shadow-2xl">
            <h3 className="text-sm font-semibold text-slate-100">Rename / Ubah Nama</h3>
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-cyan-500"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setRenameTarget(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
              >
                Batal
              </button>
              <button
                onClick={async () => {
                  const trimmed = renameValue.trim();
                  if (!trimmed) return;
                  try {
                    await api.renameFile(deviceId, renameTarget.path, joinPath(currentPath, trimmed));
                    onNotify('success', `Berhasil diubah menjadi ${trimmed}`);
                    setRenameTarget(null);
                    await loadDir(currentPath);
                  } catch (err) {
                    onNotify('error', err instanceof Error ? err.message : 'Gagal rename');
                  }
                }}
                className="rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Hapus "${deleteTarget?.name}"?`}
        message={
          deleteTarget?.isDir
            ? 'Folder beserta seluruh isinya akan dihapus permanen.'
            : 'File ini akan dihapus permanen dari STB.'
        }
        confirmLabel="Hapus Permanen"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await api.deleteFile(deviceId, deleteTarget.path);
            onNotify('success', `"${deleteTarget.name}" dihapus`);
            await loadDir(currentPath);
          } catch (err) {
            onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus item');
          } finally {
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}
