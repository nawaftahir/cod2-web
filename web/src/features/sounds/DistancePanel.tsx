import { createMemo } from 'solid-js';
import type { SoundAlias } from '@cod2-web/sound';
import { volumeAt } from './soundIndex';

const METERS_PER_INCH = 0.0254;

const whole = (n: number) => Math.round(n).toLocaleString('en-US');

export function DistancePanel(props: {
  alias: SoundAlias;
  distance: number;
  onDistance: (distance: number) => void;
}) {
  const end = () => Math.ceil(props.alias.distMax * 1.1);
  const x = (distance: number) => (distance / end()) * 100;
  const line = createMemo(() => {
    const { distMin, distMax, volumeFalloffCurve } = props.alias;
    const points = volumeFalloffCurve.knots.map(
      ([f, v]) => `${x(distMin + f * (distMax - distMin))},${(1 - v) * 100}`,
    );
    return ['0,0', ...points, '100,100'].join(' ');
  });
  // The built-in curve has no name
  const curve = () => props.alias.volumeFalloffCurve.name || 'straight line';
  const level = () => volumeAt(props.alias, props.distance);

  return (
    <section class="flex flex-col gap-1.5 border-b border-border p-3">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-[12px] font-semibold text-text-0">Distance</h3>
        <span class="tabular text-[11px] text-text-1">
          {props.distance > props.alias.distMax
            ? 'Too far away: the game does not start it'
            : `${whole(props.distance)} units (${(props.distance * METERS_PER_INCH).toFixed(1)} m): ${Math.round(level() * 100)}% volume`}
        </span>
      </div>
      <div class="relative h-24 rounded border border-border bg-bg-0">
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          role="img"
          aria-label={`Volume falls from ${whole(props.alias.distMin)} to ${whole(props.alias.distMax)} units`}
          class="absolute inset-0 h-full w-full overflow-visible"
        >
          <title>Volume over distance, curve: {curve()}</title>
          <polygon points={`0,100 ${line()}`} class="fill-cyan/10" />
          <polyline
            points={line()}
            fill="none"
            stroke-width="1.5"
            vector-effect="non-scaling-stroke"
            class="stroke-cyan"
          />
          <line
            x1={x(props.distance)}
            x2={x(props.distance)}
            y1="0"
            y2="100"
            stroke-width="1.5"
            vector-effect="non-scaling-stroke"
            class="stroke-accent"
          />
        </svg>
        <span
          class="absolute size-2 -translate-1/2 rounded-full bg-accent"
          style={{ left: `${x(props.distance)}%`, top: `${(1 - level()) * 100}%` }}
        />
      </div>
      <input
        type="range"
        min="0"
        max={end()}
        step="1"
        value={props.distance}
        aria-label="Listen at this distance"
        title="Listen at this distance. You can move it while the sound plays"
        onInput={(e) => props.onDistance(e.currentTarget.valueAsNumber)}
        class="m-0 w-full accent-accent"
      />
      <div class="tabular flex flex-wrap justify-between gap-x-3 text-[11px] text-text-2">
        <span title="dist_min">Full volume up to {whole(props.alias.distMin)}</span>
        <span title="volumefalloffcurve">Curve: {curve()}</span>
        <span title="dist_max">Silent from {whole(props.alias.distMax)}</span>
      </div>
    </section>
  );
}
