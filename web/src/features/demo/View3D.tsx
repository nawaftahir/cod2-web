import { For, Show, createEffect, createMemo, createSignal, onSettled, untrack } from 'solid-js';
import { positionsAt, sighting } from '@cod2-studio/analytics';
import { BUTTON, FIELD, Segmented, Toggle } from '../effects/parts';
import { clip, currentTime, demoEnd, play, seek, setLoop, time } from './clock';
import { recordView, type Recording } from './clipRecorder';
import { DisplayPanel } from './DisplayPanel';
import { demoEngine, type DemoEngine } from './engineHost';
import { saveBlob } from './MatchPanel';
import {
  lastPlace,
  pickedPlayer,
  playerName,
  setPickedPlayer,
  teamPlayers,
  type OpenDemo,
} from './store';
import { vfsRevision } from '../../lib/sources';
import {
  camera,
  display,
  muted,
  scoreboard,
  setCamera,
  setIs3dReady,
  setMuted,
  setScoreboard,
  toggleFullscreen,
} from './view';

/** A bit more than the time between two samples of the tracks. */
const SAMPLE_MS = 500;

const CAMERAS = [
  { id: 'eyes', label: 'Eyes', title: 'Through the eyes of the player (C)' },
  { id: 'behind', label: 'Behind', title: 'From behind the player (C)' },
  { id: 'free', label: 'Free', title: 'Click the picture and fly with W A S D and the mouse (C)' },
] as const;

/** Why the picked player is not to be seen now, null while they are. */
function Missing(props: { demo: OpenDemo }) {
  const next = () => {
    const id = pickedPlayer();
    return id === null ? null : sighting(props.demo.report.tracks, id, time(), 1);
  };
  const why = createMemo(() => {
    const id = pickedPlayer();
    const { report } = props.demo;
    if (id === null || camera() === 'free') return null;
    if (positionsAt(report.tracks, time()).some((p) => p.player === id)) return null;
    const name = playerName(report, id);
    const seen = lastPlace(report, id, time());
    if (!seen) {
      return `The demo does not show ${name} on this map. This is the player who recorded.`;
    }
    // The last sample is from shortly before or after the shot
    const from = seen.time - SAMPLE_MS;
    const isDead = report.kills.some((k) => k.victim === id && k.time <= time() && k.time > from);
    return isDead
      ? `${name} is dead.`
      : `${name} was out of sight of the player who recorded, so the demo does not have them here.`;
  });
  return (
    <Show when={why()}>
      {(text) => (
        <div
          role="status"
          class="absolute inset-x-4 top-1/4 mx-auto flex w-fit max-w-md flex-wrap items-center justify-center gap-2 rounded bg-bg-0/85 px-3 py-2 text-[12px] text-text-0"
        >
          <span>{text()}</span>
          <Show when={next()}>
            {(seen) => (
              <button
                type="button"
                title="Go to when they are seen again"
                onClick={() => seek(seen().time)}
                class={BUTTON}
              >
                Skip to them
              </button>
            )}
          </Show>
          <button
            type="button"
            title="Watch the player who recorded the demo (R)"
            onClick={() => setPickedPlayer(null)}
            class={BUTTON}
          >
            Recording player
          </button>
        </div>
      )}
    </Show>
  );
}

/** Whose eyes the camera has. */
function WhoSelect(props: { demo: OpenDemo }) {
  const teams = createMemo(() =>
    ([1, 2, 0] as const)
      .map((group) => ({
        name: group ? props.demo.report.groups[group - 1] : 'Players',
        players: teamPlayers().filter((p) => p.group === group),
      }))
      .filter((team) => team.players.length > 0),
  );
  return (
    <select
      aria-label="Player to watch"
      title="Player to watch (P and N)"
      value={String(pickedPlayer() ?? '')}
      onChange={(e) => {
        const { value } = e.currentTarget;
        setPickedPlayer(value === '' ? null : Number(value));
      }}
      class={`w-40 ${FIELD}`}
    >
      <option value="">Recording player</option>
      <For each={teams()}>
        {(team) => (
          <optgroup label={team.name}>
            <For each={team.players}>{(p) => <option value={String(p.id)}>{p.name}</option>}</For>
          </optgroup>
        )}
      </For>
    </select>
  );
}

/** The demo in the game engine. Stays mounted while hidden, so it is back at once. */
export default function View3D(props: { demo: OpenDemo; shown: boolean }) {
  let box: HTMLDivElement | undefined;
  let host: HTMLDivElement | undefined;
  let recording: Recording | null = null;
  let recordTimer = 0;
  let recordRun = 0;
  const [task, setTask] = createSignal<{ text: string; fraction: number | null } | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [isReady, setIsReady] = createSignal(false);
  const [isRecording, setIsRecording] = createSignal(false);
  const [options, setOptions] = createSignal(false);

  const settings = () => ({
    camera: camera(),
    muted: muted(),
    scoreboard: scoreboard(),
    display: display(),
    player: pickedPlayer(),
  });
  // The effects below wait for it
  const [viewer, setViewer] = createSignal<DemoEngine | null>(null);

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  const stopRecording = async (isKept: boolean) => {
    const ended = recording;
    recording = null;
    recordRun++;
    clearInterval(recordTimer);
    setIsRecording(false);
    if (isKept) play(false);
    try {
      const clipFile = await ended?.stop();
      if (!clipFile || !isKept) return;
      const name = props.demo.name.replace(/\.dm_1$/i, '');
      saveBlob(clipFile.blob, `${name}-clip.${clipFile.extension}`);
    } catch (err) {
      if (isKept) fail(err);
    }
  };

  const startRecording = async () => {
    const running = viewer();
    if (!running) return;
    const { from, to } = clip();
    const run = ++recordRun;
    setError(null);
    setIsRecording(true);
    setLoop(false);
    play(false);
    if (from !== null) seek(from);
    try {
      const made = await recordView(running.engine);
      if (run !== recordRun) {
        void made.stop().catch(() => undefined);
        return;
      }
      recording = made;
    } catch (err) {
      if (run !== recordRun) return;
      setIsRecording(false);
      fail(err);
      return;
    }
    play(true);
    const end = to !== null && to > currentTime() ? to : demoEnd();
    recordTimer = window.setInterval(() => {
      if (currentTime() >= end) void stopRecording(true);
    }, 30);
  };

  onSettled(() => {
    if (!host) return undefined;
    let unmount: (() => void) | undefined;
    try {
      const made = demoEngine(untrack(settings));
      unmount = made.mount(host, {
        onTask: (text, fraction) => setTask(text === null ? null : { text, fraction }),
        onError: setError,
        onReady: setIsReady,
      });
      setViewer(made);
    } catch (err) {
      setError(
        `3D does not work in this browser: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    // Tab held shows it as in the game, else Tab goes through the buttons of the page
    let isHeld = false;
    const holdTab = (on: boolean) => {
      if (on !== isHeld) setScoreboard(on);
      isHeld = on;
    };
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      if (e.type === 'keyup') holdTab(false);
      else if (!props.shown) return;
      else if (document.fullscreenElement || host?.matches(':hover')) {
        e.preventDefault();
        holdTab(true);
      }
    };
    // Its keyup goes to the other window
    const onBlur = () => holdTab(false);
    window.addEventListener('keydown', onTab);
    window.addEventListener('keyup', onTab);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onTab);
      window.removeEventListener('keyup', onTab);
      window.removeEventListener('blur', onBlur);
      void stopRecording(false);
      unmount?.();
    };
  });

  createEffect(
    () => isReady() || error() !== null,
    (isDone) => {
      setIs3dReady(isDone);
    },
  );
  createEffect(
    () => ({ running: viewer(), shown: props.shown }),
    ({ running, shown }) => running?.show(shown),
  );
  createEffect(
    () => ({ running: viewer(), next: settings() }),
    ({ running, next }) => running?.apply(next),
  );
  createEffect(
    () => ({ running: viewer(), demo: props.demo, files: vfsRevision() }),
    ({ running, demo }) => {
      if (!running) return;
      void stopRecording(false);
      setError(null);
      running.play(demo).catch(fail);
    },
  );

  return (
    <div
      ref={(el) => {
        box = el;
      }}
      data-view-3d
      class={`min-h-0 min-w-0 flex-1 flex-col bg-bg-0 ${props.shown ? 'flex' : 'hidden'}`}
    >
      <div class="relative min-h-0 flex-1 overflow-hidden bg-black">
        <div
          ref={(el) => {
            host = el;
          }}
          onWheel={(e) => viewer()?.scrollScoreboard(e.deltaY > 0)}
          class="absolute inset-0 [&>canvas]:block"
        />
        <Show when={!isReady() && !error()}>
          <div
            role="status"
            class="pointer-events-none absolute inset-x-0 bottom-4 text-center text-[12px] text-text-0"
          >
            {task()?.text ?? 'Loading the 3D view'}{' '}
            {task()?.fraction ? `${Math.round((task()?.fraction ?? 0) * 100)}%` : ''}
          </div>
        </Show>
        <Show when={isReady()}>
          <Missing demo={props.demo} />
        </Show>
        <Show when={error()}>
          {(text) => (
            <div
              role="alert"
              class="absolute inset-x-4 top-4 mx-auto flex max-w-lg items-center gap-2 rounded border border-border-strong bg-bg-1 p-2 text-[12px] text-text-0"
            >
              <span class="min-w-0 flex-1 break-words">{text()}</span>
              <button
                type="button"
                title="Hide this message"
                onClick={() => setError(null)}
                class={BUTTON}
              >
                OK
              </button>
            </div>
          )}
        </Show>
      </div>
      <div class="relative flex flex-wrap items-center gap-1.5 border-t border-border bg-bg-1 px-2 py-1.5 text-[11px] text-text-2">
        <Segmented label="Camera" options={CAMERAS} value={camera()} onChange={setCamera} />
        <WhoSelect demo={props.demo} />
        <span class="ml-auto flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={!isReady()}
            title="Save a video of the clip, or from now until you stop. It plays while it records"
            onClick={() => (isRecording() ? void stopRecording(true) : void startRecording())}
            class={`${BUTTON} ${isRecording() ? 'border-red text-red' : ''}`}
          >
            {isRecording() ? 'Stop and save' : 'Record video'}
          </button>
          <Toggle
            label="Scoreboard"
            title="The game's scoreboard (B, or hold Tab over the picture)"
            value={scoreboard()}
            onChange={setScoreboard}
          />
          <Toggle label="Mute" title="Sound off (M)" value={muted()} onChange={setMuted} />
          <Toggle
            label="Settings"
            title="Quality, field of view, HUD, players through walls"
            value={options()}
            onChange={setOptions}
          />
          <button
            type="button"
            title="Fill the screen (F)"
            onClick={() => toggleFullscreen(box)}
            class={BUTTON}
          >
            Fullscreen
          </button>
        </span>
        <Show when={options()}>
          <DisplayPanel />
        </Show>
      </div>
    </div>
  );
}
