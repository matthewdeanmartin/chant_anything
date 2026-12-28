import {
  BREATH,
  chant,
  DOT,
  type Dots,
  HOLD,
  type Line,
  normalize,
  type Sheet,
  showsDots,
  syllabify,
  toText,
  type Word,
  wordText,
} from '../src/index.ts';
import { TEXTS } from './generated/texts.ts';
import { Player } from './player.ts';
import { PRESETS, type Settings } from './presets.ts';
import { lineSounds, parseSounds, type Sounds } from './robot/sounds.ts';
import { PREROLL, singLine } from './robot/synth.ts';
import { decodeState, encodeState, parseState, type State } from './share.ts';
import { localVoices, Reader, spokenLine } from './voice.ts';

const STORE = 'chant-anything';
const HOME = new URL(document.documentElement.dataset['root'] ?? './', location.href);
/** The ready-made text this page is for, if any. */
const READY = TEXTS.find(({ slug }) => slug === document.body.dataset['text']);
/** The home page already has a main heading: the name of the site. */
const HEADING = document.querySelector('h1.brand') ? 'h2' : 'h1';
const DEFAULTS: State = {
  text: TEXTS[0]?.text ?? '',
  beats: 8,
  pace: 'even',
  newlines: 'auto',
  say: {},
};

function find<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`missing #${id}`);
  return element;
}
const select = (id: string): HTMLSelectElement => find(id, HTMLSelectElement);
const input = (id: string): HTMLInputElement => find(id, HTMLInputElement);
const button = (id: string): HTMLButtonElement => find(id, HTMLButtonElement);
const box = (id: string): HTMLElement => find(id, HTMLElement);

const text = find('text', HTMLTextAreaElement);
const sheetBox = box('sheet');
const status = box('status');
const dialog = find('word', HTMLDialogElement);

let say: Record<string, string> = {};
let sheet: Sheet = chant('');
/** The element that lights up on each beat. */
let beatElements: HTMLElement[] = [];
/** Whichever is running: the drum, with or without the chanting robot, or the reading robot. */
let player: Player | Reader | null = null;
let voices: SpeechSynthesisVoice[] = [];
/** False while the page shows a ready-made text or somebody's link, which must not replace a saved draft. */
let mine = true;
let wakeLock: WakeLockSentinel | null = null;

function make(tag: string, className = '', content = ''): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = content;
  return element;
}

function drawWord(word: Word, grid: boolean, dots: Dots): HTMLElement {
  const element = make('span', word.source === 'guess' ? 'word guess' : 'word');
  element.dataset['word'] = wordText(word);
  element.dataset['pieces'] = word.syllables.join(DOT);
  element.title = 'Change the beats in this word';
  const dotted = !grid && showsDots(word, dots);
  const last = word.syllables.length - 1;
  if (!grid) element.append(word.lead);
  word.syllables.forEach((syllable, i) => {
    if (dotted && i > 0) element.append(make('span', 'dot', DOT));
    const lead = grid && i === 0 ? word.lead : '';
    const tail = !grid ? '' : i === last ? word.trail : syllable.endsWith('-') ? '' : '-';
    const span = make('span', 'beat', lead + syllable + tail);
    // A word we could not split keeps its beats on the last piece.
    const beats = i === last ? word.beats - last : 1;
    if (grid && beats > 1) span.style.gridColumn = `span ${beats}`;
    for (let beat = 0; beat < beats; beat++) beatElements.push(span);
    element.append(span);
  });
  if (!grid) element.append(word.trail);
  return element;
}

/** A line as a screen reader should say it: whole words, and what to do after them. */
function describe({ words, hold, breath }: Line): string {
  const text = words.map((word) => word.lead + wordText(word) + word.trail).join(' ');
  const rests = [hold ? `hold ${hold}` : '', breath ? 'breathe' : ''].filter(Boolean).join(', ');
  return rests ? `${text} (${rests})` : text;
}

function drawLine(line: Line, grid: boolean, dots: Dots): HTMLElement {
  const paragraph = make('p', 'line');
  // Dots and split syllables would be read out letter by letter, so hide them.
  const element = make('span', 'marks');
  element.setAttribute('aria-hidden', 'true');
  paragraph.append(make('span', 'hidden', describe(line)), element);
  for (const word of line.words) {
    element.append(drawWord(word, grid, dots));
    if (!grid) element.append(' ');
  }
  for (let i = 0; i < line.hold + line.breath; i++) {
    const rest = make('span', 'beat rest', i < line.hold ? HOLD : BREATH);
    beatElements.push(rest);
    element.append(rest);
    if (!grid) element.append(' ');
  }
  return paragraph;
}

function chips(id: string, words: readonly string[]): void {
  box(id).replaceChildren(
    ...words.map((word) => {
      const chip = make('button', '', word);
      chip.setAttribute('type', 'button');
      chip.addEventListener('click', () => ask(word.replaceAll(DOT, '')));
      return chip;
    }),
  );
}

const dotsWanted = (): Dots =>
  (['all', 'none'] as const).find((v) => v === select('dots').value) ?? 'hard';

function state(): State {
  return {
    text: text.value,
    beats: input('beats').valueAsNumber,
    pace: select('pace').value === 'flowing' ? 'flowing' : 'even',
    newlines: (['keep', 'reflow'] as const).find((v) => v === select('newlines').value) ?? 'auto',
    say,
  };
}

const CONTROLS = ['beats', 'pace', 'newlines', 'dots', 'view', 'bpm', 'tone'] as const;
const control = (id: keyof Settings): HTMLInputElement | HTMLSelectElement =>
  id === 'beats' || id === 'bpm' ? input(id) : select(id);

/** Show which preset the settings match, if any. */
function namePreset(): void {
  const match = Object.entries(PRESETS).find(([, { settings }]) =>
    CONTROLS.every((id) => control(id).value === String(settings[id])),
  );
  select('preset').value = match?.[0] ?? 'custom';
  box('preset-about').textContent = match?.[1].about ?? 'Changed from a preset.';
}

/** Fold the grid in half until a long syllable such as "thoughts," fits its column. */
function fitColumns(): void {
  let columns = sheet.beats;
  while (columns > 4 && sheetBox.clientWidth / columns < 62) columns = Math.ceil(columns / 2);
  sheetBox.style.setProperty('--columns', String(columns));
  sheetBox.classList.toggle('folded', columns < sheet.beats);
}

function describeTempo(): void {
  const { value } = input('bpm');
  box('bpm-value').textContent = value;
  input('bpm').setAttribute('aria-valuetext', `${value} beats a minute`);
}

function draw(): void {
  const { beats, pace, newlines } = state();
  const dots = dotsWanted();
  const grid = select('view').value === 'grid';
  box('beats-value').textContent = String(beats);
  describeTempo();
  namePreset();
  input('beats').setAttribute('aria-valuetext', `${beats} beats`);
  sheet = chant(text.value, { beats, pace, newlines, overrides: say });
  beatElements = [];
  sheetBox.className = grid ? 'grid' : '';
  fitColumns();
  sheetBox.replaceChildren(
    ...sheet.stanzas.map(({ label, lines }) => {
      const stanza = make('div', 'stanza');
      if (label) stanza.append(make('div', 'label', label));
      stanza.append(...lines.map((line) => drawLine(line, grid, dots)));
      return stanza;
    }),
  );
  const empty = sheet.stanzas.length === 0;
  box('empty').hidden = !empty;
  for (const id of ['play', 'read', 'sing', 'print', 'copy', 'share']) button(id).disabled = empty;
  box('check').hidden = sheet.guesses.length === 0;
  chips('guesses', sheet.guesses);
  box('yours').hidden = Object.keys(say).length === 0;
  chips('overrides', Object.values(say));
}

function save(): void {
  const extras = Object.fromEntries(
    ['dots', 'view', 'tone', 'voice'].map((id) => [id, select(id).value] as const),
  );
  try {
    if (mine) localStorage.setItem(STORE, JSON.stringify(state()));
    localStorage.setItem(`${STORE}-look`, JSON.stringify({ ...extras, bpm: input('bpm').value }));
  } catch {
    // Private windows may refuse storage; the page works without it.
  }
}

function apply(next: State): void {
  text.value = next.text;
  input('beats').max = String(Math.max(16, next.beats));
  input('beats').value = String(next.beats);
  select('pace').value = next.pace;
  select('newlines').value = next.newlines;
  say = next.say;
}

/** Saved settings, which may be missing, unreadable or edited by hand. */
function look(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(`${STORE}-look`) ?? 'null');
    return typeof saved === 'object' && saved !== null ? { ...saved } : {};
  } catch {
    return {};
  }
}

function restoreLook(): void {
  const values = look();
  input('bpm').value = typeof values['bpm'] === 'string' ? values['bpm'] : '90';
  for (const id of ['dots', 'view', 'tone']) {
    const value = values[id];
    const known = [...select(id).options].some((option) => option.value === value);
    if (known) select(id).value = String(value);
  }
}

/** The text has been edited, so it is no longer the ready-made one or the link in the address bar. */
function claim(): void {
  if (mine) return;
  mine = true;
  history.replaceState(null, '', HOME);
  document.title = 'Chant Anything';
  document.querySelector('.intro')?.replaceChildren(make(HEADING, '', 'Your own text'));
  document.getElementById('source')?.remove();
  sheetBox.removeAttribute('lang');
}

function stored(): State | null {
  try {
    return parseState(localStorage.getItem(STORE) ?? '');
  } catch {
    return null;
  }
}

// --- Pronunciations

/** What the dialog is about to save: a dotted spelling, or null if it does not fit the word. */
let fixing: { key: string; pieces: string[] | null } | null = null;

/** The pieces a word falls into with this many beats, or null if it cannot. */
function pieces(word: string, beats: number): string[] | null {
  const found = syllabify(word, new Map([[normalize(word), beats]])).pieces;
  return beats > 0 && found.length === beats ? found : null;
}

function drawFix(word: string, next: string[] | null, typing = false): void {
  const key = normalize(word);
  fixing = key ? { key, pieces: next } : null;
  box('fix').hidden = !key;
  button('save').disabled = !key || !next;
  if (!next) {
    box('count').textContent = 'Use the letters of the word, and only add spaces.';
    return;
  }
  box('boxes').replaceChildren(...next.map((piece) => make('span', '', piece)));
  box('count').textContent = next.length === 1 ? '1 beat' : `${next.length} beats`;
  if (!typing) input('spelling').value = next.join(' ');
  button('fewer').disabled = !pieces(word, next.length - 1);
  button('more').disabled = !pieces(word, next.length + 1);
}

/** Open the dialog for a word on the sheet, or without one to ask which. */
function ask(word = '', shown?: string): void {
  if (player) return;
  const key = normalize(word);
  const custom = Object.hasOwn(say, key) ? say[key] : undefined;
  box('word-title').textContent = word ? `Fix “${word}”` : 'Fix a word';
  box('which-row').hidden = word !== '';
  input('which').value = word;
  button('reset').hidden = custom === undefined;
  dialog.querySelector('details')?.removeAttribute('open');
  dialog.returnValue = '';
  drawFix(word, (custom ?? shown)?.split(DOT) ?? syllabify(word).pieces);
  dialog.showModal();
}

/** Only the first word counts if several were typed. */
const which = (): string => input('which').value.trim().split(/\s+/)[0] ?? '';
input('which').addEventListener('input', () => drawFix(which(), syllabify(which()).pieces));
for (const [id, change] of [
  ['fewer', -1],
  ['more', 1],
] as const) {
  button(id).addEventListener('click', () => {
    const now = fixing?.pieces?.length ?? syllabify(which()).pieces.length;
    const next = pieces(which(), now + change);
    if (next) drawFix(which(), next);
    // A disabled button drops the keyboard focus, so hand it to the other one.
    if (button(id).disabled) button(id === 'more' ? 'fewer' : 'more').focus();
  });
}
input('spelling').addEventListener('input', () => {
  const typed = input('spelling')
    .value.trim()
    .split(/[\s·•.\-]+/)
    .filter(Boolean);
  const fits =
    normalize(typed.join('')) === normalize(which()) && typed.every((piece) => normalize(piece));
  drawFix(which(), fits ? typed : null, true);
});
dialog.addEventListener('close', () => {
  if (!fixing) return;
  const { key, pieces: chosen } = fixing;
  if (dialog.returnValue === 'reset') {
    say = Object.fromEntries(Object.entries(say).filter(([name]) => name !== key));
  } else if (dialog.returnValue === 'save' && chosen) {
    say = { ...say, [key]: chosen.join(DOT).toLowerCase() };
  } else return;
  draw();
  save();
});
button('add').addEventListener('click', () => ask());
sheetBox.addEventListener('click', (event) => {
  const word = event.target instanceof Element && event.target.closest<HTMLElement>('.word');
  if (!word) return;
  // A hyphenated word is several words to the dictionary; offer the first.
  const parts = word.dataset['word']?.split(/[^\p{L}\p{M}\p{N}'’]/u).filter(Boolean) ?? [];
  if (parts[0]) ask(parts[0], parts.length === 1 ? word.dataset['pieces'] : undefined);
});

// --- Chanting

function showLine(line: Element | null | undefined): void {
  const current = sheetBox.querySelector('.current');
  if (!line || line === current) return;
  current?.classList.remove('current');
  line.classList.add('current');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  line.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
}

function light(beat: number): void {
  sheetBox.querySelector('.now')?.classList.remove('now');
  const element = beatElements[beat];
  showLine((element ?? beatElements[0])?.closest('.line'));
  if (element) {
    element.classList.add('now');
    box('count-in').textContent = '';
  } else box('count-in').textContent = String(-beat);
}

type Mode = 'play' | 'read' | 'sing';

function finish(): void {
  player = null;
  void wakeLock?.release();
  wakeLock = null;
  const mode = document.body.dataset['mode'];
  document.body.classList.remove('chanting');
  delete document.body.dataset['mode'];
  button('stop').hidden = true;
  box('count-in').textContent = '';
  sheetBox.querySelector('.now')?.classList.remove('now');
  sheetBox.querySelector('.current')?.classList.remove('current');
  status.textContent = '';
  if (mode) button(mode).focus({ preventScroll: true });
}

/** Stop whatever is running. */
function halt(): void {
  if (!player) return;
  player.stop();
  finish();
}

function begin(mode: Mode): void {
  document.body.classList.add('chanting');
  document.body.dataset['mode'] = mode;
  button('stop').hidden = false;
  button('stop').focus({ preventScroll: true });
  navigator.wakeLock
    ?.request('screen')
    .then((lock) => {
      if (player) wakeLock = lock;
      else void lock.release();
    })
    .catch(() => undefined);
}

function readAloud(): void {
  const lines = sheet.stanzas.flatMap((stanza) => stanza.lines);
  const elements = sheetBox.querySelectorAll('.line');
  begin('read');
  player = new Reader({
    lines: lines.map(spokenLine),
    voice: () => voices[select('voice').selectedIndex] ?? voices[0],
    bpm: () => input('bpm').valueAsNumber,
    onLine: (line) => showLine(elements[line]),
    onEnd: (failed) => {
      finish();
      if (failed) status.textContent = 'The voice stopped working. Try another one.';
    },
  });
}

function listVoices(): void {
  const name = select('voice').value || look()['voice'];
  voices = localVoices(speechSynthesis.getVoices());
  select('voice').replaceChildren(...voices.map((voice) => new Option(voice.name)));
  const index = voices.findIndex((voice) => voice.name === name);
  if (index > 0) select('voice').selectedIndex = index;
  button('read').hidden = voices.length === 0;
  for (const element of document.querySelectorAll<HTMLElement>('.voice')) {
    element.hidden = voices.length < 2;
  }
}

/** The chanting robot's pronouncing dictionary, fetched the first time it sings. */
let sounds: Promise<Sounds> | undefined;
function loadSounds(): Promise<Sounds> {
  sounds ??= fetch(new URL('sounds.txt', HOME)).then(async (response) => {
    if (!response.ok) throw new Error(`sounds.txt: ${response.status}`);
    return parseSounds(await response.text());
  });
  sounds.catch(() => (sounds = undefined));
  return sounds;
}

async function chantAloud(mode: 'play' | 'sing'): Promise<void> {
  if (player) return;
  // Browsers allow sound only if it is asked for during the click, so do that before any waiting.
  const audio = new AudioContext();
  let known: Sounds | undefined;
  if (mode === 'sing') {
    button('sing').disabled = true;
    status.textContent = 'Teaching the robot to pronounce…';
    known = await loadSounds().catch(() => undefined);
    button('sing').disabled = false;
    status.textContent = known ? '' : 'The robot could not load its dictionary. Try again.';
    if (!known || player) return void audio.close();
  }
  const lines = sheet.stanzas.flatMap((stanza) => stanza.lines);
  const lineStarts: number[] = [];
  let done = 0;
  const stanzaEnds = sheet.stanzas.map((stanza) => {
    for (const { words, hold, breath } of stanza.lines) {
      lineStarts.push(done);
      done += hold + breath + words.reduce((sum, word) => sum + word.beats, 0);
    }
    return done;
  });
  const tone = (): number => Number(select('tone').value);
  begin(mode);
  player = new Player({
    audio,
    stanzaEnds,
    bpm: () => input('bpm').valueAsNumber,
    tone,
    onBeat: light,
    onEnd: finish,
    ...(known && {
      singer: {
        lineStarts,
        lead: PREROLL,
        rate: 22_050,
        sing: (index: number, beat: number, rate: number) => {
          const line = lines[index];
          const sung = line ? lineSounds(line, known) : [];
          return singLine(sung, { beat, pitch: tone() || 110, rate });
        },
      },
    }),
  });
}

button('play').addEventListener('click', () => void chantAloud('play'));
button('sing').addEventListener('click', () => void chantAloud('sing'));
button('stop').addEventListener('click', halt);
button('read').addEventListener('click', readAloud);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') halt();
});
window.addEventListener('pagehide', halt);
if ('speechSynthesis' in window) {
  listVoices();
  // Chrome fills the list in later.
  speechSynthesis.addEventListener('voiceschanged', listVoices);
}

// --- Taking it with you

async function copy(content: string, message: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(content);
    status.textContent = message;
  } catch {
    status.textContent = 'The browser would not allow copying.';
  }
}

button('print').addEventListener('click', () => window.print());
button('copy').addEventListener('click', () => {
  void copy(toText(sheet, { dots: dotsWanted() }), 'Sheet copied.');
});
button('share').addEventListener('click', () => {
  const now = state();
  if (READY && !mine && JSON.stringify(now) === JSON.stringify({ ...DEFAULTS, text: READY.text })) {
    void copy(new URL(`${READY.slug}/`, HOME).href, 'Link copied.');
    return;
  }
  void encodeState(now).then((packed) =>
    copy(new URL(`#${packed}`, HOME).href, 'Link copied. The whole text is in it.'),
  );
});

// --- Start

// The address can change without a page load, so pin relative links to where they point now.
for (const link of document.links) link.href = link.href;
const icon = document.querySelector<HTMLLinkElement>('link[rel=icon]');
if (icon) icon.href = icon.href;
text.addEventListener('input', claim);
// On a phone the settings would push the sheet out of sight.
if (matchMedia('(max-width: 55.99rem)').matches) box('settings').removeAttribute('open');
select('preset').addEventListener('input', () => {
  const preset = PRESETS[select('preset').value];
  if (!preset) return;
  for (const id of CONTROLS) control(id).value = String(preset.settings[id]);
  draw();
  save();
});
for (const element of [
  text,
  ...['beats', 'bpm'].map(input),
  ...['pace', 'newlines', 'dots', 'view', 'tone', 'voice'].map(select),
]) {
  element.addEventListener('input', () => {
    if (!player) draw();
    else describeTempo();
    save();
  });
}

/**
 * Three kinds of address: a ready-made text such as /mit/, a link that carries its own text after "#",
 * and the plain page, which opens whatever this browser was last working on.
 */
async function start(): Promise<void> {
  halt();
  const packed = location.hash.slice(1);
  // "#pane" is the skip link, not a text.
  const isData = packed !== '' && !document.getElementById(packed);
  const shared = isData ? await decodeState(packed) : null;
  restoreLook();
  if (shared) {
    mine = false;
    apply(shared);
    const note = 'This text came with the link. Edit it to make it yours.';
    document
      .querySelector('.intro')
      ?.replaceChildren(make(HEADING, '', 'A shared chant'), make('p', '', note));
  } else {
    mine = !READY;
    apply(READY ? { ...DEFAULTS, text: READY.text } : (stored() ?? DEFAULTS));
    if (isData) status.textContent = 'That link is damaged, so here is something else.';
  }
  draw();
}
window.addEventListener('hashchange', () => {
  if (!document.getElementById(location.hash.slice(1))) void start();
});
new ResizeObserver(fitColumns).observe(sheetBox);
void start();
