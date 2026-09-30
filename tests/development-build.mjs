/* A development build comes with the address Hearth thinks at, and the conversation is a capture
   sheet that never asks for one (docs/DECISIONS.md, 2026-09-29).

   The owner met "Hearth needs an address to think at … Hearth works fully without it" on their
   iPhone, with no idea what to type, while a working proxy was already deployed. These pin down
   the three things that replaced it:

   - `hearth.local.json` → `hearth-build.js` → `window.HearthBuild`: the build's address and access
     code, never an OpenAI key, checked before anything is built.
   - The bridge thinks at the build's address with the build's code; an address set on the device
     wins, and the build's code is never sent to any other address. Configuration is not consent.
   - The conversation offers only the user's OK; the address and the development panels are in
     Developer, which only a development build draws. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createWorld, scriptedProvider } from './support/hearth-world.mjs';
import { voiceBench } from './support/voice-bench.mjs';
import { offlineGuard } from './support/offline-guard.mjs';
import {
  BUILD_SCRIPT_FILE, LOCAL_CONFIG_FILE, describeDevelopmentConfig, developmentBuildScript, readDevelopmentConfig
} from '../scripts/hearth-build-config.mjs';

const read = file => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const HTML = read('index.html');

const BUILD_ENDPOINT = 'https://hearth-proxy.example.workers.dev';
const BUILD_CODE = 'maple-orbit-candle-river-42';
const BUILD = Object.freeze({ development: true, intelligence: Object.freeze({ endpoint: BUILD_ENDPOINT, accessCode: BUILD_CODE }) });

async function withConfig(contents, run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-build-'));
  try {
    if (contents !== undefined) fs.writeFileSync(path.join(dir, LOCAL_CONFIG_FILE), typeof contents === 'string' ? contents : JSON.stringify(contents));
    return await run(dir);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/* Every request's address and access code, and nothing else, on the way to a scripted model. */
function recording(steps = [{ text: 'ok' }]) {
  const inner = scriptedProvider(steps);
  const calls = [];
  return {
    calls,
    requests: inner.requests,
    fetch(url, options) {
      calls.push({ url: String(url), access: options?.headers?.['X-Hearth-Access'] ?? null });
      return inner.fetch(url, options);
    }
  };
}

// ── hearth.local.json → hearth-build.js ─────────────────────────────────────────

test('with no hearth.local.json there is no development build, and nothing is written', async () => {
  await withConfig(undefined, async dir => assert.equal(await readDevelopmentConfig(dir), null));
});

test('the build script carries the address and code as one frozen global, and the terminal is told the host alone', async () => {
  await withConfig({ intelligence: { endpoint: BUILD_ENDPOINT, accessCode: BUILD_CODE } }, async dir => {
    const config = await readDevelopmentConfig(dir);
    const context = vm.createContext({});
    context.window = context;
    vm.runInContext(developmentBuildScript(config), context);
    assert.equal(context.HearthBuild.development, true);
    assert.equal(context.HearthBuild.intelligence.endpoint, BUILD_ENDPOINT);
    assert.equal(context.HearthBuild.intelligence.accessCode, BUILD_CODE);
    assert.equal(Object.isFrozen(context.HearthBuild) && Object.isFrozen(context.HearthBuild.intelligence), true);

    const line = describeDevelopmentConfig(config);
    assert.equal(line, 'Development build: Hearth will think at hearth-proxy.example.workers.dev, with its access code. For your own devices only.');
    assert.doesNotMatch(line, /maple-orbit/, 'the code is never printed');
  });
});

test('a hearth.local.json that is wrong stops the build rather than making a phone that cannot think', async () => {
  const refused = async (contents, pattern) => withConfig(contents, dir => assert.rejects(readDevelopmentConfig(dir), pattern));
  await refused('{ not json', /not valid JSON/);
  await refused({ intelligence: {} }, /must be an https:\/\/ address/);
  // The Mac's own Wi-Fi address over plain http is refused, as the app refuses it: the words would cross the network in the clear.
  await refused({ intelligence: { endpoint: 'http://192.168.1.112:8787' } }, /must be an https:\/\/ address, or http:\/\/ to 127\.0\.0\.1 or localhost/);
  await refused({ intelligence: { endpoint: BUILD_ENDPOINT, accessCode: 'has a space' } }, /character Hearth can’t send/);
});

test('an OpenAI key in hearth.local.json is refused, and not repeated back', async () => {
  const key = `sk-proj-${'a1B2c3D4'.repeat(4)}`;
  await withConfig({ intelligence: { endpoint: BUILD_ENDPOINT, accessCode: key } }, async dir => {
    await assert.rejects(readDevelopmentConfig(dir), error => {
      assert.match(error.message, /shaped like an OpenAI key\. The key belongs on the proxy, never in the app/);
      assert.equal(error.message.includes(key), false);
      return true;
    });
  });
});

test('the web build loads hearth-build.js before any of the app’s own scripts, only when there is one, and git ignores its source', () => {
  const prepare = read('scripts/prepare-web.mjs');
  assert.match(prepare, /<script src="capacitor\.js"><\/script>\$\{development \? `\\n<script src="\$\{BUILD_SCRIPT_FILE\}"><\/script>` : ''\}/);
  assert.equal(BUILD_SCRIPT_FILE, 'hearth-build.js');
  assert.match(read('.gitignore'), /^hearth\.local\.json$/m);
  assert.equal(HTML.includes('hearth-build.js'), false, 'the page itself never names it, so a browser opening index.html asks for nothing missing');
});

// ── The bridge ───────────────────────────────────────────────────────────────────

test('a development build thinks at its own address with its own code, from the first launch', async () => {
  const provider = recording();
  const world = createWorld({ provider, endpoint: null, build: BUILD });
  const api = world.intelligence;
  assert.equal(api.isConfigured(), true);
  assert.equal(api.getEndpoint(), BUILD_ENDPOINT);
  assert.equal(api.hasAccessCode(), true);
  const setup = api.describeSetup().thinking;
  assert.equal(setup.addressFrom, 'build');
  assert.equal(setup.accessCode, 'set');
  assert.doesNotMatch(JSON.stringify(api.describeSetup()), /maple-orbit/, 'the setup description never carries the code');

  const result = await api.send('I met Daniel tonight.');
  assert.equal(result.ok, true);
  assert.deepEqual(provider.calls, [{ url: BUILD_ENDPOINT, access: BUILD_CODE }]);
});

test('configuration is not consent: a build with an address still asks the user first, and sends nothing until then', async () => {
  const provider = recording();
  const world = createWorld({ provider, endpoint: null, consent: false, build: BUILD });
  assert.equal(world.intelligence.isConfigured(), true);
  assert.equal(world.intelligence.needsConsent(), true);
  assert.equal(world.intelligence.isAvailable(), false);
  const result = await world.intelligence.send('Hello?');
  assert.equal(result.status, 'consent_required');
  assert.deepEqual(provider.calls, []);
});

test('an address set on the device wins, and the build’s code is never sent to it; clearing it goes back to the build’s', async () => {
  const provider = recording([{ text: 'one' }, { text: 'two' }]);
  const world = createWorld({ provider, endpoint: null, build: BUILD });
  const api = world.intelligence;

  const moved = api.configure({ endpoint: 'https://another-proxy.example.workers.dev' });
  assert.equal(moved.addressFrom, 'device');
  assert.equal(api.hasAccessCode(), false, 'a code belongs to the address it was made for');
  await api.send('Hello?');
  assert.deepEqual(provider.calls.at(-1), { url: 'https://another-proxy.example.workers.dev', access: null });

  const back = api.configure({ endpoint: '' });
  assert.equal(back.configured, true);
  assert.equal(back.addressFrom, 'build');
  await api.send('Hello again?');
  assert.deepEqual(provider.calls.at(-1), { url: BUILD_ENDPOINT, access: BUILD_CODE });
});

test('a build address the app would not accept by hand is not used at all', () => {
  for (const endpoint of ['http://192.168.1.112:8787', 'ftp://hearth.example', 'https://']) {
    const world = createWorld({ provider: recording(), endpoint: null, build: { development: true, intelligence: { endpoint, accessCode: BUILD_CODE } } });
    assert.equal(world.intelligence.isConfigured(), false, endpoint);
    assert.equal(world.intelligence.hasAccessCode(), false, endpoint);
  }
});

// ── The sheet, and Developer ─────────────────────────────────────────────────────

test('the conversation sheet carries no development panel, and no copy anywhere asks for “an address to think at”', () => {
  const sheet = HTML.match(/<div class="sheet" id="conversationSheet"[\s\S]*?\n<\/div>/)[0];
  for (const id of ['conversationTrace', 'conversationMemory', 'conversationSetup"', 'conversationSetupDev', 'conversationSetupRow', 'data-conv-configure']) {
    assert.equal(sheet.includes(id), false, `${id} is still in the conversation`);
  }
  const developer = HTML.match(/<div class="sheet" id="developerSheet"[\s\S]*?\n<\/div>/)[0];
  for (const id of ['id="conversationTrace"', 'id="conversationMemory"', 'id="conversationSetup"', 'id="conversationSetupRow"']) {
    assert.equal(developer.includes(id), true, `${id} is not in Developer`);
  }
  // The words the owner met, as the app said them — comments that record them as history aside.
  for (const file of ['index.html', 'js/integrations/conversation-surface.js', 'js/app.js']) {
    assert.doesNotMatch(read(file), /'Hearth needs an address to think at\.'|address to think at before it can answer|Hearth works fully without it\.'|'Hearth intelligence connected\.'/, file);
  }
});

test('before anything is said the sheet is only the capture: no empty transcript, no Start over', async () => {
  const bench = voiceBench({ provider: scriptedProvider([{ text: 'Good to hear.' }]), open: false });
  bench.g.openHearthConversation();
  assert.equal(bench.el('conversationLog').hidden, true);
  assert.equal(bench.el('conversationReset').hidden, true);
  assert.equal(bench.el('conversationSetupAction').hidden, true);

  await bench.type('I met Daniel tonight.');
  assert.equal(bench.el('conversationLog').hidden, false);
  assert.match(bench.el('conversationLog').innerHTML, /Good to hear\./);
  assert.equal(bench.el('conversationReset').hidden, false);
  assert.match(bench.el('conversationTrace').innerHTML, /Nothing yet\.|conv-act/, 'Developer’s panels are kept current after a turn');

  bench.g.hearthConversationReset();
  assert.equal(bench.el('conversationLog').hidden, true);
  assert.equal(bench.el('conversationReset').hidden, true);
});

test('Developer is drawn and opened only in a development build', () => {
  const plain = voiceBench({ provider: scriptedProvider([{ text: 'ok' }]), open: false });
  plain.g.renderConversationRow();
  assert.equal(plain.el('developerRow').hidden, true);
  assert.equal(plain.g.hearthOpenDeveloper(), false);
  assert.equal(plain.el('developerSheet').classList.contains('show'), false);

  const development = voiceBench({ provider: scriptedProvider([{ text: 'ok' }]), open: false, endpoint: null, build: BUILD });
  development.g.renderConversationRow();
  assert.equal(development.el('developerRow').hidden, false);
  development.dispatchDocument('click', { target: { closest: selector => (selector === '[data-open-developer]' ? development.el('developerRow') : null) }, preventDefault() {} });
  assert.equal(development.el('developerSheet').classList.contains('show'), true);
  assert.equal(development.el('overlay').classList.contains('show'), true);
  assert.equal(development.el('conversationSetupSub').textContent, 'hearth-proxy.example.workers.dev · from this build');
  assert.match(development.el('conversationSetup').innerHTML, /Thinking: gpt-5\.6-terra at hearth-proxy\.example\.workers\.dev \(from this build\) · access code set/);
  assert.doesNotMatch(development.el('conversationSetup').innerHTML, /maple-orbit/);
});

test('in Developer, an empty address goes back to the build’s own, and says so', () => {
  const bench = voiceBench({ provider: scriptedProvider([{ text: 'ok' }]), open: false, endpoint: null, build: BUILD });
  const answers = ['https://another-proxy.example.workers.dev', 'river-candle-orbit-maple-24'];
  bench.g.prompt = () => answers.shift() ?? null;
  bench.g.hearthConfigureConversation();
  assert.equal(bench.g.HearthIntelligence.getEndpoint(), 'https://another-proxy.example.workers.dev');

  answers.push('');
  bench.g.hearthConfigureConversation();
  assert.equal(bench.g.HearthIntelligence.getEndpoint(), BUILD_ENDPOINT);
  assert.equal(bench.toasts.at(-1), 'Back to the address this build came with.');
  assert.equal(bench.el('conversationSetupSub').textContent, 'hearth-proxy.example.workers.dev · from this build');
});

test('nothing here reached the network', () => {
  assert.deepEqual(offlineGuard.ledger || [], []);
});
