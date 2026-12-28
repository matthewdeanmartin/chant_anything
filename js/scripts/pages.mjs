// Writes every HTML page and the files that help readers, crawlers and previews find them.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const ORIGIN = 'https://matthewdeanmartin.github.io';
const BASE = '/chant_anything/';
const SITE = ORIGIN + BASE;
const REPO = 'https://github.com/matthewdeanmartin/chant_anything';
const NAME = 'Chant Anything';
const TAGLINE = 'One note. One syllable to a beat. No rehearsal.';
const HOME_TITLE = 'Chant Anything: make any text chantable';
const HOME_DESCRIPTION =
  'Paste any text and chant it with others at first sight: one note, one syllable to a beat, with a drum, a printable sheet and nothing to install.';

const site = new URL('../site/', import.meta.url);
const read = (name) => readFile(new URL(name, site), 'utf8');
const readJson = async (name) => JSON.parse(await read(name));
const escape = (text) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

// The kinds of text, in the order the list shows them.
const KINDS = {
  buddhist: 'Buddhist',
  wisdom: 'Other wisdom',
  poems: 'Poems',
  speeches: 'Speeches',
  software: 'Software',
};

/** Fill {{name}} slots. A slot without a value is a mistake, so say so. */
function fill(template, values) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!(name in values)) throw new Error(`no value for {{${name}}}`);
    return values[name];
  });
}

const person = {
  '@type': 'Person',
  name: 'Matthew Martin',
  url: 'https://github.com/matthewdeanmartin',
};
const website = { '@type': 'WebSite', '@id': `${SITE}#site`, name: NAME, url: SITE };

function homeData() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      website,
      {
        '@type': 'WebApplication',
        name: NAME,
        url: SITE,
        description: HOME_DESCRIPTION,
        image: `${SITE}share/home.png`,
        applicationCategory: 'LifestyleApplication',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        license: 'https://opensource.org/license/mit',
        inLanguage: 'en',
        author: person,
        sameAs: REPO,
      },
    ],
  };
}

function textData({ slug, title, heading, description, source, lang }) {
  const url = `${SITE}${slug}/`;
  const work = {
    '@type': 'CreativeWork',
    name: source.name,
    inLanguage: lang ?? 'en',
    isAccessibleForFree: true,
    ...(source.author && { [source.role]: { '@type': 'Person', name: source.author } }),
    ...(source.date && { datePublished: source.date }),
    ...(source.url && { sameAs: source.url }),
  };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', name: title, url, description, isPartOf: website, mainEntity: work },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: NAME, item: SITE },
          { '@type': 'ListItem', position: 2, name: heading, item: url },
        ],
      },
    ],
  };
}

/** Head elements for search engines, link previews and feed readers. */
function discovery({ path, title, description, root, card = 'home', cardAlt, data, text }) {
  const url = SITE + path;
  const meta = [
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', NAME],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['property', 'og:url', url],
    ['property', 'og:image', `${SITE}share/${card}.png`],
    ['property', 'og:image:width', '1200'],
    ['property', 'og:image:height', '630'],
    ['property', 'og:image:alt', cardAlt],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'fediverse:creator', '@mistersql@mastodon.social'],
  ].map(([kind, name, value]) => `<meta ${kind}="${name}" content="${escape(value)}" />`);
  const links = [
    `<link rel="canonical" href="${url}" />`,
    `<link rel="author" type="text/plain" href="${root}humans.txt" />`,
    `<link rel="sitemap" type="application/xml" href="${root}sitemap.xml" />`,
    `<link rel="alternate" type="text/plain" title="llms.txt" href="${root}llms.txt" />`,
  ];
  if (text) {
    links.push('<link rel="alternate" type="text/plain" title="Chant sheet" href="chant.txt" />');
  }
  if (data) {
    // "<" could end the script element early.
    const json = JSON.stringify(data).replaceAll('<', '\\u003c');
    links.push(`<script type="application/ld+json">${json}</script>`);
  }
  return [...links, ...meta].join('\n    ');
}

const appScripts = (root) =>
  [
    ...['src/generated/data.js', 'src/syllables.js', 'src/layout.js', 'src/render.js'].map(
      (path) => `<link rel="modulepreload" href="${root}${path}" />`,
    ),
    `<script type="module" src="${root}site/app.js"></script>`,
  ].join('\n    ');

function sourceNote({ source }) {
  const name = `<cite class="p-name">${escape(source.name)}</cite>`;
  const by = source.author
    ? `, ${source.role === 'translator' ? 'translated ' : ''}by <span class="p-author h-card">${escape(source.author)}</span>`
    : '';
  const when = source.date
    ? `, <time class="dt-published" datetime="${source.date}">${source.date.slice(0, 4)}</time>`
    : '';
  const linked = source.url ? `<a class="u-url" href="${escape(source.url)}">${name}</a>` : name;
  return `<p id="source" class="note"><span class="h-cite">${linked}${by}${when}</span>. ${escape(source.note)}</p>`;
}

/** Build all pages into `target`, whose compiled library lays out the texts. */
export async function buildPages(target) {
  const { chant, toText, HOLD, BREATH } = await import(new URL('src/index.js', target).href);
  const { PRESETS } = await import(new URL('site/presets.js', target).href);
  const texts = await readJson('texts.json');
  const settings = await readJson('settings.json');
  const credits = await readJson('credits.json');
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const [head, header, app, footer] = await Promise.all(
    ['head.html', 'header.html', 'index.html', 'footer.html'].map(read),
  );
  const top = (root, brand, here = '', main = 'content', skip = 'Skip to main content') =>
    fill(header, {
      root,
      brand,
      main,
      skip,
      ...Object.fromEntries(
        ['texts', 'help', 'about'].map((page) => [
          `${page}_here`,
          page === here ? ' aria-current="page"' : '',
        ]),
      ),
    });
  /** An (i) button and the paragraph it opens, for each setting. */
  const infos = Object.fromEntries(
    Object.entries(settings).map(([id, { name, help }]) => [
      `info_${id}`,
      `<button type="button" class="info" popovertarget="about-${id}" aria-label="About: ${escape(name)}"></button>` +
        `<div id="about-${id}" class="about-setting" popover><h2>${escape(name)}</h2><p>${escape(help)}</p></div>`,
    ]),
  );
  const presetOptions = Object.entries(PRESETS)
    .map(([id, { name }]) => `<option value="${id}">${escape(name)}</option>`)
    .join('');
  const save = async (path, content) => {
    const file = new URL(path, target);
    await mkdir(new URL('.', file), { recursive: true });
    await writeFile(file, content);
  };

  // The app redraws this; it is here for crawlers, slow connections and no-script readers.
  const staticSheet = (text) =>
    chant(text)
      .stanzas.map(({ label, lines }) => {
        const rows = lines.map((line) => {
          const [words] = toText(
            { beats: 8, pace: 'even', guesses: [], stanzas: [{ label: '', lines: [line] }] },
            { dots: 'none' },
          )
            .trimEnd()
            .split(`  ${line.hold ? HOLD : BREATH}`);
          const rests = [...Array(line.hold).fill(HOLD), ...Array(line.breath).fill(BREATH)];
          const rest = rests.length
            ? ` <span class="rest" aria-hidden="true">${rests.join(' ')}</span>`
            : '';
          return `<p class="line">${escape(words)}${rest}</p>`;
        });
        const number = label ? `<div class="label">${escape(label)}</div>` : '';
        return `<div class="stanza">${number}${rows.join('')}</div>`;
      })
      .join('');
  const toolPage = (root, slots) =>
    fill(app, {
      ...infos,
      root,
      presets: presetOptions,
      header: top(root, slots.brand, '', 'pane', 'Skip to the chant sheet'),
      footer: fill(footer, { root }),
      ...slots,
    });

  await save(
    'index.html',
    fill(head, {
      root: './',
      title: escape(HOME_TITLE),
      description: escape(HOME_DESCRIPTION),
      discovery: `${discovery({
        path: '',
        title: HOME_TITLE,
        description: HOME_DESCRIPTION,
        root: './',
        cardAlt: `${NAME}. ${TAGLINE}`,
        data: homeData(),
      })}\n    ${appScripts('./')}`,
    }) +
      toolPage('./', {
        class: 'home h-app',
        slug: '',
        brand: `<h1 class="brand"><a class="u-url p-name" href="./">${NAME}</a></h1>`,
        intro: `<p class="p-summary">${TAGLINE}</p>`,
        lang: '',
        sheet: staticSheet(texts[0].text),
        source: '',
      }),
  );

  for (const entry of texts) {
    const { slug, title, heading, description, lang, text } = entry;
    const root = '../';
    await save(
      `${slug}/index.html`,
      fill(head, {
        root,
        title: escape(`${title} · ${NAME}`),
        description: escape(description),
        discovery: `${discovery({
          path: `${slug}/`,
          title,
          description,
          root,
          card: slug,
          cardAlt: `The first lines of ${source(entry)}, marked with holds and breaths for chanting`,
          data: textData(entry),
          text: true,
        })}\n    ${appScripts(root)}`,
      }) +
        toolPage(root, {
          class: '',
          slug,
          brand: `<p class="brand"><a href="${root}">${NAME}</a></p>`,
          intro: `<h1>${escape(heading)}</h1>\n        <p>${escape(description)}</p>`,
          lang: lang ? ` lang="${lang}"` : '',
          sheet: staticSheet(text),
          source: sourceNote(entry),
        }),
    );
    await save(`${slug}/chant.txt`, toText(chant(text), { title: heading, dots: 'all' }));
  }

  const plain = async ({
    path,
    file,
    title,
    description,
    root = '../',
    values = {},
    index = true,
    scripts = '',
  }) =>
    save(
      file,
      fill(head, {
        root,
        title: escape(`${title} · ${NAME}`),
        description: escape(description),
        discovery: index
          ? discovery({ path, title, description, root, cardAlt: `${NAME}. ${TAGLINE}` }) + scripts
          : '<meta name="robots" content="noindex" />',
      }) +
        `  <body>
    ${top(root, `<p class="brand"><a href="${root}">${NAME}</a></p>`, path?.replace('/', ''))}
    <main id="content" class="prose" tabindex="-1">
${fill(await read(`pages/${file.split('/')[0].replace('.html', '')}.html`), { root, ...values })}
    </main>
    ${fill(footer, { root })}
  </body>
</html>
`,
    );
  const beats = (text) =>
    chant(text)
      .stanzas.flatMap(({ lines }) => lines)
      .reduce(
        (n, line) => n + line.words.reduce((m, w) => m + w.beats, line.hold + line.breath),
        0,
      );
  await plain({
    path: 'texts/',
    file: 'texts/index.html',
    title: 'Texts to chant',
    description: `${texts.length} texts ready to chant: sutras, poems, speeches and software licenses, all free to use.`,
    scripts: '\n    <script type="module" src="../site/texts.js"></script>',
    values: {
      kinds: Object.entries(KINDS)
        .map(([id, name]) => `<option value="${id}">${escape(name)}</option>`)
        .join(''),
      rows: Object.entries(KINDS)
        .flatMap(([id, kind]) =>
          texts
            .filter((entry) => entry.kind === id)
            .map(({ slug, name, heading, description, source, text }) => {
              // At the usual 90 beats a minute.
              const minutes = Math.max(0.5, Math.round((beats(text) / 90) * 2) / 2);
              const words = escape([heading, source.name, source.author].filter(Boolean).join(' '));
              return `<tr data-kind="${id}" data-minutes="${minutes}" data-words="${words}"><td><a href="../${slug}/">${escape(name)}</a><br />${escape(description)}</td><td>${escape(kind)}</td><td>${minutes === 0.5 ? '½' : String(minutes).replace('.5', '½')}</td></tr>`;
            }),
        )
        .join('\n    '),
    },
  });
  await plain({
    path: 'help/',
    file: 'help/index.html',
    title: 'Help',
    description:
      'How to read a chant sheet, lead a group, fix a word, and what every setting does.',
    values: {
      settings: Object.values(settings)
        .map(({ name, help }) => `<dt>${escape(name)}</dt><dd>${escape(help)}</dd>`)
        .join('\n  '),
      presets: Object.values(PRESETS)
        .map(({ name, about }) => `<dt>${escape(name)}</dt><dd>${escape(about)}</dd>`)
        .join('\n  '),
    },
  });
  await plain({
    path: 'about/',
    file: 'about/index.html',
    title: 'About',
    description: `What ${NAME} is for, who made it and where the source code is.`,
  });
  const { humans, sessions } = credits;
  await plain({
    path: 'ai/',
    file: 'ai/index.html',
    title: 'AI credits',
    description: `Which people and AI models made ${NAME}, and what each of them did.`,
    values: {
      humans: humans
        .map(
          ({ name, url, role, since }) =>
            `<p class="h-card"><a class="p-name u-url" href="${escape(url)}">${escape(name)}</a>: <span class="p-note">${escape(role)}</span>, since <time datetime="${since}">${since.slice(0, 4)}</time></p>`,
        )
        .join('\n'),
      sessions: sessions
        .toReversed()
        .map(
          ({ date, model, tool, line }) =>
            `<li><h3>${escape(model)}</h3><p>${escape(line)}</p><p class="note">In ${escape(tool)}, <time datetime="${date}">${date}</time></p></li>`,
        )
        .join('\n'),
    },
  });
  await plain({
    path: 'colophon/',
    file: 'colophon/index.html',
    title: 'Colophon',
    description: `How ${NAME} is made: sources, design, sound and software.`,
    values: {
      typescript: pkg.devDependencies.typescript,
      uswds: pkg.devDependencies['@uswds/uswds'],
      node: (await readFile(new URL('../../.nvmrc', import.meta.url), 'utf8')).trim(),
    },
  });
  // GitHub Pages serves this at any depth, so its links must be absolute.
  await plain({
    file: '404.html',
    title: 'Not found',
    description: 'That page does not exist.',
    root: BASE,
    index: false,
  });

  const paths = [
    '',
    'texts/',
    ...texts.map(({ slug }) => `${slug}/`),
    ...['help/', 'about/', 'ai/', 'colophon/'],
  ];
  await save(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((path) => `  <url><loc>${SITE}${path}</loc></url>`).join('\n')}
</urlset>
`,
  );
  await save(
    'humans.txt',
    `/* PEOPLE */
${humans.map(({ name, role, url }) => `${name} · ${role} · ${url}`).join('\n')}

/* MODELS AND TOOLS */
${sessions.map(({ date, model, tool, line }) => `${date} · ${model} · ${tool} · ${line}`).join('\n')}

/* SITE */
${SITE}ai/
${SITE}colophon/
`,
  );
  await save(
    'llms.txt',
    `# ${NAME}

> ${HOME_DESCRIPTION}

Each line of a sheet has eight beats unless you choose otherwise. "${HOLD}" holds the last syllable for a beat and
"${BREATH}" is a beat to breathe.

## Texts

${texts.map(({ slug, heading, description }) => `- [${heading}](${SITE}${slug}/): ${description} [Plain text](${SITE}${slug}/chant.txt)`).join('\n')}

## Libraries

Python and JavaScript give the same results. The Python one also makes PDF sheets and practice audio.

- [Source and documentation](${REPO})
- Python: \`from chant_anything import chant, to_text; print(to_text(chant("any text")))\`
- JavaScript: \`import { chant, toText } from 'chant-anything'; console.log(toText(chant('any text')))\`

## About

- [Help](${SITE}help/)
- [AI credits](${SITE}ai/)
- [Colophon](${SITE}colophon/)
`,
  );
}

const source = ({ source: { name } }) => name.replace(/^The /, 'the ');
