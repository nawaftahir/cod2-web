import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { SND_CHANNELS } from '@cod2-web/sound';
import { IconSearch } from '../../components/Icons';
import { BUTTON, FIELD, Segmented, Toggle } from '../effects/parts';
import type { AliasEntry, SoundFile } from './soundIndex';
import {
  SOUND_SORTS,
  activeAlias,
  activeFile,
  channelFilter,
  clearSoundFilters,
  filteredAliases,
  filteredFiles,
  folderFilter,
  gameFilter,
  hasSoundFilters,
  loopOnly,
  modsOnly,
  setChannelFilter,
  setFolderFilter,
  setGameFilter,
  setLoopOnly,
  setModsOnly,
  setSoundQuery,
  setSoundSort,
  setUnusedOnly,
  soundIndex,
  soundListKey,
  soundQuery,
  soundSort,
  soundTab,
  switchSoundTab,
  unusedOnly,
} from './store';

const ROW_H = 50;
const OVERSCAN = 8;

const SEARCH_HELP = {
  aliases: [
    'file:m1garand  name:weap  in:iw_code',
    'map:mp_toujane  channel:voice',
    'type:streamed  curve:weapon1  loop:yes',
    'files>=5  dist>=5000  second:shell',
    'missing:yes  mods:yes',
    'A minus leaves out: -voice -loop:yes',
  ],
  files: [
    'alias:grenade  used:no  mods:yes',
    'size>=500 (KB)  .mp3',
    'A minus leaves out: -voiceovers',
  ],
};

export type SoundItem = AliasEntry | SoundFile;

const isAlias = (item: SoundItem): item is AliasEntry => 'rows' in item;

export const soundItems = (): readonly SoundItem[] =>
  soundTab() === 'aliases' ? filteredAliases() : filteredFiles();

export const activeItem = (): SoundItem | null => activeAlias() ?? activeFile();

export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function games(alias: AliasEntry): string {
  if (alias.mp) return alias.sp ? 'MP SP' : 'MP';
  if (alias.sp) return 'SP';
  return alias.rows.some((r) => r.maps.has('menu')) ? 'MENU' : 'NO MAP';
}

function SoundRow(props: { item: SoundItem; onPick: (item: SoundItem) => void }) {
  const alias = () => (isAlias(props.item) ? props.item : null);
  const title = () => (isAlias(props.item) ? props.item.name : props.item.path);
  const summary = () => {
    const item = props.item;
    if (!isAlias(item)) {
      return item.users.length
        ? `used by ${count(item.users.length, 'alias', 'aliases')}`
        : 'not used';
    }
    return item.files.length === 1 ? item.files[0] : count(item.files.length, 'file');
  };
  const detail = () =>
    isAlias(props.item) ? props.item.channels.join(', ') : formatSize(props.item.size);

  return (
    <button
      type="button"
      aria-current={activeItem() === props.item ? 'true' : undefined}
      title={title()}
      onClick={() => props.onPick(props.item)}
      style={{ height: `${ROW_H}px` }}
      class="flex w-full flex-col justify-center border-b border-border px-3 text-left hover:bg-bg-2 aria-[current]:bg-bg-3"
    >
      <span class="flex items-center gap-1.5">
        <span class="min-w-0 flex-1 truncate font-mono text-[12px] text-text-0">{title()}</span>
        <Show when={props.item.isCustom}>
          <span class="rounded bg-accent/20 px-1 font-mono text-[10px] text-accent">MOD</span>
        </Show>
        <Show when={alias()?.missing.length}>
          <span class="font-mono text-[10px] text-red">MISSING</span>
        </Show>
        <Show when={alias()?.loop}>
          <span class="font-mono text-[10px] text-green">LOOP</span>
        </Show>
        <Show when={alias()}>
          {(a) => <span class="font-mono text-[10px] text-cyan">{games(a())}</span>}
        </Show>
      </span>
      <span class="tabular flex items-center justify-between gap-2 text-[11px] text-text-2">
        <span class="truncate">{summary()}</span>
        <span class="shrink-0">{detail()}</span>
      </span>
    </button>
  );
}

export function SoundCatalog(props: {
  autoplay: boolean;
  onAutoplay: (on: boolean) => void;
  onPick: (item: SoundItem) => void;
}) {
  const [showHelp, setShowHelp] = createSignal(false);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [viewportH, setViewportH] = createSignal(640);
  let searchEl: HTMLInputElement | undefined;
  let listEl: HTMLDivElement | undefined;
  let rafId = 0;

  const showActive = () => {
    const item = activeItem();
    const at = item && listEl ? soundItems().indexOf(item) : -1;
    if (!listEl || at < 0) return;
    const top = at * ROW_H;
    if (top < listEl.scrollTop) listEl.scrollTop = top;
    else if (top + ROW_H > listEl.scrollTop + listEl.clientHeight) {
      listEl.scrollTop = top + ROW_H - listEl.clientHeight;
    }
  };

  onSettled(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || document.activeElement?.matches('input, textarea, select')) return;
      e.preventDefault();
      searchEl?.focus();
    };
    window.addEventListener('keydown', onKey);
    const el = listEl;
    const measure = () => setViewportH(el?.clientHeight || 640);
    measure();
    const ro = new ResizeObserver(measure);
    if (el) ro.observe(el);
    showActive();
    return () => {
      window.removeEventListener('keydown', onKey);
      ro.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  });

  createEffect(
    () => soundListKey(),
    () => {
      if (listEl) listEl.scrollTop = 0;
      setScrollTop(0);
    },
    { defer: true },
  );

  createEffect(
    () => activeItem(),
    () => showActive(),
    { defer: true },
  );

  const visible = createMemo(() => {
    const items = soundItems();
    const start = Math.max(0, Math.floor(scrollTop() / ROW_H) - OVERSCAN);
    const end = Math.min(items.length, Math.ceil((scrollTop() + viewportH()) / ROW_H) + OVERSCAN);
    return { height: items.length * ROW_H, top: start * ROW_H, items: items.slice(start, end) };
  });

  const onScroll = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (listEl) setScrollTop(listEl.scrollTop);
    });
  };

  const total = () =>
    (soundTab() === 'aliases' ? soundIndex()?.aliases : soundIndex()?.files)?.length ?? 0;
  const hasMods = () =>
    soundIndex()?.aliases.some((a) => a.isCustom) || soundIndex()?.files.some((f) => f.isCustom);

  return (
    <aside class="flex max-h-80 shrink-0 flex-col border-b border-border bg-bg-1 lg:max-h-none lg:w-80 lg:border-r lg:border-b-0">
      <div class="flex flex-col gap-1.5 border-b border-border p-3">
        <div class="flex items-center justify-between gap-1.5">
          <Segmented
            label="List"
            options={[
              { id: 'aliases', label: 'Aliases', title: 'The names that scripts play' },
              { id: 'files', label: 'Files', title: 'The .wav and .mp3 files' },
            ]}
            value={soundTab()}
            onChange={switchSoundTab}
          />
          <Toggle
            label="Play on click"
            title="Play a sound when you pick it in the list"
            value={props.autoplay}
            onChange={props.onAutoplay}
          />
        </div>

        <div class="relative flex items-center gap-1.5">
          <IconSearch class="pointer-events-none absolute left-2 text-text-2" />
          <input
            ref={(el) => {
              searchEl = el;
            }}
            type="search"
            placeholder={soundTab() === 'aliases' ? 'Search aliases (/)' : 'Search files (/)'}
            aria-label="Search sounds"
            title="Search by name or file. Press ? for more"
            value={soundQuery()}
            onInput={(e) => setSoundQuery(e.currentTarget.value)}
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
          <pre class="overflow-x-auto text-[11px] text-text-1">
            {SEARCH_HELP[soundTab()].join('\n')}
          </pre>
        </Show>

        <div class="flex flex-wrap items-center gap-1.5">
          <Show
            when={soundTab() === 'aliases'}
            fallback={
              <>
                <select
                  aria-label="Folder"
                  title="Only files in this folder"
                  value={folderFilter()}
                  onChange={(e) => setFolderFilter(e.currentTarget.value)}
                  class={`${FIELD} w-32`}
                >
                  <option value="">Folder</option>
                  <For each={soundIndex()?.folders ?? []}>
                    {(f) => <option value={f}>{f}</option>}
                  </For>
                </select>
                <Toggle
                  label="Not used"
                  title="Only files that no alias names"
                  value={unusedOnly()}
                  onChange={setUnusedOnly}
                />
              </>
            }
          >
            <Segmented
              label="Game"
              options={[
                { id: 'all', label: 'All', title: 'Aliases of both games' },
                { id: 'mp', label: 'MP', title: 'Aliases that load on a multiplayer map' },
                { id: 'sp', label: 'SP', title: 'Aliases that load on a single player map' },
              ]}
              value={gameFilter()}
              onChange={setGameFilter}
            />
            <select
              aria-label="Channel"
              title="Only aliases on this sound channel"
              value={channelFilter()}
              onChange={(e) => setChannelFilter(e.currentTarget.value)}
              class={`${FIELD} w-28`}
            >
              <option value="">Channel</option>
              <For each={SND_CHANNELS}>{(c) => <option value={c}>{c}</option>}</For>
            </select>
            <Toggle
              label="Loop"
              title="Only looping aliases"
              value={loopOnly()}
              onChange={setLoopOnly}
            />
          </Show>
          <Show when={hasMods()}>
            <Toggle
              label="Mods"
              title="Only sounds from your mod .iwd files"
              value={modsOnly()}
              onChange={setModsOnly}
            />
          </Show>
        </div>

        <div class="flex items-center gap-1.5 text-[11px] text-text-2">
          <span class="tabular flex-1">{`${soundItems().length} of ${total()}`}</span>
          <Show when={hasSoundFilters()}>
            <button
              type="button"
              title="Remove the search and all filters"
              onClick={() => clearSoundFilters()}
              class={BUTTON}
            >
              Clear
            </button>
          </Show>
          <select
            aria-label="Sort sounds"
            title="Sort the list"
            value={soundSort()}
            onChange={(e) => setSoundSort(e.currentTarget.value)}
            class={FIELD}
          >
            <For each={SOUND_SORTS[soundTab()]}>
              {(s) => <option value={s.id}>{s.label}</option>}
            </For>
          </select>
        </div>

        <Show when={soundIndex()?.problems.length}>
          <details class="text-[11px] text-text-1">
            <summary title="Lines of the alias files that the game rejects">
              {count(soundIndex()?.problems.length ?? 0, 'problem')} in the alias files
            </summary>
            <ul class="max-h-32 overflow-y-auto break-words">
              <For each={soundIndex()?.problems ?? []}>{(p) => <li>{p}</li>}</For>
            </ul>
          </details>
        </Show>
      </div>

      <div
        ref={(el) => {
          listEl = el;
        }}
        onScroll={onScroll}
        class="min-h-0 flex-1 overflow-y-auto"
      >
        <Show
          when={soundItems().length > 0}
          fallback={<p class="p-6 text-center text-[12px] text-text-2">No sounds match.</p>}
        >
          <div class="relative w-full" style={{ height: `${visible().height}px` }}>
            <div
              class="absolute inset-x-0"
              style={{ transform: `translate3d(0, ${visible().top}px, 0)` }}
            >
              <For each={visible().items}>
                {(item) => <SoundRow item={item} onPick={props.onPick} />}
              </For>
            </div>
          </div>
        </Show>
      </div>
    </aside>
  );
}
