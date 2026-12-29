import { createMemo, createSignal } from 'solid-js';
import { efxPath, parseEfx, type Efx, type EfxElement } from '@cod2-web/formats';
import type { GameFileSystem } from '@cod2-web/vfs';
import { initGameFiles, vfsError } from '../../lib/sources';
import { RIGS } from './rigs';
import {
  addStarterEffect,
  deleteOwnEffect,
  isOwnStored,
  ownEffects,
  setOwnText,
  syncOwnEffects,
  type OwnEffect,
} from './ownEffects';
import { activeEffect, clearAllEffectFilters, setSelectedEffectId } from './store';
import type {
  EffectAim,
  EffectBackdrop,
  EffectEntry,
  EffectRigPreset,
  EffectTelemetry,
} from './types';

/** The file of the effect on stage, as it is in the game files. */
export type EffectSource =
  | { readonly state: 'loading' }
  | { readonly state: 'offline'; readonly error: string }
  | {
      readonly state: 'ready';
      readonly fs: GameFileSystem;
      readonly file: string;
      /** Null when the game files don't have it. */
      readonly text: string | null;
    };

const NO_TELEMETRY: EffectTelemetry = {
  fps: 0,
  particles: 0,
  emitters: 0,
  decals: 0,
  lights: 0,
  drawCalls: 0,
  playMs: 0,
  lengthMs: 0,
  seed: 0,
  byElement: new Map(),
};

export const [rig, setRigSignal] = createSignal<EffectRigPreset>('floor');
export const [aim, setAim] = createSignal<EffectAim>('up');
export const [backdrop, setBackdrop] = createSignal<EffectBackdrop>('night');
export const [showGrid, setShowGrid] = createSignal(true);
export const [showPlayer, setShowPlayer] = createSignal(false);
export const [showLights, setShowLights] = createSignal(false);
export const [showMarks, setShowMarks] = createSignal(true);

export const [playing, setPlaying] = createSignal(true);
export const [autoRepeat, setAutoRepeat] = createSignal(true);
export const [speed, setSpeed] = createSignal(1);
export const [seedLocked, setSeedLocked] = createSignal(false);

export const [stageLoading, setStageLoading] = createSignal(false);
export const [telemetry, setTelemetry] = createSignal<EffectTelemetry>(NO_TELEMETRY);
export const [engineLog, setEngineLog] = createSignal<readonly string[]>([]);

export function chooseRig(next: EffectRigPreset): void {
  setRigSignal(next);
  setAim(RIGS[next].defaultAim);
}

function suggestedRepeatMs(entry: EffectEntry | null): number {
  if (entry && entry.loopDelayMs > 0) return Math.max(100, entry.loopDelayMs);
  if (entry && entry.durMs > 0) return Math.min(8000, Math.max(500, entry.durMs + 250));
  return 2000;
}

const activeId = createMemo(() => activeEffect()?.idLower ?? null);

const suggestedRepeat = createMemo(() => suggestedRepeatMs(activeEffect()));

// Back to their first value with every new effect
export const [repeatMs, setRepeatMs] = createSignal<number>(() => {
  activeId();
  return suggestedRepeat();
});
export const [selectedElement, setSelectedElement] = createSignal<number>(() => {
  activeId();
  return 0;
});
export const [hiddenElements, setHiddenElements] = createSignal<ReadonlySet<number>>(() => {
  activeId();
  return new Set<number>();
});
export const [soloElement, setSoloElement] = createSignal<number | null>(() => {
  activeId();
  return null;
});

export function isElementShown(index: number): boolean {
  const solo = soloElement();
  return solo === null ? !hiddenElements().has(index) : solo === index;
}

export function toggleHidden(index: number): void {
  setHiddenElements((prev) => {
    const next = new Set(prev);
    if (!next.delete(index)) next.add(index);
    return next;
  });
}

export function toggleSolo(index: number): void {
  setSoloElement((prev) => (prev === index ? null : index));
}

export function showAllElements(): void {
  setHiddenElements(new Set<number>());
  setSoloElement(null);
}

export type InspectorTab = 'elements' | 'curves' | 'source' | 'refs' | 'log';
export const [inspectorTab, setInspectorTab] = createSignal<InspectorTab>('elements');

/** Changes only when an effect is added or deleted, not with each key typed. */
const ownBases = createMemo<ReadonlyMap<string, string>>(
  () => new Map([...ownEffects()].map(([path, { base }]) => [path, base])),
  { equals: (a, b) => a.size === b.size && [...b].every(([path, base]) => a.get(path) === base) },
);

/** The visitor's edited effects that parse. */
function playableEdits(effects: ReadonlyMap<string, OwnEffect>): [path: string, text: string][] {
  return [...effects]
    .filter(([path, { base, text }]) => text !== base && !parseEfx(text, path).failed)
    .map(([path, { text }]) => [path, text]);
}

const [effectSource, setEffectSource] = createSignal<EffectSource>({ state: 'loading' });
/** Text in the editor by path, kept while other effects are looked at. */
const [drafts, setDrafts] = createSignal<ReadonlyMap<string, string>>(new Map());
/** Edits the stage plays: the last ones that parse. */
const [appliedEdits, setAppliedEdits] = createSignal<ReadonlyMap<string, string>>(
  new Map(playableEdits(ownEffects())),
);
/** What the stage plays in place of files: the visitor's effects and the edits. */
export const stageEdits = createMemo<ReadonlyMap<string, string>>(() => {
  const bases = [...ownBases()];
  return bases.length > 0 ? new Map([...bases, ...appliedEdits()]) : appliedEdits();
});

export { effectSource };

let sourceLoad = 0;

export async function loadEffectSource(file: string): Promise<void> {
  const id = ++sourceLoad;
  setEffectSource({ state: 'loading' });
  let next: EffectSource;
  try {
    const fs = await initGameFiles();
    next = fs
      ? {
          state: 'ready',
          fs,
          file,
          text: ownEffects().get(efxPath(file))?.base ?? (await fs.tryReadText(file)) ?? null,
        }
      : { state: 'offline', error: vfsError() ?? 'No game files.' };
  } catch (err) {
    next = { state: 'offline', error: err instanceof Error ? err.message : String(err) };
  }
  if (id === sourceLoad) setEffectSource(next);
}

/** Path of the text in the editor, the key of its edits. Null until the file of a game effect is loaded. */
export const sourcePath = createMemo<string | null>(() => {
  const entry = activeEffect();
  if (entry?.isOwn) return entry.file;
  const source = effectSource();
  return source.state === 'ready' ? efxPath(source.file) : null;
});

export const originalText = createMemo<string>(() => {
  const base = ownBases().get(sourcePath() ?? '');
  if (base !== undefined) return base;
  const source = effectSource();
  return source.state === 'ready' ? (source.text ?? '') : '';
});

export const draftText = createMemo<string>(
  () =>
    ownEffects().get(sourcePath() ?? '')?.text ??
    drafts().get(sourcePath() ?? '') ??
    originalText(),
);

export const isEdited = createMemo<boolean>(() => draftText() !== originalText());

/** The draft as the game reads it, with the errors. */
export const draftEfx = createMemo<Efx | null>(() => {
  const path = sourcePath();
  return path && draftText() ? parseEfx(draftText(), path) : null;
});

/** The effect to inspect: the draft, or what the stage plays while the draft has an error. */
export const shownEfx = createMemo<Efx | null>(() => {
  const draft = draftEfx();
  const path = sourcePath();
  if (!draft?.failed || !path) return draft;
  return parseEfx(appliedEdits().get(path) ?? originalText(), path);
});

export const shownElements = createMemo<readonly EfxElement[]>(() => shownEfx()?.elements ?? []);

export const inspectedElement = createMemo<EfxElement | undefined>(
  () => shownElements()[selectedElement()] ?? shownElements()[0],
);

export const [autoApply, setAutoApply] = createSignal(true);
const APPLY_DELAY_MS = 250;
let applyTimer: ReturnType<typeof setTimeout> | undefined;

/** Puts the draft on stage. One with an error stays in the editor only. */
export function applyDraft(): void {
  const path = sourcePath();
  if (path) apply(path, draftText(), originalText());
}

function apply(path: string, text: string, original: string): void {
  clearTimeout(applyTimer);
  if (parseEfx(text, path).failed) return;
  setAppliedEdits((prev) => withEntry(prev, path, text === original ? null : text));
}

export function setDraft(typed: string): void {
  const path = sourcePath();
  if (!path) return;
  const original = originalText();
  // A text area gives plain line feeds, whatever the file has
  const text = original.includes('\r\n') ? typed.replace(/\r?\n/g, '\r\n') : typed;
  if (ownEffects().has(path)) setOwnText(path, text);
  else setDrafts((prev) => withEntry(prev, path, text === original ? null : text));
  clearTimeout(applyTimer);
  if (autoApply()) applyTimer = setTimeout(() => apply(path, text, original), APPLY_DELAY_MS);
}

export function discardDraft(): void {
  const path = sourcePath();
  if (!path) return;
  clearTimeout(applyTimer);
  if (ownEffects().has(path)) setOwnText(path, originalText());
  setDrafts((prev) => withEntry(prev, path, null));
  setAppliedEdits((prev) => withEntry(prev, path, null));
}

// Another tab changed the visitor's effects
window.addEventListener('storage', (e) => {
  const before = ownEffects();
  const stored = syncOwnEffects(e);
  if (!stored) return;
  clearTimeout(applyTimer);
  setAppliedEdits((prev) => {
    const others = [...prev].filter(([path]) => !before.has(path));
    return new Map([...others, ...playableEdits(stored)]);
  });
});

// Edits of game effects are not stored
window.addEventListener('beforeunload', (e) => {
  if (drafts().size > 0 || !isOwnStored()) e.preventDefault();
});

/** Shows an effect of the visitor with its source. */
export function openOwnEffect(id: string): void {
  clearAllEffectFilters();
  setSelectedEffectId(id);
  setInspectorTab('source');
}

export function createOwnEffect(): void {
  openOwnEffect(addStarterEffect());
}

/** Deletes the effect on stage when it is the visitor's. */
export function removeOwnEffect(): void {
  const path = sourcePath();
  if (!path || !ownEffects().has(path)) return;
  discardDraft();
  deleteOwnEffect(path);
  setSelectedEffectId(null);
}

/** The same map when nothing changes, so nothing loads again. */
function withEntry(
  map: ReadonlyMap<string, string>,
  key: string,
  value: string | null,
): ReadonlyMap<string, string> {
  if ((map.get(key) ?? null) === value) return map;
  const next = new Map(map);
  if (value === null) next.delete(key);
  else next.set(key, value);
  return next;
}
