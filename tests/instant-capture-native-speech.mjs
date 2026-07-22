import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { createNativeSpeechFacade } = require('../js/integrations/native-speech.js');

function plugin(status = 'authorized') {
  const listeners = new Map();
  return {
    started: 0,
    stopped: 0,
    cancelled: 0,
    async addListener(name, handler) { listeners.set(name, handler); },
    async permissionStatus() { return { status }; },
    async requestPermissions() { return { status }; },
    async startListening() { this.started += 1; },
    async stopListening() { this.stopped += 1; },
    async cancelListening() { this.cancelled += 1; },
    emit(name, value) { listeners.get(name)?.(value); }
  };
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('native speech never starts before permission is authorized', async () => {
  const native = plugin('notDetermined');
  const facade = createNativeSpeechFacade(native);
  const updates = [];
  assert.equal(facade.start((text, error) => updates.push({ text, error })), true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(native.started, 0);
  assert.equal(updates[0].error, 'permission-notDetermined');
});

test('partial transcript remains available when audio is interrupted', async () => {
  const native = plugin('authorized');
  const facade = createNativeSpeechFacade(native);
  const updates = [];
  facade.start((text, error) => updates.push({ text, error }));
  await new Promise(resolve => setTimeout(resolve, 0));
  native.emit('transcript', { text: 'Maya loves pottery', isFinal: false });
  native.emit('speechEnded', { text: 'Maya loves pottery', reason: 'interrupted' });
  assert.deepEqual(updates.at(-1), { text: 'Maya loves pottery', error: 'interrupted' });
});

test('stop awaits the native settled transcript so trailing words reach review', async () => {
  const native = plugin('authorized');
  let settleStop;
  native.stopListening = async function() {
    this.stopped += 1;
    return new Promise(resolve => { settleStop = resolve; });
  };
  const facade = createNativeSpeechFacade(native);
  facade.start(() => {});
  await new Promise(resolve => setTimeout(resolve, 0));
  native.emit('transcript', { text: 'Maya loves', isFinal: false });
  const stopped = facade.stop();
  native.emit('transcript', { text: 'Maya loves pottery', isFinal: true });
  settleStop({ text: 'Maya loves pottery' });
  assert.equal(await stopped, 'Maya loves pottery');
});

test('stop invalidates a start waiting for native listeners', async () => {
  const native = plugin('authorized');
  const listenerReady = deferred();
  let listenerCalls = 0;
  native.addListener = async () => {
    listenerCalls += 1;
    if (listenerCalls === 1) await listenerReady.promise;
  };
  const facade = createNativeSpeechFacade(native);
  facade.start(() => {});
  await Promise.resolve();
  const stopped = facade.stop();
  listenerReady.resolve();
  await stopped;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(native.started, 0);
});

test('cancel invalidates a start waiting for permission', async () => {
  const native = plugin('authorized');
  const permissionReady = deferred();
  native.permissionStatus = () => permissionReady.promise;
  const facade = createNativeSpeechFacade(native);
  facade.start(() => {});
  await new Promise(resolve => setImmediate(resolve));
  facade.cancel();
  permissionReady.resolve({ status: 'authorized' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(native.started, 0);
});

test('a native start that resolves after cancellation is immediately cancelled', async () => {
  const native = plugin('authorized');
  const startReady = deferred();
  native.startListening = async function() {
    this.started += 1;
    await startReady.promise;
  };
  const facade = createNativeSpeechFacade(native);
  facade.start(() => {});
  await new Promise(resolve => setImmediate(resolve));
  facade.cancel();
  startReady.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(native.started, 1);
  assert.equal(native.cancelled >= 2, true);
});
