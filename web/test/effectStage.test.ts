import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AssetManager, createSceneUniforms, FxSystem } from '@cod2-web/renderer';
import { GameFileSystem, memorySource } from '@cod2-web/vfs';
import { diffHunks, diffLines } from '../src/features/effects/diff';
import { createRigTrace, RIGS, rigPose, scatterPoses } from '../src/features/effects/rigs';
import { mergeTransparent } from '../src/features/effects/snapshot';
import { FxTimeline, type FxSim } from '../src/features/effects/timeline';
import type { EffectAim, EffectRigPreset } from '../src/features/effects/types';

const at = (v: THREE.Vector3Like) => `${v.x.toFixed(3)} ${v.y.toFixed(3)} ${v.z.toFixed(3)}`;

/** Records what a system would simulate, so two runs can be compared. */
function recorder() {
  let calls: string[] = [];
  let handle = 1;
  const sim: FxSim = {
    playEffect: (_name, origin, _forward, _up, time, seed) => {
      calls.push(`play ${time} ${seed} ${at(origin)}`);
      return handle++;
    },
    setEffectTransform: (h, origin) => void calls.push(`move ${h} ${at(origin)}`),
    simulate: (time) => void calls.push(`step ${time}`),
    clear: () => {
      calls = [];
      handle = 1;
    },
  };
  return { sim, calls: () => calls };
}

function makeTimeline(sim: FxSim, aim: EffectAim) {
  let seed = 1;
  const pose = rigPose('floor', aim, 0);
  const timeline = new FxTimeline(sim, 'fx/a.efx', () => ({ seed: ++seed, pose }));
  if (aim === 'orbit') timeline.moving = (t) => rigPose('floor', 'orbit', t);
  timeline.repeatMs = 333;
  timeline.play(pose, seed);
  return timeline;
}

describe('effect timeline', () => {
  it.each(['up', 'orbit'] as const)('replays what was seen live (%s)', (aim) => {
    const live = recorder();
    const timeline = makeTimeline(live.sim, aim);
    // Uneven frames
    for (let t = 0; t < 1200; t += 7.3) timeline.advance(t);
    timeline.play(rigPose('floor', aim, timeline.time), 99);
    timeline.advance(1500);
    const seen = [...live.calls()];

    timeline.seek(700);
    expect(timeline.time).toBe(700);
    expect(live.calls().at(-1)).toBe('step 700');
    expect(live.calls()).toEqual(seen.slice(0, live.calls().length));
  });

  it('keeps the play on screen while going through it', () => {
    const timeline = makeTimeline(recorder().sim, 'up');
    timeline.advance(1100);
    const start = timeline.playTime;
    timeline.seek(start + 5);
    expect(timeline.playTime).toBe(start);
    timeline.seek(start + 5000);
    expect(timeline.playTime).toBe(start);
  });
});

describe('plays out of order', () => {
  it('starts a play at once while a burst still waits', () => {
    const { sim, calls } = recorder();
    const pose = rigPose('floor', 'up', 0);
    const timeline = new FxTimeline(sim, 'fx/a.efx', () => ({ seed: 0, pose }));
    for (const [seed, time] of [
      [1, 0],
      [2, 100],
      [3, 200],
    ]) {
      timeline.play(pose, seed, time);
    }
    timeline.advance(60);
    timeline.play(pose, 9);
    timeline.advance(300);
    const plays = calls().filter((c) => c.startsWith('play'));
    expect(plays.map((c) => c.split(' ')[2])).toEqual(['1', '9', '2', '3']);
  });
});

describe('an effect that plays itself', () => {
  it('does not hang the page', async () => {
    const text =
      'Light\n{\ncount 1\nlife 100\n}\nFxRunner\n{\ncount 50\nplayfx\n[\nfx/a.efx\n]\n}\n';
    const file = new TextEncoder().encode(text);
    const fs = await GameFileSystem.open([memorySource({ 'fx/a.efx': file })]);
    const fx = new FxSystem({ assets: new AssetManager(fs), uniforms: createSceneUniforms() });
    await fx.preload(['fx/a.efx']);
    const up = { x: 0, y: 0, z: 1 };
    fx.playEffect('fx/a.efx', up, up, undefined, 10, 1);
    const start = performance.now();
    fx.simulate(20);
    let lights = 0;
    fx.forEachLive(20, () => lights++);
    expect(lights).toBeGreaterThan(1);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

const RIG_NAMES: readonly EffectRigPreset[] = ['floor', 'wall', 'box', 'room', 'air'];

describe('effect rigs', () => {
  it.each(RIG_NAMES)('%s starts effects outside its surfaces', (rig) => {
    const trace = createRigTrace(RIGS[rig].quads);
    for (const aim of ['up', 'forward', 'down', 'wall'] as const) {
      const { origin, forward, up } = rigPose(rig, aim, 0);
      expect(forward.dot(up)).toBeCloseTo(0);
      // A step ahead is free
      expect(trace(origin, origin.clone().addScaledVector(forward, 1))).toBeNull();
    }
    const aimed = rigPose(rig, 'down', 0);
    const hit = trace(aimed.origin, aimed.origin.clone().addScaledVector(aimed.forward, 500));
    if (rig === 'air') expect(hit).toBeNull();
    else expect(hit?.normal).toEqual([0, 0, 1]);
  });

  it('scatters a burst on the same surface', () => {
    for (const [rig, aim, reach] of [
      ['floor', 'up', 300],
      ['box', 'up', 300],
      ['box', 'down', 300],
      ['wall', 'forward', 100],
      ['floor', 'forward', 200],
    ] as const) {
      const trace = createRigTrace(RIGS[rig].quads);
      const poses = scatterPoses(rigPose(rig, aim, 0), 5, reach, trace);
      expect(new Set(poses.map((p) => at(p.origin))).size, `${rig} ${aim}`).toBe(5);
      for (const { origin } of poses) {
        expect(origin.z).toBeGreaterThan(0);
        if (rig === 'box')
          expect(Math.max(Math.abs(origin.x), Math.abs(origin.y))).toBeLessThan(33);
      }
    }
  });

  it('stops at the nearest surface facing the segment', () => {
    const trace = createRigTrace(RIGS.box.quads);
    const hit = trace(new THREE.Vector3(0, 0, 164), new THREE.Vector3(0, 0, -36));
    expect(hit?.fraction).toBeCloseTo(0.5);
    // From inside, the back of a surface does not stop
    expect(trace(new THREE.Vector3(0, 0, 32), new THREE.Vector3(0, 0, 100))).toBeNull();
  });
});

describe('effect source changes', () => {
  it('lists added and removed lines', () => {
    const lines = diffLines('a\nb\nc\nd', 'a\nc\nx\nd');
    expect(lines.map((l) => `${l.kind[0]}${l.text}`)).toEqual(['sa', 'rb', 'sc', 'ax', 'sd']);
    expect(diffHunks(lines, 0)).toEqual([
      { kind: 'removed', text: 'b' },
      null,
      { kind: 'added', text: 'x' },
    ]);
    expect(diffHunks(diffLines('a', 'a'))).toEqual([]);
  });
});

describe('transparent snapshot', () => {
  it('keeps solid, additive and empty pixels', () => {
    // Solid red, additive grey light, nothing
    const black = new Uint8Array([200, 0, 0, 255, 64, 64, 64, 255, 0, 0, 0, 255]);
    const white = new Uint8Array([200, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
    const out = new Uint8ClampedArray(12);
    mergeTransparent(black, white, out);
    expect([...out]).toEqual([200, 0, 0, 255, 255, 255, 255, 64, 0, 0, 0, 0]);
  });
});
