import type { PowerAction, ServiceAction } from '../types';

const SERVICE_NAME_RE = /^[a-zA-Z0-9@_.:-]+$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]+$/;
const ALLOWED_GOVERNORS = new Set([
  'ondemand',
  'performance',
  'schedutil',
  'powersave',
  'conservative',
]);
const ALLOWED_SERVICE_ACTIONS = new Set<ServiceAction>([
  'start',
  'stop',
  'restart',
  'reload',
  'enable',
  'disable',
]);
const ALLOWED_POWER_ACTIONS = new Set<PowerAction>([
  'drop_caches',
  'sync_ntp',
  'restart_network',
  'reboot',
  'shutdown',
]);

export function assertValidServiceName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 128 || !SERVICE_NAME_RE.test(trimmed)) {
    throw new Error(`Invalid systemd unit name: ${name}`);
  }
  return trimmed;
}

export function assertValidGovernor(gov: string): string {
  const trimmed = gov.trim();
  if (!ALLOWED_GOVERNORS.has(trimmed)) {
    throw new Error(`Unsupported CPU governor: ${gov}`);
  }
  return trimmed;
}

export function assertValidHost(host: string): string {
  const trimmed = host.trim();
  if (!trimmed || trimmed.length > 253 || /[\s\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error('Host tidak valid');
  }
  return trimmed;
}

export function assertValidUsername(username: string): string {
  const trimmed = username.trim();
  if (!trimmed || trimmed.length > 64 || !USERNAME_RE.test(trimmed)) {
    throw new Error('Username SSH tidak valid');
  }
  return trimmed;
}

export function assertValidPort(port: number): number {
  const num = Number(port);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    throw new Error('Port SSH harus antara 1 sampai 65535');
  }
  return num;
}

export function assertValidServiceAction(action: string): ServiceAction {
  if (!ALLOWED_SERVICE_ACTIONS.has(action as ServiceAction)) {
    throw new Error(`Aksi service tidak valid: ${action}`);
  }
  return action as ServiceAction;
}

export function assertValidPowerAction(action: string): PowerAction {
  if (!ALLOWED_POWER_ACTIONS.has(action as PowerAction)) {
    throw new Error(`Aksi power tidak valid: ${action}`);
  }
  return action as PowerAction;
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

const SITE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const DB_NAME_RE = /^[a-zA-Z0-9_]{1,64}$/;
const CLEANUP_ACTIONS = new Set([
  'apt_clean',
  'apt_autoremove',
  'journal_vacuum',
  'docker_prune',
  'tmp_clean',
]);

export function assertValidSiteName(name: string): string {
  const trimmed = name.trim();
  if (!SITE_NAME_RE.test(trimmed) || trimmed.includes('..') || trimmed.endsWith('.bak')) {
    throw new Error(`Nama site tidak valid: ${name}`);
  }
  return trimmed;
}

export function assertValidDbName(name: string): string {
  const trimmed = name.trim();
  if (!DB_NAME_RE.test(trimmed)) {
    throw new Error(`Nama database/user tidak valid (hanya huruf, angka, underscore): ${name}`);
  }
  return trimmed;
}

export function assertValidCleanupAction(action: string): string {
  const trimmed = action.trim();
  if (!CLEANUP_ACTIONS.has(trimmed)) {
    throw new Error(`Aksi cleanup tidak valid: ${action}`);
  }
  return trimmed;
}

export function assertSafeUnixPath(p: string): string {
  const trimmed = p.trim();
  if (!trimmed.startsWith('/') || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error(`Path tidak valid: ${p}`);
  }
  return trimmed;
}

const DOCKER_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/;
const CHMOD_RE = /^[0-7]{3,4}$/;
const DOCKER_ACTIONS = new Set(['start', 'stop', 'restart', 'remove']);

export function assertValidDockerRef(ref: string): string {
  const trimmed = ref.trim();
  if (!DOCKER_ID_RE.test(trimmed)) {
    throw new Error(`ID/nama Docker tidak valid: ${ref}`);
  }
  return trimmed;
}

export function assertValidDockerAction(action: string): string {
  const trimmed = action.trim();
  if (!DOCKER_ACTIONS.has(trimmed)) {
    throw new Error(`Aksi Docker tidak valid: ${action}`);
  }
  return trimmed;
}

export function assertValidChmodMode(mode: string): string {
  const trimmed = mode.trim();
  if (!CHMOD_RE.test(trimmed)) {
    throw new Error(`Mode chmod tidak valid (contoh: 644 atau 755): ${mode}`);
  }
  return trimmed;
}

const BLOCK_DEV_RE = /^\/dev\/(sd[a-z][0-9]*|nvme[0-9]+n[0-9]+(p[0-9]+)?)$/;
const FORBIDDEN_DEV_RE = /\/dev\/(mmcblk|zram|loop|mtdblock|ram|nbd)/;
const MOUNT_POINT_RE = /^\/mnt\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,47})$/;
const FS_LABEL_RE = /^[a-zA-Z0-9_-]{1,16}$/;
const SUBDIR_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const UUID_RE = /^[a-zA-Z0-9-]{4,64}$/;
const MIGRATION_MODES = new Set(['nginx_root', 'symlink']);

export function assertValidBlockDevice(devicePath: string): string {
  const trimmed = devicePath.trim();
  if (FORBIDDEN_DEV_RE.test(trimmed)) {
    throw new Error(`Perangkat sistem internal tidak boleh dimodifikasi: ${trimmed}`);
  }
  if (!BLOCK_DEV_RE.test(trimmed)) {
    throw new Error(`Path block device tidak valid atau tidak didukung: ${trimmed}`);
  }
  return trimmed;
}

export function assertValidMountPoint(mountPoint: string): string {
  const trimmed = mountPoint.trim().replace(/\/+$/, '');
  if (!MOUNT_POINT_RE.test(trimmed) || trimmed.includes('..')) {
    throw new Error(`Mount point harus berformat /mnt/<nama> (huruf, angka, -, _): ${mountPoint}`);
  }
  return trimmed;
}

export function assertValidFsLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return '';
  if (!FS_LABEL_RE.test(trimmed)) {
    throw new Error('Label volume hanya boleh huruf, angka, tanda - atau _ (maks 16 karakter)');
  }
  return trimmed;
}

export function assertValidStorageSubdir(subdir: string): string {
  const trimmed = subdir.trim();
  if (!SUBDIR_RE.test(trimmed) || trimmed.includes('..')) {
    throw new Error(`Nama folder tidak valid: ${subdir}`);
  }
  return trimmed;
}

export function assertValidUuid(uuid: string): string {
  const trimmed = uuid.trim();
  if (!UUID_RE.test(trimmed)) {
    throw new Error(`UUID partisi tidak valid: ${uuid}`);
  }
  return trimmed;
}

export function assertValidMigrationMode(mode: string): 'nginx_root' | 'symlink' {
  const trimmed = mode.trim();
  if (!MIGRATION_MODES.has(trimmed)) {
    throw new Error(`Mode migrasi tidak valid: ${mode}`);
  }
  return trimmed as 'nginx_root' | 'symlink';
}

const PROTECTED_SYSTEM_PATHS = new Set([
  '/',
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/home',
  '/lib',
  '/lib64',
  '/media',
  '/mnt',
  '/opt',
  '/proc',
  '/root',
  '/run',
  '/sbin',
  '/srv',
  '/sys',
  '/tmp',
  '/usr',
  '/var',
  '/var/lib',
  '/var/log',
  '/var/www',
]);

export function assertSafeWebSourcePath(p: string): string {
  const normalized = assertSafeUnixPath(p).replace(/\/+$/, '') || '/';
  if (normalized.includes('/../') || normalized.endsWith('/..')) {
    throw new Error(`Path tidak valid: ${p}`);
  }
  if (PROTECTED_SYSTEM_PATHS.has(normalized)) {
    throw new Error(`Path sistem terproteksi tidak boleh dimigrasi/dihapus: ${normalized}`);
  }
  return normalized;
}

const GIT_HTTPS_RE = /^https:\/\/[a-zA-Z0-9.-]+(?::\d{1,5})?\/[a-zA-Z0-9._-]+\/[a-zA-Z0-9._/-]+(?:\.git)?$/;
const GIT_SSH_RE = /^git@[a-zA-Z0-9.-]+:[a-zA-Z0-9._-]+\/[a-zA-Z0-9._/-]+(?:\.git)?$/;
const GIT_BRANCH_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/;
const GIT_SHA_RE = /^[a-fA-F0-9]{7,40}$/;
const CHOWN_RE = /^[a-zA-Z_][a-zA-Z0-9_-]{0,31}(?::[a-zA-Z_][a-zA-Z0-9_-]{0,31})?$/;
const RELATIVE_SAFE_PATH_RE = /^[a-zA-Z0-9._-][a-zA-Z0-9._/-]{0,127}$/;

export function assertValidGitRepoUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed.includes('..') || /[\s\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error('URL repo Git tidak valid');
  }
  // Never allow embedded credentials in URL (token must be stored encrypted separately)
  if (/^https:\/\/[^/]+@/.test(trimmed)) {
    throw new Error('Jangan masukkan token/username di dalam URL repo. Gunakan kolom Token GitHub (PAT).');
  }
  if (!GIT_HTTPS_RE.test(trimmed) && !GIT_SSH_RE.test(trimmed)) {
    throw new Error(
      'URL repo harus berformat https://github.com/user/repo.git atau git@github.com:user/repo.git'
    );
  }
  return trimmed;
}

export function assertValidGitBranch(branch: string): string {
  const trimmed = branch.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.endsWith('/') || !GIT_BRANCH_RE.test(trimmed)) {
    throw new Error(`Nama branch tidak valid: ${branch}`);
  }
  return trimmed;
}

export function assertValidGitSha(sha: string): string {
  const trimmed = sha.trim();
  if (!GIT_SHA_RE.test(trimmed)) {
    throw new Error(`Commit SHA tidak valid: ${sha}`);
  }
  return trimmed;
}

export function assertValidChownUser(owner: string): string {
  const trimmed = owner.trim();
  if (!trimmed) return '';
  if (!CHOWN_RE.test(trimmed)) {
    throw new Error(`Format chown user:group tidak valid: ${owner}`);
  }
  return trimmed;
}

export function assertValidPreservePath(p: string): string {
  const trimmed = p.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  if (!trimmed || trimmed.includes('..') || !RELATIVE_SAFE_PATH_RE.test(trimmed)) {
    throw new Error(`Path preserve tidak valid (harus relatif, contoh: .env atau uploads): ${p}`);
  }
  return trimmed;
}

export function redactSecrets(text: string, secrets: Array<string | undefined>): string {
  let out = text;
  for (const s of secrets) {
    if (!s || s.length < 4) continue;
    out = out.split(s).join('***');
    const b64 = Buffer.from(`x-access-token:${s}`).toString('base64');
    out = out.split(b64).join('***');
  }
  return out;
}
