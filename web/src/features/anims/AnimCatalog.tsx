import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { IconSearch } from '../../components/Icons';
import { customModelIndexing, customXAnims } from '../../lib/customModels';
import { allXAnims } from '../models/store';
import type { XAnimIndexEntry } from '../models/types';
import { BUTTON, FIELD, Toggle } from '../effects/parts';
import {
  activeAnim,
  animDeltaOnly,
  animHasNotesOnly,
  animListKey,
  animLoopOnly,
  animModsOnly,
  animSearchQuery,
  animSortBy,
  clearAllAnimFilters,
  filteredAnims,
  setAnimDeltaOnly,
  setAnimHasNotesOnly,
  setAnimLoopOnly,
  setAnimModsOnly,
  setAnimSearchQuery,
  setAnimSortBy,
  setSelectedAnimId,
  setSelectedModelId,
  type AnimSortKey,
} from './store';

const ROW_H = 50;
const OVERSCAN = 8;

const SORTS: readonly { readonly id: AnimSortKey; readonly label: string }[] = [
  { id: 'name', label: 'Sort: name' },
  { id: 'notes-desc', label: 'Most notes' },
  { id: 'dur-desc', label: 'Longest' },
  { id: 'dur-asc', label: 'Shortest' },
  { id: 'bones-desc', label: 'Most bones' },
];

const SEARCH_HELP = [
  'note:fire  bone:tag_flash  notes:yes',
  'dur>=1.5  frames<=30  fps=24  bones>=60',
  'loop:yes  root:yes  mods:yes',
  'A minus leaves out: -death -loop:yes',
];

function isTyping(): boolean {
  return document.activeElement?.matches('input, textarea, select') ?? false;
}

function bindSlashFocus(getInput: () => HTMLInputElement | undefined): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== '/' || isTyping()) return;
    e.preventDefault();
    getInput()?.focus();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

function hasFilters(): boolean {
  return (
    animSearchQuery().trim() !== '' ||
    animLoopOnly() ||
    animDeltaOnly() ||
    animHasNotesOnly() ||
    animModsOnly()
  );
}

function AnimRow(props: { item: XAnimIndexEntry }) {
  const noteSummary = () => {
    const names = [...new Set(props.item.notes.map((n) => n.name))];
    return names.slice(0, 3).join(', ');
  };

  return (
    <button
      type="button"
      aria-current={activeAnim() === props.item ? 'true' : undefined}
      title={`${props.item.id} (${props.item.frames}f @ ${props.item.fps}fps, ${props.item.boneCount} bones)`}
      onClick={() => {
        setSelectedModelId(null);
        setSelectedAnimId(props.item.id);
      }}
      style={{ height: `${ROW_H}px` }}
      class="flex w-full flex-col justify-center border-b border-border px-3 text-left hover:bg-bg-2 aria-[current]:bg-bg-3"
    >
      <span class="flex items-center gap-1.5">
        <span class="min-w-0 flex-1 truncate font-mono text-[12px] text-text-0">
          {props.item.id}
        </span>
        <Show when={props.item.isCustom}>
          <span class="rounded bg-accent/20 px-1 font-mono text-[10px] text-accent">MOD</span>
        </Show>
        <Show when={props.item.notes.length > 0}>
          <span class="font-mono text-[10px] text-cyan">{props.item.notes.length}N</span>
        </Show>
        <Show when={props.item.looping}>
          <span class="font-mono text-[10px] text-green">LOOP</span>
        </Show>
        <Show when={props.item.delta}>
          <span class="font-mono text-[10px] text-text-1">ROOT</span>
        </Show>
      </span>
      <span class="tabular flex items-center justify-between gap-2 text-[11px] text-text-2">
        <span class="truncate">
          {props.item.notes.length > 0
            ? noteSummary()
            : `${props.item.boneCount} bones · ${props.item.frames}f @ ${props.item.fps}fps`}
        </span>
        <span class="shrink-0 font-mono">{props.item.duration.toFixed(2)}s</span>
      </span>
    </button>
  );
}

export function AnimCatalog() {
  const [showHelp, setShowHelp] = createSignal(false);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [viewportH, setViewportH] = createSignal(640);
  let searchEl: HTMLInputElement | undefined;
  let listEl: HTMLDivElement | undefined;
  let rafId = 0;

  onSettled(() => {
    const unbind = bindSlashFocus(() => searchEl);
    const el = listEl;
    if (!el) return unbind;
    const measure = () => setViewportH(el.clientHeight || 640);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      unbind();
      ro.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  });

  createEffect(
    () => animListKey(),
    () => {
      if (listEl) listEl.scrollTop = 0;
      setScrollTop(0);
    },
    { defer: true },
  );

  const visibleSlice = createMemo(() => {
    const items = filteredAnims();
    const start = Math.max(0, Math.floor(scrollTop() / ROW_H) - OVERSCAN);
    const end = Math.min(items.length, Math.ceil((scrollTop() + viewportH()) / ROW_H) + OVERSCAN);
    return {
      totalH: items.length * ROW_H,
      offsetY: start * ROW_H,
      slice: items.slice(start, end),
    };
  });

  const onScroll = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (listEl) setScrollTop(listEl.scrollTop);
    });
  };

  return (
    <aside class="flex max-h-72 shrink-0 flex-col border-b border-border bg-bg-1 lg:max-h-none lg:w-76 lg:border-r lg:border-b-0">
      <div class="flex flex-col gap-1.5 border-b border-border p-3">
        <div class="relative flex items-center gap-1.5">
          <IconSearch class="pointer-events-none absolute left-2 text-text-2" />
          <input
            ref={(el) => {
              searchEl = el;
            }}
            type="search"
            placeholder="Search animations (/)"
            title="Search by name, note:fire, bone:tag_flash, dur>=1, loop:yes"
            value={animSearchQuery()}
            onInput={(e) => setAnimSearchQuery(e.currentTarget.value)}
            class={`${FIELD} flex-1 pl-7`}
          />
          <Toggle
            label="?"
            title="What you can type in the search"
            value={showHelp()}
            onChange={setShowHelp}
          />
        </div>

        <Show when={showHelp()}>
          <pre class="overflow-x-auto text-[11px] text-text-1">{SEARCH_HELP.join('\n')}</pre>
        </Show>

        <div class="flex flex-wrap items-center gap-1.5">
          <Toggle
            label="Notes"
            title="Only animations that contain named notetracks"
            value={animHasNotesOnly()}
            onChange={setAnimHasNotesOnly}
          />
          <Toggle
            label="Loop"
            title="Only looping animations"
            value={animLoopOnly()}
            onChange={setAnimLoopOnly}
          />
          <Toggle
            label="Root"
            title="Only animations with root motion (delta)"
            value={animDeltaOnly()}
            onChange={setAnimDeltaOnly}
          />
          <Show when={customXAnims().length > 0}>
            <Toggle
              label={`Mods (${customXAnims().length})`}
              title="Only animations from your loaded mod .iwd files"
              value={animModsOnly()}
              onChange={setAnimModsOnly}
            />
          </Show>
        </div>

        <div class="flex items-center gap-1.5 text-[11px] text-text-2">
          <span class="tabular flex-1">
            {customModelIndexing()
              ? 'Reading mods...'
              : `${filteredAnims().length} of ${allXAnims().length}`}
          </span>
          <Show when={hasFilters()}>
            <button
              type="button"
              title="Remove the search and all filters"
              onClick={() => clearAllAnimFilters()}
              class={BUTTON}
            >
              Clear
            </button>
          </Show>
          <select
            aria-label="Sort animations"
            title="Sort animations"
            value={animSortBy()}
            onChange={(e) =>
              setAnimSortBy(SORTS.find((s) => s.id === e.currentTarget.value)?.id ?? 'name')
            }
            class={FIELD}
          >
            <For each={SORTS}>{(s) => <option value={s.id}>{s.label}</option>}</For>
          </select>
        </div>
      </div>

      <div
        ref={(el) => {
          listEl = el;
        }}
        onScroll={onScroll}
        class="min-h-0 flex-1 overflow-y-auto"
      >
        <Show
          when={filteredAnims().length > 0}
          fallback={<p class="p-6 text-center text-[12px] text-text-2">No animations match.</p>}
        >
          <div class="relative w-full" style={{ height: `${visibleSlice().totalH}px` }}>
            <div
              class="absolute inset-x-0"
              style={{ transform: `translate3d(0, ${visibleSlice().offsetY}px, 0)` }}
            >
              <For each={visibleSlice().slice}>{(item) => <AnimRow item={item} />}</For>
            </div>
          </div>
        </Show>
      </div>
    </aside>
  );
}
