import { For, Show, createSignal, onSettled } from 'solid-js';
import { latin1 } from '@cod2-web/formats';
import { IconFolder, IconPlus, IconSearch } from '../../components/Icons';
import { customEffectIndexing, customEffects } from '../../lib/customEffects';
import { addOwnEffects } from './ownEffects';
import { BUTTON, FIELD, Toggle } from './parts';
import { createOwnEffect, openOwnEffect } from './stageStore';
import {
  activeEffect,
  allEffects,
  clearAllEffectFilters,
  effectCategories,
  effectCategoryCounts,
  effectElementTypes,
  effectLoopOnly,
  effectModsOnly,
  effectSearchQuery,
  effectSortBy,
  effectThemeCounts,
  effectThemes,
  filteredEffects,
  selectedEffectCategory,
  selectedEffectTheme,
  selectedElementBit,
  setEffectLoopOnly,
  setEffectModsOnly,
  setEffectSearchQuery,
  setEffectSortBy,
  setSelectedEffectCategory,
  setSelectedEffectId,
  setSelectedEffectTheme,
  setSelectedElementBit,
} from './store';
import type { EffectEntry, EffectSortKey } from './types';

const SORTS: readonly { readonly id: EffectSortKey; readonly label: string }[] = [
  { id: 'name', label: 'Sort: name' },
  { id: 'els-desc', label: 'Most elements' },
  { id: 'dur-desc', label: 'Longest' },
  { id: 'dur-asc', label: 'Shortest' },
];

const SEARCH_HELP = [
  'type:light  els>4  dur<500  loop:yes',
  'cat:explosions  theme:egypt  map:mp_toujane',
  'mat: tex: model: child: parent: src: mods:yes',
  'A minus leaves out: -smoke -type:decal',
];

function formatDuration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function hasFilters(): boolean {
  return (
    effectSearchQuery().trim() !== '' ||
    selectedEffectCategory() >= 0 ||
    selectedEffectTheme() >= 0 ||
    selectedElementBit() >= 0 ||
    effectLoopOnly() ||
    effectModsOnly()
  );
}

function isTyping(): boolean {
  return document.activeElement?.matches('input, textarea, select') ?? false;
}

async function openFiles(files: readonly File[]): Promise<void> {
  const opened = await Promise.all(
    files.map(async (f) => ({ name: f.name, text: latin1(new Uint8Array(await f.arrayBuffer())) })),
  );
  const [first] = addOwnEffects(opened);
  if (first) openOwnEffect(first);
}

function CatalogRow(props: { item: EffectEntry }) {
  return (
    <button
      type="button"
      aria-current={activeEffect() === props.item ? 'true' : undefined}
      title={`Play ${props.item.id}`}
      onClick={() => setSelectedEffectId(props.item.id)}
      class="flex w-full flex-col border-b border-border px-3 py-1.5 text-left hover:bg-bg-2 aria-[current]:bg-bg-3"
    >
      <span class="flex items-center gap-1.5">
        <span class="min-w-0 flex-1 truncate text-[12px] text-text-0">{props.item.pretty}</span>
        <Show when={props.item.isCustom}>
          <span class="rounded bg-accent/20 px-1 font-mono text-[10px] text-accent">
            {props.item.isOwn ? 'MINE' : 'MOD'}
          </span>
        </Show>
        <Show when={props.item.looping}>
          <span class="font-mono text-[10px] text-cyan">LOOP</span>
        </Show>
      </span>
      <span class="flex justify-between gap-2 font-mono text-[11px] text-text-2">
        <span class="truncate">{props.item.id}</span>
        <span class="tabular shrink-0">{formatDuration(props.item.durMs)}</span>
      </span>
    </button>
  );
}

export function EffectCatalog() {
  const [showHelp, setShowHelp] = createSignal(false);
  let search: HTMLInputElement | undefined;
  let fileInput: HTMLInputElement | undefined;

  onSettled(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || isTyping()) return;
      e.preventDefault();
      search?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <aside class="flex max-h-72 shrink-0 flex-col border-b border-border bg-bg-1 lg:max-h-none lg:w-72 lg:border-r lg:border-b-0">
      <div class="flex flex-col gap-1.5 border-b border-border p-3">
        <div class="relative flex items-center gap-1.5">
          <IconSearch class="pointer-events-none absolute left-2 text-text-2" />
          <input
            ref={(el) => {
              search = el;
            }}
            type="search"
            placeholder="Search effects (/)"
            title="Search by name, or type:light, els>4, map:mp_toujane"
            value={effectSearchQuery()}
            onInput={(e) => setEffectSearchQuery(e.currentTarget.value)}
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

        <div class="flex gap-1.5">
          <button
            type="button"
            onClick={() => createOwnEffect()}
            title="Write or paste your own effect and see what it does"
            class={`${BUTTON} flex-1 justify-center`}
          >
            <IconPlus />
            New effect
          </button>
          <button
            type="button"
            onClick={() => fileInput?.click()}
            title="Open .efx files from your computer"
            class={`${BUTTON} flex-1 justify-center`}
          >
            <IconFolder />
            Open .efx
          </button>
          <input
            ref={(el) => {
              fileInput = el;
            }}
            type="file"
            accept=".efx"
            multiple
            aria-label="Open .efx files"
            class="hidden"
            onChange={(e) => {
              const files = [...(e.currentTarget.files ?? [])];
              e.currentTarget.value = '';
              void openFiles(files);
            }}
          />
        </div>

        <div class="grid grid-cols-2 gap-1.5">
          <select
            aria-label="Category"
            title="Only effects of one folder"
            value={selectedEffectCategory()}
            onChange={(e) => setSelectedEffectCategory(Number(e.currentTarget.value))}
            class={FIELD}
          >
            <option value={-1}>All categories</option>
            <For each={effectCategories()}>
              {(name, i) => (
                <option value={i()}>
                  {name} ({effectCategoryCounts()[i()] ?? 0})
                </option>
              )}
            </For>
          </select>
          <select
            aria-label="Theme"
            title="Only effects of one theme"
            value={selectedEffectTheme()}
            onChange={(e) => setSelectedEffectTheme(Number(e.currentTarget.value))}
            class={FIELD}
          >
            <option value={-1}>All themes</option>
            <For each={effectThemes()}>
              {(name, i) => (
                <Show when={name}>
                  <option value={i()}>
                    {name} ({effectThemeCounts()[i()] ?? 0})
                  </option>
                </Show>
              )}
            </For>
          </select>
          <select
            aria-label="Element type"
            title="Only effects with this kind of element"
            value={selectedElementBit()}
            onChange={(e) => setSelectedElementBit(Number(e.currentTarget.value))}
            class={FIELD}
          >
            <option value={-1}>All elements</option>
            <For each={effectElementTypes()}>
              {(name, i) => <option value={i()}>{name}</option>}
            </For>
          </select>
          <select
            aria-label="Sort"
            title="Order of the list"
            value={effectSortBy()}
            onChange={(e) =>
              setEffectSortBy(SORTS.find((s) => s.id === e.currentTarget.value)?.id ?? 'name')
            }
            class={FIELD}
          >
            <For each={SORTS}>{(s) => <option value={s.id}>{s.label}</option>}</For>
          </select>
        </div>

        <div class="flex items-center gap-1.5 text-[11px] text-text-2">
          <span class="tabular flex-1">
            {customEffectIndexing()
              ? 'Reading mods...'
              : `${filteredEffects().length} of ${allEffects().length}`}
          </span>
          <Show when={hasFilters()}>
            <button
              type="button"
              title="Remove the search and all filters"
              onClick={() => clearAllEffectFilters()}
              class={BUTTON}
            >
              Clear
            </button>
          </Show>
          <Toggle
            label="Looping"
            title="Only effects that the stock maps keep looping, such as fires"
            value={effectLoopOnly()}
            onChange={setEffectLoopOnly}
          />
          <Show when={customEffects().length > 0}>
            <Toggle
              label={`Mods (${customEffects().length})`}
              title="Only effects from your mods and your own"
              value={effectModsOnly()}
              onChange={setEffectModsOnly}
            />
          </Show>
        </div>
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto">
        <For
          each={filteredEffects()}
          fallback={<p class="p-6 text-center text-[12px] text-text-2">No effects match.</p>}
        >
          {(item) => <CatalogRow item={item} />}
        </For>
      </div>
    </aside>
  );
}
