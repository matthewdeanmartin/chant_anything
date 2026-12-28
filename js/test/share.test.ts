import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeState, encodeState, parseState, type State } from '../site/share.ts';

const state: State = {
  text: 'Gate gate pāragate\n'.repeat(500),
  beats: 8,
  pace: 'even',
  newlines: 'auto',
  say: { gate: 'ga·te' },
};

test('links round-trip', async () => {
  const packed = await encodeState(state);
  assert.match(packed, /^[\w-]+$/);
  assert.deepEqual(await decodeState(packed), state);
});

test('damaged or oversized links are refused', async () => {
  assert.equal(await decodeState('not a link'), null);
  assert.equal(await decodeState(await encodeState({ ...state, beats: 999 })), null);
  const huge = await encodeState({ ...state, text: 'om '.repeat(2_000_000) });
  assert.equal(await decodeState(huge), null);
  assert.equal(parseState('null'), null);
});
