import {
  SND_CHANNELS,
  attenuate,
  isChannel3D,
  loadSoundAliases,
  loadSpecIncludes,
  parseCsvRows,
  parseVolumeFalloffCurve,
  parseVolumeModGroups,
  type SndCurve,
  type SoundAlias,
  type SoundAliasTable,
} from '@cod2-web/sound';
import type { FileOrigin } from '@cod2-web/vfs';
import { cmpNum, parseBool, type AnimSearchTerm } from '../anims/search';

/** One `soundaliases/*.csv` file. */
export interface AliasFile {
  readonly name: string;
  readonly header: readonly string[];
  readonly columns: ReadonlyMap<string, number>;
  readonly isCustom: boolean;
}

export interface AliasRow {
  readonly from: AliasFile;
  readonly cells: readonly string[];
  /** The ids of the maps the row is loaded on. */
  readonly maps: ReadonlySet<string>;
}

/** All rows with one alias name. */
export interface AliasEntry {
  readonly name: string;
  readonly id: string;
  readonly rows: readonly AliasRow[];
  /** Paths below `sound/`, lower case. */
  readonly files: readonly string[];
  readonly missing: readonly string[];
  readonly channels: readonly string[];
  readonly loop: boolean;
  readonly distMax: number;
  readonly mp: boolean;
  readonly sp: boolean;
  readonly isCustom: boolean;
}

export interface SoundFile {
  /** Path below `sound/`, lower case. */
  readonly path: string;
  readonly size: number;
  readonly isCustom: boolean;
  readonly users: readonly AliasEntry[];
}

export interface MapOption {
  readonly id: string;
  readonly label: string;
  /** 'none' for a map that a loadspec names and the game files do not have. */
  readonly game: 'mp' | 'sp' | 'menu' | 'none';
}

export interface SoundIndex {
  readonly aliases: readonly AliasEntry[];
  readonly aliasById: ReadonlyMap<string, AliasEntry>;
  readonly files: readonly SoundFile[];
  readonly fileByPath: ReadonlyMap<string, SoundFile>;
  readonly folders: readonly string[];
  readonly maps: readonly MapOption[];
  readonly curves: ReadonlyMap<string, SndCurve>;
  readonly volumeModGroups: ReadonlyMap<string, number>;
  readonly problems: readonly string[];
}

/** What the index reads (a `GameFileSystem` fits). */
export interface SoundGameFiles {
  list(folder: string): string[];
  readText(path: string): Promise<string>;
  origin(path: string): FileOrigin | undefined;
}

const FOLDER = 'soundaliases/';
// Com_InitVolumeFalloffCurves: 16, the first is the built-in line
const MAX_CURVES = 15;

export const OTHER_MP = 'other_mp_map';
const OTHER_SP = 'other_sp_map';

export const field = (row: AliasRow, key: string): string =>
  (row.cells[row.from.columns.get(key) ?? -1] ?? '').trim();

/** The game keeps the spaces of a cell and compares file names letter by letter. */
export const SPACED_FILE = 'The game keeps the space and does not find the file';

export function hasSpacedFile(row: AliasRow): boolean {
  const file = row.cells[row.from.columns.get('file') ?? -1] ?? '';
  return file !== file.trim();
}

export const soundPath = (value: string): string => value.replaceAll('\\', '/').toLowerCase();

export function csvLine(cells: readonly string[]): string {
  return cells.map((c) => (/[",\r\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(',');
}

function listMaps(paths: readonly string[]): MapOption[] {
  const mp: MapOption[] = [];
  const sp: MapOption[] = [];
  for (const path of paths) {
    const m = /^maps\/(mp\/)?([^/]+)\.d3dbsp$/.exec(path);
    if (m) (m[1] ? mp : sp).push({ id: m[2], label: m[2], game: m[1] ? 'mp' : 'sp' });
  }
  return [
    ...mp,
    { id: OTHER_MP, label: 'Any other MP map', game: 'mp' },
    ...sp,
    { id: OTHER_SP, label: 'Any other SP map', game: 'sp' },
    { id: 'menu', label: 'Main menu', game: 'menu' },
  ];
}

const specOf = (row: AliasRow) => field(row, 'loadspec').toLowerCase();

/** The maps of loadspecs that match no map of the game files. */
function lostMaps(specs: Iterable<string>, maps: readonly MapOption[]): MapOption[] {
  const ids = [...specs]
    .filter((s) => s && !s.startsWith('!') && mapsOfSpec(s, maps).size === 0)
    .flatMap((s) => s.split(/\s+/));
  return [...new Set(ids)].map((id) => ({ id, label: `${id} (no such map)`, game: 'none' }));
}

function mapsOfSpec(spec: string, maps: readonly MapOption[]): ReadonlySet<string> {
  const on = maps.filter((m) =>
    spec ? loadSpecIncludes(spec, m.id, `all_${m.game}`) : m.game !== 'menu',
  );
  return new Set(on.map((m) => m.id));
}

function readAliasFile(
  name: string,
  text: string,
  isCustom: boolean,
  problems: string[],
): AliasRow[] {
  const rows: AliasRow[] = [];
  let from: AliasFile | null = null;
  for (const cells of parseCsvRows(text)) {
    if (!cells[0] || cells[0].startsWith('#')) continue;
    if (!from) {
      const columns = new Map(cells.map((c, i) => [c.toLowerCase(), i]));
      if (!columns.has('name') || !columns.has('file')) {
        problems.push(`${name}: the "name" or "file" column is missing`);
        return rows;
      }
      from = { name, header: cells, columns, isCustom };
      continue;
    }
    const row = { from, cells, maps: new Set<string>() };
    // The game stops reading the file here
    if (!field(row, 'name') || !field(row, 'file')) {
      problems.push(
        `${name}: "${cells[0]}" has no name or file. The game skips the rest of the file`,
      );
      return rows;
    }
    rows.push(row);
  }
  const spaced = rows.filter(hasSpacedFile).length;
  if (spaced) {
    problems.push(`${name}: rows with a space next to the file name: ${spaced}. ${SPACED_FILE}`);
  }
  return rows;
}

function reach(row: AliasRow): number {
  const min = Number.parseFloat(field(row, 'dist_min')) || 120;
  return Number.parseFloat(field(row, 'dist_max')) || min * 5;
}

function toEntry(
  rows: readonly AliasRow[],
  known: ReadonlySet<string>,
  games: ReadonlyMap<string, MapOption['game']>,
): AliasEntry {
  const files = [...new Set(rows.map((r) => soundPath(field(r, 'file'))))];
  const channels = [...new Set(rows.map((r) => field(r, 'channel').toLowerCase() || 'auto'))];
  const on = new Set(rows.flatMap((r) => [...r.maps].map((id) => games.get(id))));
  const name = field(rows[0], 'name');
  return {
    name,
    id: name.toLowerCase(),
    rows,
    files,
    missing: files.filter((f) => !known.has(f)),
    channels,
    loop: rows.some((r) => field(r, 'loop').toLowerCase() === 'looping'),
    distMax: is3D(channels[0]) ? Math.max(...rows.map(reach)) : 0,
    mp: on.has('mp'),
    sp: on.has('sp'),
    isCustom: rows.some((r) => r.from.isCustom),
  };
}

export function is3D(channel: string): boolean {
  return isChannel3D((SND_CHANNELS as readonly string[]).indexOf(channel));
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export async function buildSoundIndex(
  fs: SoundGameFiles,
  isCustom: (origin: FileOrigin | undefined) => boolean,
): Promise<SoundIndex> {
  const problems: string[] = [];
  const inFolder = fs.list(FOLDER).filter((p) => !p.slice(FOLDER.length).includes('/'));
  const csvPaths = inFolder.filter((p) => p.endsWith('.csv'));
  const curvePaths = inFolder.filter((p) => p.endsWith('.vfcurve'));
  const groupsPath = inFolder.find((p) => p === `${FOLDER}volumemodgroups.def`);
  const [csvTexts, curveTexts, groupsText] = await Promise.all([
    Promise.all(csvPaths.map((p) => fs.readText(p))),
    Promise.all(curvePaths.map((p) => fs.readText(p))),
    groupsPath ? fs.readText(groupsPath) : '',
  ]);

  if (curvePaths.length > MAX_CURVES) {
    problems.push(`More than ${MAX_CURVES} .vfcurve files: the game stops with an error`);
  }
  const curves = new Map<string, SndCurve>();
  curvePaths.forEach((path, i) => {
    const name = path.slice(FOLDER.length, -'.vfcurve'.length);
    const curve = parseVolumeFalloffCurve(name, curveTexts[i], (m) => problems.push(m));
    if (curve) curves.set(name, curve);
  });

  const rows = csvPaths.flatMap((path, i) =>
    readAliasFile(path.slice(FOLDER.length), csvTexts[i], isCustom(fs.origin(path)), problems),
  );
  const specs = new Set(rows.map(specOf));
  const maps = listMaps(fs.list('maps/'));
  maps.push(...lostMaps(specs, maps));
  const mapsBySpec = new Map([...specs].map((s) => [s, mapsOfSpec(s, maps)]));

  const byName = new Map<string, AliasRow[]>();
  for (const read of rows) {
    const row = { ...read, maps: mapsBySpec.get(specOf(read)) ?? read.maps };
    const id = field(row, 'name').toLowerCase();
    const list = byName.get(id);
    if (list) list.push(row);
    else byName.set(id, [row]);
  }

  const paths = fs.list('sound/').map((p) => p.slice('sound/'.length));
  const known = new Set(paths);
  const games = new Map(maps.map((m) => [m.id, m.game]));
  const aliases = [...byName.values()]
    .map((list) => toEntry(list, known, games))
    .toSorted((a, b) => compareText(a.id, b.id));

  const users = new Map<string, AliasEntry[]>();
  for (const a of aliases) {
    for (const f of a.files) {
      const list = users.get(f);
      if (list) list.push(a);
      else users.set(f, [a]);
    }
  }
  const files = paths.map((path): SoundFile => {
    const origin = fs.origin(`sound/${path}`);
    const size = origin?.kind === 'archive' ? origin.entry.size : (origin?.file.size ?? 0);
    return { path, size, isCustom: isCustom(origin), users: users.get(path) ?? [] };
  });

  return {
    aliases,
    aliasById: new Map(aliases.map((a) => [a.id, a])),
    files,
    fileByPath: new Map(files.map((f) => [f.path, f])),
    folders: [...new Set(paths.filter((p) => p.includes('/')).map((p) => p.split('/')[0]))],
    maps,
    curves,
    volumeModGroups: parseVolumeModGroups(groupsText),
    problems,
  };
}

/** A map where the alias has rows: the wanted one, else the first of the list. */
export function mapForAlias(
  index: SoundIndex,
  entry: AliasEntry,
  wanted: string | null,
): MapOption | null {
  const on = index.maps.filter((m) => entry.rows.some((r) => r.maps.has(m.id)));
  return on.find((m) => m.id === wanted) ?? on[0] ?? null;
}

export interface LoadedAlias {
  readonly table: SoundAliasTable;
  /** What the game made of each row, for the rows it kept. */
  readonly byRow: ReadonlyMap<AliasRow, SoundAlias>;
  readonly problems: readonly string[];
}

/** Loads the rows of an alias, and of its secondary aliases, the way the game does on a map. */
export function loadAliasOnMap(index: SoundIndex, entry: AliasEntry, map: MapOption): LoadedAlias {
  const rows = [...entry.rows];
  for (const id of new Set(
    entry.rows.map((r) => field(r, 'secondaryaliasname').toLowerCase()).filter(Boolean),
  )) {
    if (id !== entry.id) rows.push(...(index.aliasById.get(id)?.rows ?? []));
  }

  const texts = new Map<AliasFile, string[]>();
  for (const row of rows.filter((r) => r.maps.has(map.id))) {
    const lines = texts.get(row.from) ?? [csvLine(row.from.header)];
    lines.push(csvLine(row.cells));
    texts.set(row.from, lines);
  }
  const problems: string[] = [];
  const table = loadSoundAliases(
    [...texts].map(([from, lines]) => ({ name: from.name, text: lines.join('\n') })),
    {
      map: map.id,
      allSpec: `all_${map.game}`,
      volumeModGroups: index.volumeModGroups,
      curves: index.curves,
      onWarning: (m) =>
        problems.push(
          /Volume (Mod Group|Falloff Curve)/.test(m) ? `${m}: the game stops with this error` : m,
        ),
    },
  );

  // The loaded aliases come in sequence order and lose their sequence number
  const left = entry.rows
    .filter((r) => r.maps.has(map.id))
    .toSorted(
      (a, b) =>
        (Number.parseInt(field(a, 'sequence'), 10) || 0) -
        (Number.parseInt(field(b, 'sequence'), 10) || 0),
    );
  const byRow = new Map<AliasRow, SoundAlias>();
  for (const alias of table.find(entry.name)?.entries ?? []) {
    const at = left.findIndex(
      (r) => r.from.name === alias.source && field(r, 'file') === alias.file,
    );
    if (at >= 0) byRow.set(left.splice(at, 1)[0], alias);
  }
  return { table, byRow, problems: [...new Set(problems)] };
}

/** The volume of a 3D sound at a distance, 0..1. The game does not start it beyond dist_max. */
export function volumeAt(alias: SoundAlias, distance: number): number {
  if (distance > alias.distMax) return 0;
  return attenuate(alias.volumeFalloffCurve, distance, alias.distMin, alias.distMax);
}

export interface ScriptLine {
  readonly code: string;
  readonly hint: string;
}

/** Script calls that work for this alias on this map. */
export function scriptLines(name: string, alias: SoundAlias, map: MapOption): ScriptLine[] {
  const q = `"${name}"`;
  if (map.game === 'menu') {
    return [{ code: `play ${q};`, hint: 'In an action of a .menu file' }];
  }
  const lines: ScriptLine[] = [
    { code: `self playSound(${q});`, hint: 'Plays it once on this entity' },
  ];
  if (map.game === 'sp') {
    lines.push({
      code: `self playSound(${q}, "sounddone");\nself waittill("sounddone");`,
      hint: 'Waits until the sound has ended. Single player only',
    });
  }
  if (alias.loop) {
    lines.push({
      code: `self playLoopSound(${q});`,
      hint: 'Keeps the looping sound on this entity until stopLoopSound',
    });
    lines.push({ code: 'self stopLoopSound();', hint: 'Stops the looping sound of this entity' });
  }
  lines.push(
    { code: `player playLocalSound(${q});`, hint: 'Only this player hears it' },
    {
      code: `self playSoundAsMaster(${q});`,
      hint: 'Like playSound, but sounds marked as slave get quieter while it plays',
    },
  );
  if (!isChannel3D(alias.channel) && alias.type === 'streamed') {
    lines.push(
      { code: `ambientPlay(${q}, 2);`, hint: 'Background sound for everyone, fades in for 2 s' },
      { code: 'ambientStop(2);', hint: 'Fades the background sound out for 2 s' },
      { code: `musicPlay(${q});`, hint: 'Plays it as the music for everyone' },
      { code: 'musicStop(2);', hint: 'Fades the music out for 2 s' },
    );
  }
  return lines;
}

function matchesAll(terms: readonly AnimSearchTerm[], match: (t: AnimSearchTerm) => boolean) {
  return terms.every((t) => match(t) !== t.negate);
}

function flag(term: AnimSearchTerm, value: boolean): boolean {
  return parseBool(term.value) === value;
}

const inColumn = (entry: AliasEntry, key: string, value: string) =>
  entry.rows.some((r) => field(r, key).toLowerCase().includes(value));

function matchesAlias(entry: AliasEntry, term: AnimSearchTerm): boolean {
  const v = term.value;
  switch (term.key) {
    case null:
      return entry.id.includes(v) || entry.files.some((f) => f.includes(v));
    case 'name':
      return entry.id.includes(v);
    case 'file':
      return entry.files.some((f) => f.includes(v));
    case 'files':
      return cmpNum(entry.files.length, term.op, term.num);
    case 'dist':
      return entry.distMax > 0 && cmpNum(entry.distMax, term.op, term.num);
    case 'channel':
      return entry.channels.includes(v);
    case 'type':
      return entry.rows.some((r) => (field(r, 'type').toLowerCase() || 'loaded') === v);
    case 'curve':
      return inColumn(entry, 'volumefalloffcurve', v);
    case 'second':
      return inColumn(entry, 'secondaryaliasname', v);
    case 'in':
      return entry.rows.some((r) => r.from.name.includes(v));
    case 'map':
      return entry.rows.some((r) => r.maps.has(v));
    case 'loop':
      return flag(term, entry.loop);
    case 'mods':
      return flag(term, entry.isCustom);
    case 'missing':
      return flag(term, entry.missing.length > 0);
    default:
      return false;
  }
}

function matchesFile(file: SoundFile, term: AnimSearchTerm): boolean {
  switch (term.key) {
    case null:
    case 'file':
      return file.path.includes(term.value);
    case 'alias':
      return file.users.some((a) => a.id.includes(term.value));
    case 'size':
      return cmpNum(file.size / 1024, term.op, term.num);
    case 'used':
      return flag(term, file.users.length > 0);
    case 'mods':
      return flag(term, file.isCustom);
    default:
      return false;
  }
}

export type AliasSort = 'name' | 'files' | 'dist';
export type FileSort = 'name' | 'big' | 'small' | 'used';

export interface AliasFilter {
  readonly terms: readonly AnimSearchTerm[];
  readonly game: 'all' | 'mp' | 'sp';
  readonly channel: string;
  readonly loop: boolean;
  readonly mods: boolean;
  readonly sort: string;
}

export function filterAliases(all: readonly AliasEntry[], f: AliasFilter): AliasEntry[] {
  const list = all.filter(
    (a) =>
      (f.game === 'all' || a[f.game]) &&
      (!f.channel || a.channels.includes(f.channel)) &&
      (!f.loop || a.loop) &&
      (!f.mods || a.isCustom) &&
      matchesAll(f.terms, (t) => matchesAlias(a, t)),
  );
  // The list comes sorted by name and a sort keeps that order between equals
  if (f.sort === 'files') return list.toSorted((a, b) => b.files.length - a.files.length);
  if (f.sort === 'dist') return list.toSorted((a, b) => b.distMax - a.distMax);
  return list;
}

export interface FileFilter {
  readonly terms: readonly AnimSearchTerm[];
  readonly folder: string;
  readonly unused: boolean;
  readonly mods: boolean;
  readonly sort: string;
}

export function filterFiles(all: readonly SoundFile[], f: FileFilter): SoundFile[] {
  const list = all.filter(
    (s) =>
      (!f.folder || s.path.startsWith(`${f.folder}/`)) &&
      (!f.unused || s.users.length === 0) &&
      (!f.mods || s.isCustom) &&
      matchesAll(f.terms, (t) => matchesFile(s, t)),
  );
  if (f.sort === 'big') return list.toSorted((a, b) => b.size - a.size);
  if (f.sort === 'small') return list.toSorted((a, b) => a.size - b.size);
  if (f.sort === 'used') return list.toSorted((a, b) => b.users.length - a.users.length);
  return list;
}
