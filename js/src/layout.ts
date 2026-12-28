/**
 * Turn text into lines a group can chant on a steady beat.
 *
 * A line-by-line port of chant_anything/layout.py. Change both, then run `make parity`.
 */
import {
  DOT,
  loadLexicon,
  normalize,
  type Overrides,
  type Source,
  syllabify,
} from './syllables.ts';

export type Newlines = 'auto' | 'keep' | 'reflow';
export type Pace = 'even' | 'flowing';

export const MIN_BEATS = 4;
export const MAX_BEATS = 24;
// In "auto", a paragraph whose lines are all this short is verse. Email and
// Project Gutenberg wrap prose at about 72.
const VERSE_WIDTH = 60;
const set = (words: string): ReadonlySet<string> => new Set(words.split(/\s+/));
// Good words to start a line with.
const OPENERS = set(
  'and or but nor yet so that which who whom whose where when while if as than because though until unless',
);
const PREPOSITIONS = set(
  'of in on at by with for from to into upon through without within between among like is are was were',
);
// Words that sound cut off at the end of a line.
const CLINGERS = set(
  `a an the of in on at by with for from to into upon and or but nor that which who if as than my our your his her
  its their this these no not is are was were be been am do does did has have had will shall may can must would
  should could very all like`,
);
// What it costs to run on past punctuation, by strength.
const CROSSING = [0, 4, 8, 14] as const;

/** One written word, with the punctuation around it. */
export interface Word {
  lead: string;
  syllables: string[];
  trail: string;
  beats: number;
  source: Source;
}

/** One line: its words, then beats to hold the last syllable, then a breath. */
export interface Line {
  words: Word[];
  hold: number;
  breath: number;
}

/** A paragraph or verse. The label is its verse number, which is not chanted. */
export interface Stanza {
  label: string;
  lines: Line[];
}

/** A whole chant. */
export interface Sheet {
  beats: number;
  pace: Pace;
  stanzas: Stanza[];
  guesses: string[];
}

export interface ChantOptions {
  /** Beats in a line, from 4 to 24. Default 8. */
  beats?: number;
  /** "even" holds the last syllable to fill the line; "flowing" only pauses to breathe. */
  pace?: Pace;
  /** "keep" ends a line at every newline, "reflow" ignores them, "auto" keeps them in verse. */
  newlines?: Newlines;
  /** Your own pronunciations: `{ every: 'ev·er·y' }` or `{ every: 3 }`. */
  overrides?: Readonly<Record<string, string | number>>;
}

type Token = [lead: string, core: string, trail: string];

export const wordText = (word: Word): string => word.syllables.join('');
const isWordChar = (char: string): boolean => /[\p{L}\p{M}\p{N}]/u.test(char);
const total = (words: readonly Word[]): number => words.reduce((sum, word) => sum + word.beats, 0);

/** Split "self-nature" into ["self", "-"] and ["nature", ""]. */
function pieces(core: string): [string, string][] {
  const result: [string, string][] = [];
  let word = '';
  let joiner = '';
  for (const char of core) {
    if (isWordChar(char) || `'’ʼ${DOT}`.includes(char)) {
      if (joiner) {
        result.push([word, joiner]);
        word = joiner = '';
      }
      word += char;
    } else joiner += char;
  }
  return [...result, [word, joiner]];
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let pending = '';
  for (const chunk of text
    .replace(/--+|[—–]/g, '— ')
    .split(/\s+/)
    .filter(Boolean)) {
    const chars = Array.from(chunk);
    const spoken = (char: string): boolean => isWordChar(char) || chunk === '&';
    const first = chars.findIndex(spoken);
    const last = chars.findLastIndex(spoken) + 1;
    const previous = tokens.at(-1);
    if (first >= 0) {
      const part = (from: number, to?: number): string => chars.slice(from, to).join('');
      tokens.push([pending + part(0, first), part(first, last), part(last)]);
      pending = '';
    } else if (previous) previous[2] += ` ${chunk}`;
    else pending += chunk;
  }
  return tokens;
}

const RANKED: readonly Source[] = ['guess', 'varies', 'given', 'lexicon', 'dictionary'];

function toWords(text: string, overrides: Overrides): Word[] {
  const tokens = tokenize(text);
  const { phrases } = loadLexicon();
  const keys = tokens.map(([, core]) => normalize(core));
  const matched = new Map<number, readonly number[]>();
  keys.forEach((key, i) => {
    for (const phrase of phrases.get(key) ?? []) {
      if (phrase.keys.every((name, offset) => keys[i + offset] === name)) {
        phrase.lengths.forEach((lengths, offset) => matched.set(i + offset, lengths));
      }
    }
  });
  return tokens.map(([lead, core, trail], i) => {
    const syllables: string[] = [];
    let beats = 0;
    let rank = RANKED.length - 1;
    for (const [piece, joiner] of pieces(core)) {
      const found = syllabify(piece, overrides, matched.get(i));
      syllables.push(...found.pieces);
      syllables[syllables.length - 1] += joiner;
      beats += found.beats;
      rank = Math.min(rank, RANKED.indexOf(found.source));
    }
    return { lead, syllables, trail, beats, source: RANKED[rank] ?? 'guess' };
  });
}

function strength({ trail }: Word): 0 | 1 | 2 | 3 {
  if (/[.?!…]/.test(trail)) return 3;
  if (/[;:—]/.test(trail)) return 2;
  return /[,)\]]/.test(trail) ? 1 : 0;
}

function breakCost(word: Word, following: Word): number {
  const force = strength(word);
  if (force) return force === 1 ? 1 : 0;
  const opener = normalize(wordText(following));
  const cost = OPENERS.has(opener) ? 4 : PREPOSITIONS.has(opener) ? 5 : 9;
  return cost + (CLINGERS.has(normalize(wordText(word))) ? 12 : 0);
}

const paddingFor = (syllables: number, beats: number): number =>
  Math.ceil(syllables / beats) * beats - syllables;

// One spare beat is ideal: it leaves room to breathe.
const slackCost = (slack: number, beats: number): number =>
  slack === 0 ? 1 : ((slack - 1) * slack * 32) / (beats * beats);

/** Choose the cheapest set of line breaks for the whole passage, not line by line. */
function breakLines(words: readonly Word[], beats: number): Word[][] {
  const size = words.length;
  const best = new Array<number>(size + 1).fill(0);
  const after = new Array<number>(size + 1).fill(size);
  for (let i = size - 1; i >= 0; i--) {
    best[i] = Infinity;
    let syllables = 0;
    let crossed = 0;
    for (let j = i; j < size; j++) {
      const word = words[j]!;
      const following = words[j + 1];
      syllables += word.beats;
      if (syllables > beats && j > i) break;
      let cost = slackCost(paddingFor(syllables, beats), beats) + crossed + best[j + 1]!;
      if (following) cost += breakCost(word, following);
      if (cost < best[i]!) {
        best[i] = cost;
        after[i] = j + 1;
      }
      crossed += CROSSING[strength(word)];
    }
  }
  const lines: Word[][] = [];
  for (let i = 0; i < size; i = after[i]!) lines.push(words.slice(i, after[i]));
  return lines;
}

function toLine(words: Word[], beats: number, pace: Pace): Line {
  if (pace === 'flowing') {
    const last = words.at(-1);
    return { words, hold: 0, breath: last && strength(last) ? 1 : 0 };
  }
  const padding = paddingFor(total(words), beats);
  return { words, hold: Math.max(0, padding - 1), breath: Math.min(1, padding) };
}

/** Make any text chantable: one syllable, one beat. Blank lines separate stanzas. */
export function chant(text: string, options: ChantOptions = {}): Sheet {
  const { beats = 8, pace = 'even', newlines = 'auto', overrides = {} } = options;
  if (!Number.isInteger(beats) || beats < MIN_BEATS || beats > MAX_BEATS) {
    throw new RangeError(`beats must be from ${MIN_BEATS} to ${MAX_BEATS}`);
  }
  if (!['even', 'flowing'].includes(pace)) throw new RangeError("pace must be 'even' or 'flowing'");
  if (!['auto', 'keep', 'reflow'].includes(newlines)) {
    throw new RangeError("newlines must be 'auto', 'keep' or 'reflow'");
  }
  const custom = new Map(
    Object.entries(overrides).map(([key, value]) => [normalize(key.replaceAll(DOT, '')), value]),
  );
  const stanzas: Stanza[] = [];
  for (const raw of text
    .replace(/\r\n?/g, '\n')
    .normalize('NFC')
    .split(/\n[ \t]*\n/)) {
    const block = raw.trim();
    const number = /^\(?([0-9]+)[.)]\s+/.exec(block);
    const rows = block.slice(number?.[0].length ?? 0).split('\n');
    const short = rows.every((row) => Array.from(row.trim()).length <= VERSE_WIDTH);
    const verse = newlines === 'keep' || (newlines === 'auto' && short);
    const lines = (verse ? rows : [rows.join(' ')]).flatMap((row) =>
      breakLines(toWords(row, custom), beats).map((words) => toLine(words, beats, pace)),
    );
    if (lines.length) stanzas.push({ label: number?.[1] ?? '', lines });
  }
  const guesses = new Map<string, string>();
  for (const word of stanzas.flatMap(({ lines }) => lines.flatMap(({ words }) => words))) {
    const key = normalize(wordText(word));
    if (word.source === 'guess' && !guesses.has(key)) guesses.set(key, wordText(word));
  }
  return { beats, pace, stanzas, guesses: [...guesses.values()] };
}
