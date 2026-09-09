/* One browser suite at a time.

   Two files in this suite drive a real Chrome — `browser-smoke.mjs`, which clears storage
   and walks the first meeting, and `browser-navigation.mjs`, which seeds a returning Hearth
   and walks the shell. `node --test` runs the suite's files in parallel, and a separate tab
   is not enough to keep them apart: localStorage belongs to the origin, so both tabs on the
   same `file://` app share one store and each `clear()` lands under the other's feet.

   Whichever loses reports a failure that has nothing to do with the code, which is the worst
   kind of failing test — it teaches people to re-run rather than to read.

   So they take turns. An exclusive file, created with `wx`, is the whole mechanism; a lock
   left behind by a killed process goes stale after a few minutes and is taken over rather
   than waited on forever. */
import { openSync, closeSync, unlinkSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LOCK = join(tmpdir(), 'hearth-browser-suite.lock');
const STALE_MS = 5 * 60 * 1000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function stale() {
  try {
    if (Date.now() - statSync(LOCK).mtimeMs < STALE_MS) return false;
    // The holder may simply be gone. A pid that no longer exists cannot be waiting on anything.
    const pid = Number(readFileSync(LOCK, 'utf8').split('\n')[0]);
    if (Number.isFinite(pid) && pid > 0) { try { process.kill(pid, 0); return false; } catch (e) { return true; } }
    return true;
  } catch (e) { return false; }
}

export async function acquireBrowserLock(label, { timeoutMs = 20 * 60 * 1000 } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    try {
      const handle = openSync(LOCK, 'wx');
      closeSync(handle);
      writeFileSync(LOCK, `${process.pid}\n${label}\n${new Date().toISOString()}\n`);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        try { unlinkSync(LOCK); } catch (e) { /* already gone is the state we wanted */ }
      };
      process.once('exit', release);
      return release;
    } catch (error) {
      if (error && error.code !== 'EEXIST') throw error;
      if (stale()) { try { unlinkSync(LOCK); } catch (e) {} continue; }
      if (Date.now() > until) throw new Error(`${label} waited too long for the browser suite lock`);
      await sleep(400);
    }
  }
}
