import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chant, type ChantOptions, type Sheet, toText } from '../src/index.ts';

const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../conformance/${name}`, import.meta.url), 'utf8'));
const cases = read('cases.json') as { text: string; options?: ChantOptions }[];
const expected = read('expected.json') as Sheet[];

cases.forEach(({ text, options }, i) => {
  test(`matches Python: ${text.slice(0, 40).trim()}`, () => {
    assert.deepEqual(chant(text, options), expected[i]);
  });
});

test('README example', () => {
  assert.equal(
    toText(chant('Form is emptiness; emptiness is form.'), { dots: 'all' }),
    'Form is emp·ti·ness;  – – ○\nemp·ti·ness is form.  – – ○\n',
  );
});

test('rejects bad options', () => {
  assert.throws(() => chant('om', { beats: 3 }), RangeError);
  assert.throws(() => chant('om', { beats: 8.5 }), RangeError);
});
