import type { DemoRound } from '@cod2-web/cgame';
import type { Roster } from './roster.js';
import type {
  BombEvent,
  Clutch,
  Group,
  Highlight,
  MatchKill,
  MatchRound,
  Message,
  PlayerStats,
  RoundEnd,
  ServerScore,
  Side,
  WeaponStats,
} from './types.js';
import { isGrenade, weaponLabel } from './weapons.js';

const TRADE_MS = 4000;
/** 50 metres. */
export const LONGSHOT = 1969;
const METRES = 0.0254;
const QUICK_MS = 6000;
const MAX_LONGSHOTS = 5;
const AXIS: Side = 1;
const ALLIES: Side = 2;

export type RawKill = Omit<MatchKill, 'index' | 'round' | 'kind' | 'opening' | 'trade'> & {
  readonly readyup: boolean;
};
type Draft<T> = { -readonly [K in keyof T]: T[K] };

const otherSide = (side: Side): Side => (side === AXIS ? ALLIES : AXIS);
const isPlaying = (side: Side) => side === AXIS || side === ALLIES;

function kindOf(k: RawKill, teams: boolean): MatchKill['kind'] {
  if (k.attacker === k.victim || k.weapon === 'suicide') return 'suicide';
  if (k.attacker < 0) return 'world';
  return teams && isPlaying(k.attackerSide) && k.attackerSide === k.victimSide
    ? 'teamkill'
    : 'kill';
}

/** The rounds that were played: zPAM starts a round again after a timeout, under the same number. */
export function playedRounds(rounds: readonly DemoRound[]): DemoRound[] {
  const played = rounds.filter((r, i) => {
    const next = rounds[i + 1];
    return !(r.score && !r.winner && next?.number === r.number && next.overtime === r.overtime);
  });
  // The first round's score does not tell the sides yet: they are the next round's
  return played.map((r, i) => ({ ...r, axisTeam: r.axisTeam || (played[i + 1]?.axisTeam ?? 0) }));
}

/** The kills with their round, and in one-life rounds which opened the round and which avenged a teammate. */
export function buildKills(
  raw: readonly RawKill[],
  rounds: readonly DemoRound[],
  options: { teams: boolean; oneLife: boolean },
): MatchKill[] {
  const kills: Draft<MatchKill>[] = raw.map(({ readyup, ...k }, index) => ({
    ...k,
    index,
    round: readyup ? -1 : rounds.findLastIndex((r) => r.start <= k.time && k.time <= r.end),
    kind: kindOf({ ...k, readyup }, options.teams),
    opening: false,
    trade: false,
  }));
  if (!options.oneLife) return kills;
  const opened = new Set<number>();
  for (const k of kills) {
    if (k.kind !== 'kill' || k.round < 0) continue;
    k.opening = !opened.has(k.round);
    opened.add(k.round);
    k.trade = avengedBy(kills, k).length > 0;
  }
  return kills;
}

/** The kills a kill avenged: its victim's, of teammates of the attacker, in the last seconds. */
function avengedBy(kills: readonly MatchKill[], k: MatchKill): MatchKill[] {
  const out: MatchKill[] = [];
  for (let i = k.index - 1; i >= 0 && k.time - kills[i].time <= TRADE_MS; i--) {
    const before = kills[i];
    if (before.round !== k.round || before.kind !== 'kill') continue;
    if (before.attacker === k.victim && before.victimSide === k.attackerSide) out.push(before);
  }
  return out;
}

const END_TEXTS: Record<string, RoundEnd> = {
  'Allies have been eliminated': 'elimination',
  'Axis have been eliminated': 'elimination',
  'Time has expired': 'time',
};

/** How a round ended and when that was decided. */
function endOf(
  round: DemoRound,
  bomb: readonly BombEvent[],
  messages: readonly Message[],
): { ended: RoundEnd; decided: number } {
  const last = bomb.findLast((b) => b.kind !== 'plant');
  if (last) return { ended: last.kind === 'defuse' ? 'defuse' : 'bomb', decided: last.time };
  const text = messages.find(
    (m) =>
      m.kind === 'event' && m.time >= round.start && m.time <= round.end && m.text in END_TEXTS,
  );
  return text
    ? { ended: END_TEXTS[text.text], decided: text.time }
    : { ended: null, decided: round.end };
}

/** Every time a player was left alone against the other side before the round was decided. */
export function findClutches(
  members: Readonly<Record<1 | 2, readonly number[]>>,
  deaths: readonly { readonly time: number; readonly player: number }[],
  winner: Side,
  decided: number,
): Clutch[] {
  const alive = { 1: new Set(members[1]), 2: new Set(members[2]) };
  const out: Clutch[] = [];
  for (const d of deaths) {
    if (d.time > decided) break;
    for (const side of [1, 2] as const) {
      const before = alive[side].size;
      if (!alive[side].delete(d.player) || before !== 2) continue;
      const against = alive[otherSide(side) as 1 | 2].size;
      if (!against) continue;
      const [player] = alive[side];
      out.push({ player, against, time: d.time, won: winner === side });
    }
    if (!alive[1].size || !alive[2].size) break;
  }
  return out;
}

export function buildRounds(
  source: readonly DemoRound[],
  kills: readonly MatchKill[],
  bomb: readonly BombEvent[],
  messages: readonly Message[],
  roster: Roster,
  oneLife: boolean,
): { rounds: MatchRound[]; members: number[][] } {
  const members: number[][] = [];
  const rounds = source.map((r, index): MatchRound => {
    const mine = kills.filter((k) => k.round === index);
    const events = bomb.filter((b) => b.time >= r.start && b.time <= r.end);
    const { ended, decided } = endOf(r, events, messages);
    // Players still join and switch at the start of a round
    const at = mine.length ? mine[0].time - 1 : (r.start + r.end) / 2;
    const sides = { 1: roster.membersAt(at, AXIS), 2: roster.membersAt(at, ALLIES) };
    members.push(oneLife ? [...sides[1], ...sides[2]] : []);
    const winner = r.winner as Side;
    let clutches: Clutch[] = [];
    if (oneLife) {
      const gone = ([1, 2] as const).flatMap((side) =>
        sides[side].map((player) => ({ player, time: roster.leftSide(player, side, at) })),
      );
      const deaths = [...mine.map((k) => ({ player: k.victim, time: k.time })), ...gone];
      deaths.sort((a, b) => a.time - b.time);
      clutches = findClutches(sides, deaths, winner, decided);
    }
    return {
      index,
      number: r.number || index + 1,
      start: r.start,
      end: r.end,
      overtime: r.overtime,
      winner,
      winnerGroup: (r.winnerTeam || (r.axisTeam ? 0 : isPlaying(winner) ? winner : 0)) as Group,
      axisGroup: r.axisTeam as Group,
      score: r.score ?? r.sideScores,
      ended,
      kills: mine.filter((k) => k.kind === 'kill').length,
      bomb: events,
      clutches,
    };
  });
  return { rounds, members };
}

export function buildStats(
  count: number,
  kills: readonly MatchKill[],
  rounds: readonly MatchRound[],
  members: readonly (readonly number[])[],
  server: (player: number) => ServerScore | null,
): PlayerStats[] {
  const bombBy = (player: number, kind: BombEvent['kind']) =>
    rounds.reduce(
      (n, r) => n + r.bomb.filter((b) => b.kind === kind && b.player === player).length,
      0,
    );
  const counted = kills.filter((k) => k.round >= 0);
  const traded = new Map<number, number>();
  for (const k of counted) {
    if (!k.trade) continue;
    for (const a of avengedBy(kills, k)) traded.set(a.victim, (traded.get(a.victim) ?? 0) + 1);
  }

  const out: PlayerStats[] = [];
  for (let player = 0; player < count; player++) {
    const made = counted.filter((k) => k.attacker === player);
    const frags = made.filter((k) => k.kind === 'kill');
    const deaths = counted.filter((k) => k.victim === player);
    const played = members.reduce((n, m) => n + (m.includes(player) ? 1 : 0), 0);
    if (!played && !frags.length && !deaths.length) continue;
    const multi: [number, number, number, number] = [0, 0, 0, 0];
    for (const list of Map.groupBy(frags, (k) => k.round).values()) {
      if (played && list.length > 1) multi[Math.min(list.length, 5) - 2]++;
    }
    const distances = frags.flatMap((k) => (k.distance === null ? [] : [k.distance]));
    const clutches = rounds.flatMap((r) => r.clutches.filter((c) => c.player === player));
    const fromServer = server(player);
    out.push({
      player,
      rounds: played,
      kills: frags.length,
      deaths: deaths.length,
      headshots: frags.filter((k) => k.headshot).length,
      grenadeKills: frags.filter((k) => isGrenade(k.weapon)).length,
      meleeKills: frags.filter((k) => k.weapon === 'melee').length,
      teamkills: made.filter((k) => k.kind === 'teamkill').length,
      suicides: deaths.filter((k) => k.kind === 'suicide').length,
      openingKills: frags.filter((k) => k.opening).length,
      openingDeaths: deaths.filter((k) => k.opening).length,
      tradeKills: frags.filter((k) => k.trade).length,
      tradedDeaths: traded.get(player) ?? 0,
      multi,
      clutchesWon: clutches.filter((c) => c.won).length,
      clutchesPlayed: clutches.length,
      longshots: distances.filter((d) => d >= LONGSHOT).length,
      survived: Math.max(0, played - new Set(deaths.map((k) => k.round)).size),
      averageDistance: average(distances),
      topWeapon: mostCommon(frags.map((k) => k.weapon)) ?? '',
      plants: fromServer?.plants ?? bombBy(player, 'plant'),
      defuses: fromServer?.defuses ?? bombBy(player, 'defuse'),
      server: fromServer,
    });
  }
  return out.toSorted((a, b) => b.kills - a.kills || a.deaths - b.deaths);
}

const average = (list: readonly number[]) =>
  list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;

function mostCommon<T>(list: readonly T[]): T | undefined {
  const groups = [...Map.groupBy(list, (x) => x)];
  return groups.toSorted((a, b) => b[1].length - a[1].length)[0]?.[0];
}

export function buildWeapons(kills: readonly MatchKill[]): WeaponStats[] {
  const counted = kills.filter((k) => k.round >= 0 && k.kind === 'kill');
  return [...Map.groupBy(counted, (k) => k.weapon)]
    .map(([weapon, list]) => ({
      weapon,
      kills: list.length,
      headshots: list.filter((k) => k.headshot).length,
      averageDistance: average(list.flatMap((k) => (k.distance === null ? [] : [k.distance]))),
      topPlayer: mostCommon(list.map((k) => k.attacker)) ?? -1,
    }))
    .toSorted((a, b) => b.kills - a.kills);
}

/** One player's kills, cut where they paused for longer than `gap`. */
function bursts(kills: readonly MatchKill[], gap: number): MatchKill[][] {
  const out: MatchKill[][] = [];
  for (const k of kills) {
    const last = out.at(-1)?.at(-1);
    if (last && k.time - last.time <= gap) out.at(-1)!.push(k);
    else out.push([k]);
  }
  return out;
}

export function findHighlights(
  kills: readonly MatchKill[],
  rounds: readonly MatchRound[],
  oneLife: boolean,
): Highlight[] {
  const out: Highlight[] = [];
  const add = (kind: Highlight['kind'], list: readonly MatchKill[], title: string) =>
    out.push({
      kind,
      player: list[0].attacker,
      round: list[0].round,
      start: list[0].time,
      end: list.at(-1)!.time,
      title,
      kills: list.map((k) => k.index),
    });
  const frags = kills.filter((k) => k.round >= 0 && k.kind === 'kill');

  for (const list of Map.groupBy(frags, (k) => k.attacker).values()) {
    const groups = oneLife
      ? [...Map.groupBy(list, (k) => k.round).values()]
      : bursts(list, QUICK_MS).filter((g) => g.length > 2);
    for (const g of groups) {
      const isQuick = g.length === 2 && g[1].time - g[0].time <= QUICK_MS;
      if (g.length > 2 || isQuick) add('multikill', g, `${g.length} kills`);
    }
    for (const g of bursts(
      list.filter((k) => isGrenade(k.weapon)),
      0,
    )) {
      if (g.length > 1) add('grenade', g, `${g.length} kills with one grenade`);
    }
  }
  const longest = frags
    .filter((k) => (k.distance ?? 0) >= LONGSHOT && !isGrenade(k.weapon))
    .toSorted((a, b) => b.distance! - a.distance!)
    .slice(0, MAX_LONGSHOTS);
  for (const k of longest) {
    add('longshot', [k], `${Math.round(k.distance! * METRES)} m with ${weaponLabel(k.weapon)}`);
  }
  for (const r of rounds) {
    for (const c of r.clutches) {
      if (!c.won || c.against < 2) continue;
      const won = frags.filter(
        (k) => k.round === r.index && k.attacker === c.player && k.time >= c.time,
      );
      out.push({
        kind: 'clutch',
        player: c.player,
        round: r.index,
        start: c.time,
        end: won.at(-1)?.time ?? c.time,
        title: `Won 1 against ${c.against}`,
        kills: won.map((k) => k.index),
      });
    }
  }
  return out.toSorted((a, b) => a.start - b.start);
}
