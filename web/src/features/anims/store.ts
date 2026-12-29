import { createMemo, createSignal } from 'solid-js';
import {
  allModels,
  allXAnims,
  ensureModelRefs,
  loadModelsManifest,
  loadXAnimsManifest,
  modelRefs,
  modelRefsError,
  modelRefsLoaded,
  modelsError,
  modelsStatus,
  refreshCustomModelsFromVfs,
  xanimsError,
  xanimsStatus,
} from '../models/store';
import type { ModelEntry, XAnimIndexEntry } from '../models/types';
import { customModelIndexing, customXAnims } from '../../lib/customModels';
import { loadEffectsManifest } from '../effects/store';
import { matchesAnimQuery, parseAnimQuery } from './search';
import {
  rankCompatibleModels,
  type CompatibleModelMatch,
  type NoteEffectBinding,
} from './noteTriggers';

export type AnimSortKey = 'name' | 'notes-desc' | 'dur-desc' | 'dur-asc' | 'bones-desc';

const DEFAULT_ANIM = 'armed_walk_slow';

const [animSearchQuery, setAnimSearchQuery] = createSignal<string>('');
const [animLoopOnly, setAnimLoopOnly] = createSignal<boolean>(false);
const [animDeltaOnly, setAnimDeltaOnly] = createSignal<boolean>(false);
const [animHasNotesOnly, setAnimHasNotesOnly] = createSignal<boolean>(false);
const [animModsOnly, setAnimModsOnly] = createSignal<boolean>(false);
const [animSortBy, setAnimSortBy] = createSignal<AnimSortKey>('name');
const [selectedAnimId, setSelectedAnimIdSignal] = createSignal<string | null>(null);
const [selectedModelId, setSelectedModelId] = createSignal<string | null>(null);
/** Optional effect pre-filled when arriving from `/effects` ("Test on an animation"). */
const [prefillEffectId, setPrefillEffectId] = createSignal<string | null>(null);
const [noteBindingsByAnim, setNoteBindingsByAnim] = createSignal<
  Record<string, readonly NoteEffectBinding[]>
>({});

export {
  animDeltaOnly,
  animHasNotesOnly,
  animLoopOnly,
  animModsOnly,
  animSearchQuery,
  animSortBy,
  noteBindingsByAnim,
  prefillEffectId,
  selectedAnimId,
  selectedModelId,
  setAnimDeltaOnly,
  setAnimHasNotesOnly,
  setAnimLoopOnly,
  setAnimModsOnly,
  setAnimSearchQuery,
  setAnimSortBy,
  setPrefillEffectId,
  setSelectedModelId,
};

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export const animsById = createMemo<ReadonlyMap<string, XAnimIndexEntry>>(
  () => new Map(allXAnims().map((a) => [a.id.toLowerCase(), a])),
);

export const parsedAnimTerms = createMemo(() => parseAnimQuery(animSearchQuery()));

export const filteredAnims = createMemo<readonly XAnimIndexEntry[]>(() => {
  const items = allXAnims();
  const terms = parsedAnimTerms();
  const loopOnly = animLoopOnly();
  const deltaOnly = animDeltaOnly();
  const hasNotesOnly = animHasNotesOnly();
  const modsOnly = animModsOnly();
  const sort = animSortBy();

  const list = items.filter((it) => {
    if (loopOnly && !it.looping) return false;
    if (deltaOnly && !it.delta) return false;
    if (hasNotesOnly && it.notes.length === 0) return false;
    if (modsOnly && !it.isCustom) return false;
    if (terms.length > 0 && !matchesAnimQuery(it, terms)) return false;
    return true;
  });

  if (sort === 'name') {
    list.sort(
      (a, b) => Number(b.isCustom ?? 0) - Number(a.isCustom ?? 0) || compareAscii(a.id, b.id),
    );
  } else if (sort === 'notes-desc') {
    list.sort((a, b) => b.notes.length - a.notes.length || compareAscii(a.id, b.id));
  } else if (sort === 'dur-desc') {
    list.sort((a, b) => b.duration - a.duration || compareAscii(a.id, b.id));
  } else if (sort === 'dur-asc') {
    list.sort((a, b) => a.duration - b.duration || compareAscii(a.id, b.id));
  } else if (sort === 'bones-desc') {
    list.sort((a, b) => b.boneCount - a.boneCount || compareAscii(a.id, b.id));
  }
  return list;
});

/** Changes only when search, filters, or sort change (resets list scroll). */
export const animListKey = createMemo<string>(() =>
  JSON.stringify([
    animSearchQuery(),
    animLoopOnly(),
    animDeltaOnly(),
    animHasNotesOnly(),
    animModsOnly(),
    animSortBy(),
  ]),
);

export const activeAnim = createMemo<XAnimIndexEntry | null>(() => {
  const id = selectedAnimId();
  if (id) return animsById().get(id.toLowerCase()) ?? null;
  return animsById().get(DEFAULT_ANIM) ?? allXAnims()[0] ?? null;
});

export const compatibleModels = createMemo<readonly CompatibleModelMatch[]>(() => {
  const anim = activeAnim();
  if (!anim) return [];
  return rankCompatibleModels(anim, allModels(), modelRefs());
});

/** Null when the chosen model does not exist, or when none is chosen and none fits. */
export const activeModelEntry = createMemo<ModelEntry | null>(() => {
  const chosen = selectedModelId();
  if (chosen) {
    const low = chosen.toLowerCase();
    return allModels().find((m) => m.idLower === low) ?? null;
  }
  return compatibleModels()[0]?.model ?? null;
});

export const activeBindings = createMemo<readonly NoteEffectBinding[]>(() => {
  const anim = activeAnim();
  if (!anim) return [];
  return noteBindingsByAnim()[anim.id.toLowerCase()] ?? [];
});

export function setSelectedAnimId(id: string | null): void {
  const clean = id ? id.trim().replace(/^xanim\//i, '') : null;
  setSelectedAnimIdSignal(clean || null);
}

let bindingCounter = 1;

export function addNoteBinding(
  animId: string,
  noteName: string,
  tag: string,
  effectId: string,
): void {
  const key = animId.toLowerCase();
  const nextItem: NoteEffectBinding = {
    id: `b_${bindingCounter++}`,
    noteName,
    tag,
    effectId,
  };
  setNoteBindingsByAnim((prev) => ({
    ...prev,
    [key]: [...(prev[key] ?? []), nextItem],
  }));
}

export function removeNoteBinding(animId: string, bindingId: string): void {
  const key = animId.toLowerCase();
  setNoteBindingsByAnim((prev) => {
    const list = prev[key];
    if (!list) return prev;
    return {
      ...prev,
      [key]: list.filter((b) => b.id !== bindingId),
    };
  });
}

export function clearAllAnimFilters(): void {
  setAnimSearchQuery('');
  setAnimLoopOnly(false);
  setAnimDeltaOnly(false);
  setAnimHasNotesOnly(false);
  setAnimModsOnly(false);
}

export function animsLoadStatus(): 'loading' | 'ready' | 'error' {
  const xs = xanimsStatus();
  const ms = modelsStatus();
  if (xs === 'error' || ms === 'error' || modelRefsError()) return 'error';
  // Without the bones of the models the first one on stage could be a wrong one
  if (xs === 'ready' && ms === 'ready' && modelRefsLoaded()) return 'ready';
  return 'loading';
}

export function animsLoadError(): string {
  return xanimsError() ?? modelsError() ?? modelRefsError() ?? 'Manifest load failed';
}

export async function loadAnimsWorkspaceManifests(): Promise<void> {
  await Promise.all([
    loadXAnimsManifest(),
    loadModelsManifest(),
    ensureModelRefs(),
    loadEffectsManifest(),
  ]);
}

export async function refreshCustomAnimsFromVfs(revision: number): Promise<void> {
  await refreshCustomModelsFromVfs(revision);
  if (!customModelIndexing() && customXAnims().length === 0) setAnimModsOnly(false);
}

export function syncAnimsUrlFromLocation(): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  setAnimSearchQuery(params.get('q') ?? '');
  setAnimLoopOnly(params.get('loop') === '1');
  setAnimDeltaOnly(params.get('delta') === '1');
  setAnimHasNotesOnly(params.get('notes') === '1');
  setAnimModsOnly(params.get('mods') === '1');

  const sort = params.get('sort');
  if (sort === 'notes-desc' || sort === 'dur-desc' || sort === 'dur-asc' || sort === 'bones-desc') {
    setAnimSortBy(sort);
  } else {
    setAnimSortBy('name');
  }

  const anim = params.get('anim') ?? params.get('inspect') ?? params.get('view');
  const fx = params.get('fx');
  const open = selectedAnimId();
  if (fx && !anim && open) {
    // An effect sent from Effects goes on the animation that was open
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}?anim=${encodeURIComponent(open)}`,
    );
  } else {
    setSelectedAnimId(anim);
  }

  const model = params.get('model');
  setSelectedModelId(model ? model.trim().replace(/^xmodel\//i, '') : null);

  setPrefillEffectId(
    fx
      ? fx
          .trim()
          .replace(/^fx\//i, '')
          .replace(/\.efx$/i, '')
      : null,
  );
}

export interface AnimsUrlState {
  readonly q: string;
  readonly loop: boolean;
  readonly delta: boolean;
  readonly notes: boolean;
  readonly mods: boolean;
  readonly sort: AnimSortKey;
  readonly anim: string | null;
  readonly model: string | null;
}

export function writeAnimsUrlState(state: AnimsUrlState): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams();
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.loop) params.set('loop', '1');
  if (state.delta) params.set('delta', '1');
  if (state.notes) params.set('notes', '1');
  if (state.mods) params.set('mods', '1');
  if (state.sort !== 'name') params.set('sort', state.sort);
  if (state.anim) params.set('anim', state.anim);
  if (state.model) params.set('model', state.model);

  const search = params.toString();
  const next = `${window.location.pathname}${search ? `?${search}` : ''}`;
  if (window.location.pathname + window.location.search !== next) {
    window.history.replaceState(null, '', next);
  }
}
