import path from 'path';
import { Router } from 'express';
import { sshPool } from '../ssh/sshPool';
import type {
  BlockDevice,
  BlockPartition,
  FstabEntry,
  StorageDisksResponse,
  StorageToolStatus,
  WebRootCandidate,
} from '../types';
import {
  assertSafeUnixPath,
  assertSafeWebSourcePath,
  assertValidBlockDevice,
  assertValidFsLabel,
  assertValidMigrationMode,
  assertValidMountPoint,
  assertValidSiteName,
  assertValidStorageSubdir,
  assertValidUuid,
  shellQuote,
} from '../utils/sanitize';

const router = Router();

const INTERNAL_NAME_RE = /^(mmcblk|zram|loop|mtdblock|ram|nbd)/;
const SYSTEM_MOUNT_PREFIXES = ['/boot', '/var', '/usr', '/etc', '/home', '/root'];

const STORAGE_TOOLS: Array<{ name: string; pkg: string; required: boolean }> = [
  { name: 'lsblk', pkg: 'util-linux', required: true },
  { name: 'blkid', pkg: 'util-linux', required: true },
  { name: 'findmnt', pkg: 'util-linux', required: true },
  { name: 'mkfs.ext4', pkg: 'e2fsprogs', required: true },
  { name: 'sfdisk', pkg: 'fdisk', required: false },
  { name: 'parted', pkg: 'parted', required: false },
  { name: 'rsync', pkg: 'rsync', required: false },
  { name: 'fuser', pkg: 'psmisc', required: false },
];

function isSystemMount(mp: string): boolean {
  const clean = mp.trim();
  if (!clean) return false;
  if (clean === '/' || clean === '[SWAP]' || clean === 'swap') return true;
  return SYSTEM_MOUNT_PREFIXES.some((p) => clean === p || clean.startsWith(`${p}/`));
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 'true';
}

function extractMountpoints(node: any): string[] {
  const set = new Set<string>();
  if (Array.isArray(node?.mountpoints)) {
    for (const m of node.mountpoints) {
      if (typeof m === 'string' && m.trim()) set.add(m.trim());
    }
  }
  if (typeof node?.mountpoint === 'string' && node.mountpoint.trim()) {
    set.add(node.mountpoint.trim());
  }
  return Array.from(set);
}

function parseFstab(raw: string): FstabEntry[] {
  const entries: FstabEntry[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 4) continue;
    entries.push({
      source: parts[0],
      mountPoint: parts[1],
      fstype: parts[2],
      options: parts[3],
      dump: parts[4] || '0',
      pass: parts[5] || '0',
      raw: line,
    });
  }
  return entries;
}

function normalizeSourceName(source: string): string {
  // Strip subvolume/brackets like /dev/mmcblk0p2[/var]
  return source.trim().replace(/\[.*\]$/, '');
}

async function inspectStorage(deviceId: string): Promise<StorageDisksResponse> {
  const toolChecks = STORAGE_TOOLS.map(
    (t) => `command -v ${t.name} >/dev/null 2>&1 && echo "${t.name}|1" || echo "${t.name}|0"`
  ).join('\n');

  const cmd = [
    'echo "===LSBLK==="',
    'lsblk -J -b -o NAME,KNAME,PATH,TYPE,SIZE,FSTYPE,LABEL,UUID,MOUNTPOINT,MOUNTPOINTS,TRAN,RM,HOTPLUG,MODEL,VENDOR,RO,PKNAME 2>/dev/null || lsblk -J -b -o NAME,KNAME,PATH,TYPE,SIZE,FSTYPE,LABEL,UUID,MOUNTPOINT,TRAN,RM,HOTPLUG,MODEL,VENDOR,RO,PKNAME 2>/dev/null || echo \'{"blockdevices":[]}\'',
    'echo ""',
    'echo "===FINDMNT_SYS==="',
    'findmnt -n -o SOURCE / 2>/dev/null || true',
    'findmnt -n -o SOURCE /boot 2>/dev/null || true',
    'findmnt -n -o SOURCE /boot/efi 2>/dev/null || true',
    'echo "===DF==="',
    'df -P -B1 2>/dev/null | tail -n +2 || true',
    'echo "===FSTAB==="',
    'cat /etc/fstab 2>/dev/null || true',
    'echo "===TOOLS==="',
    toolChecks,
  ].join('\n');

  const result = await sshPool.exec(deviceId, cmd, 15000);

  const lsblkMatch = result.stdout.match(/===LSBLK===\n([\s\S]*?)===FINDMNT_SYS===/);
  const sysMatch = result.stdout.match(/===FINDMNT_SYS===\n([\s\S]*?)===DF===/);
  const dfMatch = result.stdout.match(/===DF===\n([\s\S]*?)===FSTAB===/);
  const fstabMatch = result.stdout.match(/===FSTAB===\n([\s\S]*?)===TOOLS===/);
  const toolsMatch = result.stdout.match(/===TOOLS===\n([\s\S]*)$/);

  const protectedSources = new Set<string>(
    (sysMatch?.[1] || '')
      .split(/\r?\n/)
      .map(normalizeSourceName)
      .filter(Boolean)
  );

  const dfByMount = new Map<
    string,
    { sizeBytes: number; usedBytes: number; availBytes: number; usePercent: number }
  >();
  for (const line of (dfMatch?.[1] || '').split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p.length < 6) continue;
    const sizeBytes = Number(p[1]) || 0;
    const usedBytes = Number(p[2]) || 0;
    const availBytes = Number(p[3]) || 0;
    const mount = p.slice(5).join(' ');
    dfByMount.set(mount, {
      sizeBytes,
      usedBytes,
      availBytes,
      usePercent: sizeBytes > 0 ? Math.round((usedBytes / sizeBytes) * 1000) / 10 : 0,
    });
  }

  const rootDisk = dfByMount.get('/') || {
    sizeBytes: 0,
    usedBytes: 0,
    availBytes: 0,
    usePercent: 0,
  };

  const fstabEntries = parseFstab(fstabMatch?.[1] || '');
  const fstabByUuid = new Map<string, FstabEntry>();
  const fstabBySource = new Map<string, FstabEntry>();
  for (const entry of fstabEntries) {
    if (entry.source.startsWith('UUID=')) {
      fstabByUuid.set(entry.source.slice(5).trim(), entry);
    } else {
      fstabBySource.set(entry.source, entry);
    }
  }

  const toolMap = new Map<string, boolean>();
  for (const line of (toolsMatch?.[1] || '').split(/\r?\n/)) {
    const [name, flag] = line.trim().split('|');
    if (name) toolMap.set(name, flag === '1');
  }
  const tools: StorageToolStatus[] = STORAGE_TOOLS.map((t) => ({
    ...t,
    available: toolMap.get(t.name) === true,
  }));

  let rawDevices: any[] = [];
  try {
    const parsed = JSON.parse((lsblkMatch?.[1] || '{"blockdevices":[]}').trim());
    if (Array.isArray(parsed?.blockdevices)) {
      rawDevices = parsed.blockdevices;
    }
  } catch {
    rawDevices = [];
  }

  const protectedPathsSet = new Set<string>();
  const devices: BlockDevice[] = [];
  const mountedExternal: StorageDisksResponse['mountedExternal'] = [];

  for (const d of rawDevices) {
    const type = String(d?.type || '');
    if (type !== 'disk') continue;

    const name = String(d?.name || '');
    const devPath = String(d?.path || `/dev/${name}`);
    const tran = String(d?.tran || '').toLowerCase();
    const rm = toBool(d?.rm);
    const hotplug = toBool(d?.hotplug);
    const isInternalName = INTERNAL_NAME_RE.test(name);
    const diskMounts = extractMountpoints(d);
    const rawChildren: any[] = Array.isArray(d?.children) ? d.children : [];

    // Check if disk or any child backs a system mount
    let sysReason = '';
    if (isInternalName) {
      sysReason = `Perangkat internal sistem (${name})`;
    } else if (protectedSources.has(devPath)) {
      sysReason = 'Digunakan oleh partisi root/boot sistem';
    } else if (diskMounts.some(isSystemMount)) {
      sysReason = 'Memiliki mount point sistem';
    }

    const childHasSys = rawChildren.some((c) => {
      const cPath = String(c?.path || `/dev/${c?.name || ''}`);
      const cMounts = extractMountpoints(c);
      return protectedSources.has(cPath) || cMounts.some(isSystemMount);
    });
    if (!sysReason && childHasSys) {
      sysReason = 'Berisi partisi sistem (/, /boot, atau swap)';
    }

    const isExternal = !isInternalName && (tran === 'usb' || rm || hotplug);
    if (!sysReason && !isExternal) {
      sysReason = 'Bukan perangkat USB/removable';
    }

    const diskProtected = Boolean(sysReason);
    if (diskProtected) protectedPathsSet.add(devPath);

    const partitions: BlockPartition[] = rawChildren
      .filter((c) => c?.type === 'part')
      .map((c) => {
        const cName = String(c?.name || '');
        const cPath = String(c?.path || `/dev/${cName}`);
        const cMounts = extractMountpoints(c);
        const cUuid = String(c?.uuid || '').trim();
        const cFstab =
          (cUuid ? fstabByUuid.get(cUuid) : undefined) || fstabBySource.get(cPath);

        let partReason = '';
        if (diskProtected) {
          partReason = sysReason || 'Disk induk terproteksi';
        } else if (protectedSources.has(cPath) || cMounts.some(isSystemMount)) {
          partReason = 'Partisi sistem aktif';
        }
        const partProtected = Boolean(partReason);
        if (partProtected) protectedPathsSet.add(cPath);

        const primaryMount = cMounts[0];
        const dfInfo = primaryMount ? dfByMount.get(primaryMount) : undefined;
        const sizeBytes = Number(c?.size) || 0;

        const partObj: BlockPartition = {
          name: cName,
          path: cPath,
          parentPath: devPath,
          sizeBytes,
          fstype: String(c?.fstype || ''),
          label: String(c?.label || ''),
          uuid: cUuid,
          mountpoints: cMounts,
          usedBytes: dfInfo?.usedBytes || 0,
          availBytes: dfInfo?.availBytes || 0,
          usePercent: dfInfo?.usePercent || 0,
          inFstab: Boolean(cFstab),
          fstabOptions: cFstab?.options || '',
          fstabMountPoint: cFstab?.mountPoint || '',
          ro: toBool(c?.ro),
          protected: partProtected,
          protectedReason: partReason,
        };

        if (!partProtected && primaryMount && primaryMount.startsWith('/mnt/')) {
          mountedExternal.push({
            path: cPath,
            mountPoint: primaryMount,
            fstype: partObj.fstype,
            uuid: cUuid,
            sizeBytes: dfInfo?.sizeBytes || sizeBytes,
            usedBytes: dfInfo?.usedBytes || 0,
            availBytes: dfInfo?.availBytes || 0,
            usePercent: dfInfo?.usePercent || 0,
          });
        }
        return partObj;
      });

    // Also include whole-disk filesystems (e.g. USB formatted without partition table)
    if (!diskProtected && diskMounts.length > 0 && partitions.length === 0) {
      const mp = diskMounts[0];
      if (mp.startsWith('/mnt/')) {
        const dfInfo = dfByMount.get(mp);
        mountedExternal.push({
          path: devPath,
          mountPoint: mp,
          fstype: String(d?.fstype || ''),
          uuid: String(d?.uuid || '').trim(),
          sizeBytes: dfInfo?.sizeBytes || Number(d?.size) || 0,
          usedBytes: dfInfo?.usedBytes || 0,
          availBytes: dfInfo?.availBytes || 0,
          usePercent: dfInfo?.usePercent || 0,
        });
      }
    }

    devices.push({
      name,
      path: devPath,
      sizeBytes: Number(d?.size) || 0,
      type,
      tran,
      rm,
      hotplug,
      model: String(d?.model || '').trim(),
      vendor: String(d?.vendor || '').trim(),
      fstype: String(d?.fstype || ''),
      label: String(d?.label || ''),
      uuid: String(d?.uuid || '').trim(),
      mountpoints: diskMounts,
      ro: toBool(d?.ro),
      protected: diskProtected,
      protectedReason: sysReason,
      isExternal,
      partitions,
    });
  }

  return {
    devices,
    tools,
    protectedPaths: Array.from(protectedPathsSet),
    fstabEntries,
    mountedExternal,
    rootDisk,
  };
}

function findDeviceTarget(
  info: StorageDisksResponse,
  targetPath: string
): {
  kind: 'disk' | 'partition';
  disk: BlockDevice;
  partition?: BlockPartition;
  protected: boolean;
  protectedReason: string;
} | null {
  for (const disk of info.devices) {
    if (disk.path === targetPath) {
      return {
        kind: 'disk',
        disk,
        protected: disk.protected,
        protectedReason: disk.protectedReason,
      };
    }
    for (const part of disk.partitions) {
      if (part.path === targetPath) {
        return {
          kind: 'partition',
          disk,
          partition: part,
          protected: part.protected,
          protectedReason: part.protectedReason,
        };
      }
    }
  }
  return null;
}

async function updateFstabEntry(
  deviceId: string,
  opts: { uuid?: string; mountPoint?: string; lineToAdd?: string }
): Promise<string> {
  const readRes = await sshPool.exec(
    deviceId,
    'cat /etc/fstab 2>/dev/null || echo ""',
    10000
  );
  const currentContent = readRes.stdout;
  const lines = currentContent.split(/\r?\n/);

  const filtered = lines.filter((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return true;
    const parts = trimmed.split(/\s+/);
    if (opts.uuid && parts[0] === `UUID=${opts.uuid}`) return false;
    if (opts.mountPoint && parts[1] === opts.mountPoint) return false;
    return true;
  });

  if (opts.lineToAdd) {
    // remove trailing empty duplicate lines
    while (filtered.length > 0 && filtered[filtered.length - 1].trim() === '') {
      filtered.pop();
    }
    filtered.push(opts.lineToAdd);
  }

  const nextContent = `${filtered.join('\n').replace(/\n+$/, '')}\n`;
  const tmpPath = '/etc/fstab.stbpanel.tmp';
  const bakPath = '/etc/fstab.stbpanel.bak';

  // Write via SFTP to avoid shell escaping issues
  const client = await sshPool.getClient(deviceId);
  await new Promise<void>((resolve, reject) => {
    client.sftp((err, sftp) => {
      if (err) return reject(err);
      const stream = sftp.createWriteStream(tmpPath, { mode: 0o644 });
      stream.on('error', (sErr: Error) => {
        sftp.end();
        reject(sErr);
      });
      stream.on('close', () => {
        sftp.end();
        resolve();
      });
      stream.end(Buffer.from(nextContent, 'utf8'));
    });
  });

  const applyCmd = [
    `cp -f /etc/fstab ${bakPath}`,
    `mv -f ${tmpPath} /etc/fstab`,
    'if command -v findmnt >/dev/null 2>&1; then',
    '  if ! findmnt --verify --tab-file /etc/fstab 2>&1; then',
    `    cp -f ${bakPath} /etc/fstab`,
    '    echo "FSTAB_VERIFY_FAILED"',
    '    exit 1',
    '  fi',
    'fi',
    'echo "FSTAB_OK"',
  ].join('\n');

  const applyRes = await sshPool.exec(deviceId, applyCmd, 12000);
  if (applyRes.code !== 0) {
    throw new Error(`Validasi /etc/fstab gagal (dikembalikan ke backup): ${applyRes.stdout}${applyRes.stderr}`);
  }
  return bakPath;
}

// 1) List disks, partitions, tools, and fstab
router.get('/:id/storage/disks', async (req, res) => {
  try {
    const data = await inspectStorage(req.params.id);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat daftar disk STB' });
  }
});

// 2) Format USB partition or whole disk to ext4
router.post('/:id/storage/disks/format', async (req, res) => {
  try {
    const targetPath = assertValidBlockDevice(String(req.body?.targetPath || ''));
    const confirmPath = String(req.body?.confirmPath || '').trim();
    const scope = req.body?.scope === 'disk' ? 'disk' : 'partition';
    const label = assertValidFsLabel(String(req.body?.label || ''));

    if (confirmPath !== targetPath) {
      res.status(400).json({ error: `Konfirmasi path tidak cocok. Ketik persis: ${targetPath}` });
      return;
    }

    const info = await inspectStorage(req.params.id);
    const found = findDeviceTarget(info, targetPath);
    if (!found) {
      res.status(404).json({ error: `Perangkat ${targetPath} tidak ditemukan di STB` });
      return;
    }
    if (found.protected) {
      res.status(403).json({
        error: `Ditolak: ${targetPath} terproteksi (${found.protectedReason || 'perangkat sistem'})`,
      });
      return;
    }
    if (!found.disk.isExternal) {
      res.status(403).json({
        error: `Ditolak: ${targetPath} bukan perangkat USB/removable`,
      });
      return;
    }

    const hasMkfs = info.tools.find((t) => t.name === 'mkfs.ext4')?.available;
    if (!hasMkfs) {
      res.status(400).json({ error: 'Tool mkfs.ext4 belum terpasang di STB (apt install e2fsprogs)' });
      return;
    }

    const labelArg = label ? `-L ${shellQuote(label)}` : '';

    if (scope === 'disk') {
      if (found.kind !== 'disk') {
        res.status(400).json({ error: `Untuk scope "disk", target harus berupa disk utama (contoh: ${found.disk.path})` });
        return;
      }
      const hasParted = info.tools.find((t) => t.name === 'parted')?.available;
      const hasSfdisk = info.tools.find((t) => t.name === 'sfdisk')?.available;
      if (!hasParted && !hasSfdisk) {
        res.status(400).json({
          error: 'Diperlukan tool parted atau sfdisk untuk membuat tabel partisi baru (apt install parted)',
        });
        return;
      }

      const mountPointsToUmount = [
        ...found.disk.mountpoints,
        ...found.disk.partitions.flatMap((p) => p.mountpoints),
      ].filter((mp) => mp && !isSystemMount(mp));

      const partPath = targetPath.includes('nvme') ? `${targetPath}p1` : `${targetPath}1`;
      const partitionCmd = hasParted
        ? `parted -s ${shellQuote(targetPath)} mklabel gpt mkpart primary ext4 0% 100%`
        : `echo 'label: gpt\n, , L' | sfdisk ${shellQuote(targetPath)}`;

      const cmdLines = [
        'set -e',
        ...mountPointsToUmount.map((mp) => `umount ${shellQuote(mp)}`),
        `umount ${shellQuote(targetPath)}* 2>/dev/null || true`,
        'if command -v wipefs >/dev/null 2>&1; then',
        `  wipefs -a ${shellQuote(targetPath)} >/dev/null 2>&1 || true`,
        'fi',
        partitionCmd,
        'udevadm settle >/dev/null 2>&1 || sleep 2',
        `partprobe ${shellQuote(targetPath)} >/dev/null 2>&1 || true`,
        'sleep 1',
        `if [ ! -b ${shellQuote(partPath)} ]; then echo "PART_NOT_FOUND:${partPath}"; exit 1; fi`,
        `mkfs.ext4 -F ${labelArg} ${shellQuote(partPath)} 2>&1`,
        `NEW_UUID=$(blkid -s UUID -o value ${shellQuote(partPath)} 2>/dev/null || true)`,
        `echo "RESULT_PATH:$partPath"`,
        'echo "RESULT_UUID:$NEW_UUID"',
      ];

      const result = await sshPool.exec(req.params.id, cmdLines.join('\n'), 90000);
      if (result.code !== 0) {
        res.status(400).json({
          error: `Gagal mempartisi & memformat ${targetPath}:\n${result.stdout}\n${result.stderr}`.trim(),
        });
        return;
      }

      const uuidMatch = result.stdout.match(/RESULT_UUID:([^\r\n]*)/);
      res.json({
        ok: true,
        formattedPath: partPath,
        uuid: (uuidMatch?.[1] || '').trim(),
        output: result.stdout.trim(),
      });
      return;
    }

    // Format existing partition (or whole disk filesystem)
    const activeMounts =
      found.kind === 'partition'
        ? found.partition?.mountpoints || []
        : found.disk.mountpoints || [];

    const cmdLines = [
      'set -e',
      ...activeMounts
        .filter((mp) => mp && !isSystemMount(mp))
        .map((mp) => `umount ${shellQuote(mp)}`),
      `mkfs.ext4 -F ${labelArg} ${shellQuote(targetPath)} 2>&1`,
      `NEW_UUID=$(blkid -s UUID -o value ${shellQuote(targetPath)} 2>/dev/null || true)`,
      `echo "RESULT_PATH:${targetPath}"`,
      'echo "RESULT_UUID:$NEW_UUID"',
    ];

    const result = await sshPool.exec(req.params.id, cmdLines.join('\n'), 90000);
    if (result.code !== 0) {
      res.status(400).json({
        error: `Gagal memformat ${targetPath}:\n${result.stdout}\n${result.stderr}`.trim(),
      });
      return;
    }

    const uuidMatch = result.stdout.match(/RESULT_UUID:([^\r\n]*)/);
    res.json({
      ok: true,
      formattedPath: targetPath,
      uuid: (uuidMatch?.[1] || '').trim(),
      output: result.stdout.trim(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memformat perangkat' });
  }
});

// 3) Mount USB partition to /mnt/<name> + optional /etc/fstab (UUID + nofail)
router.post('/:id/storage/disks/mount', async (req, res) => {
  try {
    const devicePath = assertValidBlockDevice(String(req.body?.devicePath || ''));
    const mountPoint = assertValidMountPoint(String(req.body?.mountPoint || ''));
    const autoMount = Boolean(req.body?.autoMount);

    const info = await inspectStorage(req.params.id);
    const found = findDeviceTarget(info, devicePath);
    if (!found) {
      res.status(404).json({ error: `Perangkat ${devicePath} tidak ditemukan` });
      return;
    }
    if (found.protected || !found.disk.isExternal) {
      res.status(403).json({ error: `Ditolak: ${devicePath} tidak dapat di-mount dari menu ini` });
      return;
    }

    const fstype = (found.kind === 'partition' ? found.partition?.fstype : found.disk.fstype) || '';
    const uuid = (found.kind === 'partition' ? found.partition?.uuid : found.disk.uuid) || '';

    const cmd = [
      'set -e',
      `mkdir -p ${shellQuote(mountPoint)}`,
      `if mountpoint -q ${shellQuote(mountPoint)}; then`,
      `  CUR=$(findmnt -n -o SOURCE ${shellQuote(mountPoint)} || true)`,
      `  if [ "$CUR" != ${shellQuote(devicePath)} ]; then echo "MOUNT_BUSY:$CUR"; exit 2; fi`,
      'else',
      `  mount ${shellQuote(devicePath)} ${shellQuote(mountPoint)} 2>&1`,
      'fi',
      `ACTUAL_UUID=$(blkid -s UUID -o value ${shellQuote(devicePath)} 2>/dev/null || true)`,
      `ACTUAL_FS=$(blkid -s TYPE -o value ${shellQuote(devicePath)} 2>/dev/null || echo "${fstype || 'auto'}")`,
      'echo "ACTUAL_UUID:$ACTUAL_UUID"',
      'echo "ACTUAL_FS:$ACTUAL_FS"',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 15000);
    if (result.code !== 0) {
      res.status(400).json({
        error: `Gagal mount ${devicePath} ke ${mountPoint}:\n${result.stdout}\n${result.stderr}`.trim(),
      });
      return;
    }

    const resolvedUuid = (result.stdout.match(/ACTUAL_UUID:([^\r\n]*)/)?.[1] || uuid).trim();
    const resolvedFs = (result.stdout.match(/ACTUAL_FS:([^\r\n]*)/)?.[1] || fstype || 'auto').trim();

    let fstabUpdated = false;
    if (autoMount && resolvedUuid) {
      const opts =
        resolvedFs === 'ext4'
          ? 'defaults,noatime,nofail,x-systemd.device-timeout=10'
          : 'defaults,nofail,x-systemd.device-timeout=10';
      const fstabLine = `UUID=${resolvedUuid} ${mountPoint} ${resolvedFs} ${opts} 0 2`;
      await updateFstabEntry(req.params.id, {
        uuid: resolvedUuid,
        mountPoint,
        lineToAdd: fstabLine,
      });
      fstabUpdated = true;
    }

    res.json({
      ok: true,
      devicePath,
      mountPoint,
      uuid: resolvedUuid,
      fstype: resolvedFs,
      fstabUpdated,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal melakukan mount' });
  }
});

// 4) Unmount /mnt/<name> + optional remove fstab
router.post('/:id/storage/disks/unmount', async (req, res) => {
  try {
    const mountPoint = assertValidMountPoint(String(req.body?.mountPoint || ''));
    const removeFstab = Boolean(req.body?.removeFstab);

    const cmd = [
      `if ! mountpoint -q ${shellQuote(mountPoint)}; then echo "NOT_MOUNTED"; exit 0; fi`,
      `SRC=$(findmnt -n -o SOURCE ${shellQuote(mountPoint)} 2>/dev/null || true)`,
      'echo "SRC:$SRC"',
      `if ! umount ${shellQuote(mountPoint)} 2>&1; then`,
      '  echo "===BUSY==="',
      `  if command -v fuser >/dev/null 2>&1; then fuser -mv ${shellQuote(mountPoint)} 2>&1 || true; fi`,
      '  exit 1',
      'fi',
      'echo "UMOUNT_OK"',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 15000);
    if (result.code !== 0) {
      res.status(409).json({
        error: `Gagal unmount ${mountPoint} (mungkin masih dipakai service/proses):\n${result.stdout}\n${result.stderr}`.trim(),
      });
      return;
    }

    if (removeFstab) {
      await updateFstabEntry(req.params.id, { mountPoint });
    }

    res.json({ ok: true, mountPoint, fstabRemoved: removeFstab });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal unmount' });
  }
});

// 5) Toggle /etc/fstab auto-mount entry for a partition UUID
router.post('/:id/storage/disks/fstab', async (req, res) => {
  try {
    const uuid = assertValidUuid(String(req.body?.uuid || ''));
    const mountPoint = assertValidMountPoint(String(req.body?.mountPoint || ''));
    const enabled = Boolean(req.body?.enabled);

    if (!enabled) {
      await updateFstabEntry(req.params.id, { uuid, mountPoint });
      res.json({ ok: true, uuid, mountPoint, enabled: false });
      return;
    }

    const fsRes = await sshPool.exec(
      req.params.id,
      `blkid -U ${shellQuote(uuid)} 2>/dev/null | xargs -r blkid -s TYPE -o value 2>/dev/null || echo ext4`,
      8000
    );
    const fstype = fsRes.stdout.trim() || 'ext4';
    const opts =
      fstype === 'ext4'
        ? 'defaults,noatime,nofail,x-systemd.device-timeout=10'
        : 'defaults,nofail,x-systemd.device-timeout=10';
    const line = `UUID=${uuid} ${mountPoint} ${fstype} ${opts} 0 2`;
    await updateFstabEntry(req.params.id, { uuid, mountPoint, lineToAdd: line });
    res.json({ ok: true, uuid, mountPoint, enabled: true, entry: line });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengubah /etc/fstab' });
  }
});

// 6) Prepare web storage directory structure on mounted USB
router.post('/:id/storage/web/prepare', async (req, res) => {
  try {
    const mountPoint = assertValidMountPoint(String(req.body?.mountPoint || ''));
    const subdir = assertValidStorageSubdir(String(req.body?.subdir || 'www'));
    const createBackupsDir = req.body?.createBackupsDir !== false;
    const webDir = path.posix.join(mountPoint, subdir);
    const backupDir = path.posix.join(mountPoint, 'backups');

    const cmd = [
      'set -e',
      `if ! mountpoint -q ${shellQuote(mountPoint)}; then echo "NOT_MOUNTED"; exit 2; fi`,
      `mkdir -p ${shellQuote(webDir)}`,
      createBackupsDir ? `mkdir -p ${shellQuote(backupDir)}` : 'true',
      'if id www-data >/dev/null 2>&1; then',
      `  chown www-data:www-data ${shellQuote(webDir)}`,
      createBackupsDir ? `  chown root:root ${shellQuote(backupDir)}` : '  true',
      'fi',
      `chmod 755 ${shellQuote(webDir)}`,
      `echo "WEB_DIR:${webDir}"`,
      createBackupsDir ? `echo "BACKUP_DIR:${backupDir}"` : 'true',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 12000);
    if (result.code === 2) {
      res.status(400).json({ error: `${mountPoint} belum ter-mount` });
      return;
    }
    if (result.code !== 0) {
      res.status(400).json({ error: `Gagal menyiapkan folder web: ${result.stdout}${result.stderr}` });
      return;
    }

    res.json({
      ok: true,
      webDir,
      backupDir: createBackupsDir ? backupDir : null,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyiapkan ruang web' });
  }
});

// 7) List Nginx web roots & /var/www/* candidates with sizes and backups
router.get('/:id/storage/web/candidates', async (req, res) => {
  try {
    const cmd = [
      'echo "===ENABLED==="',
      'ls -1 /etc/nginx/sites-enabled 2>/dev/null || true',
      'echo "===NGINX_SITES==="',
      'for f in /etc/nginx/sites-available/*; do',
      '  [ -f "$f" ] || continue',
      '  base=$(basename "$f")',
      '  case "$base" in *.bak) echo "BAK:$base"; continue;; esac',
      '  echo "SITE_START:$base"',
      '  cat "$f"',
      '  echo ""',
      '  echo "SITE_END"',
      'done',
      'echo "===VAR_WWW==="',
      'for d in /var/www/*; do',
      '  [ -e "$d" ] || continue',
      '  echo "WWW:$d"',
      'done',
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 20000);
    const enabledSet = new Set(
      (result.stdout.match(/===ENABLED===\n([\s\S]*?)===NGINX_SITES===/)?.[1] || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
    );
    const nginxBlock = result.stdout.match(/===NGINX_SITES===\n([\s\S]*?)===VAR_WWW===/)?.[1] || '';
    const varWwwBlock = result.stdout.match(/===VAR_WWW===\n([\s\S]*)$/)?.[1] || '';

    const nginxBakSet = new Set<string>();
    for (const m of nginxBlock.matchAll(/^BAK:(.+)\.bak$/gm)) {
      nginxBakSet.add(m[1].trim());
    }

    const candidates: WebRootCandidate[] = [];
    const seenPaths = new Set<string>();

    const siteRegex = /SITE_START:([^\r\n]+)\n([\s\S]*?)\n?SITE_END/g;
    let sm: RegExpExecArray | null;
    while ((sm = siteRegex.exec(nginxBlock)) !== null) {
      const siteName = sm[1].trim();
      const content = sm[2];
      // Skip reverse proxy sites without root directive
      const rootMatch = content.match(/^\s*root\s+([^;\s]+)\s*;/m);
      if (!rootMatch) continue;
      const sourcePath = rootMatch[1].trim().replace(/\/+$/, '') || '/';
      const isPhp = /fastcgi_pass\s+/m.test(content);
      seenPaths.add(sourcePath);

      candidates.push({
        id: `nginx:${siteName}`,
        name: siteName,
        siteName,
        siteEnabled: enabledSet.has(siteName),
        siteMode: isPhp ? 'php' : 'static',
        sourcePath,
        isSymlink: false,
        symlinkTarget: null,
        sizeBytes: 0,
        onExternal: sourcePath.startsWith('/mnt/'),
        backupPaths: [],
        hasNginxBackup: nginxBakSet.has(siteName),
      });
    }

    // Track backup dirs inside /var/www
    const backupDirs: string[] = [];
    for (const line of varWwwBlock.split(/\r?\n/)) {
      if (!line.startsWith('WWW:')) continue;
      const fullPath = line.slice(4).trim().replace(/\/+$/, '');
      if (!fullPath) continue;
      if (fullPath.includes('.bak-migrated-')) {
        backupDirs.push(fullPath);
        continue;
      }
      if (seenPaths.has(fullPath)) continue;
      seenPaths.add(fullPath);
      candidates.push({
        id: `dir:${fullPath}`,
        name: path.posix.basename(fullPath),
        siteName: null,
        siteEnabled: false,
        siteMode: 'folder',
        sourcePath: fullPath,
        isSymlink: false,
        symlinkTarget: null,
        sizeBytes: 0,
        onExternal: fullPath.startsWith('/mnt/'),
        backupPaths: [],
        hasNginxBackup: false,
      });
    }

    // Match backups to candidates & gather sizes + symlink info in one batch command
    const uniquePaths = Array.from(new Set(candidates.map((c) => c.sourcePath)));
    if (uniquePaths.length > 0) {
      const statLines = uniquePaths.map((p) => {
        const q = shellQuote(p);
        return [
          `if [ -L ${q} ]; then`,
          `  TGT=$(readlink -f ${q} 2>/dev/null || readlink ${q} 2>/dev/null || echo "")`,
          `  SZ=$(du -sb "$TGT" 2>/dev/null | awk '{print $1}' || echo 0)`,
          `  echo "INFO|${p}|1|$TGT|$SZ"`,
          `elif [ -d ${q} ]; then`,
          `  SZ=$(du -sb ${q} 2>/dev/null | awk '{print $1}' || echo 0)`,
          `  echo "INFO|${p}|0||$SZ"`,
          'else',
          `  echo "INFO|${p}|0||0"`,
          'fi',
        ].join('\n');
      });

      // Also check for .bak-migrated-* siblings next to each candidate
      const bakSearchCmd = uniquePaths.map(
        (p) => `for b in ${shellQuote(p)}.bak-migrated-*; do [ -e "$b" ] && echo "BAKPATH|${p}|$b"; done`
      );

      const statRes = await sshPool.exec(
        req.params.id,
        [...statLines, ...bakSearchCmd].join('\n'),
        25000
      );

      const infoMap = new Map<string, { isSymlink: boolean; target: string | null; sizeBytes: number }>();
      const bakMap = new Map<string, string[]>();

      for (const line of statRes.stdout.split(/\r?\n/)) {
        if (line.startsWith('INFO|')) {
          const [, p, sym, tgt, sz] = line.split('|');
          infoMap.set(p, {
            isSymlink: sym === '1',
            target: tgt || null,
            sizeBytes: Number(sz) || 0,
          });
        } else if (line.startsWith('BAKPATH|')) {
          const [, p, b] = line.split('|');
          const list = bakMap.get(p) || [];
          if (b && !list.includes(b)) list.push(b);
          bakMap.set(p, list);
        }
      }

      for (const c of candidates) {
        const inf = infoMap.get(c.sourcePath);
        if (inf) {
          c.isSymlink = inf.isSymlink;
          c.symlinkTarget = inf.target;
          c.sizeBytes = inf.sizeBytes;
          if (inf.isSymlink && inf.target?.startsWith('/mnt/')) {
            c.onExternal = true;
          }
        }
        c.backupPaths = bakMap.get(c.sourcePath) || [];
      }
    }

    // Attach orphan /var/www backups that weren't matched
    for (const b of backupDirs) {
      const baseSrc = b.replace(/\.bak-migrated-\d+$/, '');
      const match = candidates.find((c) => c.sourcePath === baseSrc);
      if (match && !match.backupPaths.includes(b)) {
        match.backupPaths.push(b);
      }
    }

    candidates.sort((a, b) => a.name.localeCompare(b.name));
    res.json({ candidates });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memindai folder web' });
  }
});

// 8) Migrate web storage to mounted external USB drive
router.post('/:id/storage/web/migrate', async (req, res) => {
  try {
    const sourcePath = assertSafeWebSourcePath(String(req.body?.sourcePath || ''));
    const targetMount = assertValidMountPoint(String(req.body?.targetMount || ''));
    const rawSubdir = String(req.body?.targetSubdir || '').trim();
    const targetFolder = assertValidStorageSubdir(rawSubdir || path.posix.basename(sourcePath));
    const webBase = assertValidStorageSubdir(String(req.body?.webBase || 'www'));
    const mode = assertValidMigrationMode(String(req.body?.mode || 'nginx_root'));
    const updateOwner = req.body?.updateOwner !== false;
    const siteName = req.body?.siteName ? assertValidSiteName(String(req.body.siteName)) : null;

    if (mode === 'nginx_root' && !siteName) {
      res.status(400).json({ error: 'Mode Update Nginx root memerlukan siteName' });
      return;
    }

    const destPath = path.posix.join(targetMount, webBase, targetFolder);
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
    const backupPath = `${sourcePath}.bak-migrated-${stamp}`;

    const qSrc = shellQuote(sourcePath);
    const qMount = shellQuote(targetMount);
    const qDest = shellQuote(destPath);
    const qBak = shellQuote(backupPath);

    // Step 1: verify mount, source dir exists, not already symlink pointing to dest, enough free space
    const copyCmd = [
      'set -e',
      `if ! mountpoint -q ${qMount}; then echo "ERR:Target ${targetMount} belum ter-mount"; exit 10; fi`,
      `if [ ! -d ${qSrc} ]; then echo "ERR:Folder sumber ${sourcePath} tidak ditemukan"; exit 11; fi`,
      `if [ -L ${qSrc} ]; then echo "ERR:Sumber sudah berupa symlink. Rollback dulu sebelum migrasi ulang."; exit 12; fi`,
      `SRC_KB=$(du -sk ${qSrc} | awk '{print $1}')`,
      `AVAIL_KB=$(df -Pk ${qMount} | tail -n 1 | awk '{print $4}')`,
      'NEED_KB=$((SRC_KB + 51200))',
      'if [ "$AVAIL_KB" -lt "$NEED_KB" ]; then echo "ERR:Ruang kosong di disk eksternal tidak cukup"; exit 13; fi',
      `mkdir -p ${qDest}`,
      'if command -v rsync >/dev/null 2>&1; then',
      `  rsync -aHAX --info=stats1 ${qSrc}/ ${qDest}/ 2>&1`,
      'else',
      `  cp -a ${qSrc}/. ${qDest}/ 2>&1`,
      'fi',
      updateOwner ? `if id www-data >/dev/null 2>&1; then chown -R www-data:www-data ${qDest}; fi` : 'true',
      `SRC_COUNT=$(find ${qSrc} -mindepth 1 | wc -l)`,
      `DST_COUNT=$(find ${qDest} -mindepth 1 | wc -l)`,
      'echo "COPY_COUNTS:$SRC_COUNT:$DST_COUNT"',
      'if [ "$DST_COUNT" -lt "$SRC_COUNT" ]; then echo "ERR:Jumlah file hasil salin lebih sedikit dari sumber"; exit 14; fi',
    ].join('\n');

    const copyRes = await sshPool.exec(req.params.id, copyCmd, 180000);
    if (copyRes.code !== 0) {
      res.status(400).json({
        error: `Gagal menyalin data web ke ${destPath}:\n${copyRes.stdout}\n${copyRes.stderr}`.trim(),
      });
      return;
    }

    if (mode === 'symlink') {
      const symCmd = [
        'set -e',
        `mv ${qSrc} ${qBak}`,
        `ln -s ${qDest} ${qSrc}`,
        'echo "SYMLINK_OK"',
      ].join('\n');
      const symRes = await sshPool.exec(req.params.id, symCmd, 15000);
      if (symRes.code !== 0) {
        res.status(400).json({
          error: `Data berhasil disalin ke ${destPath}, tetapi gagal membuat symlink:\n${symRes.stdout}\n${symRes.stderr}`.trim(),
        });
        return;
      }

      res.json({
        ok: true,
        mode,
        sourcePath,
        destPath,
        backupPath,
        siteName,
        nginxReloaded: false,
        message: `Migrasi symlink selesai. Data asli disimpan sebagai backup di ${backupPath}.`,
      });
      return;
    }

    // Mode: nginx_root
    const availPath = `/etc/nginx/sites-available/${siteName}`;
    const qAvail = shellQuote(availPath);
    const qNginxBak = shellQuote(`${availPath}.bak`);

    const readCfg = await sshPool.exec(req.params.id, `cat ${qAvail}`, 10000);
    if (readCfg.code !== 0 || !readCfg.stdout.trim()) {
      res.status(404).json({ error: `Config Nginx ${availPath} tidak ditemukan` });
      return;
    }

    const escapedSrc = sourcePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rootRegex = new RegExp(`(^\\s*root\\s+)${escapedSrc}\\/?(\\s*;)`, 'gm');
    if (!rootRegex.test(readCfg.stdout)) {
      res.status(400).json({
        error: `Directive "root ${sourcePath};" tidak ditemukan di ${availPath}. Gunakan Symlink Mode jika path berada di file include.`,
      });
      return;
    }

    const nextCfg = readCfg.stdout.replace(rootRegex, `$1${destPath}$2`);
    await sshPool.exec(req.params.id, `cp -f ${qAvail} ${qNginxBak}`, 8000);

    // Write updated Nginx config via SFTP
    const client = await sshPool.getClient(req.params.id);
    await new Promise<void>((resolve, reject) => {
      client.sftp((err, sftp) => {
        if (err) return reject(err);
        const stream = sftp.createWriteStream(availPath, { mode: 0o644 });
        stream.on('error', (sErr: Error) => {
          sftp.end();
          reject(sErr);
        });
        stream.on('close', () => {
          sftp.end();
          resolve();
        });
        stream.end(Buffer.from(nextCfg, 'utf8'));
      });
    });

    const testRes = await sshPool.exec(req.params.id, 'nginx -t 2>&1', 12000);
    if (testRes.code !== 0) {
      await sshPool.exec(req.params.id, `cp -f ${qNginxBak} ${qAvail}`, 8000);
      res.status(400).json({
        error: `nginx -t gagal (config dikembalikan ke .bak):\n${testRes.stdout}\n${testRes.stderr}`.trim(),
      });
      return;
    }

    // Rename old source folder as backup so user can verify & remove manually later
    const finalCmd = [
      `mv ${qSrc} ${qBak} 2>/dev/null || true`,
      'systemctl reload nginx 2>&1',
    ].join('\n');
    await sshPool.exec(req.params.id, finalCmd, 12000);

    res.json({
      ok: true,
      mode,
      sourcePath,
      destPath,
      backupPath,
      siteName,
      nginxReloaded: true,
      message: `Migrasi Nginx selesai (${destPath}). Folder asli disimpan sebagai backup di ${backupPath}.`,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal migrasi penyimpanan web' });
  }
});

// 9) Rollback web storage migration
router.post('/:id/storage/web/rollback', async (req, res) => {
  try {
    const sourcePath = assertSafeWebSourcePath(String(req.body?.sourcePath || ''));
    const backupPath = req.body?.backupPath
      ? assertSafeWebSourcePath(String(req.body.backupPath))
      : null;
    const siteName = req.body?.siteName ? assertValidSiteName(String(req.body.siteName)) : null;

    const qSrc = shellQuote(sourcePath);

    // Symlink rollback
    if (backupPath) {
      const qBak = shellQuote(backupPath);
      const restoreCmd = [
        'set -e',
        `if [ ! -e ${qBak} ]; then echo "ERR:Backup ${backupPath} tidak ditemukan"; exit 10; fi`,
        `if [ -L ${qSrc} ]; then rm -f ${qSrc}; fi`,
        `if [ -e ${qSrc} ]; then echo "ERR:${sourcePath} masih ada (bukan symlink)"; exit 11; fi`,
        `mv ${qBak} ${qSrc}`,
        'echo "RESTORED_FOLDER"',
      ].join('\n');

      const restoreRes = await sshPool.exec(req.params.id, restoreCmd, 15000);
      if (restoreRes.code !== 0) {
        res.status(400).json({
          error: `Gagal memulihkan folder dari backup:\n${restoreRes.stdout}\n${restoreRes.stderr}`.trim(),
        });
        return;
      }
    }

    // Restore Nginx config if siteName provided and .bak exists
    if (siteName) {
      const availPath = `/etc/nginx/sites-available/${siteName}`;
      const bakPath = `${availPath}.bak`;
      const qAvail = shellQuote(availPath);
      const qNginxBak = shellQuote(bakPath);
      const cmd = [
        `if [ -f ${qNginxBak} ]; then`,
        `  cp -f ${qNginxBak} ${qAvail}`,
        '  nginx -t 2>&1 && systemctl reload nginx 2>&1',
        'fi',
      ].join('\n');
      const resNginx = await sshPool.exec(req.params.id, cmd, 12000);
      if (resNginx.code !== 0) {
        res.status(400).json({
          error: `Folder dipulihkan, tetapi gagal reload Nginx:\n${resNginx.stdout}\n${resNginx.stderr}`.trim(),
        });
        return;
      }
    }

    res.json({ ok: true, sourcePath, restoredBackup: backupPath, siteName });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal melakukan rollback' });
  }
});

// 10) Delete old migration backup explicitly to reclaim eMMC space
router.delete('/:id/storage/web/backup', async (req, res) => {
  try {
    const backupPath = assertSafeWebSourcePath(String(req.body?.backupPath || ''));
    const confirmPath = String(req.body?.confirmPath || '').trim();
    if (!backupPath.includes('.bak-migrated-')) {
      res.status(403).json({
        error: 'Hanya folder backup hasil migrasi (.bak-migrated-*) yang boleh dihapus di sini',
      });
      return;
    }
    if (confirmPath !== backupPath) {
      res.status(400).json({ error: `Konfirmasi path tidak cocok. Ketik persis: ${backupPath}` });
      return;
    }

    const qBak = shellQuote(backupPath);
    const result = await sshPool.exec(
      req.params.id,
      `if [ ! -e ${qBak} ]; then exit 44; fi; rm -rf ${qBak}`,
      20000
    );
    if (result.code === 44) {
      res.status(404).json({ error: `Backup ${backupPath} tidak ditemukan` });
      return;
    }
    if (result.code !== 0) {
      res.status(400).json({ error: `Gagal menghapus backup: ${result.stderr || result.stdout}` });
      return;
    }

    res.json({ ok: true, deleted: backupPath });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus backup' });
  }
});

export default router;
