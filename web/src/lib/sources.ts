import { createSignal } from 'solid-js';
import type { FileOrigin, FolderSource, GameFileSystem } from '@cod2-web/vfs';
import type { GameSource } from '@cod2-web/engine';
import { isStockArchiveName } from './taxonomy';

export type VfsStatus = 'idle' | 'loading' | 'ready' | 'error';
export type VfsKind = 'none' | 'http' | 'session';

export interface ActiveGameSource {
  readonly base: GameSource;
  readonly overlays: readonly File[];
}

export const ASSET_BASE_URL =
  typeof import.meta.env.VITE_ASSET_BASE_URL === 'string' &&
  import.meta.env.VITE_ASSET_BASE_URL.length > 0
    ? import.meta.env.VITE_ASSET_BASE_URL
    : '/assets-dist';

export const GAME_FILES_URL =
  typeof import.meta.env.VITE_GAME_FILES_URL === 'string' &&
  import.meta.env.VITE_GAME_FILES_URL.length > 0
    ? import.meta.env.VITE_GAME_FILES_URL
    : '/game';

const [vfsStatus, setVfsStatus] = createSignal<VfsStatus>('idle');
const [vfsKind, setVfsKind] = createSignal<VfsKind>('none');
const [vfsArchiveCount, setVfsArchiveCount] = createSignal<number>(0);
const [vfsFileCount, setVfsFileCount] = createSignal<number>(0);
const [vfsError, setVfsError] = createSignal<string | null>(null);
const [vfsRevision, setVfsRevision] = createSignal<number>(0);
const [customIwds, setCustomIwds] = createSignal<readonly File[]>([]);
const [modModalOpen, setModModalOpen] = createSignal<boolean>(false);

export {
  customIwds,
  modModalOpen,
  vfsArchiveCount,
  vfsError,
  vfsFileCount,
  vfsKind,
  vfsRevision,
  vfsStatus,
};

let activeFs: GameFileSystem | null = null;
let stockHttpAvailable = false;
let sessionOverlayFiles: File[] = [];
let initPromise: Promise<GameFileSystem | null> | null = null;
let mountGeneration = 0;

export function openModModal(): void {
  setModModalOpen(true);
}

export function closeModModal(): void {
  setModModalOpen(false);
}

function normalizedGameUrl(): string {
  const base = GAME_FILES_URL.endsWith('/') ? GAME_FILES_URL : `${GAME_FILES_URL}/`;
  return typeof window !== 'undefined' ? new URL(base, window.location.href).href : base;
}

async function openCombinedVfs(includeStockHttp: boolean): Promise<GameFileSystem | null> {
  const gen = ++mountGeneration;
  const overlays = [...sessionOverlayFiles];

  if (!includeStockHttp && overlays.length === 0) {
    activeFs = null;
    setVfsKind('none');
    setVfsArchiveCount(0);
    setVfsFileCount(0);
    setVfsStatus('idle');
    setVfsError(null);
    setVfsRevision((r) => r + 1);
    return null;
  }

  setVfsStatus('loading');
  setVfsError(null);

  try {
    const vfsMod = await import('@cod2-web/vfs');
    if (gen !== mountGeneration) return null;

    const folders: FolderSource[] = [];
    if (includeStockHttp) {
      folders.push(vfsMod.httpSource(GAME_FILES_URL));
    }
    if (overlays.length > 0) {
      folders.push(
        vfsMod.fileListSource(overlays, includeStockHttp ? 'Custom Mods' : 'Session IWDs'),
      );
    }

    const fs = await vfsMod.GameFileSystem.open(folders);
    if (gen !== mountGeneration) return null;

    activeFs = fs;
    if (includeStockHttp) stockHttpAvailable = true;
    setVfsKind(includeStockHttp ? 'http' : 'session');
    setVfsArchiveCount(fs.archiveFiles().length);
    setVfsFileCount(fs.size);
    setVfsStatus('ready');
    setVfsRevision((r) => r + 1);
    return fs;
  } catch (err) {
    if (gen !== mountGeneration) return null;
    if (includeStockHttp) {
      stockHttpAvailable = false;
      if (overlays.length > 0) {
        return openCombinedVfs(false);
      }
    }
    activeFs = null;
    setVfsKind('none');
    setVfsArchiveCount(0);
    setVfsFileCount(0);
    setVfsStatus('idle');
    setVfsError(err instanceof Error ? err.message : String(err));
    setVfsRevision((r) => r + 1);
    return null;
  }
}

export async function initGameFiles(): Promise<GameFileSystem | null> {
  if (activeFs) return activeFs;
  if (initPromise) return initPromise;
  initPromise = openCombinedVfs(true).finally(() => {
    initPromise = null;
  });
  return initPromise;
}

export async function addCustomIwds(input: FileList | readonly File[]): Promise<number> {
  const incoming = Array.from(input).filter((f) => f.name.toLowerCase().endsWith('.iwd'));
  if (incoming.length === 0) return 0;

  const byName = new Map<string, File>();
  for (const f of sessionOverlayFiles) byName.set(f.name.toLowerCase(), f);
  for (const f of incoming) byName.set(f.name.toLowerCase(), f);

  sessionOverlayFiles = [...byName.values()];
  setCustomIwds(sessionOverlayFiles);
  await openCombinedVfs(stockHttpAvailable || !activeFs);
  return incoming.length;
}

export async function removeCustomIwd(name: string): Promise<void> {
  const low = name.toLowerCase();
  const next = sessionOverlayFiles.filter((f) => f.name.toLowerCase() !== low);
  if (next.length === sessionOverlayFiles.length) return;
  sessionOverlayFiles = next;
  setCustomIwds(sessionOverlayFiles);
  await openCombinedVfs(stockHttpAvailable);
}

export async function clearCustomIwds(): Promise<void> {
  if (sessionOverlayFiles.length === 0) return;
  sessionOverlayFiles = [];
  setCustomIwds([]);
  await openCombinedVfs(stockHttpAvailable);
}

export function getActiveGameFs(): GameFileSystem | null {
  return activeFs;
}

export function getActiveGameSource(): ActiveGameSource | null {
  const overlays = [...sessionOverlayFiles];
  if (stockHttpAvailable) {
    return { base: { url: normalizedGameUrl() }, overlays };
  }
  if (overlays.length > 0) {
    return { base: { files: overlays }, overlays: [] };
  }
  return null;
}

export async function readGameFile(path: string): Promise<Uint8Array | null> {
  const fs = activeFs ?? (await initGameFiles());
  if (!fs) return null;
  const data = await fs.tryRead(path);
  return data ?? null;
}

export async function readGameText(path: string): Promise<string | null> {
  const fs = activeFs ?? (await initGameFiles());
  if (!fs) return null;
  const text = await fs.tryReadText(path);
  return text ?? null;
}

/**
 * Distinguishes session-mounted mod/map `.iwd` files from built-in stock CoD2 files.
 */
export function isCustomOrigin(origin: FileOrigin | undefined): boolean {
  if (!origin) return false;
  if (origin.source === 'Custom Mods' || origin.source === 'Session IWDs') return true;
  if (origin.kind === 'archive') {
    const archiveFile = origin.archive.split('/').pop()?.replace(/#\d+$/, '') ?? origin.archive;
    return !isStockArchiveName(archiveFile);
  }
  const src = origin.source;
  if (src.startsWith('/') || src.startsWith('http://') || src.startsWith('https://')) {
    return false;
  }
  return true;
}
