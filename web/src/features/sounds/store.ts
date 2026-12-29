import { createMemo, createSignal } from 'solid-js';
import { SND_CHANNELS } from '@cod2-web/sound';
import { initGameFiles, isCustomOrigin, vfsError } from '../../lib/sources';
import { parseAnimQuery } from '../anims/search';
import {
  buildSoundIndex,
  filterAliases,
  filterFiles,
  mapForAlias,
  soundPath,
  type AliasEntry,
  type MapOption,
  type SoundFile,
  type SoundIndex,
} from './soundIndex';

export type SoundTab = 'aliases' | 'files';
export type GameFilter = 'all' | 'mp' | 'sp';

export const SOUND_SORTS = {
  aliases: [
    { id: 'name', label: 'Sort: name' },
    { id: 'files', label: 'Most files' },
    { id: 'dist', label: 'Heard farthest' },
  ],
  files: [
    { id: 'name', label: 'Sort: name' },
    { id: 'big', label: 'Biggest' },
    { id: 'small', label: 'Smallest' },
    { id: 'used', label: 'Most used' },
  ],
};

const DEFAULT_ALIAS = 'weap_m1garand_fire';

const [soundIndex, setSoundIndex] = createSignal<SoundIndex | null>(null);
const [soundsError, setSoundsError] = createSignal<string | null>(null);
const [soundTab, setSoundTab] = createSignal<SoundTab>('aliases');
const [soundQuery, setSoundQuery] = createSignal('');
const [gameFilter, setGameFilter] = createSignal<GameFilter>('all');
const [channelFilter, setChannelFilter] = createSignal('');
const [folderFilter, setFolderFilter] = createSignal('');
const [loopOnly, setLoopOnly] = createSignal(false);
const [unusedOnly, setUnusedOnly] = createSignal(false);
const [modsOnly, setModsOnly] = createSignal(false);
const [soundSort, setSoundSort] = createSignal('name');
const [selectedAlias, setSelectedAlias] = createSignal<string | null>(null);
const [selectedFile, setSelectedFile] = createSignal<string | null>(null);
const [selectedMap, setSelectedMap] = createSignal<string | null>(null);

export {
  channelFilter,
  folderFilter,
  gameFilter,
  loopOnly,
  modsOnly,
  selectedAlias,
  selectedFile,
  selectedMap,
  setChannelFilter,
  setFolderFilter,
  setGameFilter,
  setLoopOnly,
  setModsOnly,
  setSelectedAlias,
  setSelectedFile,
  setSelectedMap,
  setSoundQuery,
  setSoundSort,
  setUnusedOnly,
  soundIndex,
  soundQuery,
  soundSort,
  soundTab,
  soundsError,
  unusedOnly,
};

let indexedFs: unknown = null;

/** Reads the alias files again when the game files or the mods changed. */
export async function loadSounds(): Promise<void> {
  setSoundsError(null);
  try {
    const fs = await initGameFiles();
    if (!fs) throw new Error(vfsError() ?? 'The game files could not be opened');
    if (fs === indexedFs) return;
    indexedFs = fs;
    const index = await buildSoundIndex(fs, isCustomOrigin);
    if (indexedFs !== fs) return;
    setSoundIndex(index);
    if (!index.aliases.some((a) => a.isCustom) && !index.files.some((f) => f.isCustom)) {
      setModsOnly(false);
    }
  } catch (err) {
    indexedFs = null;
    setSoundIndex(null);
    setSoundsError(err instanceof Error ? err.message : String(err));
  }
}

const terms = createMemo(() => parseAnimQuery(soundQuery()));

export const filteredAliases = createMemo<readonly AliasEntry[]>(() =>
  filterAliases(soundIndex()?.aliases ?? [], {
    terms: terms(),
    game: gameFilter(),
    channel: channelFilter(),
    loop: loopOnly(),
    mods: modsOnly(),
    sort: soundSort(),
  }),
);

export const filteredFiles = createMemo<readonly SoundFile[]>(() =>
  filterFiles(soundIndex()?.files ?? [], {
    terms: terms(),
    folder: folderFilter(),
    unused: unusedOnly(),
    mods: modsOnly(),
    sort: soundSort(),
  }),
);

/** Changes only with the search, a filter or the sort, which put the list back at its top. */
export const soundListKey = createMemo(() =>
  JSON.stringify([
    soundTab(),
    soundQuery(),
    gameFilter(),
    channelFilter(),
    folderFilter(),
    loopOnly(),
    unusedOnly(),
    modsOnly(),
    soundSort(),
  ]),
);

export const activeAlias = createMemo<AliasEntry | null>(() => {
  const index = soundIndex();
  if (!index || soundTab() !== 'aliases') return null;
  const name = selectedAlias();
  if (name) return index.aliasById.get(name.toLowerCase()) ?? null;
  return index.aliasById.get(DEFAULT_ALIAS) ?? index.aliases[0] ?? null;
});

export const activeFile = createMemo<SoundFile | null>(() => {
  const index = soundIndex();
  if (!index || soundTab() !== 'files') return null;
  const path = selectedFile();
  return path ? (index.fileByPath.get(path) ?? null) : (index.files[0] ?? null);
});

export const activeMap = createMemo<MapOption | null>(() => {
  const index = soundIndex();
  const alias = activeAlias();
  return index && alias ? mapForAlias(index, alias, selectedMap()) : null;
});

export function switchSoundTab(tab: SoundTab): void {
  setSoundTab(tab);
  setSoundSort('name');
}

export function hasSoundFilters(): boolean {
  if (soundQuery().trim() || modsOnly()) return true;
  return soundTab() === 'aliases'
    ? gameFilter() !== 'all' || channelFilter() !== '' || loopOnly()
    : folderFilter() !== '' || unusedOnly();
}

export function clearSoundFilters(): void {
  setSoundQuery('');
  setGameFilter('all');
  setChannelFilter('');
  setFolderFilter('');
  setLoopOnly(false);
  setUnusedOnly(false);
  setModsOnly(false);
}

const cleanPath = (path: string) => soundPath(path.trim()).replace(/^\/?sound\//, '');

export function syncSoundsUrl(): void {
  const params = new URLSearchParams(window.location.search);
  // Other pages may send a file as well as an alias in `inspect`
  const inspect = params.get('inspect');
  const inspectsFile = inspect !== null && /[./\\]/.test(inspect);
  const alias = params.get('alias') ?? (inspectsFile ? null : inspect);
  const file = params.get('file') ?? (inspectsFile ? inspect : null);
  const tab = (file && !alias) || params.get('tab') === 'files' ? 'files' : 'aliases';
  setSoundTab(tab);
  setSelectedAlias(alias?.trim() || null);
  setSelectedFile(file ? cleanPath(file) || null : null);
  setSelectedMap(params.get('map'));
  setSoundQuery(params.get('q') ?? '');
  const game = params.get('game');
  setGameFilter(game === 'mp' || game === 'sp' ? game : 'all');
  const channel = params.get('ch') ?? '';
  setChannelFilter((SND_CHANNELS as readonly string[]).includes(channel) ? channel : '');
  setFolderFilter(params.get('folder') ?? '');
  setLoopOnly(params.get('loop') === '1');
  setUnusedOnly(params.get('unused') === '1');
  setModsOnly(params.get('mods') === '1');
  const sort = params.get('sort');
  setSoundSort(SOUND_SORTS[tab].find((s) => s.id === sort)?.id ?? 'name');
}

export function soundsUrlQuery(): string {
  const params = new URLSearchParams();
  const put = (key: string, value: string | null) => {
    if (value) params.set(key, value);
  };
  const files = soundTab() === 'files';
  put('tab', files ? 'files' : null);
  put('q', soundQuery().trim());
  if (files) {
    put('folder', folderFilter());
    put('unused', unusedOnly() ? '1' : null);
  } else {
    put('game', gameFilter() === 'all' ? null : gameFilter());
    put('ch', channelFilter());
    put('loop', loopOnly() ? '1' : null);
  }
  put('mods', modsOnly() ? '1' : null);
  put('sort', soundSort() === 'name' ? null : soundSort());
  if (files) {
    put('file', selectedFile() ?? activeFile()?.path ?? null);
  } else {
    put('alias', selectedAlias() ?? activeAlias()?.name ?? null);
    put('map', selectedMap());
  }
  return params.toString();
}
