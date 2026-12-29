// Unpacks the stock archives of COD2_PATH into .game-dist/ (needs pnpm core:build).
import { cpSync, existsSync, linkSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { STOCK_ARCHIVE } from '../packages/cod2-web-core/packages/vfs/dist/index.js';
import { extractGameFiles } from '../packages/cod2-web-core/packages/vfs/dist/node.js';

const root = resolve(import.meta.dirname, '..');
const out = join(root, '.game-dist');
const stage = join(out, '.stock');

if (!process.env.COD2_PATH) throw new Error('Set COD2_PATH to your CoD2 folder');
const given = resolve(process.env.COD2_PATH);
const main = existsSync(join(given, 'main')) ? join(given, 'main') : given;
const archives = readdirSync(main).filter((name) => STOCK_ARCHIVE.test(name));
if (archives.length === 0) throw new Error(`No stock archives in ${main}`);

// The extractor takes every file of a folder, so give it one with only the stock archives
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
try {
  for (const name of archives) {
    try {
      linkSync(join(main, name), join(stage, name));
    } catch {
      cpSync(join(main, name), join(stage, name));
    }
  }
  const result = await extractGameFiles(stage, out, { log: console.log });
  console.log(`${archives.length} archives: ${result.files} files, ${result.written} written`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
