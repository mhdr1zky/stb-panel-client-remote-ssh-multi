import type {
  DiskInfo,
  NetworkInterfaceMetrics,
  PinnedServiceStatus,
  SystemMetrics,
  ThermalZone,
} from '../types';
import { sshPool } from '../ssh/sshPool';
import { assertValidServiceName, shellQuote } from '../utils/sanitize';

interface CpuSample {
  total: number;
  idle: number;
}

interface PrevCpuSnapshot {
  aggregate: CpuSample;
  cores: CpuSample[];
}

interface PrevNetSnapshot {
  timestamp: number;
  counters: Map<string, { rx: number; tx: number }>;
}

const prevCpuMap = new Map<string, PrevCpuSnapshot>();
const prevNetMap = new Map<string, PrevNetSnapshot>();

function splitSections(raw: string): Record<string, string> {
  const sections: Record<string, string> = {};
  const lines = raw.split(/\r?\n/);
  let current = '';
  for (const line of lines) {
    const match = line.match(/^===([A-Z0-9_]+)===$/);
    if (match) {
      current = match[1];
      sections[current] = '';
    } else if (current) {
      sections[current] += (sections[current] ? '\n' : '') + line;
    }
  }
  return sections;
}

function parseCpuStat(block: string): PrevCpuSnapshot {
  let aggregate: CpuSample = { total: 0, idle: 0 };
  const cores: CpuSample[] = [];

  for (const line of block.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (!parts[0] || !parts[0].startsWith('cpu')) continue;
    const nums = parts.slice(1).map((n) => Number(n) || 0);
    if (nums.length < 4) continue;
    const idle = nums[3] + (nums[4] || 0);
    const total = nums.reduce((acc, v) => acc + v, 0);
    if (parts[0] === 'cpu') {
      aggregate = { total, idle };
    } else if (/^cpu\d+$/.test(parts[0])) {
      cores.push({ total, idle });
    }
  }

  return { aggregate, cores };
}

function calcUsage(prev: CpuSample, curr: CpuSample): number {
  const totalDelta = curr.total - prev.total;
  const idleDelta = curr.idle - prev.idle;
  if (totalDelta <= 0) return 0;
  const pct = ((totalDelta - idleDelta) / totalDelta) * 100;
  return Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
}

function parseThermal(block: string): ThermalZone[] {
  const zones: ThermalZone[] = [];
  for (const line of block.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split('|');
    if (parts.length < 3) continue;
    const rawTemp = Number(parts[2]);
    if (!Number.isFinite(rawTemp)) continue;
    const tempC = rawTemp > 1000 ? rawTemp / 1000 : rawTemp;
    if (tempC < -20 || tempC > 150) continue;
    zones.push({
      zone: parts[0],
      type: parts[1] || parts[0],
      tempC: Math.round(tempC * 10) / 10,
    });
  }
  return zones;
}

function parseMemory(block: string): SystemMetrics['memory'] {
  const kv: Record<string, number> = {};
  for (const line of block.split('\n')) {
    const match = line.match(/^([A-Za-z0-9_()]+):\s+(\d+)/);
    if (match) {
      kv[match[1]] = Number(match[2]) * 1024;
    }
  }
  const totalBytes = kv.MemTotal || 0;
  const freeBytes = kv.MemFree || 0;
  const buffers = kv.Buffers || 0;
  const cached = (kv.Cached || 0) + (kv.SReclaimable || 0);
  const availableBytes = kv.MemAvailable || freeBytes + buffers + cached;
  const usedBytes = Math.max(0, totalBytes - availableBytes);
  const swapTotalBytes = kv.SwapTotal || 0;
  const swapFreeBytes = kv.SwapFree || 0;
  const swapUsedBytes = Math.max(0, swapTotalBytes - swapFreeBytes);

  return {
    totalBytes,
    usedBytes,
    availableBytes,
    cachedBytes: cached + buffers,
    swapTotalBytes,
    swapUsedBytes,
  };
}

function parseDisks(block: string): DiskInfo[] {
  const disks: DiskInfo[] = [];
  const seenMounts = new Set<string>();
  const lines = block.split('\n');

  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].trim().split(/\s+/);
    if (parts.length < 6) continue;
    const [fsName, sizeStr, usedStr, availStr, , mount] = parts;
    const isRealDev = fsName.startsWith('/dev/') && !fsName.startsWith('/dev/loop');
    const isVarLog = mount === '/var/log';
    if (!isRealDev && !isVarLog) continue;
    if (seenMounts.has(mount)) continue;
    seenMounts.add(mount);

    const sizeBytes = Number(sizeStr) || 0;
    const usedBytes = Number(usedStr) || 0;
    const availBytes = Number(availStr) || 0;
    if (sizeBytes <= 0) continue;

    disks.push({
      filesystem: fsName,
      mount,
      sizeBytes,
      usedBytes,
      availBytes,
      usePercent: Math.round((usedBytes / sizeBytes) * 1000) / 10,
    });
  }

  return disks.sort((a, b) => {
    if (a.mount === '/') return -1;
    if (b.mount === '/') return 1;
    return a.mount.localeCompare(b.mount);
  });
}

function parseNetwork(
  deviceId: string,
  netDevBlock: string,
  ipBlock: string,
  nowMs: number
): NetworkInterfaceMetrics[] {
  const ipMap = new Map<string, { state: string; ips: string[] }>();
  for (const line of ipBlock.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const rawName = parts[0].split('@')[0];
    const state = parts[1];
    const ips = parts.slice(2).filter((p) => /^\d+\.\d+\.\d+\.\d+/.test(p));
    ipMap.set(rawName, { state, ips });
  }

  const prev = prevNetMap.get(deviceId);
  const elapsedSec = prev ? Math.max(0.25, (nowMs - prev.timestamp) / 1000) : 0;
  const currCounters = new Map<string, { rx: number; tx: number }>();
  const interfaces: NetworkInterfaceMetrics[] = [];

  for (const line of netDevBlock.split('\n')) {
    const match = line.trim().match(/^([^:]+):\s*(.+)$/);
    if (!match) continue;
    const name = match[1].trim();
    if (name === 'lo' || name.startsWith('sit') || name.startsWith('ip6tnl')) continue;

    const nums = match[2].trim().split(/\s+/);
    if (nums.length < 10) continue;
    const rxTotalBytes = Number(nums[0]) || 0;
    const txTotalBytes = Number(nums[8]) || 0;
    currCounters.set(name, { rx: rxTotalBytes, tx: txTotalBytes });

    let rxBytesPerSec = 0;
    let txBytesPerSec = 0;
    const prevC = prev?.counters.get(name);
    if (prevC && elapsedSec > 0) {
      rxBytesPerSec = Math.max(0, Math.round((rxTotalBytes - prevC.rx) / elapsedSec));
      txBytesPerSec = Math.max(0, Math.round((txTotalBytes - prevC.tx) / elapsedSec));
    }

    const meta = ipMap.get(name);
    interfaces.push({
      name,
      state: meta?.state || 'UNKNOWN',
      ips: meta?.ips || [],
      rxBytesPerSec,
      txBytesPerSec,
      rxTotalBytes,
      txTotalBytes,
    });
  }

  prevNetMap.set(deviceId, { timestamp: nowMs, counters: currCounters });

  return interfaces.sort((a, b) => {
    const rank = (n: string) => {
      if (n === 'eth0') return 0;
      if (n === 'tailscale0') return 1;
      if (n === 'wlan0') return 2;
      return 10;
    };
    return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name);
  });
}

export async function collectMetrics(
  deviceId: string,
  pinnedServices: string[]
): Promise<SystemMetrics> {
  const safePinned = pinnedServices
    .map((u) => {
      try {
        return assertValidServiceName(u);
      } catch {
        return null;
      }
    })
    .filter((u): u is string => Boolean(u));

  const needTwoSamples = !prevCpuMap.has(deviceId);
  const pinnedArgs = safePinned.map(shellQuote).join(' ');

  const cmd = [
    'echo "===HOST==="',
    'hostname 2>/dev/null || echo unknown',
    '(grep -m1 "^PRETTY_NAME=" /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d \'"\') || uname -s',
    'uname -r',
    'uname -m',
    'tr -d "\\0" < /proc/device-tree/model 2>/dev/null || echo "Linux Host"',
    'echo',
    'cat /proc/uptime 2>/dev/null || echo "0 0"',
    'cat /proc/loadavg 2>/dev/null || echo "0 0 0"',
    'nproc 2>/dev/null || echo 1',
    'echo "===STAT1==="',
    'grep "^cpu" /proc/stat 2>/dev/null',
    needTwoSamples ? 'sleep 0.25' : '',
    needTwoSamples ? 'echo "===STAT2==="' : '',
    needTwoSamples ? 'grep "^cpu" /proc/stat 2>/dev/null' : '',
    'echo "===THERMAL==="',
    'for z in /sys/class/thermal/thermal_zone*; do [ -r "$z/temp" ] && echo "$(basename "$z")|$(cat "$z/type" 2>/dev/null)|$(cat "$z/temp" 2>/dev/null)"; done',
    'echo "===CPUFREQ==="',
    'cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq 2>/dev/null || echo ""',
    'cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor 2>/dev/null || echo ""',
    'cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_available_governors 2>/dev/null || echo ""',
    'echo "===MEM==="',
    'cat /proc/meminfo 2>/dev/null',
    'echo "===DISK==="',
    'df -P -B1 2>/dev/null',
    'echo "===NETDEV==="',
    'cat /proc/net/dev 2>/dev/null',
    'echo "===IP==="',
    'ip -brief addr 2>/dev/null',
    'echo "===COUNTS==="',
    'find /etc/nginx/sites-enabled -maxdepth 1 \\( -type l -o -type f \\) 2>/dev/null | wc -l',
    '(mysql -N -e "SHOW DATABASES;" 2>/dev/null | grep -Ev "^(information_schema|performance_schema|mysql|sys)$" | wc -l) || echo 0',
    '(command -v docker >/dev/null 2>&1 && docker ps -q 2>/dev/null | wc -l) || echo 0',
    '(command -v docker >/dev/null 2>&1 && docker ps -aq 2>/dev/null | wc -l) || echo 0',
    '(systemctl list-units --type=service --state=running --no-pager --no-legend 2>/dev/null | wc -l) || echo 0',
    'echo "===PINNED==="',
    safePinned.length > 0
      ? `for s in ${pinnedArgs}; do echo "$s|$(systemctl is-active "$s" 2>/dev/null || echo inactive)"; done`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const nowMs = Date.now();
  const res = await sshPool.exec(deviceId, cmd, 15000);
  const sections = splitSections(res.stdout);

  const hostLines = (sections.HOST || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const hostname = hostLines[0] || 'unknown';
  const os = hostLines[1] || 'Linux';
  const kernel = hostLines[2] || '';
  const arch = hostLines[3] || '';
  const model = hostLines[4] || '';
  const uptimeParts = (hostLines[5] || '0').split(/\s+/);
  const uptimeSec = Math.floor(Number(uptimeParts[0]) || 0);
  const loadParts = (hostLines[6] || '0 0 0').split(/\s+/);
  const loadAvg: [number, number, number] = [
    Number(loadParts[0]) || 0,
    Number(loadParts[1]) || 0,
    Number(loadParts[2]) || 0,
  ];
  const coreCount = Math.max(1, Number(hostLines[7]) || 1);

  const stat1 = parseCpuStat(sections.STAT1 || '');
  let totalPercent = 0;
  let corePercents: number[] = [];

  if (needTwoSamples && sections.STAT2) {
    const stat2 = parseCpuStat(sections.STAT2);
    totalPercent = calcUsage(stat1.aggregate, stat2.aggregate);
    corePercents = stat2.cores.map((c, i) => (stat1.cores[i] ? calcUsage(stat1.cores[i], c) : 0));
    prevCpuMap.set(deviceId, stat2);
  } else {
    const prev = prevCpuMap.get(deviceId);
    if (prev) {
      totalPercent = calcUsage(prev.aggregate, stat1.aggregate);
      corePercents = stat1.cores.map((c, i) => (prev.cores[i] ? calcUsage(prev.cores[i], c) : 0));
    }
    prevCpuMap.set(deviceId, stat1);
  }

  const freqLines = (sections.CPUFREQ || '').split('\n').map((l) => l.trim());
  const rawFreqKhz = Number(freqLines[0]);
  const freqMhz = Number.isFinite(rawFreqKhz) && rawFreqKhz > 0 ? Math.round(rawFreqKhz / 1000) : null;
  const governor = freqLines[1] || null;
  const availableGovernors = (freqLines[2] || '').split(/\s+/).filter(Boolean);

  const countLines = (sections.COUNTS || '').split('\n').map((l) => Number(l.trim()) || 0);

  const pinnedStatus: PinnedServiceStatus[] = [];
  for (const line of (sections.PINNED || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [unit, active] = trimmed.split('|');
    if (unit) {
      pinnedStatus.push({ unit, active: active || 'unknown' });
    }
  }

  return {
    timestamp: nowMs,
    hostname,
    os,
    kernel,
    arch,
    model,
    uptimeSec,
    coreCount,
    loadAvg,
    cpu: {
      totalPercent,
      cores: corePercents,
      freqMhz,
      governor,
      availableGovernors,
    },
    thermal: parseThermal(sections.THERMAL || ''),
    memory: parseMemory(sections.MEM || ''),
    disks: parseDisks(sections.DISK || ''),
    network: {
      interfaces: parseNetwork(deviceId, sections.NETDEV || '', sections.IP || '', nowMs),
    },
    counts: {
      websitesEnabled: countLines[0] || 0,
      databases: countLines[1] || 0,
      dockerRunning: countLines[2] || 0,
      dockerTotal: countLines[3] || 0,
      servicesRunning: countLines[4] || 0,
    },
    pinnedServices: pinnedStatus,
  };
}
