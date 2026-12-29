import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { XAnim } from '@cod2-web/formats';
import { AnimPlayer } from '../src/features/models/animPlayer';

// 31 frames at 30 per second: one second
const anim = (looping: boolean): XAnim => ({
  frameCount: 31,
  framerate: 30,
  looping,
  delta: null,
  bones: [],
  notes: [],
});

const callbacks = () => ({ onAnimTime: vi.fn(), onPlayingChange: vi.fn() });

describe('AnimPlayer', () => {
  it('wraps a looping animation', () => {
    const player = new AnimPlayer();
    const cb = callbacks();
    player.set(anim(true), true, 1, false);
    player.seek(0.75);
    player.advance(0.5, cb);
    expect(player.time).toBeCloseTo(0.25);
    expect(cb.onPlayingChange).not.toHaveBeenCalled();
  });

  it('stops at the end of one that does not loop', () => {
    const player = new AnimPlayer();
    const cb = callbacks();
    player.set(anim(false), true, 2, false);
    player.advance(5, cb);
    expect(player.time).toBe(1);
    expect(player.running).toBe(false);
    expect(cb.onPlayingChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('poses the model only when something changed, and goes back to the bind pose', () => {
    const pose = vi.fn();
    const model = { object: new THREE.Group(), resetPose: vi.fn(), pose };
    const player = new AnimPlayer();
    const bind = anim(false);
    const run = anim(true);
    player.resetPose(bind);
    expect(player.pose(model)).toBe(false);

    player.set(run, false, 1, false);
    expect(player.pose(model)).toBe(true);
    expect(player.pose(model)).toBe(false);
    player.seek(0.5);
    expect(player.pose(model)).toBe(true);
    expect(pose).toHaveBeenLastCalledWith(run, 0.5);

    player.set(null, false, 1, false);
    expect(player.pose(model)).toBe(true);
    expect(pose).toHaveBeenLastCalledWith(bind, 0);
    expect(player.pose(model)).toBe(false);
  });
});
