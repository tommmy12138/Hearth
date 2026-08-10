import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'www');

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

/* Finder's leavings are not web assets, and codesign will not sign a bundle containing
   them: a single `.DS_Store` under `assets/` reaches `www/`, then the app's `public/`, and
   the device build dies on "resource fork, Finder information, or similar detritus not
   allowed". The file is gitignored, so it never appears in a clean checkout and reappears
   on any Mac where someone has opened the folder — which made this a build that failed
   only on the machine it was being built from. Filtered here rather than deleted, because
   the copy is ours and the working directory is the user's. */
const isFinderDetritus = path => {
  const name = basename(path);
  return name === '.DS_Store' || name === '.localized' || name.startsWith('._');
};

for (const entry of ['css', 'js', 'assets']) {
  await cp(join(root, entry), join(output, entry), {
    recursive: true,
    filter: source => !isFinderDetritus(source)
  });
}

let html = await readFile(join(root, 'index.html'), 'utf8');
html = html.replace(
  '<meta name="theme-color" content="#1a1410">',
  '<meta name="theme-color" content="#1a1410">\n<script src="capacitor.js"></script>'
);
await writeFile(join(output, 'index.html'), html);
