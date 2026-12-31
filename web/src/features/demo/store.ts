import { createMemo, createSignal } from 'solid-js';
import {
  REPORT,
  createMatchObserver,
  sighting,
  type DemoPlayer,
  type Group,
  type MatchKill,
  type MatchReport,
  type MatchRound,
} from '@cod2-studio/analytics';
import { DemoPlayback } from '@cod2-web/cgame';
import {
  clipRange,
  currentTime,
  demoStart,
  play,
  seek,
  setClip,
  setDemoTimes,
  setDriver,
  time,
  type Clip,
} from './clock';
import { TRACKS, createTrackObserver, type PlayerTracks } from './playerTrack';
import { MAX_DEMO_BYTES, demoNameOf, fetchDemo, isDemoName, parseDemoUrl } from './remoteDemo';

export interface OpenDemo {
  readonly name: string;
  /** Where it was downloaded from, null for a file of the visitor. */
  readonly url: string | null;
  readonly bytes: Uint8Array;
  readonly playback: DemoPlayback;
  readonly report: MatchReport;
  readonly tracks: PlayerTracks;
}

export interface DemoLoading {
  readonly name: string;
  readonly step: 'download' | 'read';
  readonly fraction: number | null;
  readonly map: string;
}

/** Shown around a kill: enough to see how it came about. */
const BEFORE_KILL_MS = 3000;
const AFTER_KILL_MS = 4000;

const [demo, setDemo] = createSignal<OpenDemo | null>(null);
/** Every demo that is open, read once. One of them is shown. */
const [demos, setDemos] = createSignal<readonly OpenDemo[]>([]);
const [loading, setLoading] = createSignal<DemoLoading | null>(null);
const [demoError, setDemoError] = createSignal<string | null>(null);
const [pickedPlayer, setPickedPlayer] = createSignal<number | null>(null);
const [pickedRound, setPickedRound] = createSignal<number | null>(null);
export {
  demo,
  demoError,
  demos,
  loading,
  pickedPlayer,
  pickedRound,
  setPickedPlayer,
  setPickedRound,
};

/** Where the visitor left a demo. */
interface Place {
  readonly time: number;
  readonly clip: Clip;
  readonly player: number | null;
  readonly round: number | null;
}
const places = new WeakMap<OpenDemo, Place>();

// Signals change after the current task, so the list is also in plain variables
let list: readonly OpenDemo[] = [];
let shown: OpenDemo | null = null;
let run = 0;
/** Demos are opened one after the other. Only a cancel makes the waiting ones old. */
let generation = 0;
let tail: Promise<unknown> = Promise.resolve();
let download: AbortController | null = null;

const createWorker = () =>
  new Worker(new URL('./demoScan.worker.ts', import.meta.url), { type: 'module' });

/** Shows an open demo where it was left. */
export function showDemo(next: OpenDemo | null): void {
  if (next === shown) return;
  if (shown) {
    places.set(shown, {
      time: currentTime(),
      clip: clipRange(),
      player: pickedPlayer(),
      round: pickedRound(),
    });
  }
  play(false);
  // The 3D view takes over again when it has the other demo
  setDriver(null);
  shown = next;
  const place = next && places.get(next);
  if (next) setDemoTimes(next.report.start, next.report.end);
  if (place) {
    setClip(place.clip);
    seek(place.time);
  }
  setPickedPlayer(place?.player ?? null);
  setPickedRound(place?.round ?? null);
  setDemo(next);
}

function setList(next: readonly OpenDemo[]): void {
  list = next;
  setDemos(next);
}

async function readDemo(
  id: number,
  name: string,
  url: string | null,
  bytes: Uint8Array,
  isShown: boolean,
) {
  let map = '';
  const show = (fraction: number) => {
    if (id === run) setLoading({ name, step: 'read', fraction, map });
  };
  show(0);
  const playback = await DemoPlayback.open(bytes, {
    worker: createWorker,
    observers: () => [createMatchObserver(), createTrackObserver()],
    onStart: (mapname) => {
      map = mapname;
    },
    onProgress: (read, total) => show(read / total),
  });
  if (id !== run) return;
  const { info } = playback;
  if (!info.mapname || !info.snapshots) {
    throw new Error(`${name} is not a Call of Duty 2 demo, or it is damaged from the start.`);
  }
  const report = info.extras[REPORT] as MatchReport;
  const tracks = info.extras[TRACKS] as PlayerTracks;
  const read = { name, url, bytes, playback, report, tracks };
  setList([...list, read]);
  if (isShown || !shown) showDemo(read);
}

async function open(task: (id: number, signal: AbortSignal) => Promise<void>): Promise<boolean> {
  const id = ++run;
  download = new AbortController();
  try {
    await task(id, download.signal);
    return id === run;
  } catch (err) {
    if (id === run) setDemoError(err instanceof Error ? err.message : String(err));
    return false;
  } finally {
    if (id === run) setLoading(null);
  }
}

function queue(task: Parameters<typeof open>[0]): Promise<boolean> {
  const own = generation;
  const turn = tail.then(() => own === generation && open(task));
  tail = turn;
  return turn;
}

/** Opens files and shows the first. One that is open already is not read again. */
export async function openDemoFiles(files: readonly File[]): Promise<void> {
  setDemoError(null);
  const turns = files.map((file, i) =>
    queue(async (id) => {
      const known = list.find(
        (d) => !d.url && d.name === file.name && d.bytes.length === file.size,
      );
      if (known) {
        if (i === 0) showDemo(known);
        return;
      }
      if (!isDemoName(file.name)) throw new Error(`${file.name} is not a .dm_1 demo.`);
      if (file.size > MAX_DEMO_BYTES) throw new Error(`${file.name} is larger than 100 MB.`);
      await readDemo(id, file.name, null, new Uint8Array(await file.arrayBuffer()), i === 0);
    }),
  );
  await Promise.all(turns);
}

export function openDemoUrl(text: string): Promise<boolean> {
  setDemoError(null);
  return queue(async (id, signal) => {
    const url = parseDemoUrl(text, window.location.origin);
    const known = list.find((d) => d.url === url.href);
    if (known) {
      showDemo(known);
      return;
    }
    const name = demoNameOf(url);
    const show = (fraction: number | null) => {
      if (id === run) setLoading({ name, step: 'download', fraction, map: '' });
    };
    show(null);
    const bytes = await fetchDemo(url, (read, all) => show(all ? read / all : null), signal);
    if (id === run) await readDemo(id, name, url.href, bytes, true);
  });
}

export function cancelOpen(): void {
  run++;
  generation++;
  tail = Promise.resolve();
  download?.abort();
  setLoading(null);
}

/** Closes the shown demo. The one next to it is shown. */
export function closeDemo(): void {
  const at = list.findIndex((d) => d === shown);
  if (at < 0) return;
  const rest = list.toSpliced(at, 1);
  setList(rest);
  setDemoError(null);
  showDemo(rest[Math.min(at, rest.length - 1)] ?? null);
}

export const report = createMemo(() => demo()?.report ?? null);

const NOBODY = 'Unknown';
export const playerName = (r: MatchReport, id: number) => r.players[id]?.name ?? NOBODY;
export const groupOf = (r: MatchReport, id: number): Group => r.players[id]?.group ?? 0;

/** The client number of a player at a time, null while they were not connected. */
export const clientOf = (r: MatchReport, id: number, t: number): number | null =>
  r.players[id]?.sessions.find((s) => t >= s.start && t <= s.end)?.client ?? null;

/** Who had a client number at a time. */
export const playerAt = (r: MatchReport, client: number, t: number): DemoPlayer | null =>
  r.players.find((p) => clientOf(r, p.id, t) === client) ?? null;

/** Where a player was seen last on the map of a time, or is seen first. Null when they never are. */
export function lastPlace(r: MatchReport, id: number, t: number) {
  const map = r.maps.findLast((m) => m.start <= t) ?? r.maps[0];
  const before = sighting(r.tracks, id, t, -1);
  if (before && before.time >= map.start) return before;
  const after = sighting(r.tracks, id, t, 1);
  return after && after.time <= map.end ? after : null;
}

/** The last round that started by `t`, -1 before the first. */
const roundIndexAt = (r: MatchReport, t: number) =>
  r.rounds.findLastIndex((round) => round.start <= t);

const nowRound = createMemo(() => {
  const r = report();
  return r ? roundIndexAt(r, time()) : -1;
});
/** The round being played now. */
export const currentRound = createMemo<MatchRound | null>(
  () => report()?.rounds[nowRound()] ?? null,
);

/** What the list, the map and the heat map count: the picked round and player only. */
export const filteredKills = createMemo<readonly MatchKill[]>(() => {
  const round = pickedRound();
  const player = pickedPlayer();
  return (report()?.kills ?? []).filter(
    (k) =>
      (round === null || k.round === round) &&
      (player === null || k.attacker === player || k.victim === player),
  );
});

export function showMoment(from: number, to = from): void {
  setClip({ from: from - BEFORE_KILL_MS, to: to + AFTER_KILL_MS });
  seek(from - BEFORE_KILL_MS);
  play(true);
}

export function pickRound(index: number | null): void {
  setPickedRound(index);
  const round = index === null ? null : report()?.rounds[index];
  if (round) seek(round.start);
}

export function stepRound(by: 1 | -1): void {
  const r = report();
  if (!r) return;
  const at = roundIndexAt(r, currentTime());
  // Back goes to the start of this round first
  const isLate = at >= 0 && currentTime() - r.rounds[at].start > 2000;
  const next = r.rounds[by > 0 ? at + 1 : isLate ? at : at - 1];
  if (next) seek(next.start);
}

export function stepKill(by: 1 | -1): void {
  const now = currentTime();
  const starts = filteredKills().map((k) => k.time - BEFORE_KILL_MS);
  const next = by > 0 ? starts.find((t) => t > now + 50) : starts.findLast((t) => t < now - 1000);
  if (next !== undefined) seek(next);
}

/** The players of the match, by team and name. */
export const teamPlayers = createMemo<readonly DemoPlayer[]>(() =>
  (report()?.players ?? []).toSorted((a, b) => a.group - b.group || a.name.localeCompare(b.name)),
);

export function stepPlayer(by: 1 | -1): void {
  const list = teamPlayers();
  if (!list.length) return;
  const at = list.findIndex((p) => p.id === pickedPlayer());
  setPickedPlayer(list.at((at < 0 && by < 0 ? 0 : at + by) % list.length)?.id ?? null);
}

/** A link to this moment, null for a demo from the visitor's disk. */
export function momentLink(): string | null {
  const url = demo()?.url;
  if (!url) return null;
  const query = new URLSearchParams({
    demoUrl: url,
    t: ((currentTime() - demoStart()) / 1000).toFixed(1),
  });
  return `${window.location.origin}/demo?${query}`;
}

/** Opens what the address asks for (`?demoUrl=` and `?t=` in seconds). */
export async function openFromAddress(): Promise<void> {
  const query = new URLSearchParams(window.location.search);
  const url = query.get('demoUrl');
  if (!url || list.some((d) => d.url === url)) return;
  const seconds = Number(query.get('t'));
  if ((await openDemoUrl(url)) && seconds > 0) seek(demoStart() + seconds * 1000);
}
