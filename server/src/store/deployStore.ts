import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  DeployHistoryEntry,
  DeployStatus,
  GitAuthMode,
  PublicDeployment,
  StoredDeployment,
} from '../types';
import { DATA_DIR, decryptText, encryptText } from '../utils/crypto';
import {
  assertSafeWebSourcePath,
  assertValidChownUser,
  assertValidGitBranch,
  assertValidGitRepoUrl,
  assertValidPreservePath,
  assertValidSiteName,
} from '../utils/sanitize';

const DEPLOY_FILE = path.join(DATA_DIR, 'deployments.json');
const MAX_HISTORY = 20;

export interface CreateDeploymentInput {
  deviceId: string;
  name: string;
  siteName?: string;
  repoUrl: string;
  branch?: string;
  targetPath: string;
  authMode?: GitAuthMode;
  token?: string;
  deployKeyPath?: string;
  chownUser?: string;
  preservePaths?: string[];
  postDeployCommands?: string[];
  autoCheckEnabled?: boolean;
  autoCheckIntervalSec?: number;
  autoDeploy?: boolean;
}

export interface UpdateDeploymentInput {
  name?: string;
  siteName?: string | null;
  repoUrl?: string;
  branch?: string;
  targetPath?: string;
  authMode?: GitAuthMode;
  token?: string; // empty string = keep existing; pass clearToken=true to clear
  clearToken?: boolean;
  deployKeyPath?: string;
  chownUser?: string;
  preservePaths?: string[];
  postDeployCommands?: string[];
  autoCheckEnabled?: boolean;
  autoCheckIntervalSec?: number;
  autoDeploy?: boolean;
}

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function readAll(): StoredDeployment[] {
  ensureDir();
  if (!fs.existsSync(DEPLOY_FILE)) return [];
  try {
    const raw = fs.readFileSync(DEPLOY_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(items: StoredDeployment[]): void {
  ensureDir();
  const tmpFile = `${DEPLOY_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(items, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, DEPLOY_FILE);
}

function normalizeCommands(cmds: unknown): string[] {
  if (!Array.isArray(cmds)) return [];
  return cmds
    .map((c) => String(c || '').trim())
    .filter(Boolean)
    .slice(0, 20);
}

function normalizePreserve(paths: unknown): string[] {
  if (!Array.isArray(paths)) return ['.env'];
  const list = paths
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .map(assertValidPreservePath);
  return Array.from(new Set(list));
}

export function toPublicDeployment(item: StoredDeployment): PublicDeployment {
  return {
    id: item.id,
    deviceId: item.deviceId,
    name: item.name,
    siteName: item.siteName,
    repoUrl: item.repoUrl,
    branch: item.branch,
    targetPath: item.targetPath,
    authMode: item.authMode,
    hasToken: Boolean(item.encryptedToken),
    deployKeyPath: item.deployKeyPath,
    chownUser: item.chownUser,
    preservePaths: item.preservePaths || ['.env'],
    postDeployCommands: item.postDeployCommands || [],
    autoCheckEnabled: Boolean(item.autoCheckEnabled),
    autoCheckIntervalSec: item.autoCheckIntervalSec || 300,
    autoDeploy: Boolean(item.autoDeploy),
    lastCheckedAt: item.lastCheckedAt,
    lastDeployedAt: item.lastDeployedAt,
    lastLocalSha: item.lastLocalSha,
    lastRemoteSha: item.lastRemoteSha,
    lastCommitMsg: item.lastCommitMsg,
    lastError: item.lastError,
    status: item.status,
    historyCount: item.history?.length || 0,
    latestHistory: item.history?.[0] || null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export const deployStore = {
  listAllRaw(): StoredDeployment[] {
    return readAll();
  },

  listByDevice(deviceId: string): PublicDeployment[] {
    return readAll()
      .filter((d) => d.deviceId === deviceId)
      .map(toPublicDeployment)
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  getRawById(id: string): StoredDeployment | null {
    return readAll().find((d) => d.id === id) || null;
  },

  getToken(item: StoredDeployment): string | undefined {
    if (item.authMode !== 'pat' || !item.encryptedToken) return undefined;
    return decryptText(item.encryptedToken);
  },

  create(input: CreateDeploymentInput): PublicDeployment {
    const repoUrl = assertValidGitRepoUrl(input.repoUrl);
    const branch = assertValidGitBranch(input.branch || 'main');
    const targetPath = assertSafeWebSourcePath(input.targetPath);
    const siteName = input.siteName ? assertValidSiteName(input.siteName) : undefined;
    const authMode: GitAuthMode =
      input.authMode === 'pat' || input.authMode === 'ssh_key' ? input.authMode : 'none';
    const chownUser = input.chownUser ? assertValidChownUser(input.chownUser) : '';
    const preservePaths = normalizePreserve(input.preservePaths ?? ['.env']);
    const postDeployCommands = normalizeCommands(input.postDeployCommands);
    const name = (input.name || path.posix.basename(targetPath)).trim().slice(0, 80);

    if (authMode === 'pat' && !input.token?.trim()) {
      throw new Error('Token GitHub (PAT) wajib diisi untuk mode autentikasi PAT');
    }

    const intervalRaw = Number(input.autoCheckIntervalSec || 300);
    const autoCheckIntervalSec = Number.isFinite(intervalRaw)
      ? Math.max(60, Math.min(86400, Math.floor(intervalRaw)))
      : 300;

    const now = new Date().toISOString();
    const record: StoredDeployment = {
      id: crypto.randomUUID(),
      deviceId: input.deviceId,
      name,
      siteName,
      repoUrl,
      branch,
      targetPath,
      authMode,
      encryptedToken:
        authMode === 'pat' && input.token?.trim() ? encryptText(input.token.trim()) : undefined,
      deployKeyPath:
        authMode === 'ssh_key'
          ? (input.deployKeyPath || '~/.ssh/stbpanel_deploy_ed25519').trim()
          : undefined,
      chownUser: chownUser || undefined,
      preservePaths,
      postDeployCommands,
      autoCheckEnabled: Boolean(input.autoCheckEnabled),
      autoCheckIntervalSec,
      autoDeploy: Boolean(input.autoDeploy),
      status: 'uninitialized',
      history: [],
      createdAt: now,
      updatedAt: now,
    };

    const all = readAll();
    all.push(record);
    writeAll(all);
    return toPublicDeployment(record);
  },

  update(id: string, input: UpdateDeploymentInput): PublicDeployment {
    const all = readAll();
    const idx = all.findIndex((d) => d.id === id);
    if (idx === -1) throw new Error('Konfigurasi deploy tidak ditemukan');

    const cur = all[idx];
    const nextAuthMode: GitAuthMode =
      input.authMode === 'none' || input.authMode === 'pat' || input.authMode === 'ssh_key'
        ? input.authMode
        : cur.authMode;

    let nextEncryptedToken = cur.encryptedToken;
    if (nextAuthMode !== 'pat' || input.clearToken) {
      nextEncryptedToken = undefined;
    } else if (input.token && input.token.trim().length > 0) {
      nextEncryptedToken = encryptText(input.token.trim());
    }

    const intervalRaw =
      input.autoCheckIntervalSec !== undefined
        ? Number(input.autoCheckIntervalSec)
        : cur.autoCheckIntervalSec;
    const autoCheckIntervalSec = Number.isFinite(intervalRaw)
      ? Math.max(60, Math.min(86400, Math.floor(intervalRaw)))
      : 300;

    const updated: StoredDeployment = {
      ...cur,
      name: input.name !== undefined ? input.name.trim().slice(0, 80) || cur.name : cur.name,
      siteName:
        input.siteName === null
          ? undefined
          : input.siteName !== undefined && input.siteName.trim()
            ? assertValidSiteName(input.siteName)
            : cur.siteName,
      repoUrl: input.repoUrl !== undefined ? assertValidGitRepoUrl(input.repoUrl) : cur.repoUrl,
      branch: input.branch !== undefined ? assertValidGitBranch(input.branch) : cur.branch,
      targetPath:
        input.targetPath !== undefined
          ? assertSafeWebSourcePath(input.targetPath)
          : cur.targetPath,
      authMode: nextAuthMode,
      encryptedToken: nextEncryptedToken,
      deployKeyPath:
        nextAuthMode === 'ssh_key'
          ? (input.deployKeyPath || cur.deployKeyPath || '~/.ssh/stbpanel_deploy_ed25519').trim()
          : undefined,
      chownUser:
        input.chownUser !== undefined
          ? assertValidChownUser(input.chownUser) || undefined
          : cur.chownUser,
      preservePaths:
        input.preservePaths !== undefined
          ? normalizePreserve(input.preservePaths)
          : cur.preservePaths,
      postDeployCommands:
        input.postDeployCommands !== undefined
          ? normalizeCommands(input.postDeployCommands)
          : cur.postDeployCommands,
      autoCheckEnabled:
        input.autoCheckEnabled !== undefined ? Boolean(input.autoCheckEnabled) : cur.autoCheckEnabled,
      autoCheckIntervalSec,
      autoDeploy: input.autoDeploy !== undefined ? Boolean(input.autoDeploy) : cur.autoDeploy,
      updatedAt: new Date().toISOString(),
    };

    all[idx] = updated;
    writeAll(all);
    return toPublicDeployment(updated);
  },

  patchRuntime(
    id: string,
    patch: Partial<{
      status: DeployStatus;
      lastCheckedAt: string;
      lastDeployedAt: string;
      lastLocalSha: string;
      lastRemoteSha: string;
      lastCommitMsg: string;
      lastError: string | undefined;
    }>,
    historyEntry?: DeployHistoryEntry
  ): StoredDeployment | null {
    const all = readAll();
    const idx = all.findIndex((d) => d.id === id);
    if (idx === -1) return null;

    const cur = all[idx];
    const nextHistory = historyEntry
      ? [historyEntry, ...(cur.history || [])].slice(0, MAX_HISTORY)
      : cur.history || [];

    const updated: StoredDeployment = {
      ...cur,
      ...patch,
      history: nextHistory,
      updatedAt: new Date().toISOString(),
    };
    all[idx] = updated;
    writeAll(all);
    return updated;
  },

  delete(id: string): boolean {
    const all = readAll();
    const filtered = all.filter((d) => d.id !== id);
    if (filtered.length === all.length) return false;
    writeAll(filtered);
    return true;
  },
};
