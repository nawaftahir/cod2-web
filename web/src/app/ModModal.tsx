import { For, Show, createSignal, onSettled } from 'solid-js';
import { Portal } from '@solidjs/web';
import { addCustomIwds, clearCustomIwds, customIwds, removeCustomIwd } from '../lib/sources';
import { IconClose, IconPlus } from '../components/Icons';

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function bindEscapeKey(onEscape: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onEscape();
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

async function handleIwdInput(e: Event): Promise<void> {
  const input = e.currentTarget;
  if (!(input instanceof HTMLInputElement)) return;
  if (input.files && input.files.length > 0) {
    await addCustomIwds(input.files);
    input.value = '';
  }
}

export function ModModal(props: { onClose: () => void }) {
  const [draggingOver, setDraggingOver] = createSignal(false);
  let iwdInputEl: HTMLInputElement | undefined;

  onSettled(() => bindEscapeKey(() => props.onClose()));

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDraggingOver(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void addCustomIwds(e.dataTransfer.files);
    }
  };

  return (
    <Portal>
      <div
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mod and map archives"
          class="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-md border border-border-strong bg-bg-1 shadow-[0_24px_64px_rgba(0,0,0,0.75)]"
        >
          <div class="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h2 class="text-[15px] font-semibold text-text-0">Mod and map archives</h2>
            <button
              type="button"
              onClick={() => props.onClose()}
              aria-label="Close modal"
              title="Close (Esc)"
              class="inline-flex h-7 w-7 items-center justify-center rounded text-text-1 transition-[background-color,color] duration-150 hover:bg-bg-3 hover:text-text-0"
            >
              <IconClose />
            </button>
          </div>

          <div class="flex flex-col gap-4 overflow-y-auto px-5 py-4">
            <p class="text-[13px] leading-relaxed text-text-1">
              Load custom <code class="text-text-0">.iwd</code> mod or map archives to browse and
              inspect their textures, models, animations, and effects alongside stock Call of Duty 2
              assets. Archives stay in your browser session and are never uploaded.
            </p>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingOver(true);
              }}
              onDragLeave={() => setDraggingOver(false)}
              onDrop={handleDrop}
              class={`flex flex-col items-center justify-center gap-2.5 rounded border border-dashed px-4 py-6 text-center transition-[border-color,background-color] duration-150 ${
                draggingOver() ? 'border-accent bg-accent/10' : 'border-border-strong bg-bg-0/60'
              }`}
            >
              <p class="text-[13px] text-text-1">Drop .iwd archives here, or pick from disk</p>
              <button
                type="button"
                title="Pick .iwd files from your computer"
                onClick={() => iwdInputEl?.click()}
                class="inline-flex items-center gap-1.5 rounded bg-accent px-3.5 py-1.5 text-[13px] font-medium text-bg-0 transition-[background-color] duration-150 hover:bg-accent-bright"
              >
                <IconPlus />
                <span>Select .iwd files</span>
              </button>
            </div>

            <Show when={customIwds().length > 0}>
              <section class="border-t border-border pt-3.5">
                <div class="mb-2 flex items-center justify-between">
                  <h3 class="text-[13px] font-medium text-text-0">
                    Loaded mod archives ({customIwds().length})
                  </h3>
                  <button
                    type="button"
                    title="Take out all mods"
                    onClick={() => void clearCustomIwds()}
                    class="text-[12px] text-text-1 transition-[color] duration-150 hover:text-text-0"
                  >
                    Release all
                  </button>
                </div>
                <div class="max-h-44 divide-y divide-border overflow-y-auto border-y border-border">
                  <For each={customIwds()}>
                    {(file) => (
                      <div class="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                        <span class="min-w-0 truncate font-mono text-[12px] text-text-0">
                          {file.name}
                        </span>
                        <div class="flex shrink-0 items-center gap-3">
                          <span class="tabular text-[12px] text-text-2">{formatMb(file.size)}</span>
                          <button
                            type="button"
                            title="Take out this mod"
                            onClick={() => void removeCustomIwd(file.name)}
                            class="text-[12px] text-text-1 transition-[color] duration-150 hover:text-red"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </section>
            </Show>

            <input
              ref={(el) => {
                iwdInputEl = el;
              }}
              type="file"
              accept=".iwd"
              multiple
              class="hidden"
              onChange={(e) => void handleIwdInput(e)}
            />
          </div>
        </div>
      </div>
    </Portal>
  );
}
