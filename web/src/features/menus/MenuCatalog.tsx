import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { navigateTo } from '../../app/registry';
import { IconPlus, IconSearch } from '../../components/Icons';
import { BUTTON, FIELD, Segmented, Toggle } from '../effects/parts';
import {
  activeEntry,
  addNewMenu,
  allMenus,
  checksOnly,
  clearFilters,
  editedOnly,
  entryFindings,
  failedFiles,
  filteredMenus,
  folder,
  hasFilters,
  listKey,
  loadMenuFiles,
  menuAddress,
  modsOnly,
  query,
  setChecksOnly,
  setEditedOnly,
  setFolder,
  setModsOnly,
  setQuery,
  setSort,
  sort,
  type MenuEntry,
  type MenuFolder,
  type MenuSort,
} from './store';

const ROW_H = 46;
const OVERSCAN = 8;

const SORTS: readonly { readonly id: MenuSort; readonly label: string }[] = [
  { id: 'name', label: 'Sort: name' },
  { id: 'file', label: 'Sort: file' },
  { id: 'items-desc', label: 'Most items' },
  { id: 'dvars-desc', label: 'Most dvars' },
];

const FOLDERS: readonly { readonly id: MenuFolder; readonly label: string; title: string }[] = [
  { id: 'all', label: 'All', title: 'Every menu file' },
  { id: 'ui_mp', label: 'ui_mp', title: 'Menus of the multiplayer game' },
  { id: 'script', label: 'Script', title: 'Menus a server script opens: ui_mp/scriptmenus' },
  { id: 'ui', label: 'ui', title: 'Single player menus and the ones both games use' },
];

const SEARCH_HELP = [
  'team  file:scriptmenus  type:slider',
  'dvar:ui_allow  image:hud  text:exit',
  'opens:main  response:autoassign',
  'items>=50  dvars>=10',
  'A minus leaves out: -file:ui_mp',
].join('\n');

function bindSlashFocus(getInput: () => HTMLInputElement | undefined): () => void {
  const onKey = (e: KeyboardEvent) => {
    // The stage takes the keys itself
    if (e.key !== '/' || e.defaultPrevented) return;
    if (document.activeElement?.matches('input, textarea, select')) return;
    e.preventDefault();
    getInput()?.focus();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

function MenuRow(props: { entry: MenuEntry }) {
  const isActive = () => {
    const open = activeEntry();
    return open?.file.path === props.entry.file.path && open.index === props.entry.index;
  };
  const errors = createMemo(() => entryFindings(props.entry));
  return (
    <button
      type="button"
      aria-current={isActive() ? 'true' : undefined}
      title={`${props.entry.name} (${props.entry.file.path})`}
      onClick={() => navigateTo('menus', menuAddress(props.entry))}
      style={{ height: `${ROW_H}px` }}
      class="flex w-full flex-col justify-center border-b border-border px-3 text-left hover:bg-bg-2 aria-[current]:bg-bg-3"
    >
      <span class="flex w-full items-center gap-1.5">
        <span class="min-w-0 flex-1 truncate font-mono text-[12px] text-text-0">
          {props.entry.name}
        </span>
        <Show when={props.entry.isMod}>
          <span class="rounded bg-accent/20 px-1 font-mono text-[10px] text-accent">MOD</span>
        </Show>
        <Show when={props.entry.isEdited}>
          <span class="font-mono text-[10px] text-green">EDITED</span>
        </Show>
        <Show when={errors().length > 0}>
          <span
            class={`font-mono text-[10px] ${errors().some((f) => f.level === 'error') ? 'text-red' : 'text-accent'}`}
          >
            {errors().length}!
          </span>
        </Show>
      </span>
      <span class="tabular flex w-full items-center justify-between gap-2 text-[11px] text-text-2">
        <span class="truncate">{props.entry.file.path}</span>
        <span class="shrink-0">
          {props.entry.menu
            ? `${props.entry.facts.items} item${props.entry.facts.items === 1 ? '' : 's'}`
            : 'no menu'}
        </span>
      </span>
    </button>
  );
}

export function MenuCatalog() {
  const [showHelp, setShowHelp] = createSignal(false);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [viewportH, setViewportH] = createSignal(640);
  let searchEl: HTMLInputElement | undefined;
  let listEl: HTMLDivElement | undefined;

  onSettled(() => {
    const unbind = bindSlashFocus(() => searchEl);
    const ro = new ResizeObserver(() => setViewportH(listEl?.clientHeight || 640));
    if (listEl) ro.observe(listEl);
    return () => {
      unbind();
      ro.disconnect();
    };
  });

  createEffect(
    () => listKey(),
    () => {
      if (listEl) listEl.scrollTop = 0;
      setScrollTop(0);
    },
    { defer: true },
  );

  const visible = createMemo(() => {
    const items = filteredMenus();
    const start = Math.max(0, Math.floor(scrollTop() / ROW_H) - OVERSCAN);
    const end = Math.ceil((scrollTop() + viewportH()) / ROW_H) + OVERSCAN;
    return { height: items.length * ROW_H, top: start * ROW_H, rows: items.slice(start, end) };
  });
  const hasMods = createMemo(() => allMenus().some((e) => e.isMod));
  const hasEdits = createMemo(() => allMenus().some((e) => e.isEdited));

  return (
    <aside class="flex max-h-80 shrink-0 flex-col border-b border-border bg-bg-1 lg:max-h-none lg:w-76 lg:border-r lg:border-b-0">
      <div class="flex flex-col gap-1.5 border-b border-border p-3">
        <div class="relative flex items-center gap-1.5">
          <IconSearch class="pointer-events-none absolute left-2 text-text-2" />
          <input
            ref={(el) => {
              searchEl = el;
            }}
            type="search"
            placeholder="Search menus (/)"
            title="Search by name or file, dvar:, image:, text:, type:, items>=50"
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
            class={`${FIELD} flex-1 pl-7`}
          />
          <Toggle
            label="?"
            title="What you can type in the search"
            value={showHelp()}
            onChange={setShowHelp}
          />
          <button
            type="button"
            title="Make a new script menu. It is kept in this browser."
            onClick={addNewMenu}
            class={BUTTON}
          >
            <IconPlus />
            New
          </button>
        </div>

        <Show when={showHelp()}>
          <pre class="overflow-x-auto text-[11px] text-text-1">{SEARCH_HELP}</pre>
        </Show>

        <div class="flex flex-wrap items-center gap-1.5">
          <Segmented label="Folder" options={FOLDERS} value={folder()} onChange={setFolder} />
          <Toggle
            label="Checks"
            title="Only menus the checks found something in"
            value={checksOnly()}
            onChange={setChecksOnly}
          />
          <Show when={hasMods() || modsOnly()}>
            <Toggle
              label="Mods"
              title="Only menus from your loaded mod .iwd files"
              value={modsOnly()}
              onChange={setModsOnly}
            />
          </Show>
          <Show when={hasEdits() || editedOnly()}>
            <Toggle
              label="Edited"
              title="Only menus you made or changed, also through a file they include"
              value={editedOnly()}
              onChange={setEditedOnly}
            />
          </Show>
        </div>

        <div class="flex items-center gap-1.5 text-[11px] text-text-2">
          <span class="tabular flex-1">
            {filteredMenus().length} of {allMenus().length}
          </span>
          <Show when={hasFilters()}>
            <button
              type="button"
              title="Remove the search and all filters"
              onClick={clearFilters}
              class={BUTTON}
            >
              Clear
            </button>
          </Show>
          <select
            aria-label="Sort menus"
            title="Sort menus"
            value={sort()}
            onChange={(e) =>
              setSort(SORTS.find((s) => s.id === e.currentTarget.value)?.id ?? 'name')
            }
            class={FIELD}
          >
            <For each={SORTS}>{(s) => <option value={s.id}>{s.label}</option>}</For>
          </select>
        </div>
      </div>

      <Show when={failedFiles().length > 0}>
        <div
          role="alert"
          class="flex items-center gap-2 border-b border-border px-3 py-2 text-[11px] text-red"
        >
          <span class="min-w-0 flex-1 truncate" title={failedFiles().join('\n')}>
            {failedFiles().length} {failedFiles().length === 1 ? 'file' : 'files'} could not be
            loaded: {failedFiles()[0]}
          </span>
          <button
            type="button"
            title="Try loading the menu files again"
            onClick={() => void loadMenuFiles()}
            class={BUTTON}
          >
            Retry
          </button>
        </div>
      </Show>

      <div
        ref={(el) => {
          listEl = el;
        }}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        class="min-h-0 flex-1 overflow-y-auto"
      >
        <Show
          when={filteredMenus().length > 0}
          fallback={<p class="p-6 text-center text-[12px] text-text-2">No menus match.</p>}
        >
          <div class="relative w-full" style={{ height: `${visible().height}px` }}>
            <div
              class="absolute inset-x-0"
              style={{ transform: `translate3d(0, ${visible().top}px, 0)` }}
            >
              <For each={visible().rows} keyed={(e) => `${e.file.path} ${e.index}`}>
                {(entry) => <MenuRow entry={entry()} />}
              </For>
            </div>
          </div>
        </Show>
      </div>
    </aside>
  );
}
