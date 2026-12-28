/** Ready-made combinations of the settings. */
import type { Dots, Newlines, Pace } from '../src/index.ts';

export interface Settings {
  beats: number;
  pace: Pace;
  newlines: Newlines;
  dots: Dots;
  view: 'lines' | 'grid';
  bpm: number;
  /** Hum in hertz; 0 for the drum alone. */
  tone: 0 | 110 | 147 | 196;
}

export interface Preset {
  name: string;
  about: string;
  settings: Settings;
}

const FIRST: Settings = {
  beats: 8,
  pace: 'even',
  newlines: 'auto',
  dots: 'hard',
  view: 'lines',
  bpm: 90,
  tone: 0,
};

/** The first one is what the page starts with. */
export const PRESETS: Readonly<Record<string, Preset>> = {
  first: {
    name: 'First time together',
    about: 'Eight even beats at a comfortable pace.',
    settings: FIRST,
  },
  solemn: {
    name: 'Slow and solemn',
    about: 'Six long beats over a low hum.',
    settings: { ...FIRST, beats: 6, bpm: 60, tone: 110 },
  },
  brisk: {
    name: 'Brisk',
    about: 'For people who know the words.',
    settings: { ...FIRST, dots: 'none', bpm: 132 },
  },
  speech: {
    name: 'Close to speech',
    about: 'Lines end where the phrases do, with a breath after each.',
    settings: { ...FIRST, beats: 12, pace: 'flowing', bpm: 108 },
  },
  short: {
    name: 'Short breaths',
    about: 'Four beats and a rest, for children or anyone short of breath.',
    settings: { ...FIRST, beats: 4, pace: 'flowing', bpm: 80, tone: 196 },
  },
  practice: {
    name: 'Learn it slowly',
    about: 'One column a beat, every syllable marked.',
    settings: { ...FIRST, dots: 'all', view: 'grid', bpm: 56, tone: 147 },
  },
};
