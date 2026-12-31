import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ConnectionStatus,
  DecryptedDeviceProfile,
  DeviceCreateInput,
  DeviceUpdateInput,
  PublicDeviceProfile,
  StoredDeviceProfile,
} from '../types';
import { DATA_DIR, decryptText, encryptText } from '../utils/crypto';
import {
  assertValidHost,
  assertValidPort,
  assertValidServiceName,
  assertValidUsername,
} from '../utils/sanitize';

const DEVICES_FILE = path.join(DATA_DIR, 'devices.json');

export const DEFAULT_PINNED_SERVICES = [
  'pool-anything.service',
  'aikey-bridge.service',
  'nginx.service',
  'mariadb.service',
  'php8.2-fpm.service',
  'rclone.service',
  'smbd.service',
  'docker.service',
  'tailscaled.service',
  'vnstat.service',
];

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function readAllStored(): StoredDeviceProfile[] {
  ensureDir();
  if (!fs.existsSync(DEVICES_FILE)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(DEVICES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAllStored(devices: StoredDeviceProfile[]): void {
  ensureDir();
  const tmpFile = `${DEVICES_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(devices, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, DEVICES_FILE);
}

function toPublic(
  item: StoredDeviceProfile,
  statusFn: (id: string) => ConnectionStatus
): PublicDeviceProfile {
  return {
    id: item.id,
    name: item.name,
    host: item.host,
    port: item.port,
    username: item.username,
    authType: item.authType,
    group: item.group || '',
    notes: item.notes || '',
    pinnedServices: item.pinnedServices ?? DEFAULT_PINNED_SERVICES,
    status: statusFn(item.id),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export const deviceStore = {
  listPublic(statusFn: (id: string) => ConnectionStatus): PublicDeviceProfile[] {
    return readAllStored().map((d) => toPublic(d, statusFn));
  },

  getById(id: string): DecryptedDeviceProfile | null {
    const found = readAllStored().find((d) => d.id === id);
    if (!found) return null;
    return {
      id: found.id,
      name: found.name,
      host: found.host,
      port: found.port,
      username: found.username,
      authType: found.authType,
      secret: decryptText(found.encryptedSecret),
      passphrase: found.encryptedPassphrase ? decryptText(found.encryptedPassphrase) : undefined,
      group: found.group || '',
      notes: found.notes || '',
      pinnedServices: found.pinnedServices ?? DEFAULT_PINNED_SERVICES,
      createdAt: found.createdAt,
      updatedAt: found.updatedAt,
    };
  },

  create(
    input: DeviceCreateInput,
    statusFn: (id: string) => ConnectionStatus
  ): PublicDeviceProfile {
    const host = assertValidHost(input.host);
    const port = assertValidPort(input.port);
    const username = assertValidUsername(input.username);
    const name = (input.name || `${username}@${host}`).trim().slice(0, 80);
    if (!input.secret) {
      throw new Error(input.authType === 'password' ? 'Password SSH wajib diisi' : 'Private key SSH wajib diisi');
    }

    const pinned = Array.isArray(input.pinnedServices) && input.pinnedServices.length > 0
      ? input.pinnedServices.map(assertValidServiceName)
      : [...DEFAULT_PINNED_SERVICES];

    const now = new Date().toISOString();
    const record: StoredDeviceProfile = {
      id: crypto.randomUUID(),
      name,
      host,
      port,
      username,
      authType: input.authType === 'privateKey' ? 'privateKey' : 'password',
      encryptedSecret: encryptText(input.secret),
      encryptedPassphrase: input.passphrase ? encryptText(input.passphrase) : undefined,
      group: input.group ? input.group.trim().slice(0, 40) : '',
      notes: input.notes ? input.notes.trim().slice(0, 200) : '',
      pinnedServices: Array.from(new Set(pinned)),
      createdAt: now,
      updatedAt: now,
    };

    const all = readAllStored();
    all.push(record);
    writeAllStored(all);
    return toPublic(record, statusFn);
  },

  update(
    id: string,
    input: DeviceUpdateInput,
    statusFn: (id: string) => ConnectionStatus
  ): PublicDeviceProfile {
    const all = readAllStored();
    const idx = all.findIndex((d) => d.id === id);
    if (idx === -1) {
      throw new Error('Server tidak ditemukan');
    }
    const current = all[idx];
    const nextAuthType = input.authType
      ? input.authType === 'privateKey'
        ? 'privateKey'
        : 'password'
      : current.authType;

    const updated: StoredDeviceProfile = {
      ...current,
      name: input.name !== undefined ? input.name.trim().slice(0, 80) || current.name : current.name,
      host: input.host !== undefined ? assertValidHost(input.host) : current.host,
      port: input.port !== undefined ? assertValidPort(input.port) : current.port,
      username: input.username !== undefined ? assertValidUsername(input.username) : current.username,
      authType: nextAuthType,
      encryptedSecret:
        input.secret && input.secret.length > 0
          ? encryptText(input.secret)
          : current.encryptedSecret,
      encryptedPassphrase:
        input.passphrase !== undefined
          ? input.passphrase.length > 0
            ? encryptText(input.passphrase)
            : undefined
          : current.encryptedPassphrase,
      group: input.group !== undefined ? input.group.trim().slice(0, 40) : current.group || '',
      notes: input.notes !== undefined ? input.notes.trim().slice(0, 200) : current.notes || '',
      pinnedServices:
        input.pinnedServices !== undefined
          ? Array.from(new Set(input.pinnedServices.map(assertValidServiceName)))
          : current.pinnedServices,
      updatedAt: new Date().toISOString(),
    };

    all[idx] = updated;
    writeAllStored(all);
    return toPublic(updated, statusFn);
  },

  updatePinnedServices(
    id: string,
    services: string[],
    statusFn: (id: string) => ConnectionStatus
  ): PublicDeviceProfile {
    return this.update(id, { pinnedServices: services }, statusFn);
  },

  delete(id: string): boolean {
    const all = readAllStored();
    const filtered = all.filter((d) => d.id !== id);
    if (filtered.length === all.length) return false;
    writeAllStored(filtered);
    return true;
  },
};
