import fs from 'fs';
import path from 'path';
import { DATA_DIR } from '../utils/crypto';
import { assertValidMountPoint, assertValidServiceName } from '../utils/sanitize';

export type StackMode = 'web' | 'casaos' | 'hybrid';

export interface WebCasaOsConfig {
  casaosPort: number;
  usbMount?: string;
  bootDefault: 'keep' | StackMode;
  rememberContainers: boolean;
  lastContainers: string[];
  lastMode?: StackMode;
  webServices: string[];
  casaosServices: string[];
  legacyScriptPath?: string;
  dockerDataRoot?: string;
}

export interface StoredPluginState {
  deviceId: string;
  pluginId: string;
  installed: boolean;
  enabled: boolean;
  version: string;
  installedAt: string;
  updatedAt: string;
  config: WebCasaOsConfig | Record<string, unknown>;
}

const PLUGINS_FILE = path.join(DATA_DIR, 'plugins.json');

export const DEFAULT_WEB_SERVICES = ['nginx', 'php8.2-fpm', 'mariadb'];
export const DEFAULT_CASAOS_SERVICES = [
  'docker',
  'docker.socket',
  'containerd',
  'casaos-message-bus',
  'casaos-local-storage',
  'casaos-user-service',
  'casaos-app-management',
  'casaos-gateway',
  'casaos',
];

export function defaultWebCasaOsConfig(): WebCasaOsConfig {
  return {
    casaosPort: 81,
    bootDefault: 'keep',
    rememberContainers: true,
    lastContainers: [],
    webServices: [...DEFAULT_WEB_SERVICES],
    casaosServices: [...DEFAULT_CASAOS_SERVICES],
  };
}

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}

function readAll(): StoredPluginState[] {
  ensureDir();
  if (!fs.existsSync(PLUGINS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(PLUGINS_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(items: StoredPluginState[]): void {
  ensureDir();
  const tmp = `${PLUGINS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, PLUGINS_FILE);
}

export function sanitizeWebCasaOsConfig(
  input: Partial<WebCasaOsConfig>,
  existing?: Partial<WebCasaOsConfig>
): WebCasaOsConfig {
  const base = { ...defaultWebCasaOsConfig(), ...(existing || {}) };
  const rawPort = input.casaosPort !== undefined ? Number(input.casaosPort) : base.casaosPort;
  const casaosPort =
    Number.isInteger(rawPort) && rawPort >= 80 && rawPort <= 65535 ? rawPort : base.casaosPort;

  let usbMount = base.usbMount;
  if (input.usbMount !== undefined) {
    const trimmed = String(input.usbMount || '').trim();
    usbMount = trimmed ? assertValidMountPoint(trimmed) : undefined;
  }

  const bootDefault: 'keep' | StackMode =
    input.bootDefault === 'web' ||
    input.bootDefault === 'casaos' ||
    input.bootDefault === 'hybrid' ||
    input.bootDefault === 'keep'
      ? input.bootDefault
      : base.bootDefault;

  const rememberContainers =
    input.rememberContainers !== undefined
      ? Boolean(input.rememberContainers)
      : base.rememberContainers;

  const lastContainers = Array.isArray(input.lastContainers)
    ? input.lastContainers
        .map((c) => String(c).trim())
        .filter((c) => /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(c))
        .slice(0, 50)
    : base.lastContainers;

  const sanitizeList = (list: unknown, fallback: string[]) => {
    if (!Array.isArray(list)) return fallback;
    const cleaned = list
      .map((s) => String(s).trim())
      .filter(Boolean)
      .map((s) => assertValidServiceName(s));
    return cleaned.length > 0 ? Array.from(new Set(cleaned)).slice(0, 20) : fallback;
  };

  return {
    casaosPort,
    usbMount,
    bootDefault,
    rememberContainers,
    lastContainers,
    lastMode:
      input.lastMode === 'web' || input.lastMode === 'casaos' || input.lastMode === 'hybrid'
        ? input.lastMode
        : base.lastMode,
    webServices: sanitizeList(input.webServices, base.webServices),
    casaosServices: sanitizeList(input.casaosServices, base.casaosServices),
    legacyScriptPath:
      input.legacyScriptPath !== undefined
        ? String(input.legacyScriptPath || '').trim() || undefined
        : base.legacyScriptPath,
    dockerDataRoot:
      input.dockerDataRoot !== undefined
        ? String(input.dockerDataRoot || '').trim() || undefined
        : base.dockerDataRoot,
  };
}

export const pluginStore = {
  listByDevice(deviceId: string): StoredPluginState[] {
    return readAll().filter((p) => p.deviceId === deviceId);
  },

  get(deviceId: string, pluginId: string): StoredPluginState | null {
    return readAll().find((p) => p.deviceId === deviceId && p.pluginId === pluginId) || null;
  },

  upsert(state: Omit<StoredPluginState, 'installedAt' | 'updatedAt'>): StoredPluginState {
    const items = readAll();
    const idx = items.findIndex(
      (p) => p.deviceId === state.deviceId && p.pluginId === state.pluginId
    );
    const now = new Date().toISOString();
    if (idx >= 0) {
      const updated: StoredPluginState = {
        ...items[idx],
        ...state,
        updatedAt: now,
      };
      items[idx] = updated;
      writeAll(items);
      return updated;
    }
    const created: StoredPluginState = {
      ...state,
      installedAt: now,
      updatedAt: now,
    };
    items.push(created);
    writeAll(items);
    return created;
  },

  remove(deviceId: string, pluginId: string): boolean {
    const items = readAll();
    const next = items.filter((p) => !(p.deviceId === deviceId && p.pluginId === pluginId));
    if (next.length === items.length) return false;
    writeAll(next);
    return true;
  },
};
