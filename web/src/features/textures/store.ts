import { createMemo, createSignal } from 'solid-js';
import { ASSET_BASE_URL, getActiveGameFs } from '../../lib/sources';
import { customTextures, indexCustomTexturesFromVfs } from '../../lib/customTextures';
import { matchesTextureQuery, parseTextureQuery, queryNeedsRefs } from './search';
import type {
  AlphaFilter,
  AlphaMode,
  BackdropMode,
  CardDensity,
  RawTexturesGridManifest,
  RawTexturesRefsManifest,
  SortKey,
  TextureColumnarIndex,
  TextureEntry,
  TextureRefData,
} from './types';

export type ManifestStatus = 'idle' | 'loading' | 'ready' | 'error';

const MANIFEST_VERSION = 2;
const ASSET_BASE = ASSET_BASE_URL.replace(/\/+$/, '');

const [manifestStatus, setManifestStatus] = createSignal<ManifestStatus>('idle');
const [manifestError, setManifestError] = createSignal<string | null>(null);
const [stockTextures, setStockTextures] = createSignal<readonly TextureEntry[]>([]);
const [textureTypes, setTextureTypes] = createSignal<readonly string[]>([]);
const [textureThemes, setTextureThemes] = createSignal<readonly string[]>([]);
const [textureFormats, setTextureFormats] = createSignal<readonly string[]>([]);
const [textureRefs, setTextureRefs] = createSignal<Record<string, TextureRefData>>({});
const [refsLoaded, setRefsLoaded] = createSignal<boolean>(false);

const [searchQuery, setSearchQuery] = createSignal<string>('');
const [selectedType, setSelectedType] = createSignal<number>(-1);
const [selectedTheme, setSelectedTheme] = createSignal<number>(-1);
const [selectedFormat, setSelectedFormat] = createSignal<number>(-1);
const [alphaFilter, setAlphaFilter] = createSignal<AlphaFilter>('all');
const [cubeOnly, setCubeOnly] = createSignal<boolean>(false);
const [modsOnly, setModsOnly] = createSignal<boolean>(false);
const [sortBy, setSortBy] = createSignal<SortKey>('name');
const [backdropMode, setBackdropMode] = createSignal<BackdropMode>('checker');
const [cardDensity, setCardDensity] = createSignal<CardDensity>('md');
const [inspectedId, setInspectedIdSignal] = createSignal<string | null>(null);

export {
  alphaFilter,
  backdropMode,
  cardDensity,
  cubeOnly,
  inspectedId,
  manifestError,
  manifestStatus,
  modsOnly,
  refsLoaded,
  searchQuery,
  selectedFormat,
  selectedTheme,
  selectedType,
  setAlphaFilter,
  setBackdropMode,
  setCardDensity,
  setCubeOnly,
  setModsOnly,
  setSearchQuery,
  setSelectedFormat,
  setSelectedTheme,
  setSelectedType,
  setSortBy,
  sortBy,
  textureFormats,
  textureRefs,
  textureThemes,
  textureTypes,
};

let gridLoadPromise: Promise<void> | null = null;
let refsLoadPromise: Promise<void> | null = null;
let stockByIdMap = new Map<string, TextureEntry>();

function nameOrderRank(id: string): number {
  const c = id.charCodeAt(0);
  if (c === 0x7e) return 1;
  if (c === 0x24) return 2;
  return 0;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareTextureIds(a: string, b: string): number {
  const ra = nameOrderRank(a);
  const rb = nameOrderRank(b);
  if (ra !== rb) return ra - rb;
  return compareAscii(a, b);
}

function buildColumnarIndex(items: readonly TextureEntry[]): TextureColumnarIndex {
  const count = items.length;
  const w = new Uint16Array(count);
  const h = new Uint16Array(count);
  const mips = new Uint8Array(count);
  const fmt = new Uint8Array(count);
  const type = new Uint8Array(count);
  const theme = new Uint8Array(count);
  const flags = new Uint8Array(count);
  const alphaMode = new Uint8Array(count);
  const cube = new Uint8Array(count);
  const matCount = new Uint16Array(count);
  const modelCount = new Uint16Array(count);
  const fxCount = new Uint16Array(count);
  const mapCount = new Uint16Array(count);

  for (let i = 0; i < count; i++) {
    const it = items[i];
    w[i] = it.w;
    h[i] = it.h;
    mips[i] = it.mips;
    fmt[i] = it.fmt;
    type[i] = it.type;
    theme[i] = it.theme;
    flags[i] = it.flags;
    alphaMode[i] = it.alphaMode;
    cube[i] = it.cube ? 1 : 0;
    matCount[i] = it.matCount;
    modelCount[i] = it.modelCount;
    fxCount[i] = it.fxCount;
    mapCount[i] = it.mapCount;
  }

  return {
    count,
    w,
    h,
    mips,
    fmt,
    type,
    theme,
    flags,
    alphaMode,
    cube,
    matCount,
    modelCount,
    fxCount,
    mapCount,
  };
}

export const allTextures = createMemo<readonly TextureEntry[]>(() => {
  const custom = customTextures();
  const stock = stockTextures();
  if (custom.length === 0) return stock;
  const customIds = new Set(custom.map((c) => c.idLower));
  return [...custom, ...stock.filter((s) => !customIds.has(s.idLower))];
});

export const columnarIndex = createMemo<TextureColumnarIndex>(() =>
  buildColumnarIndex(allTextures()),
);

export const parsedSearchTerms = createMemo(() => parseTextureQuery(searchQuery()));

export const baseFilteredIndices = createMemo<number[]>(() => {
  const items = allTextures();
  const col = columnarIndex();
  const terms = parsedSearchTerms();
  const fmt = selectedFormat();
  const alpha = alphaFilter();
  const cube = cubeOnly();
  const onlyMods = modsOnly();
  const refs =
    queryNeedsRefs(terms) || terms.some((t) => t.key === null) ? textureRefs() : undefined;

  const out: number[] = [];
  for (let i = 0; i < col.count; i++) {
    if (onlyMods && !items[i].isCustom) continue;
    if (fmt >= 0 && col.fmt[i] !== fmt) continue;
    if (cube && col.cube[i] === 0) continue;
    if (alpha === 'opaque' && col.alphaMode[i] !== 0) continue;
    if (alpha === 'cutout' && col.alphaMode[i] !== 1) continue;
    if (alpha === 'translucent' && col.alphaMode[i] !== 2) continue;
    if (alpha === 'any-alpha' && col.alphaMode[i] === 0) continue;
    if (terms.length > 0 && !matchesTextureQuery(items[i], terms, refs)) continue;
    out.push(i);
  }
  return out;
});

export const typeCounts = createMemo<readonly number[]>(() => {
  const counts = Array.from({ length: textureTypes().length }, () => 0);
  const col = columnarIndex();
  const theme = selectedTheme();
  const base = baseFilteredIndices();
  for (let k = 0; k < base.length; k++) {
    const i = base[k];
    if (theme >= 0 && col.theme[i] !== theme) continue;
    const t = col.type[i];
    if (t < counts.length) counts[t]++;
  }
  return counts;
});

export const themeCounts = createMemo<readonly number[]>(() => {
  const counts = Array.from({ length: textureThemes().length }, () => 0);
  const col = columnarIndex();
  const type = selectedType();
  const base = baseFilteredIndices();
  for (let k = 0; k < base.length; k++) {
    const i = base[k];
    if (type >= 0 && col.type[i] !== type) continue;
    const th = col.theme[i];
    if (th < counts.length) counts[th]++;
  }
  return counts;
});

export const filteredTextures = createMemo<readonly TextureEntry[]>(() => {
  const items = allTextures();
  const col = columnarIndex();
  const type = selectedType();
  const theme = selectedTheme();
  const sort = sortBy();
  const base = baseFilteredIndices();

  const out: TextureEntry[] = [];
  for (let k = 0; k < base.length; k++) {
    const i = base[k];
    if (type >= 0 && col.type[i] !== type) continue;
    if (theme >= 0 && col.theme[i] !== theme) continue;
    out.push(items[i]);
  }

  if (sort === 'name') {
    if (customTextures().length > 0) {
      out.sort((a, b) => compareTextureIds(a.id, b.id));
    }
  } else if (sort === 'pixels-desc') {
    out.sort((a, b) => b.w * b.h - a.w * a.h || compareTextureIds(a.id, b.id));
  } else if (sort === 'pixels-asc') {
    out.sort((a, b) => a.w * a.h - b.w * b.h || compareTextureIds(a.id, b.id));
  } else if (sort === 'refs-desc') {
    out.sort(
      (a, b) =>
        b.matCount +
          b.modelCount +
          b.fxCount +
          b.mapCount -
          (a.matCount + a.modelCount + a.fxCount + a.mapCount) || compareTextureIds(a.id, b.id),
    );
  } else if (sort === 'format') {
    out.sort((a, b) => compareAscii(a.fmtName, b.fmtName) || compareTextureIds(a.id, b.id));
  }

  return out;
});

/** Changes when the search, filters or sort change. */
export const textureListKey = createMemo<string>(() =>
  JSON.stringify([
    searchQuery(),
    selectedType(),
    selectedTheme(),
    selectedFormat(),
    alphaFilter(),
    cubeOnly(),
    modsOnly(),
    sortBy(),
  ]),
);

export const texturesByMaterial = createMemo<
  ReadonlyMap<string, readonly { readonly id: string; readonly slot: string }[]>
>(() => {
  const refs = textureRefs();
  const byMat = new Map<string, { id: string; slot: string }[]>();
  for (const [texId, data] of Object.entries(refs)) {
    if (!data.mats) continue;
    for (const [mat, slot] of data.mats) {
      let list = byMat.get(mat);
      if (!list) {
        list = [];
        byMat.set(mat, list);
      }
      list.push({ id: texId, slot });
    }
  }
  return byMat;
});

export const inspectedTexture = createMemo<TextureEntry | null>(() => {
  const id = inspectedId();
  if (!id) return null;
  const low = id.toLowerCase();
  return allTextures().find((it) => it.idLower === low) ?? null;
});

function parseIntParam(raw: string | null): number {
  if (raw === null || raw === '') return -1;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : -1;
}

export function syncTextureUrlFromLocation(): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  setSearchQuery(params.get('q') ?? '');

  setSelectedType(parseIntParam(params.get('type')));
  setSelectedTheme(parseIntParam(params.get('theme')));
  setSelectedFormat(parseIntParam(params.get('fmt')));

  const a = params.get('alpha');
  if (a === 'opaque' || a === 'cutout' || a === 'translucent' || a === 'any-alpha') {
    setAlphaFilter(a);
  } else {
    setAlphaFilter('all');
  }

  setCubeOnly(params.get('cube') === '1');
  setModsOnly(params.get('mods') === '1');

  const s = params.get('sort');
  if (
    s === 'name' ||
    s === 'pixels-desc' ||
    s === 'pixels-asc' ||
    s === 'refs-desc' ||
    s === 'format'
  ) {
    setSortBy(s);
  } else {
    setSortBy('name');
  }

  const inspect = params.get('inspect') ?? params.get('view');
  setInspectedIdSignal(inspect || null);
}

export interface TextureUrlState {
  readonly q: string;
  readonly type: number;
  readonly theme: number;
  readonly fmt: number;
  readonly alpha: AlphaFilter;
  readonly cube: boolean;
  readonly mods: boolean;
  readonly sort: SortKey;
  readonly inspect: string | null;
}

export function writeTextureUrlState(state: TextureUrlState): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const p = url.searchParams;
  const setOrDel = (k: string, v: string | null) => {
    if (v) p.set(k, v);
    else p.delete(k);
  };

  setOrDel('q', state.q.trim() || null);
  setOrDel('type', state.type >= 0 ? String(state.type) : null);
  setOrDel('theme', state.theme >= 0 ? String(state.theme) : null);
  setOrDel('fmt', state.fmt >= 0 ? String(state.fmt) : null);
  setOrDel('alpha', state.alpha !== 'all' ? state.alpha : null);
  setOrDel('cube', state.cube ? '1' : null);
  setOrDel('mods', state.mods ? '1' : null);
  setOrDel('sort', state.sort !== 'name' ? state.sort : null);
  setOrDel('inspect', state.inspect);
  p.delete('view');

  const next = `${url.pathname}${p.toString() ? `?${p.toString()}` : ''}`;
  if (window.location.pathname + window.location.search !== next) {
    window.history.replaceState(null, '', next);
  }
}

export function setInspectedId(id: string | null): void {
  setInspectedIdSignal(id);
  if (id) void ensureTextureRefs();
}

export function clearAllTextureFilters(): void {
  setSearchQuery('');
  setSelectedType(-1);
  setSelectedTheme(-1);
  setSelectedFormat(-1);
  setAlphaFilter('all');
  setCubeOnly(false);
  setModsOnly(false);
}

let lastIndexedTexVfsRev = -1;

export async function refreshCustomTexturesFromVfs(rev: number): Promise<void> {
  if (rev === lastIndexedTexVfsRev) return;
  lastIndexedTexVfsRev = rev;
  const count = await indexCustomTexturesFromVfs(getActiveGameFs(), stockByIdMap);
  if (count === 0) {
    setModsOnly(false);
  }
}

function isRefsManifest(value: unknown): value is RawTexturesRefsManifest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'refs' in value &&
    typeof (value as { refs?: unknown }).refs === 'object' &&
    (value as { refs?: unknown }).refs !== null
  );
}

function isGridManifest(value: unknown): value is RawTexturesGridManifest {
  return (
    typeof value === 'object' &&
    value !== null &&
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

let texRefsReady = false;

export function ensureTextureRefs(): Promise<void> {
  if (texRefsReady) return Promise.resolve();
  if (refsLoadPromise) return refsLoadPromise;
  refsLoadPromise = (async () => {
    try {
      const { refs } = await fetchManifest('textures-refs', isRefsManifest);
      texRefsReady = true;
      setTextureRefs(refs);
      setRefsLoaded(true);
    } catch {
      refsLoadPromise = null;
    }
  })();
  return refsLoadPromise;
}

export function loadTextureManifest(): Promise<void> {
  if (gridLoadPromise) return gridLoadPromise;
  gridLoadPromise = (async () => {
    setManifestStatus('loading');
    setManifestError(null);
    try {
      const raw = await fetchManifest('textures-grid', isGridManifest);

      setTextureTypes(raw.types);
      setTextureThemes(raw.themes);
      setTextureFormats(raw.formats);

      const map = new Map<string, TextureEntry>();
      const entries: TextureEntry[] = raw.items.map((tuple) => {
        const [
          id,
          pretty,
          thumb,
          w,
          h,
          mips,
          fmt,
          type,
          theme,
          src,
          flags,
          alphaMode,
          cube,
          matCount,
          modelCount,
          fxCount,
          mapCount,
        ] = tuple;

        const fmtName = raw.formats[fmt] ?? `Fmt${fmt}`;
        const typeName = raw.types[type] ?? 'Color';
        const themeName = raw.themes[theme] ?? '';
        const sourceName = raw.sources[src] ?? '';
        const idLower = id.toLowerCase();
        const alpha: AlphaMode = alphaMode === 1 ? 1 : alphaMode === 2 ? 2 : 0;

        const entry: TextureEntry = {
          id,
          idLower,
          pretty,
          thumbUrl: `${ASSET_BASE}/${thumb}`,
          file: `images/${id}.iwi`,
          w,
          h,
          mips,
          fmt,
          fmtName,
          type,
          typeName,
          theme,
          themeName,
          src,
          sourceName,
          flags,
          alphaMode: alpha,
          cube: cube === 1,
          matCount,
          modelCount,
          fxCount,
          mapCount,
          searchBlob: `${idLower} ${pretty.toLowerCase()} ${fmtName.toLowerCase()} ${typeName.toLowerCase()} ${themeName.toLowerCase()} ${sourceName.toLowerCase()}`,
        };
        map.set(idLower, entry);
        return entry;
      });

      stockByIdMap = map;
      setStockTextures(entries);
      setManifestStatus('ready');

      if (typeof window !== 'undefined') {
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(() => void ensureTextureRefs());
        } else {
          setTimeout(() => void ensureTextureRefs(), 600);
        }
      }
    } catch (err) {
      setManifestError(err instanceof Error ? err.message : String(err));
      setManifestStatus('error');
      gridLoadPromise = null;
    }
  })();
  return gridLoadPromise;
}
