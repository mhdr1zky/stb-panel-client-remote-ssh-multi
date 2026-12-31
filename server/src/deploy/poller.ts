import { deployStore } from '../store/deployStore';
import { checkDeploymentUpdates, isDeploying, runDeployment } from './deployer';

let timer: NodeJS.Timeout | null = null;
let ticking = false;

async function pollTick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const all = deployStore.listAllRaw();
    const nowMs = Date.now();
    for (const dep of all) {
      if (!dep.autoCheckEnabled || dep.status === 'uninitialized' || isDeploying(dep.id)) {
        continue;
      }
      const lastMs = dep.lastCheckedAt ? Date.parse(dep.lastCheckedAt) : 0;
      const intervalMs = Math.max(60, dep.autoCheckIntervalSec || 300) * 1000;
      if (nowMs - lastMs < intervalMs) continue;

      try {
        const check = await checkDeploymentUpdates(dep.id);
        if (check.hasUpdate && dep.autoDeploy && !isDeploying(dep.id)) {
          await runDeployment(dep.id, 'auto');
        }
      } catch {
        // Ignore transient offline STB errors during background poll
      }
    }
  } finally {
    ticking = false;
  }
}

export function startDeployPoller(): void {
  if (timer) return;
  // Poll check every 60 seconds; each deployment honors its own autoCheckIntervalSec
  timer = setInterval(() => {
    void pollTick();
  }, 60_000);
  timer.unref?.();
}

export function stopDeployPoller(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
