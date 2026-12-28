/**
 * A singing robot: a buzz and some noise, shaped by filters that move the way a mouth does.
 *
 * This is formant synthesis after Klatt (1980), cut down to one steady note. It makes no use of
 * the browser, so tests can listen to it.
 */
import type { Sung } from './sounds.ts';

type Formants = readonly [f1: number, f2: number, f3: number];

const VOWELS: Readonly<Record<string, readonly [Formants, Formants?]>> = {
  AA: [[730, 1090, 2440]],
  AE: [[660, 1720, 2410]],
  AH: [[620, 1190, 2390]],
  AO: [[570, 840, 2410]],
  AW: [
    [730, 1200, 2440],
    [380, 850, 2300],
  ],
  AY: [
    [730, 1150, 2440],
    [330, 2100, 2800],
  ],
  EH: [[530, 1840, 2480]],
  ER: [[480, 1330, 1690]],
  EY: [
    [480, 1950, 2600],
    [320, 2200, 2850],
  ],
  IH: [[390, 1990, 2550]],
  IY: [[280, 2290, 3010]],
  OW: [
    [540, 950, 2400],
    [360, 800, 2300],
  ],
  OY: [
    [550, 850, 2400],
    [350, 2050, 2700],
  ],
  UH: [[440, 1020, 2240]],
  UW: [[310, 900, 2240]],
};

interface Consonant {
  /** Where the filters aim while it sounds. */
  shape: Formants;
  seconds: number;
  /** Loudness of the buzz, breath and hiss. */
  buzz: number;
  hiss: number;
  /** Centre and width of the hiss. */
  noise?: readonly [center: number, width: number];
  /** A stop closes the mouth, then bursts. */
  stop?: boolean;
  nasal?: boolean;
}

const CONSONANTS: Readonly<Record<string, Consonant>> = {
  B: {
    shape: [200, 900, 2300],
    seconds: 0.07,
    buzz: 0.12,
    hiss: 0.25,
    noise: [900, 900],
    stop: true,
  },
  D: {
    shape: [200, 1750, 2650],
    seconds: 0.065,
    buzz: 0.12,
    hiss: 0.3,
    noise: [3800, 2200],
    stop: true,
  },
  G: {
    shape: [200, 2000, 2400],
    seconds: 0.075,
    buzz: 0.12,
    hiss: 0.3,
    noise: [2100, 900],
    stop: true,
  },
  P: {
    shape: [250, 900, 2300],
    seconds: 0.11,
    buzz: 0,
    hiss: 0.4,
    noise: [1100, 1200],
    stop: true,
  },
  T: {
    shape: [250, 1750, 2650],
    seconds: 0.11,
    buzz: 0,
    hiss: 0.55,
    noise: [4200, 2500],
    stop: true,
  },
  K: {
    shape: [250, 2000, 2400],
    seconds: 0.115,
    buzz: 0,
    hiss: 0.5,
    noise: [2200, 1000],
    stop: true,
  },
  CH: {
    shape: [250, 1850, 2600],
    seconds: 0.14,
    buzz: 0,
    hiss: 0.55,
    noise: [3000, 1500],
    stop: true,
  },
  JH: {
    shape: [220, 1850, 2600],
    seconds: 0.11,
    buzz: 0.15,
    hiss: 0.4,
    noise: [2900, 1500],
    stop: true,
  },
  F: { shape: [300, 1100, 2300], seconds: 0.1, buzz: 0, hiss: 0.22, noise: [6000, 6000] },
  V: { shape: [260, 1100, 2300], seconds: 0.07, buzz: 0.4, hiss: 0.1, noise: [6000, 6000] },
  TH: { shape: [300, 1400, 2600], seconds: 0.1, buzz: 0, hiss: 0.2, noise: [6500, 5000] },
  DH: { shape: [270, 1400, 2600], seconds: 0.055, buzz: 0.42, hiss: 0.07, noise: [6500, 5000] },
  S: { shape: [300, 1700, 2600], seconds: 0.115, buzz: 0, hiss: 0.5, noise: [6500, 2600] },
  Z: { shape: [260, 1700, 2600], seconds: 0.085, buzz: 0.3, hiss: 0.28, noise: [6500, 2600] },
  SH: { shape: [300, 1850, 2500], seconds: 0.115, buzz: 0, hiss: 0.6, noise: [3000, 1500] },
  ZH: { shape: [260, 1850, 2500], seconds: 0.085, buzz: 0.3, hiss: 0.35, noise: [3000, 1500] },
  HH: { shape: [500, 1500, 2500], seconds: 0.08, buzz: 0, hiss: 0.3, noise: [1500, 2500] },
  M: { shape: [270, 1000, 2200], seconds: 0.085, buzz: 0.55, hiss: 0, nasal: true },
  N: { shape: [270, 1650, 2600], seconds: 0.08, buzz: 0.55, hiss: 0, nasal: true },
  NG: { shape: [270, 2100, 2700], seconds: 0.09, buzz: 0.5, hiss: 0, nasal: true },
  L: { shape: [360, 1050, 2800], seconds: 0.075, buzz: 0.65, hiss: 0 },
  R: { shape: [330, 1150, 1550], seconds: 0.08, buzz: 0.65, hiss: 0 },
  W: { shape: [300, 650, 2200], seconds: 0.085, buzz: 0.65, hiss: 0 },
  Y: { shape: [270, 2250, 3000], seconds: 0.08, buzz: 0.65, hiss: 0 },
};

interface Segment {
  start: number;
  shape: Formants;
  buzz: number;
  hiss: number;
  noise: readonly [number, number];
  nasal: boolean;
}

const PLAIN: readonly [number, number] = [3000, 2000];
/** Time before the first beat for its opening consonants. */
export const PREROLL = 0.25;
const SILENT: Omit<Segment, 'start' | 'shape'> = {
  buzz: 0,
  hiss: 0,
  noise: PLAIN,
  nasal: false,
};
const FALLBACK: Formants = [620, 1190, 2390];

const vowelOf = (name: string | undefined): readonly [Formants, Formants?] =>
  VOWELS[name ?? ''] ?? [FALLBACK];

function consonants(names: readonly string[], squeeze: number): [string, Consonant, number][] {
  return names.flatMap((name) => {
    const sound = CONSONANTS[name];
    return sound
      ? [[name, sound, sound.seconds * squeeze] satisfies [string, Consonant, number]]
      : [];
  });
}

const length = (sounds: readonly [string, Consonant, number][]): number =>
  sounds.reduce((sum, [, , seconds]) => sum + seconds, 0);

function addConsonants(
  segments: Segment[],
  sounds: readonly [string, Consonant, number][],
  at: number,
  near: Formants,
): number {
  let start = at;
  for (const [name, { shape, buzz, hiss, noise = PLAIN, stop, nasal = false }, seconds] of sounds) {
    // The tongue meets the palate further forward beside a front vowel.
    const back = name === 'K' || name === 'G';
    const aim: Formants = back
      ? [shape[0], near[1] * 1.08, Math.max(near[1] * 1.25, 2100)]
      : name === 'HH'
        ? near
        : shape;
    const color: readonly [number, number] = back
      ? [aim[1], 900]
      : name === 'HH'
        ? [near[1], 2500]
        : noise;
    const common = { shape: aim, noise: color, nasal };
    if (stop) {
      const open = name === 'CH' || name === 'JH' ? 0.4 : buzz ? 0.72 : 0.5;
      segments.push({ ...common, start, buzz, hiss: 0 });
      segments.push({ ...common, start: start + seconds * open, buzz: 0, hiss });
    } else segments.push({ ...common, start, buzz, hiss });
    start += seconds;
  }
  return start;
}

/** Plan a line: vowels land on beats, and consonants fit in the time before them. */
function plan(line: readonly Sung[], beat: number): { segments: Segment[]; end: number } {
  const segments: Segment[] = [{ ...SILENT, start: 0, shape: vowelOf(line[0]?.vowels[0])[0] }];
  const squeeze = Math.min(1.15, Math.max(0.5, beat / 0.55));
  let at = PREROLL;
  line.forEach((syllable, i) => {
    const end = at + syllable.beats * beat;
    const targets = syllable.vowels.flatMap((name) => vowelOf(name).filter((shape) => !!shape));
    const first = targets[0] ?? FALLBACK;
    const onset = consonants(syllable.onset, squeeze);
    if (onset.length) addConsonants(segments, onset, Math.max(0, at - length(onset)), first);
    // Sing the first shape and save any glide for the end, as singers do.
    const next = line[i + 1];
    const coda = consonants(syllable.coda, squeeze * 0.85);
    const room = end - (next ? length(consonants(next.onset, squeeze)) : 0.06);
    const closing = Math.max(at + 0.35 * beat, room - length(coda));
    const glide = Math.min(0.16, (closing - at) * 0.35);
    targets.forEach((shape, k) => {
      const start = k === 0 ? at : closing - glide * ((targets.length - k) / (targets.length - 1));
      segments.push({ ...SILENT, start, shape, buzz: 1 });
    });
    const stop = addConsonants(segments, coda, closing, targets.at(-1) ?? first);
    if (!next) segments.push({ ...SILENT, start: stop, shape: targets.at(-1) ?? first });
    at = end;
  });
  return { segments, end: at + 0.15 };
}

/** A two-pole filter that rings at one frequency. */
class Resonator {
  #a = 0;
  #b = 0;
  #c = 0;
  #y1 = 0;
  #y2 = 0;

  tune(frequency: number, width: number, rate: number): void {
    const radius = Math.exp((-Math.PI * width) / rate);
    this.#c = -radius * radius;
    this.#b = 2 * radius * Math.cos((2 * Math.PI * frequency) / rate);
    this.#a = 1 - this.#b - this.#c;
  }

  next(x: number): number {
    const y = this.#a * x + this.#b * this.#y1 + this.#c * this.#y2;
    this.#y2 = this.#y1;
    this.#y1 = y;
    return y;
  }
}

/**
 * Sing a line on one note.
 *
 * @returns Samples from -1 to 1. The first beat falls PREROLL seconds in.
 */
export function singLine(
  line: readonly Sung[],
  { beat, pitch, rate }: { beat: number; pitch: number; rate: number },
): Float32Array<ArrayBuffer> {
  const { segments, end } = plan(line, beat);
  const samples = new Float32Array(Math.ceil(end * rate));
  const throat = Array.from({ length: 5 }, () => new Resonator());
  const [hissFilter, hissFilter2] = [new Resonator(), new Resonator()];
  throat[3]?.tune(3500, 220, rate);
  throat[4]?.tune(4400, 300, rate);
  const now = {
    f1: 500,
    f2: 1500,
    f3: 2500,
    buzz: 0,
    hiss: 0,
    center: 3000,
    width: 2000,
    nasal: 0,
  };
  const first = segments[0]?.shape ?? FALLBACK;
  [now.f1, now.f2, now.f3] = first;
  let index = 0;
  let phase = 0;
  let seed = 1;
  let previous = 0;
  const STEP = 32;
  // How fast the mouth moves, and how fast the voice starts and stops.
  const move = 1 - Math.exp(-STEP / (0.018 * rate));
  const fade = 1 - Math.exp(-STEP / (0.006 * rate));
  for (let i = 0; i < samples.length; i++) {
    if (i % STEP === 0) {
      const time = i / rate;
      while ((segments[index + 1]?.start ?? Infinity) <= time) index++;
      const aim = segments[index];
      if (aim) {
        now.f1 += (aim.shape[0] - now.f1) * move;
        now.f2 += (aim.shape[1] - now.f2) * move;
        now.f3 += (aim.shape[2] - now.f3) * move;
        now.buzz += (aim.buzz - now.buzz) * fade;
        now.hiss += (aim.hiss - now.hiss) * fade;
        now.nasal += ((aim.nasal ? 1 : 0) - now.nasal) * fade;
        [now.center, now.width] = aim.noise;
      }
      throat[0]?.tune(now.f1, 70 + 60 * now.nasal, rate);
      throat[1]?.tune(now.f2, 90 + 150 * now.nasal, rate);
      throat[2]?.tune(now.f3, 130 + 150 * now.nasal, rate);
      hissFilter.tune(Math.min(now.center, rate * 0.45), now.width, rate);
      hissFilter2.tune(Math.min(now.center * 1.15, rate * 0.46), now.width * 1.3, rate);
    }
    phase += pitch / rate;
    if (phase >= 1) phase -= 1;
    // Rosenberg's glottal pulse: open slowly, shut fast.
    const pulse =
      phase < 0.4
        ? 0.5 * (1 - Math.cos((Math.PI * phase) / 0.4))
        : phase < 0.56
          ? Math.cos((Math.PI * (phase - 0.4)) / 0.32)
          : 0;
    seed = (seed * 16807) % 2147483647;
    const noise = seed / 1073741823.5 - 1;
    let voice = (pulse - 0.35 + 0.02 * noise) * now.buzz;
    for (const filter of throat) voice = filter.next(voice);
    // Lips turn flow into pressure, which brightens the sound.
    const bright = voice - 0.93 * previous;
    previous = voice;
    samples[i] = bright * 3 + hissFilter2.next(hissFilter.next(noise)) * now.hiss * 0.5;
  }
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  if (peak > 0)
    for (let i = 0; i < samples.length; i++) samples[i] = ((samples[i] ?? 0) / peak) * 0.8;
  return samples;
}
