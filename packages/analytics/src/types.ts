/** `team_t`: 0 none, 1 axis, 2 allies, 3 spectator. */
export type Side = 0 | 1 | 2 | 3;
/** The team of a player through side changes, in the order of the match score. 0: none (deathmatch). */
export type Group = 0 | 1 | 2;

/** A person in the demo. The game reuses client numbers, so kills and rounds point at `id`, not at the number. */
export interface DemoPlayer {
  readonly id: number;
  readonly name: string;
  /** With the ^ colour codes. */
  readonly rawName: string;
  readonly group: Group;
  /** When they were connected, and under which client number. */
  readonly sessions: readonly {
    readonly client: number;
    readonly start: number;
    readonly end: number;
  }[];
}

/**
 * Where everybody was, a few times a second. Row `i` of `rows` is `ROW` numbers: player id, side, x, y, z, yaw.
 * Sample `s` has the rows `first[s]` up to `first[s + 1]`.
 */
export interface Tracks {
  readonly times: Float64Array;
  readonly first: Uint32Array;
  readonly rows: Float32Array;
  /** The player whose view the demo recorded, -1 for none. */
  readonly viewed: Int16Array;
}

export interface PlayerPosition {
  readonly player: number;
  readonly side: Side;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export type KillKind = 'kill' | 'teamkill' | 'suicide' | 'world';
export type Point = readonly [number, number];

export interface MatchKill {
  readonly index: number;
  readonly time: number;
  /** Index into `rounds`, -1 for a kill outside the match (ready-up). */
  readonly round: number;
  readonly kind: KillKind;
  readonly attacker: number;
  readonly victim: number;
  readonly attackerSide: Side;
  readonly victimSide: Side;
  /** The weapon's file name, or melee, headshot, falling, ... when it is not known. */
  readonly weapon: string;
  /** The demo does not name the weapon of a headshot: this is the one the attacker held. */
  readonly weaponGuessed: boolean;
  readonly headshot: boolean;
  /** Game units (inches), null when the demo did not show both players. */
  readonly distance: number | null;
  readonly attackerPos: Point | null;
  readonly victimPos: Point | null;
  readonly opening: boolean;
  /** The victim had killed a teammate of the attacker just before. */
  readonly trade: boolean;
}

export type RoundEnd = 'elimination' | 'bomb' | 'defuse' | 'time' | null;

export interface BombEvent {
  readonly kind: 'plant' | 'defuse' | 'explode';
  readonly time: number;
  /** -1 when the demo did not show who it was. */
  readonly player: number;
  readonly pos: Point | null;
}

export interface Clutch {
  readonly player: number;
  readonly against: number;
  /** When they were left alone. */
  readonly time: number;
  readonly won: boolean;
}

export interface MatchRound {
  readonly index: number;
  readonly number: number;
  readonly start: number;
  readonly end: number;
  readonly overtime: boolean;
  /** The side that won, 0 unknown. */
  readonly winner: Side;
  readonly winnerGroup: Group;
  /** The team that played axis. */
  readonly axisGroup: Group;
  /** The match score when the round started. */
  readonly score: readonly [number, number];
  readonly ended: RoundEnd;
  readonly kills: number;
  readonly bomb: readonly BombEvent[];
  readonly clutches: readonly Clutch[];
}

/** A row of zPAM's own scoreboard, as the server last sent it. */
export interface ServerScore {
  readonly score: number;
  readonly assists: number;
  readonly grenades: number;
  readonly plants: number;
  readonly defuses: number;
}

export interface PlayerStats {
  readonly player: number;
  /** Rounds played. 0 without `oneLife`, and `multi` and `survived` with it. */
  readonly rounds: number;
  readonly kills: number;
  readonly deaths: number;
  readonly headshots: number;
  readonly grenadeKills: number;
  readonly meleeKills: number;
  readonly teamkills: number;
  readonly suicides: number;
  readonly openingKills: number;
  readonly openingDeaths: number;
  readonly tradeKills: number;
  readonly tradedDeaths: number;
  /** Rounds with 2, 3, 4 and 5 or more kills. */
  readonly multi: readonly [number, number, number, number];
  readonly clutchesWon: number;
  readonly clutchesPlayed: number;
  readonly longshots: number;
  readonly survived: number;
  readonly averageDistance: number | null;
  readonly topWeapon: string;
  readonly plants: number;
  readonly defuses: number;
  /** Null without zPAM. */
  readonly server: ServerScore | null;
}

export interface WeaponStats {
  readonly weapon: string;
  readonly kills: number;
  readonly headshots: number;
  readonly averageDistance: number | null;
  readonly topPlayer: number;
}

export type HighlightKind = 'multikill' | 'clutch' | 'longshot' | 'grenade';

export interface Highlight {
  readonly kind: HighlightKind;
  readonly player: number;
  readonly round: number;
  /** From the first to the last kill of it. */
  readonly start: number;
  readonly end: number;
  readonly title: string;
  /** The kills of it, as indexes into `kills`. */
  readonly kills: readonly number[];
}

/** A line of the message area: chat, or something the game printed. */
export interface Message {
  readonly time: number;
  readonly kind: 'chat' | 'team' | 'event' | 'print';
  /** With the ^ colour codes. */
  readonly text: string;
}

/** A thrown grenade the demo showed. The demo does not say who threw it. */
export interface GrenadeThrow {
  readonly weapon: string;
  readonly smoke: boolean;
  readonly start: number;
  /** When it went off (or was last seen). */
  readonly end: number;
  /** When its smoke is gone, `end` for a frag. */
  readonly smokeEnd: number;
  /** Time, x, y of the throw and of every bounce. */
  readonly path: readonly (readonly [number, number, number])[];
}

/** A hit of the recording player, from zPAM's round report. Nobody else's hits are in a demo. */
export interface RecordedHit {
  readonly time: number;
  readonly damage: number;
  readonly part: string;
  readonly weapon: string;
  readonly killed: boolean;
}

export interface MatchPeriod {
  readonly start: number;
  readonly end: number;
  readonly kind: 'readyup' | 'half' | 'halftime' | 'overtime' | 'timeout' | 'bash' | 'end';
  readonly label: string;
}

export interface MapPart {
  readonly map: string;
  readonly gametype: string;
  readonly start: number;
  readonly end: number;
}

export interface MatchReport {
  readonly schemaVersion: 2;
  readonly start: number;
  readonly end: number;
  readonly maps: readonly MapPart[];
  /** Rounds with one life each (S&D, Retrieval): opening kills, trades and clutches only mean something there. */
  readonly oneLife: boolean;
  /** Names of team 1 and 2. */
  readonly groups: readonly [string, string];
  readonly score: readonly [number, number];
  /** The player who recorded the demo, -1 for a spectator who never played. */
  readonly recorder: number;
  readonly players: readonly DemoPlayer[];
  readonly periods: readonly MatchPeriod[];
  readonly rounds: readonly MatchRound[];
  readonly kills: readonly MatchKill[];
  readonly stats: readonly PlayerStats[];
  readonly weapons: readonly WeaponStats[];
  readonly highlights: readonly Highlight[];
  readonly messages: readonly Message[];
  readonly grenades: readonly GrenadeThrow[];
  readonly hits: readonly RecordedHit[];
  readonly tracks: Tracks;
}
