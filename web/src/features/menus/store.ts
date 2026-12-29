import { createMemo, createSignal, flush } from 'solid-js';
import type { MenuDef } from '@cod2-web/ui';
import type { GameFileSystem } from '@cod2-web/vfs';
import { initGameFiles, isCustomOrigin, vfsError } from '../../lib/sources';
import { parseAnimQuery } from '../anims/search';
import { checkFile, checkMenu, type Finding } from './checks';
import {
  ownFiles,
  storeOwnFiles,
  syncOwnFiles,
  withNewMenu,
  withOwnText,
  type OwnFiles,
} from './ownMenus';
import { describeMenu, matchesMenu, type MenuFacts } from './search';
import { withoutComments } from './gameConsole';
import { inHost, parseMenuSource, type MenuSource, type ParsedFile } from './source';

export type MenuSort = 'name' | 'file' | 'items-desc' | 'dvars-desc';
export type MenuFolder = 'all' | 'ui' | 'ui_mp' | 'script';

export interface MenuEntry {
  readonly name: string;
  /** Its place in the file. */
  readonly index: number;
  /** Null for a file without a menu: other files include it, or it is broken. */
  readonly menu: MenuSource | null;
  readonly file: ParsedFile;
  readonly isMod: boolean;
  readonly isEdited: boolean;
  readonly facts: MenuFacts;
}

const DEFAULT_FILE = 'ui_mp/main.menu';
const PARALLEL_FILES = 8;

const [status, setStatus] = createSignal<'loading' | 'ready' | 'error'>('loading');
const [loadError, setLoadError] = createSignal('');
const [progress, setProgress] = createSignal({ done: 0, total: 0 });
/** Files that could not be read, not files that are missing. */
const [failedFiles, setFailedFiles] = createSignal<readonly string[]>([]);
const [files, setFiles] = createSignal<ReadonlyMap<string, ParsedFile>>(new Map());
/** The menu files each list (`ui_mp/menus.txt` ...) loads, in lower case. */
const [lists, setLists] = createSignal<ReadonlyMap<string, readonly string[]>>(new Map());
const [query, setQuery] = createSignal('');
const [folder, setFolder] = createSignal<MenuFolder>('all');
const [checksOnly, setChecksOnly] = createSignal(false);
const [modsOnly, setModsOnly] = createSignal(false);
const [editedOnly, setEditedOnly] = createSignal(false);
const [sort, setSort] = createSignal<MenuSort>('name');
const [selected, setSelected] = createSignal<{ menu: string | null; file: string | null }>({
  menu: null,
  file: null,
});
const [isWide, setIsWide] = createSignal(false);

export {
  checksOnly,
  editedOnly,
  failedFiles,
  folder,
  isWide,
  loadError,
  modsOnly,
  progress,
  query,
  selected,
  setChecksOnly,
  setEditedOnly,
  setFolder,
  setIsWide,
  setModsOnly,
  setQuery,
  setSelected,
  setSort,
  sort,
  status,
};

let fs: GameFileSystem | null = null;
let loadRun = 0;
let editRun = 0;
/** The game's texts by path in lower case. A failed read is asked again. */
let texts = new Map<string, Promise<string | null>>();

/** A text of the game, without the visitor's changes. Null when there is no such file. */
export function gameText(path: string): Promise<string | null> {
  const key = path.toLowerCase();
  const known = texts.get(key);
  if (known) return known;
  const cache = texts;
  const text = (fs?.tryReadText(path) ?? Promise.resolve(undefined)).then((t) => t ?? null);
  text.catch(() => cache.delete(key));
  cache.set(key, text);
  return text;
}

function parseWith(own: OwnFiles, path: string): Promise<ParsedFile> {
  return parseMenuSource(
    path,
    (p) => {
      const mine = own.get(p.toLowerCase());
      return mine ? Promise.resolve(mine.text) : gameText(p);
    },
    // The game makes the names with $ itself
    (name) => name === '' || name.startsWith('$') || fs?.exists(`materials/${name}`) === true,
  );
}

async function readLists(files: GameFileSystem): Promise<ReadonlyMap<string, readonly string[]>> {
  const paths = [...files.list('ui/'), ...files.list('ui_mp/')].filter((p) => p.endsWith('.txt'));
  const read = async (path: string) => {
    const text = withoutComments((await gameText(path).catch(() => null)) ?? '');
    const names = [...text.matchAll(/\bloadmenu\s*\{([^}]*)\}/gi)].flatMap(
      (m) => m[1].match(/[^\s"]+/g) ?? [],
    );
    return [path, names.map((n) => n.toLowerCase())] as const;
  };
  return new Map((await Promise.all(paths.map(read))).filter(([, names]) => names.length > 0));
}

/** Reads every menu file of the game, the mods and the visitor. */
export async function loadMenuFiles(): Promise<void> {
  const run = ++loadRun;
  setLoadError('');
  if (files().size === 0) setStatus('loading');
  const opened = await initGameFiles();
  if (run !== loadRun) return;
  if (!opened) {
    setLoadError(vfsError() ?? 'The game files could not be opened.');
    setStatus('error');
    return;
  }
  if (opened !== fs) {
    fs = opened;
    texts = new Map();
  }

  const own = ownFiles();
  const paths = [...new Set([...opened.list('ui/'), ...opened.list('ui_mp/'), ...own.keys()])]
    .filter((p) => p.endsWith('.menu'))
    .toSorted();
  const parsed = new Map<string, ParsedFile>();
  const failed: string[] = [];
  let reason = '';
  let next = 0;
  setProgress({ done: 0, total: paths.length });
  const work = async () => {
    while (next < paths.length && run === loadRun) {
      const path = paths[next++];
      try {
        parsed.set(path, await parseWith(own, path));
      } catch (err) {
        reason = err instanceof Error ? err.message : String(err);
        failed.push(path);
      }
      if (run === loadRun) {
        setProgress({ done: parsed.size + failed.length, total: paths.length });
      }
    }
  };
  const [listed] = await Promise.all([
    readLists(opened),
    ...Array.from({ length: PARALLEL_FILES }, work),
  ]);
  if (run !== loadRun) return;

  setFailedFiles(failed.toSorted());
  if (parsed.size === 0) {
    setLoadError(reason || 'There are no menu files.');
    setStatus('error');
    return;
  }
  setFiles(parsed);
  setLists(listed);
  setStatus('ready');
  flush();
  // Something was typed while the files were read
  if (ownFiles() !== own) void reparse([...ownFiles().keys()], ownFiles());
}

/** Reads the files again that use one of these paths, the open one first. */
async function reparse(changed: readonly string[], own: OwnFiles): Promise<void> {
  const run = ++editRun;
  const load = loadRun;
  const known = files();
  const open = activeEntry()?.file.path;
  const keys = new Set(changed.filter((p) => p.endsWith('.menu')));
  for (const [key, f] of known) {
    if (changed.some((p) => f.files.has(p) || f.missing.some((m) => m.toLowerCase() === p))) {
      keys.add(key);
    }
  }
  const publish = (done: ReadonlyMap<string, ParsedFile | null>) =>
    setFiles((prev) => {
      const next = new Map(prev);
      for (const [key, f] of done) {
        if (f) next.set(key, f);
        else next.delete(key);
      }
      return next;
    });

  const rest = new Map<string, ParsedFile | null>();
  for (const key of [...keys].toSorted((a, b) => Number(b === open) - Number(a === open))) {
    try {
      const isThere = own.has(key) || fs?.exists(key) === true;
      const file = isThere ? await parseWith(own, key) : null;
      if (run !== editRun || load !== loadRun) return;
      if (key === open) publish(new Map([[key, file]]));
      else rest.set(key, file);
    } catch {
      // Not readable now: the old one stays
    }
  }
  if (rest.size > 0 && run === editRun && load === loadRun) publish(rest);
}

/** The text of a file now, with the visitor's changes. */
export function editFile(path: string, base: string, text: string): void {
  const entry = activeEntry();
  if (entry) selectEntry(entry);
  const own = withOwnText(ownFiles(), path, base, text);
  storeOwnFiles(own);
  void reparse([path.toLowerCase()], own);
}

/** Forgets the visitor's changes to a file, or the whole file when it was made here. */
export function dropOwnFile(path: string): void {
  const own = new Map(ownFiles());
  own.delete(path.toLowerCase());
  storeOwnFiles(own);
  void reparse([path.toLowerCase()], own);
}

export function addNewMenu(): void {
  const made = withNewMenu(ownFiles(), (p) => files().has(p));
  storeOwnFiles(made.files);
  setSelected({ menu: made.name, file: made.path });
  void reparse([made.path], made.files);
}

export function takeStoredFiles(e: StorageEvent): void {
  const before = ownFiles();
  const after = syncOwnFiles(e);
  if (!after) return;
  const paths = new Set([...before.keys(), ...after.keys()]);
  const changed = [...paths].filter((p) => before.get(p)?.text !== after.get(p)?.text);
  void reparse(changed, after);
}

/** Names of all menus in lower case, joined, so that it only changes with the names. */
const nameKey = createMemo(() =>
  [...files().values()].flatMap((f) => f.menus.map((m) => m.def.name.toLowerCase())).join('\n'),
);
const menuNames = createMemo<ReadonlySet<string>>(() => new Set(nameKey().split('\n')));

const checked = new WeakMap<MenuSource, { names: ReadonlySet<string>; list: Finding[] }>();

/** What is wrong with a menu and its file. A menu is only checked again when it or the names change. */
export function entryFindings({ file, menu }: MenuEntry): readonly Finding[] {
  if (!menu) return checkFile(file);
  const names = menuNames();
  let known = checked.get(menu);
  if (known?.names !== names) {
    known = { names, list: checkMenu(menu, names) };
    checked.set(menu, known);
  }
  return [...checkFile(file), ...known.list];
}

export const allMenus = createMemo<readonly MenuEntry[]>(() => {
  const own = ownFiles();
  const parsed = [...files().values()].toSorted((a, b) => byText(a.path, b.path));
  return parsed.flatMap((alone) => {
    const file = inHost(alone, parsed);
    const about = {
      file,
      isMod: isCustomOrigin(fs?.origin(file.path)),
      isEdited: [...file.files].some((p) => own.has(p)),
    };
    const menus: readonly (MenuSource | null)[] = file.menus.length > 0 ? file.menus : [null];
    const fileName = file.path.split('/').pop() ?? file.path;
    return menus.map((menu, index) => {
      // Lines for another menu go by the name of their file
      const isPart = menu !== null && !isSamePath(menu.place.file, file.path);
      const name = menu && !(file.host && isPart) ? menu.def.name : fileName;
      const facts = describeMenu(menu, file.path);
      return {
        ...about,
        index,
        name,
        menu,
        facts: { ...facts, name: name.toLowerCase(), path: file.path.toLowerCase() },
      };
    });
  });
});

function isInFolder(path: string, which: MenuFolder): boolean {
  if (which === 'all') return true;
  if (which === 'script') return /^ui(_mp)?\/scriptmenus\//.test(path);
  return path.startsWith(`${which}/`);
}

const isSamePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function compareEntries(a: MenuEntry, b: MenuEntry, order: MenuSort): number {
  const byFile = byText(a.file.path, b.file.path);
  if (order === 'items-desc') return b.facts.items - a.facts.items || byFile;
  if (order === 'dvars-desc') return b.facts.dvars.length - a.facts.dvars.length || byFile;
  if (order === 'file') return byFile;
  return (
    Number(b.isMod) - Number(a.isMod) ||
    Number(a.menu === null) - Number(b.menu === null) ||
    byText(a.facts.name, b.facts.name) ||
    byFile
  );
}

export const filteredMenus = createMemo<readonly MenuEntry[]>(() => {
  const terms = parseAnimQuery(query());
  const order = sort();
  return allMenus()
    .filter(
      (e) =>
        isInFolder(e.file.path, folder()) &&
        (!modsOnly() || e.isMod) &&
        (!editedOnly() || e.isEdited) &&
        (!checksOnly() || entryFindings(e).length > 0) &&
        matchesMenu(e.facts, terms),
    )
    .sort((a, b) => compareEntries(a, b, order));
});

export const listKey = createMemo(() =>
  JSON.stringify([query(), folder(), checksOnly(), modsOnly(), editedOnly(), sort()]),
);

/** The menu that is open. Null when the address names one that does not exist. */
export const activeEntry = createMemo<MenuEntry | null>((prev) => {
  const chosen = selected().menu;
  const path = selected().file?.toLowerCase();
  const all = allMenus();
  if (!chosen && !path) return all.find((e) => e.file.path === DEFAULT_FILE) ?? all[0] ?? null;
  const inFile = path ? all.filter((e) => e.file.path === path) : all;
  const found = inFile.find((e) => e.facts.name === chosen?.toLowerCase());
  if (found || !path || inFile.length === 0) return found ?? null;
  // Edited: behind an error the menu is gone for now, a renamed one is still at its place
  const index = prev?.file.path === path ? prev.index : 0;
  if (chosen && inFile[0].file.error) return { ...inFile[0], name: chosen, index, menu: null };
  return inFile[index] ?? inFile[0];
});

export function selectEntry(entry: MenuEntry): void {
  setSelected({ menu: entry.name, file: entry.file.path });
}

/** The menu another one opens: from its file, else from its folder (both games have a `main`), else any. */
export function findMenu(name: string, from: MenuEntry): MenuEntry | null {
  const low = name.toLowerCase();
  const found = allMenus().filter((e) => e.menu && !e.file.host && e.facts.name === low);
  const folderOf = (e: MenuEntry) => e.file.path.split('/')[0];
  return (
    found.find((e) => e.file.path === from.file.path) ??
    found.find((e) => folderOf(e) === folderOf(from)) ??
    found[0] ??
    null
  );
}

export interface Company {
  readonly id: string;
  readonly label: string;
  /** Opened before the menu, which is on top of it then. */
  readonly under: MenuDef | null;
  /** Drawn as well: the game draws every loaded menu that is visible. */
  readonly beside: readonly MenuDef[];
}

/** What a menu can be shown with: the visible menus loaded with it, or a menu that opens it. */
export function companyOf(entry: MenuEntry): Company[] {
  // It covers everything below it
  if (!entry.menu || entry.menu.def.fullscreen) return [];
  const out: Company[] = [];
  const others = allMenus().filter((e) => e.menu && !e.file.host && e.menu !== entry.menu);
  const path = (entry.file.host ?? entry.file.path).toLowerCase();
  const addVisible = (id: string, label: string, isIn: (file: string) => boolean) => {
    const beside = others.flatMap((e) =>
      e.menu?.def.visible && isIn(e.file.path.toLowerCase()) ? e.menu.def : [],
    );
    if (beside.length > 0)
      out.push({ id, label: `${label} (${beside.length})`, under: null, beside });
  };
  addVisible('file', 'The rest of its file', (file) => file === path);
  for (const [list, names] of lists()) {
    if (names.length > 1 && names.includes(path)) {
      addVisible(list, `All of ${list}`, (file) => names.includes(file));
    }
  }
  for (const { menu, facts, file } of others) {
    if (menu && facts.name !== entry.facts.name && facts.opens.includes(entry.facts.name)) {
      const id = `${file.path} ${facts.name}`;
      out.push({ id, label: `On top of ${menu.def.name}`, under: menu.def, beside: [] });
    }
  }
  return out;
}

/** The address of a menu, with its file only when the name alone does not find it. */
function menuParams(entry: MenuEntry): URLSearchParams {
  const params = new URLSearchParams({ menu: entry.name });
  const first = allMenus().find((e) => e.facts.name === entry.facts.name);
  if (first?.file !== entry.file || !entry.menu) params.set('file', entry.file.path);
  return params;
}

export function clearFilters(): void {
  setQuery('');
  setFolder('all');
  setChecksOnly(false);
  setModsOnly(false);
  setEditedOnly(false);
}

export function hasFilters(): boolean {
  return query().trim() !== '' || folder() !== 'all' || checksOnly() || modsOnly() || editedOnly();
}

export function syncMenusUrl(): void {
  const params = new URLSearchParams(window.location.search);
  setQuery(params.get('q') ?? '');
  const dir = params.get('dir');
  setFolder(dir === 'ui' || dir === 'ui_mp' || dir === 'script' ? dir : 'all');
  setChecksOnly(params.get('checks') === '1');
  setModsOnly(params.get('mods') === '1');
  setEditedOnly(params.get('edited') === '1');
  setIsWide(params.get('wide') === '1');
  const order = params.get('sort');
  setSort(order === 'file' || order === 'items-desc' || order === 'dvars-desc' ? order : 'name');
  const name = params.get('menu') ?? params.get('inspect');
  setSelected({ menu: name?.trim() || null, file: params.get('file')?.trim() || null });
}

function filterParams(params: URLSearchParams): string {
  if (query().trim()) params.set('q', query().trim());
  if (folder() !== 'all') params.set('dir', folder());
  if (checksOnly()) params.set('checks', '1');
  if (modsOnly()) params.set('mods', '1');
  if (editedOnly()) params.set('edited', '1');
  if (sort() !== 'name') params.set('sort', sort());
  if (isWide()) params.set('wide', '1');
  return params.toString();
}

/** The query of the address that opens another menu and keeps the filters. */
export function menuAddress(entry: MenuEntry): string {
  return filterParams(menuParams(entry));
}

/** The query of the address for what is shown now. */
export const urlQuery = createMemo<string>(() => {
  const entry = activeEntry();
  if (entry) return menuAddress(entry);
  const params = new URLSearchParams();
  const { menu, file } = selected();
  if (menu) params.set('menu', menu);
  if (file) params.set('file', file);
  return filterParams(params);
});

export function writeMenusUrl(search: string): void {
  const next = `${window.location.pathname}${search ? `?${search}` : ''}`;
  if (window.location.pathname + window.location.search !== next) {
    window.history.replaceState(null, '', next);
  }
}
