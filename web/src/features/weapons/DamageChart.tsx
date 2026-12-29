import { For, Show, createMemo, createSignal } from 'solid-js';
import { blastDamage, bulletDamage, bulletReach, damageRanges, pellets, weaponType } from './stats';
import type { Weapon, WeaponMode } from './types';
import { int, type WeaponFile } from './weaponFile';

/** First and second weapon, told apart by the eye and by the color blind on this background. */
export const SERIES_COLORS = ['#d97706', '#0ea5e9'] as const;

const W = 640;
const H = 220;
const PAD = { left: 38, right: 20, top: 12, bottom: 26 };

const isBullet = (f: WeaponFile) => weaponType(f) === 'bullet';

/** Damage of one shot, all pellets together, before the hit location. */
export function damageAt(f: WeaponFile, distance: number, mode: WeaponMode = 'mp'): number {
  if (!isBullet(f)) return blastDamage(f, distance);
  return distance > bulletReach(f) ? 0 : bulletDamage(f, distance, mode) * pellets(f);
}

/** Where the line of a weapon bends or ends. */
function bends(f: WeaponFile): number[] {
  if (!isBullet(f)) return [int(f, 'explosionRadius')];
  const { near, far } = damageRanges(f);
  return [near, far].filter((d) => d <= bulletReach(f));
}

export const hasDamage = (f: WeaponFile): boolean => damageAt(f, 0) > 0;

/** A round number a little above `value`, and the step of its grid lines. */
function niceStep(value: number, lines: number): number {
  const raw = Math.max(value, 1) / lines;
  const power = 10 ** Math.floor(Math.log10(raw));
  return Math.max(1, [1, 2, 5, 10].map((n) => n * power).find((s) => s >= raw) ?? raw);
}

export function DamageChart(props: { weapons: readonly Weapon[] }) {
  const [at, setAt] = createSignal<number | null>(null);

  const scale = createMemo(() => {
    const files = props.weapons.map((w) => w.file);
    const far = Math.max(...files.flatMap(bends), 100) * 1.2;
    const top = Math.max(...files.map((f) => Math.max(damageAt(f, 0), damageAt(f, far))), 1);
    const xStep = niceStep(far, 6);
    const yStep = niceStep(top * 1.08, 4);
    const maxX = Math.ceil(far / xStep) * xStep;
    const maxY = Math.ceil((top * 1.08) / yStep) * yStep;
    const ticks = (max: number, step: number) =>
      Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
    return {
      maxX,
      xs: ticks(maxX, xStep),
      ys: ticks(maxY, yStep),
      x: (d: number) => PAD.left + (d / maxX) * (W - PAD.left - PAD.right),
      y: (v: number) => H - PAD.bottom - (v / maxY) * (H - PAD.top - PAD.bottom),
    };
  });

  const lines = createMemo(() => {
    const { maxX, x, y } = scale();
    const count = 320;
    return props.weapons.map(({ file, mode }) => {
      // The bends themselves too, or a step would look like a slope
      const stops = Array.from({ length: count + 1 }, (_, i) => (i / count) * maxX);
      for (const b of bends(file)) stops.push(b - 0.01, b, b + 0.01);
      return stops
        .filter((d) => d >= 0 && d <= maxX)
        .toSorted((a, b) => a - b)
        .map(
          (d, i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)} ${y(damageAt(file, d, mode)).toFixed(1)}`,
        )
        .join('');
    });
  });

  const move = (e: PointerEvent & { currentTarget: SVGSVGElement }) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const d = ((px - PAD.left) / (W - PAD.left - PAD.right)) * scale().maxX;
    setAt(Math.round(Math.max(0, Math.min(scale().maxX, d))));
  };

  const onKey = (e: KeyboardEvent) => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const step = Math.max(1, Math.round(scale().maxX / 50));
    setAt((d) => Math.max(0, Math.min(scale().maxX, (d ?? 0) + dir * step)));
  };

  return (
    <figure class="flex max-w-3xl flex-col gap-1">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        tabindex="0"
        aria-label="Damage of one shot by distance. The table below has the same numbers"
        onPointerMove={move}
        onPointerLeave={() => setAt(null)}
        onKeyDown={onKey}
        class="w-full rounded border border-border bg-bg-1"
      >
        <For each={scale().ys}>
          {(v) => (
            <>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={scale().y(v)}
                y2={scale().y(v)}
                stroke={v === 0 ? '#343b4a' : '#1f242d'}
              />
              <text
                x={PAD.left - 6}
                y={scale().y(v) + 3.5}
                text-anchor="end"
                font-size="11"
                fill="#7b8494"
              >
                {v}
              </text>
            </>
          )}
        </For>
        <For each={scale().xs}>
          {(d) => (
            <text x={scale().x(d)} y={H - 9} text-anchor="middle" font-size="11" fill="#7b8494">
              {d}
            </text>
          )}
        </For>
        <For each={lines()}>
          {(path, i) => (
            <path
              d={path}
              fill="none"
              stroke={SERIES_COLORS[i()]}
              stroke-width="2"
              stroke-linejoin="round"
            />
          )}
        </For>
        <Show when={at() !== null}>
          <line
            x1={scale().x(at() ?? 0)}
            x2={scale().x(at() ?? 0)}
            y1={PAD.top}
            y2={H - PAD.bottom}
            stroke="#7b8494"
          />
          <For each={props.weapons}>
            {(w, i) => (
              <circle
                cx={scale().x(at() ?? 0)}
                cy={scale().y(damageAt(w.file, at() ?? 0, w.mode))}
                r="4"
                fill={SERIES_COLORS[i()]}
                stroke="#111419"
                stroke-width="2"
              />
            )}
          </For>
        </Show>
      </svg>
      <figcaption class="tabular flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-text-2">
        <span>{at() === null ? 'Damage by distance in units' : `At ${at()} units`}</span>
        <For each={props.weapons}>
          {(w, i) => (
            <span class="inline-flex items-center gap-1.5 text-text-1">
              <span
                aria-hidden="true"
                class="h-0.5 w-4"
                style={{ 'background-color': SERIES_COLORS[i()] }}
              />
              {w.id}
              <Show when={at() !== null}>
                <b class="text-text-0">{damageAt(w.file, at() ?? 0, w.mode)}</b>
              </Show>
            </span>
          )}
        </For>
      </figcaption>
    </figure>
  );
}
