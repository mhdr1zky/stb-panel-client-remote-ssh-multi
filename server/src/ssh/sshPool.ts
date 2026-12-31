import { Client, type ClientChannel, type ConnectConfig } from 'ssh2';
import type { AuthType, ConnectionStatus, DecryptedDeviceProfile } from '../types';
import { deviceStore } from '../store/deviceStore';
import { assertValidHost, assertValidPort, assertValidUsername } from '../utils/sanitize';

interface PoolEntry {
  client: Client;
  ready: boolean;
}

interface ExecResult {
  stdout: string;
  stderr: string;
  code: number;
}

export interface TestConnectionInput {
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  secret: string;
  passphrase?: string;
}

export interface TestConnectionResult {
  ok: true;
  latencyMs: number;
  hostname: string;
  os: string;
  model: string;
}

function buildConnectConfig(target: {
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  secret: string;
  passphrase?: string;
}): ConnectConfig {
  const base: ConnectConfig = {
    host: assertValidHost(target.host),
    port: assertValidPort(target.port),
    username: assertValidUsername(target.username),
    readyTimeout: 12000,
    keepaliveInterval: 10000,
    keepaliveCountMax: 3,
  };

  if (target.authType === 'privateKey') {
    base.privateKey = target.secret;
    if (target.passphrase) {
      base.passphrase = target.passphrase;
    }
  } else {
    base.password = target.secret;
  }

  return base;
}

function execOnClient(client: Client, command: string, timeoutMs = 15000): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stdout = '';
    let stderr = '';

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`SSH command timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    client.exec(command, (err, stream) => {
      if (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
        return;
      }

      stream.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
      });

      stream.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });

      stream.on('close', (code: number | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ stdout, stderr, code: code ?? 0 });
      });

      stream.on('error', (streamErr: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(streamErr);
      });
    });
  });
}

class SshPool {
  private pool = new Map<string, PoolEntry>();
  private pending = new Map<string, Promise<Client>>();

  getStatus(deviceId: string): ConnectionStatus {
    const entry = this.pool.get(deviceId);
    if (entry?.ready) return 'connected';
    if (this.pending.has(deviceId)) return 'connecting';
    return 'disconnected';
  }

  private connectDevice(profile: DecryptedDeviceProfile): Promise<Client> {
    return new Promise((resolve, reject) => {
      const client = new Client();
      let done = false;

      const cleanup = () => {
        const current = this.pool.get(profile.id);
        if (current && current.client === client) {
          this.pool.delete(profile.id);
        }
      };

      client.on('ready', () => {
        done = true;
        this.pool.set(profile.id, { client, ready: true });
        resolve(client);
      });

      client.on('error', (err) => {
        cleanup();
        if (!done) {
          done = true;
          reject(err);
        }
      });

      client.on('end', cleanup);
      client.on('close', cleanup);

      try {
        client.connect(buildConnectConfig(profile));
      } catch (err) {
        cleanup();
        if (!done) {
          done = true;
          reject(err);
        }
      }
    });
  }

  async getClient(deviceId: string): Promise<Client> {
    const existing = this.pool.get(deviceId);
    if (existing?.ready) {
      return existing.client;
    }

    const inFlight = this.pending.get(deviceId);
    if (inFlight) {
      return inFlight;
    }

    const profile = deviceStore.getById(deviceId);
    if (!profile) {
      throw new Error('Server profile tidak ditemukan');
    }

    const promise = this.connectDevice(profile).finally(() => {
      this.pending.delete(deviceId);
    });
    this.pending.set(deviceId, promise);
    return promise;
  }

  disconnect(deviceId: string): void {
    const entry = this.pool.get(deviceId);
    this.pool.delete(deviceId);
    if (entry) {
      try {
        entry.client.end();
      } catch {
        // ignore close errors
      }
    }
  }

  async exec(deviceId: string, command: string, timeoutMs = 15000): Promise<ExecResult> {
    const client = await this.getClient(deviceId);
    try {
      return await execOnClient(client, command, timeoutMs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/Not connected|Channel open failure|closed|ECONNRESET/i.test(msg)) {
        this.disconnect(deviceId);
      }
      throw err;
    }
  }

  async openShell(deviceId: string, cols = 100, rows = 30): Promise<ClientChannel> {
    const client = await this.getClient(deviceId);
    return new Promise((resolve, reject) => {
      client.shell(
        {
          term: 'xterm-256color',
          cols: Math.max(20, Math.min(300, Math.floor(cols))),
          rows: Math.max(10, Math.min(120, Math.floor(rows))),
        },
        (err, stream) => {
          if (err) return reject(err);
          resolve(stream);
        }
      );
    });
  }

  async testConnection(input: TestConnectionInput): Promise<TestConnectionResult> {
    const started = Date.now();
    const client = new Client();

    try {
      await new Promise<void>((resolve, reject) => {
        client.on('ready', () => resolve());
        client.on('error', (err) => reject(err));
        client.connect(buildConnectConfig(input));
      });

      const latencyMs = Date.now() - started;
      const probeCmd = [
        'hostname 2>/dev/null || echo unknown',
        '(grep -m1 "^PRETTY_NAME=" /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d \'"\') || uname -s',
        'tr -d "\\0" < /proc/device-tree/model 2>/dev/null || uname -m',
      ].join('; echo "---SEP---"; ');

      const res = await execOnClient(client, probeCmd, 10000);
      const parts = res.stdout.split('---SEP---').map((s) => s.trim());

      return {
        ok: true,
        latencyMs,
        hostname: parts[0] || input.host,
        os: parts[1] || 'Linux',
        model: parts[2] || 'Generic Linux',
      };
    } finally {
      try {
        client.end();
      } catch {
        // ignore
      }
    }
  }
}

export const sshPool = new SshPool();
