import { For, Loading, Show, createEffect, createSignal, lazy, onSettled } from 'solid-js';
import { navigationRevision } from '../../app/registry';
import { IconSearch } from '../../components/Icons';
import { customTexIndexing, customTextures } from '../../lib/customTextures';
import { vfsRevision } from '../../lib/sources';
import {
  allTextures,
  alphaFilter,
  backdropMode,
  cardDensity,
  clearAllTextureFilters,
  cubeOnly,
  ensureTextureRefs,
  filteredTextures,
  inspectedId,
  inspectedTexture,
  loadTextureManifest,
  manifestError,
  manifestStatus,
  modsOnly,
  parsedSearchTerms,
  refreshCustomTexturesFromVfs,
  searchQuery,
  selectedFormat,
  selectedTheme,
  selectedType,
  setAlphaFilter,
  setBackdropMode,
  setCardDensity,
  setCubeOnly,
  setInspectedId,
  setModsOnly,
  setSearchQuery,
  setSelectedFormat,
  setSelectedTheme,
  setSelectedType,
  setSortBy,
  sortBy,
  syncTextureUrlFromLocation,
  textureFormats,
  textureThemes,
  textureTypes,
  themeCounts,
  typeCounts,
  writeTextureUrlState,
} from './store';
import { queryNeedsRefs } from './search';
import { TextureGrid } from './TextureGrid';
import type { AlphaFilter, SortKey } from './types';

const TextureInspector = lazy(() => import('./TextureInspector'));

function bindSearchFocusShortcut(focusSearch: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    const tag = document.activeElement?.tagName;
    if (
      e.key === '/' &&
      tag !== 'INPUT' &&
      tag !== 'TEXTAREA' &&
      tag !== 'SELECT' &&
      !inspectedId()
    ) {
      e.preventDefault();
      focusSearch();
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

function parseAlphaFilter(raw: string): AlphaFilter {
  if (raw === 'opaque' || raw === 'cutout' || raw === 'translucent' || raw === 'any-alpha') {
    return raw;
  }
  return 'all';
}

function parseSortKey(raw: string): SortKey {
  if (raw === 'pixels-desc' || raw === 'pixels-asc' || raw === 'refs-desc' || raw === 'format') {
    return raw;
  }
  return 'name';
}

function hasActiveTextureFilters(): boolean {
  return (
    searchQuery().trim() !== '' ||
    selectedType() >= 0 ||
    selectedTheme() >= 0 ||
    selectedFormat() >= 0 ||
    alphaFilter() !== 'all' ||
    cubeOnly() ||
    modsOnly()
  );
}

export function TexturesView() {
  const [showSyntax, setShowSyntax] = createSignal(false);
  let searchEl: HTMLInputElement | undefined;

  onSettled(() => {
    syncTextureUrlFromLocation();
    void loadTextureManifest();
    return bindSearchFocusShortcut(() => searchEl?.focus());
  });

  // Re-sync URL state on back/forward navigation
  createEffect(
    () => navigationRevision(),
    () => {
      syncTextureUrlFromLocation();
    },
    { defer: true },
  );

  // Re-index custom/mod textures whenever VFS changes (including across tab switches)
  createEffect(
    () => ({ status: manifestStatus(), rev: vfsRevision() }),
    ({ status, rev }) => {
      if (status === 'ready') void refreshCustomTexturesFromVfs(rev);
    },
  );

  createEffect(
    () => ({
      q: searchQuery(),
      type: selectedType(),
      theme: selectedTheme(),
      fmt: selectedFormat(),
      alpha: alphaFilter(),
      cube: cubeOnly(),
      mods: modsOnly(),
      sort: sortBy(),
      inspect: inspectedId(),
    }),
    (state) => {
      writeTextureUrlState(state);
    },
    { defer: true },
  );

  // Ensure reverse-refs sidecar loads immediately if user types a ref query token
  createEffect(
    () => queryNeedsRefs(parsedSearchTerms()),
    (needs) => {
      if (needs) void ensureTextureRefs();
    },
  );

  return (
    <div class="flex min-h-0 flex-1 flex-col bg-bg-0">
      <Show
        when={manifestStatus() === 'ready'}
        fallback={
          <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <Show
              when={manifestStatus() === 'error'}
              fallback={
                <>
                  <p class="text-[15px] font-medium text-text-0">Loading texture catalog...</p>
                  <p class="font-mono text-[12px] text-text-2">manifests/textures-grid.json</p>
                </>
              }
            >
              <p class="text-[15px] font-medium text-text-0">Failed to load texture catalog</p>
              <code class="text-[12px] text-red">{manifestError()}</code>
              <button
                type="button"
                onClick={() => void loadTextureManifest()}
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
                value={searchQuery()}
                onInput={(e) => {
                  setSearchQuery(e.currentTarget.value);
                }}
                placeholder="Search textures, materials, or maps..."
                class="h-8 min-w-0 flex-1 bg-transparent px-2 text-[13px] text-text-0 placeholder:text-text-2 focus:outline-none"
              />
              <div class="flex shrink-0 items-center gap-1.5">
                <Show
                  when={searchQuery().length > 0}
                  fallback={
                    <kbd class="hidden rounded border border-border bg-bg-1 px-1.5 py-0.5 font-mono text-[11px] leading-none text-text-2 sm:inline-block">
                      /
                    </kbd>
                  }
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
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
              value={String(selectedTheme())}
              onChange={(e) => {
                setSelectedTheme(Number.parseInt(e.currentTarget.value, 10));
              }}
              class="h-8 rounded border border-border bg-bg-2 px-2.5 text-[13px] text-text-0 transition-[border-color] duration-150 hover:border-border-strong"
            >
              <option value="-1">All themes</option>
              <For each={textureThemes()}>
                {(name, idx) => (
                  <Show when={idx() > 0}>
                    <option value={String(idx())}>
                      {name} ({themeCounts()[idx()] ?? 0})
                    </option>
                  </Show>
                )}
              </For>
            </select>

            <select
              aria-label="Filter by IWI format"
              value={String(selectedFormat())}
              onChange={(e) => {
                setSelectedFormat(Number.parseInt(e.currentTarget.value, 10));
              }}
              class="h-8 rounded border border-border bg-bg-2 px-2.5 text-[13px] text-text-0 transition-[border-color] duration-150 hover:border-border-strong"
            >
              <option value="-1">All formats</option>
              <For each={textureFormats()}>
                {(name, idx) => (
                  <Show when={idx() > 0}>
                    <option value={String(idx())}>{name}</option>
                  </Show>
                )}
              </For>
            </select>

            <select
              aria-label="Filter by alpha mode"
              value={alphaFilter()}
              onChange={(e) => {
                setAlphaFilter(parseAlphaFilter(e.currentTarget.value));
              }}
              class="h-8 rounded border border-border bg-bg-2 px-2.5 text-[13px] text-text-0 transition-[border-color] duration-150 hover:border-border-strong"
            >
              <option value="all">Alpha: Any</option>
              <option value="opaque">Opaque only</option>
              <option value="cutout">Cutout alpha</option>
              <option value="translucent">Translucent</option>
              <option value="any-alpha">Any alpha</option>
            </select>

            <select
              aria-label="Sort textures"
              value={sortBy()}
              onChange={(e) => {
                setSortBy(parseSortKey(e.currentTarget.value));
              }}
              class="h-8 rounded border border-border bg-bg-2 px-2.5 text-[13px] text-text-0 transition-[border-color] duration-150 hover:border-border-strong"
            >
              <option value="name">Sort: Name</option>
              <option value="pixels-desc">Sort: Largest</option>
              <option value="pixels-asc">Sort: Smallest</option>
              <option value="refs-desc">Sort: Most referenced</option>
              <option value="format">Sort: Format</option>
            </select>

            <Show when={customTexIndexing()}>
              <span class="text-[12px] text-accent">Indexing mod...</span>
            </Show>
          </div>

          <Show when={showSyntax()}>
            <div class="mt-2.5 rounded border border-border bg-bg-0 px-3 py-2 font-mono text-[12px] leading-relaxed text-text-1">
              <span class="text-text-0">Query syntax:</span> <code>w&gt;=512</code>{' '}
              <code>h=256</code> <code>mips&gt;=8</code> <code>type:normal</code>{' '}
              <code>theme:toujane</code> <code>fmt:dxt5</code>{' '}
              <code>alpha:cutout|blend|opaque</code> <code>cube:yes</code>{' '}
              <code>aspect:square|wide|tall</code> <code>flags:nomipmaps|nopicmip</code>{' '}
              <code>used:model|mat|fx|map|unused</code> <code>mat:brick</code>{' '}
              <code>map:mp_carentan</code> <code>fx:grenade</code> <code>-normal</code>
            </div>
          </Show>

          <div class="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
            <div
              class="flex flex-wrap items-center gap-1"
              role="tablist"
              aria-label="Texture types"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedType() === -1 ? 'true' : 'false'}
                onClick={() => {
                  setSelectedType(-1);
                }}
                class={`inline-flex h-7 items-center gap-1.5 rounded px-2 text-[12px] transition-[background-color,color] duration-150 ${
                  selectedType() === -1
                    ? 'bg-bg-3 font-medium text-text-0'
                    : 'text-text-1 hover:bg-bg-2 hover:text-text-0'
                }`}
              >
                <span>All</span>
                <span class="tabular text-text-2">{allTextures().length.toLocaleString()}</span>
              </button>

              <For each={textureTypes()}>
                {(name, idx) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedType() === idx() ? 'true' : 'false'}
                    onClick={() => {
                      setSelectedType((cur) => (cur === idx() ? -1 : idx()));
                    }}
                    class={`inline-flex h-7 items-center gap-1.5 rounded px-2 text-[12px] transition-[background-color,color] duration-150 ${
                      selectedType() === idx()
                        ? 'bg-bg-3 font-medium text-text-0'
                        : 'text-text-1 hover:bg-bg-2 hover:text-text-0'
                    }`}
                  >
                    <span>{name}</span>
                    <span class="tabular text-text-2">{typeCounts()[idx()] ?? 0}</span>
                  </button>
                )}
              </For>
            </div>

            <div class="flex flex-wrap items-center gap-2.5 text-[12px]">
              <label
                title="Only skies and reflections with six sides"
                class="inline-flex cursor-pointer items-center gap-1.5 text-text-1 select-none"
              >
                <input
                  type="checkbox"
                  checked={cubeOnly()}
                  onChange={(e) => {
                    setCubeOnly(e.currentTarget.checked);
                  }}
                  class="accent-accent"
                />
                <span>Cubemaps</span>
              </label>

              <Show when={customTextures().length > 0}>
                <label
                  title="Only textures from your mods"
                  class="inline-flex cursor-pointer items-center gap-1.5 text-accent select-none"
                >
                  <input
                    type="checkbox"
                    checked={modsOnly()}
                    onChange={(e) => {
                      setModsOnly(e.currentTarget.checked);
                    }}
                    class="accent-accent"
                  />
                  <span class="tabular">Custom ({customTextures().length})</span>
                </label>
              </Show>

              <div
                class="inline-flex overflow-hidden rounded border border-border bg-bg-0"
                role="group"
                aria-label="Card backdrop"
                title="Background behind transparent parts"
              >
                <For
                  each={
                    [
                      ['checker', 'Check'],
                      ['dark', 'Dark'],
                      ['mid', 'Mid'],
                      ['light', 'Light'],
                    ] as const
                  }
                >
                  {([mode, label]) => (
                    <button
                      type="button"
                      onClick={() => setBackdropMode(mode)}
                      class={`h-6 px-2 text-[12px] transition-[background-color,color] duration-150 ${
                        backdropMode() === mode
                          ? 'bg-bg-3 text-text-0'
                          : 'text-text-2 hover:text-text-0'
                      }`}
                    >
                      {label}
                    </button>
                  )}
                </For>
              </div>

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
                      onClick={() => setCardDensity(size)}
                      class={`h-6 px-2 text-[12px] transition-[background-color,color] duration-150 ${
                        cardDensity() === size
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
                {filteredTextures().length.toLocaleString()} /{' '}
                {allTextures().length.toLocaleString()}
              </span>

              <Show when={hasActiveTextureFilters()}>
                <button
                  type="button"
                  onClick={() => clearAllTextureFilters()}
                  class="text-accent transition-[color] duration-150 hover:text-accent-bright"
                >
                  Reset
                </button>
              </Show>
            </div>
          </div>
        </section>

        <Show
          when={filteredTextures().length > 0}
          fallback={
            <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p class="text-[15px] font-medium text-text-0">No textures match your filters</p>
              <button
                type="button"
                onClick={() => clearAllTextureFilters()}
                class="rounded border border-border-strong bg-bg-2 px-3 py-1.5 text-[13px] text-text-0 transition-[background-color] duration-150 hover:bg-bg-3"
              >
                Clear filters
              </button>
            </div>
          }
        >
          <TextureGrid
            items={filteredTextures()}
            density={cardDensity()}
            backdrop={backdropMode()}
            onSelect={(id) => setInspectedId(id)}
          />
        </Show>

        <Show when={inspectedTexture()}>
          {(entry) => (
            <Loading
              fallback={
                <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 text-[13px] text-text-1">
                  Loading inspector...
                </div>
              }
            >
              <TextureInspector
                entry={entry()}
                filteredList={filteredTextures()}
                backdrop={backdropMode()}
                onBackdropChange={(b) => setBackdropMode(b)}
                onSelectId={(id) => setInspectedId(id)}
              />
            </Loading>
          )}
        </Show>
      </Show>
    </div>
  );
}
