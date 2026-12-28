/** What a page remembers and what a link carries. Both may be old, edited or hostile. */
import { MAX_BEATS, MIN_BEATS, type Newlines, type Pace } from '../src/index.ts';

export interface State {
  text: string;
  beats: number;
  pace: Pace;
  newlines: Newlines;
  say: Record<string, string>;
}

// Limits keep a hostile link from freezing the page. They are far above any real chant.
const MAX_TEXT = 100_000;
const MAX_WORD = 100;
const MAX_WORDS = 500;

/** Return the state if every part of it is usable, else null. */
export function parseState(json: string): State | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const { text, beats, pace, newlines, say } = raw as Record<string, unknown>;
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null;
  if (typeof beats !== 'number' || !Number.isInteger(beats)) return null;
  if (beats < MIN_BEATS || beats > MAX_BEATS) return null;
  if (pace !== 'even' && pace !== 'flowing') return null;
  if (newlines !== 'auto' && newlines !== 'keep' && newlines !== 'reflow') return null;
  if (typeof say !== 'object' || say === null) return null;
  const entries = Object.entries(say)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .filter(([word, spelling]) => word.length <= MAX_WORD && spelling.length <= MAX_WORD);
  if (entries.length > MAX_WORDS) return null;
  return { text, beats, pace, newlines, say: Object.fromEntries(entries) };
}

async function pump(
  bytes: Uint8Array<ArrayBuffer>,
  through: CompressionStream | DecompressionStream,
  limit = Infinity,
): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const reader = new Blob([bytes]).stream().pipeThrough(through).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new RangeError('too long');
    }
    chunks.push(new Uint8Array(value));
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

/** Pack a state into a URL fragment. Fragments are never sent to the server. */
export async function encodeState(state: State): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  let binary = '';
  for (const byte of await pump(bytes, new CompressionStream('deflate-raw'))) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export async function decodeState(packed: string): Promise<State | null> {
  try {
    const binary = atob(packed.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const limit = MAX_TEXT * 6;
    const plain = await pump(bytes, new DecompressionStream('deflate-raw'), limit);
    return parseState(new TextDecoder().decode(plain));
  } catch {
    return null;
  }
}
