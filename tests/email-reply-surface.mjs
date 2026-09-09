/* The reply has to reach a screen, and the send has to be refusable from every direction.

   Two claims, and they are different in kind.

   The first is wiring, in the style of `tests/attention-surface.mjs` and for the same
   reason: a capability that composes correctly and is connected to nothing has not shipped.
   Read as text, because `js/app.js` is a browser file with a boot sequence and what is under
   test is what is joined to what.

   The second is the policy, and it is exercised rather than read. A tool classified as an
   external consequence has to behave like one on the real kernel — parked until a person
   answers — and the approval the phase actually turns on has to hold even when that
   confirmation is given, because a person answering a voice prompt is not a person who has
   read the words. Both are proved against `js/agent/agent-kernel.js` itself. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const APP = readFileSync('js/app.js', 'utf8');
const HTML = readFileSync('index.html', 'utf8');
const CSS = readFileSync('css/styles.css', 'utf8');
const BRIDGE = readFileSync('js/integrations/hearth-agent-bridge.js', 'utf8');
const ATTENTION = readFileSync('js/domain/attention.js', 'utf8');

const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);

const kernelFactory = require('../js/agent/agent-kernel.js');
const replyDomain = require('../js/domain/email-reply.js');
globalThis.HearthEmailReply = replyDomain;
const emailSource = require('../js/integrations/email-source.js');
const externalDomain = require('../js/domain/external-context.js');
globalThis.HearthExternalContextStore = externalDomain;
require('../js/integrations/external-context-interpreter.js');
const ingestionModule = require('../js/integrations/external-context-ingestion.js');
globalThis.HearthExternalContextIngestion = ingestionModule;
const runtimeModule = require('../js/integrations/email-reply-runtime.js');

const NOW = new Date(2026, 8, 9, 9, 0, 0).getTime();
const at = when => () => when;

/* -- Loaded, and after what it reads ------------------------------------------------- */

test('both halves of the reply are loaded by the page, in an order that can parse', () => {
  assert.match(HTML, /<script src="js\/domain\/email-reply\.js"><\/script>/);
  assert.match(HTML, /<script src="js\/integrations\/email-reply-runtime\.js"><\/script>/);
  const order = path => HTML.indexOf(path);
  assert.ok(order('js/domain/email-reply.js') < order('js/integrations/email-reply-runtime.js'),
    'the runtime reads the domain');
  assert.ok(order('js/integrations/email-source.js') < order('js/integrations/email-reply-runtime.js'),
    'and the providers it sends through are the ones Phase 08 already loads');
});

/* -- Tending offers it, and only where it applies ------------------------------------ */

test('the attention model asks whether a message can be answered, and defaults to no', () => {
  assert.match(ATTENTION, /canReply = \(\) => false/,
    'a build with no reply runtime offers Reply on nothing');
  assert.match(ATTENTION, /const replyable = safely\(\(\) => canReply\(\{/);
  assert.match(ATTENTION, /actions: \[\.\.\.\(acceptable \? \['accept'\] : \[\]\), \.\.\.\(replyable \? \['reply'\] : \[\]\), 'dismiss'\]/);
  /* Only the proposal source is ever asked. A promise and an unwritten day are not
     conversations, and a Reply button on either would be a button to nowhere. */
  const proposals = ATTENTION.match(/function proposalCandidates\(\)\s*\{[\s\S]*?\n    \}/);
  assert.ok(proposals && /canReply\(/.test(proposals[0]));
  for (const source of ['commitmentCandidates', 'occurrenceCandidates', 'opportunityCandidates', 'journalInvitationCandidates']) {
    const block = ATTENTION.match(new RegExp(`function ${source}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n    \\}`));
    assert.ok(block, `${source} is missing`);
    assert.ok(!/canReply\(/.test(block[0]), `${source} must not offer a reply`);
  }
});

test('Tending passes the runtime as the one thing that knows, and draws the row from it', () => {
  const projection = APP.match(/window\.HearthAttentionModel\.createAttentionProjection\(\{[\s\S]*?\n      \}\);/);
  assert.ok(projection, 'the projection call is missing');
  assert.match(projection[0], /canReply: candidate => \{/);
  assert.match(projection[0], /window\.hearthEmailReplies\(\)/);

  const row = APP.match(/function proposalRowMarkup\(item\)\{[\s\S]*?\n  \}/);
  assert.ok(row, 'proposalRowMarkup is missing');
  assert.match(row[0], /item\.replyable\?/, 'the button appears only when the model said it could');
  assert.match(row[0], /data-attention-reply="/);
  assert.match(row[0], /aria-label=/, 'and it says what it would answer');
});

test('the Reply button opens a draft and cannot send', () => {
  const handler = APP.match(/const replyTo=event\.target\.closest\('\[data-attention-reply\]'\);[\s\S]*?\n    \}/);
  assert.ok(handler, 'nothing handles the Reply button');
  assert.match(handler[0], /window\.openEmailReply\(\{attentionId:/);
  assert.ok(!/\.send\(/.test(handler[0]), 'tapping Reply sends nothing');
});

/* -- The sheet ----------------------------------------------------------------------- */

test('the reply sheet exists, is a dialog, and is inert until it is opened', () => {
  const sheet = HTML.match(/<div class="sheet" id="emailReplySheet"[\s\S]*?\n<\/div>/);
  assert.ok(sheet, 'the reply sheet is missing from the page');
  assert.match(sheet[0], /role="dialog"/);
  assert.match(sheet[0], /aria-modal="true"/);
  assert.match(sheet[0], /aria-labelledby="emailReplyTitle"/);
  assert.match(sheet[0], /aria-hidden="true" inert/);
  for (const id of ['emailReplyBody', 'emailReplyApprove', 'emailReplySend', 'emailReplyDiscard', 'emailReplyState', 'emailReplyError']) {
    assert.ok(sheet[0].includes(`id="${id}"`), `${id} is missing`);
  }
  assert.match(sheet[0], /<label for="emailReplyBody">/, 'the box is labelled');
  assert.match(sheet[0], /role="status"/);
  assert.match(sheet[0], /role="alert"/);
});

test('the send button is hidden until the words have been approved', () => {
  const sheet = HTML.match(/<div class="sheet" id="emailReplySheet"[\s\S]*?\n<\/div>/)[0];
  assert.match(sheet, /id="emailReplySend"[^>]*hidden/, 'nothing offers a send on a fresh draft');
  const render = APP.match(/function renderEmailReplySheet\(\)\{[\s\S]*?\n\}/);
  assert.ok(render, 'renderEmailReplySheet is missing');
  assert.match(render[0], /runtime\.drafts\.sendable\(draft\.id\)/,
    'the sheet asks the domain rather than deciding for itself');
  assert.match(render[0], /approve\.hidden=sent\|\|ready/);
  assert.match(render[0], /send\.hidden=sent\|\|!ready/);
});

test('typing in the box goes through the domain, so an approval lapses on the keystroke', () => {
  assert.match(HTML, /oninput="hearthEditEmailReply\(\)"/);
  const edit = APP.match(/function hearthEditEmailReply\(\)\{[\s\S]*?\n\}/);
  assert.ok(edit);
  assert.match(edit[0], /runtime\.edit\(emailReplyDraftId, body\.value\)/);
});

test('the sheet has a quoted line, and it wraps rather than pushing the column sideways', () => {
  assert.match(HTML, /id="emailReplyQuote"/);
  assert.match(CSS, /\.email-reply-quote\{[^}]*overflow-wrap:anywhere/);
});

test('the surface names each refusal rather than saying something went wrong', () => {
  const refusal = APP.match(/function emailReplySendRefusal\(reason\)\{[\s\S]*?\n\}/);
  assert.ok(refusal);
  for (const reason of ['approval_required', 'approval_stale', 'provider_unavailable', 'provider_send_failed']) {
    assert.ok(refusal[0].includes(reason), `${reason} has no sentence`);
  }
  /* The two that matter most are different sentences, because they ask for different
     things: one for a first look, one for a second. */
  assert.notEqual(
    /approval_required'\) return '([^']*)'/.exec(refusal[0])[1],
    /approval_stale'\) return '([^']*)'/.exec(refusal[0])[1]
  );
});

test('a failed send leaves the sheet open and never claims it went', () => {
  const send = APP.match(/function hearthSendEmailReply\(\)\{[\s\S]*?\n\}/);
  assert.ok(send);
  assert.match(send[0], /if\(!result\.ok\)\{/);
  const failure = send[0].slice(send[0].indexOf('if(!result.ok){'), send[0].indexOf('return;') + 7);
  assert.ok(!/closeEmailReply/.test(failure), 'the draft stays in front of the user');
  assert.ok(!/showToast\('Sent/.test(failure));
});

/* -- No implementation vocabulary on screen ------------------------------------------ */

test('nothing the user reads talks about drafts as records, providers, or idempotency', () => {
  const sheet = HTML.match(/<div class="sheet" id="emailReplySheet"[\s\S]*?\n<\/div>/)[0];
  const visible = sheet.replace(/<!--[\s\S]*?-->/g, '');
  for (const word of ['provider', 'idempotency', 'fingerprint', 'proposal', 'canonical', 'mutation']) {
    assert.ok(!new RegExp(word, 'i').test(visible), `"${word}" is on the screen`);
  }
});

/* -- Storage ------------------------------------------------------------------------- */

test('the reply adds no store, so there is no new key to inventory', () => {
  const files = ['js/domain/email-reply.js', 'js/integrations/email-reply-runtime.js'];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    assert.equal(source.match(/['"`](?:hearth|fireside)_[a-z0-9_]+['"`]/g), null,
      `${file} declares a storage key`);
    assert.ok(!/localStorage/.test(source), `${file} reaches for storage directly`);
  }
});

test('every storage key in the source is still declared in the inventory', () => {
  const inventoryLiteral = APP.match(/const HEARTH_STORAGE_INVENTORY = Object\.freeze\(\[[\s\S]*?\n\]\);/);
  assert.ok(inventoryLiteral, 'the inventory is missing');
  // eslint-disable-next-line no-eval
  const declared = new Set(eval(inventoryLiteral[0].replace('const HEARTH_STORAGE_INVENTORY = ', '').replace(/;$/, ''))
    .map(entry => entry.key));
  const walk = dir => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : (name.endsWith('.js') ? [path] : []);
  });
  const known = new Set(['hearth_home', 'hearth_mirror_restored']);
  for (const file of walk('js')) {
    for (const match of readFileSync(file, 'utf8').matchAll(/['"`]((?:hearth|fireside)_[a-z0-9_]+)['"`]/g)) {
      if (known.has(match[1])) continue;
      assert.ok(declared.has(match[1]), `${match[1]} in ${file} is not in the inventory`);
    }
  }
});

/* -- The action policy --------------------------------------------------------------- */

test('sending is registered as an external consequence, and drafting as a local one', () => {
  assert.match(BRIDGE, /registerTool\('send_email_reply',[\s\S]{0,600}?POLICIES\.CONFIRMATION_REQUIRED/,
    'the send must sit in the tier the kernel parks');
  assert.match(BRIDGE, /registerTool\('draft_email_reply',[\s\S]{0,600}?POLICIES\.LOCAL_REVERSIBLE/);
  for (const wrong of ['POLICIES.READ', 'POLICIES.FORBIDDEN']) {
    assert.ok(!new RegExp(`registerTool\\('send_email_reply',[\\s\\S]{0,600}?${wrong.replace('.', '\\.')}`).test(BRIDGE),
      `the send must not be ${wrong}`);
  }
});

test('the send is offered only with the draft in front of the user', () => {
  assert.match(BRIDGE, /const EMAIL_REPLY_SEND = Object\.freeze\(\['send_email_reply'\]\);/);
  const actions = BRIDGE.match(/function availableActions\([\s\S]*?\n  \}/);
  assert.ok(actions);
  const offers = actions[0].split('\n').filter(line => line.includes('EMAIL_REPLY_SEND'));
  assert.equal(offers.length, 1, 'the send is offered from exactly one place');
  assert.match(offers[0], /presentation === 'email_reply'/);
  assert.match(BRIDGE, /getElementById\('emailReplySheet'\)\?\.classList\.contains\('show'\)/,
    'and that presentation is the sheet actually being open');
});

test('a model may filter for email contact and may never claim it happened', () => {
  assert.match(BRIDGE, /const channelSchema = \(\) => \(\{ type: 'string', enum: \['in_person', 'phone', 'video', 'text', 'email', 'other'\] \}\);/);
  assert.match(BRIDGE, /const writableChannelSchema = \(\) => \(\{ type: 'string', enum: \['in_person', 'phone', 'video', 'text', 'other'\] \}\);/);
  const record = BRIDGE.match(/registerTool\('record_interaction'[\s\S]*?additionalProperties: false/);
  assert.ok(record);
  assert.match(record[0], /channel: writableChannelSchema\(\)/);
});

/* -- The boundary, on the real kernel ------------------------------------------------ */

function replyWorld() {
  const map = new Map();
  const storage = { read: key => (map.has(key) ? map.get(key) : null), write: (key, value) => { map.set(key, value); return true; } };
  const people = [{ id: 1, name: 'Jenny Alvarez', email: 'jenny@example.com' }];
  const provider = emailSource.createFixtureEmailProvider({
    id: 'email', userAddresses: ['me@example.com'], now: at(NOW),
    messages: [{
      messageId: 'jenny-1', threadId: 'thread-dinner', from: 'Jenny Alvarez <jenny@example.com>',
      to: 'me@example.com', date: NOW - 3600000, subject: 'Thursday',
      body: 'Hey! Are we still good for dinner Thursday at 6?'
    }]
  });
  const external = ingestionModule.createExternalContextIngestion({
    store: externalDomain.createExternalContextStore({ storage, now: at(NOW) }),
    providers: [provider], getPeople: () => people, now: at(NOW)
  });
  const replies = runtimeModule.createEmailReplyRuntime({
    drafts: replyDomain.createReplyDraftStore({ now: at(NOW) }),
    providers: [provider], proposals: external, getPeople: () => people, now: at(NOW)
  });
  return { provider, replies };
}

/* The bridge's own registration, rebuilt over a real kernel. The handler is the one the
   bridge uses — it calls the runtime and translates its refusals — so what is under test is
   the path a model would actually take. */
function kernelWithSend(replies) {
  const kernel = kernelFactory.createAgentKernel({});
  kernel.tools.register({
    name: 'send_email_reply',
    description: 'Send a reply the user has already approved.',
    policy: kernelFactory.POLICIES.CONFIRMATION_REQUIRED,
    inputSchema: {
      type: 'object',
      properties: { draft_id: { type: 'string', minLength: 1, maxLength: 128 } },
      required: ['draft_id'],
      additionalProperties: false
    },
    handler: ({ draft_id }) => {
      const result = replies.send(draft_id);
      if (!result.ok) throw new Error(result.reason);
      return { sent: result.sent === true, messageId: result.messageId };
    }
  });
  return kernel;
}

test('a model asking to send is parked rather than run', async () => {
  const { replies, provider } = replyWorld();
  const draft = replies.createDraft({ provider: 'email', sourceId: 'jenny-1' }).draft;
  replies.edit(draft.id, 'Hi Jenny,\n\nLet me check the week.\n\nTommy');
  const kernel = kernelWithSend(replies);
  const parked = await kernel.tools.execute(
    { id: 'call-1', name: 'send_email_reply', arguments: { draft_id: draft.id }, contextRevision: kernel.context.getRevision() },
    { sessionId: 'session-1' }
  );
  assert.equal(parked.ok, false);
  assert.equal(parked.status, 'confirmation_required');
  assert.ok(parked.confirmationToken);
  assert.equal(provider.sent().length, 0);
});

test('answering the confirmation is still not approving the words', async () => {
  const { replies, provider } = replyWorld();
  const draft = replies.createDraft({ provider: 'email', sourceId: 'jenny-1' }).draft;
  replies.edit(draft.id, 'Hi Jenny,\n\nLet me check the week.\n\nTommy');
  const kernel = kernelWithSend(replies);
  const parked = await kernel.tools.execute(
    { id: 'call-1', name: 'send_email_reply', arguments: { draft_id: draft.id }, contextRevision: kernel.context.getRevision() },
    { sessionId: 'session-1' }
  );
  const confirmed = await kernel.confirmations.approve(parked.confirmationToken, { sessionId: 'session-1' });
  assert.equal(confirmed.ok, false, 'the runtime refuses a draft nobody read');
  assert.equal(confirmed.status, 'tool_error');
  assert.match(confirmed.message, /approval_required/);
  assert.equal(provider.sent().length, 0, 'and nothing reached anybody');
});

test('the same call goes through once the user has approved those exact words', async () => {
  const { replies, provider } = replyWorld();
  const draft = replies.createDraft({ provider: 'email', sourceId: 'jenny-1' }).draft;
  replies.edit(draft.id, 'Hi Jenny,\n\nLet me check the week.\n\nTommy');
  replies.approve(draft.id);
  const kernel = kernelWithSend(replies);
  const parked = await kernel.tools.execute(
    { id: 'call-1', name: 'send_email_reply', arguments: { draft_id: draft.id }, contextRevision: kernel.context.getRevision() },
    { sessionId: 'session-1' }
  );
  const confirmed = await kernel.confirmations.approve(parked.confirmationToken, { sessionId: 'session-1' });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.value.sent, true);
  assert.equal(provider.sent().length, 1);
});

test('a model that edits after the user approved is back to refused', async () => {
  const { replies, provider } = replyWorld();
  const draft = replies.createDraft({ provider: 'email', sourceId: 'jenny-1' }).draft;
  replies.edit(draft.id, 'Hi Jenny,\n\nFirst version.\n\nTommy');
  replies.approve(draft.id);
  replies.edit(draft.id, 'Hi Jenny,\n\nSomething the user never saw.\n\nTommy');
  const kernel = kernelWithSend(replies);
  const parked = await kernel.tools.execute(
    { id: 'call-1', name: 'send_email_reply', arguments: { draft_id: draft.id }, contextRevision: kernel.context.getRevision() },
    { sessionId: 'session-1' }
  );
  const confirmed = await kernel.confirmations.approve(parked.confirmationToken, { sessionId: 'session-1' });
  assert.equal(confirmed.ok, false);
  assert.match(confirmed.message, /approval_stale/);
  assert.equal(provider.sent().length, 0);
});
