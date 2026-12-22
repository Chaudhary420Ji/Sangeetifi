import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DAEMON_SCRIPT = path.join(__dirname, 'extractor_daemon.py');

let proc = null;
let ready = false;
let readyPromise = null;
let stdoutBuffer = '';
let nextReqId = 1;
const pending = new Map();
let daemonUnavailable = false;
let activePythonCmd = null;

function rejectAllPending(reason) {
  for (const [, entry] of pending) {
    clearTimeout(entry.timer);
    entry.reject(new Error(reason));
  }
  pending.clear();
}

function handleStdoutChunk(chunk) {
  stdoutBuffer += chunk.toString('utf8');
  let nl;
  while ((nl = stdoutBuffer.indexOf('\n')) >= 0) {
    const line = stdoutBuffer.slice(0, nl).trim();
    stdoutBuffer = stdoutBuffer.slice(nl + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg.ready) {
      ready = true;
      continue;
    }
    const entry = pending.get(msg.id);
    if (!entry) continue;
    pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.ok) entry.resolve(msg);
    else entry.reject(new Error(msg.error || 'Daemon extraction failed'));
  }
}

async function trySpawn(cmd) {
  return new Promise((resolve) => {
    const child = spawn(cmd, [DAEMON_SCRIPT], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(bootTimer);
      resolve(ok ? child : null);
    };
    const bootTimer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch { /* ignore */ }
      finish(false);
    }, 10_000);

    let bootBuf = '';
    const onBootData = (d) => {
      bootBuf += d.toString('utf8');
      if (bootBuf.includes('"ready": true') || bootBuf.includes('"ready":true')) {
        child.stdout.off('data', onBootData);
        // Feed any trailing bytes into the normal handler
        const nlIdx = bootBuf.indexOf('\n');
        if (nlIdx >= 0 && nlIdx + 1 < bootBuf.length) {
          handleStdoutChunk(Buffer.from(bootBuf.slice(nlIdx + 1)));
        }
        finish(true);
      }
    };
    child.stdout.on('data', onBootData);
    child.once('error', () => finish(false));
    child.once('exit', () => finish(false));
  });
}

async function ensureDaemon() {
  if (daemonUnavailable) return null;
  if (proc && ready && !proc.killed) return proc;
  if (readyPromise) return readyPromise;

  readyPromise = (async () => {
    const cmds = activePythonCmd ? [activePythonCmd] : ['python3', 'python'];
    for (const cmd of cmds) {
      const child = await trySpawn(cmd);
      if (child) {
        activePythonCmd = cmd;
        proc = child;
        ready = true;
        stdoutBuffer = '';
        child.stdout.on('data', handleStdoutChunk);
        child.stderr.on('data', () => {
          // keep pipe drained so child never blocks
        });
        child.on('exit', () => {
          proc = null;
          ready = false;
          rejectAllPending('Extractor daemon exited');
        });
        return child;
      }
    }
    daemonUnavailable = true;
    return null;
  })().finally(() => {
    readyPromise = null;
  });

  return readyPromise;
}

export async function warmExtractorDaemon() {
  await ensureDaemon().catch(() => null);
}

/**
 * Extracts audio (all quality tiers) + 720p video + metadata in ONE warm call.
 */
export async function extractBundleWithDaemon(videoId, cookiesPath, timeoutMs = 45_000) {
  const child = await ensureDaemon();
  if (!child) return null;

  const id = nextReqId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      // Restart stuck daemon cleanly
      try {
        child.kill('SIGTERM');
      } catch { /* ignore */ }
      reject(new Error(`Extractor timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    pending.set(id, { resolve, reject, timer });
    try {
      child.stdin.write(
        `${JSON.stringify({ id, videoId, cookiesPath: cookiesPath || null })}\n`,
      );
    } catch (err) {
      pending.delete(id);
      clearTimeout(timer);
      reject(err);
    }
  });
}
