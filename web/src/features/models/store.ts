import { createMemo, createSignal } from 'solid-js';
import { ASSET_BASE_URL, getActiveGameFs } from '../../lib/sources';
import { customModels, customXAnims, indexCustomModelsFromVfs } from '../../lib/customModels';
import { matchesModelQuery, modelQueryNeedsRefs, parseModelQuery } from './search';
import type {
  CompatibleXAnim,
  ModelCardDensity,
  ModelEntry,
  ModelLodInfo,
  ModelRefData,
  ModelSortKey,
  RawModelsGridManifest,
  RawModelsRefsManifest,
  RawXAnimsManifest,
  RigFilter,
  XAnimIndexEntry,
} from './types';

export type ManifestStatus = 'idle' | 'loading' | 'ready' | 'error';

const MANIFEST_VERSION = 2;
const ASSET_BASE = ASSET_BASE_URL.replace(/\/+$/, '');

const [modelsStatus, setModelsStatus] = createSignal<ManifestStatus>('idle');
const [modelsError, setModelsError] = createSignal<string | null>(null);
const [stockModels, setStockModels] = createSignal<readonly ModelEntry[]>([]);
const [modelCategories, setModelCategories] = createSignal<readonly string[]>([]);
const [modelThemes, setModelThemes] = createSignal<readonly string[]>([]);
const [modelRefs, setModelRefs] = createSignal<Record<string, ModelRefData>>({});
const [modelRefsLoaded, setModelRefsLoaded] = createSignal<boolean>(false);
const [modelRefsError, setModelRefsError] = createSignal<string | null>(null);

const [xanimsStatus, setXanimsStatus] = createSignal<ManifestStatus>('idle');
const [xanimsError, setXanimsError] = createSignal<string | null>(null);
const [stockXAnims, setStockXAnims] = createSignal<readonly XAnimIndexEntry[]>([]);

const [modelSearchQuery, setModelSearchQuery] = createSignal<string>('');
const [selectedCategory, setSelectedCategory] = createSignal<number>(-1);
const [selectedModelTheme, setSelectedModelTheme] = createSignal<number>(-1);
const [rigFilter, setRigFilter] = createSignal<RigFilter>('all');
const [modelModsOnly, setModelModsOnly] = createSignal<boolean>(false);
const [modelSortBy, setModelSortBy] = createSignal<ModelSortKey>('name');
const [modelCardDensity, setModelCardDensity] = createSignal<ModelCardDensity>('md');
const [inspectedModelId, setInspectedModelIdSignal] = createSignal<string | null>(null);

export {
  inspectedModelId,
  modelCardDensity,
  modelCategories,
  modelModsOnly,
  modelRefs,
  modelRefsError,
  modelRefsLoaded,
  modelSearchQuery,
  modelSortBy,
  modelThemes,
  modelsError,
  modelsStatus,
  rigFilter,
  selectedCategory,
  selectedModelTheme,
  setModelCardDensity,
  setModelModsOnly,
  setModelSearchQuery,
  setModelSortBy,
  setRigFilter,
  setSelectedCategory,
  setSelectedModelTheme,
  xanimsError,
  xanimsStatus,
};

let gridPromise: Promise<void> | null = null;
let refsPromise: Promise<void> | null = null;
let xanimsPromise: Promise<void> | null = null;
let modelRefsReady = false;
let xanimsReady = false;
let lastIndexedVfsRev = -1;
let stockModelsById = new Map<string, ModelEntry>();

function parseIntParam(raw: string | null): number {
  if (raw === null || raw === '') return -1;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : -1;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export const allModels = createMemo<readonly ModelEntry[]>(() => {
  const custom = customModels();
  const stock = stockModels();
  if (custom.length === 0) return stock;
  const customIds = new Set(custom.map((c) => c.idLower));
  return [...custom, ...stock.filter((s) => !customIds.has(s.idLower))];
});

export const allXAnims = createMemo<readonly XAnimIndexEntry[]>(() => {
  const custom = customXAnims();
  const stock = stockXAnims();
  if (custom.length === 0) return stock;
  const customIds = new Set(custom.map((a) => a.id.toLowerCase()));
  return [...custom, ...stock.filter((s) => !customIds.has(s.id.toLowerCase()))];
});

export const parsedModelTerms = createMemo(() => parseModelQuery(modelSearchQuery()));

export const baseFilteredModels = createMemo<readonly ModelEntry[]>(() => {
  const items = allModels();
  const terms = parsedModelTerms();
  const rig = rigFilter();
  const onlyMods = modelModsOnly();
  const refs =
    modelQueryNeedsRefs(terms) || terms.some((t) => t.key === null) ? modelRefs() : undefined;

  return items.filter((it) => {
    if (onlyMods && !it.isCustom) return false;
    if (rig === 'skinned' && !it.skinned) return false;
    if (rig === 'rigid' && it.skinned) return false;
    if (rig === 'tags' && it.tags === 0) return false;
    if (rig === 'coll' && it.coll === 0) return false;
    if (terms.length > 0 && !matchesModelQuery(it, terms, refs)) return false;
    return true;
  });
});

export const categoryCounts = createMemo<readonly number[]>(() => {
  const counts = Array.from({ length: modelCategories().length }, () => 0);
  const theme = selectedModelTheme();
  for (const it of baseFilteredModels()) {
    if (theme >= 0 && it.theme !== theme) continue;
    if (it.cat >= 0 && it.cat < counts.length) counts[it.cat]++;
  }
  return counts;
});

export const modelThemeCounts = createMemo<readonly number[]>(() => {
  const counts = Array.from({ length: modelThemes().length }, () => 0);
  const cat = selectedCategory();
  for (const it of baseFilteredModels()) {
    if (cat >= 0 && it.cat !== cat) continue;
    if (it.theme >= 0 && it.theme < counts.length) counts[it.theme]++;
  }
  return counts;
});

export const filteredModels = createMemo<readonly ModelEntry[]>(() => {
  const cat = selectedCategory();
  const theme = selectedModelTheme();
  const sort = modelSortBy();

  const list = baseFilteredModels().filter((it) => {
    if (cat >= 0 && it.cat !== cat) return false;
    if (theme >= 0 && it.theme !== theme) return false;
    return true;
  });

  if (sort === 'name') {
    if (customModels().length > 0) {
      list.sort((a, b) => compareAscii(a.id, b.id));
    }
  } else if (sort === 'tris-desc') {
    list.sort((a, b) => b.tris - a.tris || compareAscii(a.id, b.id));
  } else if (sort === 'tris-asc') {
    list.sort((a, b) => a.tris - b.tris || compareAscii(a.id, b.id));
  } else if (sort === 'bones-desc') {
    list.sort((a, b) => b.bones - a.bones || compareAscii(a.id, b.id));
  } else if (sort === 'lods-desc') {
    list.sort((a, b) => b.lods.length - a.lods.length || b.tris - a.tris);
  } else if (sort === 'size-desc') {
    list.sort((a, b) => b.maxExtent - a.maxExtent || compareAscii(a.id, b.id));
  }
  return list;
});

/** Changes when the search, filters or sort change. */
export const modelListKey = createMemo<string>(() =>
  JSON.stringify([
    modelSearchQuery(),
    selectedCategory(),
    selectedModelTheme(),
    rigFilter(),
    modelModsOnly(),
    modelSortBy(),
  ]),
);

export const inspectedModel = createMemo<ModelEntry | null>(() => {
  const id = inspectedModelId();
  if (!id) return null;
  const low = id.toLowerCase();
  return allModels().find((it) => it.idLower === low) ?? null;
});

export function syncModelUrlFromLocation(): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  setModelSearchQuery(params.get('q') ?? '');

  setSelectedCategory(parseIntParam(params.get('cat')));
  setSelectedModelTheme(parseIntParam(params.get('theme')));

  const rig = params.get('rig');
  if (rig === 'skinned' || rig === 'rigid' || rig === 'tags' || rig === 'coll') {
    setRigFilter(rig);
  } else {
    setRigFilter('all');
  }

  setModelModsOnly(params.get('mods') === '1');

  const s = params.get('sort');
  if (
    s === 'name' ||
    s === 'tris-desc' ||
    s === 'tris-asc' ||
    s === 'bones-desc' ||
    s === 'lods-desc' ||
    s === 'size-desc'
  ) {
    setModelSortBy(s);
  } else {
    setModelSortBy('name');
  }

  const inspect = params.get('inspect') ?? params.get('view');
  setInspectedModelIdSignal(inspect || null);
}

export interface ModelUrlState {
  readonly q: string;
  readonly cat: number;
  readonly theme: number;
  readonly rig: RigFilter;
  readonly mods: boolean;
  readonly sort: ModelSortKey;
  readonly inspect: string | null;
}

export function writeModelUrlState(state: ModelUrlState): void {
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
  setOrDel('rig', state.rig !== 'all' ? state.rig : null);
  setOrDel('mods', state.mods ? '1' : null);
  setOrDel('sort', state.sort !== 'name' ? state.sort : null);
  setOrDel('inspect', state.inspect);
  p.delete('view');

  const next = `${url.pathname}${p.toString() ? `?${p.toString()}` : ''}`;
  if (window.location.pathname + window.location.search !== next) {
    window.history.replaceState(null, '', next);
  }
}

export function setInspectedModelId(id: string | null): void {
  setInspectedModelIdSignal(id);
  if (id) {
    void ensureModelRefs();
  }
}

export function clearAllModelFilters(): void {
  setModelSearchQuery('');
  setSelectedCategory(-1);
  setSelectedModelTheme(-1);
  setRigFilter('all');
  setModelModsOnly(false);
}

export async function refreshCustomModelsFromVfs(rev: number): Promise<void> {
  if (rev === lastIndexedVfsRev) return;
  lastIndexedVfsRev = rev;
  const count = await indexCustomModelsFromVfs(getActiveGameFs(), stockModelsById);
  if (count === 0) {
    setModelModsOnly(false);
  }
}

/**
 * Ranks compatible XAnims for a given model skeleton, boosting domain-appropriate prefixes
 * (`pb_*` for bodies, `viewmodel_*` for weapons/viewhands, `v_*` for vehicles).
 */
export function findCompatibleXAnims(
  modelBoneNames: readonly string[],
  modelId: string,
  modelCategory: number,
): CompatibleXAnim[] {
  const anims = allXAnims();
  if (anims.length === 0 || modelBoneNames.length === 0) return [];

  const modelSet = new Set<string>();
  for (const b of modelBoneNames) {
    const low = b.trim().toLowerCase();
    if (low) modelSet.add(low);
  }
  if (modelSet.size === 0) return [];

  const minOverlap = modelSet.size >= 12 ? 4 : modelSet.size >= 4 ? 2 : 1;
  const idLow = modelId.toLowerCase();
  const isViewmodel =
    modelCategory === 2 || idLow.includes('viewmodel') || idLow.includes('viewhands');
  const isCharacter =
    modelCategory === 3 || idLow.includes('character_') || idLow.includes('playerbody_');
  const isVehicle = modelCategory === 5 || idLow.includes('vehicle_');

  const out: CompatibleXAnim[] = [];
  for (const anim of anims) {
    if (anim.boneCount === 0) continue;
    let matched = 0;
    for (const ab of anim.boneSet) {
      if (modelSet.has(ab)) matched++;
    }
    if (matched < minOverlap) continue;
    const coverage = matched / anim.boneCount;
    if (coverage < 0.2) continue;

    let boost = 0;
    const aid = anim.id.toLowerCase();
    if (isViewmodel && aid.startsWith('viewmodel_')) boost += 0.35;
    if (isViewmodel && aid.includes('idle')) boost += 0.15;
    if (isCharacter && (aid.startsWith('pb_') || aid.startsWith('pt_'))) boost += 0.35;
    if (isVehicle && (aid.startsWith('v_') || aid.startsWith('vehicle_'))) boost += 0.35;

    out.push({
      entry: anim,
      matchedBones: matched,
      totalAnimBones: anim.boneCount,
      coverage,
      score: coverage + boost + Math.min(0.25, matched * 0.01),
    });
  }

  out.sort(
    (a, b) =>
      b.score - a.score || b.matchedBones - a.matchedBones || compareAscii(a.entry.id, b.entry.id),
  );
  return out;
}

function isModelsGridManifest(value: unknown): value is RawModelsGridManifest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'items' in value &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

function isModelsRefsManifest(value: unknown): value is RawModelsRefsManifest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'refs' in value &&
    typeof (value as { refs?: unknown }).refs === 'object' &&
    (value as { refs?: unknown }).refs !== null
  );
}

function isXAnimsManifest(value: unknown): value is RawXAnimsManifest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'bones' in value &&
    Array.isArray((value as { bones?: unknown }).bones) &&
    'items' in value &&
    Array.isArray((value as { items?: unknown }).items)
  );
}

async function fetchManifest<T extends { readonly version: number }>(
  name: string,
  isValid: (value: unknown) => value is T,
): Promise<T> {
  const file = `manifests/${name}.json`;
  const res = await fetch(`${ASSET_BASE}/${file}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${file}`);
  const parsed: unknown = await res.json();
  if (!isValid(parsed)) throw new Error(`Invalid ${file} payload`);
  if (parsed.version !== MANIFEST_VERSION) {
    throw new Error(
      `${file} is version ${parsed.version}, this page needs ${MANIFEST_VERSION}. Run the asset export again.`,
    );
  }
  return parsed;
}

export function ensureModelRefs(): Promise<void> {
  if (modelRefsReady) return Promise.resolve();
  if (refsPromise) return refsPromise;
  refsPromise = (async () => {
    setModelRefsError(null);
    try {
      const { refs } = await fetchManifest('models-refs', isModelsRefsManifest);
      modelRefsReady = true;
      setModelRefs(refs);
      setModelRefsLoaded(true);
    } catch (err) {
      setModelRefsError(err instanceof Error ? err.message : String(err));
      refsPromise = null;
    }
  })();
  return refsPromise;
}

export function loadXAnimsManifest(): Promise<void> {
  if (xanimsReady) return Promise.resolve();
  if (xanimsPromise) return xanimsPromise;
  xanimsPromise = (async () => {
    setXanimsStatus('loading');
    setXanimsError(null);
    try {
      const parsed = await fetchManifest('xanims', isXAnimsManifest);

      const boneNames = parsed.bones;
      const noteNames = parsed.notes ?? [];
      const entries: XAnimIndexEntry[] = parsed.items.map((tuple) => {
        const [id, frames, fpsRaw, looping, delta, boneIds, rawNotes] = tuple;
        const fps = fpsRaw > 0 ? fpsRaw : 30;
        const boneSet = new Set<string>();
        for (const bi of boneIds) {
          const name = boneNames[bi];
          if (name) boneSet.add(name);
        }
        const notes =
          rawNotes && rawNotes.length > 0
            ? rawNotes.flatMap(([ni, frame]) => {
                const name = noteNames[ni];
                if (!name) return [];
                const time = frames > 1 ? Math.max(0, Math.min(1, frame / (frames - 1))) : 0;
                return [{ name, frame, time }];
              })
            : [];
        const noteNamesLower =
          notes.length > 0 ? [...new Set(notes.map((n) => n.name.toLowerCase()))] : [];
        return {
          id,
          frames,
          fps,
          duration: frames > 1 ? (frames - 1) / fps : 0,
          looping: looping === 1,
          delta: delta === 1,
          boneSet,
          boneCount: boneSet.size,
          notes,
          noteNamesLower,
        };
      });

      xanimsReady = true;
      setStockXAnims(entries);
      setXanimsStatus('ready');
    } catch (err) {
      setXanimsError(err instanceof Error ? err.message : String(err));
      setXanimsStatus('error');
      xanimsPromise = null;
    }
  })();
  return xanimsPromise;
}

export function loadModelsManifest(): Promise<void> {
  if (gridPromise) return gridPromise;
  gridPromise = (async () => {
    setModelsStatus('loading');
    setModelsError(null);
    try {
      const parsed = await fetchManifest('models-grid', isModelsGridManifest);

      setModelCategories(parsed.categories);
      setModelThemes(parsed.themes);

      const map = new Map<string, ModelEntry>();
      const entries: ModelEntry[] = parsed.items.map((tuple) => {
        const [
          id,
          pretty,
          thumb,
          cat,
          theme,
          src,
          tris,
          verts,
          surfs,
          bones,
          tags,
          coll,
          skinned,
          bounds,
          rawLods,
          matCount,
          texCount,
          fxCount,
          mapCount,
        ] = tuple;

        const categoryName = parsed.categories[cat] ?? 'Props';
        const themeName = parsed.themes[theme] ?? '';
        const sourceName = parsed.sources[src] ?? '';
        const idLower = id.toLowerCase();
        const lods: ModelLodInfo[] = rawLods.map((l, index) => ({
          index,
          distance: l[0],
          tris: l[1],
          verts: l[2],
          surfs: l[3],
        }));

        const entry: ModelEntry = {
          id,
          idLower,
          pretty,
          thumbUrl: `${ASSET_BASE}/${thumb}`,
          file: `xmodel/${id}`,
          cat,
          categoryName,
          theme,
          themeName,
          src,
          sourceName,
          tris,
          verts,
          surfs,
          bones,
          tags,
          coll,
          skinned: skinned === 1,
          bounds,
          maxExtent: Math.max(bounds[0], bounds[1], bounds[2]),
          lods,
          matCount,
          texCount,
          fxCount,
          mapCount,
          searchBlob:
            `${idLower} ${pretty.toLowerCase()} ${categoryName.toLowerCase()} ${themeName.toLowerCase()} ${sourceName.toLowerCase()}`.trim(),
        };
        map.set(idLower, entry);
        return entry;
      });

      stockModelsById = map;
      setStockModels(entries);
      setModelsStatus('ready');

      if (typeof window !== 'undefined') {
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(() => {
            void ensureModelRefs();
          });
        } else {
          setTimeout(() => {
            void ensureModelRefs();
          }, 600);
        }
      }
    } catch (err) {
      setModelsError(err instanceof Error ? err.message : String(err));
      setModelsStatus('error');
      gridPromise = null;
    }
  })();
  return gridPromise;
}
