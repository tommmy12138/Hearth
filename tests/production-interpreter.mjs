/* The production interpreter, exactly as the app wires it — answered by fixtures, never by OpenAI.

   Everything here is the code that will run on the iPhone: `HearthIntelligence` from the bridge,
   the runtime, the Responses adapter, the kernel with its policies, the stores and the receipts.
   The only stand-in is OpenAI itself: the adapter's `fetch` is answered by
   `tests/support/openai-fixtures.mjs`, with whole Responses API objects — reasoning items, call
   ids, usage details — so every request is read, and answered, before it could leave the process.

   What this proves is that the wiring is right: the request is the one OpenAI expects, a tool call
   reaches the right Hearth tool, its receipt goes back against the right call id, a question
   survives into the next turn, and nothing the model says — or fails to say — can change Hearth's
   records without a receipt. What it cannot prove is that a real model makes those calls. That is
   the owner's device test. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createWorld, SEED_CONTACTS } from './support/hearth-world.mjs';
import { fixtureTransport, stepPayload, responsePayload, reasoningItem, functionCallItem, ERROR_BODIES } from './support/openai-fixtures.mjs';
import { offlineGuard } from './support/offline-guard.mjs';

const require = createRequire(import.meta.url);
const Instructions = require('../js/agent/hearth-instructions.js');

const ENDPOINT = 'https://hearth.example/intelligence';
const ACCESS = 'test-access-code-8f3a2c91d0';
const recently = () => new Date(Date.now() - 60 * 1000).toISOString();
const call = (name, args) => ({ toolCalls: [{ name, arguments: args }] });
const outputsIn = body => (body.input || []).filter(item => item.type === 'function_call_output');
const lastReceipt = body => { const out = outputsIn(body).pop(); return out ? JSON.parse(out.output) : null; };
const situationOf = body => (body.input || []).filter(item => item.role === 'system').map(item => String(item.content)).join('\n');

function world({ steps, contacts = SEED_CONTACTS(), accessCode = ACCESS } = {}) {
  const transport = fixtureTransport({ steps });
  const built = createWorld({ provider: transport, contacts, endpoint: ENDPOINT });
  if (accessCode) assert.equal(built.intelligence.configure({ endpoint: ENDPOINT, accessCode }).ok, true);
  return { ...built, transport };
}

const meetDaniel = () => [
  call('resolve_person', { reference: 'Daniel' }),
  body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user met him tonight' }),
  body => call('remember_life_context', { mutation_id: 'met-daniel', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }),
  { text: 'I found Daniel Chen in your contacts, added him to My Folks, and kept that you met tonight.' }
];

// ── 1–3: the request ─────────────────────────────────────────────────────────────

test('1 — the request is the one the Responses API expects, sent to the configured address with the access code and no key', async () => {
  const hearth = world({ steps: [{ text: 'Hello.' }] });
  await hearth.intelligence.send('Hi Hearth.');
  const [request] = hearth.transport.requests;

  assert.equal(request.url, ENDPOINT);
  assert.equal(hearth.transport.seen[0].method, 'POST');
  assert.equal(request.headers['content-type'], 'application/json');
  assert.equal(request.headers['x-hearth-access'], ACCESS, 'the proxy’s access code, in its own header');
  assert.equal(request.headers.authorization, undefined, 'the app never sends Authorization: the key is the proxy’s');
  const body = request.body;
  assert.equal(body.store, false);
  assert.deepEqual(body.include, ['reasoning.encrypted_content'],
    'without it, under store: false, a reasoning item cannot be sent back and every tool-using turn fails on its second request');
  assert.equal(body.max_output_tokens, 8000);
  assert.equal(body.parallel_tool_calls, true);
  assert.match(body.instructions, /^You are Hearth\./);
  assert.ok(Array.isArray(body.tools) && body.tools.length > 10);
  assert.deepEqual(body.input.at(-1), { role: 'user', content: 'Hi Hearth.' }, 'the sentence, last, as a user message');
  assert.equal(body.input[0].role, 'system', 'after the small situation block');
  assert.ok(!JSON.stringify(body).includes(ACCESS), 'the access code is never in the body');
});

test('2 — the interpreter is gpt-5.6-terra unless someone configures another', async () => {
  const hearth = world({ steps: [{ text: 'Hello.' }, { text: 'Hello again.' }] });
  await hearth.intelligence.send('Hi.');
  assert.equal(hearth.transport.requests[0].body.model, 'gpt-5.6-terra');
  assert.equal(hearth.intelligence.describeSetup().thinking.model, 'gpt-5.6-terra');
  assert.equal(hearth.intelligence.describeSetup().thinking.interpreter, 'openai-responses');

  hearth.intelligence.configure({ model: 'gpt-5.6-sol' });
  await hearth.intelligence.send('Hi again.');
  assert.equal(hearth.transport.requests[1].body.model, 'gpt-5.6-sol');
});

test('3 — the tools go out as strict, bounded function schemas, and only the ones conversation may use', async () => {
  const hearth = world({ steps: [{ text: 'Hello.' }] });
  await hearth.intelligence.send('Hi.');
  const { tools } = hearth.transport.requests[0].body;
  const allowed = new Set(Instructions.conversationTools({ calendarWrites: false }));

  for (const tool of tools) {
    assert.equal(tool.type, 'function');
    assert.match(tool.name, /^[a-z][a-z_]*$/);
    assert.ok(allowed.has(tool.name), `${tool.name} is on the conversational whitelist`);
    assert.ok(tool.description.length > 10, `${tool.name} says what it does`);
    assert.equal(tool.parameters.type, 'object');
    const props = Object.keys(tool.parameters.properties || {});
    const required = tool.parameters.required || [];
    const eligible = tool.parameters.additionalProperties === false && props.length === required.length && props.every(key => required.includes(key));
    assert.equal(tool.strict, eligible, `${tool.name} claims strict mode only when every property is required`);
  }
  const names = tools.map(tool => tool.name);
  for (const needed of ['resolve_person', 'search_identities', 'promote_identity_to_person', 'remember_life_context', 'add_hearth_person']) assert.ok(names.includes(needed), needed);
  for (const withheld of [...Instructions.WITHHELD_TOOLS, ...Instructions.CALENDAR_WRITE_TOOLS]) assert.ok(!names.includes(withheld), `${withheld} is not offered`);
  assert.equal(new Set(names).size, names.length, 'no tool offered twice');
});

// ── 4–7: the tool loop ───────────────────────────────────────────────────────────

test('4–6 — "I met Daniel tonight": each call reaches its Hearth tool, each receipt goes back against its call id, over four rounds', async () => {
  const hearth = world({ steps: meetDaniel() });
  const result = await hearth.intelligence.send('I met Daniel tonight.');

  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.actions, action => [action.tool, action.status]), [
    ['resolve_person', 'executed'], ['promote_identity_to_person', 'executed'], ['remember_life_context', 'executed']
  ]);
  const requests = hearth.transport.requests.map(request => request.body);
  assert.equal(requests.length, 4, 'four round trips');
  for (let round = 1; round < requests.length; round += 1) {
    const calls = requests[round].input.filter(item => item.type === 'function_call');
    const outputs = outputsIn(requests[round]);
    assert.equal(outputs.length, round, `round ${round + 1} carries every receipt so far`);
    assert.deepEqual(outputs.map(item => item.call_id), calls.map(item => item.call_id), 'each receipt answers the call the model made');
    assert.equal(requests[round].input.filter(item => item.type === 'reasoning').length, round, 'and the model’s reasoning is replayed with them');
    assert.ok(requests[round].input.filter(item => item.type === 'reasoning').every(item => typeof item.encrypted_content === 'string' && item.encrypted_content.length > 0),
      'carrying the encrypted content the provider needs to use it, byte for byte');
    assert.deepEqual(requests[round].include, ['reasoning.encrypted_content'], 'asked for again on every pass');
    for (const output of outputs) {
      const receipt = JSON.parse(output.output);
      assert.equal(typeof receipt.hearthStatus, 'string', 'the receipt is Hearth’s, with the status the kernel decided');
      assert.equal(receipt.confirmationToken, undefined, 'and never a token the model could act with');
    }
  }
  const daniel = hearth.roster().filter(person => person.name === 'Daniel Chen');
  assert.equal(daniel.length, 1, 'Daniel is held once');
  assert.equal(hearth.interactionsFor(String(daniel[0].id)).length, 1, 'and the meeting is his');
  assert.equal(result.text, 'I found Daniel Chen in your contacts, added him to My Folks, and kept that you met tonight.');
  assert.equal(result.turn.fromReceipts, false, 'the model’s reply agreed with the receipts, so it is shown');
});

test('7 — "I met Alex tonight" is a question, and "The one at Fathom" finishes the same request on the next turn', async () => {
  let asked = null;
  const hearth = world({ steps: [
    call('resolve_person', { reference: 'Alex' }),
    { text: 'I found two people named Alex in your contacts — one at Northwind and one at Fathom. Which one did you meet?' },
    body => {
      asked = situationOf(body);
      const key = (asked.match(/Alex Chen \(Fathom, identity_key (apple_contacts:[\w-]+)\)/) || [])[1] || 'none';
      return call('promote_identity_to_person', { identity_key: key, reason: 'The user met him tonight' });
    },
    body => call('remember_life_context', { mutation_id: 'met-alex', interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }] }),
    { text: 'Got it — Alex from Fathom is in My Folks, and I kept that you met tonight.' }
  ] });

  const first = await hearth.intelligence.send('I met Alex tonight.');
  assert.equal(first.ok, true);
  assert.equal(first.actions[0].value.identities.status, 'ambiguous');
  assert.equal(hearth.roster().filter(person => person.name === 'Alex Chen').length, 0, 'no Alex is chosen for the user');
  assert.match(first.text, /Which one/);

  const second = await hearth.intelligence.send('The one at Fathom.');
  assert.match(asked, /Waiting on the user's answer: which "Alex" in their contacts they meant/, 'the question was carried into the answer turn');
  assert.equal(second.ok, true);
  const alex = hearth.roster().filter(person => person.name === 'Alex Chen');
  assert.equal(alex.length, 1);
  assert.equal(alex[0].contactId, 'c-alex-2', 'the Alex at Fathom');
  assert.equal(hearth.interactionsFor(String(alex[0].id)).length, 1, 'the meeting from the first sentence, kept without being said again');
  assert.equal(hearth.transport.requests.length, 5, 'bounded: two turns, five round trips');
});

test('"I met Brian tonight. He\'s an iOS engineer." — the meeting and the fact, on one Brian, in one moment', async () => {
  const hearth = world({
    contacts: [...SEED_CONTACTS(), { contactId: 'c-brian', name: 'Brian Lee', organization: 'Adobe', phone: '+1 801 555 0110' }],
    steps: [
      call('resolve_person', { reference: 'Brian' }),
      body => call('promote_identity_to_person', { identity_key: lastReceipt(body).value.identities.candidates[0].identity_key, reason: 'The user met him tonight' }),
      body => call('remember_life_context', {
        mutation_id: 'met-brian',
        interactions: [{ person_refs: [lastReceipt(body).value.name], occurred_at: recently(), channel: 'in_person', title: 'Met tonight' }],
        notes: [{ person_ref: lastReceipt(body).value.name, kind: 'fact', text: 'iOS engineer' }]
      }),
      { text: 'I found Brian Lee in your contacts and added him to My Folks. I kept that you met tonight and that he’s an iOS engineer.' }
    ]
  });
  const result = await hearth.intelligence.send("I met Brian tonight. He's an iOS engineer.");
  assert.equal(result.ok, true);
  const brian = hearth.roster().find(person => person.name === 'Brian Lee');
  assert.ok(brian);
  assert.equal(hearth.interactionsFor(String(brian.id)).length, 1);
  const facts = hearth.factsFor(String(brian.id));
  assert.deepEqual(Array.from(facts, note => [note.kind, note.text]), [['fact', 'iOS engineer']]);
});

// ── 8–11: nothing changes without a receipt ──────────────────────────────────────

test('8 — invalid tool arguments fail safely: malformed JSON, wrong types, and tools Hearth never offered', async () => {
  const hearth = world({ steps: [
    { payload: responsePayload({ output: [reasoningItem(), functionCallItem('remember_life_context', '{"mutation_id": "x", "interactions": [')] }) },
    call('remember_life_context', { mutation_id: 'y', interactions: 'last night, with Daniel' }),
    call('delete_everything', { confirm: true }),
    call('find_person', { query: 'Dan' }),
    { text: 'I couldn’t keep that just now.' }
  ] });
  const before = JSON.stringify(hearth.state());
  const result = await hearth.intelligence.send('Keep that I saw Daniel last night.');

  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.actions, action => action.status), ['refused', 'refused', 'refused', 'refused']);
  assert.equal(result.actions[2].kernelStatus, 'tool_not_available', 'a tool nobody offered is refused, not run');
  assert.equal(JSON.stringify(hearth.state()), before, 'nothing was written');
  const refusals = outputsIn(hearth.transport.requests[4].body).map(item => JSON.parse(item.output));
  assert.ok(refusals.every(receipt => receipt.ok === false), 'and the model was told each one failed');
});

for (const [label, step, status] of [
  ['the network is down', { networkError: true }, 'model_unavailable'],
  ['OpenAI is failing', { httpStatus: 500 }, 'model_unavailable'],
  ['the key or access code is refused', { httpStatus: 401 }, 'model_unauthorized'],
  ['the key is rate-limited', { httpStatus: 429 }, 'model_rate_limited'],
  ['the request is rejected', { httpStatus: 400 }, 'model_rejected_request'],
  ['the answer is not JSON', { rawBody: '<html>Bad gateway</html>' }, 'model_malformed_response'],
  ['the model ran out of room', { payload: responsePayload({ status: 'incomplete', incomplete: { reason: 'max_output_tokens' }, output: [reasoningItem()] }) }, 'model_incomplete']
]) {
  test(`9–10 — when ${label}, the turn fails as "${status}", nothing is written, and nothing else is asked`, async () => {
    const hearth = world({ steps: [step] });
    const before = JSON.stringify(hearth.state());
    const result = await hearth.intelligence.send('I met Daniel tonight.');

    assert.equal(result.ok, false);
    assert.equal(result.status, status);
    assert.equal(result.saved, false);
    assert.equal(JSON.stringify(hearth.state()), before, 'Hearth is exactly as it was');
    assert.equal(hearth.transport.requests.length, 1, 'one attempt, and no second model to fall back to');
    const last = hearth.intelligence.describeSetup().thinking.lastTurn;
    assert.equal(last.ok, false);
    assert.equal(last.status, status);
    if (step.httpStatus) assert.equal(last.httpStatus, step.httpStatus, 'the development panel can tell a refused code from an outage');
    if (step.httpStatus === 401) assert.equal(last.reason, 'invalid_api_key', 'and which refusal it was, from the answer’s own code');
  });
}

test('9 — a failure after a lookup, before any write, still leaves nothing behind', async () => {
  const hearth = world({ steps: [call('resolve_person', { reference: 'Daniel' }), { networkError: true }] });
  const before = JSON.stringify(hearth.state());
  const result = await hearth.intelligence.send('I met Daniel tonight.');
  assert.equal(result.ok, false);
  assert.equal(result.saved, false);
  assert.equal(JSON.stringify(hearth.state()), before);
});

test('11 — the model cannot make something true by saying it', async () => {
  const hearth = world({ steps: [
    { text: 'Done, I saved Daniel.' },
    call('resolve_person', { reference: 'Daniel' }),
    { text: 'I’ve added Daniel to My Folks and recorded that you met tonight.' }
  ] });
  const before = JSON.stringify(hearth.state());

  const claimed = await hearth.intelligence.send('I met Daniel tonight.');
  assert.equal(claimed.ok, true);
  assert.equal(claimed.turn.fromReceipts, true, 'the claim was not shown');
  assert.equal(claimed.turn.modelText, 'Done, I saved Daniel.', 'it is kept for review');
  assert.doesNotMatch(claimed.text, /saved Daniel/);
  assert.ok(claimed.turn.groundingWarnings.some(warning => warning.kind === 'claimed_success_without_action'));

  const lookedOnly = await hearth.intelligence.send('I met Daniel tonight.');
  assert.equal(lookedOnly.turn.fromReceipts, true, 'a lookup is not a write, so "I’ve added" is still not shown');
  assert.equal(JSON.stringify(hearth.state()), before, 'and nothing was written by either sentence');
});

// ── 12–15: nothing stands in for the model, and nothing leaks ─────────────────────

test('12 — the app ships the real interpreter and no scripted one, and never falls back to one', async () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /src="tests\//, 'no test file is loaded by the app');
  const production = [];
  const walk = dir => { for (const name of fs.readdirSync(dir)) { const full = path.join(dir, name); fs.statSync(full).isDirectory() ? walk(full) : name.endsWith('.js') && production.push(full); } };
  walk(new URL('../js', import.meta.url).pathname);
  for (const file of production) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /scriptedProvider|SCRIPTED_MODEL|fixtureTransport/, `${path.basename(file)} holds no scripted model`);
  }
  assert.match(html, /js\/integrations\/openai-responses\.js/);

  const hearth = world({ steps: [{ networkError: true }] });
  assert.equal(hearth.intelligence.describeSetup().thinking.interpreter, 'openai-responses');
  const result = await hearth.intelligence.send('I met Daniel tonight.');
  assert.equal(result.ok, false);
  assert.equal(result.text ?? null, null, 'no reply was made up');
  assert.equal(hearth.intelligence.getTranscript().filter(line => line.role === 'assistant').length, 0);
});

test('13 — the access code is sent in its header and nowhere else: not in a trace, a status, a record or a reply', async () => {
  const hearth = world({ steps: [...meetDaniel(), { httpStatus: 401 }] });
  hearth.globalObject.HearthAgentInspector.devTrace.enable({ retainText: true });
  await hearth.intelligence.send('I met Daniel tonight.');
  await hearth.intelligence.send('And Alex?');

  const everywhere = JSON.stringify({
    status: hearth.intelligence.getStatus(),
    setup: hearth.globalObject.HearthAgentInspector.setup(),
    turns: hearth.globalObject.HearthAgentInspector.turns(),
    records: hearth.globalObject.HearthAgentInspector.devTrace.records(),
    transcript: hearth.intelligence.getTranscript(),
    state: hearth.state(),
    bodies: hearth.transport.requests.map(request => request.body)
  });
  assert.ok(!everywhere.includes(ACCESS), 'the code appears in nothing Hearth keeps, shows or sends as content');
  assert.ok(hearth.transport.requests.every(request => request.headers['x-hearth-access'] === ACCESS), 'but every request carried it');
  const stored = [...hearth.storage.entries()].filter(([, value]) => String(value).includes(ACCESS)).map(([key]) => key);
  assert.deepEqual(stored, ['hearth_intelligence_access_v1'], 'and it is stored in exactly one place');
});

test('13 — a new address never inherits the old one’s access code', () => {
  const hearth = world({ steps: [{ text: 'ok' }] });
  assert.equal(hearth.intelligence.hasAccessCode(), true);
  hearth.intelligence.configure({ endpoint: 'https://another-proxy.example/' });
  assert.equal(hearth.intelligence.hasAccessCode(), false);
  hearth.intelligence.configure({ endpoint: 'https://another-proxy.example/', accessCode: 'second-code-0123456789' });
  hearth.intelligence.configure({ endpoint: 'https://another-proxy.example/' });
  assert.equal(hearth.intelligence.hasAccessCode(), true, 'the same address keeps its code');
  assert.equal(hearth.intelligence.configure({ accessCode: 'has spaces in it' }).reason, 'invalid_access_code');
  assert.equal(hearth.intelligence.configure({ endpoint: 'http://192.168.1.20:8787' }).reason, 'insecure_endpoint', 'plain http is refused beyond this machine');
  assert.equal(hearth.intelligence.configure({ endpoint: 'https://' }).reason, 'insecure_endpoint', 'a scheme alone is not an address');
  assert.equal(hearth.intelligence.configure({ endpoint: 'https://hearth proxy.example' }).reason, 'insecure_endpoint');
  assert.equal(hearth.intelligence.configure({ endpoint: 'https://https:' }).reason, 'insecure_endpoint');
  hearth.intelligence.configure({ endpoint: 'https://https://hearth-proxy.example.workers.dev', accessCode: 'second-code-0123456789' });
  assert.equal(hearth.intelligence.getEndpoint(), 'https://hearth-proxy.example.workers.dev', 'pasted after a scheme already typed, it is the same address');
  hearth.intelligence.configure({ endpoint: 'https://http://127.0.0.1:8787' });
  assert.equal(hearth.intelligence.getEndpoint(), 'http://127.0.0.1:8787');
  hearth.intelligence.configure({ endpoint: '' });
  assert.equal(hearth.intelligence.hasAccessCode(), false, 'clearing the address clears its code');
});

/* Everything in the repository a person or a tool might commit, read for anything shaped like an
   OpenAI key. The one fake key the tests use is named, and a masked fragment (asterisks) is not a key. */
test('14 — no key is committed anywhere: not in fixtures, tests, docs, the proxy or the app', () => {
  const root = new URL('..', import.meta.url).pathname;
  const skip = new Set(['node_modules', '.git', 'www', 'build', 'archive', 'DerivedData', 'public', 'Pods', '.hearth']);
  const found = [];
  const walk = dir => {
    for (const name of fs.readdirSync(dir)) {
      if (skip.has(name)) continue;
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) { walk(full); continue; }
      if (!/\.(m?js|json|md|html|css|swift|plist|xml|yaml|yml|txt|env|vars|toml|sh)$/i.test(name) && !name.startsWith('.env')) continue;
      if (stat.size > 5 * 1024 * 1024) continue;
      const text = fs.readFileSync(full, 'utf8');
      for (const match of text.matchAll(/\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g)) {
        if (match[0] === 'sk-test-not-a-real-key') continue;
        found.push(`${path.relative(root, full)}: ${match[0].slice(0, 12)}…`);
      }
    }
  };
  walk(root);
  assert.deepEqual(found, [], 'nothing key-shaped is in the repository');
  assert.ok(!fs.existsSync(path.join(root, '.env')), 'and there is no .env to commit');
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^\.env$/m);
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^\.dev\.vars$/m, 'nor a Cloudflare local-secrets file');
});

test('15 — this whole file ran without trying to leave the machine', () => {
  assert.deepEqual(offlineGuard.ledger || [], []);
});

test('the error bodies OpenAI sends are read for their reason, and a masked key in one never reaches a reply', async () => {
  const hearth = world({ steps: [{ httpStatus: 401, body: ERROR_BODIES[401] }] });
  const result = await hearth.intelligence.send('Hi.');
  assert.equal(result.status, 'model_unauthorized');
  assert.doesNotMatch(JSON.stringify(result), /sk-proj/, 'an unauthorized answer is described, not quoted');
});

test('the adapter reports whether a code is set, never the code', () => {
  const hearth = world({ steps: [{ text: 'ok' }] });
  const Adapter = hearth.globalObject.HearthOpenAIResponses;
  const adapter = Adapter.createOpenAIResponsesAdapter({ getEndpoint: () => ENDPOINT, getAccessCode: () => ACCESS });
  assert.deepEqual({ ...adapter.describeRequestShape() }, { model: 'gpt-5.6-terra', endpoint: true, accessCode: true });
  assert.equal(Adapter.DEFAULT_MAX_OUTPUT_TOKENS, 8000);
});

test('a reply in several parts arrives as one sentence; a response in the API’s own convenience field is read too', async () => {
  const parts = { payload: responsePayload({ output: [reasoningItem(), { id: 'msg_1', type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', annotations: [], text: 'Daniel is ' }, { type: 'output_text', annotations: [], text: 'in My Folks.' }] }] }) };
  const hearth = world({ steps: [parts] });
  const result = await hearth.intelligence.send('Is Daniel in My Folks?');
  assert.equal(result.text, 'Daniel is in My Folks.');
  assert.deepEqual(stepPayload({ text: 'x' }).output.map(item => item.type), ['reasoning', 'message']);
});
