import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'www');

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

for (const entry of ['css', 'js', 'assets']) {
  await cp(join(root, entry), join(output, entry), { recursive: true });
}

let html = await readFile(join(root, 'index.html'), 'utf8');
html = html.replace(
  '<meta name="theme-color" content="#1a1410">',
  '<meta name="theme-color" content="#1a1410">\n<script src="capacitor.js"></script>'
);
await writeFile(join(output, 'index.html'), html);
