import { For, Show } from 'solid-js';
import type { XAnim } from '@cod2-web/formats';
import { animationFrame, animationLength } from '@cod2-web/renderer';
import { IconPause, IconPlay, IconStepBack, IconStepForward } from '../../components/Icons';

export function XAnimBar(props: {
  animId: string;
  anim: XAnim;
  time: number;
  playing: boolean;
  speed: number;
  rootMotion: boolean;
  onTogglePlay: () => void;
  onStep: (delta: number) => void;
  onSeek: (timeSec: number) => void;
  onSpeedChange: (speed: number) => void;
  onRootMotionChange: (enabled: boolean) => void;
  onClearAnim?: () => void;
  onOpenInAnims?: () => void;
}) {
  const duration = () => animationLength(props.anim);
  const lastFrame = () => Math.max(0, props.anim.frameCount - 1);
  const curFrame = () => animationFrame(props.anim, props.time);

  return (
    <div class="flex shrink-0 flex-col gap-2 border-t border-border bg-bg-1 px-3 py-2 text-[12px]">
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => props.onTogglePlay()}
          title={props.playing ? 'Pause (Space)' : 'Play (Space)'}
          class="inline-flex h-7 w-7 items-center justify-center rounded border border-border-strong bg-bg-2 text-text-0 transition-[background-color] duration-150 hover:bg-bg-3"
        >
          <Show when={props.playing} fallback={<IconPlay />}>
            <IconPause />
          </Show>
        </button>

        <button
          type="button"
          onClick={() => props.onStep(-1)}
          title="Previous frame"
          class="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-bg-2 text-text-1 transition-[background-color,color] duration-150 hover:bg-bg-3 hover:text-text-0"
        >
          <IconStepBack />
        </button>

        <button
          type="button"
          onClick={() => props.onStep(1)}
          title="Next frame"
          class="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-bg-2 text-text-1 transition-[background-color,color] duration-150 hover:bg-bg-3 hover:text-text-0"
        >
          <IconStepForward />
        </button>

        <span class="max-w-56 truncate font-mono text-text-0" title={props.animId}>
          {props.animId}
        </span>

        <span class="tabular text-text-2">{props.anim.framerate} fps</span>
        <Show when={props.anim.looping}>
          <span class="text-cyan">Loop</span>
        </Show>

        <Show when={props.anim.delta}>
          <label
            title="Move the model through the world as the animation does"
            class="inline-flex cursor-pointer items-center gap-1.5 text-text-1 select-none"
          >
            <input
              type="checkbox"
              checked={props.rootMotion}
              onChange={(e) => props.onRootMotionChange(e.currentTarget.checked)}
              class="accent-accent"
            />
            <span>Root motion</span>
          </label>
        </Show>

        <div class="ml-auto flex items-center gap-2">
          <select
            aria-label="Playback speed"
            title="Playback speed"
            value={String(props.speed)}
            onChange={(e) => props.onSpeedChange(Number.parseFloat(e.currentTarget.value))}
            class="h-7 rounded border border-border bg-bg-2 px-2 text-text-0"
          >
            <option value="0.25">0.25x</option>
            <option value="0.5">0.5x</option>
            <option value="1">1.0x</option>
            <option value="1.5">1.5x</option>
            <option value="2">2.0x</option>
          </select>

          <Show when={props.onOpenInAnims}>
            {(open) => (
              <button
                type="button"
                title="Open this animation in the Animations page to test effects on notes"
                onClick={() => open()()}
                class="h-7 rounded border border-border bg-bg-2 px-2.5 text-text-1 transition-[background-color,color] duration-150 hover:bg-bg-3 hover:text-accent"
              >
                Open in Anims
              </button>
            )}
          </Show>

          <Show when={props.onClearAnim}>
            {(clear) => (
              <button
                type="button"
                title="Stop the animation and go back to the default pose"
                onClick={() => clear()()}
                class="h-7 rounded border border-border bg-bg-2 px-2.5 text-text-1 transition-[background-color,color] duration-150 hover:bg-bg-3 hover:text-text-0"
              >
                Bind pose
              </button>
            )}
          </Show>
        </div>
      </div>

      <div class="flex items-center gap-3">
        <div class="relative flex flex-1 items-center">
          <input
            type="range"
            aria-label="Time"
            title="Drag to any time of the animation"
            min="0"
            max={String(Math.max(0.001, duration()))}
            step={String(
              duration() > 0 ? Math.min(0.01, duration() / Math.max(1, lastFrame() * 2)) : 0.01,
            )}
            value={String(props.time)}
            onInput={(e) => props.onSeek(Number.parseFloat(e.currentTarget.value))}
            class="relative z-10 w-full accent-accent"
          />
          <Show when={props.anim.notes.length > 0}>
            <div class="pointer-events-none absolute inset-x-1.5 top-1/2 h-3 -translate-y-1/2">
              <For each={props.anim.notes}>
                {(note) => (
                  <span
                    title={`${note.name} (${Math.round(note.time * lastFrame())}f)`}
                    style={{ left: `${Math.max(0, Math.min(100, note.time * 100))}%` }}
                    class="absolute top-0 h-3 w-0.5 -translate-x-1/2 bg-cyan"
                  />
                )}
              </For>
            </div>
          </Show>
        </div>

        <span class="tabular shrink-0 font-mono text-text-1">
          f {curFrame().toFixed(1)}/{lastFrame()} · {props.time.toFixed(2)}s/{duration().toFixed(2)}
          s
        </span>
      </div>

      <Show when={props.anim.notes.length > 0}>
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-text-2">Notetracks:</span>
          <For each={props.anim.notes}>
            {(note) => (
              <button
                type="button"
                title="Jump to this note"
                onClick={() => props.onSeek(note.time * duration())}
                class="rounded border border-border bg-bg-0 px-1.5 py-0.5 font-mono text-[11px] text-cyan transition-[border-color,color] duration-150 hover:border-cyan hover:text-text-0"
              >
                {note.name} ({Math.round(note.time * lastFrame())}f)
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
