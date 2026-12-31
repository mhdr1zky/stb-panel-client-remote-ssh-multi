import type {
  AlertConfig,
  BackupConfig,
  BackupRunEntry,
  BatchCommandResult,
  CleanupAction,
  CronJobItem,
  DatabaseItem,
  DatabaseUserItem,
  DeployHistoryEntry,
  DeploymentItem,
  DeploymentPayload,
  DeviceFormPayload,
  DeviceProfile,
  DockerAction,
  DockerContainerItem,
  DockerImageItem,
  FileEntry,
  FleetSummaryItem,
  GitCommitInfo,
  MigrationMode,
  NetworkInsights,
  NginxSiteSummary,
  OpenPortItem,
  PluginItem,
  PowerAction,
  ProcessItem,
  ServiceAction,
  ServiceItem,
  StackMode,
  StorageAnalysis,
  StorageDisksResponse,
  SystemMetrics,
  TestConnectionResponse,
  WebCasaOsConfig,
  WebCasaOsLiveProbe,
  WebRootCandidate,
} from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  listDevices: () => request<DeviceProfile[]>('/api/devices'),
  createDevice: (payload: DeviceFormPayload) =>
    request<DeviceProfile>('/api/devices', { method: 'POST', body: JSON.stringify(payload) }),
  updateDevice: (id: string, payload: Partial<DeviceFormPayload>) =>
    request<DeviceProfile>(`/api/devices/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteDevice: (id: string) =>
    request<{ ok: true }>(`/api/devices/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  testConnection: (payload: DeviceFormPayload) =>
    request<TestConnectionResponse>('/api/devices/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  connectDevice: (id: string) =>
    request<{ ok: true; status: string }>(`/api/devices/${encodeURIComponent(id)}/connect`, {
      method: 'POST',
    }),
  disconnectDevice: (id: string) =>
    request<{ ok: true; status: string }>(`/api/devices/${encodeURIComponent(id)}/disconnect`, {
      method: 'POST',
    }),
  updatePinnedServices: (id: string, services: string[]) =>
    request<DeviceProfile>(`/api/devices/${encodeURIComponent(id)}/pinned-services`, {
      method: 'PUT',
      body: JSON.stringify({ services }),
    }),
  getOverview: (id: string) =>
    request<SystemMetrics>(`/api/devices/${encodeURIComponent(id)}/overview`),
  setGovernor: (id: string, governor: string) =>
    request<{ ok: true; governor: string }>(`/api/devices/${encodeURIComponent(id)}/governor`, {
      method: 'POST',
      body: JSON.stringify({ governor }),
    }),
  powerAction: (id: string, action: PowerAction) =>
    request<{ ok: true; action: string; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/power`,
      { method: 'POST', body: JSON.stringify({ action }) }
    ),
  listServices: (id: string) =>
    request<ServiceItem[]>(`/api/devices/${encodeURIComponent(id)}/services`),
  serviceAction: (id: string, unit: string, action: ServiceAction) =>
    request<{ ok: true; unit: string; action: string; active: string; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/services/${encodeURIComponent(unit)}/action`,
      { method: 'POST', body: JSON.stringify({ action }) }
    ),
  getServiceLogs: (id: string, unit: string, lines = 100) =>
    request<{ unit: string; lines: number; logs: string }>(
      `/api/devices/${encodeURIComponent(id)}/services/${encodeURIComponent(unit)}/logs?lines=${lines}`
    ),
  // Nginx Websites
  listNginxSites: (id: string) =>
    request<{ nginxStatus: string; sites: NginxSiteSummary[] }>(
      `/api/devices/${encodeURIComponent(id)}/nginx/sites`
    ),
  getNginxSite: (id: string, name: string) =>
    request<{ name: string; enabled: boolean; content: string }>(
      `/api/devices/${encodeURIComponent(id)}/nginx/sites/${encodeURIComponent(name)}`
    ),
  createNginxSite: (
    id: string,
    payload: {
      name: string;
      mode: 'proxy' | 'php' | 'static';
      serverName: string;
      listenPort: number;
      rootPath?: string;
      proxyPass?: string;
      enabled?: boolean;
    }
  ) =>
    request<{ ok: true; name: string; enabled: boolean; testOutput: string }>(
      `/api/devices/${encodeURIComponent(id)}/nginx/sites`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  updateNginxSite: (id: string, name: string, content: string) =>
    request<{ ok: true; name: string; testOutput: string }>(
      `/api/devices/${encodeURIComponent(id)}/nginx/sites/${encodeURIComponent(name)}`,
      { method: 'PUT', body: JSON.stringify({ content }) }
    ),
  toggleNginxSite: (id: string, name: string, enable: boolean) =>
    request<{ ok: true; name: string; enabled: boolean }>(
      `/api/devices/${encodeURIComponent(id)}/nginx/sites/${encodeURIComponent(name)}/toggle`,
      { method: 'POST', body: JSON.stringify({ enable }) }
    ),
  deleteNginxSite: (id: string, name: string) =>
    request<{ ok: true; name: string }>(
      `/api/devices/${encodeURIComponent(id)}/nginx/sites/${encodeURIComponent(name)}`,
      { method: 'DELETE' }
    ),
  testNginx: (id: string) =>
    request<{ ok: boolean; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/nginx/test`,
      { method: 'POST' }
    ),
  reloadNginx: (id: string) =>
    request<{ ok: true; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/nginx/reload`,
      { method: 'POST' }
    ),
  getNginxLogs: (id: string, type: 'access' | 'error', site?: string, lines = 120) => {
    const qs = new URLSearchParams({ type, lines: String(lines) });
    if (site) qs.set('site', site);
    return request<{ file: string; logs: string }>(
      `/api/devices/${encodeURIComponent(id)}/nginx/logs?${qs.toString()}`
    );
  },
  // MariaDB
  listDatabases: (id: string) =>
    request<{
      serviceStatus: string;
      version: string;
      databases: DatabaseItem[];
      users: DatabaseUserItem[];
    }>(`/api/devices/${encodeURIComponent(id)}/databases`),
  createDatabase: (
    id: string,
    payload: {
      name: string;
      createUser?: boolean;
      username?: string;
      password?: string;
      userHost?: 'localhost' | '%';
    }
  ) =>
    request<{ ok: true; name: string; user: string | null }>(
      `/api/devices/${encodeURIComponent(id)}/databases`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  deleteDatabase: (id: string, dbName: string) =>
    request<{ ok: true; name: string }>(
      `/api/devices/${encodeURIComponent(id)}/databases/${encodeURIComponent(dbName)}`,
      { method: 'DELETE' }
    ),
  importDatabaseSql: (id: string, dbName: string, sql: string) =>
    request<{ ok: true; name: string; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/databases/${encodeURIComponent(dbName)}/import`,
      { method: 'POST', body: JSON.stringify({ sql }) }
    ),
  getDatabaseBackupUrl: (id: string, dbName: string) =>
    `/api/devices/${encodeURIComponent(id)}/databases/${encodeURIComponent(dbName)}/backup`,
  getPhpMyAdminStatus: (id: string) =>
    request<{
      installed: boolean;
      pmaPath: string | null;
      remoteRunning: boolean;
      localPort: number | null;
      url: string | null;
    }>(`/api/devices/${encodeURIComponent(id)}/databases/phpmyadmin/status`),
  installPhpMyAdmin: (id: string) =>
    request<{ ok: true; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/databases/phpmyadmin/install`,
      { method: 'POST' }
    ),
  openPhpMyAdmin: (id: string, dbName?: string) =>
    request<{ needsInstall?: boolean; url?: string; localPort?: number }>(
      `/api/devices/${encodeURIComponent(id)}/databases/phpmyadmin/open`,
      { method: 'POST', body: JSON.stringify(dbName ? { dbName } : {}) }
    ),
  stopPhpMyAdmin: (id: string) =>
    request<{ ok: true }>(`/api/devices/${encodeURIComponent(id)}/databases/phpmyadmin/stop`, {
      method: 'POST',
    }),
  // Network & Storage
  getNetworkInsights: (id: string) =>
    request<NetworkInsights>(`/api/devices/${encodeURIComponent(id)}/network/insights`),
  analyzeStorage: (id: string) =>
    request<StorageAnalysis>(`/api/devices/${encodeURIComponent(id)}/storage/analyze`),
  runCleanup: (id: string, action: CleanupAction) =>
    request<{ ok: boolean; action: string; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/storage/cleanup`,
      { method: 'POST', body: JSON.stringify({ action }) }
    ),
  // External Storage / Disk Manager & Web Migration
  listStorageDisks: (id: string) =>
    request<StorageDisksResponse>(`/api/devices/${encodeURIComponent(id)}/storage/disks`),
  formatStorageDevice: (
    id: string,
    payload: { targetPath: string; scope: 'partition' | 'disk'; label?: string; confirmPath: string }
  ) =>
    request<{ ok: true; formattedPath: string; uuid: string; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/storage/disks/format`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  mountStorageDevice: (
    id: string,
    payload: { devicePath: string; mountPoint: string; autoMount: boolean }
  ) =>
    request<{
      ok: true;
      devicePath: string;
      mountPoint: string;
      uuid: string;
      fstype: string;
      fstabUpdated: boolean;
    }>(`/api/devices/${encodeURIComponent(id)}/storage/disks/mount`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  unmountStorageDevice: (id: string, payload: { mountPoint: string; removeFstab?: boolean }) =>
    request<{ ok: true; mountPoint: string; fstabRemoved: boolean }>(
      `/api/devices/${encodeURIComponent(id)}/storage/disks/unmount`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  toggleStorageFstab: (
    id: string,
    payload: { uuid: string; mountPoint: string; enabled: boolean }
  ) =>
    request<{ ok: true; uuid: string; mountPoint: string; enabled: boolean; entry?: string }>(
      `/api/devices/${encodeURIComponent(id)}/storage/disks/fstab`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  prepareWebStorage: (
    id: string,
    payload: { mountPoint: string; subdir?: string; createBackupsDir?: boolean }
  ) =>
    request<{ ok: true; webDir: string; backupDir: string | null }>(
      `/api/devices/${encodeURIComponent(id)}/storage/web/prepare`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  listWebRootCandidates: (id: string) =>
    request<{ candidates: WebRootCandidate[] }>(
      `/api/devices/${encodeURIComponent(id)}/storage/web/candidates`
    ),
  migrateWebStorage: (
    id: string,
    payload: {
      sourcePath: string;
      siteName?: string | null;
      targetMount: string;
      webBase?: string;
      targetSubdir?: string;
      mode: MigrationMode;
      updateOwner?: boolean;
    }
  ) =>
    request<{
      ok: true;
      mode: MigrationMode;
      sourcePath: string;
      destPath: string;
      backupPath: string;
      siteName: string | null;
      nginxReloaded: boolean;
      message: string;
    }>(`/api/devices/${encodeURIComponent(id)}/storage/web/migrate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  rollbackWebStorage: (
    id: string,
    payload: { sourcePath: string; backupPath?: string | null; siteName?: string | null }
  ) =>
    request<{ ok: true; sourcePath: string; restoredBackup: string | null; siteName: string | null }>(
      `/api/devices/${encodeURIComponent(id)}/storage/web/rollback`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  deleteWebMigrationBackup: (id: string, payload: { backupPath: string; confirmPath: string }) =>
    request<{ ok: true; deleted: string }>(
      `/api/devices/${encodeURIComponent(id)}/storage/web/backup`,
      { method: 'DELETE', body: JSON.stringify(payload) }
    ),
  // GitHub Deploy Manager
  listDeployments: (id: string) =>
    request<{ deployments: DeploymentItem[] }>(
      `/api/devices/${encodeURIComponent(id)}/deploy`
    ),
  createDeployment: (id: string, payload: DeploymentPayload) =>
    request<DeploymentItem>(`/api/devices/${encodeURIComponent(id)}/deploy`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDeployment: (id: string, depId: string, payload: Partial<DeploymentPayload>) =>
    request<DeploymentItem>(
      `/api/devices/${encodeURIComponent(id)}/deploy/${encodeURIComponent(depId)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  deleteDeployment: (id: string, depId: string) =>
    request<{ ok: true; id: string }>(
      `/api/devices/${encodeURIComponent(id)}/deploy/${encodeURIComponent(depId)}`,
      { method: 'DELETE' }
    ),
  generateDeployKey: (id: string) =>
    request<{ ok: true; keyPath: string; publicKey: string; fingerprint: string }>(
      `/api/devices/${encodeURIComponent(id)}/deploy/generate-key`,
      { method: 'POST' }
    ),
  initDeployment: (id: string, depId: string, adoptExisting = true) =>
    request<{ ok: boolean; entry: DeployHistoryEntry; deployment: DeploymentItem | null }>(
      `/api/devices/${encodeURIComponent(id)}/deploy/${encodeURIComponent(depId)}/init`,
      { method: 'POST', body: JSON.stringify({ adoptExisting }) }
    ),
  checkDeployment: (id: string, depId: string) =>
    request<{
      status: DeploymentItem['status'];
      localSha: string;
      remoteSha: string;
      commitMessage: string;
      hasUpdate: boolean;
      error?: string;
      deployment: DeploymentItem | null;
    }>(`/api/devices/${encodeURIComponent(id)}/deploy/${encodeURIComponent(depId)}/check`, {
      method: 'POST',
    }),
  runDeployment: (id: string, depId: string) =>
    request<{ ok: boolean; entry: DeployHistoryEntry; deployment: DeploymentItem | null }>(
      `/api/devices/${encodeURIComponent(id)}/deploy/${encodeURIComponent(depId)}/run`,
      { method: 'POST' }
    ),
  rollbackDeployment: (id: string, depId: string, sha?: string) =>
    request<{ ok: boolean; entry: DeployHistoryEntry; deployment: DeploymentItem | null }>(
      `/api/devices/${encodeURIComponent(id)}/deploy/${encodeURIComponent(depId)}/rollback`,
      { method: 'POST', body: JSON.stringify(sha ? { sha } : {}) }
    ),
  getDeploymentHistory: (id: string, depId: string) =>
    request<{ history: DeployHistoryEntry[]; commits: GitCommitInfo[] }>(
      `/api/devices/${encodeURIComponent(id)}/deploy/${encodeURIComponent(depId)}/history`
    ),
  // P1: Auto-Backup (USB / rclone)
  getBackupTargets: (id: string) =>
    request<{
      rcloneInstalled: boolean;
      rcloneRemotes: string[];
      mounts: Array<{ mountPoint: string; fstype: string; source: string }>;
    }>(`/api/devices/${encodeURIComponent(id)}/backups/targets`),
  listBackups: (id: string) =>
    request<{ backups: BackupConfig[] }>(`/api/devices/${encodeURIComponent(id)}/backups`),
  createBackup: (id: string, payload: Partial<BackupConfig>) =>
    request<BackupConfig>(`/api/devices/${encodeURIComponent(id)}/backups`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateBackup: (id: string, bkpId: string, payload: Partial<BackupConfig>) =>
    request<BackupConfig>(
      `/api/devices/${encodeURIComponent(id)}/backups/${encodeURIComponent(bkpId)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  deleteBackup: (id: string, bkpId: string) =>
    request<{ ok: true }>(
      `/api/devices/${encodeURIComponent(id)}/backups/${encodeURIComponent(bkpId)}`,
      { method: 'DELETE' }
    ),
  runBackupNow: (id: string, bkpId: string) =>
    request<{ ok: boolean; entry: BackupRunEntry; backup: BackupConfig | null }>(
      `/api/devices/${encodeURIComponent(id)}/backups/${encodeURIComponent(bkpId)}/run`,
      { method: 'POST' }
    ),
  // P1: Alerts & Watchdog
  getAlertConfig: (id: string) =>
    request<AlertConfig>(`/api/devices/${encodeURIComponent(id)}/alerts`),
  saveAlertConfig: (
    id: string,
    payload: Partial<AlertConfig> & {
      telegramToken?: string;
      clearTelegramToken?: boolean;
      discordWebhook?: string;
      clearDiscordWebhook?: boolean;
    }
  ) =>
    request<AlertConfig>(`/api/devices/${encodeURIComponent(id)}/alerts`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testAlertNotification: (id: string) =>
    request<{ ok: true; sentTo: string[] }>(
      `/api/devices/${encodeURIComponent(id)}/alerts/test`,
      { method: 'POST' }
    ),
  checkAlertsNow: (id: string) =>
    request<{
      tempC: number | null;
      rootPercent: number;
      varLogPercent: number | null;
      services: Array<{ unit: string; active: string }>;
      triggered: string[];
      config: AlertConfig;
    }>(`/api/devices/${encodeURIComponent(id)}/alerts/check`, { method: 'POST' }),
  // P2: Health, Process Manager & HTTPS/Tunnels
  listProcesses: (id: string, sort: 'cpu' | 'mem' = 'mem') =>
    request<{ processes: ProcessItem[] }>(
      `/api/devices/${encodeURIComponent(id)}/health/processes?sort=${sort}`
    ),
  killProcess: (id: string, pid: number, signal: 'SIGTERM' | 'SIGKILL' = 'SIGTERM') =>
    request<{ ok: true; pid: number; comm: string; signal: string }>(
      `/api/devices/${encodeURIComponent(id)}/health/processes/kill`,
      { method: 'POST', body: JSON.stringify({ pid, signal }) }
    ),
  getHealthTuning: (id: string) =>
    request<{
      varlogDisk: { sizeBytes: number; usedBytes: number; availBytes: number; usePercent: number } | null;
      varlogFiles: Array<{ sizeBytes: number; path: string }>;
      phpFpm: Record<string, string>;
      phpIni: Record<string, string>;
      mariadb: Record<string, string>;
    }>(`/api/devices/${encodeURIComponent(id)}/health/tuning`),
  truncateVarLog: (id: string, path: string) =>
    request<{ ok: true; path: string }>(
      `/api/devices/${encodeURIComponent(id)}/health/logs/truncate`,
      { method: 'POST', body: JSON.stringify({ path }) }
    ),
  getTunnelsStatus: (id: string) =>
    request<{
      tailscaleServeAvailable: boolean;
      tailscaleServeStatus: string;
      cloudflaredInstalled: boolean;
      cloudflaredStatus: string;
      enabledSites: string[];
    }>(`/api/devices/${encodeURIComponent(id)}/health/tunnels`),
  // P3: Encrypted Export / Import
  exportConfig: (passphrase: string) =>
    request<Record<string, unknown>>('/api/config/export', {
      method: 'POST',
      body: JSON.stringify({ passphrase }),
    }),
  importConfig: (passphrase: string, payload: Record<string, unknown>) =>
    request<{ ok: true; restored: string[] }>('/api/config/import', {
      method: 'POST',
      body: JSON.stringify({ passphrase, payload }),
    }),
  // SFTP Files
  listFiles: (id: string, dirPath: string) =>
    request<{ path: string; parent: string | null; entries: FileEntry[] }>(
      `/api/devices/${encodeURIComponent(id)}/files?path=${encodeURIComponent(dirPath)}`
    ),
  readFileContent: (id: string, filePath: string) =>
    request<{ path: string; sizeBytes: number; content: string }>(
      `/api/devices/${encodeURIComponent(id)}/files/content?path=${encodeURIComponent(filePath)}`
    ),
  saveFileContent: (id: string, filePath: string, content: string) =>
    request<{ ok: true; path: string }>(
      `/api/devices/${encodeURIComponent(id)}/files/content`,
      { method: 'PUT', body: JSON.stringify({ path: filePath, content }) }
    ),
  uploadFile: (id: string, dir: string, name: string, contentBase64: string) =>
    request<{ ok: true; path: string; sizeBytes: number }>(
      `/api/devices/${encodeURIComponent(id)}/files/upload`,
      { method: 'POST', body: JSON.stringify({ dir, name, contentBase64 }) }
    ),
  getFileDownloadUrl: (id: string, filePath: string) =>
    `/api/devices/${encodeURIComponent(id)}/files/download?path=${encodeURIComponent(filePath)}`,
  mkdir: (id: string, path: string) =>
    request<{ ok: true; path: string }>(
      `/api/devices/${encodeURIComponent(id)}/files/mkdir`,
      { method: 'POST', body: JSON.stringify({ path }) }
    ),
  renameFile: (id: string, oldPath: string, newPath: string) =>
    request<{ ok: true; oldPath: string; newPath: string }>(
      `/api/devices/${encodeURIComponent(id)}/files/rename`,
      { method: 'POST', body: JSON.stringify({ oldPath, newPath }) }
    ),
  chmodFile: (id: string, path: string, mode: string) =>
    request<{ ok: true; path: string; mode: string }>(
      `/api/devices/${encodeURIComponent(id)}/files/chmod`,
      { method: 'POST', body: JSON.stringify({ path, mode }) }
    ),
  deleteFile: (id: string, path: string) =>
    request<{ ok: true; path: string }>(
      `/api/devices/${encodeURIComponent(id)}/files`,
      { method: 'DELETE', body: JSON.stringify({ path }) }
    ),
  // Docker
  getDockerOverview: (id: string) =>
    request<{
      available: boolean;
      serviceStatus: string;
      version: string;
      containers: DockerContainerItem[];
      images: DockerImageItem[];
    }>(`/api/devices/${encodeURIComponent(id)}/docker`),
  dockerAction: (id: string, ref: string, action: DockerAction) =>
    request<{ ok: true; ref: string; action: string; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/docker/containers/${encodeURIComponent(ref)}/action`,
      { method: 'POST', body: JSON.stringify({ action }) }
    ),
  getDockerLogs: (id: string, ref: string, lines = 150) =>
    request<{ ref: string; lines: number; logs: string }>(
      `/api/devices/${encodeURIComponent(id)}/docker/containers/${encodeURIComponent(ref)}/logs?lines=${lines}`
    ),
  removeDockerImage: (id: string, imageId: string) =>
    request<{ ok: true; imageId: string }>(
      `/api/devices/${encodeURIComponent(id)}/docker/images/${encodeURIComponent(imageId)}`,
      { method: 'DELETE' }
    ),
  // Multi-STB Bulk & Fleet Control
  bulkCreateDevices: (devices: DeviceFormPayload[]) =>
    request<{
      created: DeviceProfile[];
      errors: Array<{ index: number; host?: string; error: string }>;
    }>('/api/devices/bulk', {
      method: 'POST',
      body: JSON.stringify({ devices }),
    }),
  getFleetSummary: () => request<FleetSummaryItem[]>('/api/fleet/summary'),
  runBatchCommand: (deviceIds: string[], command: string) =>
    request<{ command: string; results: BatchCommandResult[] }>('/api/fleet/batch-command', {
      method: 'POST',
      body: JSON.stringify({ deviceIds, command }),
    }),
  runBatchPower: (deviceIds: string[], action: PowerAction) =>
    request<{
      action: string;
      results: Array<{ deviceId: string; name: string; ok: boolean; error: string | null }>;
    }>('/api/fleet/batch-power', {
      method: 'POST',
      body: JSON.stringify({ deviceIds, action }),
    }),
  // Cron, Security & SSH Key Wizard
  listCronJobs: (id: string) =>
    request<{ jobs: CronJobItem[]; raw: string }>(
      `/api/devices/${encodeURIComponent(id)}/cron`
    ),
  addCronJob: (id: string, schedule: string, command: string) =>
    request<{ ok: true }>(`/api/devices/${encodeURIComponent(id)}/cron`, {
      method: 'POST',
      body: JSON.stringify({ schedule, command }),
    }),
  toggleCronJob: (id: string, lineIndex: number, enable: boolean) =>
    request<{ ok: true }>(`/api/devices/${encodeURIComponent(id)}/cron/toggle`, {
      method: 'POST',
      body: JSON.stringify({ lineIndex, enable }),
    }),
  deleteCronJob: (id: string, lineIndex: number) =>
    request<{ ok: true }>(`/api/devices/${encodeURIComponent(id)}/cron`, {
      method: 'DELETE',
      body: JSON.stringify({ lineIndex }),
    }),
  runCronJob: (id: string, command: string) =>
    request<{ ok: boolean; code: number; durationMs: number; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/cron/run`,
      { method: 'POST', body: JSON.stringify({ command }) }
    ),
  listOpenPorts: (id: string) =>
    request<OpenPortItem[]>(`/api/devices/${encodeURIComponent(id)}/security/ports`),
  runNetDiag: (id: string, tool: 'ping' | 'traceroute', target: string) =>
    request<{ tool: string; target: string; ok: boolean; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/security/diag`,
      { method: 'POST', body: JSON.stringify({ tool, target }) }
    ),
  setupSshKey: (id: string) =>
    request<{
      ok: true;
      latencyMs: number;
      publicKeyFingerprint: string;
      publicKey: string;
      device: DeviceProfile;
    }>(`/api/devices/${encodeURIComponent(id)}/security/setup-ssh-key`, {
      method: 'POST',
    }),
  // Plugins Manager
  listPlugins: (id: string) =>
    request<{ plugins: PluginItem[] }>(`/api/devices/${encodeURIComponent(id)}/plugins`),
  getWebCasaOsPreflight: (id: string) =>
    request<WebCasaOsLiveProbe>(
      `/api/devices/${encodeURIComponent(id)}/plugins/web-casaos/preflight`
    ),
  installPlugin: (
    id: string,
    pluginId: string,
    payload?: {
      usbMount?: string;
      casaosPort?: number;
      installDocker?: boolean;
      installCasaos?: boolean;
      configureDockerUsb?: boolean;
      adoptLegacyPath?: string;
    }
  ) =>
    request<{ ok: true; live?: WebCasaOsLiveProbe; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/plugins/${encodeURIComponent(pluginId)}/install`,
      { method: 'POST', body: JSON.stringify(payload || {}) }
    ),
  enablePlugin: (id: string, pluginId: string) =>
    request<{ ok: true }>(
      `/api/devices/${encodeURIComponent(id)}/plugins/${encodeURIComponent(pluginId)}/enable`,
      { method: 'POST' }
    ),
  disablePlugin: (id: string, pluginId: string, switchToWeb = false) =>
    request<{ ok: true; output?: string }>(
      `/api/devices/${encodeURIComponent(id)}/plugins/${encodeURIComponent(pluginId)}/disable`,
      { method: 'POST', body: JSON.stringify({ switchToWeb }) }
    ),
  deletePlugin: (
    id: string,
    pluginId: string,
    payload?: { purgeApps?: boolean; confirmText?: string }
  ) =>
    request<{ ok: true; output: string }>(
      `/api/devices/${encodeURIComponent(id)}/plugins/${encodeURIComponent(pluginId)}`,
      { method: 'DELETE', body: JSON.stringify(payload || {}) }
    ),
  switchWebCasaOsMode: (
    id: string,
    payload: { mode: StackMode; dropCache?: boolean; updateBoot?: boolean }
  ) =>
    request<{
      ok: true;
      mode: StackMode;
      live: WebCasaOsLiveProbe;
      config: WebCasaOsConfig;
      ramDeltaBytes: number;
      output: string;
    }>(`/api/devices/${encodeURIComponent(id)}/plugins/web-casaos/switch`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateWebCasaOsConfig: (
    id: string,
    payload: Partial<WebCasaOsConfig> & { applyBootDefault?: boolean }
  ) =>
    request<{
      ok: true;
      live: WebCasaOsLiveProbe | null;
      output: string;
    }>(`/api/devices/${encodeURIComponent(id)}/plugins/web-casaos/config`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};

export function buildWsUrl(params: Record<string, string | number>): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const qs = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)])
  ).toString();
  return `${protocol}//${window.location.host}/ws?${qs}`;
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : decimals)} ${sizes[i]}`;
}

export function formatRate(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  return `${formatBytes(bytesPerSec, bytesPerSec >= 1024 * 1024 ? 2 : 1)}/s`;
}

export function formatUptime(sec: number): string {
  if (!sec || sec < 0) return '-';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}
