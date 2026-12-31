import { sshPool } from '../ssh/sshPool';
import { type StoredAlertConfig, alertStore } from '../store/alertStore';
import { deviceStore } from '../store/deviceStore';
import { shellQuote } from '../utils/sanitize';

let timer: NodeJS.Timeout | null = null;
let ticking = false;
const lastCheckMs = new Map<string, number>();

export async function sendAlertNotification(
  cfg: StoredAlertConfig,
  text: string
): Promise<string[]> {
  const sentTo: string[] = [];
  const tgToken = alertStore.getTelegramToken(cfg);
  const tgChatId = cfg.telegramChatId?.trim();
  if (tgToken && tgChatId) {
    try {
      const resp = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tgChatId, text }),
      });
      if (resp.ok) sentTo.push('telegram');
    } catch {
      // ignore network error
    }
  }

  const discordUrl = alertStore.getDiscordWebhook(cfg);
  if (discordUrl) {
    try {
      const resp = await fetch(discordUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text }),
      });
      if (resp.ok) sentTo.push('discord');
    } catch {
      // ignore network error
    }
  }
  return sentTo;
}

function canSendCooldown(cfg: StoredAlertConfig, key: string): boolean {
  const last = cfg.lastSentByKey?.[key];
  if (!last) return true;
  const elapsedMin = (Date.now() - Date.parse(last)) / 60000;
  return elapsedMin >= Math.max(1, cfg.cooldownMin || 30);
}

export async function evaluateDeviceAlerts(deviceId: string): Promise<{
  tempC: number | null;
  rootPercent: number;
  varLogPercent: number | null;
  services: Array<{ unit: string; active: string }>;
  triggered: string[];
}> {
  const cfg = alertStore.getRaw(deviceId);
  const dev = deviceStore.getById(deviceId);
  const devLabel = dev ? `${dev.name} (${dev.host})` : deviceId;

  const svcChecks = (cfg.watchedServices || [])
    .map((u) => `echo "SVC|${u}|$(systemctl is-active ${shellQuote(u)} 2>/dev/null || echo inactive)"`)
    .join('\n');

  const cmd = [
    'echo "TEMP|$(cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || echo 0)"',
    'echo "ROOT|$(df -P / 2>/dev/null | tail -n 1 | awk \'{print $5}\' | tr -d %)"',
    'echo "VARLOG|$(df -P /var/log 2>/dev/null | tail -n 1 | awk \'{print $5}\' | tr -d %)"',
    svcChecks,
  ].join('\n');

  const res = await sshPool.exec(deviceId, cmd, 12000);
  const tempRaw = Number(res.stdout.match(/^TEMP\|(\d+)/m)?.[1] || 0);
  const tempC = tempRaw > 0 ? Math.round((tempRaw > 1000 ? tempRaw / 1000 : tempRaw) * 10) / 10 : null;
  const rootPercent = Number(res.stdout.match(/^ROOT\|(\d+)/m)?.[1] || 0);
  const varLogRaw = res.stdout.match(/^VARLOG\|(\d+)/m)?.[1];
  const varLogPercent = varLogRaw ? Number(varLogRaw) : null;

  const services: Array<{ unit: string; active: string }> = [];
  for (const m of res.stdout.matchAll(/^SVC\|([^|]+)\|([^\r\n]+)/gm)) {
    services.push({ unit: m[1].trim(), active: m[2].trim() });
  }

  const triggered: string[] = [];

  if (tempC !== null && tempC >= cfg.maxTempC && canSendCooldown(cfg, 'temp')) {
    const msg = `[STBPanel] 🔥 Suhu tinggi di ${devLabel}: ${tempC}°C (batas ${cfg.maxTempC}°C)`;
    const sentTo = await sendAlertNotification(cfg, msg);
    alertStore.recordEvent(deviceId, 'temp', { severity: 'critical', kind: 'temp', message: msg, sentTo });
    triggered.push(msg);
  }

  if (rootPercent >= cfg.maxDiskPercent && canSendCooldown(cfg, 'disk')) {
    const msg = `[STBPanel] 💾 eMMC (/) penuh di ${devLabel}: ${rootPercent}% (batas ${cfg.maxDiskPercent}%)`;
    const sentTo = await sendAlertNotification(cfg, msg);
    alertStore.recordEvent(deviceId, 'disk', { severity: 'warning', kind: 'disk', message: msg, sentTo });
    triggered.push(msg);
  }

  if (
    varLogPercent !== null &&
    varLogPercent >= cfg.maxVarLogPercent &&
    canSendCooldown(cfg, 'varlog')
  ) {
    const msg = `[STBPanel] 📜 /var/log (ZRAM) hampir penuh di ${devLabel}: ${varLogPercent}% (batas ${cfg.maxVarLogPercent}%)`;
    const sentTo = await sendAlertNotification(cfg, msg);
    alertStore.recordEvent(deviceId, 'varlog', { severity: 'warning', kind: 'varlog', message: msg, sentTo });
    triggered.push(msg);
  }

  for (const svc of services) {
    if (svc.active !== 'active' && canSendCooldown(cfg, `svc:${svc.unit}`)) {
      let extra = '';
      if (cfg.autoRestartServices) {
        const restartRes = await sshPool
          .exec(deviceId, `systemctl restart ${shellQuote(svc.unit)} 2>&1`, 12000)
          .catch(() => ({ code: 1 }));
        extra = restartRes.code === 0 ? ' (auto-restart BERHASIL)' : ' (auto-restart GAGAL)';
      }
      const msg = `[STBPanel] ⚠️ Service mati di ${devLabel}: ${svc.unit} (${svc.active})${extra}`;
      const sentTo = await sendAlertNotification(cfg, msg);
      alertStore.recordEvent(deviceId, `svc:${svc.unit}`, {
        severity: 'critical',
        kind: 'service',
        message: msg,
        sentTo,
      });
      triggered.push(msg);
    }
  }

  return { tempC, rootPercent, varLogPercent, services, triggered };
}

async function watchdogTick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const all = alertStore.listAllRaw();
    const now = Date.now();
    for (const cfg of all) {
      if (!cfg.enabled) continue;
      const last = lastCheckMs.get(cfg.deviceId) || 0;
      if (now - last < Math.max(30, cfg.intervalSec || 120) * 1000) continue;
      lastCheckMs.set(cfg.deviceId, now);
      await evaluateDeviceAlerts(cfg.deviceId).catch(() => undefined);
    }
  } finally {
    ticking = false;
  }
}

export function startWatchdog(): void {
  if (timer) return;
  timer = setInterval(() => {
    void watchdogTick();
  }, 30_000);
  timer.unref?.();
}
