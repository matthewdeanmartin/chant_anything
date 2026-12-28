/** Reads the sheet aloud, a line at a time, with a voice that is on this device. */
import { type Line, normalize, type Word, wordText } from '../src/index.ts';
import { loadLexicon } from '../src/syllables.ts';

const INDIC = /[āīūṃṁṇñṭḍśṣḥḷṛṅ]/iu;
// Voices that sound like robots on purpose, or cannot help it.
const ROBOTS = /zarvox|trinoids|ralph|fred|espeak|robot/i;
const VOWELS: Readonly<Record<string, string>> = {
  a: 'ah',
  i: 'ee',
  u: 'oo',
  e: 'ay',
  o: 'oh',
  ai: 'eye',
  au: 'ow',
};

/** Spell a Sanskrit or Pali syllable so an English voice comes close. */
function respell(syllable: string): string {
  const marked = syllable.normalize('NFC').toLowerCase().replace(/[śṣ]/g, 'sh').replace(/ñ/g, 'ny');
  return normalize(marked)
    .replace(/([kgtdpb])h/g, '$1')
    .replace(/c(?!h)/g, 'ch')
    .replace(/ai|au|[aiueo]/g, (vowel) => VOWELS[vowel] ?? vowel);
}

function speakWord(word: Word): string {
  const text = wordText(word);
  const english = loadLexicon().counts.get(normalize(text));
  // "Gate" in the mantra has two beats; an English voice would read a garden gate.
  const foreign = INDIC.test(text) || (word.source === 'lexicon' && !english?.includes(word.beats));
  return word.lead + (foreign ? word.syllables.map(respell).join('-') : text) + word.trail;
}

/** What the voice is asked to say for a line. */
export function spokenLine(line: Line): string {
  const text = line.words.map(speakWord).join(' ');
  // Voices spell out capitals: "OR" becomes "oh are".
  return line.words.length > 1 && text === text.toUpperCase() ? text.toLowerCase() : text;
}

/** English voices that run on this device, robots first. Others may send the text away. */
export function localVoices(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const rank = (voice: SpeechSynthesisVoice): number =>
    ROBOTS.test(voice.name) ? 0 : voice.default ? 1 : 2;
  return voices
    .filter((voice) => voice.localService && /^en\b/i.test(voice.lang))
    .sort((a, b) => rank(a) - rank(b));
}

// Chrome drops the events of an utterance that nothing refers to.
export let speaking: SpeechSynthesisUtterance | undefined;

export interface ReaderOptions {
  lines: readonly string[];
  voice: () => SpeechSynthesisVoice | undefined;
  bpm: () => number;
  onLine: (line: number) => void;
  onEnd: (failed: boolean) => void;
}

export class Reader {
  readonly #options: ReaderOptions;
  #stopped = false;

  constructor(options: ReaderOptions) {
    this.#options = options;
    speechSynthesis.cancel();
    this.#say(0);
  }

  stop(): void {
    this.#stopped = true;
    speechSynthesis.cancel();
  }

  #say(index: number): void {
    const { lines, voice, bpm, onLine, onEnd } = this.#options;
    const chosen = voice();
    const text = lines[index];
    if (this.#stopped) return;
    if (text === undefined || !chosen) {
      this.stop();
      onEnd(!chosen);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = chosen;
    utterance.lang = chosen.lang;
    // Low and level. The tempo slider nudges the speed; 120 is an ordinary reading pace.
    utterance.pitch = ROBOTS.test(chosen.name) ? 1 : 0.4;
    utterance.rate = Math.min(1.5, Math.max(0.6, bpm() / 120));
    utterance.onend = () => this.#say(index + 1);
    utterance.onerror = () => {
      if (this.#stopped) return;
      this.stop();
      onEnd(true);
    };
    speaking = utterance;
    onLine(index);
    speechSynthesis.speak(utterance);
  }
}
