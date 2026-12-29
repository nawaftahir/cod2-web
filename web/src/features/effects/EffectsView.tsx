import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { navigationRevision } from '../../app/registry';
import { spacePressesFocused } from '../../lib/focus';
import { vfsRevision } from '../../lib/sources';
import { ElementCurvePlots } from './CurvePlot';
import { EffectCatalog } from './EffectCatalog';
import { EffectsViewportView } from './EffectsViewportView';
import { ElementInspector } from './ElementInspector';
import { ownEffects, storeOwnEffects } from './ownEffects';
import { BUTTON, FIELD, Toggle } from './parts';
import { RefsPanel } from './RefsPanel';
import { SourceEditor } from './SourceEditor';
import { StageToolbar } from './StageToolbar';
import { restart, stepBy, togglePlaying, TransportBar } from './TransportBar';
import {
  draftEfx,
  effectSource,
  engineLog,
  inspectedElement,
  inspectorTab,
  isEdited,
  loadEffectSource,
  selectedElement,
  setInspectorTab,
  setSelectedElement,
  shownElements,
  stageLoading,
  telemetry,
  type InspectorTab,
} from './stageStore';
import {
  activeEffect,
  effectLoopOnly,
  effectModsOnly,
  effectSearchQuery,
  effectSortBy,
  effectsError,
  effectsStatus,
  loadEffectsManifest,
  refreshCustomEffectsFromVfs,
  selectedEffectCategory,
  selectedEffectId,
  selectedEffectTheme,
  selectedElementBit,
  setSelectedEffectId,
  syncEffectsUrlFromLocation,
  writeEffectsUrlState,
} from './store';
import type { EffectTelemetry } from './types';

const TABS = [
  { id: 'elements', label: 'Elements', title: 'The parts this effect is made of' },
  { id: 'curves', label: 'Curves', title: 'How size, color and speed change over time' },
  { id: 'source', label: 'Source', title: 'Read and edit the .efx code live' },
  {
    id: 'refs',
    label: 'Refs',
    title: 'Script lines to copy, and the textures, models and maps it uses',
  },
  { id: 'log', label: 'Log', title: 'Messages the game would print about this file' },
] as const satisfies readonly { id: InspectorTab; label: string; title: string }[];

function onShortcut(e: KeyboardEvent): void {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const focused = document.activeElement;
  if (focused?.matches('input, textarea, select')) return;
  if (e.key === ' ') {
    // Space still presses a button reached with the keyboard
    if (spacePressesFocused()) return;
    togglePlaying();
  } else if (e.key === 'r') restart();
  else if (e.key === ',') stepBy(-1);
  else if (e.key === '.') stepBy(1);
  else return;
  e.preventDefault();
}

/** Why the stage does not play the effect itself, or null when it does. */
function stageProblem(): { readonly text: string; readonly canRetry: boolean } | null {
  const source = effectSource();
  if (source.state === 'loading') return null;
  if (source.state === 'offline') {
    return { text: `The game files could not be loaded. ${source.error}`, canRetry: true };
  }
  if (source.text === null) {
    return {
      text: `${source.file} is not in the game files. This is what the game plays instead.`,
      canRetry: false,
    };
  }
  if (draftEfx()?.failed && !isEdited()) {
    return {
      text: 'The game can not read this file. This is what it plays instead. See the log.',
      canRetry: false,
    };
  }
  return null;
}

async function retrySource(): Promise<void> {
  const file = activeEffect()?.file;
  if (file) await loadEffectSource(file);
}

function statsText(t: EffectTelemetry): string {
  const counts = [
    `${t.fps} fps`,
    `${t.particles} particles`,
    t.emitters && `${t.emitters} emitters`,
    t.decals && `${t.decals} decals`,
    t.lights && `${t.lights} lights`,
    `${t.drawCalls} draws`,
  ];
  return counts.filter(Boolean).join('  ');
}

function Stage() {
  return (
    <div class="relative flex min-h-80 flex-1 flex-col">
      <EffectsViewportView />
      <p class="tabular pointer-events-none absolute top-2 left-3 rounded bg-bg-1/80 px-1.5 font-mono text-[11px] text-text-1">
        {statsText(telemetry())}
      </p>
      <p class="pointer-events-none absolute bottom-2 left-3 rounded bg-bg-1/80 px-1.5 text-[11px] text-text-1">
        {stageLoading() || effectSource().state === 'loading'
          ? 'Loading...'
          : 'Shift+click a surface to move the effect'}
      </p>
      <Show when={stageProblem()}>
        {(problem) => (
          <div
            role="alert"
            class="absolute top-8 right-3 left-3 flex items-center gap-3 rounded border border-red bg-bg-1 px-3 py-2 text-[12px] text-text-0"
          >
            <span class="min-w-0 flex-1 break-words">{problem().text}</span>
            <Show when={problem().canRetry}>
              <button
                type="button"
                title="Try reading this effect again"
                onClick={() => void retrySource()}
                class={BUTTON}
              >
                Retry
              </button>
            </Show>
          </div>
        )}
      </Show>
    </div>
  );
}

function CurvesPanel() {
  const [showAll, setShowAll] = createSignal(false);
  return (
    <div class="min-h-0 flex-1 overflow-y-auto p-3">
      <div class="mb-2 flex gap-1.5">
        <select
          aria-label="Element"
          title="The element whose curves are shown"
          value={selectedElement()}
          onChange={(e) => setSelectedElement(Number(e.currentTarget.value))}
          class={`${FIELD} flex-1`}
        >
          <For each={shownElements()}>
            {(el, i) => (
              <option value={i()}>
                {i() + 1}. {el.type} {el.name}
              </option>
            )}
          </For>
        </select>
        <Toggle
          label="All"
          title="Also the curves left at the game's defaults"
          value={showAll()}
          onChange={setShowAll}
        />
      </div>
      <Show when={inspectedElement()}>
        {(el) => <ElementCurvePlots element={el()} showAll={showAll()} />}
      </Show>
    </div>
  );
}

function logLines(): string[] {
  return [...new Set([...(draftEfx()?.log ?? []), ...engineLog()])];
}

function LogPanel() {
  return (
    <div class="min-h-0 flex-1 overflow-y-auto p-3 font-mono text-[11px] text-text-1">
      <For each={logLines()} fallback="The game has nothing to say about this effect.">
        {(line) => <p class="mb-1 break-words">{line}</p>}
      </For>
    </div>
  );
}

function Inspector() {
  return (
    <aside class="flex shrink-0 flex-col border-border bg-bg-1 max-lg:border-t lg:w-96 lg:border-l">
      <div role="tablist" aria-label="Effect details" class="flex border-b border-border">
        <For each={TABS}>
          {({ id, label, title }) => (
            <button
              type="button"
              role="tab"
              title={title}
              aria-selected={inspectorTab() === id ? 'true' : 'false'}
              onClick={() => setInspectorTab(id)}
              class="h-9 flex-1 border-b-2 border-transparent text-[12px] text-text-2 hover:text-text-0 aria-selected:border-accent aria-selected:text-text-0"
            >
              {label}
              {id === 'log' && draftEfx()?.failed ? ' !' : ''}
              {id === 'source' && isEdited() ? ' *' : ''}
            </button>
          )}
        </For>
      </div>
      <Show when={inspectorTab() === 'elements'}>
        <ElementInspector />
      </Show>
      <Show when={inspectorTab() === 'curves'}>
        <CurvesPanel />
      </Show>
      <Show when={inspectorTab() === 'log'}>
        <LogPanel />
      </Show>
      <Show when={activeEffect()}>
        {(entry) => (
          <>
            <Show when={inspectorTab() === 'source'}>
              <SourceEditor effectId={entry().id} isOwn={entry().isOwn ?? false} />
            </Show>
            <Show when={inspectorTab() === 'refs'}>
              <RefsPanel entry={entry()} />
            </Show>
          </>
        )}
      </Show>
    </aside>
  );
}

function CatalogStatus() {
  return (
    <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <Show when={effectsStatus() === 'error'} fallback={<p>Loading effects...</p>}>
        <p>The list of effects could not be loaded.</p>
        <code class="text-[12px] text-red">{effectsError()}</code>
        <button
          type="button"
          title="Try loading the list of effects again"
          onClick={() => void loadEffectsManifest()}
          class={BUTTON}
        >
          Retry
        </button>
      </Show>
    </div>
  );
}

export default function EffectsView() {
  onSettled(() => {
    syncEffectsUrlFromLocation();
    void loadEffectsManifest();
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  });

  createEffect(
    () => navigationRevision(),
    () => syncEffectsUrlFromLocation(),
    { defer: true },
  );

  createEffect(
    () => ({ isReady: effectsStatus() === 'ready', revision: vfsRevision() }),
    ({ isReady, revision }) => {
      if (isReady) void refreshCustomEffectsFromVfs(revision);
    },
  );

  createEffect(
    () => ({
      q: effectSearchQuery(),
      cat: selectedEffectCategory(),
      theme: selectedEffectTheme(),
      el: selectedElementBit(),
      loop: effectLoopOnly(),
      mods: effectModsOnly(),
      sort: effectSortBy(),
      fx: selectedEffectId() ?? activeEffect()?.id ?? null,
    }),
    (state) => writeEffectsUrlState(state),
    { defer: true },
  );

  createEffect(
    () => ownEffects(),
    (effects) => storeOwnEffects(effects),
    { defer: true },
  );

  const activeFile = createMemo(() => activeEffect()?.file ?? null);
  createEffect(
    () => ({ file: activeFile(), revision: vfsRevision() }),
    ({ file }) => {
      if (file) void loadEffectSource(file);
    },
  );

  return (
    <Show when={effectsStatus() === 'ready'} fallback={<CatalogStatus />}>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <EffectCatalog />
        <Show
          when={activeEffect()}
          fallback={
            <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p>There is no effect named "{selectedEffectId()}".</p>
              <button
                type="button"
                title="Show the default effect"
                onClick={() => setSelectedEffectId(null)}
                class={BUTTON}
              >
                Show another one
              </button>
            </div>
          }
        >
          {(entry) => (
            <>
              <section class="flex min-w-0 flex-col max-lg:shrink-0 lg:flex-1">
                <StageToolbar entry={entry()} />
                <Stage />
                <TransportBar />
              </section>
              <Inspector />
            </>
          )}
        </Show>
      </div>
    </Show>
  );
}
