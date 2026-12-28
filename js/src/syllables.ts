/**
 * Count and split syllables.
 *
 * A line-by-line port of chant_anything/syllables.py. Change both, then run `make parity`.
 */
import { LEXICON, SYLLABLES } from './generated/data.ts';

export const DOT = '·';
const VOWELS = 'aeiouy';
// Splits that are obvious to readers when the stem is itself a known word.
const SUFFIXES =
  "selves where thing right ings ness less ment ware self side time more eth est ful ing n't out day ed es ly".split(
    ' ',
  );
const PREFIXES = ['non', 'sub', 'un'];
// Vowel pairs that can be two syllables, most likely first.
const HIATUS = 'ia io iu eo ua uo ea ie oe ii ao ui ei oi ue ae ai ya'.split(' ');
const ONSETS = new Set(
  'bh bl br ch cl cr dh dr dw fl fr gh gl gr jh kh kl kr ph pl pr sh shr th thr tr tw wh wr qu'.split(
    ' ',
  ),
);
const S_ONSETS = new Set('sc sk sl sm sn sp st sw sq str spr scr spl'.split(' '));
const INDIC_MARKS = new Set('āīūṃṁṇñṭḍśṣḥḷṛṅ');
const DIGIT_BEATS: Readonly<Record<string, number>> = { '0': 2, '7': 2 };
// Longer "words" are pasted data. Splitting takes quadratic time, so leave them whole.
const MAX_SPLIT = 60;

export type Source = 'given' | 'lexicon' | 'dictionary' | 'varies' | 'guess';
export type Overrides = ReadonlyMap<string, string | number>;
type Counts = ReadonlyMap<string, readonly number[]>;
type Run = readonly [start: number, end: number];

/** How one word is chanted. An unsplittable word is one piece with several beats. */
export interface Syllables {
  pieces: string[];
  beats: number;
  source: Source;
}

interface Phrase {
  keys: string[];
  lengths: number[][];
}

export interface Lexicon {
  words: ReadonlyMap<string, readonly number[]>;
  phrases: ReadonlyMap<string, readonly Phrase[]>;
  counts: Counts;
}

const lengthsOf = (entry: string): number[] =>
  entry.split(DOT).map((piece) => Array.from(piece).length);
const contentLines = (text: string): string[] =>
  text.split('\n').filter((line) => line && !line.startsWith('#'));

let loaded: Lexicon | undefined;

/** Read the packaged word lists, once. */
export function loadLexicon(): Lexicon {
  if (loaded) return loaded;
  const counts = new Map<string, readonly number[]>();
  for (const line of contentLines(SYLLABLES)) {
    const [key = '', ...names] = line.split(' ');
    const value = key.split('/').map(Number);
    for (const name of names) counts.set(name, value);
  }
  const words = new Map<string, readonly number[]>();
  const phrases = new Map<string, Phrase[]>();
  for (const line of contentLines(LEXICON)) {
    const entries = line.split(' ');
    const keys = entries.map((entry) => entry.replaceAll(DOT, ''));
    const first = keys[0] ?? '';
    if (entries.length === 1) words.set(first, lengthsOf(line));
    else
      phrases.set(first, [
        ...(phrases.get(first) ?? []),
        { keys, lengths: entries.map(lengthsOf) },
      ]);
  }
  loaded = { words, phrases, counts };
  return loaded;
}

/** Split text into letters, keeping combining marks with their letter. */
function letters(text: string): string[] {
  const result: string[] = [];
  for (const char of text.normalize('NFC')) {
    if (result.length && /\p{M}/u.test(char)) result[result.length - 1] += char;
    else result.push(char);
  }
  return result;
}

const firstChar = (text: string): string => Array.from(text)[0] ?? '';

function plain(letter: string): string {
  const base = firstChar(firstChar(letter.normalize('NFD')).toLowerCase());
  return base === '’' || base === 'ʼ' ? "'" : base;
}

/** The lookup key: lower case, no diacritics, straight apostrophes. */
export function normalize(text: string): string {
  return letters(text).map(plain).join('');
}

const isDigit = (char: string): boolean => /\p{N}/u.test(char);

function isVowel(word: string, i: number): boolean {
  const char = word.charAt(i);
  if (char === 'u' && i > 0 && word[i - 1] === 'q') return false;
  if (char === 'y') return i > 0 && !(i + 1 < word.length && 'aeiou'.includes(word.charAt(i + 1)));
  return 'aeiou'.includes(char);
}

function nuclei(word: string): Run[] {
  const runs: Run[] = [];
  for (let i = 0; i < word.length; i++) {
    if (!isVowel(word, i)) continue;
    const last = runs.at(-1);
    if (last?.[1] === i) runs[runs.length - 1] = [last[0], i + 1];
    else runs.push([i, i + 1]);
  }
  return runs;
}

/** Whether the last vowel is a silent e, as in "made", "saved" or "makes". */
function silentEnding(word: string, runs: readonly Run[]): boolean {
  const last = runs.at(-1);
  if (runs.length < 2 || !last) return false;
  if (word.slice(...last) !== 'e') return false;
  const before = word.slice(0, last[0]);
  const after = word.slice(last[1]);
  const final = before.slice(-1);
  if (after === '') {
    const prior = before.slice(-2, -1);
    return !(final === 'l' && prior !== '' && prior !== 'l' && !VOWELS.includes(prior));
  }
  if (after === 'd') return !'td'.includes(final);
  if (after === 's') return !'scgzx'.includes(final) && !['sh', 'ch'].includes(before.slice(-2));
  return false;
}

/** The rank of the likeliest two-syllable vowel pair in a run. */
function hiatus(word: string, [start, end]: Run): number | null {
  if (end - start < 2) return null;
  const pair = word.slice(start, start + 2);
  const prior = word.charAt(start - 1);
  if (
    ['io', 'ia', 'ie'].includes(pair) &&
    start > 0 &&
    'tscg'.includes(prior) &&
    ['n', 'l'].includes(word.charAt(end))
  ) {
    return prior !== 'c' || start > 2 ? null : 0;
  }
  const rank = HIATUS.indexOf(pair);
  return rank < 0 ? null : rank;
}

/** Where to split the consonants between two vowels. */
function boundary(word: string, left: Run, right: Run): number {
  const cluster = word.slice(left[1], right[0]);
  const size = cluster.length;
  if (cluster.includes("'")) return left[1] + cluster.indexOf("'");
  if (size <= 1) return cluster === 'x' ? right[0] : left[1];
  if (cluster.startsWith('ck')) return left[1] + 2;
  if (['e', 'es', 'ed'].includes(word.slice(right[0])) && cluster.endsWith('l'))
    return right[0] - 2;
  for (let take = Math.min(3, size); take > 1; take--) {
    const onset = cluster.slice(-take);
    if (ONSETS.has(onset) || (S_ONSETS.has(onset) && size > take)) return right[0] - take;
  }
  return right[0] - 1;
}

/** Find where to split a normalized word into `beats` syllables, or null if unclear. */
function splitPoints(word: string, beats: number, counts: Counts): number[] | null {
  if (beats === 1) return [];
  if (word.length > MAX_SPLIT) return null;
  const has = (stem: string): boolean => counts.get(stem)?.includes(beats - 1) ?? false;
  for (const prefix of PREFIXES) {
    const rest = word.slice(prefix.length);
    if (word.startsWith(prefix) && rest.length > 3 && has(rest)) {
      const inner = splitPoints(rest, beats - 1, counts);
      return inner && [prefix.length, ...inner.map((point) => prefix.length + point)];
    }
  }
  for (const suffix of SUFFIXES) {
    const stem = word.slice(0, -suffix.length);
    const final = stem.slice(-1);
    const doubled = stem.length > 1 && stem.at(-2) === final && !'lsfz'.includes(final);
    if (!word.endsWith(suffix) || stem.length < 3 || doubled) continue;
    if (
      has(stem) ||
      (['ing', 'ings', 'ed', 'es', 'est', 'eth'].includes(suffix) && has(`${stem}e`))
    ) {
      const inner = splitPoints(stem, beats - 1, counts);
      return inner && [...inner, stem.length];
    }
  }
  const runs = nuclei(word);
  const dropped = silentEnding(word, runs) ? runs.pop() : undefined;
  while (runs.length < beats) {
    let best = -1;
    let bestRank = Infinity;
    runs.forEach((run, i) => {
      const rank = hiatus(word, run);
      if (rank !== null && rank < bestRank) [best, bestRank] = [i, rank];
    });
    const run = runs[best];
    if (!run) break;
    runs.splice(best, 1, [run[0], run[0] + 1], [run[0] + 1, run[1]]);
  }
  if (runs.length < beats && dropped) runs.push(dropped);
  const silent = new Set<number>();
  runs.forEach((run, i) => {
    const inside = i > 0 && i < runs.length - 1;
    if (inside && runs.length - silent.size > beats && word.slice(...run) === 'e') silent.add(i);
  });
  if (runs.length - silent.size !== beats) return null;
  const points: number[] = [];
  runs.forEach((run, i) => {
    const previous = runs[i - 1];
    if (!previous || silent.has(i)) return;
    points.push(silent.has(i - 1) ? previous[1] : boundary(word, previous, run));
  });
  return points;
}

/** Count an inflected form of a word that is in the dictionary. */
function derived(word: string, counts: Counts): number | null {
  const stem = (size: number): number => {
    const base = word.slice(0, -size);
    const found = counts.get(base) ?? counts.get(`${base}e`);
    return found && base.length > 2 ? (found[0] ?? 0) : 0;
  };
  for (const prefix of PREFIXES) {
    const rest = word.slice(prefix.length);
    const found = counts.get(rest)?.[0];
    if (word.startsWith(prefix) && rest.length > 3 && found) return found + 1;
  }
  for (const suffix of ['ness', 'less', 'ful', 'ing', 'eth', 'est', 'ly']) {
    const found = word.endsWith(suffix) ? stem(suffix.length) : 0;
    if (found) return found + 1;
  }
  for (const suffix of ["'s", 's']) {
    const found = word.endsWith(suffix) ? stem(suffix.length) : 0;
    if (!found) continue;
    const base = word.slice(0, -suffix.length);
    const hisses =
      'sxz'.includes(base.slice(-1)) ||
      ['sh', 'ch', 'ce', 'ge', 'se', 'ze'].includes(base.slice(-2));
    return found + (hisses ? 1 : 0);
  }
  const found = word.endsWith('ed') ? stem(2) : 0;
  return found ? found + ('td'.includes(word.charAt(word.length - 3)) ? 1 : 0) : null;
}

/** Guess the syllable count of an unknown normalized English word. */
function estimate(word: string): number {
  const runs = nuclei(word);
  if (!runs.length) {
    let total = 0;
    for (const char of word) total += char === 'w' ? 3 : char === "'" ? 0 : 1;
    return Math.max(1, total);
  }
  if (silentEnding(word, runs)) runs.pop();
  const extra = runs.filter((run) => (hiatus(word, run) ?? Infinity) < 6).length;
  return runs.length + extra;
}

function estimateIndic(word: string): number {
  return Math.max(1, word.match(/ai|au|[aeiou]|(?<![aeiou])r(?![aeiouh])/g)?.length ?? 0);
}

function cut(parts: readonly string[], points: readonly number[]): string[] {
  const edges = [0, ...points, parts.length];
  return edges.slice(1).map((end, i) => parts.slice(edges[i], end).join(''));
}

function fromLengths(parts: readonly string[], lengths: readonly number[]): string[] {
  let total = 0;
  return cut(
    parts,
    lengths.slice(0, -1).map((length) => (total += length)),
  );
}

function lexiconEntry(word: string, words: Lexicon['words']): readonly number[] | undefined {
  const exact = words.get(word);
  if (exact) return exact;
  for (const suffix of ["'s", 's']) {
    const base = word.slice(0, -suffix.length);
    const entry = words.get(base);
    if (word.endsWith(suffix) && entry && !'sxz'.includes(base.slice(-1))) {
      return [...entry.slice(0, -1), (entry.at(-1) ?? 0) + suffix.length];
    }
  }
  return undefined;
}

/**
 * Split one word. Middle dots in the text win: "ga·te" is always two beats.
 *
 * @param text A single word without surrounding punctuation.
 * @param overrides Lookup key (see `normalize`) to a dotted spelling or a beat count.
 * @param phrase Syllable lengths already decided by a phrase match.
 */
export function syllabify(
  text: string,
  overrides?: Overrides,
  phrase?: readonly number[],
): Syllables {
  if (text.includes(DOT)) {
    const pieces = text.split(DOT).filter(Boolean);
    return {
      pieces: pieces.length ? pieces : [text],
      beats: Math.max(1, pieces.length),
      source: 'given',
    };
  }
  const lexicon = loadLexicon();
  const parts = letters(text);
  const key = normalize(text);
  let beats: number | undefined;
  let source: Source = 'given';
  const possessive = !overrides?.has(key) && key.endsWith("'s");
  const override = overrides?.get(possessive ? key.slice(0, -2) : key);
  if (typeof override === 'string') {
    const lengths = lengthsOf(possessive ? `${override}'s` : override);
    if (lengths.reduce((a, b) => a + b, 0) === parts.length && lengths.every(Boolean)) {
      return { pieces: fromLengths(parts, lengths), beats: lengths.length, source };
    }
    beats = lengths.length;
  } else beats = override;
  if (beats === undefined) {
    const entry = phrase ?? lexiconEntry(key, lexicon.words);
    if (entry) return { pieces: fromLengths(parts, entry), beats: entry.length, source: 'lexicon' };
    const found = lexicon.counts.get(key);
    const inflected = found ? null : derived(key, lexicon.counts);
    const digits = Array.from(key).filter(isDigit);
    if (found) {
      beats = found[0] ?? 1;
      source = found.length === 1 ? 'dictionary' : 'varies';
    } else if (inflected) {
      beats = inflected;
      source = 'dictionary';
    } else if (digits.length) {
      const total = digits.reduce((sum, char) => sum + (DIGIT_BEATS[char] ?? 1), 0);
      return { pieces: [text], beats: total, source: 'guess' };
    } else {
      const indic = Array.from(text.normalize('NFC').toLowerCase()).some((c) => INDIC_MARKS.has(c));
      beats = indic ? estimateIndic(key) : estimate(key);
      source = 'guess';
    }
  }
  beats = Math.max(1, beats);
  const points = splitPoints(key, beats, lexicon.counts);
  return { pieces: points ? cut(parts, points) : [text], beats, source };
}
