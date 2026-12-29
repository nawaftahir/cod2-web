import { For, Show, createMemo } from 'solid-js';
import { navigateTo } from '../../app/registry';
import { BUTTON, CopyButton, FIELD, RefList, Section } from '../effects/parts';
import { getActiveGameFs, vfsRevision } from '../../lib/sources';
import { typeName } from './search';
import { SourcePane } from './SourcePane';
import { menuScriptLines, scriptMenuName } from './scriptLines';
import {
  keyLabel,
  menuDvars,
  menuImages,
  menuOpens,
  menuResponses,
  type DvarUse,
  type ItemSource,
  type MenuSource,
  type SourcePlace,
} from './source';
import {
  boxes,
  dvarValues,
  selectedItem,
  setSelectedItem,
  setTab,
  showSource,
  stage,
  stageLoad,
  tab,
  type InspectorTab,
} from './stageStore';
import { allMenus, entryFindings, findMenu, menuAddress, type MenuEntry } from './store';

const TABS: readonly {
  readonly id: InspectorTab;
  readonly label: string;
  readonly title: string;
}[] = [
  { id: 'items', label: 'Items', title: 'The items of the menu and what each one is' },
  { id: 'dvars', label: 'Dvars', title: 'Try values for the dvars the menu reads' },
  { id: 'source', label: 'Source', title: 'Read and change the menu file' },
  { id: 'checks', label: 'Checks', title: 'What the game prints, ignores or never shows' },
  { id: 'links', label: 'Links', title: 'Images, menus, files and script lines' },
];

/** A file and line that opens in the source editor. */
function PlaceLink(props: { place: SourcePlace }) {
  const link = (p: { file: string; line: number }, title: string) => (
    <button
      type="button"
      title={title}
      onClick={() => showSource(p)}
      class="max-w-full truncate font-mono text-[11px] text-accent hover:underline"
    >
      {p.file}:{p.line}
    </button>
  );
  return (
    <span class="flex min-w-0 flex-wrap gap-x-2 text-[11px] text-text-2">
      {link(props.place, 'Show this line in the source')}
      <Show when={props.place.macro}>
        {(macro) => <>in the macro {link(macro(), 'Show the line in the macro')}</>}
      </Show>
    </span>
  );
}

function Row(props: { name: string; value: string }) {
  return (
    <div class="flex gap-2 border-b border-border py-0.5 text-[11px]">
      <dt class="w-20 shrink-0 text-text-2">{props.name}</dt>
      <dd class="min-w-0 flex-1 font-mono break-words text-text-0">{props.value}</dd>
    </div>
  );
}

const numbers = (list: readonly number[]) => list.map((n) => Number(n.toFixed(2))).join(' ');

function itemLabel({ def }: ItemSource): string {
  return def.name || def.text?.trim() || def.dvar || def.background || 'no name';
}

function ItemDetails(props: { item: ItemSource }) {
  const def = () => props.item.def;
  const box = createMemo(() => boxes().find((b) => b.index === selectedItem()));
  const rows = createMemo(() => {
    const d = def();
    const { x, y, w, h, horizontal, vertical } = d.rect;
    const align = horizontal || vertical ? ` ${horizontal} ${vertical}` : '';
    return (
      [
        ['type', typeName(d.type)],
        ['rect', numbers([x, y, w, h]) + align],
        ['origin', d.origin.some((n) => n !== 0) ? numbers(d.origin) : ''],
        ['group', d.group ?? ''],
        ['text', d.text ?? ''],
        ['image', d.background ?? ''],
        ['dvar', d.dvar ?? ''],
        ['dvarTest', d.dvarTest ?? ''],
        ['textscale', d.text === null && !d.dvar ? '' : numbers([d.textScale])],
        ['forecolor', numbers(d.foreColor)],
        ['decoration', d.decoration ? 'yes, it takes no clicks' : ''],
        ...Object.entries(d.scripts).map(([when, script]) => [when, script.trim()]),
        ...d.execKeys.map((k) => [`key ${keyLabel(k.key)}`, k.script.trim()]),
      ] as [string, string][]
    ).filter(([, value]) => value !== '');
  });
  return (
    <div class="max-h-72 shrink-0 overflow-y-auto border-t border-border p-3">
      <div class="flex items-center justify-between gap-2 pb-1">
        <h3 class="truncate text-[12px] font-semibold text-text-0">{itemLabel(props.item)}</h3>
        <Show when={box() && !box()?.isShown}>
          <span class="shrink-0 text-[11px] text-text-2">hidden now</span>
        </Show>
      </div>
      <PlaceLink place={props.item.place} />
      <dl class="pt-1">
        <For each={rows()}>{([name, value]) => <Row name={name} value={value} />}</For>
      </dl>
    </div>
  );
}

function ItemsTab(props: { entry: MenuEntry; menu: MenuSource }) {
  const picked = createMemo(() => props.menu.items[selectedItem() ?? -1]);
  return (
    <>
      <Show when={props.entry.file.menus.length > 1}>
        <label class="flex items-center gap-2 border-b border-border px-3 py-2 text-[11px] text-text-2">
          Menus in this file
          <select
            title="This file has more than one menu"
            value={String(props.entry.index)}
            onChange={(e) => {
              const index = Number(e.currentTarget.value);
              const to = allMenus().find((m) => m.file === props.entry.file && m.index === index);
              if (to) navigateTo('menus', menuAddress(to));
            }}
            class={`${FIELD} flex-1`}
          >
            <For each={props.entry.file.menus}>
              {(m, i) => <option value={String(i())}>{m.def.name}</option>}
            </For>
          </select>
        </label>
      </Show>
      <ol
        class="max-h-72 flex-1 overflow-y-auto lg:max-h-none"
        aria-label="Items, the last one is on top"
      >
        <For
          each={props.menu.items}
          fallback={
            <li class="flex flex-wrap gap-x-3 p-4 text-[12px] text-text-2">
              This menu has no items of its own. It opens
              <For each={menuOpens(props.menu)} fallback="nothing.">
                {(name) => (
                  <button
                    type="button"
                    title={`Look at ${name}`}
                    onClick={() => {
                      const to = findMenu(name, props.entry);
                      if (to) navigateTo('menus', menuAddress(to));
                    }}
                    class="font-mono text-accent hover:underline"
                  >
                    {name}
                  </button>
                )}
              </For>
            </li>
          }
        >
          {(item, i) => (
            <li>
              <button
                type="button"
                aria-pressed={selectedItem() === i() ? 'true' : 'false'}
                title={`${typeName(item.def.type)}, ${item.place.file}:${item.place.line}`}
                onClick={() => setSelectedItem(selectedItem() === i() ? null : i())}
                class="flex w-full items-baseline gap-2 px-3 py-0.5 text-left text-[11px] hover:bg-bg-2 aria-pressed:bg-bg-3"
              >
                <span class="tabular w-7 shrink-0 text-right text-text-2">{i()}</span>
                <span
                  class={`min-w-0 flex-1 truncate font-mono ${item.def.visible ? 'text-text-0' : 'text-text-2'}`}
                >
                  {itemLabel(item)}
                </span>
                <span class="shrink-0 text-text-2">{typeName(item.def.type)}</span>
              </button>
            </li>
          )}
        </For>
      </ol>
      <Show when={picked()}>{(item) => <ItemDetails item={item()} />}</Show>
    </>
  );
}

function DvarRow(props: { dvar: DvarUse }) {
  const now = createMemo(() => dvarValues().get(props.dvar.name.toLowerCase()));
  const set = (value: string | null) => stage()?.setDvar(props.dvar.name, value);
  return (
    <div class="flex flex-col gap-1 border-b border-border px-3 py-2">
      <div class="flex items-center gap-1.5">
        <span
          class="min-w-0 flex-1 truncate font-mono text-[12px] text-text-0"
          title={props.dvar.name}
        >
          {props.dvar.name}
        </span>
        <span class="shrink-0 text-[11px] text-text-2">
          {now() ? (now()?.by === 'menu' ? 'set by the menu' : 'set by you') : 'not set'}
        </span>
        <Show when={now()}>
          <button
            type="button"
            title="Take the value away: the dvar does not exist then"
            aria-label={`Unset ${props.dvar.name}`}
            onClick={() => set(null)}
            class={BUTTON}
          >
            Unset
          </button>
        </Show>
      </div>
      <div class="flex items-center gap-1.5">
        <input
          type="text"
          aria-label={`Value of ${props.dvar.name}`}
          title="The menu is drawn with this value at once"
          placeholder="not set"
          value={now()?.value ?? ''}
          onInput={(e) => set(e.currentTarget.value)}
          class={`${FIELD} w-24 flex-1 font-mono`}
        />
        <Show when={props.dvar.range}>
          {(range) => (
            <input
              type="range"
              aria-label={`Slide ${props.dvar.name}`}
              title={`From ${range().min} to ${range().max}`}
              min={range().min}
              max={range().max}
              step="any"
              value={now()?.value ?? String(range().min)}
              onInput={(e) => set(String(Number(Number(e.currentTarget.value).toFixed(3))))}
              class="w-28 accent-accent"
            />
          )}
        </Show>
      </div>
      <Show when={props.dvar.values.length > 0}>
        <div class="flex flex-wrap gap-1">
          <For each={props.dvar.values}>
            {(value) => (
              <button
                type="button"
                aria-pressed={now()?.value.toLowerCase() === value.toLowerCase() ? 'true' : 'false'}
                title={value === '' ? 'The menu looks for an empty value' : `Set it to ${value}`}
                onClick={() => set(value)}
                class="h-6 max-w-full truncate rounded border border-border bg-bg-0 px-1.5 font-mono text-[11px] text-text-1 hover:text-text-0 aria-pressed:text-text-0"
              >
                {value === '' ? '(empty)' : value}
              </button>
            )}
          </For>
        </div>
      </Show>
      <details class="text-[11px] text-text-2">
        <summary title="Where the menu reads it">
          {props.dvar.uses[0].what}
          {props.dvar.uses.length > 1 ? `, ${props.dvar.uses.length} uses` : ''}
        </summary>
        <For each={props.dvar.uses}>
          {(use) => (
            <div class="flex flex-wrap gap-x-2 py-0.5">
              {use.what} <PlaceLink place={use.place} />
            </div>
          )}
        </For>
      </details>
    </div>
  );
}

function DvarsTab(props: { menu: MenuSource }) {
  const dvars = createMemo(() => menuDvars(props.menu));
  return (
    <>
      <div class="flex items-center gap-2 border-b border-border px-3 py-2 text-[11px] text-text-2">
        <p class="flex-1">Values stay while you look at other menus, as in the game.</p>
        <button
          type="button"
          title="Take all values away"
          disabled={dvarValues().size === 0}
          onClick={() => stage()?.clearDvars()}
          class={BUTTON}
        >
          Unset all
        </button>
      </div>
      <div class="flex-1 overflow-y-auto">
        <For
          each={dvars()}
          keyed={(d) => d.name.toLowerCase()}
          fallback={<p class="p-4 text-[12px] text-text-2">This menu reads no dvars.</p>}
        >
          {(dvar) => <DvarRow dvar={dvar()} />}
        </For>
      </div>
    </>
  );
}

const LINE_CLASS = { error: 'text-red', warning: 'text-accent', info: 'text-text-2' };

function ConsoleLines(props: { entry: MenuEntry }) {
  const lines = () => props.entry.file.console.lines;
  return (
    <section class="border-b border-border p-3">
      <div class="flex items-center gap-2 pb-1.5">
        <h3 class="flex-1 text-[12px] font-semibold text-text-0">Console of the game</h3>
        <CopyButton
          label="Copy"
          text={lines()
            .map((l) => l.text)
            .join('\n')}
        />
      </div>
      <div class="max-h-64 overflow-y-auto rounded border border-border bg-bg-0 p-2 font-mono text-[11px]">
        <For each={lines()}>
          {(line) => (
            <Show
              when={line.place}
              fallback={<p class={`break-words ${LINE_CLASS[line.level]}`}>{line.text}</p>}
            >
              {(at) => (
                <button
                  type="button"
                  title="Show this line in the source"
                  onClick={() => showSource(at())}
                  class={`block w-full text-left break-words whitespace-pre-wrap hover:underline ${LINE_CLASS[line.level]}`}
                >
                  {line.text}
                </button>
              )}
            </Show>
          )}
        </For>
      </div>
      <p class="pt-1.5 text-[11px] text-text-2">
        {lines().length > 1
          ? 'What the game prints when it loads this file. Line numbers are where it stopped reading, often just after the mistake.'
          : 'The game loads this file without an error.'}
      </p>
    </section>
  );
}

function ChecksTab(props: { entry: MenuEntry }) {
  return (
    <div class="flex-1 overflow-y-auto">
      <ConsoleLines entry={props.entry} />
      <For
        each={entryFindings(props.entry)}
        fallback={<p class="p-4 text-[12px] text-text-2">Nothing found.</p>}
      >
        {(finding) => (
          <div class="flex flex-col gap-1 border-b border-border px-3 py-2 text-[12px]">
            <p class={finding.level === 'error' ? 'text-red' : 'text-text-0'}>{finding.text}</p>
            <PlaceLink place={finding.place} />
          </div>
        )}
      </For>
    </div>
  );
}

function LinksTab(props: { entry: MenuEntry; menu: MenuSource | null }) {
  const images = createMemo(() => {
    vfsRevision();
    const fs = getActiveGameFs();
    return (props.menu ? menuImages(props.menu) : []).map((name) => {
      const isMaterial = fs?.exists(`materials/${name}`) ?? true;
      const isImage = !isMaterial && fs?.exists(`images/${name}.iwi`);
      return {
        name,
        // The game makes the names with $ itself
        isMissing: !isMaterial && !isImage && !name.startsWith('$'),
        hint: isMaterial ? 'Textures' : isImage ? 'image' : 'made by the game',
        onOpen: () =>
          navigateTo(
            'textures',
            isImage ? `inspect=${encodeURIComponent(name)}` : `q=mat:${encodeURIComponent(name)}`,
          ),
      };
    });
  });
  const opens = createMemo(() =>
    (props.menu ? menuOpens(props.menu) : []).map((name) => {
      const entry = findMenu(name, props.entry);
      return {
        name,
        hint: entry?.file.path,
        isMissing: !entry,
        onOpen: () => entry && navigateTo('menus', menuAddress(entry)),
      };
    }),
  );
  const openedBy = createMemo(() => {
    const name = props.entry.facts.name;
    return allMenus()
      .filter((e) => e.menu !== props.menu && e.facts.opens.includes(name))
      .map((e) => ({
        name: e.name,
        hint: e.file.path,
        onOpen: () => navigateTo('menus', menuAddress(e)),
      }));
  });
  const files = createMemo(() => [
    ...[...props.entry.file.files].map((name) => ({
      name,
      hint: 'Source',
      onOpen: () => showSource({ file: name, line: 1 }),
    })),
    ...props.entry.file.missing.map((name) => ({
      name,
      isMissing: true,
      onOpen: () => setTab('checks'),
    })),
  ]);
  const lostTexts = createMemo(() => {
    const made = stage();
    if (!made || stageLoad().isLoading || !props.menu) return [];
    return props.menu.items.flatMap((item, i) => {
      const text = item.def.text;
      if (!text?.startsWith('@') || made.hasText(text.slice(1))) return [];
      return [
        {
          name: text,
          isMissing: true,
          onOpen: () => {
            setSelectedItem(i);
            setTab('items');
          },
        },
      ];
    });
  });
  const lines = createMemo(() => {
    const name = scriptMenuName(props.entry.file.path);
    return name ? menuScriptLines(name, props.menu ? menuResponses(props.menu) : []) : null;
  });

  return (
    <div class="flex-1 overflow-y-auto">
      <Section title="Script lines">
        <Show
          when={lines()}
          fallback={
            <p class="text-[11px] text-text-2">
              A server script can only open menus in ui_mp/scriptmenus.
            </p>
          }
        >
          {(list) => (
            <For each={list()}>
              {(line) => (
                <div class="flex flex-col gap-1">
                  <div class="flex items-center gap-2 text-[11px] text-text-2">
                    <span class="flex-1">{line.title}</span>
                    <CopyButton text={line.text} label={line.label} />
                  </div>
                  <pre class="max-h-48 overflow-auto rounded border border-border bg-bg-0 p-2 text-[11px] text-text-0">
                    {line.text}
                  </pre>
                </div>
              )}
            </For>
          )}
        </Show>
      </Section>
      <RefList title="Images" items={images()} />
      <RefList title="Menus it opens" items={opens()} />
      <RefList title="Menus that open it" items={openedBy()} />
      <RefList title="Files" items={files()} />
      <RefList title="Texts the game does not have" items={lostTexts()} />
    </div>
  );
}

export function MenuInspector(props: { entry: MenuEntry }) {
  const count = (id: InspectorTab) => {
    if (id === 'checks') return entryFindings(props.entry).length;
    return 0;
  };
  const noMenu = <p class="p-4 text-[12px] text-text-2">This file has no menu to show.</p>;
  return (
    <aside class="flex min-h-0 shrink-0 flex-col border-border bg-bg-1 max-lg:border-t lg:w-96 lg:border-l">
      <div role="tablist" aria-label="Menu details" class="flex border-b border-border">
        <For each={TABS}>
          {(item) => (
            <button
              type="button"
              role="tab"
              title={item.title}
              aria-selected={tab() === item.id ? 'true' : 'false'}
              onClick={() => setTab(item.id)}
              class="h-9 flex-1 border-b-2 border-transparent text-[12px] text-text-2 hover:text-text-0 aria-selected:border-accent aria-selected:text-text-0"
            >
              {item.label}
              {count(item.id) > 0 ? ` (${count(item.id)})` : ''}
            </button>
          )}
        </For>
      </div>
      <Show when={tab() === 'items'}>
        <Show when={props.entry.menu} fallback={noMenu}>
          {(menu) => <ItemsTab entry={props.entry} menu={menu()} />}
        </Show>
      </Show>
      <Show when={tab() === 'dvars'}>
        <Show when={props.entry.menu} fallback={noMenu}>
          {(menu) => <DvarsTab menu={menu()} />}
        </Show>
      </Show>
      <Show when={tab() === 'source'}>
        <SourcePane entry={props.entry} />
      </Show>
      <Show when={tab() === 'checks'}>
        <ChecksTab entry={props.entry} />
      </Show>
      <Show when={tab() === 'links'}>
        <LinksTab entry={props.entry} menu={props.entry.menu} />
      </Show>
    </aside>
  );
}
