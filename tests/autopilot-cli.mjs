/* Dry-run, the CLI boundary, and the two layers that stand between an agent's answer and
   Autopilot believing it: how a Claude invocation is built, and how structured output is
   extracted and validated. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { autopilot } from '../.hearth/lib/orchestrator.mjs';
import { buildArgv, unwrapOutput } from '../.hearth/lib/runner.mjs';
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

/* ---- the Claude invocation ---- */

test('the invocation is built from configuration, one argument per value, with no shell', () => {
  const config = loadConfig('/nonexistent.json', { repo_root: '.' });
  const argv = buildArgv(config, 'planner', 'the prompt; rm -rf /');
  assert.equal(argv[0], 'claude');
  assert.equal(argv.at(-1), 'the prompt; rm -rf /', 'the prompt is one argument and is never interpolated');
  assert.ok(argv.includes('--model') && argv.includes('claude-opus-5'));
  assert.ok(argv.includes('--max-turns') && argv.includes('40'));
  assert.ok(argv.includes('--output-format') && argv.includes('json'));
  assert.ok(argv.includes('--allowed-tools'));
  assert.equal(argv.includes('--dangerously-skip-permissions'), false);
});

test('each role gets its own turn limit, tools and permission mode', () => {
  const config = loadConfig('/nonexistent.json', { repo_root: '.' });
  const planner = buildArgv(config, 'planner', 'x');
  const implementer = buildArgv(config, 'implementer', 'x');
  assert.equal(planner[planner.indexOf('--allowed-tools') + 1].includes('Write'), false,
    'the planner may not write to the repository');
  assert.equal(planner[planner.indexOf('--allowed-tools') + 1].includes('Edit'), false);
  assert.ok(implementer[implementer.indexOf('--allowed-tools') + 1].includes('Edit'));
  assert.notEqual(planner[planner.indexOf('--max-turns') + 1], implementer[implementer.indexOf('--max-turns') + 1]);
});

test('a flag set to null is omitted, so a CLI rename costs a config edit and not a code change', () => {
  const config = loadConfig('/nonexistent.json', {
    repo_root: '.',
    claude: { flags: { print: '--print', model: null, max_turns: '--turns', output_format: null, allowed_tools: null, permission_mode: null } }
  });
  const argv = buildArgv(config, 'auditor', 'x');
  assert.deepEqual(argv, ['claude', '--print', '--turns', '60', 'x']);
});

test('extra arguments are appended, and the prompt still comes last', () => {
  const config = loadConfig('/nonexistent.json', { repo_root: '.', claude: { extra_args: ['--verbose'] } });
  const argv = buildArgv(config, 'auditor', 'the prompt');
  assert.equal(argv.at(-1), 'the prompt');
  assert.equal(argv.at(-2), '--verbose');
});

test('the CLI JSON envelope is unwrapped, and anything else falls through as text', () => {
  assert.equal(unwrapOutput('{"type":"result","result":"the answer"}').text, 'the answer');
  assert.equal(unwrapOutput('plain text').text, 'plain text');
  assert.equal(unwrapOutput('  ').text, '');
  assert.equal(unwrapOutput('{"no_result_field":1}').text, '{"no_result_field":1}');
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
