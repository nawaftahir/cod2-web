import type { ClientGame } from '@cod2-web/cgame';
import { ET_MISSILE, type EntityState } from '@cod2-web/net';
import type { GrenadeThrow } from './types.js';
import { isGrenade } from './weapons.js';

/** Set on a smoke grenade that went off: `time` is when, `time2` when it is over (CG_FindSmokeGrenadeEntityState). */
const EF_SMOKING = 0x10000;
const STATIONARY = 0;
/** The last cloud starts after 8 s at most and lives 40 s at most (fx/explosions/smoke_grenade.efx). */
const SMOKE_MS = 48_000;

type Draft = { -readonly [K in keyof GrenadeThrow]: GrenadeThrow[K] } & {
  path: [number, number, number][];
  key: string;
};

const round = (n: number) => Math.round(n * 10) / 10;

/** Seen from above a grenade flies straight between two bounces, so the bounces are its whole path. */
export class GrenadeRecorder {
  readonly throws: GrenadeThrow[] = [];
  private flying = new Map<number, Draft>();

  snapshot(time: number, game: ClientGame, entities: readonly EntityState[]): void {
    const weapons = game.weaponNames();
    const still = new Map<number, Draft>();
    for (const es of entities) {
      // A smoke grenade that went off is an ordinary entity
      if (es.eType !== ET_MISSILE && !(es.eFlags & EF_SMOKING)) continue;
      const weapon = weapons[es.weapon] ?? '';
      if (!isGrenade(weapon)) continue;
      const { trBase, trDelta, trTime, trType } = es.pos;
      const key = `${trTime} ${trBase[0]} ${trBase[1]}`;
      let g = this.flying.get(es.number);
      if (g && g.weapon !== weapon) {
        this.done(g);
        g = undefined;
      }
      g ??= {
        weapon,
        smoke: /smoke/.test(weapon),
        start: time,
        end: time,
        smokeEnd: time,
        path: [],
        key: '',
      };
      still.set(es.number, g);
      if (es.eFlags & EF_SMOKING) {
        g.smokeEnd = es.time + SMOKE_MS;
        if (g.end !== es.time) {
          g.end = es.time;
          g.path.push([es.time, round(trBase[0]), round(trBase[1])]);
        }
        continue;
      }
      const at = trType === STATIONARY ? 0 : Math.max(0, time - trTime) / 1000;
      const now: [number, number, number] = [
        time,
        round(trBase[0] + trDelta[0] * at),
        round(trBase[1] + trDelta[1] * at),
      ];
      if (g.key === key && g.path.length > 1) g.path[g.path.length - 1] = now;
      else g.path.push(now);
      g.key = key;
      g.end = g.smokeEnd = time;
    }
    for (const [number, g] of this.flying) if (still.get(number) !== g) this.done(g);
    this.flying = still;
  }

  private done(g: Draft): void {
    const { key: _key, ...thrown } = g;
    this.throws.push(thrown);
  }

  finish(): GrenadeThrow[] {
    for (const g of this.flying.values()) this.done(g);
    this.flying.clear();
    return this.throws.toSorted((a, b) => a.start - b.start);
  }
}
