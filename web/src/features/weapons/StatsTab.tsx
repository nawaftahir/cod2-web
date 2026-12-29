import { For, Show, createMemo, createSignal } from 'solid-js';
import { FIELD, Section } from '../effects/parts';
import { DamageChart, SERIES_COLORS, hasDamage } from './DamageChart';
import {
  CLIENT_FPS,
  STATS,
  STAT_GROUPS,
  bulletDamage,
  hasHitLocations,
  hitDamage,
  hitRows,
  killRanges,
  pellets,
  roundsPerMinute,
  shotIntervalAt,
  showStat,
  weaponClass,
  type StatDef,
} from './stats';
import type { Weapon } from './types';

const CELL = 'px-2 py-1 text-right';
const HEAD = 'px-2 py-1 text-right text-[11px] font-normal text-text-2';
const TABLE = 'tabular w-full border-collapse text-[12px]';
const ROW = 'border-t border-border align-top';

function WeaponHeads(props: { weapons: readonly Weapon[]; span?: number }) {
  return (
    <For each={props.weapons}>
      {(w, i) => (
        <th scope="col" colspan={props.span} class={HEAD}>
          <span class="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              class="size-2 rounded-full"
              style={{ 'background-color': SERIES_COLORS[i()] }}
            />
            <span class="font-mono">{w.id}</span>
          </span>
        </th>
      )}
    </For>
  );
}

/** Which of two numbers is the better one, -1 when there is none. */
function betterIndex(stat: StatDef, values: readonly (number | null)[]): number {
  const [a, b] = values;
  if (!stat.better || a == null || b == null || a === b) return -1;
  return a > b === (stat.better === 'more') ? 0 : 1;
}

function StatRow(props: { stat: StatDef; weapons: readonly Weapon[] }) {
  const values = createMemo(() => props.weapons.map((w) => props.stat.value(w.file, w.mode)));
  const isDifferent = () => values().length > 1 && values()[0] !== values()[1];
  const best = () => betterIndex(props.stat, values());
  return (
    <tr class={`${ROW} ${isDifferent() ? 'bg-accent/5' : ''}`}>
      <th scope="row" class="px-2 py-1 text-left font-normal text-text-1">
        <span title={props.stat.help}>{props.stat.label}</span>
        <span class="block font-mono text-[10px] break-words text-text-2">
          {props.stat.fields.join(' ')}
        </span>
      </th>
      <For each={values()}>
        {(value, i) => (
          <td
            class={`${CELL} whitespace-nowrap ${best() === i() ? 'font-semibold text-green' : 'text-text-0'}`}
            title={best() === i() ? 'The better one' : undefined}
          >
            {showStat(props.stat, value)}
            <Show when={best() === i()}>
              <span class="sr-only"> (better)</span>
            </Show>
          </td>
        )}
      </For>
    </tr>
  );
}

function StatTable(props: { weapons: readonly Weapon[] }) {
  const groups = createMemo(() =>
    STAT_GROUPS.map((group) => ({
      group,
      stats: STATS.filter(
        (s) => s.group === group && props.weapons.some((w) => s.value(w.file, w.mode) !== null),
      ),
    })).filter((g) => g.stats.length > 0),
  );
  return (
    <div class="grid gap-x-6 xl:grid-cols-2">
      <For each={groups()} keyed={(g) => g.group}>
        {(g) => (
          <Section title={g().group}>
            <table class={TABLE}>
              <Show when={props.weapons.length > 1}>
                <thead>
                  <tr>
                    <td />
                    <WeaponHeads weapons={props.weapons} />
                  </tr>
                </thead>
              </Show>
              <tbody>
                <For each={g().stats}>
                  {(stat) => <StatRow stat={stat} weapons={props.weapons} />}
                </For>
              </tbody>
            </table>
          </Section>
        )}
      </For>
    </div>
  );
}

const shotsText = (shots: number | null) =>
  shots === null ? 'never' : shots === 1 ? '1 shot' : `${shots} shots`;

function KillRanges(props: { weapons: readonly Weapon[] }) {
  const [place, setPlace] = createSignal('Upper body');
  const places = createMemo(() => [
    ...new Set(props.weapons.flatMap((w) => hitRows(w.file).map((r) => r.label))),
  ]);
  const shown = () => (places().includes(place()) ? place() : (places()[0] ?? ''));
  const multiplier = (w: Weapon) =>
    hitRows(w.file).find((r) => r.label === shown())?.multiplier ?? 0;
  return (
    <Section title="Shots to kill by distance">
      <label class="flex items-center gap-2 text-[12px] text-text-2">
        Hits in the
        <select
          title="The part of the body that is hit"
          value={shown()}
          onChange={(e) => setPlace(e.currentTarget.value)}
          class={FIELD}
        >
          <For each={places()}>
            {(p) => (
              <option value={p} selected={shown() === p}>
                {p.toLowerCase()}
              </option>
            )}
          </For>
        </select>
      </label>
      <div class="grid gap-3 sm:grid-cols-2">
        <For each={props.weapons}>
          {(w) => (
            <table class={TABLE}>
              <thead>
                <tr>
                  <th scope="col" class={`${HEAD} text-left font-mono`}>
                    {w.id}
                  </th>
                  <th scope="col" class={HEAD}>
                    100 health
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={killRanges(w.file, multiplier(w), w.mode)} keyed={(r) => r.from}>
                  {(r) => (
                    <tr class={ROW}>
                      <td class="px-2 py-1 text-text-1">
                        {r().from} to {r().to} units
                      </td>
                      <td class={`${CELL} text-text-0`}>{shotsText(r().shots)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          )}
        </For>
      </div>
    </Section>
  );
}

function HitTable(props: { weapons: readonly Weapon[] }) {
  const labels = createMemo(() => [
    ...new Set(props.weapons.flatMap((w) => hitRows(w.file).map((r) => r.label))),
  ]);
  // A side can have its own row in one weapon and share it in the other
  const multiplier = (w: Weapon, label: string) => {
    const rows = hitRows(w.file);
    const shared = label.replace(/^(Left|Right) (.)/, (_, _side, c: string) => c.toUpperCase());
    return (
      (rows.find((r) => r.label === label) ?? rows.find((r) => r.label === shared))?.multiplier ?? 0
    );
  };
  return (
    <Section title="Damage by hit location, up close">
      <table class={TABLE}>
        <thead>
          <Show when={props.weapons.length > 1}>
            <tr>
              <td />
              <WeaponHeads weapons={props.weapons} span={2} />
            </tr>
          </Show>
          <tr>
            <td />
            <For each={props.weapons}>
              {() => (
                <>
                  <th scope="col" class={HEAD} title="The loc fields of the file">
                    Times
                  </th>
                  <th scope="col" class={HEAD} title="Cut to a whole number, as the game does">
                    Damage
                  </th>
                </>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={labels()}>
            {(label) => (
              <tr class={ROW}>
                <th scope="row" class="px-2 py-1 text-left font-normal text-text-1">
                  {label}
                </th>
                <For each={props.weapons}>
                  {(w) => (
                    <>
                      <td class={`${CELL} text-text-2`}>
                        {Number(multiplier(w, label).toFixed(3))}
                      </td>
                      <td class={`${CELL} text-text-0`}>
                        {hitDamage(bulletDamage(w.file, 0), multiplier(w, label), w.mode)}
                        {pellets(w.file) > 1 ? ` x ${pellets(w.file)}` : ''}
                      </td>
                    </>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </Section>
  );
}

function FpsTable(props: { weapons: readonly Weapon[] }) {
  return (
    <Section title="Rounds per minute by frame rate">
      <p class="text-[11px] text-text-2">
        A shot ends with a whole frame of the player, so the real rate is a little lower. Turrets
        fire in frames of the server, 50 ms each.
      </p>
      <table class={TABLE}>
        <thead>
          <tr>
            <th scope="col" class={`${HEAD} text-left`}>
              com_maxfps
            </th>
            <WeaponHeads weapons={props.weapons} />
          </tr>
        </thead>
        <tbody>
          <For each={CLIENT_FPS}>
            {(fps) => (
              <tr class={ROW}>
                <th scope="row" class="px-2 py-1 text-left font-normal text-text-1">
                  {fps}
                </th>
                <For each={props.weapons}>
                  {(w) => {
                    const rpm = roundsPerMinute(shotIntervalAt(w.file, fps));
                    return (
                      <td class={`${CELL} text-text-0`}>{rpm === null ? '-' : rpm.toFixed(0)}</td>
                    );
                  }}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </Section>
  );
}

export function StatsTab(props: { weapons: readonly Weapon[] }) {
  const guns = createMemo(() => props.weapons.filter((w) => hasHitLocations(w.file)));
  const turrets = createMemo(() =>
    props.weapons.filter((w) => !guns().includes(w) && weaponClass(w.file) === 'turret'),
  );
  const isHarmful = () => props.weapons.some((w) => hasDamage(w.file));
  const repeats = () => props.weapons.some((w) => shotIntervalAt(w.file, 125) !== null);
  return (
    <div class="pb-6">
      <Show when={isHarmful()}>
        <Section title="Damage by distance">
          {/* Both lines, so the colors stay with their weapon */}
          <DamageChart weapons={props.weapons} />
          <p class="text-[11px] text-text-2">
            One shot with all its pellets, before the hit location. For grenades and rockets the
            explosion, in plain sight.
          </p>
        </Section>
      </Show>
      <StatTable weapons={props.weapons} />
      <Show when={turrets().length > 0}>
        <p class="px-3 pt-3 text-[11px] text-text-2">
          A turret has no hit locations of its own. The game takes those of the weapon the gunner
          holds, so the shots to kill are not always the same.
          {turrets().some((w) => w.mode === 'sp')
            ? ' Against the player a singleplayer turret does playerDamage and minPlayerDamage.'
            : ''}
        </p>
      </Show>
      <Show when={guns().length > 0}>
        <Show when={guns().some((w) => w.mode === 'sp')}>
          <p class="px-3 pt-3 text-[11px] text-text-2">
            In singleplayer the hit location counts for soldiers only. The player takes the full
            damage wherever the hit is.
          </p>
        </Show>
        <div class="grid gap-x-6 xl:grid-cols-2">
          <KillRanges weapons={guns()} />
          <HitTable weapons={guns()} />
        </div>
      </Show>
      <Show when={repeats()}>
        <FpsTable weapons={props.weapons} />
      </Show>
    </div>
  );
}
