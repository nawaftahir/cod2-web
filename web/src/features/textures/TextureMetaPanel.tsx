import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import { isFeatureEnabled, navigateTo } from '../../app/registry';
import { ALPHA_MODES } from '../../lib/taxonomy';
import { IconCheck, IconColumns, IconCopy, IconDownload } from '../../components/Icons';
import type { HistogramStats } from './iwiDecode.worker';
import type { TextureEntry, TextureRefData } from './types';

export interface MaterialPeer {
  readonly id: string;
  readonly slot: string;
  readonly material: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function flagSummary(flags: number): string {
  const parts: string[] = [];
  if (flags & 0x01) parts.push('NoPicmip');
  if (flags & 0x02) parts.push('NoMipmaps');
  if (flags & 0x04) parts.push('Cube');
  const hex = `0x${flags.toString(16).padStart(2, '0')}`;
  return parts.length ? `${hex} (${parts.join(', ')})` : hex;
}

function drawHistogram(canvas: HTMLCanvasElement, stats: HistogramStats): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  let maxVal = 1;
  for (let i = 0; i < stats.bins; i++) {
    if (stats.r[i] > maxVal) maxVal = stats.r[i];
    if (stats.g[i] > maxVal) maxVal = stats.g[i];
    if (stats.b[i] > maxVal) maxVal = stats.b[i];
  }
  const logMax = Math.log1p(maxVal);

  const drawChannel = (bins: Uint32Array, stroke: string) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let i = 0; i < stats.bins; i++) {
      const x = (i / (stats.bins - 1)) * w;
      const norm = Math.log1p(bins[i]) / logMax;
      const y = h - norm * (h - 4) - 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };

  drawChannel(stats.r, 'rgba(248, 113, 113, 0.85)');
  drawChannel(stats.g, 'rgba(52, 211, 153, 0.85)');
  drawChannel(stats.b, 'rgba(56, 189, 248, 0.85)');
  drawChannel(stats.a, 'rgba(245, 158, 11, 0.55)');
}

export function TextureMetaPanel(props: {
  entry: TextureEntry;
  refs: TextureRefData | undefined;
  refsReady: boolean;
  peers: readonly MaterialPeer[];
  histogram: HistogramStats | null;
  rawByteLength: number | null;
  canExportDecoded: boolean;
  canExportRaw: boolean;
  activeCompareId: string | null;
  onDownloadRawPng: () => void;
  onDownloadViewPng: () => void;
  onDownloadDds: () => void;
  onDownloadIwi: () => void;
  onSelectTexture: (id: string) => void;
  onComparePeer: (peerId: string, label: string) => void;
  onCloseInspector: () => void;
}) {
  const [copied, setCopied] = createSignal<string | null>(null);
  const [matFilter, setMatFilter] = createSignal<string>('');
  const [histCanvas, setHistCanvas] = createSignal<HTMLCanvasElement | undefined>(undefined);

  const modelsEnabled = isFeatureEnabled('models');
  const effectsEnabled = isFeatureEnabled('effects');

  createEffect(
    () => props.entry.id,
    () => {
      setMatFilter('');
    },
    { defer: true },
  );

  createEffect(
    () => ({ el: histCanvas(), stats: props.histogram }),
    ({ el, stats }) => {
      if (el && stats) drawHistogram(el, stats);
    },
  );

  const copyText = (text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied((cur) => (cur === text ? null : cur)), 1400);
  };

  const mats = createMemo(() => props.refs?.mats ?? []);
  const models = createMemo(() => props.refs?.models ?? []);
  const fxs = createMemo(() => props.refs?.fxs ?? []);
  const maps = createMemo(() => props.refs?.maps ?? []);

  const filteredMats = createMemo(() => {
    const q = matFilter().trim().toLowerCase();
    if (!q) return mats();
    return mats().filter(
      ([m, slot]) => m.toLowerCase().includes(q) || slot.toLowerCase().includes(q),
    );
  });

  return (
    <aside class="flex w-full shrink-0 flex-col divide-y divide-border overflow-y-auto border-t border-border bg-bg-1 lg:w-84 lg:border-t-0 lg:border-l">
      <section class="flex flex-col gap-2.5 p-4">
        <h3 class="text-[13px] font-semibold text-text-0">Export and copy</h3>
        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={!props.canExportDecoded}
            onClick={() => props.onDownloadRawPng()}
            title="Download clean 1x1 full-res decoded PNG of active mip"
            class="inline-flex h-7 items-center gap-1.5 rounded bg-accent px-2.5 text-[12px] font-medium text-bg-0 transition-[background-color] duration-150 hover:bg-accent-bright"
          >
            <IconDownload />
            <span>PNG (Raw)</span>
          </button>
          <button
            type="button"
            disabled={!props.canExportDecoded}
            onClick={() => props.onDownloadViewPng()}
            title="Download current channel/relight/tiling canvas view as PNG"
            class="inline-flex h-7 items-center gap-1.5 rounded border border-border-strong bg-bg-2 px-2.5 text-[12px] text-text-0 transition-[background-color] duration-150 hover:bg-bg-3"
          >
            <IconDownload />
            <span>PNG (View)</span>
          </button>
          <button
            type="button"
            disabled={!props.canExportRaw}
            onClick={() => props.onDownloadDds()}
            title="Export standard 128-byte-header DirectX DDS"
            class="inline-flex h-7 items-center gap-1.5 rounded border border-border-strong bg-bg-2 px-2.5 text-[12px] text-text-0 transition-[background-color] duration-150 hover:bg-bg-3"
          >
            <IconDownload />
            <span>DDS</span>
          </button>
          <button
            type="button"
            disabled={!props.canExportRaw}
            onClick={() => props.onDownloadIwi()}
            title="Download raw original .iwi bytes"
            class="inline-flex h-7 items-center gap-1.5 rounded border border-border-strong bg-bg-2 px-2.5 text-[12px] text-text-0 transition-[background-color] duration-150 hover:bg-bg-3"
          >
            <IconDownload />
            <span>.IWI</span>
          </button>
        </div>

        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => copyText(props.entry.id)}
            class="inline-flex h-7 items-center gap-1.5 rounded border border-border bg-bg-0 px-2 text-[12px] text-text-1 transition-[border-color,color] duration-150 hover:border-border-strong hover:text-text-0"
          >
            <Show when={copied() === props.entry.id} fallback={<IconCopy />}>
              <IconCheck class="text-green" />
            </Show>
            <span>{copied() === props.entry.id ? 'Copied ID' : 'Copy ID'}</span>
          </button>
          <button
            type="button"
            onClick={() => copyText(props.entry.file)}
            class="inline-flex h-7 items-center gap-1.5 rounded border border-border bg-bg-0 px-2 text-[12px] text-text-1 transition-[border-color,color] duration-150 hover:border-border-strong hover:text-text-0"
          >
            <Show when={copied() === props.entry.file} fallback={<IconCopy />}>
              <IconCheck class="text-green" />
            </Show>
            <span>{copied() === props.entry.file ? 'Copied path' : 'Copy path'}</span>
          </button>
        </div>
      </section>

      <section class="flex flex-col gap-2.5 p-4">
        <h3 class="text-[13px] font-semibold text-text-0">IWI v5 metadata</h3>
        <dl class="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 text-[12px]">
          <dt class="text-text-2">Format</dt>
          <dd class="tabular font-mono text-text-0">
            {props.entry.fmtName} (#{props.entry.fmt})
          </dd>
          <dt class="text-text-2">Dimensions</dt>
          <dd class="tabular text-text-0">
            {props.entry.w} x {props.entry.h}
            {props.entry.cube ? ' (6 faces)' : ''}
          </dd>
          <dt class="text-text-2">Mip levels</dt>
          <dd class="tabular text-text-0">{props.entry.mips}</dd>
          <dt class="text-text-2">Category</dt>
          <dd class="text-text-0">
            {props.entry.typeName}
            {props.entry.themeName ? ` / ${props.entry.themeName}` : ''}
          </dd>
          <dt class="text-text-2">Alpha</dt>
          <dd class="text-text-0">{ALPHA_MODES[props.entry.alphaMode] ?? 'Opaque'}</dd>
          <dt class="text-text-2">Flags</dt>
          <dd class="font-mono text-text-0">{flagSummary(props.entry.flags)}</dd>
          <dt class="text-text-2">Source</dt>
          <dd class="truncate font-mono text-text-0">{props.entry.sourceName || 'unknown'}</dd>
          <Show when={props.rawByteLength !== null}>
            <dt class="text-text-2">File size</dt>
            <dd class="tabular font-mono text-text-0">{formatBytes(props.rawByteLength!)}</dd>
          </Show>
        </dl>
      </section>

      <Show when={props.histogram}>
        {(stats) => (
          <section class="flex flex-col gap-2 p-4">
            <h3 class="text-[13px] font-semibold text-text-0">Channel histogram</h3>
            <canvas
              ref={(el) => {
                setHistCanvas(el);
              }}
              width={260}
              height={54}
              class="h-14 w-full rounded border border-border bg-bg-0"
            />
            <div class="tabular flex items-center justify-between text-[12px] text-text-2">
              <span>Opaque {stats().opaquePct}%</span>
              <span>Cutout {stats().cutoutPct}%</span>
              <span>Blend {stats().translucentPct}%</span>
            </div>
          </section>
        )}
      </Show>

      <Show when={props.peers.length > 0}>
        <section class="flex flex-col gap-2 p-4">
          <h3 class="text-[13px] font-semibold text-text-0">
            Material peers ({props.peers.length})
          </h3>
          <div class="flex flex-col divide-y divide-border border-y border-border">
            <For each={props.peers.slice(0, 8)}>
              {(peer) => (
                <div class="flex items-center justify-between gap-2 py-1.5 text-[12px]">
                  <button
                    type="button"
                    onClick={() => props.onSelectTexture(peer.id)}
                    title={`Open ${peer.id} (${peer.slot} in ${peer.material})`}
                    class="min-w-0 flex-1 truncate text-left font-mono text-text-0 transition-[color] duration-150 hover:text-accent"
                  >
                    {peer.id}
                  </button>
                  <span class="shrink-0 text-text-2">{peer.slot}</span>
                  <Show when={props.canExportDecoded}>
                    <button
                      type="button"
                      onClick={() => props.onComparePeer(peer.id, `${peer.slot}: ${peer.id}`)}
                      title={`Compare ${peer.id} in split wipe`}
                      class={`inline-flex h-6 items-center gap-1 rounded px-1.5 transition-[background-color,color] duration-150 ${
                        props.activeCompareId === peer.id
                          ? 'bg-accent/20 text-accent'
                          : 'text-text-2 hover:bg-bg-2 hover:text-text-0'
                      }`}
                    >
                      <IconColumns />
                    </button>
                  </Show>
                </div>
              )}
            </For>
          </div>
        </section>
      </Show>

      <section class="flex flex-col gap-2 p-4">
        <div class="flex items-baseline justify-between">
          <h3 class="text-[13px] font-semibold text-text-0">Materials</h3>
          <span class="tabular text-[12px] text-text-2">{props.entry.matCount}</span>
        </div>
        <Show when={mats().length > 8}>
          <input
            type="text"
            placeholder="Filter materials..."
            value={matFilter()}
            onInput={(e) => setMatFilter(e.currentTarget.value)}
            class="h-7 rounded border border-border bg-bg-0 px-2 text-[12px] text-text-0 placeholder:text-text-2"
          />
        </Show>
        <Show
          when={props.refsReady || props.entry.matCount === 0}
          fallback={<p class="text-[12px] text-text-2">Loading reverse references...</p>}
        >
          <Show
            when={filteredMats().length > 0}
            fallback={<p class="text-[12px] text-text-2">No stock material references</p>}
          >
            <div class="max-h-40 divide-y divide-border overflow-y-auto border-y border-border">
              <For each={filteredMats().slice(0, 100)}>
                {([mat, slot]) => (
                  <button
                    type="button"
                    onClick={() => copyText(mat)}
                    title="Click to copy material name"
                    class="flex w-full items-center justify-between gap-2 py-1 text-left text-[12px] transition-[color] duration-150 hover:text-accent"
                  >
                    <span class="min-w-0 truncate font-mono text-text-0">{mat}</span>
                    <span class="shrink-0 text-text-2">{copied() === mat ? 'copied' : slot}</span>
                  </button>
                )}
              </For>
            </div>
          </Show>
        </Show>
      </section>

      <section class="flex flex-col gap-2 p-4">
        <div class="flex items-baseline justify-between">
          <h3 class="text-[13px] font-semibold text-text-0">XModels</h3>
          <span class="tabular text-[12px] text-text-2">{props.entry.modelCount}</span>
        </div>
        <Show
          when={props.refsReady || props.entry.modelCount === 0}
          fallback={<p class="text-[12px] text-text-2">Loading reverse references...</p>}
        >
          <Show
            when={models().length > 0}
            fallback={<p class="text-[12px] text-text-2">No stock XModel references</p>}
          >
            <div class="max-h-36 divide-y divide-border overflow-y-auto border-y border-border">
              <For each={models().slice(0, 100)}>
                {(model) => (
                  <button
                    type="button"
                    onClick={() => {
                      if (modelsEnabled) {
                        props.onCloseInspector();
                        navigateTo('models', `inspect=${encodeURIComponent(model)}`);
                      } else {
                        copyText(model);
                      }
                    }}
                    title={modelsEnabled ? 'Open in XModel Studio' : 'Click to copy XModel ID'}
                    class="flex w-full items-center justify-between gap-2 py-1 text-left text-[12px] transition-[color] duration-150 hover:text-accent"
                  >
                    <span class="min-w-0 truncate font-mono text-text-0">{model}</span>
                    <span class="shrink-0 text-text-2">
                      {copied() === model ? 'copied' : modelsEnabled ? 'Open' : 'Copy'}
                    </span>
                  </button>
                )}
              </For>
            </div>
          </Show>
        </Show>
      </section>

      <Show when={props.entry.fxCount > 0 || fxs().length > 0}>
        <section class="flex flex-col gap-2 p-4">
          <div class="flex items-baseline justify-between">
            <h3 class="text-[13px] font-semibold text-text-0">Effects (.efx)</h3>
            <span class="tabular text-[12px] text-text-2">{props.entry.fxCount}</span>
          </div>
          <Show
            when={props.refsReady}
            fallback={<p class="text-[12px] text-text-2">Loading reverse references...</p>}
          >
            <div class="max-h-32 divide-y divide-border overflow-y-auto border-y border-border">
              <For each={fxs().slice(0, 80)}>
                {(fx) => (
                  <button
                    type="button"
                    onClick={() => {
                      if (effectsEnabled) {
                        props.onCloseInspector();
                        navigateTo('effects', `fx=${encodeURIComponent(fx)}`);
                      } else {
                        copyText(`fx/${fx}.efx`);
                      }
                    }}
                    title={effectsEnabled ? 'Open in Effects Studio' : 'Click to copy effect path'}
                    class="flex w-full items-center justify-between gap-2 py-1 text-left text-[12px] transition-[color] duration-150 hover:text-accent"
                  >
                    <span class="min-w-0 truncate font-mono text-text-0">{fx}</span>
                    <span class="shrink-0 text-text-2">
                      {copied() === `fx/${fx}.efx` ? 'copied' : effectsEnabled ? 'Open' : 'Copy'}
                    </span>
                  </button>
                )}
              </For>
            </div>
          </Show>
        </section>
      </Show>

      <Show when={props.entry.mapCount > 0 || maps().length > 0}>
        <section class="flex flex-col gap-2 p-4">
          <div class="flex items-baseline justify-between">
            <h3 class="text-[13px] font-semibold text-text-0">Stock maps</h3>
            <span class="tabular text-[12px] text-text-2">{props.entry.mapCount}</span>
          </div>
          <Show
            when={props.refsReady}
            fallback={<p class="text-[12px] text-text-2">Loading reverse references...</p>}
          >
            <div class="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[12px] text-text-1">
              <For each={maps()}>{(mapName) => <span>{mapName}</span>}</For>
            </div>
          </Show>
        </section>
      </Show>
    </aside>
  );
}
