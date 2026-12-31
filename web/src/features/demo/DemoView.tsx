import {
  For,
  Loading,
  Show,
  createEffect,
  createMemo,
  createSignal,
  lazy,
  onSettled,
} from 'solid-js';
import { positionsAt, type MatchReport } from '@cod2-studio/analytics';
import { navigationRevision } from '../../app/registry';
import { addCustomIwds } from '../../lib/sources';
import { BUTTON, CopyButton, Segmented } from '../effects/parts';
import { clock, hold, play, time } from './clock';
import { PAGE_KEYS, bindDemoKeys, type PageKey } from './keys';
import { GROUP_COLORS } from './mapDraw';
import { MatchPanel } from './MatchPanel';
import { LoadingBar, OpenError, OpenPanel, PickDemo } from './OpenPanel';
import { isDemoName } from './remoteDemo';
import {
  closeDemo,
  currentRound,
  demo,
  demos,
  loading,
  momentLink,
  openDemoFiles,
  openFromAddress,
  report,
  showDemo,
} from './store';
import { TacticalMap } from './TacticalMap';
import { Timeline } from './Timeline';
import { Transport } from './Transport';
import {
  is3dReady,
  layout,
  nextCamera,
  nextLayout,
  setLayout,
  setMuted,
  setScoreboard,
  toggleFullscreen,
} from './view';

const View3D = lazy(() => import('./View3D'));

const LAYOUTS = [
  { id: 'map', label: '2D map', title: 'The map from above (V)' },
  { id: 'both', label: 'Both', title: 'The map and 3D side by side (V)' },
  { id: '3d', label: '3D view', title: 'The demo in the game engine (V)' },
] as const;

const VIEW_KEYS: readonly PageKey[] = [
  { keys: ['v'], shown: 'V', does: '2D, both or 3D', run: nextLayout },
];
const KEYS_3D: readonly PageKey[] = [
  ...VIEW_KEYS,
  { keys: ['c'], shown: 'C', does: 'Camera: eyes, behind, free', run: nextCamera },
  {
    keys: ['b'],
    shown: 'B',
    does: 'Scoreboard of the game, or hold Tab over the picture',
    run: () => setScoreboard((on) => !on),
  },
  { keys: ['m'], shown: 'M', does: 'Sound on or off', run: () => setMuted((on) => !on) },
  {
    keys: ['f'],
    shown: 'F',
    does: 'Fill the screen with 3D',
    run: () => toggleFullscreen(document.querySelector('[data-view-3d]')),
  },
];
const viewKeys = () => (layout() === 'map' ? VIEW_KEYS : KEYS_3D);

const GAMETYPES: Record<string, string> = {
  dm: 'Deathmatch',
  tdm: 'Team Deathmatch',
  sd: 'Search and Destroy',
  ctf: 'Capture the Flag',
  hq: 'Headquarters',
};

/** Both teams with the score and who is alive at this moment. */
function ScoreHeader(props: { report: MatchReport }) {
  const alive = createMemo(() => {
    const seen = positionsAt(props.report.tracks, time());
    return ([1, 2] as const).map(
      (group) => seen.filter((p) => props.report.players[p.player]?.group === group).length,
    );
  });
  // A round has the score it began with
  const score = () => {
    const { rounds, score: final } = props.report;
    const last = rounds.at(-1);
    if (!last || time() >= last.end) return final;
    return (currentRound() ?? rounds[0]).score;
  };
  const map = () => props.report.maps.findLast((m) => m.start <= time()) ?? props.report.maps[0];

  const team = (i: 0 | 1) => (
    <span class="flex min-w-0 items-center gap-1.5">
      <span class="size-2 shrink-0 rounded-full" style={{ background: GROUP_COLORS[i ? 2 : 1] }} />
      <span class="truncate text-text-0">{props.report.groups[i]}</span>
      <span
        class="tabular shrink-0 whitespace-nowrap text-[11px] text-text-2"
        title="Players the demo shows alive"
      >
        {alive()[i]} alive
      </span>
    </span>
  );

  return (
    <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-[12px] max-sm:basis-full">
      <span class="text-text-1">
        {map()?.map}{' '}
        <span class="text-text-2">{GAMETYPES[map()?.gametype] ?? map()?.gametype}</span>
      </span>
      <Show when={props.report.players.some((p) => p.group)}>
        <span class="flex min-w-0 items-center gap-2">
          {team(0)}
          <strong class="tabular text-[15px] whitespace-nowrap">
            {score()[0]} : {score()[1]}
          </strong>
          {team(1)}
        </span>
      </Show>
      <Show when={props.report.oneLife && currentRound()}>
        {(round) => (
          <span class="tabular text-text-2">
            Round {round().number}
            {round().overtime ? ' (overtime)' : ''},{' '}
            {clock(Math.max(0, time() - round().start) + props.report.start)}
          </span>
        )}
      </Show>
    </div>
  );
}

function KeyHelp(props: { more: readonly PageKey[]; onClose: () => void }) {
  let dialog: HTMLDialogElement | undefined;
  onSettled(() => dialog?.showModal());
  return (
    <dialog
      ref={(el) => {
        dialog = el;
      }}
      aria-label="Keys of this page"
      onClose={() => props.onClose()}
      onClick={(e) => {
        if (e.target === dialog) dialog?.close();
      }}
      class="m-auto max-h-[85vh] w-[min(92vw,30rem)] overflow-y-auto rounded border border-border-strong bg-bg-1 p-4 text-[12px] text-text-1 backdrop:bg-black/60"
    >
      <h2 class="m-0 mb-2 text-[13px] font-semibold text-text-0">Keys of this page</h2>
      <dl class="m-0 grid grid-cols-[7rem_1fr] gap-y-1.5">
        <For each={[...props.more, ...PAGE_KEYS]}>
          {(k) => (
            <>
              <dt class="font-mono text-text-0">{k.shown}</dt>
              <dd class="m-0">{k.does}</dd>
            </>
          )}
        </For>
      </dl>
      <form method="dialog" class="mt-3 text-right">
        <button type="submit" class={BUTTON}>
          Close
        </button>
      </form>
    </dialog>
  );
}

const HINT_KEY = 'cod2-studio.demo-hint';
const wasHintRead = () => {
  try {
    return localStorage.getItem(HINT_KEY) !== null;
  } catch {
    return false;
  }
};

/** What to do first, until it is closed once. */
function FirstHint() {
  const [isOpen, setIsOpen] = createSignal(!wasHintRead());
  const close = () => {
    setIsOpen(false);
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      // Private window: it is back next time
    }
  };
  return (
    <Show when={isOpen()}>
      <div class="flex shrink-0 items-center gap-3 border-b border-border bg-accent/10 px-3 py-2 text-[12px] text-text-1">
        <p class="m-0 min-w-0 flex-1">
          <strong class="text-text-0">New here?</strong> Press <strong>Space</strong> to play. Click
          a player on the map or in the list to follow them. Click a kill, a round or a highlight to
          jump to it. <strong>3D view</strong> shows the match as in the game.
        </p>
        <button type="button" title="Do not show this again" onClick={close} class={BUTTON}>
          Got it
        </button>
      </div>
    </Show>
  );
}

function takeFiles(files: readonly File[]): void {
  const mods = files.filter((f) => /\.iwd$/i.test(f.name));
  if (mods.length) void addCustomIwds(mods);
  const found = files.filter((f) => isDemoName(f.name));
  // Another file gives a message that it is no demo
  if (found.length || !mods.length) void openDemoFiles(found.length ? found : files.slice(0, 1));
}

/** The open demos, when there are more than one. */
function DemoTabs() {
  return (
    <Show when={demos().length > 1}>
      <div
        role="tablist"
        aria-label="Open demos"
        class="flex shrink-0 overflow-x-auto border-b border-border bg-bg-1 px-2"
      >
        <For each={demos()}>
          {(d) => (
            <button
              type="button"
              role="tab"
              aria-selected={demo() === d ? 'true' : 'false'}
              title={d.name}
              onClick={() => showDemo(d)}
              class="h-8 max-w-56 shrink-0 truncate border-b-2 border-transparent px-2 text-[11px] text-text-2 hover:text-text-0 aria-selected:border-accent aria-selected:text-text-0"
            >
              {d.name} <span class="text-text-2">{d.report.maps[0]?.map}</span>
            </button>
          )}
        </For>
      </div>
    </Show>
  );
}

export default function DemoView() {
  const [help, setHelp] = createSignal(false);
  const [dropping, setDropping] = createSignal(false);
  // 3D is loaded when it is first wanted, and stays
  const was3d = createMemo<boolean>((was) => was === true || layout() !== 'map');

  onSettled(() => {
    const unbind = bindDemoKeys(viewKeys);
    const onHelp = (e: KeyboardEvent) => {
      if (e.key === '?' && demo() && !document.activeElement?.matches('input, select')) {
        setHelp(true);
      }
    };
    window.addEventListener('keydown', onHelp);
    return () => {
      play(false);
      unbind();
      window.removeEventListener('keydown', onHelp);
    };
  });

  // Play pressed while 3D loads starts when it can be seen
  createEffect(() => layout() === '3d' && !is3dReady(), hold);
  createEffect(
    () => navigationRevision(),
    () => void openFromAddress(),
  );

  return (
    <div
      class="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (e.relatedTarget === null) setDropping(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        takeFiles([...(e.dataTransfer?.files ?? [])]);
      }}
    >
      <Show when={report()} fallback={<OpenPanel />}>
        {(r) => (
          <div class="flex min-h-0 flex-1 flex-col overflow-y-auto lg:overflow-hidden">
            <div class="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-bg-1 px-3 py-2">
              <ScoreHeader report={r()} />
              <span
                class="max-w-48 truncate font-mono text-[11px] text-text-2"
                title={demo()?.name}
              >
                {demo()?.name}
              </span>
              <Show when={demo()?.url}>
                <CopyButton label="Link to this moment" text={momentLink() ?? ''} />
              </Show>
              <Segmented label="View" options={LAYOUTS} value={layout()} onChange={setLayout} />
              <PickDemo label="Open more" />
              <button type="button" title="Close this demo" onClick={closeDemo} class={BUTTON}>
                Close
              </button>
            </div>
            <DemoTabs />
            <FirstHint />
            <Show when={loading()}>
              <div class="flex shrink-0 justify-center border-b border-border p-2">
                <LoadingBar />
              </div>
            </Show>
            <OpenError />
            <div class="flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row">
              <div class="flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
                <div
                  class={`flex min-h-72 flex-col lg:h-auto lg:min-h-0 lg:flex-1 lg:flex-row ${layout() === 'both' ? 'h-[90vh]' : 'h-[60vh]'}`}
                >
                  <Show when={layout() !== '3d'}>
                    <TacticalMap report={r()} />
                  </Show>
                  <Show when={was3d() && demo()}>
                    {(open) => (
                      <Loading
                        fallback={<p class="m-auto text-[12px] text-text-1">Loading 3D...</p>}
                      >
                        <View3D demo={open()} shown={layout() !== 'map'} />
                      </Loading>
                    )}
                  </Show>
                </div>
                <div class="shrink-0 border-t border-border bg-bg-1">
                  <Timeline report={r()} />
                  <Transport onHelp={() => setHelp(true)} />
                </div>
              </div>
              <MatchPanel report={r()} />
            </div>
          </div>
        )}
      </Show>

      <Show when={dropping()}>
        <div class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center border-2 border-dashed border-accent bg-bg-0/80 text-[15px]">
          Drop demos, or a mod's .iwd files
        </div>
      </Show>
      <Show when={help()}>
        <KeyHelp more={viewKeys()} onClose={() => setHelp(false)} />
      </Show>
    </div>
  );
}
