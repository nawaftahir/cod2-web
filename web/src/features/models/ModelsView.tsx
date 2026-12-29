import { For, Loading, Show, createEffect, createSignal, lazy, onSettled } from 'solid-js';
import { navigationRevision } from '../../app/registry';
import { IconSearch } from '../../components/Icons';
import { customModelIndexing, customModels } from '../../lib/customModels';
import { vfsRevision } from '../../lib/sources';
import { ModelGrid } from './ModelGrid';
import { modelQueryNeedsRefs } from './search';
import {
  allModels,
  categoryCounts,
  clearAllModelFilters,
  ensureModelRefs,
  filteredModels,
  inspectedModel,
  inspectedModelId,
  loadModelsManifest,
  modelCardDensity,
  modelCategories,
  modelModsOnly,
  modelSearchQuery,
  modelSortBy,
  modelThemeCounts,
  modelThemes,
  modelsError,
  modelsStatus,
  parsedModelTerms,
  refreshCustomModelsFromVfs,
  rigFilter,
  selectedCategory,
  selectedModelTheme,
  setInspectedModelId,
  setModelCardDensity,
  setModelModsOnly,
  setModelSearchQuery,
  setModelSortBy,
  setRigFilter,
  setSelectedCategory,
  setSelectedModelTheme,
  syncModelUrlFromLocation,
  writeModelUrlState,
} from './store';
import type { ModelSortKey, RigFilter } from './types';

const ModelStudio = lazy(() => import('./ModelStudio'));

function bindModelSearchKey(focus: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    const tag = document.activeElement?.tagName;
    if (
      e.key === '/' &&
      tag !== 'INPUT' &&
      tag !== 'TEXTAREA' &&
      tag !== 'SELECT' &&
      !inspectedModelId()
    ) {
      e.preventDefault();
      focus();
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

function parseRigFilter(raw: string): RigFilter {
  if (raw === 'skinned' || raw === 'rigid' || raw === 'tags' || raw === 'coll') return raw;
  return 'all';
}

function parseModelSort(raw: string): ModelSortKey {
  if (
    raw === 'tris-desc' ||
    raw === 'tris-asc' ||
    raw === 'bones-desc' ||
    raw === 'lods-desc' ||
    raw === 'size-desc'
  ) {
    return raw;
  }
  return 'name';
}

function hasActiveModelFilters(): boolean {
  return (
    modelSearchQuery().trim() !== '' ||
    selectedCategory() >= 0 ||
    selectedModelTheme() >= 0 ||
    rigFilter() !== 'all' ||
    modelModsOnly()
  );
}

export default function ModelsView() {
  const [showSyntax, setShowSyntax] = createSignal(false);
  let searchEl: HTMLInputElement | undefined;

  onSettled(() => {
    syncModelUrlFromLocation();
    void loadModelsManifest();
    return bindModelSearchKey(() => searchEl?.focus());
  });

  createEffect(
    () => navigationRevision(),
    () => {
      syncModelUrlFromLocation();
    },
    { defer: true },
  );

  createEffect(
    () => ({ status: modelsStatus(), rev: vfsRevision() }),
    ({ status, rev }) => {
      if (status === 'ready') void refreshCustomModelsFromVfs(rev);
    },
  );

  createEffect(
    () => ({
      q: modelSearchQuery(),
      cat: selectedCategory(),
      theme: selectedModelTheme(),
      rig: rigFilter(),
      mods: modelModsOnly(),
      sort: modelSortBy(),
      inspect: inspectedModelId(),
    }),
    (state) => {
      writeModelUrlState(state);
    },
    { defer: true },
  );

  createEffect(
    () => modelQueryNeedsRefs(parsedModelTerms()),
    (needs) => {
      if (needs) void ensureModelRefs();
    },
  );

  return (
    <div class="flex min-h-0 flex-1 flex-col bg-bg-0">
      <Show
        when={modelsStatus() === 'ready'}
        fallback={
          <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <Show
              when={modelsStatus() === 'error'}
              fallback={
                <>
                  <p class="text-[15px] font-medium text-text-0">Loading XModel catalog...</p>
                  <p class="font-mono text-[12px] text-text-2">manifests/models-grid.json</p>
                </>
              }
            >
              <p class="text-[15px] font-medium text-text-0">Failed to load model catalog</p>
              <code class="text-[12px] text-red">{modelsError()}</code>
              <button
                type="button"
                onClick={() => void loadModelsManifest()}
                class="rounded bg-accent px-3.5 py-2 text-[13px] font-medium text-bg-0 transition-[background-color] duration-150 hover:bg-accent-bright"
              >
                Retry
              </button>
            </Show>
          </div>
        }
      >
        <section class="shrink-0 border-b border-border bg-bg-1 px-4 py-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <div class="relative flex min-w-60 flex-1 items-center rounded border border-border bg-bg-0 px-2.5 focus-within:border-accent">
              <IconSearch class="shrink-0 text-text-2" />
              <input
                ref={(el) => {
                  searchEl = el;
                }}
                type="text"
                value={modelSearchQuery()}
                onInput={(e) => {
                  setModelSearchQuery(e.currentTarget.value);
                }}
                placeholder="Search models, bones, tags, or maps..."
                class="h-8 min-w-0 flex-1 bg-transparent px-2 text-[13px] text-text-0 placeholder:text-text-2 focus:outline-none"
              />
              <div class="flex shrink-0 items-center gap-1.5">
                <Show
                  when={modelSearchQuery().length > 0}
                  fallback={
                    <kbd class="hidden rounded border border-border bg-bg-1 px-1.5 py-0.5 font-mono text-[11px] leading-none text-text-2 sm:inline-block">
                      /
                    </kbd>
                  }
                >
                  <button
                    type="button"
                    onClick={() => {
                      setModelSearchQuery('');
                    }}
                    class="px-1 text-[12px] text-text-2 transition-[color] duration-150 hover:text-text-0"
                  >
                    Clear
                  </button>
                </Show>
                <span class="h-3.5 w-px bg-border" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => setShowSyntax((s) => !s)}
                  title="Search filters and syntax"
                  class={`inline-flex h-6 w-6 items-center justify-center rounded text-[12px] font-medium transition-[background-color,color] duration-150 ${
                    showSyntax()
                      ? 'bg-accent/15 text-accent'
                      : 'text-text-2 hover:bg-bg-2 hover:text-text-0'
                  }`}
                >
                  ?
                </button>
              </div>
            </div>

            <select
              aria-label="Filter by campaign theme"
              value={String(selectedModelTheme())}
              onChange={(e) => {
                setSelectedModelTheme(Number.parseInt(e.currentTarget.value, 10));
              }}
              class="h-8 rounded border border-border bg-bg-2 px-2.5 text-[13px] text-text-0 transition-[border-color] duration-150 hover:border-border-strong"
            >
              <option value="-1">All themes</option>
              <For each={modelThemes()}>
                {(name, idx) => (
                  <Show when={idx() > 0}>
                    <option value={String(idx())}>
                      {name} ({modelThemeCounts()[idx()] ?? 0})
                    </option>
                  </Show>
                )}
              </For>
            </select>

            <select
              aria-label="Filter by rig type"
              value={rigFilter()}
              onChange={(e) => {
                setRigFilter(parseRigFilter(e.currentTarget.value));
              }}
              class="h-8 rounded border border-border bg-bg-2 px-2.5 text-[13px] text-text-0 transition-[border-color] duration-150 hover:border-border-strong"
            >
              <option value="all">Rig: Any</option>
              <option value="skinned">Skinned only</option>
              <option value="rigid">Rigid only</option>
              <option value="tags">Has tags (tag_*)</option>
              <option value="coll">Has collision</option>
            </select>

            <select
              aria-label="Sort models"
              value={modelSortBy()}
              onChange={(e) => {
                setModelSortBy(parseModelSort(e.currentTarget.value));
              }}
              class="h-8 rounded border border-border bg-bg-2 px-2.5 text-[13px] text-text-0 transition-[border-color] duration-150 hover:border-border-strong"
            >
              <option value="name">Sort: Name</option>
              <option value="tris-desc">Sort: Most tris</option>
              <option value="tris-asc">Sort: Fewest tris</option>
              <option value="bones-desc">Sort: Most bones</option>
              <option value="lods-desc">Sort: Most LODs</option>
              <option value="size-desc">Sort: Largest size</option>
            </select>

            <Show when={customModelIndexing()}>
              <span class="text-[12px] text-accent">Indexing mod...</span>
            </Show>
          </div>

          <Show when={showSyntax()}>
            <div class="mt-2.5 rounded border border-border bg-bg-0 px-3 py-2 font-mono text-[12px] leading-relaxed text-text-1">
              <span class="text-text-0">Query syntax:</span> <code>cat:vehicles</code>{' '}
              <code>theme:normandy</code> <code>tris&gt;=2000</code> <code>lods&gt;=3</code>{' '}
              <code>bones&gt;=20</code> <code>size&gt;=128</code> <code>rig:skinned|rigid</code>{' '}
              <code>tag:tag_flash</code> <code>coll:yes</code> <code>mat:sherman</code>{' '}
              <code>tex:kar98</code> <code>map:mp_carentan</code> <code>fx:duhoc</code>{' '}
              <code>-cat:props</code>
            </div>
          </Show>

          <div class="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
            <div
              class="flex flex-wrap items-center gap-1"
              role="tablist"
              aria-label="Model categories"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedCategory() === -1 ? 'true' : 'false'}
                onClick={() => {
                  setSelectedCategory(-1);
                }}
                class={`inline-flex h-7 items-center gap-1.5 rounded px-2 text-[12px] transition-[background-color,color] duration-150 ${
                  selectedCategory() === -1
                    ? 'bg-bg-3 font-medium text-text-0'
                    : 'text-text-1 hover:bg-bg-2 hover:text-text-0'
                }`}
              >
                <span>All</span>
                <span class="tabular text-text-2">{allModels().length.toLocaleString()}</span>
              </button>

              <For each={modelCategories()}>
                {(name, idx) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedCategory() === idx() ? 'true' : 'false'}
                    onClick={() => {
                      setSelectedCategory((cur) => (cur === idx() ? -1 : idx()));
                    }}
                    class={`inline-flex h-7 items-center gap-1.5 rounded px-2 text-[12px] transition-[background-color,color] duration-150 ${
                      selectedCategory() === idx()
                        ? 'bg-bg-3 font-medium text-text-0'
                        : 'text-text-1 hover:bg-bg-2 hover:text-text-0'
                    }`}
                  >
                    <span>{name}</span>
                    <span class="tabular text-text-2">{categoryCounts()[idx()] ?? 0}</span>
                  </button>
                )}
              </For>
            </div>

            <div class="flex flex-wrap items-center gap-2.5 text-[12px]">
              <Show when={customModels().length > 0}>
                <label
                  title="Only models from your mods"
                  class="inline-flex cursor-pointer items-center gap-1.5 text-accent select-none"
                >
                  <input
                    type="checkbox"
                    checked={modelModsOnly()}
                    onChange={(e) => {
                      setModelModsOnly(e.currentTarget.checked);
                    }}
                    class="accent-accent"
                  />
                  <span class="tabular">Custom ({customModels().length})</span>
                </label>
              </Show>

              <div
                class="inline-flex overflow-hidden rounded border border-border bg-bg-0"
                role="group"
                aria-label="Grid density"
                title="Card size"
              >
                <For
                  each={
                    [
                      ['sm', 'S'],
                      ['md', 'M'],
                      ['lg', 'L'],
                    ] as const
                  }
                >
                  {([size, label]) => (
                    <button
                      type="button"
                      onClick={() => setModelCardDensity(size)}
                      class={`h-6 px-2 text-[12px] transition-[background-color,color] duration-150 ${
                        modelCardDensity() === size
                          ? 'bg-bg-3 text-text-0'
                          : 'text-text-2 hover:text-text-0'
                      }`}
                    >
                      {label}
                    </button>
                  )}
                </For>
              </div>

              <span class="tabular text-text-2">
                {filteredModels().length.toLocaleString()} / {allModels().length.toLocaleString()}
              </span>

              <Show when={hasActiveModelFilters()}>
                <button
                  type="button"
                  onClick={() => clearAllModelFilters()}
                  class="text-accent transition-[color] duration-150 hover:text-accent-bright"
                >
                  Reset
                </button>
              </Show>
            </div>
          </div>
        </section>

        <Show
          when={filteredModels().length > 0}
          fallback={
            <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p class="text-[15px] font-medium text-text-0">No models match your filters</p>
              <button
                type="button"
                onClick={() => clearAllModelFilters()}
                class="rounded border border-border-strong bg-bg-2 px-3 py-1.5 text-[13px] text-text-0 transition-[background-color] duration-150 hover:bg-bg-3"
              >
                Clear filters
              </button>
            </div>
          }
        >
          <ModelGrid
            items={filteredModels()}
            density={modelCardDensity()}
            onSelect={(id) => setInspectedModelId(id)}
          />
        </Show>

        <Show when={inspectedModel()}>
          {(entry) => (
            <Loading
              fallback={
                <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 text-[13px] text-text-1">
                  Loading 3D Studio...
                </div>
              }
            >
              <ModelStudio
                entry={entry()}
                filteredList={filteredModels()}
                onSelectId={(id) => setInspectedModelId(id)}
              />
            </Loading>
          )}
        </Show>
      </Show>
    </div>
  );
}
