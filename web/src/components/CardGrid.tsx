import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import type { JSX } from '@solidjs/web';

export interface CardSpec {
  readonly minCol: number;
  readonly thumbH: number;
  readonly footerH: number;
}

export interface CardItem {
  readonly id: string;
  readonly pretty: string;
  readonly thumbUrl: string;
  readonly isCustom?: boolean;
  readonly overridesStock?: boolean;
}

const GAP = 12;
const PAD_X = 16;
const PAD_Y = 14;
const OVERSCAN_ROWS = 2;
const EAGER_THUMBS = 16;

/** A scrolling grid that only renders the cards in view. */
export function CardGrid<T extends CardItem>(props: {
  items: readonly T[];
  spec: CardSpec;
  /** The search, filters and sort. A change scrolls back to the top, new items alone do not. */
  listKey: string;
  thumbClass: string;
  thumbSize: readonly [width: number, height: number];
  title: (item: T) => string;
  meta: (item: T) => JSX.Element;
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

  createEffect(
    () => props.listKey,
    () => {
      if (containerEl) containerEl.scrollTop = 0;
      setScrollTop(0);
    },
    { defer: true },
  );

  const layout = createMemo(() => {
    const spec = props.spec;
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
                title={props.title(item)}
                class="group flex flex-col overflow-hidden rounded border border-border bg-bg-1 text-left transition-[border-color,background-color] duration-150 hover:border-border-strong hover:bg-bg-2"
                style={{ contain: 'layout style paint' }}
              >
                <div
                  class={`flex w-full items-center justify-center overflow-hidden border-b border-border ${props.thumbClass}`}
                  style={{ height: `${layout().spec.thumbH}px` }}
                >
                  <Show
                    when={item.thumbUrl}
                    fallback={<span class="font-mono text-[12px] text-text-2">Rendering...</span>}
                  >
                    <img
                      src={item.thumbUrl}
                      alt={item.pretty}
                      width={props.thumbSize[0]}
                      height={props.thumbSize[1]}
                      decoding="async"
                      loading={
                        visibleSlice().startIdx + localIdx() < EAGER_THUMBS ? 'eager' : 'lazy'
                      }
                      fetchpriority={
                        visibleSlice().startIdx + localIdx() < EAGER_THUMBS ? 'high' : 'auto'
                      }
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
                    {props.meta(item)}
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
