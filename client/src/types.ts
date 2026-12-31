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

export type NavTab =
  | 'fleet'
  | 'home'
  | 'websites'
  | 'deploy'
  | 'databases'
  | 'backups'
  | 'health'
  | 'files'
  | 'docker'
  | 'plugins'
  | 'services'
  | 'network'
  | 'storage'
  | 'cron'
  | 'terminal'
  | 'settings';

export interface DeviceProfile {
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

export interface DeviceFormPayload {
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  secret?: string;
  passphrase?: string;
  group?: string;
  notes?: string;
  deviceId?: string;
}

export interface TestConnectionResponse {
  ok: true;
  latencyMs: number;
  hostname: string;
  os: string;
  model: string;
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
  pinnedServices: Array<{ unit: string; active: string }>;
}

export interface ServiceItem {
  unit: string;
  load: string;
  active: string;
  sub: string;
  description: string;
  pinned: boolean;
}

export interface MetricHistoryPoint {
  time: string;
  cpu: number;
  temp: number;
  ram: number;
  netByIface: Record<string, { rxKB: number; txKB: number }>;
}

export interface NginxSiteSummary {
  name: string;
  enabled: boolean;
  hasBackup: boolean;
  serverNames: string[];
  listenPorts: string[];
  mode: 'proxy' | 'php' | 'static' | 'unknown';
  target: string;
  publicUrl?: string | null;
  sizeBytes: number;
  modifiedAt: string;
}

export interface DatabaseItem {
  name: string;
  tables: number;
  sizeMb: number;
  isSystem: boolean;
}

export interface DatabaseUserItem {
  user: string;
  host: string;
}

export interface TailscalePeer {
  id: string;
  hostName: string;
  dnsName: string;
  os: string;
  ips: string[];
  online: boolean;
  active: boolean;
  relay: string;
  curAddr: string;
  rxBytes: number;
  txBytes: number;
}

export interface TailscaleStatus {
  version: string;
  backendState: string;
  ips: string[];
  self: {
    hostName: string;
    dnsName: string;
    os: string;
    online: boolean;
  } | null;
  peers: TailscalePeer[];
}

export interface VnstatTrafficEntry {
  date: { year: number; month?: number; day?: number };
  rx: number;
  tx: number;
}

export interface VnstatInterface {
  name: string;
  traffic: {
    total: { rx: number; tx: number };
    day?: VnstatTrafficEntry[];
    month?: VnstatTrafficEntry[];
  };
}

export interface NetworkInsights {
  tailscale: TailscaleStatus | null;
  vnstat: {
    vnstatversion: string;
    interfaces: VnstatInterface[];
  } | null;
}

export interface StorageAnalysis {
  rootDisk: {
    sizeBytes: number;
    usedBytes: number;
    availBytes: number;
    usePercent: number;
  };
  topDirs: Array<{ path: string; sizeBytes: number }>;
  cleanable: {
    aptCacheBytes: number;
    journalUsage: string;
    tmpBytes: number;
  };
}

export type CleanupAction =
  | 'apt_clean'
  | 'apt_autoremove'
  | 'journal_vacuum'
  | 'docker_prune'
  | 'tmp_clean';

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  sizeBytes: number;
  mode: string;
  modifiedAt: string;
}

export interface DockerContainerItem {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  ports: string;
  cpu: string;
  memUsage: string;
  memPerc: string;
}

export interface DockerImageItem {
  id: string;
  repository: string;
  tag: string;
  size: string;
  created: string;
}

export type DockerAction = 'start' | 'stop' | 'restart' | 'remove';

export interface FleetSummaryItem {
  device: DeviceProfile;
  online: boolean;
  latencyMs: number | null;
  hostname: string;
  os: string;
  uptimeSec: number;
  load1m: number;
  ramPercent: number;
  diskPercent: number;
  tempC: number | null;
  ips: string[];
  error: string | null;
}

export interface BatchCommandResult {
  deviceId: string;
  name: string;
  host: string;
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  error: string | null;
}

export interface CronJobItem {
  lineIndex: number;
  schedule: string;
  command: string;
  enabled: boolean;
  raw: string;
}

export interface OpenPortItem {
  proto: string;
  state: string;
  localAddr: string;
  port: number;
  process: string;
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

export interface MountedExternalDisk {
  path: string;
  mountPoint: string;
  fstype: string;
  uuid: string;
  sizeBytes: number;
  usedBytes: number;
  availBytes: number;
  usePercent: number;
}

export interface StorageDisksResponse {
  devices: BlockDevice[];
  tools: StorageToolStatus[];
  protectedPaths: string[];
  fstabEntries: FstabEntry[];
  mountedExternal: MountedExternalDisk[];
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

export type MigrationMode = 'nginx_root' | 'symlink';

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

export interface DeploymentItem {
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

export interface DeploymentPayload {
  name: string;
  siteName?: string | null;
  repoUrl: string;
  branch: string;
  targetPath: string;
  authMode: GitAuthMode;
  token?: string;
  clearToken?: boolean;
  deployKeyPath?: string;
  chownUser?: string;
  preservePaths: string[];
  postDeployCommands: string[];
  autoCheckEnabled: boolean;
  autoCheckIntervalSec: number;
  autoDeploy: boolean;
}

export interface GitCommitInfo {
  sha: string;
  shortSha: string;
  author: string;
  date: string;
  subject: string;
}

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
  hour: number;
  minute: number;
  databases: string[];
  includeNginx: boolean;
  includeEnvPaths: string[];
  targetLocalMount?: string;
  targetLocalSubdir: string;
  rcloneRemote?: string;
  keepLast: number;
  lastRunAt?: string;
  lastOk?: boolean;
  history: BackupRunEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface AlertEventEntry {
  id: string;
  timestamp: string;
  deviceId: string;
  severity: 'warning' | 'critical' | 'recovery';
  kind: 'temp' | 'disk' | 'varlog' | 'service' | 'test';
  message: string;
  sentTo: string[];
}

export interface AlertConfig {
  deviceId: string;
  enabled: boolean;
  intervalSec: number;
  cooldownMin: number;
  maxTempC: number;
  maxDiskPercent: number;
  maxVarLogPercent: number;
  watchedServices: string[];
  autoRestartServices: boolean;
  hasTelegramToken: boolean;
  telegramChatId: string;
  hasDiscordWebhook: boolean;
  events: AlertEventEntry[];
  updatedAt: string;
}

export interface ProcessItem {
  pid: number;
  ppid: number;
  user: string;
  cpuPercent: number;
  memPercent: number;
  rssKb: number;
  comm: string;
  args: string;
  protected: boolean;
}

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

export interface WebCasaOsLiveProbe {
  os: string;
  arch: string;
  memTotalBytes: number;
  memAvailBytes: number;
  rootDisk: {
    sizeBytes: number;
    usedBytes: number;
    availBytes: number;
    usePercent: number;
  };
  usbMounts: Array<{
    mount: string;
    sizeBytes: number;
    usedBytes: number;
    availBytes: number;
    usePercent: number;
  }>;
  helperInstalled: boolean;
  switchPanelPath?: string | null;
  switchPanelKind?: 'none' | 'legacy' | 'plugin';
  cliBackupExists?: boolean;
  dockerInstalled: boolean;
  casaosInstalled: boolean;
  nginxInstalled: boolean;
  mariadbInstalled: boolean;
  phpFpmUnit: string;
  services: {
    nginx: string;
    mariadb: string;
    docker: string;
    casaos: string;
  };
  casaosPort: number | null;
  dockerDataRoot: string | null;
  runningContainers: string[];
  legacyScripts: string[];
  casaosUnits: string[];
  busyPorts: Array<{ port: number; address: string; process: string }>;
  warnings: string[];
  activeMode: 'web' | 'casaos' | 'hybrid' | 'idle';
}

export interface PluginItem {
  id: string;
  name: string;
  shortName: string;
  version: string;
  category: 'stack' | 'network' | 'storage' | 'system';
  description: string;
  requirements: string[];
  comingSoon?: boolean;
  installed: boolean;
  enabled: boolean;
  status: 'not_installed' | 'disabled' | 'active' | 'coming_soon';
  installedAt: string | null;
  updatedAt: string | null;
  config: WebCasaOsConfig | Record<string, unknown>;
  live: WebCasaOsLiveProbe | null;
  probeError: string | null;
}
