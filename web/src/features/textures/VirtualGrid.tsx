import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import type { BackdropMode, CardDensity, TextureEntry } from './types';

const DENSITY_SPEC: Record<CardDensity, { minCol: number; thumbH: number; footerH: number }> = {
  sm: { minCol: 148, thumbH: 112, footerH: 48 },
  md: { minCol: 192, thumbH: 148, footerH: 50 },
  lg: { minCol: 248, thumbH: 196, footerH: 52 },
};

const GAP = 12;
const PAD_X = 16;
const PAD_Y = 14;
const OVERSCAN_ROWS = 2;

function stageBackdropClass(mode: BackdropMode): string {
  if (mode === 'checker') return 'bg-checker';
  if (mode === 'light') return 'bg-[#e6e9ef]';
  if (mode === 'mid') return 'bg-[#6b7280]';
  return 'bg-[#090b0e]';
}

function alphaText(mode: number): string {
  if (mode === 1) return 'Cutout';
  if (mode === 2) return 'Alpha';
  return '';
}

export function VirtualGrid(props: {
  items: readonly TextureEntry[];
  density: CardDensity;
  backdrop: BackdropMode;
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

  // Reset scroll to top when the filtered result list changes
  createEffect(
    () => props.items,
    () => {
      if (containerEl) containerEl.scrollTop = 0;
      setScrollTop(0);
    },
    { defer: true },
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
                title={`${item.id} (${item.w}x${item.h} ${item.fmtName})`}
                class="group flex flex-col overflow-hidden rounded border border-border bg-bg-1 text-left transition-[border-color,background-color] duration-150 hover:border-border-strong hover:bg-bg-2"
                style={{ contain: 'layout style paint' }}
              >
                <div
                  class={`flex w-full items-center justify-center overflow-hidden border-b border-border ${stageBackdropClass(props.backdrop)}`}
                  style={{ height: `${layout().spec.thumbH}px` }}
                >
                  <img
                    src={item.thumbUrl}
                    alt={item.pretty}
                    width={256}
                    height={256}
                    decoding="async"
                    loading={visibleSlice().startIdx + localIdx() < 16 ? 'eager' : 'lazy'}
                    fetchpriority={visibleSlice().startIdx + localIdx() < 16 ? 'high' : 'auto'}
                    class="max-h-full max-w-full object-contain transition-[transform] duration-150 group-hover:scale-[1.03]"
                  />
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
                    <span>
                      {item.w}x{item.h}
                    </span>
                    <span>·</span>
                    <span>{item.fmtName}</span>
                    <Show when={item.cube}>
                      <span>·</span>
                      <span class="text-cyan">Cube</span>
                    </Show>
                    <Show when={!item.cube && alphaText(item.alphaMode)}>
                      {(label) => (
                        <>
                          <span>·</span>
                          <span>{label()}</span>
                        </>
                      )}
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
