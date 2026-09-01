/* The roadmap is the only thing that tells Autopilot what to build, and Autopilot then
   acts on it unattended. So the failure mode that matters here is not "the parser is
   incomplete" — it is "the parser read something other than what the human wrote and
   nobody found out". Every test below is about that: the reader either produces exactly
   the roadmap on disk, or it refuses. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lintFile } from '../.hearth/lib/lint.mjs';
import { parseYaml, YamlError } from '../.hearth/lib/yaml.mjs';
import {
  parseRoadmap, selectNextPhase, dependenciesMet, counts, updatePhaseFields, RoadmapError
} from '../.hearth/lib/roadmap.mjs';

const ROADMAP = `version: 1
phases:
  - id: phase-01
    name: First
    objective: >
      A folded objective
      across two lines.
    status: completed
    depends_on: []
    acceptance_criteria:
      - One
      - Two
    notes: ""
  - id: phase-02
    name: Second
    objective: Short form.
    status: pending
    depends_on:
      - phase-01
    acceptance_criteria: []
    notes: "context"
`;

test('the reader produces exactly the roadmap that was written', () => {
  const roadmap = parseRoadmap(ROADMAP);
  assert.equal(roadmap.phases.length, 2);
  const [first, second] = roadmap.phases;
  assert.equal(first.id, 'phase-01');
  assert.equal(first.objective, 'A folded objective across two lines.');
  assert.deepEqual(first.acceptance_criteria, ['One', 'Two']);
  assert.deepEqual(first.depends_on, []);
  assert.equal(first.notes, '');
  assert.equal(second.notes, 'context');
  assert.deepEqual(second.depends_on, ['phase-01']);
  assert.deepEqual(counts(roadmap), { pending: 1, in_progress: 0, completed: 1, blocked: 0, total: 2 });
});

test('a literal block scalar keeps its line breaks and a folded one does not', () => {
  const doc = parseYaml('a: |\n  one\n  two\nb: >\n  one\n  two\n');
  assert.equal(doc.a, 'one\ntwo\n');
  assert.equal(doc.b, 'one two\n');
  assert.equal(parseYaml('a: |-\n  one\n  two\n').a, 'one\ntwo');
});

test('a quoted sequence entry containing a colon stays a string', () => {
  const doc = parseYaml("a:\n  - 'second: with colon'\n  - plain\n");
  assert.deepEqual(doc.a, ['second: with colon', 'plain']);
});

test('a comment marker inside a quoted value is not a comment', () => {
  assert.equal(parseYaml('a: "one # two"  # real comment\n').a, 'one # two');
});

test('the reader refuses what it does not understand instead of guessing', () => {
  const refused = [
    ['anchors', 'a: &anchor value\n'],
    ['aliases', 'a: *anchor\n'],
    ['tags', 'a: !!str 1\n'],
    ['inline sequences', 'a: [one, two]\n'],
    ['inline mappings', 'a: {one: two}\n'],
    ['multiple documents', '---\na: 1\n'],
    ['tab indentation', 'a:\n\t- one\n'],
    ['merge keys', 'a:\n  <<: b\n']
  ];
  for (const [what, source] of refused) {
    assert.throws(() => parseYaml(source), YamlError, `${what} should have been refused`);
  }
});

test('a duplicate key is an error rather than a silent overwrite', () => {
  assert.throws(() => parseYaml('a: 1\na: 2\n'), /duplicate key/);
});

test('a malformed phase is refused with the field named', () => {
  const cases = [
    ['phases:\n  - id: phase-01\n    name: A\n    status: pending\n', /missing "objective"/],
    ['phases:\n  - id: phase-01\n    name: A\n    objective: B\n    status: nearly\n', /status "nearly" is not one of/],
    ['phases:\n  - id: ../escape\n    name: A\n    objective: B\n    status: pending\n', /must be letters, digits/],
    ['phases:\n  - id: a\n    name: A\n    objective: B\n    status: pending\n  - id: a\n    name: C\n    objective: D\n    status: pending\n', /duplicate phase id/],
    ['phases:\n  - id: a\n    name: A\n    objective: B\n    status: pending\n    surprise: yes\n', /unknown field "surprise"/],
    ['phases:\n  - id: a\n    name: A\n    objective: B\n    status: pending\n    depends_on:\n      - nowhere\n', /depends on unknown phase/]
  ];
  for (const [source, pattern] of cases) {
    assert.throws(() => parseRoadmap(source), pattern);
  }
});

test('an empty roadmap is a valid state, not an error', () => {
  assert.deepEqual(parseRoadmap('version: 1\nphases: []\n').phases, []);
  assert.deepEqual(parseRoadmap('version: 1\n').phases, []);
  assert.throws(() => parseRoadmap(''), RoadmapError);
});

test('the next phase is the first pending one whose dependencies are completed', () => {
  const roadmap = parseRoadmap(ROADMAP);
  assert.equal(selectNextPhase(roadmap).phase.id, 'phase-02');
});

test('a phase waiting on an incomplete dependency is not selected, and says why', () => {
  const roadmap = parseRoadmap(ROADMAP.replace('status: completed', 'status: pending'));
  const selection = selectNextPhase(roadmap);
  assert.equal(selection.phase.id, 'phase-01', 'the dependency itself is still runnable');

  const blocked = parseRoadmap(ROADMAP.replace('status: completed', 'status: blocked'));
  assert.equal(selectNextPhase(blocked).phase, null);
  assert.match(selectNextPhase(blocked).reason, /waiting on a dependency/);
  assert.equal(dependenciesMet(blocked.phases[1], blocked), false);
});

test('a phase left in progress is resumed before a new one is started', () => {
  const roadmap = parseRoadmap(`version: 1
phases:
  - id: phase-01
    name: A
    objective: B
    status: pending
  - id: phase-02
    name: C
    objective: D
    status: in_progress
`);
  assert.equal(selectNextPhase(roadmap).phase.id, 'phase-02');
});

test('a named phase is selected directly, and refused when it cannot run', () => {
  const roadmap = parseRoadmap(ROADMAP);
  assert.equal(selectNextPhase(roadmap, 'phase-02').phase.id, 'phase-02');
  assert.match(selectNextPhase(roadmap, 'phase-01').reason, /already completed/);
  assert.match(selectNextPhase(roadmap, 'nope').reason, /no phase with id/);

  const waiting = parseRoadmap(ROADMAP.replace('status: completed', 'status: pending'));
  assert.match(selectNextPhase(waiting, 'phase-02').reason, /depends on incomplete phases: phase-01/);
});

test('an exhausted roadmap reports completion rather than a phase', () => {
  const roadmap = parseRoadmap(ROADMAP.replace(/status: pending/, 'status: completed'));
  assert.equal(selectNextPhase(roadmap).phase, null);
  assert.match(selectNextPhase(roadmap).reason, /every phase is completed/);
});

test('writing a status back changes only that phase, and keeps the prose around it', () => {
  const updated = updatePhaseFields(ROADMAP, 'phase-02', { status: 'completed', completed_at: '2026-08-31' });
  const roadmap = parseRoadmap(updated);
  assert.equal(roadmap.phases[1].status, 'completed');
  assert.equal(roadmap.phases[1].completed_at, '2026-08-31');
  assert.equal(roadmap.phases[0].status, 'completed', 'the other phase was untouched');
  assert.equal(roadmap.phases[0].objective, 'A folded objective across two lines.');
  assert.ok(updated.includes('acceptance_criteria:'), 'the phase kept its other fields');
});

test('writing back a phase that is not there fails loudly', () => {
  assert.throws(() => updatePhaseFields(ROADMAP, 'phase-99', { status: 'completed' }), /could not locate phase/);
});

test('the roadmap shipped with the repository parses, and every phase in it is executable', () => {
  /* This asserted an empty roadmap until the authoritative phases were written by hand on
     2026-08-31. The durable property was never "no phases" — it was that whatever a person
     put here parses, and is good enough to hand an autonomous engineer. */
  const roadmap = parseRoadmap(readFileSync('docs/HEARTH_ROADMAP.yaml', 'utf8'));
  for (const phase of roadmap.phases) {
    assert.ok(phase.acceptance_criteria.length > 0, `${phase.id} has no acceptance criteria`);
    assert.ok(phase.non_goals.length > 0, `${phase.id} states no non-goals`);
    assert.ok(phase.verification.length > 0, `${phase.id} names no verification`);
  }
  const lint = lintFile('docs/HEARTH_ROADMAP.yaml');
  assert.equal(lint.ok, true, `the shipped roadmap does not pass lint: ${JSON.stringify(lint.phases)}`);
});
