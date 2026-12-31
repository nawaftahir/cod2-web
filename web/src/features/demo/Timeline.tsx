import { For, Show, createMemo, createSignal, onSettled } from 'solid-js';
import type { MatchReport, MatchRound } from '@cod2-studio/analytics';
import { clip, clock, scrub, seek, time } from './clock';
import { GROUP_COLORS } from './mapDraw';
import { currentRound, filteredKills, groupOf, pickedPlayer, playerName } from './store';

const MIN_SHOWN_MS = 10_000;
/** Without rounds there is nothing to colour. */
const PLAIN = '#343b4a';

const ENDS = {
  elimination: 'by elimination',
  bomb: 'by the bomb',
  defuse: 'by defusing',
  time: 'on time',
};

export function roundResult(report: MatchReport, round: MatchRound): string {
  if (!round.winnerGroup) return 'no winner known';
  const how = round.ended ? ` ${ENDS[round.ended]}` : '';
  return `${report.groups[round.winnerGroup - 1]} won${how}`;
}

/** Rounds, kills and the bomb over the whole demo. The wheel zooms, dragging moves the time. */
export function Timeline(props: { report: MatchReport }) {
  let track: HTMLDivElement | undefined;
  // The zoomed part, for the demo it was made on
  const [zoom, setZoom] = createSignal<{ of: MatchReport; at: readonly [number, number] } | null>(
    null,
  );
  const [hover, setHover] = createSignal<number | null>(null);
  let isDragging = false;

  const shown = createMemo(() => {
    const z = zoom();
    return z?.of === props.report ? z.at : ([props.report.start, props.report.end] as const);
  });
  const place = (t: number) => ((t - shown()[0]) / (shown()[1] - shown()[0])) * 100;
  const isShown = (from: number, to = from) => to >= shown()[0] && from <= shown()[1];
  const timeAt = (clientX: number) => {
    const box = track?.getBoundingClientRect();
    if (!box?.width) return shown()[0];
    const f = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    return shown()[0] + f * (shown()[1] - shown()[0]);
  };

  onSettled(() => {
    if (!track) return undefined;
    const el = track;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { start, end } = props.report;
      const at = timeAt(e.clientX);
      const [from, to] = shown();
      const f = Math.exp(e.deltaY * 0.0015);
      const length = Math.min(end - start, Math.max(MIN_SHOWN_MS, (to - from) * f));
      if (length >= end - start) {
        setZoom(null);
        return;
      }
      const left = at - ((at - from) / (to - from)) * length;
      const first = Math.min(end - length, Math.max(start, left));
      setZoom({ of: props.report, at: [first, first + length] });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const plants = createMemo(() =>
    props.report.rounds.flatMap((r) => r.bomb.filter((b) => b.kind === 'plant')),
  );
  const nearKill = createMemo(() => {
    const t = hover();
    if (t === null) return null;
    const reach = (shown()[1] - shown()[0]) * 0.004;
    return filteredKills().find((k) => Math.abs(k.time - t) < reach) ?? null;
  });
  const hint = createMemo(() => {
    const t = hover();
    if (t === null) return '';
    const kill = nearKill();
    const { rounds } = props.report;
    const round = rounds.find((r) => t >= r.start && t <= r.end);
    const at = `${clock(t, true)}${round ? `, round ${round.number}` : ''}`;
    if (!kill) return at;
    return `${at}: ${playerName(props.report, kill.attacker)} killed ${playerName(props.report, kill.victim)}`;
  });

  return (
    <div class="relative px-3 pt-2 select-none">
      <div
        ref={(el) => {
          track = el;
        }}
        role="slider"
        tabindex="0"
        aria-label="Time line. Drag to move, wheel to zoom"
        aria-valuemin={0}
        aria-valuemax={Math.round((props.report.end - props.report.start) / 1000)}
        aria-valuenow={Math.round((time() - props.report.start) / 1000)}
        aria-valuetext={clock(time())}
        class="relative h-9 cursor-pointer touch-none overflow-hidden rounded border border-border bg-bg-0"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          isDragging = true;
          scrub(timeAt(e.clientX));
        }}
        onPointerMove={(e) => {
          const t = timeAt(e.clientX);
          setHover(t);
          if (isDragging) scrub(t);
        }}
        onPointerUp={(e) => {
          if (isDragging) seek(timeAt(e.clientX));
          isDragging = false;
        }}
        onPointerCancel={() => {
          if (isDragging) seek(time());
          isDragging = false;
        }}
        onPointerLeave={() => setHover(null)}
        onDblClick={() => setZoom(null)}
      >
        <For each={props.report.rounds.filter((r) => isShown(r.start, r.end))}>
          {(round) => {
            const width = () => place(round.end) - place(round.start);
            return (
              <div
                class="absolute top-0 h-4 overflow-hidden border-r border-bg-0 text-center text-[10px] leading-4 text-text-0"
                style={{
                  left: `${place(round.start)}%`,
                  width: `${width()}%`,
                  background: round.winnerGroup ? GROUP_COLORS[round.winnerGroup] : PLAIN,
                  opacity: round.index === currentRound()?.index ? '1' : '0.55',
                }}
              >
                <Show when={width() > 2}>{round.number}</Show>
              </div>
            );
          }}
        </For>
        <For each={filteredKills().filter((k) => isShown(k.time))}>
          {(k) => (
            <span
              class="absolute top-[19px] h-3 w-0.5"
              style={{
                left: `${place(k.time)}%`,
                background: GROUP_COLORS[groupOf(props.report, k.attacker)],
                opacity: pickedPlayer() !== null && k.attacker !== pickedPlayer() ? '0.4' : '1',
              }}
            />
          )}
        </For>
        <For each={plants().filter((b) => isShown(b.time))}>
          {(b) => (
            <span
              class="absolute top-[18px] size-1.5 -translate-x-1/2 rounded-full bg-red ring-2 ring-bg-0"
              style={{ left: `${place(b.time)}%` }}
            />
          )}
        </For>
        <Show when={clip().from !== null || clip().to !== null}>
          <span
            class="absolute inset-y-0 border-x border-accent bg-accent/15"
            style={{
              left: `${place(clip().from ?? shown()[0])}%`,
              width: `${place(clip().to ?? shown()[1]) - place(clip().from ?? shown()[0])}%`,
            }}
          />
        </Show>
        <span class="absolute inset-y-0 w-0.5 bg-text-0" style={{ left: `${place(time())}%` }} />
      </div>
      <Show when={hover() !== null}>
        <span
          class="pointer-events-none absolute bottom-full z-10 max-w-80 -translate-x-1/2 truncate rounded border border-border-strong bg-bg-3 px-2 py-0.5 text-[11px] text-text-0"
          style={{ left: `clamp(8rem, ${place(hover() ?? 0)}%, calc(100% - 8rem))` }}
        >
          {hint()}
        </span>
      </Show>
    </div>
  );
}
