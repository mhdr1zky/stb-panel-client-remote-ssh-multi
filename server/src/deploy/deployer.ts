import crypto from 'crypto';
import path from 'path';
import { sshPool } from '../ssh/sshPool';
import type { DeployHistoryEntry, GitCommitInfo, StoredDeployment } from '../types';
import {
  assertValidGitSha,
  redactSecrets,
  shellQuote,
} from '../utils/sanitize';
import { deployStore } from '../store/deployStore';

const activeLocks = new Set<string>();

export function isDeploying(depId: string): boolean {
  return activeLocks.has(depId);
}

function buildGitPrefix(dep: StoredDeployment, token?: string): { prefix: string; secretList: string[] } {
  const secretList: string[] = [];
  const envParts = ['GIT_TERMINAL_PROMPT=0'];
  const configParts: string[] = [];

  if (dep.authMode === 'pat' && token) {
    secretList.push(token);
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
    secretList.push(basic);
    let hostOrigin = 'https://github.com/';
    try {
      const u = new URL(dep.repoUrl);
      hostOrigin = `${u.protocol}//${u.host}/`;
    } catch {
      hostOrigin = 'https://github.com/';
    }
    configParts.push(
      `-c ${shellQuote(`http.${hostOrigin}.extraheader=AUTHORIZATION: basic ${basic}`)}`
    );
  } else if (dep.authMode === 'ssh_key') {
    const keyPath = (dep.deployKeyPath || '~/.ssh/stbpanel_deploy_ed25519').replace(/^~\//, '$HOME/');
    envParts.push(
      `GIT_SSH_COMMAND=${shellQuote(`ssh -i ${keyPath} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new`)}`
    );
  }

  const prefix = `${envParts.join(' ')} git ${configParts.join(' ')}`.trim();
  return { prefix, secretList };
}

function buildHistoryEntry(opts: {
  trigger: DeployHistoryEntry['trigger'];
  prevSha: string;
  newSha: string;
  commitMessage: string;
  ok: boolean;
  durationMs: number;
  output: string;
}): DeployHistoryEntry {
  return {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...opts,
    output: opts.output.slice(0, 12000),
  };
}

export async function checkDeploymentUpdates(depId: string): Promise<{
  status: StoredDeployment['status'];
  localSha: string;
  remoteSha: string;
  commitMessage: string;
  hasUpdate: boolean;
  error?: string;
}> {
  const dep = deployStore.getRawById(depId);
  if (!dep) throw new Error('Konfigurasi deploy tidak ditemukan');

  const token = deployStore.getToken(dep);
  const { prefix, secretList } = buildGitPrefix(dep, token);
  const qTarget = shellQuote(dep.targetPath);
  const qRepo = shellQuote(dep.repoUrl);
  const qBranch = shellQuote(dep.branch);

  const cmd = [
    `if [ -d ${qTarget}/.git ]; then`,
    '  echo "IS_GIT:1"',
    `  echo "LOCAL_SHA:$(git -C ${qTarget} rev-parse HEAD 2>/dev/null || echo '')"`,
    `  echo "LOCAL_MSG:$(git -C ${qTarget} log -1 --format=%s 2>/dev/null || echo '')"`,
    'else',
    '  echo "IS_GIT:0"',
    '  echo "LOCAL_SHA:"',
    '  echo "LOCAL_MSG:"',
    'fi',
    `REMOTE_LINE=$(${prefix} ls-remote --heads ${qRepo} ${qBranch} 2>&1 || true)`,
    'echo "===REMOTE==="',
    'echo "$REMOTE_LINE"',
  ].join('\n');

  const res = await sshPool.exec(dep.deviceId, cmd, 25000);
  const cleanOut = redactSecrets(`${res.stdout}\n${res.stderr}`, secretList);
  const isGit = /IS_GIT:1/.test(cleanOut);
  const localSha = (cleanOut.match(/LOCAL_SHA:([a-fA-F0-9]*)/)?.[1] || '').trim();
  const localMsg = (cleanOut.match(/LOCAL_MSG:([^\r\n]*)/)?.[1] || '').trim();

  const remoteSection = cleanOut.split('===REMOTE===')[1] || '';
  const shaMatch = remoteSection.match(/([a-fA-F0-9]{40})\s+refs\/heads\//);
  const remoteSha = shaMatch?.[1] || '';

  const now = new Date().toISOString();

  if (!remoteSha) {
    const errMsg = remoteSection.trim() || 'Gagal membaca commit terbaru dari GitHub';
    deployStore.patchRuntime(dep.id, {
      lastCheckedAt: now,
      lastLocalSha: localSha || undefined,
      lastError: errMsg.slice(0, 500),
      status: isGit ? 'failed' : 'uninitialized',
    });
    return {
      status: isGit ? 'failed' : 'uninitialized',
      localSha,
      remoteSha: '',
      commitMessage: localMsg,
      hasUpdate: false,
      error: errMsg,
    };
  }

  if (!isGit) {
    deployStore.patchRuntime(dep.id, {
      lastCheckedAt: now,
      lastLocalSha: undefined,
      lastRemoteSha: remoteSha,
      lastError: undefined,
      status: 'uninitialized',
    });
    return {
      status: 'uninitialized',
      localSha: '',
      remoteSha,
      commitMessage: '',
      hasUpdate: false,
    };
  }

  const hasUpdate = localSha !== remoteSha;
  const nextStatus: StoredDeployment['status'] = hasUpdate ? 'update_available' : 'synced';
  deployStore.patchRuntime(dep.id, {
    lastCheckedAt: now,
    lastLocalSha: localSha,
    lastRemoteSha: remoteSha,
    lastCommitMsg: localMsg,
    lastError: undefined,
    status: nextStatus,
  });

  return {
    status: nextStatus,
    localSha,
    remoteSha,
    commitMessage: localMsg,
    hasUpdate,
  };
}

export async function initDeployment(
  depId: string,
  adoptExisting = true
): Promise<DeployHistoryEntry> {
  if (activeLocks.has(depId)) {
    throw new Error('Proses deploy untuk repo ini sedang berjalan');
  }
  const dep = deployStore.getRawById(depId);
  if (!dep) throw new Error('Konfigurasi deploy tidak ditemukan');

  activeLocks.add(depId);
  const startMs = Date.now();
  const token = deployStore.getToken(dep);
  const { prefix, secretList } = buildGitPrefix(dep, token);

  deployStore.patchRuntime(depId, { status: 'deploying', lastError: undefined });

  const qTarget = shellQuote(dep.targetPath);
  const qRepo = shellQuote(dep.repoUrl);
  const qBranch = shellQuote(dep.branch);
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const stagingPath = `${dep.targetPath}.staging-${stamp}`;
  const backupPath = `${dep.targetPath}.bak-git-${stamp}`;
  const qStaging = shellQuote(stagingPath);
  const qBackup = shellQuote(backupPath);
  const parentDir = path.posix.dirname(dep.targetPath);

  const preserveLines = (dep.preservePaths || []).map((rel) => {
    const qRel = shellQuote(rel);
    return [
      `if [ -e ${qTarget}/${qRel} ]; then`,
      `  mkdir -p "$(dirname ${qStaging}/${qRel})"`,
      `  cp -a ${qTarget}/${qRel} ${qStaging}/${qRel}`,
      `  echo "PRESERVED:${rel}"`,
      'fi',
    ].join('\n');
  });

  const postCmdLines = (dep.postDeployCommands || []).map(
    (c) => `echo ">>> ${c.replace(/"/g, '\\"')}"\n${c}`
  );

  const chownLine = dep.chownUser
    ? `chown -R ${shellQuote(dep.chownUser)} ${qTarget} 2>&1 || true`
    : 'true';

  const scriptLines = [
    'set -e',
    `mkdir -p ${shellQuote(parentDir)}`,
    `if [ -d ${qTarget}/.git ]; then`,
    '  echo "ALREADY_GIT_REPO"',
    `elif [ -d ${qTarget} ] && [ "$(ls -A ${qTarget} 2>/dev/null)" != "" ]; then`,
    adoptExisting
      ? [
          `echo "ADOPTING_EXISTING_FOLDER"`,
          `rm -rf ${qStaging}`,
          `${prefix} clone --branch ${qBranch} --single-branch ${qRepo} ${qStaging} 2>&1`,
          ...preserveLines,
          `mv ${qTarget} ${qBackup}`,
          `mv ${qStaging} ${qTarget}`,
          `echo "BACKUP_CREATED:${backupPath}"`,
        ].join('\n')
      : 'echo "TARGET_NOT_EMPTY"; exit 11',
    'else',
    `  rm -rf ${qTarget}`,
    `  ${prefix} clone --branch ${qBranch} --single-branch ${qRepo} ${qTarget} 2>&1`,
    'fi',
    `git config --global --add safe.directory ${qTarget} 2>/dev/null || true`,
    `cd ${qTarget}`,
    'export COMPOSER_ALLOW_SUPERUSER=1',
    ...postCmdLines,
    chownLine,
    `echo "FINAL_SHA:$(git -C ${qTarget} rev-parse HEAD 2>/dev/null || echo '')"`,
    `echo "FINAL_MSG:$(git -C ${qTarget} log -1 --format=%s 2>/dev/null || echo '')"`,
  ];

  try {
    const res = await sshPool.exec(dep.deviceId, scriptLines.join('\n'), 180000);
    const output = redactSecrets(`${res.stdout}\n${res.stderr}`.trim(), secretList);
    const durationMs = Date.now() - startMs;

    if (res.code !== 0) {
      const entry = buildHistoryEntry({
        trigger: 'init',
        prevSha: '',
        newSha: '',
        commitMessage: 'Init/Clone gagal',
        ok: false,
        durationMs,
        output,
      });
      deployStore.patchRuntime(
        depId,
        { status: 'failed', lastError: output.slice(0, 500) },
        entry
      );
      return entry;
    }

    const newSha = (output.match(/FINAL_SHA:([a-fA-F0-9]*)/)?.[1] || '').trim();
    const commitMsg = (output.match(/FINAL_MSG:([^\r\n]*)/)?.[1] || '').trim();
    const entry = buildHistoryEntry({
      trigger: 'init',
      prevSha: '',
      newSha,
      commitMessage: commitMsg || 'Initial clone',
      ok: true,
      durationMs,
      output,
    });
    const now = new Date().toISOString();
    deployStore.patchRuntime(
      depId,
      {
        status: 'synced',
        lastCheckedAt: now,
        lastDeployedAt: now,
        lastLocalSha: newSha,
        lastRemoteSha: newSha,
        lastCommitMsg: commitMsg,
        lastError: undefined,
      },
      entry
    );
    return entry;
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : 'Init gagal', secretList);
    const entry = buildHistoryEntry({
      trigger: 'init',
      prevSha: '',
      newSha: '',
      commitMessage: 'Error saat init',
      ok: false,
      durationMs: Date.now() - startMs,
      output: msg,
    });
    deployStore.patchRuntime(depId, { status: 'failed', lastError: msg.slice(0, 500) }, entry);
    return entry;
  } finally {
    activeLocks.delete(depId);
  }
}

export async function runDeployment(
  depId: string,
  trigger: 'manual' | 'auto' = 'manual'
): Promise<DeployHistoryEntry> {
  if (activeLocks.has(depId)) {
    throw new Error('Proses deploy untuk repo ini sedang berjalan');
  }
  const dep = deployStore.getRawById(depId);
  if (!dep) throw new Error('Konfigurasi deploy tidak ditemukan');

  activeLocks.add(depId);
  const startMs = Date.now();
  const token = deployStore.getToken(dep);
  const { prefix, secretList } = buildGitPrefix(dep, token);

  deployStore.patchRuntime(depId, { status: 'deploying', lastError: undefined });

  const qTarget = shellQuote(dep.targetPath);
  const qBranch = shellQuote(dep.branch);
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const tmpKeepDir = `/tmp/stbpanel-keep-${dep.id.slice(0, 8)}-${stamp}`;
  const qKeep = shellQuote(tmpKeepDir);

  const backupPreserve = (dep.preservePaths || []).map((rel) => {
    const qRel = shellQuote(rel);
    return [
      `if [ -e ${qTarget}/${qRel} ]; then`,
      `  mkdir -p "$(dirname ${qKeep}/${qRel})"`,
      `  cp -a ${qTarget}/${qRel} ${qKeep}/${qRel}`,
      'fi',
    ].join('\n');
  });

  const restorePreserve = (dep.preservePaths || []).map((rel) => {
    const qRel = shellQuote(rel);
    return [
      `if [ -e ${qKeep}/${qRel} ]; then`,
      `  mkdir -p "$(dirname ${qTarget}/${qRel})"`,
      `  cp -a ${qKeep}/${qRel} ${qTarget}/${qRel}`,
      `  echo "PRESERVED:${rel}"`,
      'fi',
    ].join('\n');
  });

  const postCmdLines = (dep.postDeployCommands || []).map(
    (c) => `echo ">>> ${c.replace(/"/g, '\\"')}"\n${c}`
  );
  const chownLine = dep.chownUser
    ? `chown -R ${shellQuote(dep.chownUser)} ${qTarget} 2>&1 || true`
    : 'true';

  const scriptLines = [
    'set -e',
    `if [ ! -d ${qTarget}/.git ]; then echo "NOT_A_GIT_REPO"; exit 10; fi`,
    `git config --global --add safe.directory ${qTarget} 2>/dev/null || true`,
    `cd ${qTarget}`,
    'PREV_SHA=$(git rev-parse HEAD 2>/dev/null || echo "")',
    'echo "PREV_SHA:$PREV_SHA"',
    `mkdir -p ${qKeep}`,
    ...backupPreserve,
    `${prefix} -C ${qTarget} fetch origin ${qBranch} 2>&1`,
    `git -C ${qTarget} checkout -B ${qBranch} origin/${qBranch} 2>&1`,
    `git -C ${qTarget} reset --hard origin/${qBranch} 2>&1`,
    ...restorePreserve,
    `rm -rf ${qKeep}`,
    'export COMPOSER_ALLOW_SUPERUSER=1',
    ...postCmdLines,
    chownLine,
    `echo "FINAL_SHA:$(git -C ${qTarget} rev-parse HEAD 2>/dev/null || echo '')"`,
    `echo "FINAL_MSG:$(git -C ${qTarget} log -1 --format=%s 2>/dev/null || echo '')"`,
  ];

  try {
    const res = await sshPool.exec(dep.deviceId, scriptLines.join('\n'), 180000);
    const output = redactSecrets(`${res.stdout}\n${res.stderr}`.trim(), secretList);
    const prevSha = (output.match(/PREV_SHA:([a-fA-F0-9]*)/)?.[1] || dep.lastLocalSha || '').trim();
    const durationMs = Date.now() - startMs;

    if (res.code !== 0) {
      const entry = buildHistoryEntry({
        trigger,
        prevSha,
        newSha: prevSha,
        commitMessage: 'Deploy gagal',
        ok: false,
        durationMs,
        output,
      });
      deployStore.patchRuntime(
        depId,
        { status: 'failed', lastError: output.slice(0, 500) },
        entry
      );
      return entry;
    }

    const newSha = (output.match(/FINAL_SHA:([a-fA-F0-9]*)/)?.[1] || '').trim();
    const commitMsg = (output.match(/FINAL_MSG:([^\r\n]*)/)?.[1] || '').trim();
    const entry = buildHistoryEntry({
      trigger,
      prevSha,
      newSha,
      commitMessage: commitMsg || 'Deployed',
      ok: true,
      durationMs,
      output,
    });
    const now = new Date().toISOString();
    deployStore.patchRuntime(
      depId,
      {
        status: 'synced',
        lastCheckedAt: now,
        lastDeployedAt: now,
        lastLocalSha: newSha,
        lastRemoteSha: newSha,
        lastCommitMsg: commitMsg,
        lastError: undefined,
      },
      entry
    );
    return entry;
  } catch (err) {
    const msg = redactSecrets(err instanceof Error ? err.message : 'Deploy gagal', secretList);
    const entry = buildHistoryEntry({
      trigger,
      prevSha: dep.lastLocalSha || '',
      newSha: dep.lastLocalSha || '',
      commitMessage: 'Error saat deploy',
      ok: false,
      durationMs: Date.now() - startMs,
      output: msg,
    });
    deployStore.patchRuntime(depId, { status: 'failed', lastError: msg.slice(0, 500) }, entry);
    return entry;
  } finally {
    activeLocks.delete(depId);
  }
}

export async function rollbackDeployment(
  depId: string,
  targetShaRaw?: string
): Promise<DeployHistoryEntry> {
  if (activeLocks.has(depId)) {
    throw new Error('Proses deploy untuk repo ini sedang berjalan');
  }
  const dep = deployStore.getRawById(depId);
  if (!dep) throw new Error('Konfigurasi deploy tidak ditemukan');

  let targetSha = targetShaRaw ? assertValidGitSha(targetShaRaw) : '';
  if (!targetSha) {
    const prevSuccess = dep.history.find((h) => h.ok && h.prevSha && h.prevSha !== h.newSha);
    if (!prevSuccess) {
      throw new Error('Tidak ada commit sebelumnya di riwayat untuk rollback');
    }
    targetSha = assertValidGitSha(prevSuccess.prevSha);
  }

  activeLocks.add(depId);
  const startMs = Date.now();
  deployStore.patchRuntime(depId, { status: 'deploying', lastError: undefined });

  const qTarget = shellQuote(dep.targetPath);
  const qSha = shellQuote(targetSha);
  const postCmdLines = (dep.postDeployCommands || []).map(
    (c) => `echo ">>> ${c.replace(/"/g, '\\"')}"\n${c}`
  );
  const chownLine = dep.chownUser
    ? `chown -R ${shellQuote(dep.chownUser)} ${qTarget} 2>&1 || true`
    : 'true';

  const scriptLines = [
    'set -e',
    `if [ ! -d ${qTarget}/.git ]; then echo "NOT_A_GIT_REPO"; exit 10; fi`,
    `cd ${qTarget}`,
    'PREV_SHA=$(git rev-parse HEAD 2>/dev/null || echo "")',
    'echo "PREV_SHA:$PREV_SHA"',
    `git -C ${qTarget} reset --hard ${qSha} 2>&1`,
    'export COMPOSER_ALLOW_SUPERUSER=1',
    ...postCmdLines,
    chownLine,
    `echo "FINAL_SHA:$(git -C ${qTarget} rev-parse HEAD 2>/dev/null || echo '')"`,
    `echo "FINAL_MSG:$(git -C ${qTarget} log -1 --format=%s 2>/dev/null || echo '')"`,
  ];

  try {
    const res = await sshPool.exec(dep.deviceId, scriptLines.join('\n'), 180000);
    const output = `${res.stdout}\n${res.stderr}`.trim();
    const prevSha = (output.match(/PREV_SHA:([a-fA-F0-9]*)/)?.[1] || '').trim();
    const durationMs = Date.now() - startMs;

    if (res.code !== 0) {
      const entry = buildHistoryEntry({
        trigger: 'rollback',
        prevSha,
        newSha: prevSha,
        commitMessage: `Rollback ke ${targetSha.slice(0, 7)} gagal`,
        ok: false,
        durationMs,
        output,
      });
      deployStore.patchRuntime(depId, { status: 'failed', lastError: output.slice(0, 500) }, entry);
      return entry;
    }

    const newSha = (output.match(/FINAL_SHA:([a-fA-F0-9]*)/)?.[1] || targetSha).trim();
    const commitMsg = (output.match(/FINAL_MSG:([^\r\n]*)/)?.[1] || '').trim();
    const entry = buildHistoryEntry({
      trigger: 'rollback',
      prevSha,
      newSha,
      commitMessage: `Rollback: ${commitMsg}`,
      ok: true,
      durationMs,
      output,
    });
    const now = new Date().toISOString();
    deployStore.patchRuntime(
      depId,
      {
        status: dep.lastRemoteSha && newSha !== dep.lastRemoteSha ? 'update_available' : 'synced',
        lastDeployedAt: now,
        lastLocalSha: newSha,
        lastCommitMsg: commitMsg,
        lastError: undefined,
      },
      entry
    );
    return entry;
  } finally {
    activeLocks.delete(depId);
  }
}

export async function getGitCommits(dep: StoredDeployment): Promise<GitCommitInfo[]> {
  const qTarget = shellQuote(dep.targetPath);
  const cmd = [
    `if [ ! -d ${qTarget}/.git ]; then exit 0; fi`,
    `git -C ${qTarget} log -n 15 --format="%H|%h|%an|%ai|%s" 2>/dev/null || true`,
  ].join('\n');

  const res = await sshPool.exec(dep.deviceId, cmd, 12000);
  const commits: GitCommitInfo[] = [];
  for (const line of res.stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('|');
    if (parts.length < 5) continue;
    commits.push({
      sha: parts[0].trim(),
      shortSha: parts[1].trim(),
      author: parts[2].trim(),
      date: parts[3].trim(),
      subject: parts.slice(4).join('|').trim(),
    });
  }
  return commits;
}
