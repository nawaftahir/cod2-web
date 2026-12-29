import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..');
const assetsDir = join(root, '.assets-dist');
const distDir = join(root, 'web', 'dist');

const TEXTURES_GRID_BROTLI_BUDGET_KB = 90;
const EFFECTS_MANIFEST_BROTLI_BUDGET_KB = 40;
const INITIAL_JS_GZIP_BUDGET_KB = 35;
const INITIAL_CSS_GZIP_BUDGET_KB = 12;

let failures = 0;

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function brotliSize(buf) {
  return brotliCompressSync(buf, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).byteLength;
}

function auditSplitGrid(filename, thumbIndex, label, brotliBudgetKb = null) {
  const path = join(assetsDir, 'manifests', filename);
  if (!existsSync(path)) {
    console.log(`[audit] ${filename}: not generated yet.`);
    return;
  }
  const rawBuf = readFileSync(path);
  const data = JSON.parse(rawBuf.toString('utf8'));
  const items = Array.isArray(data.items) ? data.items : [];
  let missingThumbs = 0;

  for (const item of items) {
    const thumb = Array.isArray(item) ? item[thumbIndex] : item.thumb;
    if (typeof thumb === 'string' && thumb.length > 0) {
      if (!existsSync(join(assetsDir, thumb))) missingThumbs++;
    }
  }

  const brBytes = brotliSize(rawBuf);
  const gzBytes = gzipSync(rawBuf, { level: 9 }).byteLength;
  const brKb = brBytes / 1024;
  const budgetNote =
    brotliBudgetKb !== null ? ` (budget <= ${brotliBudgetKb} KB br)` : '';

  console.log(
    `[audit] ${filename}: ${items.length} ${label} | raw ${formatKb(rawBuf.byteLength)} | gz ${formatKb(gzBytes)} | br ${formatKb(brBytes)}${budgetNote} | missing thumbs: ${missingThumbs}`,
  );

  if (missingThumbs > 0) failures += missingThumbs;
  if (brotliBudgetKb !== null && brKb > brotliBudgetKb) {
    console.error(
      `[audit] FAIL: ${filename} Brotli size ${brKb.toFixed(1)} KB exceeds ${brotliBudgetKb} KB budget`,
    );
    failures++;
  }
}

function auditReport(filename) {
  const path = join(assetsDir, 'manifests', filename);
  if (!existsSync(path)) return;
  const report = JSON.parse(readFileSync(path, 'utf8'));
  console.log(
    `[audit] ${filename}: ${report.ok ?? 0}/${report.total ?? 0} ok, ${report.failed ?? 0} failed` +
      (report.cubemaps !== undefined ? `, ${report.cubemaps} cubemaps` : ''),
  );
  if ((report.failed ?? 0) > 0) {
    console.error(`[audit] FAIL: ${filename} recorded ${report.failed} failed export(s)`);
    failures++;
  }
}

function auditSidecar(filename, label) {
  const path = join(assetsDir, 'manifests', filename);
  if (!existsSync(path)) return;
  const rawBuf = readFileSync(path);
  const brBytes = brotliSize(rawBuf);
  console.log(
    `[audit] ${filename}: ${label} | raw ${formatKb(rawBuf.byteLength)} | br ${formatKb(brBytes)}`,
  );
}

/** A list from before the Animations page has no notes, and the page would not say so. */
function auditAnimNotes() {
  const path = join(assetsDir, 'manifests', 'xanims.json');
  if (!existsSync(path)) return;
  const { notes } = JSON.parse(readFileSync(path, 'utf8'));
  if (Array.isArray(notes) && notes.length > 0) return;
  console.error('[audit] FAIL: xanims.json has no notes. Export it again and run sync-r2.sh --go.');
  failures++;
}

function auditEffectsManifest(filename, brotliBudgetKb) {
  const path = join(assetsDir, 'manifests', filename);
  if (!existsSync(path)) {
    console.log(`[audit] ${filename}: not generated yet.`);
    return;
  }
  const rawBuf = readFileSync(path);
  const data = JSON.parse(rawBuf.toString('utf8'));
  const items = Array.isArray(data.items) ? data.items : [];
  const brBytes = brotliSize(rawBuf);
  const gzBytes = gzipSync(rawBuf, { level: 9 }).byteLength;
  const brKb = brBytes / 1024;

  let invalidTuples = 0;
  for (const item of items) {
    if (!Array.isArray(item) || item.length < 17 || typeof item[0] !== 'string') {
      invalidTuples++;
    }
  }

  console.log(
    `[audit] ${filename}: ${items.length} effects | raw ${formatKb(rawBuf.byteLength)} | gz ${formatKb(gzBytes)} | br ${formatKb(brBytes)} (budget <= ${brotliBudgetKb} KB br)`,
  );

  if (items.length === 0) {
    console.error(`[audit] FAIL: ${filename} contains 0 effects`);
    failures++;
  }
  if (invalidTuples > 0) {
    console.error(`[audit] FAIL: ${filename} has ${invalidTuples} malformed tuple(s)`);
    failures += invalidTuples;
  }
  if (brKb > brotliBudgetKb) {
    console.error(
      `[audit] FAIL: ${filename} Brotli size ${brKb.toFixed(1)} KB exceeds ${brotliBudgetKb} KB budget`,
    );
    failures++;
  }
}

/** The exporter (C++) and the site (TypeScript, for mods) must sort assets the same way. */
async function auditTaxonomy() {
  const taxonomy = await import('../web/src/lib/taxonomy.ts');
  const checks = [
    ['textures-grid.json', (it) => [it[8], taxonomy.classifyTheme(it[0])]],
    [
      'models-grid.json',
      (it) => {
        const c = taxonomy.classifyModel(it[0], it[9], it[12] === 1);
        return [`${it[3]}/${it[4]}`, `${c.categoryIndex}/${c.themeIndex}`];
      },
    ],
    [
      'effects.json',
      (it) => {
        const c = taxonomy.classifyEffect(it[0]);
        return [`${it[2]}/${it[3]}`, `${c.categoryIndex}/${c.themeIndex}`];
      },
    ],
  ];
  for (const [filename, compare] of checks) {
    const path = join(assetsDir, 'manifests', filename);
    if (!existsSync(path)) continue;
    const { items } = JSON.parse(readFileSync(path, 'utf8'));
    const wrong = items.filter((it) => {
      const [exported, site] = compare(it);
      return exported !== site;
    });
    if (wrong.length === 0) continue;
    const names = wrong.slice(0, 5).map((it) => it[0]);
    console.error(
      `[audit] FAIL: ${filename}: ${wrong.length} item(s) sorted differently by the site, such as ${names.join(', ')}. Export again, or align taxonomy.cpp and taxonomy.ts`,
    );
    failures++;
  }
}

function auditWebDist() {
  const assets = join(distDir, 'assets');
  if (!existsSync(assets)) {
    console.log('[audit] web/dist/assets: not built yet.');
    return;
  }
  const files = readdirSync(assets);
  const mapFiles = files.filter((f) => f.endsWith('.map'));
  if (mapFiles.length > 0) {
    console.error(`[audit] FAIL: found ${mapFiles.length} public source map(s) in web/dist/assets`);
    failures += mapFiles.length;
  }

  let initialJsGz = 0;
  let initialCssGz = 0;
  for (const f of files) {
    const full = join(assets, f);
    if (!statSync(full).isFile()) continue;
    if (f.startsWith('index-') && f.endsWith('.js')) {
      initialJsGz += gzipSync(readFileSync(full), { level: 9 }).byteLength;
    } else if (f.startsWith('vendor-solid-') && f.endsWith('.js')) {
      initialJsGz += gzipSync(readFileSync(full), { level: 9 }).byteLength;
    } else if (f.startsWith('index-') && f.endsWith('.css')) {
      initialCssGz += gzipSync(readFileSync(full), { level: 9 }).byteLength;
    }
  }

  console.log(
    `[audit] web/dist: initial JS ${formatKb(initialJsGz)} gz (budget <= ${INITIAL_JS_GZIP_BUDGET_KB} KB) | initial CSS ${formatKb(initialCssGz)} gz (budget <= ${INITIAL_CSS_GZIP_BUDGET_KB} KB) | .map files: ${mapFiles.length}`,
  );
  if (initialJsGz / 1024 > INITIAL_JS_GZIP_BUDGET_KB) {
    console.error(`[audit] FAIL: initial JS exceeds ${INITIAL_JS_GZIP_BUDGET_KB} KB gz budget`);
    failures++;
  }
  if (initialCssGz / 1024 > INITIAL_CSS_GZIP_BUDGET_KB) {
    console.error(`[audit] FAIL: initial CSS exceeds ${INITIAL_CSS_GZIP_BUDGET_KB} KB gz budget`);
    failures++;
  }
}

auditSplitGrid('textures-grid.json', 2, 'textures', TEXTURES_GRID_BROTLI_BUDGET_KB);
auditSidecar('textures-refs.json', '4-way texture reverse-refs');
auditReport('textures-report.json');

auditSplitGrid('models-grid.json', 2, 'models');
auditSidecar('models-refs.json', 'model reverse-refs');
auditSidecar('xanims.json', 'xanims index');
auditAnimNotes();
auditReport('models-report.json');

auditEffectsManifest('effects.json', EFFECTS_MANIFEST_BROTLI_BUDGET_KB);
auditReport('effects-report.json');

await auditTaxonomy();
auditWebDist();

if (failures > 0) {
  console.error(`[audit] FAILED with ${failures} issue(s).`);
  process.exit(1);
}
console.log('[audit] ALL CHECKS PASSED.');
