/* Git safety.

   The rule this file exists to enforce: Autopilot may add commits, and may do nothing else
   to the repository. It does not stash, reset, clean, force-push, rewrite history, or
   merge. If the working tree holds work Autopilot did not create, it stops and says so,
   because the alternative — deciding on the user's behalf what is safe to discard — is the
   one failure this system must never have. */

import { run, runOrThrow, ProcessError } from './process.mjs';

const FORBIDDEN = [
  /^reset$/, /^clean$/, /^rebase$/, /^filter-branch$/, /^merge$/, /^cherry-pick$/, /^reflog$/
];

export class GitSafetyError extends Error {
  constructor(message, details = {}) { super(message); this.name = 'GitSafetyError'; this.details = details; }
}

export function makeGit(cwd) {
  const git = async (args, options = {}) => {
    if (FORBIDDEN.some((pattern) => pattern.test(args[0]))) {
      throw new GitSafetyError(`Autopilot may not run "git ${args[0]}"`);
    }
    if (args.includes('--force') || args.includes('-f') || args.includes('--force-with-lease')) {
      throw new GitSafetyError(`Autopilot may not run a forced git operation: git ${args.join(' ')}`);
    }
    return run(['git', ...args], { cwd, timeoutSeconds: 120, ...options });
  };
  git.orThrow = async (args, options = {}) => {
    const result = await git(args, options);
    if (result.spawnError) throw new ProcessError(`could not run git: ${result.spawnError}`, result);
    if (result.code !== 0) throw new ProcessError(`git ${args.join(' ')} failed: ${result.stderr.trim() || result.stdout.trim()}`, result);
    return result;
  };
  git.cwd = cwd;
  return git;
}

export async function isRepository(git) {
  const result = await git(['rev-parse', '--is-inside-work-tree']);
  return result.code === 0 && result.stdout.trim() === 'true';
}

export async function currentBranch(git) {
  const result = await git.orThrow(['rev-parse', '--abbrev-ref', 'HEAD']);
  return result.stdout.trim();
}

export async function headCommit(git) {
  const result = await git(['rev-parse', 'HEAD']);
  return result.code === 0 ? result.stdout.trim() : null;
}

/* Porcelain v1, NUL-separated, so a filename containing a newline cannot forge an entry. */
export async function dirtyPaths(git) {
  const result = await git.orThrow(['status', '--porcelain=v1', '-z', '--untracked-files=normal']);
  const out = [];
  const fields = result.stdout.split('\0');
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i];
    if (field === '') continue;
    const code = field.slice(0, 2);
    out.push({ code, path: field.slice(3) });
    /* A rename carries its source in the next field. */
    if (code[0] === 'R' || code[0] === 'C') i += 1;
  }
  return out;
}

/* Called before a phase begins. Anything at all in the working tree is treated as the
   user's, because Autopilot has not written anything yet and so cannot own it. */
export async function assertSafeToStart(git, config, { allowDirty = false } = {}) {
  if (!await isRepository(git)) {
    throw new GitSafetyError(`${git.cwd} is not a Git repository`);
  }
  const branch = await currentBranch(git);
  if (config.git.protected_branches.includes(branch)) {
    throw new GitSafetyError(`Autopilot will not run on the protected branch "${branch}"`, { branch });
  }
  if (branch !== config.git.branch) {
    throw new GitSafetyError(
      `Autopilot is configured for branch "${config.git.branch}" but the repository is on "${branch}". `
      + 'Switch branches yourself, or change git.branch in .hearth/config.json.',
      { branch, expected: config.git.branch }
    );
  }
  const dirty = await dirtyPaths(git);
  if (dirty.length > 0 && !allowDirty) {
    throw new GitSafetyError(
      'the working tree has changes Autopilot did not make. Commit, or set them aside yourself, '
      + 'and run again. Autopilot will not stash, reset or discard them.',
      { branch, dirty: dirty.map((entry) => `${entry.code} ${entry.path}`) }
    );
  }
  return { branch, head: await headCommit(git) };
}

/* One atomic commit per passed phase. `git add -A` is scoped by the clean-tree guarantee
   above: at this point everything in the tree was written during this phase. */
export async function commitPhase(git, { message, allowEmpty = false }) {
  await git.orThrow(['add', '-A']);
  const staged = await git(['diff', '--cached', '--quiet']);
  if (staged.code === 0 && !allowEmpty) {
    return { committed: false, reason: 'the phase produced no changes to commit', sha: await headCommit(git) };
  }
  const result = await git(['commit', '-m', message]);
  if (result.code !== 0) {
    throw new ProcessError(`git commit failed: ${result.stderr.trim() || result.stdout.trim()}`, result);
  }
  return { committed: true, sha: await headCommit(git) };
}

export async function push(git, { remote, branch }) {
  const result = await git(['push', remote, `HEAD:refs/heads/${branch}`]);
  return {
    pushed: result.code === 0,
    detail: result.code === 0 ? result.stdout.trim() : (result.stderr.trim() || result.stdout.trim())
  };
}

export async function diffSince(git, sha, { stat = false } = {}) {
  const args = stat ? ['diff', '--stat', `${sha}..HEAD`] : ['diff', `${sha}..HEAD`];
  const result = await git(args);
  return result.code === 0 ? result.stdout : '';
}

export async function workingDiff(git, { stat = false } = {}) {
  const args = stat ? ['diff', 'HEAD', '--stat'] : ['diff', 'HEAD'];
  const tracked = await git(args);
  const untracked = await git(['ls-files', '--others', '--exclude-standard']);
  const list = untracked.code === 0 ? untracked.stdout.trim() : '';
  return `${tracked.code === 0 ? tracked.stdout : ''}${list ? `\n--- untracked files ---\n${list}\n` : ''}`;
}

export async function recentLog(git, count = 15) {
  const result = await git(['log', `-${count}`, '--oneline', '--no-decorate']);
  return result.code === 0 ? result.stdout.trim() : '';
}

/* Tracked paths, NUL-separated so a filename containing a newline cannot forge an entry.
   Tracked only, deliberately: a dependency tree or a build output is not something a planner
   should be told to weigh. */
export async function trackedFiles(git) {
  const result = await git(['ls-files', '-z']);
  if (result.code !== 0) return [];
  return result.stdout.split('\0').filter((entry) => entry !== '');
}
