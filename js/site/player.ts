/** Keeps the beat: a wooden drum, bells at the ends, and a hum to match if wanted. */

/** Somebody who sings each line along with the drum. */
export interface Singer {
  /** The beat on which each line starts. */
  lineStarts: readonly number[];
  /** Seconds of sound before a line's first beat, for its opening consonants. */
  lead: number;
  /** Samples a second. */
  rate: number;
  sing: (line: number, beatSeconds: number, rate: number) => Float32Array<ArrayBuffer>;
}

export interface PlayerOptions {
  /** Made during a click, or the browser keeps it silent. The player closes it. */
  audio: AudioContext;
  singer?: Singer;
  /** Beats after which a stanza ends, in order. The last one ends the chant. */
  stanzaEnds: readonly number[];
  bpm: () => number;
  /** Hum frequency in hertz, or 0 for none. */
  tone: () => number;
  /** Called as each beat sounds; negative beats are the count-in. */
  onBeat: (beat: number) => void;
  onEnd: () => void;
}

const COUNT_IN = 4;
const BELL_PARTIALS = [
  [1, 0.5, 5],
  [1.004, 0.3, 5],
  [2.71, 0.22, 3],
  [5.15, 0.1, 1.6],
] as const;

export class Player {
  readonly #audio: AudioContext;
  readonly #options: PlayerOptions;
  readonly #hum: OscillatorNode;
  readonly #humLevel: GainNode;
  readonly #queue: { beat: number; at: number }[] = [];
  #next = -COUNT_IN;
  #nextAt: number;
  #timer = 0;
  #frame = 0;
  #stopped = false;
  /** Seconds a beat lasts in the line being sung. */
  #sungBeat = 0;
  /** The next line, sung ahead of time so that the drum never waits for it. */
  #ready: { line: number; beat: number; samples: Float32Array<ArrayBuffer> } | null = null;

  constructor(options: PlayerOptions) {
    this.#options = options;
    this.#audio = options.audio;
    const { destination, currentTime } = this.#audio;
    void this.#audio.resume();
    this.#hum = new OscillatorNode(this.#audio, { type: 'triangle', frequency: 110 });
    this.#humLevel = new GainNode(this.#audio, { gain: 0 });
    this.#hum.connect(this.#humLevel).connect(destination);
    this.#hum.start();
    this.#bell(currentTime + 0.05, 0.5);
    this.#nextAt = currentTime + 2.5;
    this.#prepare(0);
    this.#timer = window.setInterval(() => this.#schedule(), 50);
    this.#draw();
  }

  stop(): void {
    if (this.#stopped) return;
    this.#stopped = true;
    clearInterval(this.#timer);
    cancelAnimationFrame(this.#frame);
    void this.#audio.close();
  }

  #schedule(): void {
    const now = this.#audio.currentTime;
    const tone = this.#options.tone();
    if (tone) this.#hum.frequency.setTargetAtTime(tone, now, 0.03);
    this.#humLevel.gain.setTargetAtTime(tone ? 0.09 : 0, now, 0.15);
    const total = this.#options.stanzaEnds.at(-1) ?? 0;
    // Browsers slow timers down in background tabs, so look further ahead there.
    const { singer } = this.#options;
    const horizon = now + (document.hidden ? 2 : singer ? 0.6 : 0.2);
    while (this.#nextAt < horizon && this.#next <= total) {
      const last = this.#next === total;
      const line = singer && !last ? singer.lineStarts.indexOf(this.#next) : -1;
      if (line >= 0) this.#sing(line, this.#nextAt);
      if (this.#options.stanzaEnds.includes(this.#next))
        this.#bell(this.#nextAt, last ? 0.5 : 0.15);
      if (!last) this.#wood(this.#nextAt);
      this.#queue.push({ beat: this.#next, at: this.#nextAt });
      // A line already sung cannot change speed, so a new tempo waits for the next one.
      this.#nextAt += this.#next >= 0 && this.#sungBeat ? this.#sungBeat : 60 / this.#options.bpm();
      this.#next += 1;
    }
  }

  #prepare(line: number): void {
    const { singer, bpm } = this.#options;
    if (!singer || this.#stopped || line >= singer.lineStarts.length) return;
    const beat = 60 / bpm();
    this.#ready = { line, beat, samples: singer.sing(line, beat, singer.rate) };
  }

  #sing(line: number, at: number): void {
    const { singer, bpm } = this.#options;
    if (!singer) return;
    if (this.#ready?.line !== line || this.#ready.beat !== 60 / bpm()) this.#prepare(line);
    if (!this.#ready) return;
    const { samples, beat } = this.#ready;
    this.#sungBeat = beat;
    const buffer = new AudioBuffer({ length: samples.length, sampleRate: singer.rate });
    buffer.copyToChannel(samples, 0);
    const source = new AudioBufferSourceNode(this.#audio, { buffer });
    const level = new GainNode(this.#audio, { gain: 0.6 });
    source.connect(level).connect(this.#audio.destination);
    const start = at - singer.lead;
    // If this is late, skip what should already have been heard.
    source.start(Math.max(start, 0), Math.max(0, this.#audio.currentTime - start));
    window.setTimeout(() => this.#prepare(line + 1), 100);
  }

  #draw(): void {
    let latest: number | undefined;
    while (this.#queue[0] && this.#queue[0].at <= this.#audio.currentTime) {
      latest = this.#queue.shift()?.beat;
    }
    if (latest === this.#options.stanzaEnds.at(-1)) {
      clearInterval(this.#timer);
      this.#humLevel.gain.setTargetAtTime(0, this.#audio.currentTime, 0.3);
      // Let the last bell ring out.
      window.setTimeout(() => this.stop(), 5500);
      this.#options.onEnd();
      return;
    }
    if (latest !== undefined) this.#options.onBeat(latest);
    this.#frame = requestAnimationFrame(() => this.#draw());
  }

  #strike(at: number, frequency: number, level: number, seconds: number): OscillatorNode {
    const tone = new OscillatorNode(this.#audio, { frequency });
    const gain = new GainNode(this.#audio, { gain: 0 });
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    tone.connect(gain).connect(this.#audio.destination);
    tone.start(at);
    tone.stop(at + seconds);
    return tone;
  }

  #wood(at: number): void {
    const body = this.#strike(at, 400, 0.45, 0.16);
    body.frequency.setValueAtTime(400, at);
    body.frequency.exponentialRampToValueAtTime(260, at + 0.05);
    this.#strike(at, 830, 0.12, 0.05);
  }

  #bell(at: number, level: number): void {
    for (const [ratio, share, seconds] of BELL_PARTIALS) {
      this.#strike(at, 330 * ratio, level * share, seconds);
    }
  }
}
