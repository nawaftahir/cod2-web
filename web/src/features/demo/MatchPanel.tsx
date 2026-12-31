import { For, Match, Show, Switch, createSignal } from 'solid-js';
import { exportJson, type MatchReport } from '@cod2-studio/analytics';
import { IconClose, IconDownload } from '../../components/Icons';
import { BUTTON } from '../effects/parts';
import { ChatTab, HighlightsTab, KillsTab, RoundsTab, WeaponsTab } from './ListTabs';
import { ScoreTab } from './ScoreTab';
import {
  demo,
  pickedPlayer,
  pickedRound,
  playerName,
  setPickedPlayer,
  setPickedRound,
} from './store';

const TABS = [
  { id: 'score', label: 'Score' },
  { id: 'rounds', label: 'Rounds' },
  { id: 'kills', label: 'Kills' },
  { id: 'highlights', label: 'Highlights' },
  { id: 'weapons', label: 'Weapons' },
  { id: 'chat', label: 'Chat' },
] as const;

export function saveBlob(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

function saveReport(report: MatchReport): void {
  const name = demo()?.name ?? 'demo.dm_1';
  const blob = new Blob([exportJson(report, name)], { type: 'application/json' });
  saveBlob(blob, `${name.replace(/\.dm_1$/i, '')}.json`);
}

function Filter(props: { label: string; onClear: () => void }) {
  return (
    <button
      type="button"
      title="Show all again"
      onClick={() => props.onClear()}
      class={`${BUTTON} max-w-44`}
    >
      <span class="truncate">{props.label}</span>
      <IconClose />
    </button>
  );
}

/** Everything about the match, next to the map. */
export function MatchPanel(props: { report: MatchReport }) {
  const [tab, setTab] = createSignal<(typeof TABS)[number]['id']>('score');
  return (
    <aside
      aria-label="The match"
      class="flex min-h-0 flex-col border-border bg-bg-0 max-lg:shrink-0 max-lg:border-t lg:w-[440px] lg:shrink-0 lg:border-l"
    >
      <div class="flex shrink-0 items-center gap-1 border-b border-border bg-bg-1 px-2">
        <div role="tablist" aria-label="Match details" class="flex min-w-0 flex-1 overflow-x-auto">
          <For each={TABS}>
            {(t) => (
              <button
                type="button"
                role="tab"
                aria-selected={tab() === t.id ? 'true' : 'false'}
                onClick={() => setTab(t.id)}
                class="h-9 shrink-0 border-b-2 border-transparent px-2 text-[12px] text-text-2 hover:text-text-0 aria-selected:border-accent aria-selected:text-text-0"
              >
                {t.label}
              </button>
            )}
          </For>
        </div>
        <button
          type="button"
          title="Save all of this as a JSON file"
          aria-label="Save as JSON"
          onClick={() => saveReport(props.report)}
          class={BUTTON}
        >
          <IconDownload />
          JSON
        </button>
      </div>
      <Show when={pickedPlayer() !== null || pickedRound() !== null}>
        <div class="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border px-3 py-1.5 text-[11px] text-text-2">
          Only
          <Show when={pickedPlayer() !== null}>
            <Filter
              label={playerName(props.report, pickedPlayer() ?? -1)}
              onClear={() => setPickedPlayer(null)}
            />
          </Show>
          <Show when={pickedRound() !== null}>
            <Filter
              label={`Round ${props.report.rounds[pickedRound() ?? 0]?.number}`}
              onClear={() => setPickedRound(null)}
            />
          </Show>
        </div>
      </Show>
      <div class="min-h-0 flex-1 lg:overflow-y-auto">
        <Switch>
          <Match when={tab() === 'score'}>
            <ScoreTab report={props.report} />
          </Match>
          <Match when={tab() === 'rounds'}>
            <RoundsTab report={props.report} />
          </Match>
          <Match when={tab() === 'kills'}>
            <KillsTab report={props.report} />
          </Match>
          <Match when={tab() === 'highlights'}>
            <HighlightsTab report={props.report} />
          </Match>
          <Match when={tab() === 'weapons'}>
            <WeaponsTab report={props.report} />
          </Match>
          <Match when={tab() === 'chat'}>
            <ChatTab report={props.report} />
          </Match>
        </Switch>
      </div>
    </aside>
  );
}
