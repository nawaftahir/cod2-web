import { createMemo, createSignal } from 'solid-js';
import { ASSET_BASE_URL, getActiveGameFs } from '../../lib/sources';
import { customEffects, indexCustomEffectsFromVfs } from '../../lib/customEffects';
import { ownEntries } from './ownEffects';
import { matchesEffectQuery, parseEffectQuery } from './search';
import type { EffectEntry, EffectSortKey, RawEffectsManifest } from './types';

export type ManifestStatus = 'idle' | 'loading' | 'ready' | 'error';

const MANIFEST_VERSION = 2;
/** Shown when the address names no effect. */
const FIRST_EFFECT = 'explosions/artilleryexp_dirt_brown';

const [effectsStatus, setEffectsStatus] = createSignal<ManifestStatus>('idle');
const [effectsError, setEffectsError] = createSignal<string | null>(null);
const [stockEffects, setStockEffects] = createSignal<readonly EffectEntry[]>([]);
const [effectCategories, setEffectCategories] = createSignal<readonly string[]>([]);
const [effectThemes, setEffectThemes] = createSignal<readonly string[]>([]);
const [effectElementTypes, setEffectElementTypes] = createSignal<readonly string[]>([]);

const [effectSearchQuery, setEffectSearchQuery] = createSignal<string>('');
const [selectedEffectCategory, setSelectedEffectCategory] = createSignal<number>(-1);
const [selectedEffectTheme, setSelectedEffectTheme] = createSignal<number>(-1);
const [selectedElementBit, setSelectedElementBit] = createSignal<number>(-1);
const [effectLoopOnly, setEffectLoopOnly] = createSignal<boolean>(false);
const [effectModsOnly, setEffectModsOnly] = createSignal<boolean>(false);
const [effectSortBy, setEffectSortBy] = createSignal<EffectSortKey>('name');
const [selectedEffectId, setSelectedEffectIdSignal] = createSignal<string | null>(null);

export {
  effectCategories,
  effectElementTypes,
  effectLoopOnly,
  effectModsOnly,
  effectSearchQuery,
  effectSortBy,
  effectThemes,
  effectsError,
  effectsStatus,
  selectedEffectCategory,
  selectedEffectId,
  selectedEffectTheme,
  selectedElementBit,
  setEffectLoopOnly,
  setEffectModsOnly,
  setEffectSearchQuery,
  setEffectSortBy,
  setSelectedEffectCategory,
  setSelectedEffectTheme,
  setSelectedElementBit,
};

let manifestPromise: Promise<void> | null = null;
let lastIndexedVfsRev = -1;
let stockEffectsById = new Map<string, EffectEntry>();

function parseIntParam(raw: string | null): number {
  if (raw === null || raw === '') return -1;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : -1;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeEffectId(raw: string | null): string | null {
  if (!raw) return null;
  let clean = raw.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (clean.toLowerCase().startsWith('fx/')) clean = clean.slice(3);
  if (clean.toLowerCase().endsWith('.efx')) clean = clean.slice(0, -4);
  return clean || null;
}

export const allEffects = createMemo<readonly EffectEntry[]>(() => {
  const own = ownEntries();
  const ownIds = new Set(own.map((o) => o.idLower));
  const custom = [...own, ...customEffects().filter((c) => !ownIds.has(c.idLower))];
  const stock = stockEffects();
  if (custom.length === 0) return stock;
  const customIds = new Set(custom.map((c) => c.idLower));
  return [...custom, ...stock.filter((s) => !customIds.has(s.idLower))];
});

export const parsedEffectTerms = createMemo(() => parseEffectQuery(effectSearchQuery()));

export const baseFilteredEffects = createMemo<readonly EffectEntry[]>(() => {
  const items = allEffects();
  const terms = parsedEffectTerms();
  const onlyMods = effectModsOnly();
  const onlyLoop = effectLoopOnly();
  const elBit = selectedElementBit();

  return items.filter((it) => {
    if (onlyMods && !it.isCustom) return false;
    if (onlyLoop && !it.looping) return false;
    if (elBit >= 0 && (it.elMask & (1 << elBit)) === 0) return false;
    if (terms.length > 0 && !matchesEffectQuery(it, terms)) return false;
    return true;
  });
});

export const effectCategoryCounts = createMemo<readonly number[]>(() => {
  const counts = Array.from({ length: effectCategories().length }, () => 0);
  const theme = selectedEffectTheme();
  for (const it of baseFilteredEffects()) {
    if (theme >= 0 && it.theme !== theme) continue;
    if (it.cat >= 0 && it.cat < counts.length) counts[it.cat]++;
  }
  return counts;
});

export const effectThemeCounts = createMemo<readonly number[]>(() => {
  const counts = Array.from({ length: effectThemes().length }, () => 0);
  const cat = selectedEffectCategory();
  for (const it of baseFilteredEffects()) {
    if (cat >= 0 && it.cat !== cat) continue;
    if (it.theme >= 0 && it.theme < counts.length) counts[it.theme]++;
  }
  return counts;
});

export const filteredEffects = createMemo<readonly EffectEntry[]>(() => {
  const cat = selectedEffectCategory();
  const theme = selectedEffectTheme();
  const sort = effectSortBy();

  const list = baseFilteredEffects().filter((it) => {
    if (cat >= 0 && it.cat !== cat) return false;
    if (theme >= 0 && it.theme !== theme) return false;
    return true;
  });

  if (sort === 'name') {
    list.sort((a, b) => Number(b.isOwn ?? 0) - Number(a.isOwn ?? 0) || compareAscii(a.id, b.id));
  } else if (sort === 'els-desc') {
    list.sort((a, b) => b.elCount - a.elCount || compareAscii(a.id, b.id));
  } else if (sort === 'dur-desc') {
    list.sort((a, b) => b.durMs - a.durMs || compareAscii(a.id, b.id));
  } else if (sort === 'dur-asc') {
    list.sort((a, b) => a.durMs - b.durMs || compareAscii(a.id, b.id));
  }
  return list;
});

export const effectsById = createMemo<ReadonlyMap<string, EffectEntry>>(
  () => new Map(allEffects().map((it) => [it.idLower, it])),
);

/** Effects that play an effect, mods included. */
export const effectParents = createMemo<ReadonlyMap<string, readonly string[]>>(() => {
  const parents = new Map<string, string[]>();
  for (const it of allEffects()) {
    for (const child of it.children) {
      const list = parents.get(child);
      if (list) list.push(it.idLower);
      else parents.set(child, [it.idLower]);
    }
  }
  return parents;
});

/** The effect on stage, null when the address names one that does not exist. */
export const activeEffect = createMemo<EffectEntry | null>(() => {
  const id = selectedEffectId();
  if (id) return effectsById().get(id.toLowerCase()) ?? null;
  return effectsById().get(FIRST_EFFECT) ?? allEffects()[0] ?? null;
});

export function setSelectedEffectId(id: string | null): void {
  setSelectedEffectIdSignal(normalizeEffectId(id));
}

export function clearAllEffectFilters(): void {
  setEffectSearchQuery('');
  setSelectedEffectCategory(-1);
  setSelectedEffectTheme(-1);
  setSelectedElementBit(-1);
  setEffectLoopOnly(false);
  setEffectModsOnly(false);
}

export function syncEffectsUrlFromLocation(): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  setEffectSearchQuery(params.get('q') ?? '');
  setSelectedEffectCategory(parseIntParam(params.get('cat')));
  setSelectedEffectTheme(parseIntParam(params.get('theme')));
  setSelectedElementBit(parseIntParam(params.get('el')));
  setEffectLoopOnly(params.get('loop') === '1');
  setEffectModsOnly(params.get('mods') === '1');

  const s = params.get('sort');
  if (s === 'els-desc' || s === 'dur-desc' || s === 'dur-asc') {
    setEffectSortBy(s);
  } else {
    setEffectSortBy('name');
  }

  const fx = normalizeEffectId(params.get('fx') ?? params.get('inspect') ?? params.get('view'));
  setSelectedEffectIdSignal(fx);
}

export interface EffectsUrlState {
  readonly q: string;
  readonly cat: number;
  readonly theme: number;
  readonly el: number;
  readonly loop: boolean;
  readonly mods: boolean;
  readonly sort: EffectSortKey;
  readonly fx: string | null;
}

export function writeEffectsUrlState(state: EffectsUrlState): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const p = url.searchParams;
  const setOrDel = (k: string, v: string | null) => {
    if (v) p.set(k, v);
    else p.delete(k);
  };

  setOrDel('q', state.q.trim() || null);
  setOrDel('cat', state.cat >= 0 ? String(state.cat) : null);
  setOrDel('theme', state.theme >= 0 ? String(state.theme) : null);
  setOrDel('el', state.el >= 0 ? String(state.el) : null);
  setOrDel('loop', state.loop ? '1' : null);
  setOrDel('mods', state.mods ? '1' : null);
  setOrDel('sort', state.sort !== 'name' ? state.sort : null);
  setOrDel('fx', state.fx);
  p.delete('inspect');
  p.delete('view');

  const next = `${url.pathname}${p.toString() ? `?${p.toString()}` : ''}`;
  if (window.location.pathname + window.location.search !== next) {
    window.history.replaceState(null, '', next);
  }
}

export async function refreshCustomEffectsFromVfs(rev: number): Promise<void> {
  if (rev === lastIndexedVfsRev) return;
  lastIndexedVfsRev = rev;
  const count = await indexCustomEffectsFromVfs(getActiveGameFs(), stockEffectsById);
  if (count === 0 && ownEntries().length === 0) {
    setEffectModsOnly(false);
  }
}

function isEffectsManifest(value: unknown): value is RawEffectsManifest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'items' in value &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

export function loadEffectsManifest(): Promise<void> {
  if (manifestPromise) return manifestPromise;
  manifestPromise = (async () => {
    setEffectsStatus('loading');
    setEffectsError(null);
    try {
      const base = ASSET_BASE_URL.replace(/\/+$/, '');
      const res = await fetch(`${base}/manifests/effects.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching manifests/effects.json`);
      const parsed: unknown = await res.json();
      if (!isEffectsManifest(parsed)) {
        throw new Error('Invalid manifests/effects.json payload');
      }
      if (parsed.version !== MANIFEST_VERSION) {
        throw new Error(
          `manifests/effects.json is version ${parsed.version}, this page needs ${MANIFEST_VERSION}. Run the asset export again.`,
        );
      }

      setEffectCategories(parsed.categories);
      setEffectThemes(parsed.themes);
      setEffectElementTypes(parsed.elementTypes);

      const map = new Map<string, EffectEntry>();
      const entries: EffectEntry[] = parsed.items.map((tuple) => {
        const [
          id,
          pretty,
          cat,
          theme,
          src,
          elCount,
          elMask,
          durMs,
          selfDurMs,
          looping,
          loopDelayMs,
          mats,
          texs,
          models,
          children,
          parents,
          maps,
        ] = tuple;

        const categoryName = parsed.categories[cat] ?? 'Misc';
        const themeName = parsed.themes[theme] ?? '';
        const sourceName = parsed.sources[src] ?? '';
        const idLower = id.toLowerCase();

        const entry: EffectEntry = {
          id,
          idLower,
          pretty,
          file: `fx/${id}.efx`,
          cat,
          categoryName,
          theme,
          themeName,
          src,
          sourceName,
          elCount,
          elMask,
          durMs,
          selfDurMs,
          looping: looping === 1,
          loopDelayMs,
          mats,
          texs,
          models,
          children,
          parents,
          maps,
          searchBlob:
            `${idLower} ${pretty.toLowerCase()} ${categoryName.toLowerCase()} ${themeName.toLowerCase()} ${sourceName.toLowerCase()}`.trim(),
        };
        map.set(idLower, entry);
        return entry;
      });

      stockEffectsById = map;
      setStockEffects(entries);
      setEffectsStatus('ready');
    } catch (err) {
      setEffectsError(err instanceof Error ? err.message : String(err));
      setEffectsStatus('error');
      manifestPromise = null;
    }
  })();
  return manifestPromise;
}
