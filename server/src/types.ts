export type AuthType = 'password' | 'privateKey';

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected';

export type PowerAction =
  | 'drop_caches'
  | 'sync_ntp'
  | 'restart_network'
  | 'reboot'
  | 'shutdown';

export type ServiceAction =
  | 'start'
  | 'stop'
  | 'restart'
  | 'reload'
  | 'enable'
  | 'disable';

export interface StoredDeviceProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  encryptedSecret: string;
  encryptedPassphrase?: string;
  group?: string;
  notes?: string;
  pinnedServices: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DecryptedDeviceProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  secret: string;
  passphrase?: string;
  group?: string;
  notes?: string;
  pinnedServices: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicDeviceProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  group?: string;
  notes?: string;
  pinnedServices: string[];
  status: ConnectionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceCreateInput {
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  secret: string;
  passphrase?: string;
  group?: string;
  notes?: string;
  pinnedServices?: string[];
}

export interface DeviceUpdateInput {
  name?: string;
  host?: string;
  port?: number;
  username?: string;
  authType?: AuthType;
  secret?: string;
  passphrase?: string;
  group?: string;
  notes?: string;
  pinnedServices?: string[];
}

export interface ThermalZone {
  zone: string;
  type: string;
  tempC: number;
}

export interface DiskInfo {
  filesystem: string;
  mount: string;
  sizeBytes: number;
  usedBytes: number;
  availBytes: number;
  usePercent: number;
}

export interface NetworkInterfaceMetrics {
  name: string;
  state: string;
  ips: string[];
  rxBytesPerSec: number;
  txBytesPerSec: number;
  rxTotalBytes: number;
  txTotalBytes: number;
}

export interface PinnedServiceStatus {
  unit: string;
  active: string;
}

export interface SystemMetrics {
  timestamp: number;
  hostname: string;
  os: string;
  kernel: string;
  arch: string;
  model: string;
  uptimeSec: number;
  coreCount: number;
  loadAvg: [number, number, number];
  cpu: {
    totalPercent: number;
    cores: number[];
    freqMhz: number | null;
    governor: string | null;
    availableGovernors: string[];
  };
  thermal: ThermalZone[];
  memory: {
    totalBytes: number;
    usedBytes: number;
    availableBytes: number;
    cachedBytes: number;
    swapTotalBytes: number;
    swapUsedBytes: number;
  };
  disks: DiskInfo[];
  network: {
    interfaces: NetworkInterfaceMetrics[];
  };
  counts: {
    websitesEnabled: number;
    databases: number;
    dockerRunning: number;
    dockerTotal: number;
    servicesRunning: number;
  };
  pinnedServices: PinnedServiceStatus[];
}

export interface ServiceItem {
  unit: string;
  load: string;
  active: string;
  sub: string;
  description: string;
  pinned: boolean;
}

export interface StorageToolStatus {
  name: string;
  available: boolean;
  pkg: string;
  required: boolean;
}

export interface BlockPartition {
  name: string;
  path: string;
  parentPath: string;
  sizeBytes: number;
  fstype: string;
  label: string;
  uuid: string;
  mountpoints: string[];
  usedBytes: number;
  availBytes: number;
  usePercent: number;
  inFstab: boolean;
  fstabOptions: string;
  fstabMountPoint: string;
  ro: boolean;
  protected: boolean;
  protectedReason: string;
}

export interface BlockDevice {
  name: string;
  path: string;
  sizeBytes: number;
  type: string;
  tran: string;
  rm: boolean;
  hotplug: boolean;
  model: string;
  vendor: string;
  fstype: string;
  label: string;
  uuid: string;
  mountpoints: string[];
  ro: boolean;
  protected: boolean;
  protectedReason: string;
  isExternal: boolean;
  partitions: BlockPartition[];
}

export interface FstabEntry {
  source: string;
  mountPoint: string;
  fstype: string;
  options: string;
  dump: string;
  pass: string;
  raw: string;
}

export interface StorageDisksResponse {
  devices: BlockDevice[];
  tools: StorageToolStatus[];
  protectedPaths: string[];
  fstabEntries: FstabEntry[];
  mountedExternal: Array<{
    path: string;
    mountPoint: string;
    fstype: string;
    uuid: string;
    sizeBytes: number;
    usedBytes: number;
    availBytes: number;
    usePercent: number;
  }>;
  rootDisk: {
    sizeBytes: number;
    usedBytes: number;
    availBytes: number;
    usePercent: number;
  };
}

export interface WebRootCandidate {
  id: string;
  name: string;
  siteName: string | null;
  siteEnabled: boolean;
  siteMode: 'php' | 'static' | 'unknown' | 'folder';
  sourcePath: string;
  isSymlink: boolean;
  symlinkTarget: string | null;
  sizeBytes: number;
  onExternal: boolean;
  backupPaths: string[];
  hasNginxBackup: boolean;
}

export type GitAuthMode = 'none' | 'pat' | 'ssh_key';
export type DeployStatus = 'uninitialized' | 'synced' | 'update_available' | 'deploying' | 'failed';

export interface DeployHistoryEntry {
  id: string;
  timestamp: string;
  trigger: 'manual' | 'auto' | 'rollback' | 'init';
  prevSha: string;
  newSha: string;
  commitMessage: string;
  ok: boolean;
  durationMs: number;
  output: string;
}

export interface StoredDeployment {
  id: string;
  deviceId: string;
  name: string;
  siteName?: string;
  repoUrl: string;
  branch: string;
  targetPath: string;
  authMode: GitAuthMode;
  encryptedToken?: string;
  deployKeyPath?: string;
  chownUser?: string;
  preservePaths: string[];
  postDeployCommands: string[];
  autoCheckEnabled: boolean;
  autoCheckIntervalSec: number;
  autoDeploy: boolean;
  lastCheckedAt?: string;
  lastDeployedAt?: string;
  lastLocalSha?: string;
  lastRemoteSha?: string;
  lastCommitMsg?: string;
  lastError?: string;
  status: DeployStatus;
  history: DeployHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicDeployment {
  id: string;
  deviceId: string;
  name: string;
  siteName?: string;
  repoUrl: string;
  branch: string;
  targetPath: string;
  authMode: GitAuthMode;
  hasToken: boolean;
  deployKeyPath?: string;
  chownUser?: string;
  preservePaths: string[];
  postDeployCommands: string[];
  autoCheckEnabled: boolean;
  autoCheckIntervalSec: number;
  autoDeploy: boolean;
  lastCheckedAt?: string;
  lastDeployedAt?: string;
  lastLocalSha?: string;
  lastRemoteSha?: string;
  lastCommitMsg?: string;
  lastError?: string;
  status: DeployStatus;
  historyCount: number;
  latestHistory: DeployHistoryEntry | null;
  createdAt: string;
  updatedAt: string;
}

export interface GitCommitInfo {
  sha: string;
  shortSha: string;
  author: string;
  date: string;
  subject: string;
}
