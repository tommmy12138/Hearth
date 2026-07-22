import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { createCaptureInterpreter } = require('../js/integrations/capture-interpreter.js');

test('local fallback proposes an editable person draft without saving anything', async () => {
  const interpreter = createCaptureInterpreter();
  const result = await interpreter.interpret('Add Maya, my friend. She loves pottery and jazz. Her birthday is October 12.');
  assert.equal(result.mode, 'local');
  assert.equal(result.processor, 'local_rules_v1');
  assert.equal(result.proposals[0].type, 'person');
  assert.equal(result.proposals[0].name, 'Maya');
  assert.equal(result.proposals[0].groupKey, 'friends');
  assert.match(result.proposals[0].details[0], /pottery/i);
  assert.equal(result.proposals[0].dates[0].occasion, 'Birthday');
  assert.match(result.proposals[0].dates[0].when, /^\d{4}-10-12$/);
});

test('production adapter remains synchronous and delegates to one typed local interpreter', () => {
  let received;
  const interpreter = createCaptureInterpreter({
    interpretLocally(transcript, context) {
      received = { transcript, context };
      return { schemaVersion: 1, processor: 'local_rules_v1', raw: transcript, proposals: [] };
    }
  });
  const context = { personIds: ['1'] };
  const result = interpreter.interpret('I met Jordan today', context);
  assert.equal(result.processor, 'local_rules_v1');
  assert.deepEqual(received, { transcript: 'I met Jordan today', context });
  assert.equal(typeof result?.then, 'undefined');
});
