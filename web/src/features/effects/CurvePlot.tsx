import { For, Show, createMemo } from 'solid-js';
import {
  EFX_GRAPHS,
  EfxFlag,
  sampleEfxCurve,
  type EfxCurve,
  type EfxElement,
  type EfxGraphName,
} from '@cod2-web/formats';

const GRAPH_LABELS: Record<EfxGraphName, string> = {
  rgb: 'RGB Color',
  alpha: 'Alpha',
  size: 'Size / Width',
  size2: 'Size 2 / Height',
  length: 'Length (Tail)',
  rotationDelta: 'Rotation Delta',
  velocityX: 'Velocity X',
  velocityY: 'Velocity Y',
  velocityZ: 'Velocity Z',
  velocity2X: 'Velocity 2 X',
  velocity2Y: 'Velocity 2 Y',
  velocity2Z: 'Velocity 2 Z',
};

const GRAPH_RAND_FLAG: Record<EfxGraphName, number> = {
  rgb: EfxFlag.useRandomColors,
  alpha: EfxFlag.useRandomAlpha,
  size: EfxFlag.useRandomSize,
  size2: EfxFlag.useRandomSize2,
  length: EfxFlag.useRandomLength,
  rotationDelta: EfxFlag.useRandomRotationDelta,
  velocityX: EfxFlag.useRandomVelocity,
  velocityY: EfxFlag.useRandomVelocity,
  velocityZ: EfxFlag.useRandomVelocity,
  velocity2X: EfxFlag.useRandomVelocity | EfxFlag.useRandomVelocity2,
  velocity2Y: EfxFlag.useRandomVelocity | EfxFlag.useRandomVelocity2,
  velocity2Z: EfxFlag.useRandomVelocity | EfxFlag.useRandomVelocity2,
};

const GRAPH_COLOR: Record<EfxGraphName, string> = {
  rgb: '#f59e0b',
  alpha: '#38bdf8',
  size: '#34d399',
  size2: '#2dd4bf',
  length: '#fbbf24',
  rotationDelta: '#c084fc',
  velocityX: '#f87171',
  velocityY: '#4ade80',
  velocityZ: '#60a5fa',
  velocity2X: '#fb7185',
  velocity2Y: '#a3e635',
  velocity2Z: '#818cf8',
};

function isDefaultCurve(name: EfxGraphName, curve: EfxCurve): boolean {
  if (curve.scale.min !== 1 || curve.scale.max !== 1) return false;
  if (curve.times.length !== 2) return false;
  if (curve.times[0] !== 0 || curve.times[1] !== 1) return false;
  const motion = name.startsWith('velocity') || name.startsWith('rotationDelta');
  const start = motion ? 0 : 1;
  const end = 0;
  for (let c = 0; c < curve.channels; c++) {
    if (Math.abs(curve.values[c] - start) > 1e-4) return false;
    if (Math.abs(curve.values[curve.channels + c] - end) > 1e-4) return false;
  }
  return true;
}

function fmtScaleNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

function formatScale(curve: EfxCurve): string {
  const { min, max } = curve.scale;
  return Math.abs(min - max) < 1e-4
    ? `×${fmtScaleNum(min)}`
    : `×${fmtScaleNum(min)}..${fmtScaleNum(max)}`;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n * 255)));
}

function buildRgbGradientCss(curve: EfxCurve): string {
  const stops: string[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = clampByte(sampleEfxCurve(curve, t, 0));
    const g = clampByte(sampleEfxCurve(curve, t, 1));
    const b = clampByte(sampleEfxCurve(curve, t, 2));
    stops.push(`rgb(${r},${g},${b}) ${Math.round(t * 100)}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

interface PlotData {
  readonly minY: number;
  readonly maxY: number;
  readonly zeroY: number | null;
  readonly pathA: string;
  readonly pathB: string | null;
  readonly envelopePath: string | null;
  readonly keysA: readonly { readonly x: number; readonly y: number }[];
}

const SVG_W = 260;
const SVG_H = 84;
const PAD_L = 30;
const PAD_R = 8;
const PAD_T = 8;
const PAD_B = 14;
const INNER_W = SVG_W - PAD_L - PAD_R;
const INNER_H = SVG_H - PAD_T - PAD_B;

function mapPlotX(t: number): number {
  return PAD_L + Math.max(0, Math.min(1, t)) * INNER_W;
}

function computeScalarPlot(a: EfxCurve, b: EfxCurve | null, channel = 0): PlotData {
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < a.times.length; i++) {
    const v = a.values[i * a.channels + channel];
    if (v < minY) minY = v;
    if (v > maxY) maxY = v;
  }
  if (b) {
    for (let i = 0; i < b.times.length; i++) {
      const v = b.values[i * b.channels + channel];
      if (v < minY) minY = v;
      if (v > maxY) maxY = v;
    }
  }
  if (!Number.isFinite(minY)) minY = 0;
  if (!Number.isFinite(maxY)) maxY = 1;
  if (minY > 0 && maxY <= 1.05) minY = 0;
  if (maxY < 0 && minY >= -1.05) maxY = 0;
  if (Math.abs(maxY - minY) < 1e-4) {
    minY -= 0.5;
    maxY += 0.5;
  } else {
    const pad = (maxY - minY) * 0.08;
    minY -= pad;
    maxY += pad;
  }

  const mapY = (v: number) => PAD_T + (1 - (v - minY) / (maxY - minY)) * INNER_H;

  const samples = 40;
  const ptsA: string[] = [];
  const ptsB: string[] = [];
  const envTop: string[] = [];
  const envBot: string[] = [];

  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = mapPlotX(t);
    const va = sampleEfxCurve(a, t, channel);
    const ya = mapY(va);
    ptsA.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${ya.toFixed(1)}`);
    if (b) {
      const vb = sampleEfxCurve(b, t, channel);
      const yb = mapY(vb);
      ptsB.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${yb.toFixed(1)}`);
      envTop.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${Math.min(ya, yb).toFixed(1)}`);
      envBot.push(`L${x.toFixed(1)},${Math.max(ya, yb).toFixed(1)}`);
    }
  }

  const keysA: { x: number; y: number }[] = [];
  for (let i = 0; i < a.times.length; i++) {
    keysA.push({
      x: mapPlotX(a.times[i]),
      y: mapY(a.values[i * a.channels + channel]),
    });
  }

  const zeroY = minY < 0 && maxY > 0 ? mapY(0) : null;
  const envelopePath = b ? `${envTop.join(' ')} ${envBot.toReversed().join(' ')} Z` : null;

  return {
    minY,
    maxY,
    zeroY,
    pathA: ptsA.join(' '),
    pathB: b ? ptsB.join(' ') : null,
    envelopePath,
    keysA,
  };
}

function fmtAxisVal(n: number): string {
  if (Math.abs(n) >= 100) return String(Math.round(n));
  if (Math.abs(n) >= 10) return n.toFixed(1);
  return n.toFixed(2).replace(/\.?0+$/, '');
}

function SingleCurveCard(props: {
  name: EfxGraphName;
  curve: EfxCurve;
  randCurve: EfxCurve | null;
}) {
  const isRgb = () => props.name === 'rgb';
  const accent = () => GRAPH_COLOR[props.name];

  const scalarPlot = createMemo(() =>
    isRgb() ? null : computeScalarPlot(props.curve, props.randCurve, 0),
  );

  const rgbPlots = createMemo(() => {
    if (!isRgb()) return null;
    return [
      { ch: 0, stroke: '#f87171', data: computeScalarPlot(props.curve, props.randCurve, 0) },
      { ch: 1, stroke: '#34d399', data: computeScalarPlot(props.curve, props.randCurve, 1) },
      { ch: 2, stroke: '#38bdf8', data: computeScalarPlot(props.curve, props.randCurve, 2) },
    ];
  });

  return (
    <div class="rounded border border-border bg-bg-0 p-2">
      <div class="mb-1.5 flex items-center justify-between gap-2 text-[12px]">
        <div class="flex items-center gap-1.5">
          <span
            class="inline-block h-2 w-2 rounded-full"
            style={{ 'background-color': accent() }}
          />
          <span class="font-medium text-text-0">{GRAPH_LABELS[props.name]}</span>
        </div>
        <div class="flex items-center gap-1.5 font-mono text-[11px]">
          <Show when={props.randCurve}>
            <span class="rounded bg-accent/15 px-1 py-0.5 text-accent">Rand</span>
          </Show>
          <span class="tabular text-text-1">{formatScale(props.curve)}</span>
        </div>
      </div>

      <Show when={isRgb()}>
        <div class="mb-1.5 flex flex-col gap-1">
          <div
            class="h-3 w-full rounded-sm border border-border"
            style={{ background: buildRgbGradientCss(props.curve) }}
            title="Primary RGB curve (t = 0..1)"
          />
          <Show when={props.randCurve}>
            {(rc) => (
              <div
                class="h-2.5 w-full rounded-sm border border-border opacity-90"
                style={{ background: buildRgbGradientCss(rc()) }}
                title="Random envelope RGB curve (t = 0..1)"
              />
            )}
          </Show>
        </div>
      </Show>

      <svg
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        class="block h-[84px] w-full select-none"
        role="img"
        aria-label={`${GRAPH_LABELS[props.name]} curve`}
      >
        <rect
          x={PAD_L}
          y={PAD_T}
          width={INNER_W}
          height={INNER_H}
          fill="#111419"
          stroke="#242934"
          stroke-width="1"
        />
        <For each={[0.25, 0.5, 0.75]}>
          {(t) => (
            <line
              x1={PAD_L + t * INNER_W}
              y1={PAD_T}
              x2={PAD_L + t * INNER_W}
              y2={PAD_T + INNER_H}
              stroke="#1f242d"
              stroke-width="1"
            />
          )}
        </For>

        <Show when={scalarPlot()}>
          {(p) => (
            <>
              <Show when={p().zeroY !== null}>
                <line
                  x1={PAD_L}
                  y1={p().zeroY ?? PAD_T}
                  x2={PAD_L + INNER_W}
                  y2={p().zeroY ?? PAD_T}
                  stroke="#343b4a"
                  stroke-dasharray="3,2"
                  stroke-width="1"
                />
              </Show>
              <Show when={p().envelopePath}>
                {(env) => <path d={env()} fill={accent()} fill-opacity="0.16" />}
              </Show>
              <Show when={p().pathB}>
                {(pb) => (
                  <path
                    d={pb()}
                    fill="none"
                    stroke={accent()}
                    stroke-opacity="0.65"
                    stroke-dasharray="3,2"
                    stroke-width="1.25"
                  />
                )}
              </Show>
              <path d={p().pathA} fill="none" stroke={accent()} stroke-width="1.75" />
              <For each={p().keysA}>
                {(k) => <circle cx={k.x} cy={k.y} r="2.2" fill={accent()} />}
              </For>
              <text
                x={PAD_L - 3}
                y={PAD_T + 7}
                text-anchor="end"
                fill="#7b8494"
                font-size="8.5"
                font-family="monospace"
              >
                {fmtAxisVal(p().maxY)}
              </text>
              <text
                x={PAD_L - 3}
                y={PAD_T + INNER_H}
                text-anchor="end"
                fill="#7b8494"
                font-size="8.5"
                font-family="monospace"
              >
                {fmtAxisVal(p().minY)}
              </text>
            </>
          )}
        </Show>

        <Show when={rgbPlots()}>
          {(list) => (
            <>
              <For each={list()}>
                {(item) => (
                  <>
                    <Show when={item.data.envelopePath}>
                      {(env) => <path d={env()} fill={item.stroke} fill-opacity="0.1" />}
                    </Show>
                    <Show when={item.data.pathB}>
                      {(pb) => (
                        <path
                          d={pb()}
                          fill="none"
                          stroke={item.stroke}
                          stroke-opacity="0.55"
                          stroke-dasharray="3,2"
                          stroke-width="1"
                        />
                      )}
                    </Show>
                    <path d={item.data.pathA} fill="none" stroke={item.stroke} stroke-width="1.5" />
                  </>
                )}
              </For>
              <text
                x={PAD_L - 3}
                y={PAD_T + 7}
                text-anchor="end"
                fill="#7b8494"
                font-size="8.5"
                font-family="monospace"
              >
                1.0
              </text>
              <text
                x={PAD_L - 3}
                y={PAD_T + INNER_H}
                text-anchor="end"
                fill="#7b8494"
                font-size="8.5"
                font-family="monospace"
              >
                0.0
              </text>
            </>
          )}
        </Show>

        <text x={PAD_L} y={SVG_H - 2} fill="#7b8494" font-size="8" font-family="monospace">
          0.0
        </text>
        <text
          x={PAD_L + INNER_W * 0.5}
          y={SVG_H - 2}
          text-anchor="middle"
          fill="#7b8494"
          font-size="8"
          font-family="monospace"
        >
          0.5
        </text>
        <text
          x={PAD_L + INNER_W}
          y={SVG_H - 2}
          text-anchor="end"
          fill="#7b8494"
          font-size="8"
          font-family="monospace"
        >
          1.0
        </text>
      </svg>
    </div>
  );
}

export function ElementCurvePlots(props: { element: EfxElement; showAll: boolean }) {
  const activeGraphs = createMemo(() => {
    const el = props.element;
    const out: { name: EfxGraphName; curve: EfxCurve; randCurve: EfxCurve | null }[] = [];
    for (const name of EFX_GRAPHS) {
      const curve = el.graphs[name];
      const randFlag = GRAPH_RAND_FLAG[name];
      const hasRand = (el.flagBits & randFlag) === randFlag;
      const randCurve = hasRand ? el.graphs[`${name}Rand`] : null;
      const isCustom =
        !isDefaultCurve(name, curve) || (randCurve !== null && !isDefaultCurve(name, randCurve));
      if (props.showAll || isCustom || name === 'rgb' || name === 'alpha' || name === 'size') {
        out.push({ name, curve, randCurve });
      }
    }
    return out;
  });

  return (
    <div class="flex flex-col gap-2">
      <For each={activeGraphs()}>
        {(g) => <SingleCurveCard name={g.name} curve={g.curve} randCurve={g.randCurve} />}
      </For>
    </div>
  );
}
