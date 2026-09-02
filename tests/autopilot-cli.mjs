/* Dry-run, the CLI boundary, and the two layers that stand between an agent's answer and
   Autopilot believing it: how a Claude invocation is built, and how structured output is
   extracted and validated. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { autopilot } from '../.hearth/lib/orchestrator.mjs';
import * as codex from '../.hearth/lib/providers/codex.mjs';
import * as claude from '../.hearth/lib/providers/claude.mjs';
import { READ_ONLY, WORKSPACE_WRITE, capabilityFor } from '../.hearth/lib/capabilities.mjs';
import { extractJson, validateAudit, validateImplementation, validatePlan, SchemaError } from '../.hearth/lib/schema.mjs';
import { loadConfig } from '../.hearth/lib/config.mjs';
import { makeSandbox, scriptedRunner, roadmapOf, phase, json, PLAN_OK, REPORT_OK, AUDIT_PASS } from './support/autopilot-sandbox.mjs';

function withSandbox(options, body) {
  const sandbox = makeSandbox(options);
  return Promise.resolve(body(sandbox)).finally(() => sandbox.cleanup());
}

const IMPLEMENTED = { ...REPORT_OK, writes: { 'src/thing.js': 'export const thing = true;\n' } };

/* ---- dry run ---- */

test('a dry run selects the next phase and changes nothing at all', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01'), phase('phase-02')) }, async (sandbox) => {
    const before = sandbox.head();
    const runAgent = scriptedRunner({}, sandbox);

    const result = await autopilot(sandbox.config, { dryRun: true, runAgent });

    assert.equal(result.outcome, 'dry_run');
    assert.equal(result.plan.phase.id, 'phase-01');
    assert.deepEqual(result.plan.counts, { pending: 2, in_progress: 0, completed: 0, blocked: 0, total: 2 });
    assert.equal(result.plan.verify_command, 'node verify.mjs');
    assert.ok(result.plan.would_run.includes('planner'));
    assert.ok(result.plan.git.never.includes('force push'));

    assert.equal(runAgent.calls.length, 0, 'a dry run launches no agents');
    assert.equal(sandbox.head(), before, 'a dry run commits nothing');
    assert.equal(sandbox.git(['status', '--porcelain']).trim(), '', 'a dry run writes nothing into the tree');
    assert.equal(existsSync(join(sandbox.root, '.hearth/state.json')), false, 'a dry run does not even create state');
    assert.equal(existsSync(join(sandbox.root, '.hearth/runs')), false, 'a dry run opens no run directory');
    assert.equal(readFileSync(join(sandbox.root, 'docs/HEARTH_ROADMAP.yaml'), 'utf8').includes('completed'), false);
  });
});

test('a dry run reports a dirty tree as the stop it would be', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    sandbox.writeFile('README.md', 'edited\n');
    const result = await autopilot(sandbox.config, { dryRun: true, runAgent: scriptedRunner({}, sandbox) });
    assert.equal(result.outcome, 'blocked');
    assert.match(result.reason, /changes Autopilot did not make/);
  });
});

test('a dry run reports an empty roadmap without inventing a phase', async () => {
  await withSandbox({ roadmap: 'version: 1\nphases: []\n' }, async (sandbox) => {
    const result = await autopilot(sandbox.config, { dryRun: true, runAgent: scriptedRunner({}, sandbox) });
    assert.equal(result.outcome, 'nothing_to_do');
  });
});

test('a dry run against a named phase selects that phase', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01'), phase('phase-02')) }, async (sandbox) => {
    const result = await autopilot(sandbox.config, { dryRun: true, phaseId: 'phase-02', runAgent: scriptedRunner({}, sandbox) });
    assert.equal(result.plan.phase.id, 'phase-02');
  });
});

/* ---- the CLI itself ---- */

function cli(args, expectFailure = false) {
  try {
    return execFileSync('node', ['.hearth/autopilot.mjs', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (!expectFailure) throw error;
    return `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
}

test('status reports the roadmap, the branch and the working tree', () => {
  const output = cli(['status']);
  assert.match(output, /Hearth Autopilot/);
  assert.match(output, /Completed:\s+\d+ \/ \d+/);
  assert.match(output, /Status:\s+\w+/);
  assert.match(output, /Attempts:\s+\d+ \/ \d+/);
  assert.match(output, /Last verified:/);
  assert.match(output, /Next action:/);
  assert.match(output, /Branch:/);
});

test('the help text names only commands that exist', () => {
  const output = cli(['--help']);
  for (const command of ['status', 'dry-run', 'run --once', 'run --phase', 'unblock']) {
    assert.ok(output.includes(command), `${command} is missing from the help`);
  }
});

test('an unknown option is refused rather than ignored', () => {
  const output = cli(['run', '--yolo'], true);
  assert.match(output, /unknown option "--yolo"/);
});

/* ---- the provider boundary ---- */

test('each provider builds one argument per value, and never interpolates a shell', () => {
  const config = loadConfig('/nonexistent.json', { repo_root: '.' });
  const settings = { ...codex.defaultSettings(), executable: 'codex' };
  const argv = codex.buildArgv({ settings, capability: READ_ONLY, cwd: '/repo', prompt: 'the prompt; rm -rf /', lastMessagePath: '/tmp/last.txt' });
  assert.equal(argv.at(-1), 'the prompt; rm -rf /', 'the prompt is one argument');
  assert.ok(argv.includes('exec'));
  assert.equal(argv[argv.indexOf('-C') + 1], '/repo');
  assert.equal(config.agent.provider, 'auto');
});

test('READ_ONLY and WORKSPACE_WRITE map to a real constraint in each provider', () => {
  const codexSettings = { ...codex.defaultSettings() };
  const read = codex.buildArgv({ settings: codexSettings, capability: READ_ONLY, cwd: '/r', prompt: 'x', lastMessagePath: '/tmp/l' });
  const write = codex.buildArgv({ settings: codexSettings, capability: WORKSPACE_WRITE, cwd: '/r', prompt: 'x', lastMessagePath: '/tmp/l' });
  assert.equal(read[read.indexOf('-s') + 1], 'read-only');
  assert.equal(write[write.indexOf('-s') + 1], 'workspace-write');

  const claudeSettings = { ...claude.defaultSettings() };
  const cRead = claude.buildArgv({ settings: claudeSettings, capability: READ_ONLY, prompt: 'x' });
  const cWrite = claude.buildArgv({ settings: claudeSettings, capability: WORKSPACE_WRITE, prompt: 'x' });
  assert.equal(cRead[cRead.indexOf('--permission-mode') + 1], 'plan');
  assert.equal(cWrite[cWrite.indexOf('--permission-mode') + 1], 'acceptEdits');
  assert.ok(cRead.includes('--disallowed-tools'), 'read-only names the write tools it forbids');
  assert.equal(cRead[cRead.indexOf('--allowed-tools') + 1].includes('Write'), false);
  assert.ok(cWrite[cWrite.indexOf('--allowed-tools') + 1].includes('Edit'));
});

test('no provider can be asked for a capability outside the two Autopilot defines', () => {
  for (const provider of [codex, claude]) {
    assert.equal(provider.supports('DANGER_FULL_ACCESS'), false);
    assert.equal(provider.supports('ADMIN'), false);
    assert.throws(() => provider.buildArgv({ settings: provider.defaultSettings(), capability: 'DANGER_FULL_ACCESS', cwd: '/r', prompt: 'x', lastMessagePath: '/tmp/l' }), /cannot enforce/);
  }
});

test('the role-to-capability map is fixed, and gives no role more than it needs', () => {
  assert.equal(capabilityFor('planner'), READ_ONLY);
  assert.equal(capabilityFor('auditor'), READ_ONLY);
  assert.equal(capabilityFor('implementer'), WORKSPACE_WRITE);
  assert.equal(capabilityFor('repairer'), WORKSPACE_WRITE);
  assert.throws(() => capabilityFor('committer'), /no capability is defined/);
});

test('codex is run without persisting a session, so no role can resume another', () => {
  const argv = codex.buildArgv({ settings: codex.defaultSettings(), capability: READ_ONLY, cwd: '/r', prompt: 'x', lastMessagePath: '/tmp/l' });
  assert.ok(argv.includes('--ephemeral'));
  const claudeArgv = claude.buildArgv({ settings: claude.defaultSettings(), capability: READ_ONLY, prompt: 'x' });
  assert.equal(claudeArgv.includes('--session-id'), false, 'no session id is ever supplied');
  assert.equal(claudeArgv.includes('--resume'), false);
});

test('each provider extracts its own output shape, and the orchestrator sees only text', () => {
  assert.equal(claude.extractOutput({ stdout: '{"type":"result","result":"the answer"}' }).text, 'the answer');
  assert.equal(claude.extractOutput({ stdout: 'plain text' }).text, 'plain text');
  /* The runner already prefixes "the <role> session failed:", so the provider contributes
     only the detail. It prefers the readable `result` sentence and falls back to `subtype`. */
  assert.equal(claude.failureFrom({ stdout: '{"is_error":true,"subtype":"max_turns"}' }), 'max_turns');
  assert.equal(claude.failureFrom({ stdout: '{"is_error":true,"subtype":"success","result":"rate limited"}' }), 'rate limited');
  assert.equal(claude.failureFrom({ stdout: '{"is_error":false,"result":"fine"}' }), null);

  const events = ['{"item":{"text":"first"}}', 'not json', '{"item":{"text":"final"}}'].join('\n');
  assert.equal(codex.extractOutput({ stdout: events, lastMessagePath: '/nonexistent/none.txt' }).text, 'final');
  assert.equal(codex.metadataFrom({ stdout: events }).events, 2);
});

/* ---- structured output ---- */

test('JSON is found inside the prose agents actually produce', () => {
  assert.deepEqual(extractJson('Sure!\n\n```json\n{"a":1}\n```\n\nHope that helps.'), { a: 1 });
  assert.deepEqual(extractJson('```\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(extractJson('Result: {"a":3}'), { a: 3 });
  assert.deepEqual(extractJson('{"a": "a } brace in a string"}'), { a: 'a } brace in a string' });
  assert.deepEqual(extractJson('```json\n{"a":1}\n```\nand then\n```json\n{"a":2}\n```'), { a: 2 },
    'the last fenced block wins, so a worked example does not beat the answer');
});

test('output with no usable JSON is refused rather than half-read', () => {
  for (const text of ['', 'no json here', '{ truncated', '[1,2,3]', '```json\n[]\n```']) {
    assert.throws(() => extractJson(text), SchemaError, `${JSON.stringify(text)} should have been refused`);
  }
});

test('an audit verdict is validated exactly, and confidence must be a real number in range', () => {
  assert.equal(validateAudit({ verdict: 'PASS', issues: [], confidence: 1, summary: 'ok' }).verdict, 'PASS');
  for (const raw of [
    { verdict: 'pass', issues: [], confidence: 1, summary: 'ok' },
    { verdict: 'APPROVED', issues: [], confidence: 1, summary: 'ok' },
    { verdict: true, issues: [], confidence: 1, summary: 'ok' },
    { verdict: 'PASS', issues: [], summary: 'ok' },
    { verdict: 'PASS', issues: [], confidence: '0.9', summary: 'ok' },
    { verdict: 'PASS', issues: [], confidence: 1.4, summary: 'ok' },
    { verdict: 'PASS', issues: [], confidence: 1, summary: '' }
  ]) {
    assert.throws(() => validateAudit(raw), SchemaError, `${JSON.stringify(raw)} should have been refused`);
  }
});

test('a plan and a report are validated, and a stop must say why it stopped', () => {
  assert.equal(validatePlan(PLAN_OK).blocked, false);
  assert.throws(() => validatePlan({ blocked: false }), /specification_markdown/);
  assert.throws(() => validatePlan({ blocked: true }), /blocked_reason/);
  assert.equal(validatePlan({ blocked: true, blocked_reason: 'a product decision' }).blocked, true);

  assert.equal(validateImplementation(REPORT_OK).status, 'implemented');
  assert.throws(() => validateImplementation({ status: 'done' }), /"status" must be/);
  assert.throws(() => validateImplementation({ status: 'blocked' }), /blocked_reason/);
  assert.throws(() => validateImplementation({ status: 'implemented' }), /summary/);
});

test('the prompt templates hold no placeholder the orchestrator never fills', async () => {
  await withSandbox({ roadmap: roadmapOf(phase('phase-01')) }, async (sandbox) => {
    const runAgent = scriptedRunner({
      planner: [PLAN_OK], implementer: [IMPLEMENTED], repairer: [IMPLEMENTED],
      auditor: [json({ verdict: 'RETRY', issues: [{ severity: 'blocking', description: 'x', evidence: 'y' }], confidence: 0.9, summary: 'no' }), AUDIT_PASS]
    }, sandbox);
    await autopilot(sandbox.config, { once: true, runAgent });
    for (const call of runAgent.calls) {
      const leftover = call.prompt.match(/\{\{[A-Z_]+\}\}/g);
      assert.equal(leftover, null, `the ${call.role} prompt still contained ${leftover?.join(', ')}`);
    }
    assert.equal(runAgent.calls.length, 5, 'every role was exercised');
  });
});
