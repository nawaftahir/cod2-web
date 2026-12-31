import { EntityFlags } from '@cod2-web/game';
import { ET_PLAYER, EV, TrType, createEntityState, type EntityState } from '@cod2-web/net';
import { describe, expect, it } from 'vitest';
import { gunNow } from '../src/features/demo/gunActions';
import { createTrackObserver, trackAt, trackPoint } from '../src/features/demo/playerTrack';

type Observer = ReturnType<typeof createTrackObserver>;
const RIFLE = 3;
const STEP_MS = 50;
const SPEED = 200;

/** What the server sends of a player at x units who looks to `yaw`: G_PlayerStateToEntityStateExtrapolate. */
function sent(own: number, x: number, yaw: number, more: Partial<EntityState> = {}): EntityState {
  const es = { ...createEntityState(), eType: ET_PLAYER, clientNum: 1, number: 1, weapon: RIFLE };
  const trBase: [number, number, number] = [Math.trunc(x), 0, 8];
  const pos = { ...es.pos, trType: TrType.TR_LINEAR_STOP, trTime: own, trBase };
  pos.trDelta = [SPEED, 0, 0];
  const turned = ((yaw + 540) % 360) - 180;
  const apos = {
    ...es.apos,
    trBase: [0, Math.trunc(turned) - 0.001, 0] as [number, number, number],
  };
  return { ...es, pos, apos, groundEntityNum: 1022, ...more };
}

function record(
  snapshots: (observer: (time: number, es: EntityState, event?: number) => void) => void,
) {
  const observer = createTrackObserver();
  snapshots((time, es, event) => {
    const events = event ? [{ number: event, parm: 9, entity: es, time }] : [];
    const args = [
      time,
      null,
      [es],
      { pm_type: 0, speed: 190, deltaTime: 0 },
      false,
      null,
      [],
      events,
    ];
    observer.snapshot(...(args as unknown as Parameters<Observer['snapshot']>));
  });
  const track = observer.finish(null as never).players.get(1);
  if (!track) throw new Error('no track');
  return track;
}

describe('player track', () => {
  it('makes a smooth path of whole numbers at uneven times', () => {
    const DELAY = 100;
    const track = record((add) => {
      for (let i = 0; i < 100; i++) {
        const time = 1000 + i * STEP_MS;
        const own = time - DELAY + ((i * 7) % 15) - 7;
        // Turns past 180 degrees on the way
        add(time, sent(own, (own * SPEED) / 1000, 150 + own / 100));
      }
    });
    const point = trackPoint();
    let last: number | null = null;
    for (let time = 2000; time < 5000; time += 10) {
      expect(trackAt(track, time, point)).toBe(true);
      const own = time - DELAY;
      expect(Math.abs(point.origin[0] - (own * SPEED) / 1000)).toBeLessThan(1);
      const yaw = ((((150 + own / 100 - point.angles[1]) % 360) + 540) % 360) - 180;
      expect(Math.abs(yaw)).toBeLessThan(0.7);
      expect(point.velocity[0]).toBe(SPEED);
      // 2 units in 10 ms, each time about the same
      if (last !== null) expect(Math.abs(point.origin[0] - last - 2)).toBeLessThan(0.5);
      last = point.origin[0];
    }
  });

  it('joins nothing over a spawn, and forgets a player who is gone', () => {
    const track = record((add) => {
      for (let i = 0; i < 10; i++) add(1000 + i * STEP_MS, sent(900 + i * STEP_MS, 0, 0));
      const eFlags = EntityFlags.TeleportBit;
      for (let i = 10; i < 20; i++)
        add(1000 + i * STEP_MS, sent(900 + i * STEP_MS, 90, 0, { eFlags }));
    });
    const point = trackPoint();
    expect(trackAt(track, 1440, point)).toBe(true);
    expect(point.origin[0]).toBeLessThan(1);
    expect(trackAt(track, 1475, point)).toBe(true);
    expect(point.origin[0]).toBeGreaterThan(89);
    expect(trackAt(track, 400, point)).toBe(false);
    expect(trackAt(track, 2600, point)).toBe(false);
  });

  it('stands still while a player lags', () => {
    const track = record((add) => {
      for (let i = 0; i < 60; i++) {
        const isLag = i >= 10 && i < 50;
        const own = 900 + (isLag ? 9 : i) * STEP_MS;
        add(1000 + i * STEP_MS, sent(own, i < 50 ? 10 : 100, 0));
      }
    });
    const point = trackPoint();
    expect(trackAt(track, 3300, point)).toBe(true);
    expect(point.origin[0]).toBeLessThan(12);
    expect(trackAt(track, 3600, point)).toBe(true);
    expect(point.origin[0]).toBeGreaterThan(99);
  });

  it('knows a gun that is raised without an event, and the grenade in the other hand', () => {
    const track = record((add) => {
      const at = (i: number) => 1000 + i * STEP_MS;
      for (let i = 0; i < 40; i++) {
        const es = sent(at(i) - 100, 0, 0, { weapon: i < 10 ? 0 : RIFLE });
        add(at(i), es, i === 30 ? EV.prep_offhand : undefined);
      }
    });
    const rifle = { raiseTime: 250 } as Parameters<typeof gunNow>[3] extends (i: number) => infer W
      ? W
      : never;
    const now = (time: number) => gunNow(track.actions, time, RIFLE, () => rifle);
    expect(now(1440)).toBeNull();
    expect(now(1460)?.start).toBe(1450);
    expect(now(1720)).toBeNull();
    expect(now(2460)?.offhand).toBe(9);
  });
});
