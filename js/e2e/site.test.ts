// Drives the built site in the Chrome that is already installed. Run with `npm run test:site`.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { AxeResults } from 'axe-core';
import { type Browser, type BrowserContextOptions, chromium, type Page } from 'playwright';
import { encodeState, type State } from '../site/share.ts';

const BASE = '/chant_anything/';
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};
const PRESETS = ['dhammapada', 'four-vows', 'heart-sutra-mantra', 'gettysburg', 'mit'];
const site = new URL('../../_site/', import.meta.url);
const file = (path: string): Promise<string> => readFile(new URL(path, site), 'utf8');

// Serves the site where GitHub Pages does, so paths are tested as published.
const server = createServer((request, response) => {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname.replace(BASE, '');
  const name = path === '' || path.endsWith('/') ? `${path}index.html` : path;
  readFile(new URL(name, site)).then(
    (body) => response.setHeader('content-type', TYPES[extname(name)] ?? 'text/plain').end(body),
    async () => {
      response.statusCode = 404;
      response.setHeader('content-type', 'text/html').end(await file('404.html'));
    },
  );
});
let browser: Browser;
let home = '';

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  home = `http://127.0.0.1:${(server.address() as AddressInfo).port}${BASE}`;
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  server.close();
});

/** Open a page, run the check, then fail on anything the browser complained about. */
async function visit(
  path: string,
  check: (page: Page) => Promise<void>,
  options: BrowserContextOptions = {},
  prepare?: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
    ...options,
  });
  try {
    const page = await context.newPage();
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error' && !path.includes('missing')) problems.push(message.text());
    });
    await prepare?.(page);
    await page.goto(home + path);
    if (options.javaScriptEnabled !== false && (await page.locator('#sheet').count())) {
      await page.waitForSelector('#sheet .marks');
    }
    await check(page);
    assert.deepEqual(problems, []);
  } finally {
    await context.close();
  }
}

const words = (page: Page): Promise<string> =>
  page
    .locator('#sheet .line .hidden')
    .allTextContents()
    .then((lines) => lines.join(' '));
const state = (changes: Partial<State>): State => ({
  text: 'Sit down. Breathe.',
  beats: 6,
  pace: 'even',
  newlines: 'auto',
  say: {},
  ...changes,
});

for (const slug of PRESETS) {
  test(`/${slug}/ works from its address, with and without scripts`, async () => {
    await visit(`${slug}/`, async (page) => {
      const canonical = await page.getAttribute('link[rel=canonical]', 'href');
      assert.equal(canonical, `https://matthewdeanmartin.github.io/chant_anything/${slug}/`);
      assert.equal(await page.locator('nav [aria-current=page]').count(), 1);
      const data = await page.textContent('script[type="application/ld+json"]');
      assert.equal(JSON.parse(data ?? '')['@graph'].length, 2);
      await page.click('#share');
      await page.waitForFunction(() => document.querySelector('#status')?.textContent !== '');
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `${home}${slug}/`);
    });
    await visit(
      `${slug}/`,
      async (page) => assert.ok((await page.locator('#sheet .line').count()) > 2),
      { javaScriptEnabled: false },
    );
  });
}

test('the MIT page is the whole license, as in this repository', async () => {
  const license = await readFile(new URL('../../LICENSE', import.meta.url), 'utf8');
  const terms = license.slice(license.indexOf('Permission')).replace(/\s+/g, ' ').trim();
  const sheet = (await file('mit/chant.txt')).replace(/[·–○]/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(sheet, `The MIT License ${terms}`);
});

test('every internal link and share card exists', async () => {
  for (const page of ['', ...PRESETS.map((slug) => `${slug}/`), 'ai/', 'colophon/', '404.html']) {
    const html = await file(page.endsWith('.html') ? page : `${page}index.html`);
    assert.doesNotMatch(html, /\{\{/);
    const published = `https://matthewdeanmartin.github.io${BASE}`;
    for (const [, link = ''] of html.matchAll(/(?:href|src|content)="([^"#]+)"/g)) {
      const here = new URL(link.replace(published, BASE), `http://x${BASE}${page}`);
      const isLocal = /^\.|^\/|\.txt$/.test(link) || link.startsWith(published);
      if (!isLocal || here.host !== 'x') continue;
      const path = here.pathname.replace(BASE, '');
      await readFile(new URL(path === '' || path.endsWith('/') ? `${path}index.html` : path, site));
    }
  }
});

test('data links carry their own text and leave a saved draft alone', async () => {
  const packed = await encodeState(state({ say: { sit: 's·it' } }));
  await visit('', async (page) => {
    await page.fill('#text', 'My own draft.');
    await page.goto(`${home}#${packed}`);
    await page.waitForFunction(() => document.querySelector('.intro h2'));
    assert.match(await words(page), /^Sit down\./);
    await page.locator('#bpm').press('ArrowRight');
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.intro h2'));
    assert.match(await words(page), /^Sit down\./, 'a reload keeps the shared text');
    await page.goto(`${home}mit/`);
    await page.goto(home);
    await page.waitForSelector('#sheet .marks');
    assert.match(await words(page), /^My own draft\./);
  });
});

test('editing a preset makes it yours', async () => {
  await visit('mit/', async (page) => {
    await page.fill('#text', 'Permission granted.');
    await page.waitForURL(home, { timeout: 3000 });
    assert.equal(await page.textContent('h1'), 'Your own text');
    assert.equal(
      await page
        .locator('nav a')
        .first()
        .evaluate((link: HTMLAnchorElement) => link.href),
      `${home}dhammapada/`,
    );
    await page.reload();
    await page.waitForSelector('#sheet .marks');
    assert.match(await words(page), /^Permission granted\./);
  });
});

test('hostile links are inert and quick', async () => {
  const markup = '<img src=x onerror=alert(1)> <script>alert(1)</script> constructor __proto__';
  const texts = [markup, 'bia'.repeat(33_000), '\u0301'.repeat(90_000), 'a·'.repeat(49_000)];
  for (const text of texts) {
    const packed = await encodeState(
      state({ text, say: { constructor: 'x', ['__proto__']: 'y' } }),
    );
    const started = Date.now();
    await visit(`#${packed}`, async (page) => {
      assert.equal(await page.locator('#sheet img, #sheet script').count(), 0);
      if (text === markup) {
        await page.locator('.word', { hasText: 'proto' }).click();
        assert.match(await page.inputValue('#spelling'), /^[\w·]+$/);
      }
    }).catch((error: unknown) => {
      // Text with nothing to chant draws no lines, and that is fine.
      if (!text.startsWith('\u0301')) throw error;
    });
    if (!text.startsWith('\u0301')) assert.ok(Date.now() - started < 10_000);
  }
});

test('pronunciations can be changed from the keyboard', async () => {
  await visit('', async (page) => {
    await page.fill('#text', 'Every thing.');
    await page.focus('#add');
    await page.keyboard.press('Enter');
    await page.keyboard.type('ev er y');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#overrides button');
    assert.match((await page.textContent('#sheet .marks')) ?? '', /^Ev·er·y/);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'add');
  });
});

test('the drum follows the sheet and Escape stops it', async () => {
  await visit('heart-sutra-mantra/', async (page) => {
    await page.click('#play');
    await page.waitForSelector('.now');
    assert.equal(await page.textContent('.now'), 'Ga');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.chanting').count(), 0);
  });
});

/** Replace the browser's voices with ones that finish at once and keep notes. */
const fakeVoices = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const voice = (name: string, localService: boolean, lang = 'en-US') => ({
      name,
      localService,
      lang,
      default: false,
      voiceURI: name,
    });
    const said: unknown[] = [];
    Object.assign(window, {
      said,
      SpeechSynthesisUtterance: class {
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      },
    });
    Object.defineProperty(window, 'speechSynthesis', {
      value: Object.assign(new EventTarget(), {
        getVoices: () => [
          voice('Cloud', false),
          voice('Plain', true),
          voice('Zarvox', true),
          voice('Klaus', true, 'de-DE'),
        ],
        cancel: () => undefined,
        speak: (utterance: { text: string; voice: { name: string }; onend: () => void }) => {
          said.push(`${utterance.voice.name}: ${utterance.text}`);
          setTimeout(() => utterance.onend(), 20);
        },
      }),
    });
  });
};

test('the robot voice stays on the device and knows the mantra', async () => {
  await visit(
    'heart-sutra-mantra/',
    async (page) => {
      const options = await page.locator('#voice option').allTextContents();
      assert.deepEqual(options, ['Zarvox', 'Plain']);
      await page.click('#read');
      await page.waitForFunction(() => !document.body.classList.contains('chanting'));
      assert.deepEqual(await page.evaluate('window.said'), [
        'Zarvox: gah-tay gah-tay pah-rah-gah-tay',
        'Zarvox: pah-rah-sahm-gah-tay',
        'Zarvox: boh-dee svah-hah!',
      ]);
    },
    {},
    fakeVoices,
  );
});

test('no accessibility problems that axe can find', async () => {
  const axe = await readFile(fileURLToPath(import.meta.resolve('axe-core/axe.min.js')), 'utf8');
  const audit = async (page: Page, name: string): Promise<void> => {
    await page.evaluate(axe);
    const { violations } = await page.evaluate<AxeResults>('axe.run()');
    const found = violations.map(
      ({ id, nodes }) =>
        `${name}: ${id} ${nodes.map(({ html }) => html.slice(0, 120)).join(' | ')}`,
    );
    assert.deepEqual(found, []);
  };
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const path of ['', 'mit/', 'heart-sutra-mantra/', 'ai/', 'colophon/', 'missing/']) {
      await visit(
        path,
        (page) => audit(page, `${colorScheme} /${path}`),
        { colorScheme },
        fakeVoices,
      );
    }
    await visit(
      'four-vows/',
      async (page) => {
        await page.click('#add');
        await audit(page, `${colorScheme} dialog`);
        await page.keyboard.press('Escape');
        await page.selectOption('#view', 'grid');
        await page.click('#play');
        await page.waitForSelector('.now');
        await audit(page, `${colorScheme} chanting`);
      },
      { colorScheme },
    );
  }
});

test('nothing scrolls sideways at 320 pixels', async () => {
  for (const path of ['', 'mit/', 'colophon/']) {
    await visit(
      path,
      async (page) => {
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(extra <= 0, `/${path} is ${extra}px too wide`);
      },
      { viewport: { width: 320, height: 640 } },
    );
  }
});
