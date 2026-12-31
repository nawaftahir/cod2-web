import {
  radarPlayers,
  type ClientGame,
  type DemoScanObserver,
  type DemoTimeline,
  type GameEvent,
  type QueuedServerCommand,
} from '@cod2-web/cgame';
import type { EntityState, PlayerState } from '@cod2-web/net';
import { BombRecorder } from './bomb.js';
import {
  buildKills,
  buildRounds,
  buildStats,
  buildWeapons,
  findHighlights,
  playedRounds,
  type RawKill,
} from './combat.js';
import { GrenadeRecorder } from './grenades.js';
import { Roster } from './roster.js';
import { chatMessage, printMessage } from './text.js';
import { TrackRecorder } from './tracks.js';
import type {
  Group,
  MatchReport,
  Message,
  PlayerPosition,
  Point,
  RecordedHit,
  ServerScore,
  Side,
} from './types.js';
import { readReportLine, readServerScores } from './zpam.js';

export const REPORT = 'match';

/** Gametypes where the dead wait for the next round. */
const ONE_LIFE = new Set(['sd', 're']);
const NO_TEAMS = new Set(['dm']);
/** A position older than this says nothing about where a kill was made. */
const FRESH_MS = 1000;

/** Collects the match of a demo while the engine reads through it. */
class MatchObserver implements DemoScanObserver<MatchReport> {
  readonly name = REPORT;
  private readonly roster = new Roster();
  private readonly tracks = new TrackRecorder();
  private readonly bomb = new BombRecorder();
  private readonly grenades = new GrenadeRecorder();
  private readonly kills: RawKill[] = [];
  private readonly messages: Message[] = [];
  private readonly hits: RecordedHit[] = [];
  private readonly serverScores = new Map<string, ServerScore>();
  private readonly lastSeen = new Map<number, { time: number; pos: Point }>();
  /** The weapon last seen in a player's hands, by client number. */
  private readonly held = new Map<number, string>();
  private sideScores: [number, number] = [0, 0];
  private recorder = -1;

  snapshot(
    time: number,
    game: ClientGame,
    entities: readonly EntityState[],
    ps: PlayerState,
    _newGamestate: boolean,
    timeline: DemoTimeline,
    commands: readonly QueuedServerCommand[],
    events: readonly GameEvent[],
  ): void {
    this.roster.update(time, game.clients.values());
    this.recorder = this.roster.idOf(game.clientNum);
    this.sideScores = [game.scores.teamScores[1], game.scores.teamScores[2]];

    // A killcam shows everybody where they were some seconds ago (SV_GetArchivedClientInfo)
    const isPast = ps.deltaTime !== 0;
    const seen = isPast ? [] : entities;
    const weapons = game.weaponNames();
    for (const p of seen)
      if (p.weapon && p.number < 64) this.held.set(p.number, weapons[p.weapon] ?? '');
    if (ps.weapon && !isPast) this.held.set(ps.clientNum, weapons[ps.weapon] ?? '');

    const shown = isPast ? [] : radarPlayers(game, false);
    const players = shown.map((p): PlayerPosition => {
      const z =
        p.client === ps.clientNum
          ? ps.origin[2]
          : (game.entities.get(p.client)?.current.pos.trBase[2] ?? 0);
      const player = this.roster.idOf(p.client);
      this.lastSeen.set(player, { time, pos: [Math.round(p.x), Math.round(p.y)] });
      return { player, side: p.team as Side, x: p.x, y: p.y, z, yaw: p.yaw };
    });
    if (this.tracks.due(time)) {
      const viewed = shown.find((p) => p.viewed);
      this.tracks.add(time, viewed ? this.roster.idOf(viewed.client) : -1, players);
    }

    this.readKills(time, timeline);
    this.readCommands(time, game, commands);
    this.bomb.snapshot(time, game, ps, commands, isPast ? [] : events, players);
    if (!isPast) this.grenades.snapshot(time, game, entities);
  }

  private readKills(time: number, timeline: DemoTimeline): void {
    while (this.kills.length < timeline.kills.length) {
      const k = timeline.kills[this.kills.length];
      const attacker = this.roster.idOf(k.attacker);
      const victim = this.roster.idOf(k.victim);
      const headshot = k.weapon === 'headshot';
      const guess = headshot ? this.held.get(k.attacker) : undefined;
      const at = this.lastSeen.get(attacker);
      const victimAt = this.lastSeen.get(victim);
      const seen = (p: typeof at) => (p && time - p.time < FRESH_MS ? p.pos : null);
      this.kills.push({
        time: k.time,
        attacker,
        victim,
        attackerSide: k.attackerTeam as Side,
        victimSide: k.victimTeam as Side,
        weapon: guess || k.weapon,
        weaponGuessed: Boolean(guess),
        headshot,
        distance: k.distance,
        attackerPos: seen(at),
        victimPos: k.body
          ? [Math.round(k.body.origin[0]), Math.round(k.body.origin[1])]
          : seen(victimAt),
        readyup: Boolean(k.readyup),
      });
    }
  }

  private readCommands(
    time: number,
    game: ClientGame,
    commands: readonly QueuedServerCommand[],
  ): void {
    let isScoreboard = false;
    for (const { args } of commands) {
      const text = args[1] ?? '';
      let message: Message | null = null;
      if (args[0] === 'h' || args[0] === 'i') {
        message = chatMessage(time, args[0] === 'h' ? 'chat' : 'team', text);
      } else if (args[0] === 'f') {
        const hit = readReportLine(time, text);
        if (hit) this.hits.push(hit);
        else message = printMessage(time, text);
      } else if (args[0] === 'v') {
        isScoreboard ||= text.startsWith('ui_scoreboard_');
      }
      if (message) this.messages.push(message);
    }
    if (isScoreboard) readServerScores(game.clientCvars, this.serverScores);
  }

  finish(timeline: DemoTimeline): MatchReport {
    const start = timeline.snapshotTimes[0] ?? 0;
    const end = timeline.snapshotTimes.at(-1) ?? start;
    const gametype = timeline.maps.at(-1)?.gametype ?? '';
    const oneLife = ONE_LIFE.has(gametype);
    const teams = !NO_TEAMS.has(gametype);

    const played = playedRounds(timeline.rounds);
    this.kills.sort((a, b) => a.time - b.time);
    const kills = buildKills(this.kills, played, { teams, oneLife });
    const { rounds, members } = buildRounds(
      played,
      kills,
      this.bomb.events,
      this.messages,
      this.roster,
      oneLife,
    );
    const last = rounds.at(-1);
    const isMatch = Boolean(played.at(-1)?.score);
    const won = (group: Group) => (last?.winnerGroup === group ? 1 : 0);
    const players = this.roster.finish(end, rounds);
    return {
      schemaVersion: 2,
      start,
      end,
      maps: timeline.maps.map((m) => ({
        map: m.mapname,
        gametype: m.gametype,
        start: m.start,
        end: m.end,
      })),
      oneLife,
      groups: timeline.teams ?? ['Axis', 'Allies'],
      score: last && isMatch ? [last.score[0] + won(1), last.score[1] + won(2)] : this.sideScores,
      recorder: this.recorder,
      players,
      periods: timeline.periods,
      rounds,
      kills,
      stats: buildStats(
        players.length,
        kills,
        rounds,
        members,
        (p) => this.serverScores.get(this.roster.keyOf(p)) ?? null,
      ),
      weapons: buildWeapons(kills),
      highlights: findHighlights(kills, rounds, oneLife),
      messages: this.messages,
      grenades: this.grenades.finish(),
      hits: this.hits,
      tracks: this.tracks.finish(),
    };
  }
}

export function createMatchObserver(): DemoScanObserver<MatchReport> {
  return new MatchObserver();
}
