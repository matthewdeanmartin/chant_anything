import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { lineSounds, parseSounds } from '../site/robot/sounds.ts';
import { PREROLL, singLine } from '../site/robot/synth.ts';
import { chant } from '../src/index.ts';

const sounds = parseSounds(
  await readFile(new URL('../site/data/sounds.txt', import.meta.url), 'utf8'),
);
const sung = (text: string) =>
  chant(text)
    .stanzas.flatMap(({ lines }) => lines)
    .flatMap((line) => lineSounds(line, sounds));
const spell = (text: string): string =>
  sung(text)
    .map(({ onset, vowels, coda }) => [...onset, ...vowels, ...coda].join(' '))
    .join(', ');

test('the robot takes its sounds from the dictionary, one syllable to a beat', () => {
  assert.equal(spell('Every person'), 'EH V, R IY, P ER, S AH N');
  assert.equal(spell('our thoughts'), 'AW R, TH AO T S');
});

test('the mantra is not about a garden gate', () => {
  assert.equal(spell('gate gate'), 'G AA, T EY, G AA, T EY');
  assert.equal(spell('the garden gate'), 'DH AH, G AA R, D AH N, G EY T');
  assert.equal(spell('Buddhaṃ saraṇaṃ'), 'B UW D, D AA M, S AA, R AA, N AA M');
});

test('every beat of every text has a sound', async () => {
  const texts: { slug: string; text: string }[] = JSON.parse(
    await readFile(new URL('../site/texts.json', import.meta.url), 'utf8'),
  );
  for (const { slug, text } of texts) {
    for (const { lines } of chant(text).stanzas) {
      for (const line of lines) {
        const beats = lineSounds(line, sounds).reduce((sum, syllable) => sum + syllable.beats, 0);
        const wanted = line.words.reduce((sum, word) => sum + word.beats, line.hold);
        assert.equal(beats, wanted, slug);
      }
    }
  }
});

test('the robot stays on its note and starts vowels on the beat', () => {
  const rate = 22_050;
  const pitch = 110;
  const samples = singLine([{ onset: [], vowels: ['AA'], coda: [], beats: 1 }], {
    beat: 1,
    pitch,
    rate,
  });
  assert.ok(samples.every((sample) => Math.abs(sample) <= 0.81));
  assert.equal(Math.round(samples.length / rate), 1);
  const loudness = (from: number, to: number): number =>
    samples.slice(from * rate, to * rate).reduce((sum, sample) => sum + sample * sample, 0);
  assert.ok(loudness(0, PREROLL - 0.02) < loudness(PREROLL, PREROLL + 0.1) / 1000);
  // The sound repeats once for each cycle of the note, and not at nearby periods.
  const steady = samples.slice(0.5 * rate, 0.8 * rate);
  const match = (lag: number): number =>
    steady.reduce((sum, sample, i) => sum + sample * (steady[i + lag] ?? 0), 0);
  const lags = Array.from({ length: 200 }, (_, i) => i + 120);
  const best = lags.reduce((a, b) => (match(b) > match(a) ? b : a));
  assert.ok(Math.abs(rate / best - pitch) < 1.5, `${rate / best} Hz`);
});
