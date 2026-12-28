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
import { Player } from './player.ts';
import { SAMPLES } from './generated/samples.ts';
import { decodeState, encodeState, parseState, type State } from './share.ts';
import { localVoices, Reader, spokenLine } from './voice.ts';

const STORE = 'chant-anything';
const HOME = new URL(document.documentElement.dataset['root'] ?? './', location.href);
const PRESET = SAMPLES.find(({ slug }) => slug === document.body.dataset['preset']);
const DEFAULTS: State = {
  text: SAMPLES[0]?.text ?? '',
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
/** Whichever is running: the drum or the robot voice. */
let player: Player | Reader | null = null;
let voices: SpeechSynthesisVoice[] = [];
/** False while the page shows a preset or somebody's link, which must not replace a saved draft. */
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
  element.title = 'Change how this is said';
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

function state(): State {
  return {
    text: text.value,
    beats: input('beats').valueAsNumber,
    pace: select('pace').value === 'flowing' ? 'flowing' : 'even',
    newlines: (['keep', 'reflow'] as const).find((v) => v === select('newlines').value) ?? 'auto',
    say,
  };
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
  const dots = (['all', 'none'] as const).find((v) => v === select('dots').value) ?? 'hard';
  const grid = select('view').value === 'grid';
  box('beats-value').textContent = String(beats);
  describeTempo();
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
  for (const id of ['play', 'read', 'print', 'copy', 'share']) button(id).disabled = empty;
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

/** The text has been edited, so it is no longer the preset or link in the address bar. */
function claim(): void {
  if (mine) return;
  mine = true;
  history.replaceState(null, '', HOME);
  document.title = 'Chant Anything';
  document.querySelector('.intro')?.replaceChildren(make('h1', '', 'Your own text'));
  document.querySelector('[aria-current]')?.removeAttribute('aria-current');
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

/** Accept dots, spaces, hyphens or bullets between syllables. */
const readSpelling = (): string =>
  input('spelling')
    .value.trim()
    .split(/[\s·•.\-]+/)
    .filter(Boolean)
    .join(DOT);

function describeSpelling(): void {
  const spelling = readSpelling();
  const beats = spelling ? spelling.split(DOT).length : 0;
  box('count').textContent = beats === 1 ? '1 beat' : `${beats} beats`;
  button('save').disabled = beats === 0;
}

function ask(word: string): void {
  if (player) return;
  const key = normalize(word);
  const custom = Object.hasOwn(say, key) ? say[key] : undefined;
  const said = word ? syllabify(word).pieces.join(DOT) : '';
  input('spelling').value = custom ?? said;
  button('reset').hidden = custom === undefined;
  dialog.dataset['word'] = word;
  dialog.returnValue = '';
  describeSpelling();
  dialog.showModal();
}

input('spelling').addEventListener('input', describeSpelling);
dialog.addEventListener('close', () => {
  const spelling = readSpelling();
  if (dialog.returnValue === 'reset') {
    const key = normalize(dialog.dataset['word'] ?? '');
    say = Object.fromEntries(Object.entries(say).filter(([name]) => name !== key));
  } else if (dialog.returnValue === 'save' && spelling) {
    say = { ...say, [normalize(spelling.replaceAll(DOT, ''))]: spelling };
  } else return;
  draw();
  save();
});
button('add').addEventListener('click', () => ask(''));
sheetBox.addEventListener('click', (event) => {
  const word = event.target instanceof Element && event.target.closest<HTMLElement>('.word');
  // A hyphenated word is several words to the dictionary; offer the first.
  if (word) ask(word.dataset['word']?.split(/[^\p{L}\p{M}\p{N}'’]/u)[0] ?? '');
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

function finish(): void {
  player = null;
  void wakeLock?.release();
  wakeLock = null;
  document.body.classList.remove('chanting', 'reading');
  box('count-in').textContent = '';
  sheetBox.querySelector('.now')?.classList.remove('now');
  sheetBox.querySelector('.current')?.classList.remove('current');
  button('play').textContent = 'Chant';
  button('read').textContent = 'Robot voice';
  status.textContent = '';
}

/** Stop whatever is running. Returns whether anything was. */
function halt(): boolean {
  if (!player) return false;
  player.stop();
  finish();
  return true;
}

function begin(id: 'play' | 'read'): void {
  document.body.classList.add('chanting');
  if (id === 'read') document.body.classList.add('reading');
  button(id).textContent = 'Stop';
  navigator.wakeLock
    ?.request('screen')
    .then((lock) => {
      if (player) wakeLock = lock;
      else void lock.release();
    })
    .catch(() => undefined);
}

function readAloud(): void {
  if (halt()) return;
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

function chantAloud(): void {
  if (halt()) return;
  let done = 0;
  const stanzaEnds = sheet.stanzas.map(({ lines }) => {
    for (const { words, hold, breath } of lines) {
      done += hold + breath + words.reduce((sum, word) => sum + word.beats, 0);
    }
    return done;
  });
  begin('play');
  player = new Player({
    stanzaEnds,
    bpm: () => input('bpm').valueAsNumber,
    tone: () => Number(select('tone').value),
    onBeat: light,
    onEnd: finish,
  });
}

button('play').addEventListener('click', chantAloud);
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
  const dots = (['all', 'none'] as const).find((v) => v === select('dots').value) ?? 'hard';
  void copy(toText(sheet, { dots }), 'Sheet copied.');
});
button('share').addEventListener('click', () => {
  const now = state();
  if (
    PRESET &&
    !mine &&
    JSON.stringify(now) === JSON.stringify({ ...DEFAULTS, text: PRESET.text })
  ) {
    void copy(new URL(`${PRESET.slug}/`, HOME).href, 'Link copied.');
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
 * Three kinds of address: a preset such as /mit/, a link that carries its own text after "#",
 * and the plain page, which opens whatever this browser was last working on.
 */
async function start(): Promise<void> {
  halt();
  const packed = location.hash.slice(1);
  // "#paper" is the skip link, not a text.
  const isData = packed !== '' && !document.getElementById(packed);
  const shared = isData ? await decodeState(packed) : null;
  restoreLook();
  if (shared) {
    mine = false;
    apply(shared);
    const note = 'This text came with the link. Edit it to make it yours.';
    document
      .querySelector('.intro')
      ?.replaceChildren(make('h2', '', 'A shared chant'), make('p', '', note));
  } else {
    mine = !PRESET;
    apply(PRESET ? { ...DEFAULTS, text: PRESET.text } : (stored() ?? DEFAULTS));
    if (isData) status.textContent = 'That link is damaged, so here is something else.';
  }
  draw();
}
window.addEventListener('hashchange', () => {
  if (!document.getElementById(location.hash.slice(1))) void start();
});
new ResizeObserver(fitColumns).observe(sheetBox);
void start();
