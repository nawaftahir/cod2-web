import type { ClientGame, GameEvent, QueuedServerCommand } from '@cod2-web/cgame';
import { EV_SOUND_ALIAS, type PlayerState } from '@cod2-web/net';
import type { BombEvent, PlayerPosition, Point } from './types.js';

/** A player this close to the bomb sound is the one working on it (the use trigger is about this big). */
const REACH = 120;
const ACTIVE = 1;
const CURRENT = 4;

type Work = 'plant' | 'defuse';

/**
 * The bomb of S&D. The demo has no "who planted": the start sound plays at the player's spot, so it is the player
 * standing there when the print says it is done.
 */
export class BombRecorder {
  readonly events: BombEvent[] = [];
  private readonly started: Partial<Record<Work, Point>> = {};
  private planted = false;
  private needsSpot = false;

  snapshot(
    time: number,
    game: ClientGame,
    ps: PlayerState,
    commands: readonly QueuedServerCommand[],
    events: readonly GameEvent[],
    players: readonly PlayerPosition[],
  ): void {
    for (const e of events) {
      if (e.number !== EV_SOUND_ALIAS) continue;
      const sound = game.soundAlias(e.parm).toLowerCase();
      if (sound === 'mp_bomb_plant') this.started.plant = [e.origin[0], e.origin[1]];
      if (sound === 'mp_bomb_defuse') this.started.defuse = [e.origin[0], e.origin[1]];
    }
    for (const { args } of commands) {
      if (args[0] === 'n') this.planted = this.needsSpot = false;
      if (args[0] === 'f' && args[1] === 'MP_EXPLOSIVESPLANTED') {
        this.add('plant', time, players);
        this.planted = this.needsSpot = true;
      }
      if (args[0] === 'f' && args[1] === 'MP_EXPLOSIVESDEFUSED') {
        this.add('defuse', time, players);
        this.planted = false;
      }
      if (args[0] === 's' && this.planted) {
        const sound = game.soundAlias(Number(args[1])).toLowerCase();
        if (sound !== 'mp_announcer_objdest') continue;
        this.events.push({ kind: 'explode', time, player: -1, pos: this.spot() });
        this.planted = false;
      }
    }
    // The compass shows both sites before the plant and only the bomb after it
    if (this.needsSpot) {
      const shown = ps.objective.filter((o) => o.state === ACTIVE || o.state === CURRENT);
      const last = this.events.at(-1);
      if (shown.length === 1 && last?.kind === 'plant') {
        this.events[this.events.length - 1] = {
          ...last,
          pos: [shown[0].origin[0], shown[0].origin[1]],
        };
        this.needsSpot = false;
      }
    }
  }

  private spot(): Point | null {
    return this.events.findLast((e) => e.kind === 'plant')?.pos ?? null;
  }

  private add(kind: Work, time: number, players: readonly PlayerPosition[]): void {
    const from = this.started[kind];
    delete this.started[kind];
    let player = -1;
    let best = REACH;
    if (from) {
      for (const p of players) {
        const d = Math.hypot(p.x - from[0], p.y - from[1]);
        if (d < best) {
          best = d;
          player = p.player;
        }
      }
    }
    this.events.push({ kind, time, player, pos: kind === 'defuse' ? this.spot() : (from ?? null) });
  }
}
