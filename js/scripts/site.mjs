// Builds the website into ../_site. No bundler: browsers load the compiled modules directly.
import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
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
await copyFile(new URL('site/icon.svg', root), new URL('icon.svg', target));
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
