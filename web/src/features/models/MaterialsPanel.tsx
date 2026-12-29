import { For, Show, createEffect, createSignal } from 'solid-js';
import { navigateTo } from '../../app/registry';
import type { SurfaceDetail } from './ModelViewport';

export function MaterialsPanel(props: {
  lodIndex: number;
  surfaces: readonly SurfaceDetail[];
  fallbackMats: readonly string[];
  referencedTexs: readonly string[];
  hiddenSurfaces: ReadonlySet<number>;
  soloSurface: number | null;
  onToggleHide: (idx: number) => void;
  onToggleSolo: (idx: number) => void;
  onCopy: (text: string) => void;
  copiedText: string | null;
  onCloseStudio: () => void;
}) {
  const [expanded, setExpanded] = createSignal<number | null>(0);

  createEffect(
    () => props.surfaces,
    () => {
      setExpanded(0);
    },
    { defer: true },
  );

  return (
    <div class="flex flex-col divide-y divide-border">
      <section class="flex flex-col gap-2 p-4">
        <div class="flex items-baseline justify-between">
          <h3 class="text-[13px] font-semibold text-text-0">
            LOD {props.lodIndex} surfaces and materials
          </h3>
          <span class="tabular text-[12px] text-text-2">
            {props.surfaces.length || props.fallbackMats.length}
          </span>
        </div>

        <Show
          when={props.surfaces.length > 0}
          fallback={
            <Show
              when={props.fallbackMats.length > 0}
              fallback={<p class="text-[12px] text-text-2">No material data loaded yet</p>}
            >
              <div class="max-h-48 divide-y divide-border overflow-y-auto border-y border-border">
                <For each={props.fallbackMats}>
                  {(mat, idx) => (
                    <button
                      type="button"
                      onClick={() => props.onCopy(mat)}
                      class="flex w-full items-center justify-between gap-2 py-1.5 text-left text-[12px] transition-[color] duration-150 hover:text-accent"
                    >
                      <span class="min-w-0 truncate font-mono text-text-0">{mat}</span>
                      <span class="shrink-0 text-text-2">
                        {props.copiedText === mat ? 'copied' : `surf ${idx()}`}
                      </span>
                    </button>
                  )}
                </For>
              </div>
            </Show>
          }
        >
          <div class="flex flex-col divide-y divide-border border-y border-border">
            <For each={props.surfaces}>
              {(surf) => {
                const isHidden = () =>
                  props.soloSurface !== null
                    ? props.soloSurface !== surf.index
                    : props.hiddenSurfaces.has(surf.index);
                const isSolo = () => props.soloSurface === surf.index;
                const isOpen = () => expanded() === surf.index;

                return (
                  <div class={`py-2 text-[12px] ${isHidden() ? 'opacity-50' : ''}`}>
                    <div class="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded((cur) => (cur === surf.index ? null : surf.index))
                        }
                        class="min-w-0 flex-1 truncate text-left font-mono text-text-0 transition-[color] duration-150 hover:text-accent"
                        title={surf.materialName}
                      >
                        #{surf.index} {surf.materialName}
                      </button>

                      <div class="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => props.onToggleSolo(surf.index)}
                          title="Solo surface"
                          class={`h-5 rounded border px-1.5 text-[11px] transition-[border-color,color] duration-150 ${
                            isSolo()
                              ? 'border-accent text-accent'
                              : 'border-border text-text-2 hover:border-border-strong hover:text-text-0'
                          }`}
                        >
                          S
                        </button>
                        <button
                          type="button"
                          onClick={() => props.onToggleHide(surf.index)}
                          title={isHidden() ? 'Show surface' : 'Hide surface'}
                          class="h-5 rounded border border-border px-1.5 text-[11px] text-text-2 transition-[border-color,color] duration-150 hover:border-border-strong hover:text-text-0"
                        >
                          {isHidden() ? 'Show' : 'Hide'}
                        </button>
                      </div>
                    </div>

                    <Show when={isOpen()}>
                      <div class="mt-2 flex flex-col gap-2 rounded bg-bg-0 p-2.5 text-[11.5px]">
                        <dl class="grid grid-cols-[80px_1fr] gap-x-2 gap-y-1">
                          <dt class="text-text-2">Techset</dt>
                          <dd class="truncate font-mono text-text-1">{surf.techniqueSet}</dd>
                          <dt class="text-text-2">Cull / Alpha</dt>
                          <dd class="text-text-1">
                            {surf.cullFace} · {surf.alphaTest}
                          </dd>
                          <dt class="text-text-2">Blend / Z</dt>
                          <dd class="text-text-1">
                            {surf.blendOp} · {surf.depthWrite ? 'Z-write' : 'No Z-write'} · sort{' '}
                            {surf.sortKey}
                          </dd>
                        </dl>

                        <Show when={surf.textures.length > 0}>
                          <div class="flex flex-col gap-1 border-t border-border pt-1.5">
                            <For each={surf.textures}>
                              {(t) => (
                                <button
                                  type="button"
                                  onClick={() => {
                                    props.onCloseStudio();
                                    navigateTo(
                                      'textures',
                                      `inspect=${encodeURIComponent(t.image)}`,
                                    );
                                  }}
                                  class="flex w-full items-center justify-between gap-2 text-left transition-[color] duration-150 hover:text-accent"
                                >
                                  <span class="min-w-0 truncate font-mono text-text-0">
                                    {t.image}
                                  </span>
                                  <span class="shrink-0 text-text-2">{t.slot}</span>
                                </button>
                              )}
                            </For>
                          </div>
                        </Show>
                      </div>
                    </Show>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>
      </section>

      <section class="flex flex-col gap-2 p-4">
        <div class="flex items-baseline justify-between">
          <h3 class="text-[13px] font-semibold text-text-0">Referenced textures</h3>
          <span class="tabular text-[12px] text-text-2">{props.referencedTexs.length}</span>
        </div>
        <Show
          when={props.referencedTexs.length > 0}
          fallback={<p class="text-[12px] text-text-2">No stock texture references</p>}
        >
          <div class="max-h-48 divide-y divide-border overflow-y-auto border-y border-border">
            <For each={props.referencedTexs}>
              {(tex) => (
                <button
                  type="button"
                  onClick={() => {
                    props.onCloseStudio();
                    navigateTo('textures', `inspect=${encodeURIComponent(tex)}`);
                  }}
                  title="Open texture in IWI Texture Gallery"
                  class="flex w-full items-center justify-between gap-2 py-1 text-left text-[12px] transition-[color] duration-150 hover:text-accent"
                >
                  <span class="min-w-0 truncate font-mono text-text-0">{tex}</span>
                  <span class="shrink-0 text-text-2">IWI</span>
                </button>
              )}
            </For>
          </div>
        </Show>
      </section>
    </div>
  );
}
