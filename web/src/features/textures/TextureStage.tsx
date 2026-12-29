import { For, Loading, Show, createEffect, createSignal, lazy, onSettled } from 'solid-js';
import { IconColumns } from '../../components/Icons';
import { LoadFailed } from '../../components/LoadFailed';
import type { CubeFacesData } from './CubePreview3D';
import type { CubeLayoutMode } from './iwiDecode.worker';
import type { BackdropMode, TextureEntry } from './types';

const CubePreview3D = lazy(() => import('./CubePreview3D'));

export type ChannelMode = 'composite' | 'rgb' | 'r' | 'g' | 'b' | 'a' | 'normal' | 'relight';
export type TilingMode = 1 | 2 | 3;

export interface DecodedSurface {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

export interface CompareSurface {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly isNormal: boolean;
}

interface LoupeState {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
  readonly nx?: number;
  readonly ny?: number;
  readonly nz?: number;
}

const FACE_LABELS = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'] as const;

function toHex(n: number): string {
  return n.toString(16).padStart(2, '0').toUpperCase();
}

function backdropClass(mode: BackdropMode): string {
  if (mode === 'checker') return 'bg-checker';
  if (mode === 'light') return 'bg-[#e6e9ef]';
  if (mode === 'mid') return 'bg-[#6b7280]';
  return 'bg-[#090b0e]';
}

function processSurfacePixels(
  rgba: Uint8Array,
  w: number,
  h: number,
  mode: ChannelMode,
  lightX: number,
  lightY: number,
  lightZ: number,
  specular: boolean,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(new ArrayBuffer(rgba.length));
  if (mode === 'composite') {
    out.set(rgba);
    return out;
  }

  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const a = rgba[i + 3];

    if (mode === 'rgb') {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = 255;
    } else if (mode === 'r') {
      out[i] = r;
      out[i + 1] = r;
      out[i + 2] = r;
      out[i + 3] = 255;
    } else if (mode === 'g') {
      out[i] = g;
      out[i + 1] = g;
      out[i + 2] = g;
      out[i + 3] = 255;
    } else if (mode === 'b') {
      out[i] = b;
      out[i + 1] = b;
      out[i + 2] = b;
      out[i + 3] = 255;
    } else if (mode === 'a') {
      out[i] = a;
      out[i + 1] = a;
      out[i + 2] = a;
      out[i + 3] = 255;
    } else if (mode === 'normal') {
      const nx = (a / 255) * 2 - 1;
      const ny = (g / 255) * 2 - 1;
      const nz2 = 1 - nx * nx - ny * ny;
      const nz = nz2 > 0 ? Math.sqrt(nz2) : 0;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    } else {
      // Interactive 2D normal-map directional relighting
      const px = (i >> 2) % w;
      const py = Math.floor((i >> 2) / w);
      const u = (px + 0.5) / w;
      const v = (py + 0.5) / h;

      const nx = (a / 255) * 2 - 1;
      const ny = (g / 255) * 2 - 1;
      const nz2 = 1 - nx * nx - ny * ny;
      const nz = nz2 > 0 ? Math.sqrt(nz2) : 0;

      const lx = lightX - u;
      const ly = lightY - v;
      const lz = lightZ;
      const lLen = Math.hypot(lx, ly, lz) || 1;
      const dlx = lx / lLen;
      const dly = ly / lLen;
      const dlz = lz / lLen;

      const ndotl = Math.max(0, nx * dlx + ny * dly + nz * dlz);
      let spec = 0;
      if (specular && ndotl > 0) {
        const hx = dlx;
        const hy = dly;
        const hz = dlz + 1;
        const hLen = Math.hypot(hx, hy, hz) || 1;
        const ndoth = Math.max(0, (nx * hx + ny * hy + nz * hz) / hLen);
        spec = Math.pow(ndoth, 28) * 0.55;
      }

      const lit = Math.min(1, 0.16 + ndotl * 0.86 + spec);
      out[i] = Math.round(lit * 245);
      out[i + 1] = Math.round(lit * 238);
      out[i + 2] = Math.round(lit * 224);
      out[i + 3] = 255;
    }
  }
  return out;
}

export function TextureStage(props: {
  entry: TextureEntry;
  loadState: 'loading' | 'ready' | 'fallback';
  loadError: string;
  onRetry: () => void;
  surface: DecodedSurface | null;
  mipSizes: readonly { readonly width: number; readonly height: number }[];
  mipLevel: number;
  onMipChange: (mip: number) => void;
  facesCount: number;
  cubeMode: CubeLayoutMode | '3d';
  faceIndex: number;
  cubeFaces3D: CubeFacesData | null;
  onCubeViewChange: (mode: CubeLayoutMode | '3d', face: number) => void;
  channel: ChannelMode;
  onChannelChange: (mode: ChannelMode) => void;
  backdrop: BackdropMode;
  onBackdropChange: (b: BackdropMode) => void;
  compareSurface: CompareSurface | null;
  onClearCompare: () => void;
  onCanvasRef: (canvas: HTMLCanvasElement | null) => void;
}) {
  const [tiling, setTiling] = createSignal<TilingMode>(1);
  const [showSeams, setShowSeams] = createSignal<boolean>(true);
  const [zoom, setZoom] = createSignal<number>(1);
  const [pan, setPan] = createSignal<{ x: number; y: number }>({ x: 0, y: 0 });
  const [lightPos, setLightPos] = createSignal<{ x: number; y: number }>({ x: 0.35, y: 0.3 });
  const [lightZ, setLightZ] = createSignal<number>(0.45);
  const [relightSpec, setRelightSpec] = createSignal<boolean>(true);
  const [wipePct, setWipePct] = createSignal<number>(50);
  const [loupe, setLoupe] = createSignal<LoupeState | null>(null);

  let viewportEl: HTMLDivElement | undefined;
  let canvasEl: HTMLCanvasElement | undefined;
  let dragging = false;
  let wiping = false;
  let relightRaf = 0;
  let pendingLight: { x: number; y: number } | null = null;
  let dragStart = { sx: 0, sy: 0, px: 0, py: 0 };

  const fitDimsToViewport = (width: number, height: number, mult: number) => {
    const vp = viewportEl;
    if (!vp) return;
    const fitW = (vp.clientWidth - 48) / (width * mult);
    const fitH = (vp.clientHeight - 48) / (height * mult);
    const fit = Math.min(fitW, fitH, 4);
    setZoom(Math.max(0.1, Number(fit.toFixed(2))));
    setPan({ x: 0, y: 0 });
  };

  const fitToViewport = () => {
    const surf = props.surface;
    if (!surf) return;
    fitDimsToViewport(surf.width, surf.height, tiling());
  };

  onSettled(() => {
    return () => {
      if (relightRaf) cancelAnimationFrame(relightRaf);
      props.onCanvasRef(null);
    };
  });

  createEffect(
    () => props.entry.id,
    () => {
      setTiling(1);
      setPan({ x: 0, y: 0 });
      setLoupe(null);
      setWipePct(50);
    },
    { defer: true },
  );

  createEffect(
    () => {
      const s = props.surface;
      return s ? { width: s.width, height: s.height, mult: tiling() } : null;
    },
    (dims) => {
      if (dims) fitDimsToViewport(dims.width, dims.height, dims.mult);
    },
  );

  createEffect(
    () => ({
      surf: props.surface,
      ch: props.channel,
      tile: tiling(),
      seams: showSeams(),
      lp: lightPos(),
      lz: lightZ(),
      spec: relightSpec(),
      cmp: props.compareSurface,
      wipe: wipePct(),
      cube3d: props.cubeMode === '3d',
    }),
    (st) => {
      const canvas = canvasEl;
      if (!canvas || !st.surf || st.cube3d) return;
      const { width, height, rgba } = st.surf;
      const processed = processSurfacePixels(
        rgba,
        width,
        height,
        st.ch,
        st.lp.x,
        st.lp.y,
        st.lz,
        st.spec,
      );
      const baseImg = new ImageData(processed, width, height);

      const mult = st.cmp ? 1 : st.tile;
      canvas.width = width * mult;
      canvas.height = height * mult;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (mult === 1) {
        ctx.putImageData(baseImg, 0, 0);
      } else {
        const off = document.createElement('canvas');
        off.width = width;
        off.height = height;
        off.getContext('2d')?.putImageData(baseImg, 0, 0);
        for (let ty = 0; ty < mult; ty++) {
          for (let tx = 0; tx < mult; tx++) {
            ctx.drawImage(off, tx * width, ty * height);
          }
        }
        if (st.seams) {
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
          ctx.lineWidth = Math.max(1, Math.round(Math.max(width, height) / 256));
          for (let k = 1; k < mult; k++) {
            ctx.beginPath();
            ctx.moveTo(k * width + 0.5, 0);
            ctx.lineTo(k * width + 0.5, canvas.height);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, k * height + 0.5);
            ctx.lineTo(canvas.width, k * height + 0.5);
            ctx.stroke();
          }
        }
      }

      if (st.cmp) {
        const cmpPixels = processSurfacePixels(
          st.cmp.rgba,
          st.cmp.width,
          st.cmp.height,
          st.cmp.isNormal ? 'normal' : 'composite',
          0.5,
          0.5,
          0.5,
          false,
        );
        const cmpCanvas = document.createElement('canvas');
        cmpCanvas.width = st.cmp.width;
        cmpCanvas.height = st.cmp.height;
        cmpCanvas
          .getContext('2d')
          ?.putImageData(new ImageData(cmpPixels, st.cmp.width, st.cmp.height), 0, 0);

        const splitX = Math.round((st.wipe / 100) * canvas.width);
        ctx.save();
        ctx.beginPath();
        ctx.rect(splitX, 0, canvas.width - splitX, canvas.height);
        ctx.clip();
        ctx.drawImage(cmpCanvas, 0, 0, canvas.width, canvas.height);
        ctx.restore();

        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = Math.max(1.5, canvas.width / 220);
        ctx.beginPath();
        ctx.moveTo(splitX + 0.5, 0);
        ctx.lineTo(splitX + 0.5, canvas.height);
        ctx.stroke();
      }
    },
  );

  const handleCanvasMove = (e: MouseEvent) => {
    const canvas = canvasEl;
    const surf = props.surface;
    if (!canvas || !surf) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;

    if (wiping && props.compareSurface) {
      setWipePct(Math.max(2, Math.min(98, Math.round(u * 100))));
      return;
    }

    if (props.channel === 'relight') {
      pendingLight = { x: Math.max(0, Math.min(1, u)), y: Math.max(0, Math.min(1, v)) };
      if (!relightRaf) {
        relightRaf = requestAnimationFrame(() => {
          relightRaf = 0;
          if (pendingLight) {
            setLightPos(pendingLight);
            pendingLight = null;
          }
        });
      }
    }

    const cx = Math.floor(u * canvas.width);
    const cy = Math.floor(v * canvas.height);
    if (cx < 0 || cy < 0 || cx >= canvas.width || cy >= canvas.height) {
      setLoupe(null);
      return;
    }
    const px = cx % surf.width;
    const py = cy % surf.height;
    const off = (py * surf.width + px) * 4;
    const r = surf.rgba[off];
    const g = surf.rgba[off + 1];
    const b = surf.rgba[off + 2];
    const a = surf.rgba[off + 3];

    if (props.channel === 'normal' || props.channel === 'relight') {
      const nx = (a / 255) * 2 - 1;
      const ny = (g / 255) * 2 - 1;
      const nz2 = 1 - nx * nx - ny * ny;
      const nz = nz2 > 0 ? Math.sqrt(nz2) : 0;
      setLoupe({ x: px, y: py, r, g, b, a, nx, ny, nz });
    } else {
      setLoupe({ x: px, y: py, r, g, b, a });
    }
  };

  const handleWheel = (e: WheelEvent) => {
    if (props.cubeMode === '3d') return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setZoom((z) => Math.max(0.1, Math.min(16, Number((z * factor).toFixed(3)))));
  };

  const cubeSelectValue = () => {
    if (props.cubeMode === '3d') return '3d';
    if (props.cubeMode === 'cross') return 'cross';
    if (props.cubeMode === 'sheet') return 'sheet';
    return `face:${props.faceIndex}`;
  };

  return (
    <div class="flex min-h-0 min-w-0 flex-1 flex-col bg-bg-0">
      <div class="flex flex-wrap items-center gap-2 border-b border-border bg-bg-1 px-3 py-2 text-[12px]">
        <div
          class="inline-flex overflow-hidden rounded border border-border bg-bg-0"
          role="group"
          aria-label="Channel mode"
        >
          <For
            each={
              [
                ['composite', 'RGBA', 'Color with transparency'],
                ['rgb', 'RGB', 'Color without transparency'],
                ['r', 'R', 'Only red'],
                ['g', 'G', 'Only green'],
                ['b', 'B', 'Only blue'],
                ['a', 'A', 'Only the alpha channel'],
                ['normal', 'Normal', 'Show it as a normal map'],
                ['relight', 'Relight', 'Light the normal map with your cursor'],
              ] as const
            }
          >
            {([mode, label, title]) => (
              <button
                type="button"
                disabled={props.cubeMode === '3d'}
                title={title}
                onClick={() => props.onChannelChange(mode)}
                class={`h-7 px-2 transition-[background-color,color] duration-150 ${
                  props.channel === mode
                    ? 'bg-bg-3 font-medium text-text-0'
                    : 'text-text-2 hover:text-text-0'
                }`}
              >
                {label}
              </button>
            )}
          </For>
        </div>

        <Show when={props.mipSizes.length > 1}>
          <select
            aria-label="Mip level"
            title="Smaller versions the game uses at a distance"
            value={String(props.mipLevel)}
            onChange={(e) => props.onMipChange(Number.parseInt(e.currentTarget.value, 10))}
            class="h-7 rounded border border-border bg-bg-2 px-2 text-[12px] text-text-0"
          >
            <For each={props.mipSizes}>
              {(lvl, idx) => (
                <option value={String(idx())}>
                  Mip {idx()} ({lvl.width}x{lvl.height})
                </option>
              )}
            </For>
          </select>
        </Show>

        <Show when={props.facesCount === 6}>
          <select
            aria-label="Cubemap view"
            title="How to lay out the six sides"
            value={cubeSelectValue()}
            onChange={(e) => {
              const v = e.currentTarget.value;
              if (v === '3d') props.onCubeViewChange('3d', 0);
              else if (v === 'cross') props.onCubeViewChange('cross', 0);
              else if (v === 'sheet') props.onCubeViewChange('sheet', 0);
              else props.onCubeViewChange('face', Number.parseInt(v.slice(5), 10) || 0);
            }}
            class="h-7 rounded border border-border bg-bg-2 px-2 text-[12px] text-text-0"
          >
            <option value="sheet">3x2 sheet</option>
            <option value="cross">Cross unfold</option>
            <option value="3d">3D sky sphere</option>
            <For each={FACE_LABELS}>
              {(lbl, idx) => (
                <option value={`face:${idx()}`}>
                  Face {idx()} ({lbl})
                </option>
              )}
            </For>
          </select>
        </Show>

        <Show when={props.cubeMode !== '3d' && !props.compareSurface}>
          <div
            class="inline-flex overflow-hidden rounded border border-border bg-bg-0"
            role="group"
            aria-label="Seamless tiling"
          >
            <For each={[1, 2, 3] as const}>
              {(mult) => (
                <button
                  type="button"
                  disabled={!props.surface}
                  title={
                    mult === 1
                      ? 'Show it once'
                      : `Repeat it ${mult}x${mult}, to check that it tiles`
                  }
                  onClick={() => setTiling(mult)}
                  class={`h-7 px-2 transition-[background-color,color] duration-150 ${
                    tiling() === mult
                      ? 'bg-bg-3 font-medium text-text-0'
                      : 'text-text-2 hover:text-text-0'
                  }`}
                >
                  {mult}x{mult}
                </button>
              )}
            </For>
          </div>

          <Show when={tiling() > 1}>
            <label
              title="Draw lines where the copies meet"
              class="inline-flex cursor-pointer items-center gap-1 text-text-1 select-none"
            >
              <input
                type="checkbox"
                checked={showSeams()}
                onChange={(e) => setShowSeams(e.currentTarget.checked)}
                class="accent-accent"
              />
              <span>Seams</span>
            </label>
          </Show>
        </Show>

        <Show when={props.channel === 'relight' && props.cubeMode !== '3d'}>
          <div class="flex items-center gap-2 border-l border-border pl-2">
            <label
              title="Height of the light above the texture"
              class="inline-flex items-center gap-1.5 text-text-1"
            >
              <span>Height</span>
              <input
                type="range"
                min="0.15"
                max="1.2"
                step="0.05"
                value={String(lightZ())}
                onInput={(e) => setLightZ(Number.parseFloat(e.currentTarget.value))}
                class="w-16 accent-accent"
              />
            </label>
            <label
              title="Add shine"
              class="inline-flex cursor-pointer items-center gap-1 text-text-1 select-none"
            >
              <input
                type="checkbox"
                checked={relightSpec()}
                onChange={(e) => setRelightSpec(e.currentTarget.checked)}
                class="accent-accent"
              />
              <span>Spec</span>
            </label>
          </div>
        </Show>

        <Show when={props.compareSurface}>
          {(cmp) => (
            <div class="flex items-center gap-2 rounded border border-accent/50 bg-accent/10 px-2 py-0.5 text-accent">
              <IconColumns />
              <span class="max-w-36 truncate">Compare: {cmp().label}</span>
              <button
                type="button"
                title="Stop comparing"
                onClick={() => props.onClearCompare()}
                class="text-text-0 hover:text-accent-bright"
              >
                Exit
              </button>
            </div>
          )}
        </Show>

        <Show when={props.cubeMode !== '3d'}>
          <div class="ml-auto flex items-center gap-2">
            <div
              class="inline-flex overflow-hidden rounded border border-border bg-bg-0"
              role="group"
              aria-label="Zoom"
            >
              <button
                type="button"
                title="Fit the whole texture in view"
                onClick={() => fitToViewport()}
                class="h-7 px-2 text-text-1 transition-[background-color,color] duration-150 hover:bg-bg-2 hover:text-text-0"
              >
                Fit
              </button>
              <For each={[1, 2, 4] as const}>
                {(z) => (
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(z);
                      setPan({ x: 0, y: 0 });
                    }}
                    class={`h-7 px-2 transition-[background-color,color] duration-150 ${
                      Math.abs(zoom() - z) < 0.05
                        ? 'bg-bg-3 text-text-0'
                        : 'text-text-2 hover:text-text-0'
                    }`}
                  >
                    {z * 100}%
                  </button>
                )}
              </For>
            </div>

            <div
              class="inline-flex overflow-hidden rounded border border-border bg-bg-0"
              role="group"
              aria-label="Stage backdrop"
              title="Background behind transparent parts"
            >
              <For
                each={
                  [
                    ['checker', 'Check'],
                    ['dark', 'Dark'],
                    ['mid', 'Mid'],
                    ['light', 'Light'],
                  ] as const
                }
              >
                {([b, label]) => (
                  <button
                    type="button"
                    onClick={() => props.onBackdropChange(b)}
                    class={`h-7 px-2 transition-[background-color,color] duration-150 ${
                      props.backdrop === b ? 'bg-bg-3 text-text-0' : 'text-text-2 hover:text-text-0'
                    }`}
                  >
                    {label}
                  </button>
                )}
              </For>
            </div>
          </div>
        </Show>
      </div>

      <div
        ref={(el) => {
          viewportEl = el;
        }}
        onWheel={handleWheel}
        onMouseDown={(e) => {
          if (props.cubeMode === '3d') return;
          if (props.compareSurface && e.shiftKey) {
            wiping = true;
            return;
          }
          dragging = true;
          dragStart = { sx: e.clientX, sy: e.clientY, px: pan().x, py: pan().y };
        }}
        onMouseMove={(e) => {
          if (!dragging) return;
          setPan({
            x: dragStart.px + (e.clientX - dragStart.sx),
            y: dragStart.py + (e.clientY - dragStart.sy),
          });
        }}
        onMouseUp={() => {
          dragging = false;
          wiping = false;
        }}
        onMouseLeave={() => {
          dragging = false;
          wiping = false;
          setLoupe(null);
        }}
        class={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden select-none ${
          props.cubeMode === '3d' ? 'bg-bg-0' : backdropClass(props.backdrop)
        }`}
      >
        <Show
          when={props.loadState === 'ready'}
          fallback={
            <Show
              when={props.loadState === 'loading'}
              fallback={
                <LoadFailed
                  thumbUrl={props.entry.thumbUrl}
                  name={props.entry.pretty}
                  error={props.loadError}
                  onRetry={props.onRetry}
                />
              }
            >
              <span class="font-mono text-[13px] text-text-1">Decoding {props.entry.file}...</span>
            </Show>
          }
        >
          <Show
            when={props.cubeMode === '3d'}
            fallback={
              <canvas
                ref={(el) => {
                  canvasEl = el;
                  props.onCanvasRef(el);
                }}
                onMouseMove={handleCanvasMove}
                class="block max-w-none shadow-[0_8px_32px_rgba(0,0,0,0.45)]"
                style={{
                  transform: `translate3d(${pan().x}px, ${pan().y}px, 0) scale(${zoom()})`,
                  'image-rendering': zoom() >= 1.5 ? 'pixelated' : 'auto',
                }}
              />
            }
          >
            <Loading
              fallback={
                <span class="font-mono text-[13px] text-text-1">Loading 3D sky viewer...</span>
              }
            >
              <CubePreview3D data={props.cubeFaces3D} />
            </Loading>
          </Show>
        </Show>

        <Show when={props.compareSurface && props.loadState === 'ready' && props.cubeMode !== '3d'}>
          <div class="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2.5 rounded border border-border-strong bg-bg-1/90 px-3 py-1.5 text-[12px] text-text-1">
            <span>Split {wipePct()}%</span>
            <input
              type="range"
              min="0"
              max="100"
              value={String(wipePct())}
              onInput={(e) => setWipePct(Number.parseInt(e.currentTarget.value, 10))}
              class="w-36 accent-accent"
            />
          </div>
        </Show>
      </div>

      <div class="tabular flex h-8 shrink-0 items-center justify-between gap-4 border-t border-border bg-bg-1 px-3 text-[12px] text-text-2">
        <span>
          <Show
            when={props.surface}
            fallback={
              <span>
                {props.entry.w}x{props.entry.h} (thumbnail)
              </span>
            }
          >
            {(surf) => (
              <span>
                {surf().width}x{surf().height} · Zoom {Math.round(zoom() * 100)}%
              </span>
            )}
          </Show>
        </span>

        <Show
          when={loupe()}
          fallback={
            <span class="truncate">
              {props.channel === 'relight'
                ? 'Move cursor to relight normal · Wheel zoom · Drag pan'
                : 'Wheel zoom · Drag pan · Left/Right navigate'}
            </span>
          }
        >
          {(px) => (
            <span class="flex items-center gap-2 font-mono text-text-1">
              <span
                class="inline-block h-3 w-3 rounded-[2px] border border-border-strong"
                style={{
                  background: `rgba(${px().r}, ${px().g}, ${px().b}, ${px().a / 255})`,
                }}
              />
              <span>
                ({px().x}, {px().y}) #{toHex(px().r)}
                {toHex(px().g)}
                {toHex(px().b)} A:{px().a}
              </span>
              <Show when={px().nx !== undefined}>
                <span class="text-cyan">
                  N({px().nx!.toFixed(2)}, {px().ny!.toFixed(2)}, {px().nz!.toFixed(2)})
                </span>
              </Show>
            </span>
          )}
        </Show>
      </div>
    </div>
  );
}
