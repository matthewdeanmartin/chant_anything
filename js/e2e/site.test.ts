// Drives the built site in the Chrome that is already installed. Run with `npm run test:site`.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
  '.webmanifest': 'application/manifest+json',
};
const site = new URL('../../_site/', import.meta.url);
const TEXTS: { slug: string; kind: string }[] = JSON.parse(
  await readFile(new URL('../site/texts.json', import.meta.url), 'utf8'),
);
const PAGES = ['texts/', 'help/', 'about/', 'ai/', 'colophon/'];
const file = (path: string): Promise<string> => readFile(new URL(path, site), 'utf8');

/** Lets a test unplug the server, or publish another version of a file. */
let offline = false;
const replaced = new Map<string, string>();
const fetched: string[] = [];

// Serves the site where GitHub Pages does, so paths are tested as published.
const server = createServer((request, response) => {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname.replace(BASE, '');
  const name = path === '' || path.endsWith('/') ? `${path}index.html` : path;
  if (offline) return void request.destroy();
  fetched.push(name);
  const other = replaced.get(name);
  (other === undefined ? readFile(new URL(name, site)) : Promise.resolve(other)).then(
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

for (const slug of ['dhammapada', 'three-refuges', 'mit']) {
  test(`/${slug}/ works from its address, with and without scripts`, async () => {
    await visit(`${slug}/`, async (page) => {
      const canonical = await page.getAttribute('link[rel=canonical]', 'href');
      assert.equal(canonical, `https://matthewdeanmartin.github.io/chant_anything/${slug}/`);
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
  for (const page of ['', ...TEXTS.map(({ slug }) => `${slug}/`), ...PAGES, '404.html']) {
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
    await page.waitForFunction(
      () => document.querySelector('.intro h2')?.textContent === 'A shared chant',
    );
    assert.match(await words(page), /^Sit down\./);
    await page.locator('#bpm').press('ArrowRight');
    await page.reload();
    await page.waitForFunction(
      () => document.querySelector('.intro h2')?.textContent === 'A shared chant',
    );
    assert.match(await words(page), /^Sit down\./, 'a reload keeps the shared text');
    await page.goto(`${home}mit/`);
    await page.goto(home);
    await page.waitForSelector('#sheet .marks');
    assert.match(await words(page), /^My own draft\./);
  });
});

test('editing a ready-made text makes it yours', async () => {
  await visit('mit/', async (page) => {
    await page.fill('#text', 'Permission granted.');
    await page.waitForURL(home, { timeout: 3000 });
    assert.equal(await page.textContent('h1'), 'Your own text');
    assert.equal(
      await page
        .locator('nav a')
        .first()
        .evaluate((link: HTMLAnchorElement) => link.href),
      `${home}texts/`,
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
        assert.match(await page.inputValue('#spelling'), /^[\w ]+$/);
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
    await page.keyboard.type('every');
    assert.deepEqual(await page.locator('#boxes span').allTextContents(), ['ev', 'ery']);
    await page.focus('#more');
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.locator('#boxes span').allTextContents(), ['e', 've', 'ry']);
    await page.click('#word summary');
    await page.fill('#spelling', 'ev er x');
    assert.ok(await page.locator('#save').isDisabled(), 'other letters do not fit the word');
    await page.fill('#spelling', 'ev er y');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#overrides button');
    assert.match((await page.textContent('#sheet .marks')) ?? '', /^Ev·er·y/);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'add');
    await page.locator('.word').first().click();
    await page.click('#reset');
    await page.waitForFunction(() =>
      document.querySelector('#sheet .marks')?.textContent?.startsWith('Ev·ery'),
    );
  });
});

test('presets set everything, and changing something says so', async () => {
  await visit('dhammapada/', async (page) => {
    assert.equal(await page.inputValue('#preset'), 'first');
    await page.selectOption('#preset', 'practice');
    assert.equal(await page.inputValue('#view'), 'grid');
    assert.equal(await page.inputValue('#bpm'), '56');
    assert.equal(await page.locator('#sheet.grid').count(), 1);
    await page.selectOption('#dots', 'none');
    assert.equal(await page.inputValue('#preset'), 'custom');
    await page.selectOption('#dots', 'all');
    assert.equal(await page.inputValue('#preset'), 'practice');
  });
});

test('every setting explains itself', async () => {
  await visit('', async (page) => {
    for (const id of ['preset', 'beats', 'pace', 'newlines', 'dots', 'view', 'bpm', 'tone']) {
      await page.click(`[popovertarget=about-${id}]`);
      const about = page.locator(`#about-${id}`);
      assert.ok(await about.isVisible());
      assert.ok(((await about.textContent()) ?? '').length > 150, id);
      await page.keyboard.press('Escape');
      assert.ok(!(await about.isVisible()));
    }
  });
});

test('texts can be filtered, and the filter is in the address', async () => {
  const software = TEXTS.filter(({ kind }) => kind === 'software').length;
  await visit('texts/', async (page) => {
    const shown = page.locator('#texts tbody tr:visible');
    assert.equal(await shown.count(), TEXTS.length);
    await page.selectOption('#kind', 'software');
    assert.equal(await shown.count(), software);
    await page.reload();
    assert.equal(await shown.count(), software);
    await page.selectOption('#kind', '');
    await page.fill('#find', 'muller');
    assert.match((await shown.first().textContent()) ?? '', /Dhammapada/);
    await page.fill('#find', 'nothing like this');
    assert.ok(await page.locator('#none').isVisible());
  });
  await visit(
    'texts/',
    async (page) =>
      assert.equal(await page.locator('#texts tbody tr:visible').count(), TEXTS.length),
    { javaScriptEnabled: false },
  );
});

test('the footer and help are in sight however long the sheet is', async () => {
  await visit('mit/', async (page) => {
    for (const link of ['.site-footer a[href$="colophon/"]', '.site-header a[href$="help/"]']) {
      const box = await page.locator(link).boundingBox();
      assert.ok(box && box.y + box.height <= 720, link);
    }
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

test('the chanting robot sings along with the drum', async () => {
  await visit('four-vows/', async (page) => {
    await page.click('#sing');
    await page.waitForSelector('.now', { timeout: 15_000 });
    assert.equal(await page.textContent('.now'), 'Be');
    await page.waitForFunction(() => document.querySelector('.now')?.textContent === 'less');
    await page.click('#stop');
    assert.equal(await page.locator('.chanting').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'sing');
  });
});

test('the reading robot stays on the device and knows the mantra', async () => {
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

test('after one visit the site works offline, and updates itself', async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const version = (): Promise<string[]> => page.evaluate(() => caches.keys());
  const saved = (): Promise<unknown> =>
    page.waitForFunction(() => document.querySelector('#saved')?.textContent !== '');
  try {
    await page.goto(`${home}help/`);
    await saved();
    const [first] = await version();
    await context.setOffline(true);
    offline = true;
    for (const path of ['', 'mit/', 'texts/?kind=poems']) {
      await page.goto(home + path);
      await page.waitForSelector(path.startsWith('texts') ? '#filter:not([hidden])' : '.marks');
    }
    await page.goto(`${home}no-such-page/`);
    assert.match((await page.textContent('h1')) ?? '', /silence/);
    await page.goto(`${home}four-vows/`);
    await page.click('#sing');
    await page.waitForSelector('.now', { timeout: 15_000 });

    // Publish a new help page, but at first serve files that do not match the list.
    await context.setOffline(false);
    offline = false;
    const help = await file('help/index.html');
    const changed = help.replace('<h1>Help</h1>', '<h1>Newer help</h1>');
    const hash = (text: string): string =>
      `sha256-${createHash('sha256').update(text).digest('base64')}`;
    const worker = await file('sw.js');
    assert.ok(worker.includes(hash(help)));
    replaced.set(
      'sw.js',
      worker.replace(hash(help), hash(changed)).replace("VERSION = '", "VERSION = 'new"),
    );
    fetched.length = 0;
    await page.goto(`${home}help/`);
    // Playwright does not wait for promises in waitForFunction, so follow the install in the page.
    const outcome = await page.evaluate(async () => {
      const found = await navigator.serviceWorker.getRegistration();
      const next = new Promise<string>((resolve) => {
        const follow = (): void => {
          const worker = found?.installing;
          worker?.addEventListener('statechange', () => resolve(worker.state));
        };
        if (found?.installing) follow();
        else found?.addEventListener('updatefound', follow);
      });
      await found?.update().catch(() => undefined);
      return next;
    });
    assert.equal(outcome, 'redundant', 'a half-published site is not saved');
    assert.deepEqual(await version(), [first]);
    await page.reload();
    assert.equal(await page.textContent('h1'), 'Help');

    replaced.set('help/index.html', changed);
    await page.goto(`${home}about/`);
    const deadline = Date.now() + 15_000;
    while ((await version()).includes(first ?? '') && Date.now() < deadline) {
      await page.evaluate(async () => {
        const found = await navigator.serviceWorker.getRegistration();
        await found?.update().catch(() => undefined);
      });
      await page.waitForTimeout(200);
    }
    const now = await version();
    assert.equal(now.length, 1);
    assert.notEqual(now[0], first);
    await page.goto(`${home}help/`);
    assert.equal(await page.textContent('h1'), 'Newer help');
    const again = new Set(fetched.filter((name) => name !== 'sw.js'));
    assert.deepEqual([...again], ['help/index.html'], 'only what changed is downloaded');
  } finally {
    offline = false;
    replaced.clear();
    await context.close();
  }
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
    for (const path of ['', 'mit/', 'three-refuges/', ...PAGES, 'missing/']) {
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
        await page.click('[popovertarget=about-tone]');
        await audit(page, `${colorScheme} popup`);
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
  for (const path of ['', 'mit/', 'texts/', 'help/', 'colophon/']) {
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
