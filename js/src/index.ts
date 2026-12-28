/** Make any text chantable: one note, one syllable to a beat, no rehearsal. */
export {
  chant,
  type ChantOptions,
  type Line,
  MAX_BEATS,
  MIN_BEATS,
  type Newlines,
  type Pace,
  type Sheet,
  type Stanza,
  type Word,
  wordText,
} from './layout.ts';
export { BREATH, type Dots, HOLD, showsDots, toText } from './render.ts';
export { DOT, normalize, type Source, type Syllables, syllabify } from './syllables.ts';
