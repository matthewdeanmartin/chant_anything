// Builds the website into ../_site. No bundler: browsers load the compiled modules directly.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compile } from 'sass';
import { buildPages } from './pages.mjs';

const root = new URL('../', import.meta.url);
const target = new URL('../_site/', root);

// Empty the folder rather than replace it: Windows locks it while `make serve` runs.
await mkdir(target, { recursive: true });
for (const name of await readdir(target)) await rm(new URL(name, target), { recursive: true });
const tsc = fileURLToPath(new URL('node_modules/typescript/bin/tsc', root));
execFileSync(process.execPath, [tsc, '-p', 'tsconfig.site.json'], {
  cwd: fileURLToPath(root),
  stdio: 'inherit',
});
for (const name of ['icon.svg', 'manifest.webmanifest']) {
  await copyFile(new URL(`site/${name}`, root), new URL(name, target));
}
await cp(new URL('site/icons/', root), new URL('icons/', target), { recursive: true });
await copyFile(new URL('site/data/sounds.txt', root), new URL('sounds.txt', target));

const uswds = new URL('node_modules/@uswds/uswds/', root);
const { css } = compile(fileURLToPath(new URL('site/theme.scss', root)), {
  loadPaths: [fileURLToPath(new URL('packages', uswds))],
  quietDeps: true,
  style: 'compressed',
});
await writeFile(new URL('style.css', target), css);
// Publish the few USWDS pictures the styles mention.
for (const [, name] of css.matchAll(/url\(["']?(img\/[\w./-]+)/g)) {
  await mkdir(new URL('.', new URL(name, target)), { recursive: true });
  await copyFile(new URL(`dist/${name}`, uswds), new URL(name, target));
}
await copyFile(new URL('cmudict.LICENSE', root), new URL('cmudict.LICENSE', target));
await cp(new URL('site/share/', root), new URL('share/', target), { recursive: true });
await buildPages(target);

// List everything a visitor could open offline. Files only crawlers and link previews read stay out.
const files = {};
const sha256 = (content) => createHash('sha256').update(content).digest('base64');
const paths = (await readdir(target, { recursive: true })).map((path) =>
  path.replaceAll('\\', '/'),
);
for (const path of paths.sort()) {
  if (!/\.(html|js|css|svg|webmanifest|LICENSE)$|^sounds\.txt$|^icons\//.test(path)) continue;
  const content = await readFile(new URL(path, target));
  files[path.replace(/(^|\/)index\.html$/, '$1') || './'] = `sha256-${sha256(content)}`;
}
const worker = await readFile(new URL('site/sw.js', root), 'utf8');
const list = JSON.stringify(files, null, 2);
await writeFile(
  new URL('sw.js', target),
  worker
    .replace('const FILES = {}; // path: hash', `const FILES = ${list};`)
    .replace("const VERSION = '';", `const VERSION = '${sha256(worker + list)}';`),
);
