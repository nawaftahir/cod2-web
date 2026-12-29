// Assembles .deploy-dist/ from web/dist and the lists and thumbnails in .assets-dist/.
import { cpSync, readdirSync, rmSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = join(root, '.deploy-dist');

// Cloudflare free plan limits
const MAX_FILES = 20_000;
const MAX_BYTES = 25 * 1024 * 1024;
// Anything else (.iwi, .iwd, .gz, .map, files with no extension) stops the build
const ALLOWED = new Set(
  '.html .js .css .json .wasm .woff2 .webp .png .jpg .svg .ico .txt'.split(' '),
);

rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'web/dist'), out, { recursive: true });
cpSync(join(root, '.assets-dist/thumbs'), join(out, 'assets-dist/thumbs'), { recursive: true });
cpSync(join(root, '.assets-dist/manifests'), join(out, 'assets-dist/manifests'), {
  recursive: true,
  filter: (path) => !path.endsWith('-report.json'),
});

const files = readdirSync(out, { recursive: true }).filter((f) => statSync(join(out, f)).isFile());
const problems = [];
let total = 0;
for (const file of files) {
  const { size } = statSync(join(out, file));
  total += size;
  if (size > MAX_BYTES) problems.push(`over 25 MiB: ${file}`);
  if (file !== '_headers' && (!ALLOWED.has(extname(file)) || file.startsWith('game/'))) {
    problems.push(`not allowed: ${file}`);
  }
}
if (files.length > MAX_FILES) problems.push(`${files.length} files, the limit is ${MAX_FILES}`);
for (const needed of ['index.html', '_headers']) {
  if (!files.includes(needed)) problems.push(`missing: ${needed}`);
}

if (problems.length > 0) {
  // Leave nothing behind that could be deployed by mistake
  rmSync(out, { recursive: true });
  console.error(`[deploy] FAIL\n${problems.slice(0, 20).join('\n')}`);
  process.exit(1);
}
console.log(`[deploy] .deploy-dist: ${files.length} files, ${(total / 1e6).toFixed(1)} MB`);
