import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { isChannel3D, type SoundAlias } from '@cod2-web/sound';
import { navigationRevision } from '../../app/registry';
import { IconDownload, IconPlay, IconRefresh } from '../../components/Icons';
import { spacePressesFocused } from '../../lib/focus';
import { readGameFile, vfsRevision } from '../../lib/sources';
import { BUTTON, FIELD, Toggle } from '../effects/parts';
import { DistancePanel } from './DistancePanel';
import {
  MissingSound,
  loadClip,
  playTime,
  playing,
  setListenDistance,
  setVolume,
  startSound,
  stopSound,
  volume,
  wakeAudio,
  type Part,
} from './player';
import { RowTable } from './RowTable';
import { SoundCatalog, activeItem, soundItems, type SoundItem } from './SoundCatalog';
import { loadAliasOnMap, soundPath, volumeAt, type AliasRow } from './soundIndex';
import { AliasInspector, FileInspector } from './SoundInspector';
import {
  activeAlias,
  activeFile,
  activeMap,
  loadSounds,
  selectedAlias,
  selectedFile,
  setSelectedAlias,
  setSelectedFile,
  setSelectedMap,
  soundIndex,
  soundTab,
  soundsError,
  soundsUrlQuery,
  syncSoundsUrl,
} from './store';

/** What is ready to play: the row and what the game made of it, null for a file. */
interface Cue {
  readonly row: AliasRow | null;
  readonly alias: SoundAlias | null;
  readonly parts: readonly Part[];
}

interface CueError {
  readonly text: string;
  readonly canRetry: boolean;
  readonly row?: AliasRow;
}

const between = (min: number, max: number) => min + (max - min) * Math.random();

const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;

async function aliasPart(alias: SoundAlias, loop: boolean): Promise<Part> {
  return {
    clip: await loadClip(soundPath(alias.file)),
    volume: between(alias.volMin, alias.volMax),
    rate: between(alias.pitchMin, alias.pitchMax),
    delay: alias.startDelay / 1000,
    loop: alias.loop || loop,
    atDistance: isChannel3D(alias.channel) ? (d) => volumeAt(alias, d) : () => 1,
  };
}

function skipMissing(err: unknown): null {
  if (err instanceof MissingSound) return null;
  throw err;
}

async function filePart(path: string, loop: boolean): Promise<Part> {
  return {
    clip: await loadClip(path),
    volume: 1,
    rate: 1,
    delay: 0,
    loop,
    atDistance: () => 1,
  };
}

async function saveFile(path: string): Promise<void> {
  const bytes = await readGameFile(`sound/${path}`);
  if (!bytes) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
  link.download = path.split('/').pop() ?? path;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

function Status() {
  return (
    <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <Show when={soundsError()} fallback={<p>Loading sounds...</p>}>
        {(error) => (
          <>
            <p>The list of sounds could not be loaded.</p>
            <code class="text-[12px] text-red">{error()}</code>
            <button
              type="button"
              title="Try loading the sound alias files again"
              onClick={() => void loadSounds()}
              class={BUTTON}
            >
              Retry
            </button>
          </>
        )}
      </Show>
    </div>
  );
}

function Waveform(props: { part: Part; time: number; onSeek: (time: number) => void }) {
  const shape = createMemo(() => {
    const { peaks } = props.part.clip;
    const top = Array.from(peaks, (p, i) => `${i},${50 - p * 48}`);
    const bottom = Array.from(peaks, (p, i) => `${i},${50 + p * 48}`).toReversed();
    return [...top, ...bottom].join(' ');
  });
  const length = () => props.part.clip.buffer.duration;
  const done = () => (props.time / length()) * 100;

  return (
    <div class="relative h-24 overflow-hidden rounded border border-border bg-bg-0 focus-within:border-accent">
      <svg
        viewBox="0 0 599 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        class="absolute inset-0 h-full w-full"
      >
        <polygon points={shape()} stroke-width="0.6" class="fill-text-2 stroke-text-2" />
      </svg>
      <svg
        viewBox="0 0 599 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        class="absolute inset-0 h-full w-full"
        style={{ 'clip-path': `inset(0 ${100 - done()}% 0 0)` }}
      >
        <polygon points={shape()} stroke-width="0.6" class="fill-accent stroke-accent" />
      </svg>
      <span class="absolute inset-y-0 w-px bg-accent" style={{ left: `${done()}%` }} />
      <input
        type="range"
        min="0"
        max={length()}
        step="0.01"
        value={props.time}
        aria-label="Position"
        title="Click to play from here"
        onInput={(e) => props.onSeek(e.currentTarget.valueAsNumber)}
        class="absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0"
      />
    </div>
  );
}

export default function SoundsView() {
  const [autoplay, setAutoplay] = createSignal(true);
  const [loop, setLoop] = createSignal(false);
  const [distance, setDistance] = createSignal(0);
  const [cue, setCue] = createSignal<Cue | null>(null);
  const [cueError, setCueError] = createSignal<CueError | null>(null);
  let cueRun = 0;
  let playNext = false;

  const loaded = createMemo(() => {
    const index = soundIndex();
    const entry = activeAlias();
    const map = activeMap();
    return index && entry && map ? loadAliasOnMap(index, entry, map) : null;
  });

  /** Loads what is selected: the given row, else the game's pick to play or the first row to show. */
  const prepare = async (play: boolean, row?: AliasRow) => {
    const run = ++cueRun;
    const looped = loop();
    const rows = loaded();
    const list = rows?.table.find(activeAlias()?.name ?? '') ?? null;
    const file = activeFile();
    stopSound();
    setCueError(null);

    let alias: SoundAlias | null = list?.entries[0] ?? null;
    if (row) alias = rows?.byRow.get(row) ?? null;
    else if (play) alias = rows?.table.pickFromList(list) ?? null;
    const cued = {
      row: [...(rows?.byRow ?? [])].find(([, a]) => a === alias)?.[0] ?? null,
      alias,
      parts: [],
    };
    setCue(cued);
    if (!alias && !file) {
      if (rows) {
        const text = ['The game rejects this alias.', ...rows.problems].join(' ');
        setCueError({ text, canRetry: false });
      }
      return;
    }

    try {
      const second = rows?.table.pick(alias?.secondaryAliasName ?? '');
      const [main, extra] = await Promise.all([
        alias ? aliasPart(alias, looped) : filePart(file?.path ?? '', looped),
        // The game does not play a second sound that has a second sound itself
        second && !second.secondaryAliasName ? aliasPart(second, false).catch(skipMissing) : null,
      ]);
      const parts = extra ? [main, extra] : [main];
      if (run !== cueRun) return;
      setCue({ ...cued, parts });
      if (play) startSound(parts, distance());
    } catch (err) {
      if (run !== cueRun) return;
      const missing = err instanceof MissingSound;
      const text = err instanceof Error ? err.message : String(err);
      setCueError({
        text: missing ? text : `The sound could not be loaded. ${text}`,
        canRetry: !missing,
        row,
      });
    }
  };

  const play = (row?: AliasRow) => {
    wakeAudio();
    void prepare(true, row);
  };

  const pick = (item: SoundItem) => {
    if (item === activeItem()) {
      if (autoplay()) play();
      return;
    }
    if (autoplay()) wakeAudio();
    playNext = autoplay();
    if ('rows' in item) setSelectedAlias(item.name);
    else setSelectedFile(item.path);
  };

  const step = (by: number) => {
    const items = soundItems();
    const item = activeItem();
    const next = items[item ? items.indexOf(item) + by : 0];
    if (next) pick(next);
  };

  const changeLoop = (on: boolean) => {
    setLoop(on);
    const now = cue();
    const parts = (now?.parts ?? []).map((p, i) =>
      i === 0 ? { ...p, loop: on || now?.alias?.loop === true } : p,
    );
    if (now) setCue({ ...now, parts });
    if (playing()) startSound(parts, distance(), playTime());
  };

  const listenAt = (value: number) => {
    setDistance(value);
    setListenDistance(value);
  };

  onSettled(() => {
    syncSoundsUrl();
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const focused = document.activeElement;
      if (focused?.matches('input:not([type=range]), textarea, select')) return;
      if (e.key === ' ') {
        if (spacePressesFocused()) return;
        if (playing()) stopSound();
        else play();
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !focused?.matches('input')) {
        step(e.key === 'ArrowDown' ? 1 : -1);
      } else {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      cueRun++;
      stopSound();
    };
  });

  createEffect(
    () => vfsRevision(),
    () => void loadSounds(),
  );

  createEffect(
    () => navigationRevision(),
    () => syncSoundsUrl(),
    { defer: true },
  );

  createEffect(
    () => (soundIndex() ? soundsUrlQuery() : null),
    (query) => {
      if (query === null) return;
      const next = `${window.location.pathname}${query ? `?${query}` : ''}`;
      if (window.location.pathname + window.location.search !== next) {
        window.history.replaceState(null, '', next);
      }
    },
    { defer: true },
  );

  createEffect(
    () => ({ item: activeItem(), rows: loaded() }),
    () => {
      const wanted = playNext;
      playNext = false;
      setDistance(0);
      void prepare(wanted);
    },
  );

  const first = () => cue()?.parts[0] ?? null;
  const title = () => activeAlias()?.name ?? activeFile()?.path ?? '';
  const wantedName = () => (soundTab() === 'files' ? selectedFile() : selectedAlias());
  const mapsOfAlias = () =>
    (soundIndex()?.maps ?? []).filter((m) => activeAlias()?.rows.some((r) => r.maps.has(m.id)));

  return (
    <Show when={soundIndex()} fallback={<Status />}>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <SoundCatalog autoplay={autoplay()} onAutoplay={setAutoplay} onPick={pick} />

        <Show
          when={activeItem()}
          fallback={
            <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p class="break-all">
                {soundTab() === 'files' ? 'There is no sound file' : 'There is no sound alias'}{' '}
                named &quot;{wantedName()}&quot;.
              </p>
              <button
                type="button"
                title="Show the default sound"
                onClick={() => {
                  setSelectedAlias(null);
                  setSelectedFile(null);
                }}
                class={BUTTON}
              >
                Show another one
              </button>
            </div>
          }
        >
          <section class="flex min-w-0 flex-col max-lg:shrink-0 lg:flex-1 lg:overflow-y-auto">
            <div class="flex flex-wrap items-center gap-1.5 border-b border-border bg-bg-1 px-3 py-2 text-[12px]">
              <h2
                class="m-0 min-w-40 flex-1 truncate font-mono text-[12px] text-text-0"
                title={title()}
              >
                {title()}
              </h2>
              <Show when={activeMap()}>
                {(map) => (
                  <label class="flex items-center gap-1.5 text-[11px] text-text-2">
                    Map
                    <select
                      title="A map loads only some rows. Pick the map you want to hear"
                      value={map().id}
                      onChange={(e) => setSelectedMap(e.currentTarget.value)}
                      class={`${FIELD} max-w-44`}
                    >
                      <For each={mapsOfAlias()}>
                        {(m) => <option value={m.id}>{m.label}</option>}
                      </For>
                    </select>
                  </label>
                )}
              </Show>
            </div>

            <div class="flex flex-col gap-2 border-b border-border p-3">
              <Show when={cueError()}>
                {(error) => (
                  <div
                    role="alert"
                    class="flex min-h-24 items-center gap-3 rounded border border-red px-3 text-[12px] text-text-0"
                  >
                    <span class="min-w-0 flex-1 break-words">{error().text}</span>
                    <Show when={error().canRetry}>
                      <button
                        type="button"
                        title="Try loading this sound again"
                        onClick={() => play(error().row)}
                        class={BUTTON}
                      >
                        <IconRefresh />
                        Retry
                      </button>
                    </Show>
                  </div>
                )}
              </Show>
              <Show when={!first() && !cueError()}>
                <p class="m-0 flex h-24 items-center justify-center text-[12px] text-text-2">
                  Loading sound...
                </p>
              </Show>
              <Show when={first()}>
                {(part) => (
                  <Waveform
                    part={part()}
                    time={playTime()}
                    onSeek={(t) => startSound(cue()?.parts ?? [], distance(), t)}
                  />
                )}
              </Show>

              <div class="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  title={playing() ? 'Stop (Space)' : 'Play (Space)'}
                  onClick={() => (playing() ? stopSound() : play())}
                  class={`${BUTTON} w-16`}
                >
                  <Show when={playing()} fallback={<IconPlay />}>
                    <span class="size-2 rounded-[1px] bg-current" />
                  </Show>
                  {playing() ? 'Stop' : 'Play'}
                </button>
                <Toggle
                  label="Loop"
                  title="Play it again and again. Looping aliases always do"
                  value={loop() || cue()?.alias?.loop === true}
                  onChange={changeLoop}
                />
                <label class="flex items-center gap-1.5 text-[11px] text-text-2">
                  Volume
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={volume()}
                    title="Volume of this page"
                    onInput={(e) => setVolume(e.currentTarget.valueAsNumber)}
                    class="m-0 w-24 accent-accent"
                  />
                </label>
                <span
                  class="tabular ml-auto font-mono text-[11px] text-text-1"
                  title="Position and length of the file"
                >
                  {clock(playTime())} / {clock(first()?.clip.buffer.duration ?? 0)}
                </span>
                <Show when={first()}>
                  {(part) => (
                    <button
                      type="button"
                      title="Save this sound file"
                      aria-label="Save this sound file"
                      onClick={() => void saveFile(part().clip.path)}
                      class={BUTTON}
                    >
                      <IconDownload />
                    </button>
                  )}
                </Show>
              </div>

              <Show when={cue()?.alias && first()}>
                {(part) => (
                  <p
                    class="tabular m-0 font-mono text-[11px] break-all text-text-2"
                    title="The file, volume and pitch of this play"
                  >
                    {part().clip.path} · volume {part().volume.toFixed(2)} · pitch{' '}
                    {part().rate.toFixed(2)}
                    <For each={cue()?.parts.slice(1) ?? []}>{(p) => ` + ${p.clip.path}`}</For>
                  </p>
                )}
              </Show>
            </div>

            <Show when={cue()?.alias && loaded()?.problems.length}>
              <ul class="m-0 list-none border-b border-border p-3 text-[12px] break-words text-red">
                <For each={loaded()?.problems ?? []}>{(p) => <li>{p}</li>}</For>
              </ul>
            </Show>

            <Show when={cue()?.alias}>
              {(alias) => (
                <Show
                  when={isChannel3D(alias().channel)}
                  fallback={
                    <p class="m-0 border-b border-border p-3 text-[12px] text-text-2">
                      A 2D sound: distance does not change it.
                    </p>
                  }
                >
                  <DistancePanel alias={alias()} distance={distance()} onDistance={listenAt} />
                </Show>
              )}
            </Show>

            <Show when={activeAlias()}>
              {(entry) => (
                <RowTable
                  entry={entry()}
                  loaded={loaded()?.byRow ?? new Map()}
                  mapId={activeMap()?.id ?? ''}
                  current={cue()?.row ?? null}
                  onPlay={play}
                />
              )}
            </Show>
          </section>

          <Show when={activeAlias()}>
            {(entry) => (
              <Show when={activeMap()}>
                {(map) => (
                  <AliasInspector
                    entry={entry()}
                    row={cue()?.row ?? null}
                    alias={cue()?.alias ?? null}
                    map={map()}
                  />
                )}
              </Show>
            )}
          </Show>
          <Show when={activeFile()}>
            {(file) => <FileInspector file={file()} clip={first()?.clip ?? null} />}
          </Show>
        </Show>
      </div>
    </Show>
  );
}
