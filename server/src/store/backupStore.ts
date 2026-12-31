import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DATA_DIR } from '../utils/crypto';
import { assertValidDbName, assertValidMountPoint } from '../utils/sanitize';

export interface BackupRunEntry {
  id: string;
  timestamp: string;
  trigger: 'manual' | 'scheduled';
  ok: boolean;
  durationMs: number;
  fileName: string;
  sizeBytes: number;
  localPath?: string;
  rcloneTarget?: string;
  output: string;
}

export interface BackupConfig {
  id: string;
  deviceId: string;
  name: string;
  enabled: boolean;
  schedule: 'daily' | 'weekly';
  hour: number; // 0..23
  minute: number; // 0..59
  databases: string[]; // empty = all non-system DBs
  includeNginx: boolean;
  includeEnvPaths: string[];
  targetLocalMount?: string; // e.g. /mnt/usb-web
  targetLocalSubdir: string; // default backups
  rcloneRemote?: string; // e.g. gdrive:stb-backups
  keepLast: number;
  lastRunAt?: string;
  lastOk?: boolean;
  history: BackupRunEntry[];
  createdAt: string;
  updatedAt: string;
}

const BACKUP_FILE = path.join(DATA_DIR, 'backups.json');
const MAX_HISTORY = 20;

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}

function readAll(): BackupConfig[] {
  ensureDir();
  if (!fs.existsSync(BACKUP_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(items: BackupConfig[]): void {
  ensureDir();
  const tmp = `${BACKUP_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, BACKUP_FILE);
}

export const backupStore = {
  listAll(): BackupConfig[] {
    return readAll();
  },

  listByDevice(deviceId: string): BackupConfig[] {
    return readAll().filter((b) => b.deviceId === deviceId);
  },

  getById(id: string): BackupConfig | null {
    return readAll().find((b) => b.id === id) || null;
  },

  create(input: Partial<BackupConfig> & { deviceId: string; name: string }): BackupConfig {
    const databases = Array.isArray(input.databases)
      ? input.databases.map((d) => assertValidDbName(String(d)))
      : [];
    const targetLocalMount = input.targetLocalMount
      ? assertValidMountPoint(String(input.targetLocalMount))
      : undefined;
    const rcloneRemote = input.rcloneRemote ? String(input.rcloneRemote).trim() : undefined;
    if (rcloneRemote && !/^[a-zA-Z0-9._-]+:[a-zA-Z0-9._/-]*$/.test(rcloneRemote)) {
      throw new Error('Format rclone remote tidak valid (contoh: gdrive:stb-backups)');
    }
    const targetLocalSubdir = String(input.targetLocalSubdir || 'backups')
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '-');

    const now = new Date().toISOString();
    const record: BackupConfig = {
      id: crypto.randomUUID(),
      deviceId: input.deviceId,
      name: String(input.name || 'Backup Rutin').trim().slice(0, 80),
      enabled: Boolean(input.enabled),
      schedule: input.schedule === 'weekly' ? 'weekly' : 'daily',
      hour: Math.max(0, Math.min(23, Math.floor(Number(input.hour ?? 2)))),
      minute: Math.max(0, Math.min(59, Math.floor(Number(input.minute ?? 0)))),
      databases,
      includeNginx: input.includeNginx !== false,
      includeEnvPaths: Array.isArray(input.includeEnvPaths)
        ? input.includeEnvPaths
            .map((p) => String(p).trim())
            .filter((p) => p.startsWith('/') && !p.includes('..'))
            .slice(0, 20)
        : [],
      targetLocalMount,
      targetLocalSubdir: targetLocalSubdir || 'backups',
      rcloneRemote,
      keepLast: Math.max(1, Math.min(60, Math.floor(Number(input.keepLast ?? 7)))),
      history: [],
      createdAt: now,
      updatedAt: now,
    };

    const all = readAll();
    all.push(record);
    writeAll(all);
    return record;
  },

  update(id: string, patch: Partial<BackupConfig>): BackupConfig {
    const all = readAll();
    const idx = all.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Konfigurasi backup tidak ditemukan');
    const cur = all[idx];

    const updated: BackupConfig = {
      ...cur,
      name: patch.name !== undefined ? String(patch.name).trim().slice(0, 80) || cur.name : cur.name,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
      schedule:
        patch.schedule === 'weekly' || patch.schedule === 'daily' ? patch.schedule : cur.schedule,
      hour:
        patch.hour !== undefined
          ? Math.max(0, Math.min(23, Math.floor(Number(patch.hour))))
          : cur.hour,
      minute:
        patch.minute !== undefined
          ? Math.max(0, Math.min(59, Math.floor(Number(patch.minute))))
          : cur.minute,
      databases: Array.isArray(patch.databases)
        ? patch.databases.map((d) => assertValidDbName(String(d)))
        : cur.databases,
      includeNginx:
        patch.includeNginx !== undefined ? Boolean(patch.includeNginx) : cur.includeNginx,
      includeEnvPaths: Array.isArray(patch.includeEnvPaths)
        ? patch.includeEnvPaths
            .map((p) => String(p).trim())
            .filter((p) => p.startsWith('/') && !p.includes('..'))
            .slice(0, 20)
        : cur.includeEnvPaths,
      targetLocalMount:
        patch.targetLocalMount === '' || patch.targetLocalMount === undefined
          ? patch.targetLocalMount === ''
            ? undefined
            : cur.targetLocalMount
          : assertValidMountPoint(String(patch.targetLocalMount)),
      targetLocalSubdir:
        patch.targetLocalSubdir !== undefined
          ? String(patch.targetLocalSubdir).trim().replace(/[^a-zA-Z0-9._-]/g, '-') || 'backups'
          : cur.targetLocalSubdir,
      rcloneRemote:
        patch.rcloneRemote !== undefined
          ? String(patch.rcloneRemote).trim() || undefined
          : cur.rcloneRemote,
      keepLast:
        patch.keepLast !== undefined
          ? Math.max(1, Math.min(60, Math.floor(Number(patch.keepLast))))
          : cur.keepLast,
      updatedAt: new Date().toISOString(),
    };

    all[idx] = updated;
    writeAll(all);
    return updated;
  },

  recordRun(id: string, entry: BackupRunEntry): void {
    const all = readAll();
    const idx = all.findIndex((b) => b.id === id);
    if (idx === -1) return;
    all[idx].lastRunAt = entry.timestamp;
    all[idx].lastOk = entry.ok;
    all[idx].history = [entry, ...(all[idx].history || [])].slice(0, MAX_HISTORY);
    all[idx].updatedAt = new Date().toISOString();
    writeAll(all);
  },

  delete(id: string): boolean {
    const all = readAll();
    const next = all.filter((b) => b.id !== id);
    if (next.length === all.length) return false;
    writeAll(next);
    return true;
  },
};
