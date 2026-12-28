// Reads words from standard input and prints how each is split. See tools/conformance.py.
import { readFileSync, writeFileSync } from 'node:fs';
import { syllabify } from '../src/index.ts';

const words = readFileSync(0, 'utf8').split('\n');
const rows = words.map((word) => {
  const { pieces, beats, source } = syllabify(word);
  return `${pieces.join('·')} ${beats} ${source}`;
});
writeFileSync(1, rows.join('\n'));
