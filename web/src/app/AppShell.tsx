import { Errored, For, Loading, Show, createEffect, createSignal, lazy, onSettled } from 'solid-js';
import {
  ENABLED_FEATURES,
  activeFeature,
  activePath,
  bindRouterListener,
  navigateTo,
} from './registry';
import {
  closeModModal,
  customIwds,
  initGameFiles,
  modModalOpen,
  openModModal,
} from '../lib/sources';
import { BrandLogo, IconPlus, IconSearch } from '../components/Icons';
import { Tooltip } from '../components/Tooltip';
import { TexturesView } from '../features/textures/TexturesView';

const ModModal = lazy(() => import('./ModModal').then((m) => ({ default: m.ModModal })));
const CommandPalette = lazy(() =>
  import('../components/CommandPalette').then((m) => ({ default: m.CommandPalette })),
);
const ModelsView = lazy(() => import('../features/models/ModelsView'));
const EffectsView = lazy(() => import('../features/effects/EffectsView'));
const AnimsView = lazy(() => import('../features/anims/AnimsView'));
const SoundsView = lazy(() => import('../features/sounds/SoundsView'));
const WeaponsView = lazy(() => import('../features/weapons/WeaponsView'));
const MenusView = lazy(() => import('../features/menus/MenusView'));
const DemoView = lazy(() => import('../features/demo/DemoView'));

function bindShellShortcuts(togglePalette: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      togglePalette();
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < ENABLED_FEATURES.length) {
        e.preventDefault();
        navigateTo(ENABLED_FEATURES[idx].id);
      }
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

/** Shown when a page breaks or its code could not be downloaded, as after a new release. */
function PageError(props: { error: unknown }) {
  return (
    <div
      role="alert"
      class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-[13px]"
    >
      <p>This page could not be shown.</p>
      <code class="max-w-full text-[12px] break-words text-red">{String(props.error)}</code>
      <button
        type="button"
        title="Load the site again"
        onClick={() => window.location.reload()}
        class="inline-flex h-8 items-center rounded border border-border bg-bg-2 px-2.5 text-text-1 hover:text-text-0"
      >
        Reload
      </button>
    </div>
  );
}

export function AppShell() {
  const [cmdOpen, setCmdOpen] = createSignal(false);
  let navEl: HTMLElement | undefined;

  // On a narrow screen the open page can be outside the visible part of the bar
  const showOpenTab = () => {
    navEl?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  };
  createEffect(
    () => activeFeature(),
    () => {
      showOpenTab();
      // The tabs get wider when the font arrives
      void document.fonts.ready.then(showOpenTab);
    },
  );

  onSettled(() => {
    bindRouterListener();
    void initGameFiles();
    return bindShellShortcuts(() => setCmdOpen((v) => !v));
  });

  return (
    <div class="flex h-full min-h-0 flex-col bg-bg-0 text-text-0">
      <header class="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-bg-1 px-4">
        <div class="flex min-w-0 items-center gap-5">
          <a
            href={activePath()}
            title="Reset this page"
            onClick={(e) => {
              e.preventDefault();
              navigateTo(activeFeature());
            }}
            class="flex shrink-0 items-center gap-2.5 text-text-0 no-underline"
          >
            <BrandLogo size={26} />
            <span class="hidden text-[16px] font-semibold tracking-tight text-text-0 sm:inline">
              CoD2 Studio
            </span>
          </a>

          <Show when={ENABLED_FEATURES.length > 0}>
            <nav
              ref={(el) => {
                navEl = el;
              }}
              aria-label="Workspaces"
              class="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
            >
              <For each={ENABLED_FEATURES}>
                {(feat) => (
                  <button
                    type="button"
                    title={feat.description}
                    aria-current={activeFeature() === feat.id ? 'page' : undefined}
                    onClick={() => navigateTo(feat.id)}
                    class={`relative flex h-12 shrink-0 items-center px-2.5 text-[13px] font-medium transition-[color] duration-150 ${
                      activeFeature() === feat.id ? 'text-text-0' : 'text-text-1 hover:text-text-0'
                    }`}
                  >
                    <span>{feat.label}</span>
                    <Show when={activeFeature() === feat.id}>
                      <span class="absolute inset-x-2 bottom-0 h-0.5 bg-accent" />
                    </Show>
                  </button>
                )}
              </For>
            </nav>
          </Show>
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            title="Open command palette (Ctrl+K)"
            aria-label="Open command palette"
            class="inline-flex h-8 items-center gap-2 rounded border border-border bg-bg-2 px-2.5 text-[13px] text-text-1 transition-[background-color,border-color,color] duration-150 hover:border-border-strong hover:bg-bg-3 hover:text-text-0"
          >
            <IconSearch />
            <span class="hidden sm:inline">Commands</span>
            <span class="hidden font-mono text-[12px] text-text-2 md:inline">Ctrl+K</span>
          </button>

          <button
            type="button"
            onClick={() => openModModal()}
            title="Load custom mod or map .iwd archives"
            aria-label="Load mod .iwd files"
            class={`inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-[13px] transition-[background-color,border-color,color] duration-150 ${
              customIwds().length > 0
                ? 'border-accent/50 bg-accent/10 text-accent hover:bg-accent/15'
                : 'border-border bg-bg-2 text-text-1 hover:border-border-strong hover:bg-bg-3 hover:text-text-0'
            }`}
          >
            <IconPlus />
            <span class="hidden sm:inline">
              {customIwds().length > 0 ? `Mods (${customIwds().length})` : 'Mod .iwd'}
            </span>
          </button>
        </div>
      </header>

      <main class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Errored fallback={(err) => <PageError error={err()} />}>
          <Show when={activeFeature() === 'textures'}>
            <TexturesView />
          </Show>
          <Show when={activeFeature() === 'models'}>
            <Loading
              fallback={
                <div class="flex flex-1 items-center justify-center text-[13px] text-text-1">
                  Loading XModel 3D Studio...
                </div>
              }
            >
              <ModelsView />
            </Loading>
          </Show>
          <Show when={activeFeature() === 'effects'}>
            <Loading
              fallback={
                <div class="flex flex-1 items-center justify-center text-[13px] text-text-1">
                  Loading Effects Studio...
                </div>
              }
            >
              <EffectsView />
            </Loading>
          </Show>
          <Show when={activeFeature() === 'anims'}>
            <Loading
              fallback={
                <div class="flex flex-1 items-center justify-center text-[13px] text-text-1">
                  Loading Animations...
                </div>
              }
            >
              <AnimsView />
            </Loading>
          </Show>
          <Show when={activeFeature() === 'sounds'}>
            <Loading
              fallback={
                <div class="flex flex-1 items-center justify-center text-[13px] text-text-1">
                  Loading Sounds...
                </div>
              }
            >
              <SoundsView />
            </Loading>
          </Show>

          <Show when={activeFeature() === 'weapons'}>
            <Loading
              fallback={
                <div class="flex flex-1 items-center justify-center text-[13px] text-text-1">
                  Loading Weapons...
                </div>
              }
            >
              <WeaponsView />
            </Loading>
          </Show>
          <Show when={activeFeature() === 'menus'}>
            <Loading
              fallback={
                <div class="flex flex-1 items-center justify-center text-[13px] text-text-1">
                  Loading Menus...
                </div>
              }
            >
              <MenusView />
            </Loading>
          </Show>
          <Show when={activeFeature() === 'demo'}>
            <Loading
              fallback={
                <div class="flex flex-1 items-center justify-center text-[13px] text-text-1">
                  Loading Demo Viewer...
                </div>
              }
            >
              <DemoView />
            </Loading>
          </Show>
        </Errored>
      </main>

      <Show when={modModalOpen()}>
        <Loading>
          <ModModal onClose={closeModModal} />
        </Loading>
      </Show>

      <Tooltip />

      <Show when={cmdOpen()}>
        <Loading>
          <CommandPalette onClose={() => setCmdOpen(false)} />
        </Loading>
      </Show>
    </div>
  );
}
