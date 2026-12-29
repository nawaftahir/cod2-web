import { createSignal } from 'solid-js';
import type { SourcePlace } from './source';
import type { DvarValue, ItemBox, LogEntry, MenuStage } from './stageControl';
import type { ScriptCall } from './source';

export type InspectorTab = 'items' | 'dvars' | 'source' | 'checks' | 'links';

const MAX_LOG = 200;

const [stage, setStage] = createSignal<MenuStage | null>(null);
const [stageLoad, setStageLoad] = createSignal<{ isLoading: boolean; failed: readonly string[] }>({
  isLoading: true,
  failed: [],
});
const [boxes, setBoxes] = createSignal<readonly ItemBox[]>([]);
/** Set when the menu is not open any more: the menu on top now, '' for none. */
const [leftTo, setLeftTo] = createSignal<string | null>(null);
const [dvarValues, setDvarValues] = createSignal<ReadonlyMap<string, DvarValue>>(new Map());
const [log, setLog] = createSignal<readonly LogEntry[]>([]);
const [selectedItem, setSelectedItem] = createSignal<number | null>(null);
const [tab, setTab] = createSignal<InspectorTab>('items');
/** The file and line the source editor goes to. A new object each time, so the same line works again. */
const [sourceTarget, setSourceTarget] = createSignal<{ file: string; line: number } | null>(null);

export {
  boxes,
  dvarValues,
  leftTo,
  log,
  selectedItem,
  setBoxes,
  setDvarValues,
  setLeftTo,
  setSelectedItem,
  setStage,
  setStageLoad,
  setTab,
  sourceTarget,
  stage,
  stageLoad,
  tab,
};

let nextId = 0;

/** Newest first. The same script again only counts up. */
export function addLog(when: string, calls: readonly ScriptCall[]): void {
  if (calls.length === 0) return;
  setLog((prev) => {
    const last = prev[0];
    if (last && last.when === when && JSON.stringify(last.calls) === JSON.stringify(calls)) {
      return [{ ...last, count: last.count + 1 }, ...prev.slice(1)];
    }
    return [{ id: ++nextId, when, calls, count: 1 }, ...prev].slice(0, MAX_LOG);
  });
}

export function clearLog(): void {
  setLog([]);
}

export function showSource(place: Pick<SourcePlace, 'file' | 'line'>): void {
  setTab('source');
  setSourceTarget({ file: place.file, line: place.line });
}
