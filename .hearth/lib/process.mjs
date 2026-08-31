/* One place where subprocesses are spawned, so that timeout, capture and exit-code
   handling are properties of the system rather than of whichever call site remembered. */

import { spawn } from 'node:child_process';

export class ProcessError extends Error {
  constructor(message, result) { super(message); this.name = 'ProcessError'; this.result = result; }
}

export function run(argv, { cwd = process.cwd(), timeoutSeconds = 600, input = null, env = process.env } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    let child;
    try {
      child = spawn(argv[0], argv.slice(1), { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      resolve({ argv, code: null, signal: null, stdout: '', stderr: String(error.message), timedOut: false, spawnError: String(error.message), durationMs: 0 });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const timer = timeoutSeconds > 0
      ? setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutSeconds * 1000)
      : null;

    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });

    const finish = (code, signal, spawnError = null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ argv, code, signal, stdout, stderr, timedOut, spawnError, durationMs: Date.now() - started });
    };

    child.on('error', (error) => finish(null, null, String(error.message)));
    child.on('close', (code, signal) => finish(code, signal));

    if (input !== null) {
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }
  });
}

export async function runOrThrow(argv, options) {
  const result = await run(argv, options);
  if (result.spawnError) throw new ProcessError(`could not run ${argv[0]}: ${result.spawnError}`, result);
  if (result.timedOut) throw new ProcessError(`${argv.join(' ')} timed out`, result);
  if (result.code !== 0) {
    throw new ProcessError(`${argv.join(' ')} exited ${result.code}: ${result.stderr.trim() || result.stdout.trim()}`, result);
  }
  return result;
}
