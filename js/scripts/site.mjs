// Builds the website into ../_site. No bundler: browsers load the compiled modules directly.
import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, readdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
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
for (const name of ['style.css', 'icon.svg']) {
  await copyFile(new URL(`site/${name}`, root), new URL(name, target));
}
await copyFile(new URL('cmudict.LICENSE', root), new URL('cmudict.LICENSE', target));
await cp(new URL('site/share/', root), new URL('share/', target), { recursive: true });
await buildPages(target);
