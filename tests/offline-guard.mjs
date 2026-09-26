/* No test can reach OpenAI — proven without trying to.

   The guard is checked in two layers, and neither makes a real request. First its logic, against
   stand-ins: a refusal is decided before the wrapped function is ever called, so a stand-in that
   records its calls proves nothing was attempted. Then its installation: every door out of this
   process is the guard's wrapper, which is a fact about identity rather than about the network.
   Finally the live evaluations, which must stay skipped unless someone opts in on purpose — shown
   against a dead loopback address, so even a broken gate could reach nothing. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { spawnSync } from 'node:child_process';
import {
  offlineGuard, createGuard, destinations, isLoopback, isOpenAI, isGuarded, liveOptedIn, OfflineGuardError, LIVE_OPT_IN
} from './support/offline-guard.mjs';

test('loopback is the only place a test may reach, and OpenAI is named when it is the destination', () => {
  for (const host of ['127.0.0.1', 'localhost', '::1', '[::1]', '127.8.9.1', 'app.localhost', '0.0.0.0', '']) assert.equal(isLoopback(host), true, host);
  for (const host of ['api.openai.com', 'hearth-proxy.example.workers.dev', 'hearth.test', '192.168.1.20', '10.0.0.5', 'example.com']) assert.equal(isLoopback(host), false, host);
  assert.equal(isOpenAI('api.openai.com'), true);
  assert.equal(isOpenAI('API.OPENAI.COM.'), true);
  assert.equal(isOpenAI('files.openai.com'), true);
  assert.equal(isOpenAI('notopenai.com'), false);
  assert.equal(isOpenAI('openai.com.evil.test'), false);
});

test('every way of naming a destination is read, and what cannot be read is treated as leaving', () => {
  assert.equal(destinations.fetch('https://api.openai.com/v1/responses'), 'api.openai.com');
  assert.equal(destinations.fetch(new URL('https://api.openai.com/v1/audio/speech')), 'api.openai.com');
  assert.equal(destinations.fetch({ url: 'https://api.openai.com/v1/responses' }), 'api.openai.com', 'a Request');
  assert.equal(destinations.fetch(undefined), null);
  assert.equal(destinations.request('https://api.openai.com/v1/responses'), 'api.openai.com');
  assert.equal(destinations.request({ hostname: 'api.openai.com', path: '/v1/responses' }), 'api.openai.com');
  assert.equal(destinations.request({ host: 'api.openai.com' }), 'api.openai.com');
  assert.equal(destinations.request('http://127.0.0.1:9/x', { hostname: 'api.openai.com' }), 'api.openai.com', 'options win over the URL, as they do in Node');
  assert.equal(destinations.request({ path: '/x' }), 'localhost', 'Node’s own default');
  assert.equal(destinations.socket(443, 'api.openai.com'), 'api.openai.com');
  assert.equal(destinations.socket({ host: 'api.openai.com', port: 443 }), 'api.openai.com');
  assert.equal(destinations.socket({ path: '/tmp/socket' }), 'localhost');
  assert.equal(destinations.websocket('wss://api.openai.com/v1/realtime'), 'api.openai.com');
});

test('a request to OpenAI is refused before the real function is ever called, and remembered', async () => {
  const ledger = [];
  const guard = createGuard({ ledger });
  const calls = [];
  const fetchStandIn = async (...args) => { calls.push(args); return 'reached'; };
  const guardedFetch = guard.fetch(fetchStandIn);

  await assert.rejects(() => guardedFetch('https://api.openai.com/v1/responses', { method: 'POST' }), error => {
    assert.ok(error instanceof OfflineGuardError);
    assert.equal(error.code, 'HEARTH_OFFLINE');
    assert.match(error.message, /No test may reach OpenAI/);
    assert.match(error.message, new RegExp(LIVE_OPT_IN));
    return true;
  });
  await assert.rejects(() => guardedFetch('https://my-hearth-proxy.example.workers.dev/', { method: 'POST' }), OfflineGuardError,
    'a deployed proxy would reach OpenAI with a real key, so it is refused too');
  assert.equal(calls.length, 0, 'the real fetch was never called');
  assert.deepEqual(ledger.map(entry => [entry.host, entry.openai]), [['api.openai.com', true], ['my-hearth-proxy.example.workers.dev', false]]);

  assert.equal(await guardedFetch('http://127.0.0.1:8787/'), 'reached', 'loopback passes through untouched');
  assert.equal(calls.length, 1);
});

test('the same holds for http, https, sockets, DNS and WebSockets', async () => {
  const ledger = [];
  const guard = createGuard({ ledger });
  const reached = [];
  const standIn = name => (...args) => { reached.push(name); return name; };

  assert.throws(() => guard.request(standIn('https.request'), 'https.request')({ hostname: 'api.openai.com', path: '/v1/responses', method: 'POST' }), OfflineGuardError);
  assert.throws(() => guard.request(standIn('http.get'), 'http.get')('http://api.openai.com/'), OfflineGuardError);
  assert.throws(() => guard.socket(standIn('tls.connect'), 'tls.connect')(443, 'api.openai.com'), OfflineGuardError);
  assert.throws(() => guard.socket(standIn('net.connect'), 'net.connect')({ host: 'api.openai.com', port: 443 }), OfflineGuardError);
  await assert.rejects(() => guard.lookupPromise(async () => 'resolved')('api.openai.com'), OfflineGuardError);
  const viaCallback = await new Promise(resolve => guard.lookup(standIn('dns.lookup'))('api.openai.com', {}, error => resolve(error)));
  assert.ok(viaCallback instanceof OfflineGuardError, 'a callback-style lookup is answered with the refusal, not a thrown error');
  class StandInSocket { constructor(url) { reached.push(`ws:${url}`); } }
  const GuardedSocket = guard.websocket(StandInSocket);
  assert.throws(() => new GuardedSocket('wss://api.openai.com/v1/realtime'), OfflineGuardError);

  assert.deepEqual(reached, [], 'nothing was reached');
  assert.equal(ledger.length, 7);
  assert.ok(ledger.every(entry => entry.openai));
  assert.equal(guard.request(standIn('http.request'), 'http.request')({ host: '127.0.0.1', port: 9 }), 'http.request', 'loopback is allowed');
});

test('every TCP connection is caught where they all end up — whatever library made it', () => {
  const ledger = [];
  const guard = createGuard({ ledger });
  const opened = [];
  const connect = guard.socketConnect(function standInConnect(...args) { opened.push(args); return this; });
  const socket = { connect };
  /* As Node itself calls it, with the arguments already gathered into an array (http, https,
     http2, tls, undici); and as a person would. */
  assert.throws(() => socket.connect([{ host: 'api.openai.com', port: 443 }, () => {}]), OfflineGuardError);
  assert.throws(() => socket.connect(443, 'api.openai.com'), OfflineGuardError);
  assert.throws(() => socket.connect({ host: 'hearth-proxy.example.workers.dev', port: 443 }), OfflineGuardError);
  assert.equal(opened.length, 0, 'no socket was opened');
  socket.connect([{ host: '127.0.0.1', port: 9 }, null]);
  socket.connect({ path: '/tmp/hearth.sock' });
  socket.connect(9);
  assert.equal(opened.length, 3, 'loopback, a local socket and the default host pass');
  assert.equal(ledger.length, 3);
});

test('in this process, every door out is the guard’s', { skip: liveOptedIn() ? 'a live evaluation was opted into' : false }, () => {
  assert.equal(offlineGuard.live, false);
  for (const [name, wrapped] of Object.entries(offlineGuard.wrapped)) assert.equal(wrapped(), true, `${name} is guarded`);
  assert.equal(isGuarded(globalThis.fetch), true);
  assert.equal(isGuarded(http.request) && isGuarded(https.request) && isGuarded(dns.lookup), true);
  assert.deepEqual(offlineGuard.ledger, [], 'and nothing in this file has tried to leave');
});

test('the suite installs the guard however it is started', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts.test, /--import \.\/tests\/support\/offline-guard\.mjs --test/, 'npm test preloads it into every test process');
  for (const file of ['hearth-world.mjs', 'openai-proxy.mjs', 'openai-fixtures.mjs']) {
    const source = fs.readFileSync(new URL(`./support/${file}`, import.meta.url), 'utf8');
    assert.match(source, /^import '\.\/offline-guard\.mjs';$/m, `${file} installs it for anything built on it`);
  }
});

test('the product never loads the guard, and the guard is not something the product could depend on', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /offline-guard|tests\//);
  for (const file of ['proxy/hearth-proxy.mjs', 'proxy/serve.mjs']) {
    assert.doesNotMatch(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), /offline-guard/, `${file} is not test code`);
  }
});

/* Run as a child, the way `node --test` would: with an endpoint in the environment — a dead port
   on loopback, so nothing could be reached even if the gate were broken — and without the opt-in. */
const runChild = (file, env) => spawnSync(process.execPath, ['--import', './tests/support/offline-guard.mjs', '--test', file], {
  cwd: new URL('..', import.meta.url),
  encoding: 'utf8',
  env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
  timeout: 120000
});
const count = (output, key) => Number((output.match(new RegExp(`ℹ ${key} (\\d+)`)) || [])[1] ?? NaN);

test('a key or an endpoint in the environment is not enough: live evaluations stay skipped without the opt-in', () => {
  const child = runChild('tests/live-intelligence-evals.mjs', { HEARTH_EVAL_ENDPOINT: 'http://127.0.0.1:9/nothing' });
  const output = `${child.stdout}\n${child.stderr}`;
  assert.equal(child.status, 0, output.slice(-2000));
  assert.equal(count(output, 'pass'), 0, 'nothing ran');
  assert.equal(count(output, 'fail'), 0);
  assert.ok(count(output, 'skipped') > 0, 'every scenario skipped');
  assert.match(output, /live model evals are opt-in: set HEARTH_LIVE_EVALS=1/);
});

test('the scripted evaluations ignore an endpoint in the environment without the opt-in', () => {
  const child = runChild('tests/intelligence-evals.mjs', { HEARTH_EVAL_ENDPOINT: 'http://127.0.0.1:9/nothing' });
  const output = `${child.stdout}\n${child.stderr}`;
  assert.equal(child.status, 0, output.slice(-2000));
  assert.equal(count(output, 'fail'), 0);
  assert.doesNotMatch(output, /live-model/, 'every row ran against the scripted model');
});
