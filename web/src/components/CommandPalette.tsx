import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { Portal } from '@solidjs/web';
import { ENABLED_FEATURES, navigateTo } from '../app/registry';
import { clearCustomIwds, customIwds, openModModal } from '../lib/sources';
import { IconSearch } from './Icons';

interface CommandItem {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly hint?: string;
  readonly run: () => void;
}

function bindPaletteEscape(onEscape: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onEscape();
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

export function CommandPalette(props: { onClose: () => void }) {
  const [query, setQuery] = createSignal('');
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  let inputEl: HTMLInputElement | undefined;

  onSettled(() => {
    inputEl?.focus();
    return bindPaletteEscape(() => props.onClose());
  });

  const items = createMemo<CommandItem[]>(() => {
    const navItems: CommandItem[] = ENABLED_FEATURES.map((f, idx) => ({
      id: `nav-${f.id}`,
      label: `Open ${f.label}`,
      group: 'Workspaces',
      hint: `Alt+${idx + 1}`,
      run: () => navigateTo(f.id),
    }));

    const actions: CommandItem[] = [
      {
        id: 'manage-mods',
        label: 'Load custom mod or map .iwd archives',
        group: 'Mods',
        hint: '.iwd',
        run: () => openModModal(),
      },
    ];

    if (customIwds().length > 0) {
      actions.push({
        id: 'clear-mods',
        label: `Release all session mod archives (${customIwds().length})`,
        group: 'Mods',
        run: () => {
          void clearCustomIwds();
        },
      });
    }

    return [...navItems, ...actions];
  });

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    if (!q) return items();
    return items().filter(
      (it) => it.label.toLowerCase().includes(q) || it.group.toLowerCase().includes(q),
    );
  });

  createEffect(
    () => query(),
    () => {
      setSelectedIndex(0);
    },
  );

  const execute = (item: CommandItem | undefined) => {
    if (!item) return;
    props.onClose();
    item.run();
  };

  const handleInputKeyDown = (e: KeyboardEvent) => {
    const list = filtered();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (list.length ? (i + 1) % list.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => (list.length ? (i - 1 + list.length) % list.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(list[selectedIndex()]);
    }
  };

  return (
    <Portal>
      <div
        class="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-[14vh]"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          class="w-full max-w-lg overflow-hidden rounded-md border border-border-strong bg-bg-1 shadow-[0_24px_64px_rgba(0,0,0,0.75)]"
        >
          <div class="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5">
            <IconSearch class="shrink-0 text-text-2" />
            <input
              ref={(el) => {
                inputEl = el;
              }}
              type="text"
              placeholder="Jump to workspace or action..."
              value={query()}
              onInput={(e) => setQuery(e.currentTarget.value)}
              onKeyDown={handleInputKeyDown}
              class="min-w-0 flex-1 bg-transparent text-[13px] text-text-0 placeholder:text-text-2 focus:outline-none"
            />
            <span class="font-mono text-[12px] text-text-2">Esc</span>
          </div>

          <div class="max-h-72 overflow-y-auto py-1.5">
            <For
              each={filtered()}
              fallback={
                <div class="px-4 py-6 text-center text-[13px] text-text-2">
                  No matching commands
                </div>
              }
            >
              {(item, index) => (
                <button
                  type="button"
                  onMouseEnter={() => setSelectedIndex(index())}
                  onClick={() => execute(item)}
                  class={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-[13px] transition-[background-color,color] duration-150 ${
                    selectedIndex() === index()
                      ? 'bg-bg-3 text-text-0'
                      : 'text-text-1 hover:bg-bg-2 hover:text-text-0'
                  }`}
                >
                  <span class="min-w-0 truncate">{item.label}</span>
                  <span class="flex shrink-0 items-center gap-2 text-[12px] text-text-2">
                    <span>{item.group}</span>
                    <Show when={item.hint}>
                      {(hint) => <span class="font-mono text-text-1">{hint()}</span>}
                    </Show>
                  </span>
                </button>
              )}
            </For>
          </div>
        </div>
      </div>
    </Portal>
  );
}
