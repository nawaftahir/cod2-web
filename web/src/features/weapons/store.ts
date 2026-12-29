import { createMemo, createSignal, untrack } from 'solid-js';
import { parseLocalizedStrings } from '@cod2-web/formats';
import type { GameFileSystem } from '@cod2-web/vfs';
import { getActiveGameFs, initGameFiles, isCustomOrigin, vfsError } from '../../lib/sources';
import { checkWeapon, type Problem } from './checks';
import { matchesWeapon } from './search';
import { statById, weaponClass, weaponType } from './stats';
import { TEAMS, teamsOf } from './teams';
import type { Weapon, WeaponMode } from './types';
import {
  WEAPON_IDENT,
  parseWeapon,
  setField,
  text,
  weaponText,
  type WeaponFile,
} from './weaponFile';

const DEFAULT_WEAPON = 'mp/kar98k_mp';

export type WeaponTab = 'stats' | 'fields' | 'files';

/** The search and filters, as they stand in the address. */
export interface WeaponFilters {
  readonly q: string;
  readonly mode: 'all' | WeaponMode;
  readonly class: string;
  readonly type: string;
  readonly team: string;
  readonly mods: boolean;
  /** A stat to sort by, or name. */
  readonly sort: string;
}

const NO_FILTERS: WeaponFilters = {
  q: '',
  mode: 'all',
  class: '',
  type: '',
  team: '',
  mods: false,
  sort: 'name',
};

const [weapons, setWeapons] = createSignal<readonly Weapon[]>([]);
const [weaponsStatus, setWeaponsStatus] = createSignal<'loading' | 'ready' | 'error'>('loading');
const [animTypes, setAnimTypes] = createSignal<ReadonlySet<string> | undefined>(undefined);
const [filters, setFilters] = createSignal<WeaponFilters>(NO_FILTERS);
const [selectedId, setSelectedId] = createSignal<string | null>(null);
const [compareId, setCompareId] = createSignal<string | null>(null);
const [weaponTab, setWeaponTab] = createSignal<WeaponTab>('stats');
/** Edited files by weapon. Kept until the tab is closed. */
const [edits, setEdits] = createSignal<ReadonlyMap<string, WeaponFile>>(new Map());

export {
  animTypes,
  compareId,
  edits,
  filters,
  selectedId,
  setCompareId,
  setSelectedId,
  setWeaponTab,
  weaponTab,
  weapons,
  weaponsStatus,
};

export const weaponsError = (): string => vfsError() ?? 'The game files have no weapons.';

export function changeFilters(part: Partial<WeaponFilters>): void {
  setFilters((f) => ({ ...f, ...part }));
}

export function clearFilters(): void {
  setFilters((f) => ({ ...NO_FILTERS, sort: f.sort }));
}

export const hasFilters = (): boolean => {
  const f = filters();
  return Boolean(f.q.trim() || f.mode !== 'all' || f.class || f.type || f.team || onlyMods());
};

const byId = createMemo(() => new Map(weapons().map((w) => [w.id, w])));

/** `mp/kar98k_mp`, or only `kar98k_mp` as scripts write it. */
export function findWeapon(id: string | null): Weapon | null {
  if (!id) return null;
  const low = id
    .trim()
    .toLowerCase()
    .replace(/^weapons\//, '');
  const all = byId();
  return all.get(low) ?? all.get(`mp/${low}`) ?? all.get(`sp/${low}`) ?? null;
}

/** With the edits of the visitor. */
function withEdits(weapon: Weapon | null): Weapon | null {
  const file = weapon && edits().get(weapon.id);
  return file ? { ...weapon, file } : weapon;
}

const originalWeapon = createMemo<Weapon | null>(() =>
  selectedId() ? findWeapon(selectedId()) : (findWeapon(DEFAULT_WEAPON) ?? weapons()[0] ?? null),
);
export const activeWeapon = createMemo<Weapon | null>(() => withEdits(originalWeapon()));
export const comparedWeapon = createMemo<Weapon | null>(() => withEdits(findWeapon(compareId())));
export const originalFile = (): WeaponFile => originalWeapon()?.file ?? [];
export const isEdited = (id: string): boolean => edits().has(id);

export function editField(weapon: Weapon, name: string, value: string): void {
  const original = findWeapon(weapon.id)?.file ?? weapon.file;
  setEdits((prev) => {
    const next = new Map(prev);
    const file = setField(prev.get(weapon.id) ?? original, name, value);
    if (weaponText(file) === weaponText(original)) next.delete(weapon.id);
    else next.set(weapon.id, file);
    return next;
  });
}

export function undoEdits(id: string): void {
  setEdits((prev) => new Map([...prev].filter(([key]) => key !== id)));
}

export const problems = createMemo<readonly Problem[]>(() => {
  const weapon = activeWeapon();
  if (!weapon || weapon.error) return [];
  const fs = getActiveGameFs();
  return checkWeapon(weapon.file, {
    others: weapons().filter((w) => w.mode === weapon.mode && w.id !== weapon.id && !w.error),
    exists: fs ? (path) => fs.exists(path) : undefined,
    // Singleplayer knows only this one
    animTypes: weapon.mode === 'mp' ? animTypes() : new Set(['none']),
  });
});

const words = (read: (file: WeaponFile) => string) =>
  createMemo(() => [...new Set(weapons().map((w) => read(w.file)))].toSorted());
export const weaponClasses = words(weaponClass);
export const weaponTypes = words(weaponType);
export const customWeaponCount = createMemo(() => weapons().filter((w) => w.isCustom).length);
/** The switch counts only while there are mods, or releasing them would leave an empty list. */
const onlyMods = () => filters().mods && customWeaponCount() > 0;

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const filteredWeapons = createMemo<readonly Weapon[]>(() => {
  const f = filters();
  const list = weapons().filter(
    (w) =>
      (f.mode === 'all' || w.mode === f.mode) &&
      (!f.class || weaponClass(w.file) === f.class) &&
      (!f.type || weaponType(w.file) === f.type) &&
      (!f.team || w.teams.includes(f.team)) &&
      (!onlyMods() || w.isCustom) &&
      matchesWeapon(w, f.q),
  );
  const stat = statById.get(f.sort);
  const byName = (a: Weapon, b: Weapon) =>
    Number(b.isCustom) - Number(a.isCustom) || compareText(a.id, b.id);
  if (!stat) return list.toSorted(byName);
  // The best first, weapons without the number last
  const sign = stat.better === 'less' ? 1 : -1;
  const none = Number.POSITIVE_INFINITY;
  const key = new Map(list.map((w) => [w, (stat.value(w.file, w.mode) ?? none * sign) * sign]));
  return list.toSorted((a, b) => {
    const x = key.get(a) ?? none;
    const y = key.get(b) ?? none;
    return x === y ? compareText(a.id, b.id) : x < y ? -1 : 1;
  });
});

let loadGen = 0;

async function readWeapon(
  fs: GameFileSystem,
  path: string,
  names: ReadonlyMap<string, string>,
): Promise<Weapon> {
  const origin = fs.origin(path);
  const id = path.slice('weapons/'.length);
  const name = id.slice(3);
  const mode = id.startsWith('sp/') ? 'sp' : 'mp';
  let source = '';
  let error: string | null = null;
  try {
    source = await fs.readText(path);
    if (!source.startsWith(WEAPON_IDENT)) error = `The file does not start with ${WEAPON_IDENT}.`;
  } catch (err) {
    // Still listed, its page says what is wrong
    error = err instanceof Error ? err.message : String(err);
  }
  const file = parseWeapon(source);
  return {
    id,
    name,
    mode,
    path,
    label: names.get(text(file, 'displayName')) ?? name,
    teams: teamsOf(id),
    isCustom: isCustomOrigin(origin),
    sourceName:
      origin?.kind === 'archive'
        ? (origin.archive.split('/').pop()?.replace(/#\d+$/, '') ?? origin.archive)
        : (origin?.source ?? 'mod'),
    file,
    error,
  };
}

/** Text of a file that is nice to have: the page works without it. */
async function optionalText(fs: GameFileSystem, path: string): Promise<string> {
  return (await fs.tryReadText(path).catch(() => undefined)) ?? '';
}

function weaponNames(source: string): ReadonlyMap<string, string> {
  try {
    return parseLocalizedStrings('weapon.str', source, true);
  } catch {
    return new Map();
  }
}

/** Reads every weapon file, stock and mods. Called again when the mods change and by Retry. */
export async function loadWeapons(): Promise<void> {
  const gen = ++loadGen;
  if (untrack(weapons).length === 0) setWeaponsStatus('loading');
  const fs = await initGameFiles();
  if (gen !== loadGen) return;
  // Folders of other games or tools are no weapons of this one
  const paths = fs?.list('weapons/').filter((p) => /^weapons\/[ms]p\/[^/]+$/.test(p)) ?? [];
  if (!fs || paths.length === 0) {
    setWeapons([]);
    setWeaponsStatus('error');
    return;
  }
  const [strings, types] = await Promise.all([
    optionalText(fs, 'localizedstrings/weapon.str'),
    optionalText(fs, 'mp/playeranimtypes.txt'),
  ]);
  const names = weaponNames(strings);
  const list = await Promise.all(paths.map((path) => readWeapon(fs, path, names)));
  if (gen !== loadGen) return;
  setAnimTypes(types ? new Set(types.toLowerCase().split(/\s+/).filter(Boolean)) : undefined);
  setWeapons(list);
  setWeaponsStatus('ready');
}

export function syncWeaponsFromLocation(): void {
  const params = new URLSearchParams(window.location.search);
  const get = (name: string) => params.get(name) ?? '';
  const mode = get('mode');
  const tab = get('tab');
  setFilters({
    q: get('q'),
    mode: mode === 'mp' || mode === 'sp' ? mode : 'all',
    class: get('class'),
    type: get('type'),
    team: TEAMS.some((t) => t.id === get('team')) ? get('team') : '',
    mods: get('mods') === '1',
    sort: statById.has(get('sort')) ? get('sort') : 'name',
  });
  setSelectedId(params.get('weapon') ?? params.get('inspect'));
  setCompareId(params.get('vs'));
  setWeaponTab(tab === 'fields' || tab === 'files' ? tab : 'stats');
}

export function weaponsSearch(): string {
  const f = filters();
  const params = new URLSearchParams();
  const set = (name: string, value: string | null | undefined) => {
    if (value) params.set(name, value);
  };
  set('q', f.q.trim());
  set('mode', f.mode === 'all' ? '' : f.mode);
  set('class', f.class);
  set('type', f.type);
  set('team', f.team);
  set('mods', onlyMods() ? '1' : '');
  set('sort', f.sort === 'name' ? '' : f.sort);
  set('weapon', originalWeapon()?.id ?? selectedId());
  set('vs', findWeapon(compareId())?.id ?? compareId());
  set('tab', weaponTab() === 'stats' ? '' : weaponTab());
  return params.toString().replaceAll('%2F', '/');
}
