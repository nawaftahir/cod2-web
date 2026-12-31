import { For, Show, createMemo, createSignal } from 'solid-js';
import {
  plainText,
  weaponLabel,
  type Highlight,
  type MatchKill,
  type MatchReport,
} from '@cod2-studio/analytics';
import { Segmented } from '../effects/parts';
import { clock, seek } from './clock';
import { GROUP_COLORS } from './mapDraw';
import { KillIcon } from './KillIcon';
import { meters } from './ScoreTab';
import { filteredKills, groupOf, pickRound, pickedPlayer, pickedRound, playerName } from './store';
import { showMoment } from './store';
import { roundResult } from './Timeline';

const ROW_BUTTON =
  'flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-[12px] text-text-1 hover:bg-bg-2';
const TIME = 'tabular shrink-0 font-mono text-[11px] text-text-2';

function Name(props: { report: MatchReport; id: number }) {
  return (
    <span class="inline-flex max-w-40 min-w-0 items-baseline gap-1 text-text-0">
      <span
        class="size-1.5 shrink-0 self-center rounded-full"
        style={{ background: GROUP_COLORS[groupOf(props.report, props.id)] }}
      />
      <span class="truncate">{playerName(props.report, props.id)}</span>
    </span>
  );
}

function Empty(props: { text: string }) {
  return <p class="m-0 p-3 text-[12px] text-text-2">{props.text}</p>;
}

export function RoundsTab(props: { report: MatchReport }) {
  return (
    <Show
      when={props.report.rounds.length}
      fallback={<Empty text="This gametype has no rounds." />}
    >
      <ul class="m-0 list-none divide-y divide-border p-0">
        <For each={props.report.rounds}>
          {(round) => (
            <li>
              <button
                type="button"
                aria-pressed={pickedRound() === round.index ? 'true' : 'false'}
                title="Go to this round and count only its kills. Again: all rounds"
                onClick={() => pickRound(pickedRound() === round.index ? null : round.index)}
                class={`${ROW_BUTTON} aria-pressed:bg-bg-3`}
              >
                <span
                  class="h-3 w-1 shrink-0 self-center rounded-sm"
                  style={{ background: GROUP_COLORS[round.winnerGroup] }}
                />
                <span class="tabular w-6 shrink-0 text-text-0">
                  {round.number}
                  {round.overtime ? ' OT' : ''}
                </span>
                <span class="tabular w-12 shrink-0">
                  {round.score[0]} : {round.score[1]}
                </span>
                <span class="min-w-0 flex-1">
                  {roundResult(props.report, round)}
                  <For each={round.clutches.filter((c) => c.won)}>
                    {(c) => (
                      <span class="block text-[11px] text-text-2">
                        {playerName(props.report, c.player)} won 1 against {c.against}
                      </span>
                    )}
                  </For>
                  <For each={round.bomb}>
                    {(b) => (
                      <span class="block text-[11px] text-text-2">
                        {clock(b.time)}{' '}
                        {b.kind === 'explode'
                          ? 'bomb exploded'
                          : `${b.kind === 'plant' ? 'planted' : 'defused'} by ${playerName(props.report, b.player)}`}
                      </span>
                    )}
                  </For>
                </span>
                <span class={TIME}>{clock(round.start)}</span>
              </button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

function killWay(k: MatchKill): string {
  const weapon = k.weapon === 'headshot' ? '' : weaponLabel(k.weapon);
  return [weapon, k.headshot ? 'headshot' : ''].filter(Boolean).join(', ');
}

export function KillsTab(props: { report: MatchReport }) {
  return (
    <Show when={filteredKills().length} fallback={<Empty text="No kills here." />}>
      <ul class="m-0 list-none divide-y divide-border p-0">
        <For each={filteredKills()}>
          {(k) => (
            <li>
              <button
                type="button"
                title="Play it from 3 seconds before"
                onClick={() => showMoment(k.time)}
                class={ROW_BUTTON}
              >
                <span class={TIME}>{clock(k.time)}</span>
                <span class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5">
                  <Show
                    when={k.attacker >= 0 && k.kind !== 'suicide' && k.kind !== 'world'}
                    fallback={<KillIcon kill={k} label="died" />}
                  >
                    <Name report={props.report} id={k.attacker} />
                    <KillIcon
                      kill={k}
                      label={k.kind === 'teamkill' ? 'killed teammate' : 'killed'}
                    />
                  </Show>
                  <Name report={props.report} id={k.victim} />
                  <span
                    class="text-[11px] text-text-2"
                    title={
                      k.weaponGuessed
                        ? 'A demo does not name the weapon of a headshot. This is the one they held'
                        : undefined
                    }
                  >
                    {killWay(k)}
                    {k.kind === 'teamkill' ? ', teammate' : ''}
                    {k.distance === null ? '' : `, ${meters(k.distance)}`}
                    {k.opening ? ', first of the round' : ''}
                    {k.trade ? ', trade' : ''}
                  </span>
                </span>
              </button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

export function HighlightsTab(props: { report: MatchReport }) {
  const shown = createMemo(() =>
    props.report.highlights.filter(
      (h: Highlight) =>
        (pickedPlayer() === null || h.player === pickedPlayer()) &&
        (pickedRound() === null || h.round === pickedRound()),
    ),
  );
  return (
    <Show when={shown().length} fallback={<Empty text="Nothing special here." />}>
      <ul class="m-0 list-none divide-y divide-border p-0">
        <For each={shown()}>
          {(h) => (
            <li>
              <button
                type="button"
                title="Play it, with the clip set around it"
                onClick={() => showMoment(h.start, h.end)}
                class={ROW_BUTTON}
              >
                <span class={TIME}>{clock(h.start)}</span>
                <span class="flex min-w-0 flex-1 flex-col gap-1">
                  <span class="flex min-w-0 items-baseline gap-2">
                    <Name report={props.report} id={h.player} />
                    <span class="min-w-0">{h.title}</span>
                  </span>
                  <For each={h.kills}>
                    {(index) => (
                      <span class="flex min-w-0 items-center gap-1.5">
                        <KillIcon kill={props.report.kills[index]} label="killed" />
                        <Name report={props.report} id={props.report.kills[index].victim} />
                      </span>
                    )}
                  </For>
                </span>
                <span class={TIME}>
                  {h.round >= 0 ? `round ${props.report.rounds[h.round].number}` : ''}
                </span>
              </button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

export function WeaponsTab(props: { report: MatchReport }) {
  const most = () => props.report.weapons[0]?.kills ?? 1;
  return (
    <Show when={props.report.weapons.length} fallback={<Empty text="No kills in this demo." />}>
      <table class="tabular w-full border-collapse text-[12px]">
        <thead>
          <tr class="border-b border-border text-[11px] text-text-2">
            <th scope="col" class="px-3 py-1.5 text-left font-medium">
              Weapon
            </th>
            <th scope="col" class="w-1/4 px-1.5 text-left font-medium">
              Kills
            </th>
            <th scope="col" title="Kills by headshot" class="px-1.5 text-right font-medium">
              HS
            </th>
            <th scope="col" title="On average" class="px-1.5 text-right font-medium">
              Distance
            </th>
            <th scope="col" title="Most kills with it" class="px-3 text-left font-medium">
              Best
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border text-text-1">
          <For each={props.report.weapons}>
            {(w) => (
              <tr>
                <th scope="row" class="px-3 py-1.5 text-left font-normal text-text-0">
                  {weaponLabel(w.weapon)}
                </th>
                <td class="px-1.5">
                  <span class="flex items-center gap-1.5">
                    <span class="w-6 text-right text-text-0">{w.kills}</span>
                    <span class="h-2 flex-1">
                      <span
                        class="block h-full rounded-r-sm bg-accent"
                        style={{ width: `${(w.kills / most()) * 100}%` }}
                      />
                    </span>
                  </span>
                </td>
                <td class="px-1.5 text-right">{w.headshots}</td>
                <td class="px-1.5 text-right">{meters(w.averageDistance)}</td>
                <td class="max-w-28 truncate px-3">{playerName(props.report, w.topPlayer)}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </Show>
  );
}

const MESSAGE_KINDS = [
  { id: 'chat', label: 'Chat' },
  { id: 'all', label: 'Everything', title: 'Also what the game and the server printed' },
] as const;

export function ChatTab(props: { report: MatchReport }) {
  const [kind, setKind] = createSignal<'chat' | 'all'>('chat');
  const lines = createMemo(() =>
    props.report.messages.filter((m) => kind() === 'all' || m.kind === 'chat' || m.kind === 'team'),
  );
  return (
    <>
      <div class="border-b border-border px-3 py-1.5">
        <Segmented label="Messages" options={MESSAGE_KINDS} value={kind()} onChange={setKind} />
      </div>
      <Show when={lines().length} fallback={<Empty text="Nobody wrote anything." />}>
        <ul class="m-0 list-none divide-y divide-border p-0">
          <For each={lines()}>
            {(m) => (
              <li>
                <button
                  type="button"
                  title="Go to this moment"
                  onClick={() => seek(m.time)}
                  class={ROW_BUTTON}
                >
                  <span class={TIME}>{clock(m.time)}</span>
                  <span class="min-w-0 flex-1 break-words">{plainText(m.text)}</span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </>
  );
}
