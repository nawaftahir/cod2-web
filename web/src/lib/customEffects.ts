import { createSignal } from 'solid-js';
import { efxName, parseEfx, parseMaterial, type Efx } from '@cod2-web/formats';
import type { GameFileSystem } from '@cod2-web/vfs';
import { EFX_ELEMENT_TYPES, EFFECT_CATEGORIES, THEMES, classifyEffect } from './taxonomy';
import { isCustomOrigin } from './sources';
import type { EffectEntry } from '../features/effects/types';

const [customEffects, setCustomEffects] = createSignal<readonly EffectEntry[]>([]);
const [customEffectIndexing, setCustomEffectIndexing] = createSignal<boolean>(false);

export { customEffectIndexing, customEffects };

let effectIndexGen = 0;

const CLOUD_BIT = 1 << EFX_ELEMENT_TYPES.indexOf('Cloud');

function elementTypeIndex(type: string): number {
  const low = type.toLowerCase();
  for (let i = 0; i < EFX_ELEMENT_TYPES.length; i++) {
    if (EFX_ELEMENT_TYPES[i].toLowerCase() === low) return i;
  }
  return -1;
}

export function clearCustomEffects(): void {
  effectIndexGen++;
  setCustomEffects([]);
  setCustomEffectIndexing(false);
}

/** The list entry of an effect the exporter does not know, from its parsed file. */
export function describeEffect(
  efx: Efx,
  from: { readonly id: string; readonly file: string; readonly sourceName: string },
  stock?: EffectEntry,
): EffectEntry {
  let elMask = 0;
  let durMs = 0;
  const mats = new Set<string>();
  const models = new Set<string>();
  const children = new Set<string>();
  for (const el of efx.elements) {
    const bit = elementTypeIndex(el.type);
    if (bit >= 0) elMask |= 1 << bit;
    const life = el.type === 'FxRunner' ? 0 : Math.max(el.life.min, el.life.max, 1);
    durMs = Math.max(durMs, Math.max(el.delay.min, el.delay.max, 0) + life);
    for (const m of el.materials) if (m) mats.add(m.toLowerCase());
    for (const m of el.models) if (m) models.add(m.toLowerCase().replace(/^xmodel\//, ''));
    for (const child of [...el.playFx, ...el.emitFx, ...el.impactFx, ...el.deathFx]) {
      if (child) children.add(efxName(child).toLowerCase());
    }
  }

  const cls = classifyEffect(from.id);
  const categoryName = EFFECT_CATEGORIES[cls.categoryIndex] ?? 'Misc';
  const themeName = THEMES[cls.themeIndex] ?? '';
  return {
    ...from,
    idLower: from.id.toLowerCase(),
    pretty: cls.pretty,
    cat: cls.categoryIndex,
    categoryName,
    theme: cls.themeIndex,
    themeName,
    src: -1,
    elCount: efx.elements.length,
    elMask,
    durMs,
    selfDurMs: durMs,
    looping: Boolean(stock?.looping) || (elMask & CLOUD_BIT) !== 0,
    loopDelayMs: stock?.loopDelayMs ?? 0,
    mats: [...mats].toSorted(),
    texs: [],
    models: [...models].toSorted(),
    children: [...children].toSorted(),
    parents: stock?.parents ?? [],
    maps: stock?.maps ?? [],
    searchBlob:
      `${from.id} ${cls.pretty} ${categoryName} ${themeName} ${from.sourceName} mod custom`.toLowerCase(),
    isCustom: true,
    overridesStock: stock !== undefined,
  };
}

export async function indexCustomEffectsFromVfs(
  fs: GameFileSystem | null,
  stockMap: ReadonlyMap<string, EffectEntry>,
): Promise<number> {
  const gen = ++effectIndexGen;
  if (!fs) {
    clearCustomEffects();
    return 0;
  }

  const candidates: { path: string; id: string; sourceName: string }[] = [];
  for (const path of fs.list('fx/')) {
    if (!path.endsWith('.efx') || path.length <= 7) continue;
    const origin = fs.origin(path);
    const id = path.slice(3, -4);
    const idLow = id.toLowerCase();
    const isCustomSrc = isCustomOrigin(origin);
    if (!isCustomSrc && (stockMap.size === 0 || stockMap.has(idLow))) continue;
    const sourceName =
      origin?.kind === 'archive'
        ? (origin.archive.split('/').pop()?.replace(/#\d+$/, '') ?? origin.archive)
        : (origin?.source ?? 'mod');
    candidates.push({ path, id, sourceName });
  }

  if (candidates.length === 0) {
    if (gen === effectIndexGen) {
      setCustomEffects([]);
      setCustomEffectIndexing(false);
    }
    return 0;
  }

  setCustomEffectIndexing(true);

  const built: EffectEntry[] = [];
  await Promise.all(
    candidates.map(async (c) => {
      // One that can't be read is still listed: its page says what is wrong
      const text = (await fs.tryReadText(c.path).catch(() => undefined)) ?? '';
      if (gen !== effectIndexGen) return;
      const entry = describeEffect(
        parseEfx(text, c.path),
        { id: c.id, file: c.path, sourceName: c.sourceName },
        stockMap.get(c.id.toLowerCase()),
      );

      const texSet = new Set<string>();
      await Promise.all(
        entry.mats.map(async (matName) => {
          try {
            const raw = await fs.tryRead(`materials/${matName}`);
            if (!raw) return;
            const mat = parseMaterial(raw);
            for (const t of mat.textures) {
              if (t.image) texSet.add(t.image.toLowerCase());
            }
          } catch {
            // Ignore material parse failures on custom mods
          }
        }),
      );

      built.push({ ...entry, texs: [...texSet].toSorted() });
    }),
  );

  if (gen !== effectIndexGen) return -1;
  built.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  setCustomEffects(built);
  setCustomEffectIndexing(false);
  return built.length;
}
