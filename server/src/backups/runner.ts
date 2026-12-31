import crypto from 'crypto';
import path from 'path';
import { sshPool } from '../ssh/sshPool';
import { type BackupRunEntry, backupStore } from '../store/backupStore';
import { shellQuote } from '../utils/sanitize';

const runningIds = new Set<string>();
let schedulerTimer: NodeJS.Timeout | null = null;
let ticking = false;

export async function runBackupJob(
  backupId: string,
  trigger: 'manual' | 'scheduled' = 'manual'
): Promise<BackupRunEntry> {
  if (runningIds.has(backupId)) {
    throw new Error('Backup ini sedang berjalan');
  }
  const cfg = backupStore.getById(backupId);
  if (!cfg) throw new Error('Konfigurasi backup tidak ditemukan');
  if (!cfg.targetLocalMount && !cfg.rcloneRemote) {
    throw new Error('Pilih minimal 1 tujuan backup: USB Eksternal (/mnt/*) atau rclone remote');
  }

  runningIds.add(backupId);
  const startMs = Date.now();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeName = cfg.name.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 24) || 'stb';
  const fileName = `stbpanel-${safeName}-${stamp}.tar.gz`;
  const workDir = `/tmp/stbpanel-bkp-${cfg.id.slice(0, 8)}-${Date.now()}`;
  const archiveTmp = `${workDir}/${fileName}`;
  const localDestDir = cfg.targetLocalMount
    ? path.posix.join(cfg.targetLocalMount, cfg.targetLocalSubdir || 'backups')
    : '';
  const localDestPath = localDestDir ? `${localDestDir}/${fileName}` : '';

  const dbDumpBlock =
    cfg.databases.length > 0
      ? cfg.databases
          .map(
            (db) =>
              `mysqldump --single-transaction --routines --triggers ${shellQuote(db)} 2>/dev/null | gzip -c > ${shellQuote(`${workDir}/db/${db}.sql.gz`)}`
          )
          .join('\n')
      : [
          `DBS=$(mysql -N -e "SHOW DATABASES;" 2>/dev/null | grep -vE '^(information_schema|performance_schema|mysql|sys)$' || true)`,
          'for db in $DBS; do',
          `  mysqldump --single-transaction --routines --triggers "$db" 2>/dev/null | gzip -c > "${workDir}/db/$db.sql.gz" || true`,
          'done',
        ].join('\n');

  const envCopyBlock = cfg.includeEnvPaths
    .map((p) => {
      const safeRel = p.replace(/^\/+/, '').replace(/\//g, '__');
      return `[ -f ${shellQuote(p)} ] && cp -a ${shellQuote(p)} ${shellQuote(`${workDir}/env/${safeRel}`)} || true`;
    })
    .join('\n');

  const scriptLines = [
    'set -e',
    `mkdir -p ${shellQuote(`${workDir}/db`)} ${shellQuote(`${workDir}/env`)}`,
    'echo "=== DUMPING DATABASES ==="',
    dbDumpBlock,
    cfg.includeNginx
      ? `if [ -d /etc/nginx ]; then cp -a /etc/nginx ${shellQuote(`${workDir}/nginx`)}; echo "NGINX_INCLUDED"; fi`
      : 'true',
    envCopyBlock || 'true',
    `tar -czf ${shellQuote(archiveTmp)} -C ${shellQuote(workDir)} db ${cfg.includeNginx ? 'nginx' : ''} env 2>&1 || tar -czf ${shellQuote(archiveTmp)} -C ${shellQuote(workDir)} db env 2>&1`,
    `SIZE=$(stat -c %s ${shellQuote(archiveTmp)} 2>/dev/null || echo 0)`,
    'echo "ARCHIVE_SIZE:$SIZE"',
  ];

  if (localDestDir) {
    scriptLines.push(
      `if ! mountpoint -q ${shellQuote(cfg.targetLocalMount!)}; then echo "ERR:Mount point ${cfg.targetLocalMount} tidak aktif"; rm -rf ${shellQuote(workDir)}; exit 12; fi`,
      `mkdir -p ${shellQuote(localDestDir)}`,
      `cp -f ${shellQuote(archiveTmp)} ${shellQuote(localDestPath)}`,
      `echo "LOCAL_SAVED:${localDestPath}"`,
      // Retention cleanup
      `ls -1t ${shellQuote(localDestDir)}/stbpanel-${safeName}-*.tar.gz 2>/dev/null | tail -n +${cfg.keepLast + 1} | xargs -r rm -f`
    );
  }

  if (cfg.rcloneRemote) {
    scriptLines.push(
      'if ! command -v rclone >/dev/null 2>&1; then echo "ERR:rclone tidak terpasang"; rm -rf ' +
        shellQuote(workDir) +
        '; exit 13; fi',
      `rclone copyto ${shellQuote(archiveTmp)} ${shellQuote(`${cfg.rcloneRemote.replace(/\/+$/, '')}/${fileName}`)} 2>&1`,
      `echo "RCLONE_SAVED:${cfg.rcloneRemote.replace(/\/+$/, '')}/${fileName}"`
    );
  }

  scriptLines.push(`rm -rf ${shellQuote(workDir)}`, 'echo "BACKUP_DONE"');

  try {
    const res = await sshPool.exec(cfg.deviceId, scriptLines.join('\n'), 180000);
    const output = `${res.stdout}\n${res.stderr}`.trim();
    const sizeBytes = Number(output.match(/ARCHIVE_SIZE:(\d+)/)?.[1] || 0);
    const ok = res.code === 0 && /BACKUP_DONE/.test(output);

    const entry: BackupRunEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      trigger,
      ok,
      durationMs: Date.now() - startMs,
      fileName,
      sizeBytes,
      localPath: localDestPath && /LOCAL_SAVED:/.test(output) ? localDestPath : undefined,
      rcloneTarget:
        cfg.rcloneRemote && /RCLONE_SAVED:/.test(output)
          ? `${cfg.rcloneRemote.replace(/\/+$/, '')}/${fileName}`
          : undefined,
      output: output.slice(0, 8000),
    };
    backupStore.recordRun(cfg.id, entry);
    return entry;
  } catch (err) {
    const entry: BackupRunEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      trigger,
      ok: false,
      durationMs: Date.now() - startMs,
      fileName,
      sizeBytes: 0,
      output: err instanceof Error ? err.message : 'Backup gagal',
    };
    backupStore.recordRun(cfg.id, entry);
    return entry;
  } finally {
    runningIds.delete(backupId);
  }
}

async function schedulerTick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const now = new Date();
    const all = backupStore.listAll();
    for (const cfg of all) {
      if (!cfg.enabled || runningIds.has(cfg.id)) continue;
      if (now.getHours() !== cfg.hour || now.getMinutes() !== cfg.minute) continue;
      if (cfg.schedule === 'weekly' && now.getDay() !== 0) continue; // Sunday
      if (cfg.lastRunAt) {
        const elapsedMin = (now.getTime() - Date.parse(cfg.lastRunAt)) / 60000;
        if (elapsedMin < 2) continue;
      }
      void runBackupJob(cfg.id, 'scheduled').catch(() => undefined);
    }
  } finally {
    ticking = false;
  }
}

export function startBackupScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void schedulerTick();
  }, 60_000);
  schedulerTimer.unref?.();
}
