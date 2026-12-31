import type { DemoRound } from '@cod2-web/cgame';
import { describe, expect, it } from 'vitest';
import { buildKills, findClutches, playedRounds, type RawKill } from '../src/combat.js';
import { positionsAt, sighting, TrackRecorder } from '../src/tracks.js';
import { Roster } from '../src/roster.js';
import { chatMessage, plainText, printMessage } from '../src/text.js';
import type { ServerScore } from '../src/types.js';
import { readReportLine, readServerScores } from '../src/zpam.js';

const round = (over: Partial<DemoRound>): DemoRound => ({
  start: 0,
  end: 100_000,
  number: 1,
  winner: 1,
  score: [0, 0],
  winnerTeam: 1,
  overtime: false,
  axisTeam: 1,
  sideScores: [0, 0],
  ...over,
});

const kill = (time: number, attacker: number, victim: number, sides = [1, 2]): RawKill => ({
  time,
  attacker,
  victim,
  attackerSide: sides[0] as 1 | 2,
  victimSide: sides[1] as 1 | 2,
  weapon: 'kar98k_mp',
  weaponGuessed: false,
  headshot: false,
  distance: 500,
  attackerPos: null,
  victimPos: null,
  readyup: false,
});

describe('kills', () => {
  it('marks opening kills and trades, and leaves the ready-up out', () => {
    const raw = [
      { ...kill(500, 1, 5), readyup: true },
      kill(1000, 1, 5),
      kill(4000, 6, 1, [2, 1]),
      kill(9000, 2, 6),
      kill(9500, 2, 3, [1, 1]),
    ];
    const kills = buildKills(raw, [round({})], { teams: true, oneLife: true });
    expect(kills.map((k) => k.round)).toEqual([-1, 0, 0, 0, 0]);
    expect(kills.map((k) => k.opening)).toEqual([false, true, false, false, false]);
    // 3 s after is a trade, 5 s after is not
    expect(kills.map((k) => k.trade)).toEqual([false, false, true, false, false]);
    expect(kills[4].kind).toBe('teamkill');
  });

  it('counts a round once that a timeout started again', () => {
    const rounds = [
      round({ axisTeam: 0 }),
      round({ number: 2, winner: 0, winnerTeam: 0, axisTeam: 2 }),
      round({ number: 2, axisTeam: 2 }),
    ];
    const played = playedRounds(rounds);
    expect(played.map((r) => [r.number, r.winner, r.axisTeam])).toEqual([
      [1, 1, 2],
      [2, 1, 2],
    ]);
  });
});

describe('clutches', () => {
  const members = { 1: [1, 2], 2: [5, 6, 7] };

  it('finds the player left alone and against how many', () => {
    const deaths = [1, 5, 6, 7].map((player, i) => ({ player, time: i }));
    expect(findClutches(members, deaths, 1, 100)).toEqual([
      { player: 2, against: 3, time: 0, won: true },
      { player: 7, against: 1, time: 2, won: false },
    ]);
  });

  it('ignores deaths after the round was decided', () => {
    expect(findClutches(members, [{ player: 1, time: 50 }], 1, 40)).toEqual([]);
  });
});

describe('roster', () => {
  it('keeps a player through a reconnect and a client number used again', () => {
    const roster = new Roster();
    const client = (number: number, name: string, team = 1) => ({ number, name, team });
    roster.update(0, [client(3, '^1Ann')]);
    roster.update(1000, []);
    roster.update(20_000, [client(3, 'Bo', 2)]);
    roster.update(30_000, [client(3, 'Bo', 2), client(4, '^2Ann')]);
    expect(roster.idOf(4)).toBe(0);
    expect(roster.idOf(3)).toBe(1);
    expect(roster.membersAt(20_000, 1)).toEqual([]);
    expect(roster.finish(30_000, []).map((p) => [p.name, p.group])).toEqual([
      ['Ann', 1],
      ['Bo', 2],
    ]);
  });
});

describe('text', () => {
  it('reads chat, events and names', () => {
    const chat = chatMessage(0, 'chat', '\x15\x15^8(\x14GAME_DEAD\x15)Ann^7: ^7hi');
    expect(plainText(chat!.text)).toBe('(Dead)Ann: hi');
    expect(plainText(printMessage(0, 'MP_CONNECTED\x15Ann')!.text)).toBe('Ann connected');
    expect(printMessage(0, 'GAME_PICKUP_CLIPONLY_AMMO\x14WEAPON_LUGER')).toBeNull();
    expect(printMessage(0, '\x1501:23 ^1killed to Head via Kar98k')).toBeNull();
    expect(plainText('ooo^^11koko')).toBe('oookoko');
  });

  it("reads the hits of zPAM's round report", () => {
    const hit = readReportLine(5, '\x1501:37 ^9hit 90hp to Torso Lower (M1 Garand)');
    expect(hit).toEqual({
      time: 5,
      damage: 90,
      part: 'Torso Lower',
      weapon: 'M1 Garand',
      killed: false,
    });
    const grenade = readReportLine(5, '\x1501:42 ^9^2kill 1^9 102hp (Grenade)');
    expect(grenade).toMatchObject({ damage: 100, part: '', weapon: 'Grenade', killed: true });
  });

  it("reads full rows of zPAM's scoreboard only", () => {
    const column = (own: string, other: string) => `\n^7${own}\n^7${other}\n^7`;
    const cvars = new Map([
      ['ui_scoreboard_names', column('^9[-] ^7^1Ann', 'Bo')],
      ['ui_scoreboard_scores', column('12.5', '   -')],
      ...['assists', 'grenades', 'plants', 'defuses'].map(
        (c) => [`ui_scoreboard_${c}`, column('2', '-')] as const,
      ),
    ]);
    const scores = new Map<string, ServerScore>();
    readServerScores(cvars, scores);
    expect([...scores]).toEqual([
      ['ann', { score: 12.5, assists: 2, grenades: 2, plants: 2, defuses: 2 }],
    ]);
  });
});

describe('positions', () => {
  const at = (player: number, x: number, yaw: number) =>
    ({ player, side: 1, x, y: 0, z: 0, yaw }) as const;

  it('moves between samples, turns the short way and does not slide to a respawn', () => {
    const tracks = new TrackRecorder();
    tracks.add(0, 1, [at(1, 0, 350), at(2, 0, 0)]);
    tracks.add(200, 1, [at(1, 100, 10), at(2, 3000, 0)]);
    const [a, b] = positionsAt(tracks.finish(), 100);
    expect([a.x, a.yaw]).toEqual([50, 360]);
    expect(b.x).toBe(0);
    expect(positionsAt(tracks.finish(), -1)).toEqual([]);
  });

  it('finds when a player was seen last and is seen next', () => {
    const recorder = new TrackRecorder();
    recorder.add(0, 1, [at(1, 0, 0), at(2, 10, 0)]);
    recorder.add(250, 1, [at(1, 0, 0)]);
    recorder.add(500, 1, [at(1, 0, 0)]);
    recorder.add(750, 1, [at(1, 0, 0), at(2, 90, 0)]);
    const tracks = recorder.finish();
    expect(sighting(tracks, 2, 300, -1)).toMatchObject({ time: 0, x: 10 });
    expect(sighting(tracks, 2, 300, 1)).toMatchObject({ time: 750, x: 90 });
    expect(sighting(tracks, 2, 800, 1)).toBeNull();
    expect(sighting(tracks, 7, 300, -1)).toBeNull();
  });

  it('keeps a player whom one sample missed', () => {
    const recorder = new TrackRecorder();
    recorder.add(0, 1, [at(1, 0, 0), at(2, 0, 0)]);
    recorder.add(250, 1, []);
    recorder.add(500, 1, [at(1, 80, 0), at(2, 3000, 0)]);
    expect(positionsAt(recorder.finish(), 250)).toMatchObject([{ player: 1, x: 40 }]);
  });
});
