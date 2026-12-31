import { For, Show, createMemo } from 'solid-js';
import {
  weaponLabel,
  type Group,
  type MatchReport,
  type PlayerStats,
} from '@cod2-studio/analytics';
import { GROUP_COLORS } from './mapDraw';
import { pickedPlayer, setPickedPlayer } from './store';

interface Column {
  readonly label: string;
  readonly title: string;
  readonly value: (s: PlayerStats) => string | number;
}

const percent = (part: number, all: number) => (all ? `${Math.round((part / all) * 100)}%` : '-');
const METERS = 0.0254;
export const meters = (units: number | null) =>
  units === null ? '-' : `${Math.round(units * METERS)} m`;

const COLUMNS: readonly Column[] = [
  { label: 'K', title: 'Kills', value: (s) => s.kills },
  { label: 'D', title: 'Deaths', value: (s) => s.deaths },
  {
    label: '+/-',
    title: 'Kills minus deaths',
    value: (s) => (s.kills > s.deaths ? `+${s.kills - s.deaths}` : s.kills - s.deaths),
  },
  { label: 'HS', title: 'Kills by headshot', value: (s) => percent(s.headshots, s.kills) },
];
const ROUND_COLUMNS: readonly Column[] = [
  { label: 'FK', title: 'First kills of a round', value: (s) => s.openingKills },
  { label: 'FD', title: 'First deaths of a round', value: (s) => s.openingDeaths },
  {
    label: 'TR',
    title: 'Kills that avenged a teammate at once',
    value: (s) => s.tradeKills,
  },
  {
    label: '1vX',
    title: 'Rounds won as the last one alive, of all of them',
    value: (s) => (s.clutchesPlayed ? `${s.clutchesWon}/${s.clutchesPlayed}` : '-'),
  },
];
const ASSISTS: Column = {
  label: 'A',
  title: "Assists, from zPAM's scoreboard",
  value: (s) => s.server?.assists ?? '-',
};

function Tile(props: { label: string; value: string | number; title?: string }) {
  return (
    <div title={props.title} class="flex flex-col rounded border border-border bg-bg-0 px-2 py-1">
      <span class="text-[11px] text-text-2">{props.label}</span>
      <span class="tabular truncate text-[13px] text-text-0">{props.value}</span>
    </div>
  );
}

/** Everything known about one player. */
function PlayerCard(props: { report: MatchReport; stats: PlayerStats }) {
  const s = () => props.stats;
  const parts = createMemo(() => {
    if (props.report.recorder !== s().player) return [];
    const byPart = Map.groupBy(props.report.hits, (h) => h.part);
    return [...byPart]
      .map(([part, hits]) => ({ part, count: hits.length }))
      .toSorted((a, b) => b.count - a.count);
  });
  const isRounds = () => props.report.oneLife && s().rounds > 0;

  return (
    <section class="flex flex-col gap-2 border-t border-border p-3">
      <h3 class="m-0 truncate text-[13px] font-semibold text-text-0">
        {props.report.players[s().player].name}
      </h3>
      <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
        <Tile label="Best weapon" value={s().topWeapon ? weaponLabel(s().topWeapon) : '-'} />
        <Tile label="Kill distance" title="On average" value={meters(s().averageDistance)} />
        <Tile label="Longshots" title="Kills over 50 m" value={s().longshots} />
        <Tile label="Grenade kills" value={s().grenadeKills} />
        <Tile label="Bash kills" value={s().meleeKills} />
        <Tile label="Team kills" value={s().teamkills} />
        <Tile label="Suicides" value={s().suicides} />
        <Show when={isRounds()}>
          <Tile label="Kills per round" value={(s().kills / s().rounds).toFixed(2)} />
          <Tile label="Rounds survived" value={percent(s().survived, s().rounds)} />
          <Tile
            label="2K / 3K / 4K / 5K"
            title="Rounds with 2, 3, 4 and 5 or more kills"
            value={s().multi.join(' / ')}
          />
          <Tile
            label="Avenged deaths"
            title="Deaths a teammate avenged at once"
            value={s().tradedDeaths}
          />
          <Tile label="Plants / defuses" value={`${s().plants} / ${s().defuses}`} />
        </Show>
      </div>
      <Show when={parts().length > 0}>
        <h4 class="m-0 text-[12px] font-semibold text-text-0">
          Hits of the recording player ({props.report.hits.length})
        </h4>
        <ul class="m-0 flex list-none flex-col gap-1 p-0 text-[11px]">
          <For each={parts()}>
            {(p) => (
              <li class="grid grid-cols-[7rem_1fr_2rem] items-center gap-2 text-text-1">
                <span class="truncate">{p.part || 'Other'}</span>
                <span
                  class="h-2 rounded-r-sm bg-accent"
                  style={{ width: `${(p.count / parts()[0].count) * 100}%` }}
                />
                <span class="tabular text-right text-text-0">{p.count}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}

export function ScoreTab(props: { report: MatchReport }) {
  const columns = createMemo(() => [
    ...COLUMNS,
    ...(props.report.stats.some((s) => s.server) ? [ASSISTS] : []),
    ...(props.report.oneLife ? ROUND_COLUMNS : []),
  ]);
  const teams = createMemo(() =>
    ([1, 2, 0] as const)
      .map((group: Group) => ({
        group,
        rows: props.report.stats
          .filter((s) => {
            const isEmpty = !s.kills && !s.deaths && !s.rounds;
            return props.report.players[s.player].group === group && !isEmpty;
          })
          .toSorted((a, b) => b.kills - a.kills || a.deaths - b.deaths),
      }))
      .filter((t) => t.rows.length > 0),
  );
  const picked = () => props.report.stats.find((s) => s.player === pickedPlayer());

  return (
    <div class="flex flex-col">
      <div class="overflow-x-auto">
        <table class="tabular w-full border-collapse text-[12px]">
          <For each={teams()}>
            {(team) => (
              <tbody>
                <tr class="border-y border-border bg-bg-1 text-[11px] text-text-2">
                  <th
                    scope="col"
                    class="max-w-0 min-w-32 truncate px-3 py-1.5 text-left font-semibold text-text-0"
                  >
                    <span
                      class="mr-1.5 inline-block size-2 rounded-full"
                      style={{ background: GROUP_COLORS[team.group] }}
                    />
                    {team.group ? props.report.groups[team.group - 1] : 'Players'}
                    <Show when={team.group}>
                      <span class="ml-2">
                        {props.report.score[team.group ? team.group - 1 : 0]}
                      </span>
                    </Show>
                  </th>
                  <For each={columns()}>
                    {(c) => (
                      <th scope="col" title={c.title} class="px-1.5 py-1.5 text-right font-medium">
                        {c.label}
                      </th>
                    )}
                  </For>
                </tr>
                <For each={team.rows}>
                  {(s) => (
                    <tr
                      class={`border-b border-border ${pickedPlayer() === s.player ? 'bg-bg-3' : 'hover:bg-bg-2'}`}
                    >
                      <th scope="row" class="max-w-0 min-w-32 p-0 text-left font-normal">
                        <button
                          type="button"
                          aria-pressed={pickedPlayer() === s.player ? 'true' : 'false'}
                          title={
                            props.report.recorder === s.player
                              ? 'Follow this player. They recorded the demo'
                              : 'Follow this player'
                          }
                          onClick={() =>
                            setPickedPlayer((id) => (id === s.player ? null : s.player))
                          }
                          class="block w-full truncate px-3 py-1.5 text-left text-text-0"
                        >
                          {props.report.players[s.player].name}
                          <Show when={props.report.recorder === s.player}>
                            <span class="ml-1.5 text-[11px] text-text-2">REC</span>
                          </Show>
                        </button>
                      </th>
                      <For each={columns()}>
                        {(c) => <td class="px-1.5 text-right text-text-1">{c.value(s)}</td>}
                      </For>
                    </tr>
                  )}
                </For>
              </tbody>
            )}
          </For>
        </table>
      </div>
      <details class="border-b border-border px-3 py-2 text-[12px] text-text-1">
        <summary class="cursor-pointer text-text-2 hover:text-text-0">
          What the columns mean
        </summary>
        <dl class="m-0 mt-1.5 grid grid-cols-[2.5rem_1fr] gap-y-1">
          <For each={columns()}>
            {(c) => (
              <>
                <dt class="text-text-0">{c.label}</dt>
                <dd class="m-0">{c.title}</dd>
              </>
            )}
          </For>
        </dl>
      </details>
      <Show
        when={picked()}
        fallback={
          <p class="m-0 p-3 text-[12px] text-text-2">
            Pick a player to follow them and see everything about them. Damage is not listed: a demo
            does not have it.
          </p>
        }
      >
        {(stats) => <PlayerCard report={props.report} stats={stats()} />}
      </Show>
    </div>
  );
}
