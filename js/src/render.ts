/** Chant sheets as plain text, and the pieces a page needs to draw one. */
import { type Line, type Sheet, type Word, wordText } from './layout.ts';
import { DOT } from './syllables.ts';

export type Dots = 'hard' | 'all' | 'none';

export const HOLD = '–';
export const BREATH = '○';

/** Whether to show dots between a word's syllables. */
export function showsDots(word: Word, dots: Dots): boolean {
  const hard = word.syllables.length > 2 || ['guess', 'lexicon', 'given'].includes(word.source);
  return dots === 'all' || (dots === 'hard' && hard);
}

const rest = (line: Line): string =>
  [...Array<string>(line.hold).fill(HOLD), ...Array<string>(line.breath).fill(BREATH)].join(' ');

/** Render a sheet as plain text. */
export function toText(sheet: Sheet, options: { title?: string; dots?: Dots } = {}): string {
  const { title = '', dots = 'hard' } = options;
  const blocks = title ? [title] : [];
  for (const { label, lines } of sheet.stanzas) {
    const rows = lines.map((line) => {
      const words = line.words.map(
        (word) =>
          word.lead +
          (showsDots(word, dots) ? word.syllables.join(DOT) : wordText(word)) +
          word.trail,
      );
      return `${words.join(' ')}  ${rest(line)}`.trimEnd();
    });
    blocks.push([...(label ? [`${label}.`] : []), ...rows].join('\n'));
  }
  return `${blocks.join('\n\n')}\n`;
}
