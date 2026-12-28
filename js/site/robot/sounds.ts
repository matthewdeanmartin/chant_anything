/** Works out which speech sounds a syllable has, one syllable for each beat. */
import { type Line, normalize, type Word, wordText } from '../../src/index.ts';

/** Sounds are ARPAbet names, as in the CMU dictionary. */
export interface Sung {
  onset: string[];
  /** One vowel, or more when a word has fewer beats than vowels. */
  vowels: string[];
  coda: string[];
  /** Beats the syllable lasts. */
  beats: number;
}

const NAMES =
  'AA AE AH AO AW AY B CH D DH EH ER EY F G HH IH IY JH K L M N NG OW OY P R S SH T TH UH UW V W Y Z ZH'.split(
    ' ',
  );
const CODES = 'ABCDEFbcdeGHIfghJKjklmnNLMprsStTOPvwyzZ';
const VOWELS = new Set('AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW'.split(' '));
export const isVowel = (sound: string): boolean => VOWELS.has(sound);

export type Sounds = ReadonlyMap<string, readonly string[]>;

export function parseSounds(text: string): Sounds {
  return new Map(
    text
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [word = '', ...found] = line.split(' ');
        return [word, found];
      }),
  );
}

const expand = (codes: string): string[] =>
  Array.from(codes, (code) => NAMES[CODES.indexOf(code)] ?? 'AH');

// Clusters that can start an English syllable, apart from single consonants.
const ONSETS = new Set(
  `B L,B R,K L,K R,K W,D R,D W,F L,F R,G L,G R,G W,P L,P R,S K,S L,S M,S N,S P,S T,S W,SH R,T R,T W,TH R,TH W,HH W,
  B Y,K Y,F Y,HH Y,M Y,P Y,V Y,S K R,S K W,S P L,S P R,S T R`
    .split(',')
    .map((cluster) => cluster.trim()),
);

/** Give each vowel the longest run of consonants that can start a syllable. */
function split(sounds: readonly string[]): Omit<Sung, 'beats'>[] {
  const result: Omit<Sung, 'beats'>[] = [];
  let waiting: string[] = [];
  for (const sound of sounds) {
    if (!isVowel(sound)) {
      waiting.push(sound);
      continue;
    }
    const previous = result.at(-1);
    let start = 0;
    if (previous) {
      while (waiting.length - start > 1 && !ONSETS.has(waiting.slice(start).join(' '))) start++;
      if (waiting[start] === 'NG') start++;
      previous.coda.push(...waiting.slice(0, start));
    }
    result.push({ onset: waiting.slice(start), vowels: [sound], coda: [] });
    waiting = [];
  }
  result.at(-1)?.coda.push(...waiting);
  return result;
}

// Spelling rules for words the dictionary lacks, tried in order.
const LETTERS: readonly [RegExp, string][] = [
  [/^tion/, 'SH AH N'],
  [/^sion/, 'ZH AH N'],
  [/^tch/, 'CH'],
  [/^igh/, 'AY'],
  [/^(ch)/, 'CH'],
  [/^(sh)/, 'SH'],
  [/^(th)/, 'TH'],
  [/^(ph)/, 'F'],
  [/^(wh)/, 'W'],
  [/^(ck)/, 'K'],
  [/^(ng)/, 'NG'],
  [/^(qu)/, 'K W'],
  [/^(ee|ea|ie)/, 'IY'],
  [/^(oo|ou|ew|ue)/, 'UW'],
  [/^(ai|ay|ei|ey)/, 'EY'],
  [/^(oa|ow)/, 'OW'],
  [/^(oi|oy)/, 'OY'],
  [/^(au|aw)/, 'AO'],
  [/^(ar)/, 'AA R'],
  [/^(er|ir|ur)/, 'ER'],
  [/^(or)/, 'AO R'],
  [/^a/, 'AE'],
  [/^e/, 'EH'],
  [/^i/, 'IH'],
  [/^o/, 'AA'],
  [/^u/, 'AH'],
  [/^y(?=[aeiou])/, 'Y'],
  [/^y/, 'IY'],
  [/^x/, 'K S'],
  [/^c(?=[eiy])/, 'S'],
  [/^j/, 'JH'],
];
// Sanskrit, Pali and Japanese are spelled much as they sound.
const INDIC: readonly [RegExp, string][] = [
  [/^(kh|gh|th|dh|ph|bh)/, ''],
  [/^ch/, 'CH'],
  [/^sh/, 'SH'],
  [/^ai/, 'AY'],
  [/^au/, 'AW'],
  [/^aa/, 'AA'],
  [/^a/, 'AA'],
  [/^i/, 'IY'],
  [/^u/, 'UW'],
  [/^e/, 'EY'],
  [/^o/, 'OW'],
  [/^c/, 'CH'],
  [/^j/, 'JH'],
];
const CONSONANTS: Readonly<Record<string, string>> = {
  b: 'B',
  c: 'K',
  d: 'D',
  f: 'F',
  g: 'G',
  h: 'HH',
  k: 'K',
  l: 'L',
  m: 'M',
  n: 'N',
  p: 'P',
  q: 'K',
  r: 'R',
  s: 'S',
  t: 'T',
  v: 'V',
  w: 'W',
  y: 'Y',
  z: 'Z',
};

/** Sound out a syllable from its letters. */
export function soundOut(syllable: string, indic: boolean): string[] {
  const marked = syllable.normalize('NFC').toLowerCase().replace(/[śṣ]/g, 'sh').replace(/ñ/g, 'ny');
  let rest = normalize(marked).replace(/[^a-z]/g, '');
  if (!indic) rest = rest.replace(/([aeiouy][^aeiouy]+)e$/, '$1').replace(/([^aeiou])\1/g, '$1');
  const sounds: string[] = [];
  while (rest) {
    const rule = (indic ? INDIC : LETTERS).find(([pattern]) => pattern.test(rest));
    const taken = rule?.[0].exec(rest)?.[0] ?? rest.charAt(0);
    const made = rule?.[1] || CONSONANTS[taken.charAt(0)];
    if (made) sounds.push(...made.split(' '));
    rest = rest.slice(taken.length);
  }
  return sounds.some(isVowel) ? sounds : [...sounds, 'AH'];
}

const INDIC_MARKS = /[āīūṃṁṇñṭḍśṣḥḷṛṅ]/iu;

/** Fit syllables to beats: join extras on the end, or stretch the last one. */
function fit(syllables: Omit<Sung, 'beats'>[], beats: number): Sung[] {
  const result = syllables.map((syllable) => ({ ...syllable, beats: 1 }));
  while (result.length > beats) {
    const last = result.pop();
    const previous = result.at(-1);
    if (!last || !previous) break;
    // "Our" as one beat: the vowels run together.
    if (previous.coda.length || last.onset.length) previous.coda.push(...last.onset, ...last.coda);
    else {
      previous.vowels.push(...last.vowels);
      previous.coda.push(...last.coda);
    }
  }
  const last = result.at(-1);
  if (last) last.beats += beats - result.length;
  return result;
}

function wordSounds(word: Word, sounds: Sounds): Sung[] {
  const text = wordText(word);
  const key = normalize(text);
  const indic = INDIC_MARKS.test(text);
  const known = indic ? [] : (sounds.get(key) ?? []).map((codes) => split(expand(codes)));
  const exact = known.find((syllables) => syllables.length === word.beats);
  if (exact) return fit(exact, word.beats);
  // A listed word with other beats, such as "gate" in the mantra, is a different word.
  const foreign = indic || (word.source === 'lexicon' && !known.some((s) => s.length > word.beats));
  if (known[0] && !foreign) return fit(known[0], word.beats);
  const pieces = word.syllables.flatMap((syllable) => {
    const part = sounds.get(normalize(syllable).replace(/[^a-z']/g, ''))?.[0];
    const whole = !foreign && word.syllables.length > 1 && part ? split(expand(part)) : [];
    return whole.length === 1 ? whole : split(soundOut(syllable, foreign)).slice(0, 1);
  });
  return fit(pieces, word.beats);
}

/** Every syllable of a line in order, the last one held through its rests. */
export function lineSounds(line: Line, sounds: Sounds): Sung[] {
  const result = line.words.flatMap((word) => wordSounds(word, sounds));
  const last = result.at(-1);
  if (last) last.beats += line.hold;
  return result;
}
