import { For, Show, createEffect, createMemo, createSignal, onSettled, untrack } from 'solid-js';

import { navigateTo } from '../../app/registry';
import { IconRefresh } from '../../components/Icons';
import { getActiveGameFs, vfsRevision } from '../../lib/sources';
import { BUTTON, FIELD, Segmented, Toggle } from '../effects/parts';
import { openedMenu, type ScriptCall } from './source';
import { MenuStage, type Box } from './stageControl';
import {
  addLog,
  boxes,
  clearLog,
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
  stage,
  stageLoad,
} from './stageStore';
import { companyOf, findMenu, isWide, menuAddress, setIsWide, type MenuEntry } from './store';

type Mode = 'select' | 'try';

const MODES: readonly { readonly id: Mode; readonly label: string; readonly title: string }[] = [
  { id: 'select', label: 'Select', title: 'Click an item to select it, again for the one below' },
  { id: 'try', label: 'Try', title: 'Use the menu with the mouse and the keys, like in the game' },
];
const SHAPES = [
  { id: '4:3', label: '4:3', title: 'The screen of 640x480' },
  { id: '16:9', label: '16:9', title: 'A wide screen: the game keeps the menu 4:3 in the middle' },
] as const;

/** What a script command would do in the game. */
function meaning(menu: string, { command, args }: ScriptCall): string | null {
  const low = command.toLowerCase();
  if (low === 'scriptmenuresponse') return `the server script gets "${menu}", "${args[0]}"`;
  if (low.startsWith('exec')) return 'runs in the console of the player';
  if (low === 'uiscript') return 'done by the game itself';
  return null;
}

function LogRow(props: { entry: MenuEntry; call: ScriptCall }) {
  const target = createMemo(() => {
    const name = openedMenu(props.call);
    return name ? findMenu(name, props.entry) : null;
  });
  const words = () =>
    [props.call.command, ...props.call.args.map((a) => (/[\s;]/.test(a) ? `"${a}"` : a))].join(' ');
  return (
    <div class="flex items-baseline gap-2">
      <span class="min-w-0 truncate text-text-0" title={words()}>
        {words()}
      </span>
      <span class="min-w-0 flex-1 truncate text-text-2">
        {meaning(props.entry.name, props.call)}
      </span>
      <Show when={target()}>
        {(entry) => (
          <button
            type="button"
            title={`Look at ${entry().name}: its items, dvars and source`}
            onClick={() => navigateTo('menus', menuAddress(entry()))}
            class="shrink-0 text-accent hover:underline"
          >
            Go to
          </button>
        )}
      </Show>
    </div>
  );
}

function LogPanel(props: { entry: MenuEntry }) {
  return (
    <section class="flex h-32 shrink-0 flex-col border-t border-border bg-bg-1">
      <div class="flex items-center gap-2 border-b border-border px-3 py-1 text-[11px]">
        <h2 class="flex-1 font-semibold text-text-0">Scripts the menu ran</h2>
        <button
          type="button"
          title="Empty this list"
          disabled={log().length === 0}
          onClick={clearLog}
          class="text-text-2 hover:text-text-0"
        >
          Clear
        </button>
      </div>
      <div role="log" class="min-h-0 flex-1 overflow-y-auto px-3 py-1.5 font-mono text-[11px]">
        <For
          each={log()}
          fallback={
            <p class="font-sans text-text-2">
              Choose Try and use the menu. Nothing runs outside this page.
            </p>
          }
        >
          {(entry) => (
            <div class="flex gap-3 border-b border-border py-0.5">
              <span class="w-32 shrink-0 truncate text-text-2" title={entry.when}>
                {entry.when}
                {entry.count > 1 ? ` x${entry.count}` : ''}
              </span>
              <div class="min-w-0 flex-1">
                <For each={entry.calls}>{(call) => <LogRow entry={props.entry} call={call} />}</For>
              </div>
            </div>
          )}
        </For>
      </div>
    </section>
  );
}

const place = (r: Box) => ({
  left: `${r.x}px`,
  top: `${r.y}px`,
  width: `${Math.max(r.w, 1)}px`,
  height: `${Math.max(r.h, 1)}px`,
});

/** Marks where items are. The mouse goes through to the stage. */
function Outlines() {
  return (
    <div class="pointer-events-none absolute inset-0 overflow-hidden">
      <For each={boxes()}>
        {(box) => {
          const isSelected = () => box.index === selectedItem();
          return (
            <>
              <div
                data-item={box.index}
                style={place(box.rect)}
                class={`absolute border ${isSelected() ? 'border-accent' : 'border-cyan'} ${box.isShown ? '' : 'border-dashed'}`}
              >
                <Show when={box.isFilled}>
                  <span class="block w-fit max-w-full truncate bg-bg-0 text-[10px] text-cyan">
                    {box.index < 0 ? `${box.menu}, ` : ''}filled by the game
                  </span>
                </Show>
              </div>
              <Show when={isSelected() && box.text}>
                {(text) => (
                  <div style={place(text())} class="absolute border border-dashed border-text-0" />
                )}
              </Show>
            </>
          );
        }}
      </For>
    </div>
  );
}

export function StagePanel(props: { entry: MenuEntry }) {
  const [mode, setMode] = createSignal<Mode>('select');
  const [showBoxes, setShowBoxes] = createSignal(false);
  const [companyId, setCompanyId] = createSignal('');
  const choices = createMemo(() => companyOf(props.entry));
  const company = createMemo(() => choices().find((c) => c.id === companyId()));
  const [stageError, setStageError] = createSignal<string | null>(null);
  let host: HTMLDivElement | undefined;
  let shown: MenuEntry['menu'] = null;

  onSettled(() => {
    if (!host) return;
    try {
      const made = new MenuStage(host, {
        onLoad: setStageLoad,
        onBoxes: setBoxes,
        onPick: (index) => {
          setSelectedItem(index);
          if (index !== null) setTab('items');
        },
        onScript: addLog,
        onPrint: (text) => addLog('the game prints', [{ command: text, args: [] }]),
        onDvars: setDvarValues,
        onLeft: setLeftTo,
      });
      setStage(made);
      return () => {
        setStage(null);
        made.dispose();
      };
    } catch (err) {
      setStageError(err instanceof Error ? err.message : String(err));
    }
  });

  createEffect(
    () => ({ made: stage(), rev: vfsRevision() }),
    ({ made }) => {
      const fs = getActiveGameFs();
      if (made && fs) void made.setFiles(fs);
    },
  );
  // While the menu is broken its last good drawing stays
  createEffect(
    () => ({ made: stage(), entry: props.entry, company: company() }),
    ({ made, entry, company: now }, before) => {
      if (!made) return;
      const old = before?.made === made ? before.entry : undefined;
      const isSame = old?.file.path === entry.file.path && old.index === entry.index;
      const isSameCompany =
        now?.under === before?.company?.under &&
        (now?.beside ?? []).every((m, i) => m === before?.company?.beside[i]) &&
        now?.beside.length === before?.company?.beside.length;
      if (isSame && isSameCompany && (!entry.menu || shown === entry.menu)) return;
      shown = entry.menu;
      if (!isSame) {
        setSelectedItem(null);
        clearLog();
      }
      made.setCompany(now?.under ?? null, now?.beside ?? []);
      made.setMenu(
        entry.menu?.def ?? null,
        (name) => untrack(() => findMenu(name, entry)?.menu?.def),
        isSame,
      );
    },
  );
  createEffect(
    () => ({
      made: stage(),
      wide: isWide(),
      isTrying: mode() === 'try',
      all: showBoxes(),
      item: selectedItem(),
    }),
    ({ made, wide, isTrying, all, item }) => made?.setView(wide, isTrying, all, item),
  );

  return (
    <section class="flex min-w-0 flex-col max-lg:shrink-0 lg:flex-1">
      <div class="flex flex-wrap items-center gap-1.5 border-b border-border bg-bg-1 px-3 py-2 text-[12px]">
        <h1 class="min-w-0 flex-1 truncate font-mono text-text-0" title={props.entry.file.path}>
          {props.entry.name}
        </h1>
        <Show when={choices().length > 0}>
          <select
            aria-label="Shown with"
            title="Show the menu alone, or with the menus the game has on the screen with it"
            value={company()?.id ?? ''}
            onChange={(e) => setCompanyId(e.currentTarget.value)}
            class={`${FIELD} max-w-48`}
          >
            <option value="">Alone</option>
            <For each={choices()}>{(c) => <option value={c.id}>{c.label}</option>}</For>
          </select>
        </Show>
        <Segmented label="What a click does" options={MODES} value={mode()} onChange={setMode} />
        <Segmented
          label="Screen"
          options={SHAPES}
          value={isWide() ? '16:9' : '4:3'}
          onChange={(shape) => setIsWide(shape === '16:9')}
        />
        <Toggle
          label="Boxes"
          title="Outline every item that is shown now"
          value={showBoxes()}
          onChange={setShowBoxes}
        />
        <button
          type="button"
          title="Open the menu again, as it is in its file"
          onClick={() => stage()?.open()}
          class={BUTTON}
        >
          <IconRefresh />
          Reopen
        </button>
      </div>

      <div class="relative flex aspect-4/3 min-h-0 items-center justify-center bg-bg-0 lg:aspect-auto lg:flex-1">
        <div class="absolute inset-0 flex items-center justify-center">
          <div
            ref={(el) => {
              host = el;
            }}
            tabindex="0"
            role="application"
            aria-label={`The menu ${props.entry.name}`}
            data-loading={stageLoad().isLoading ? 'true' : 'false'}
            class={`relative ${mode() === 'try' ? 'cursor-none touch-none' : 'cursor-crosshair'}`}
          >
            <Outlines />
          </div>
        </div>

        <Show when={stageLoad().isLoading && !stageError()}>
          <p class="pointer-events-none absolute bottom-3 left-3 rounded bg-bg-1/80 px-1.5 text-[11px] text-text-1">
            Loading images and texts...
          </p>
        </Show>
        <Show when={leftTo() !== null && !stageError()}>
          <div class="absolute top-3 flex items-center gap-3 rounded border border-border bg-bg-1 px-3 py-2 text-[12px]">
            <p>
              {props.entry.name} is closed{leftTo() ? `, ${leftTo()} is open now` : ''}.
            </p>
            <button
              type="button"
              title="Open the menu again, as it is in its file"
              onClick={() => stage()?.open()}
              class={BUTTON}
            >
              Open again
            </button>
          </div>
        </Show>
        <Show when={props.entry.menu && props.entry.file.host}>
          <p class="pointer-events-none absolute right-3 bottom-3 rounded bg-bg-1/80 px-1.5 text-[11px] text-text-1">
            {props.entry.name === props.entry.menu?.def.name
              ? `Read as part of ${props.entry.file.host}`
              : `Shown in ${props.entry.menu?.def.name}, ${props.entry.file.host}`}
          </p>
        </Show>
        <Show when={!props.entry.menu}>
          <p class="absolute inset-x-3 top-3 rounded border border-border bg-bg-1 px-3 py-2 text-[12px] text-text-1">
            {props.entry.file.error || props.entry.file.missing.length > 0
              ? 'The game can not read this menu, see Checks.'
              : 'This file has no menu of its own.'}
          </p>
        </Show>
        <Show
          when={
            stageError() ??
            (stageLoad().failed.length > 0
              ? `Could not load ${stageLoad().failed.length === 1 ? stageLoad().failed[0] : `${stageLoad().failed.length} files, the first is ${stageLoad().failed[0]}`}.`
              : null)
          }
        >
          {(message) => (
            <div
              role="alert"
              class="absolute inset-x-3 bottom-3 flex items-center gap-3 rounded border border-red bg-bg-1 px-3 py-2 text-[12px] text-text-0"
            >
              <span class="min-w-0 flex-1 break-words">{message()}</span>
              <Show when={!stageError()}>
                <button
                  type="button"
                  title="Try loading the images and texts again"
                  onClick={() => {
                    const fs = getActiveGameFs();
                    if (fs) void stage()?.setFiles(fs);
                  }}
                  class={BUTTON}
                >
                  Retry
                </button>
              </Show>
            </div>
          )}
        </Show>
      </div>

      <LogPanel entry={props.entry} />
    </section>
  );
}
