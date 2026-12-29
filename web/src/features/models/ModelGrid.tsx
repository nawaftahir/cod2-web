import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import type { ModelCardDensity, ModelEntry } from './types';

const DENSITY_SPEC: Record<ModelCardDensity, { minCol: number; thumbH: number; footerH: number }> =
  {
    sm: { minCol: 176, thumbH: 132, footerH: 50 },
    md: { minCol: 224, thumbH: 168, footerH: 52 },
    lg: { minCol: 288, thumbH: 216, footerH: 54 },
  };

const GAP = 12;
const PAD_X = 16;
const PAD_Y = 14;
const OVERSCAN_ROWS = 2;

function formatTris(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k tris`;
  return `${n} tris`;
}

export function ModelGrid(props: {
  items: readonly ModelEntry[];
  density: ModelCardDensity;
  onSelect: (id: string) => void;
}) {
  const [scrollTop, setScrollTop] = createSignal(0);
  const [viewportW, setViewportW] = createSignal(1200);
  const [viewportH, setViewportH] = createSignal(720);
  let containerEl: HTMLDivElement | undefined;
  let rafId = 0;

  onSettled(() => {
    const el = containerEl;
    if (!el) return undefined;
    const measure = () => {
      setViewportW(el.clientWidth || 1200);
      setViewportH(el.clientHeight || 720);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  });

  let prevListSig = '';
  createEffect(
    () => props.items,
    (items) => {
      const sig =
        items.length === 0 ? '0' : `${items.length}:${items[0].id}:${items[items.length - 1].id}`;
      if (sig === prevListSig) return;
      const hadPrev = prevListSig !== '';
      prevListSig = sig;
      if (!hadPrev) return;
      if (containerEl) containerEl.scrollTop = 0;
      setScrollTop(0);
    },
  );

  const layout = createMemo(() => {
    const spec = DENSITY_SPEC[props.density];
    const innerW = Math.max(240, viewportW() - PAD_X * 2);
    const cols = Math.max(1, Math.floor((innerW + GAP) / (spec.minCol + GAP)));
    const rowH = spec.thumbH + spec.footerH + GAP;
    const totalRows = Math.ceil(props.items.length / cols);
    const totalHeight = Math.max(0, totalRows * rowH - GAP + PAD_Y * 2);
    return { spec, cols, rowH, totalRows, totalHeight };
  });

  const visibleSlice = createMemo(() => {
    const { cols, rowH, totalRows } = layout();
    const top = Math.max(0, scrollTop() - PAD_Y);
    const startRow = Math.max(0, Math.floor(top / rowH) - OVERSCAN_ROWS);
    const endRow = Math.min(totalRows, Math.ceil((top + viewportH()) / rowH) + OVERSCAN_ROWS);
    const startIdx = startRow * cols;
    const endIdx = Math.min(props.items.length, endRow * cols);
    return {
      offsetY: PAD_Y + startRow * rowH,
      startIdx,
      slice: props.items.slice(startIdx, endIdx),
    };
  });

  const handleScroll = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (containerEl) setScrollTop(containerEl.scrollTop);
    });
  };

  return (
    <div
      ref={(el) => {
        containerEl = el;
      }}
      onScroll={handleScroll}
      class="min-h-0 flex-1 overflow-y-auto"
    >
      <div class="relative w-full" style={{ height: `${layout().totalHeight}px` }}>
        <div
          class="absolute inset-x-0 grid"
          style={{
            transform: `translate3d(0, ${visibleSlice().offsetY}px, 0)`,
            'padding-left': `${PAD_X}px`,
            'padding-right': `${PAD_X}px`,
            gap: `${GAP}px`,
            'grid-template-columns': `repeat(${layout().cols}, minmax(0, 1fr))`,
            contain: 'layout style',
          }}
        >
          <For each={visibleSlice().slice}>
            {(item, localIdx) => (
              <button
                type="button"
                onClick={() => props.onSelect(item.id)}
                title={`${item.id} (${item.tris.toLocaleString()} tris, ${item.lods.length} LODs)`}
                class="group flex flex-col overflow-hidden rounded border border-border bg-bg-1 text-left transition-[border-color,background-color] duration-150 hover:border-border-strong hover:bg-bg-2"
                style={{ contain: 'layout style paint' }}
              >
                <div
                  class="flex w-full items-center justify-center overflow-hidden border-b border-border bg-[radial-gradient(circle_at_50%_40%,#1b212c_0%,#0c0f14_100%)]"
                  style={{ height: `${layout().spec.thumbH}px` }}
                >
                  <Show
                    when={item.thumbUrl}
                    fallback={<span class="font-mono text-[12px] text-text-2">Rendering...</span>}
                  >
                    <img
                      src={item.thumbUrl}
                      alt={item.pretty}
                      width={384}
                      height={288}
                      decoding="async"
                      loading={visibleSlice().startIdx + localIdx() < 12 ? 'eager' : 'lazy'}
                      fetchpriority={visibleSlice().startIdx + localIdx() < 12 ? 'high' : 'auto'}
                      class="max-h-full max-w-full object-contain transition-[transform] duration-150 group-hover:scale-[1.03]"
                    />
                  </Show>
                </div>

                <div
                  class="flex flex-col justify-center gap-0.5 px-2.5"
                  style={{ height: `${layout().spec.footerH}px` }}
                >
                  <div class="flex items-baseline justify-between gap-2">
                    <span class="min-w-0 truncate text-[13px] font-medium text-text-0">
                      {item.pretty}
                    </span>
                    <Show when={item.isCustom}>
                      <span class="shrink-0 text-[12px] font-medium text-accent">
                        {item.overridesStock ? 'Override' : 'Mod'}
                      </span>
                    </Show>
                  </div>
                  <div class="tabular flex items-center gap-1.5 truncate text-[12px] text-text-2">
                    <span>{formatTris(item.tris)}</span>
                    <span>·</span>
                    <span>
                      {item.lods.length} {item.lods.length === 1 ? 'LOD' : 'LODs'}
                    </span>
                    <Show when={item.skinned}>
                      <span>·</span>
                      <span class="text-cyan">{item.bones}b</span>
                    </Show>
                    <Show when={!item.skinned && item.tags > 0}>
                      <span>·</span>
                      <span>{item.tags}t</span>
                    </Show>
                  </div>
                </div>
              </button>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}
