import { Show, createEffect, onSettled, untrack } from 'solid-js';
import { navigationRevision } from '../../app/registry';
import { vfsRevision } from '../../lib/sources';
import { BUTTON } from '../effects/parts';
import { MenuCatalog } from './MenuCatalog';
import { MenuInspector } from './MenuInspector';
import { StagePanel } from './StagePanel';
import {
  activeEntry,
  loadError,
  loadMenuFiles,
  progress,
  selected,
  setSelected,
  status,
  syncMenusUrl,
  takeStoredFiles,
  urlQuery,
  writeMenusUrl,
} from './store';

function LoadStatus() {
  return (
    <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-[13px]">
      <Show
        when={status() === 'error'}
        fallback={
          <p class="tabular">
            Loading menus... {progress().total > 0 ? `${progress().done}/${progress().total}` : ''}
          </p>
        }
      >
        <p>The menus could not be loaded.</p>
        <code class="max-w-full text-[12px] break-words text-red">{loadError()}</code>
        <button
          type="button"
          title="Try loading the menu files again"
          onClick={() => void loadMenuFiles()}
          class={BUTTON}
        >
          Retry
        </button>
      </Show>
    </div>
  );
}

export default function MenusView() {
  onSettled(() => {
    syncMenusUrl();
    window.addEventListener('storage', takeStoredFiles);
    return () => window.removeEventListener('storage', takeStoredFiles);
  });

  createEffect(
    () => navigationRevision(),
    () => syncMenusUrl(),
    { defer: true },
  );
  createEffect(
    () => vfsRevision(),
    () => void untrack(loadMenuFiles),
  );
  createEffect(
    () => (status() === 'ready' ? urlQuery() : null),
    (search) => {
      if (search !== null) writeMenusUrl(search);
    },
  );

  return (
    <Show when={status() === 'ready'} fallback={<LoadStatus />}>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <MenuCatalog />
        <Show
          when={activeEntry()}
          fallback={
            <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-[13px]">
              <p>
                There is no menu {selected().menu ? `named "${selected().menu}"` : ''}{' '}
                {selected().file ? `in ${selected().file}` : ''}
              </p>
              <button
                type="button"
                title="Show the main menu"
                onClick={() => setSelected({ menu: null, file: null })}
                class={BUTTON}
              >
                Show another one
              </button>
            </div>
          }
        >
          {(entry) => (
            <>
              <StagePanel entry={entry()} />
              <MenuInspector entry={entry()} />
            </>
          )}
        </Show>
      </div>
    </Show>
  );
}
