import * as THREE from 'three';
import { sampleKeys, type XAnim } from '@cod2-web/formats';
import { animationFrame, animationLength, type AnimatedModel } from '@cod2-web/renderer';

/** The part of AnimatedModel the player drives. */
export type PosedModel = Pick<AnimatedModel, 'object' | 'resetPose' | 'pose'>;

/** The time of one animation and its pose on the model. */
export class AnimPlayer {
  anim: XAnim | null = null;
  playing = true;
  /** Seconds. */
  time = 0;
  /** The pose without an animation, for view hands. */
  bind: XAnim | null = null;

  private speed = 1;
  private rootMotion = false;
  private appliedAnim: XAnim | null = null;
  private appliedTime = -1;

  private readonly pos = new THREE.Vector3();
  private readonly rot = new THREE.Quaternion();
  private readonly rot0 = new THREE.Quaternion();
  private readonly unitScale = new THREE.Vector3(1, 1, 1);
  private readonly trans0 = [0, 0, 0];
  private readonly trans = [0, 0, 0];
  private readonly quat0 = [0, 0, 0, 1];
  private readonly quat = [0, 0, 0, 1];

  set(anim: XAnim | null, playing: boolean, speed: number, rootMotion: boolean): void {
    if (this.anim !== anim || this.rootMotion !== rootMotion) this.appliedTime = -1;
    this.anim = anim;
    this.playing = playing;
    this.speed = speed;
    this.rootMotion = rootMotion;
  }

  seek(time: number): void {
    this.time = Math.max(0, time);
    this.appliedTime = -1;
  }

  stop(): void {
    this.anim = null;
    this.playing = false;
    this.time = 0;
  }

  get running(): boolean {
    return this.anim !== null && this.playing;
  }

  /** For a new model, which nothing has posed yet. */
  resetPose(bind: XAnim | null): void {
    this.bind = bind;
    this.appliedAnim = null;
    this.appliedTime = -1;
  }

  /** Runs the time on. */
  advance(
    dt: number,
    cb: { onAnimTime: (time: number) => void; onPlayingChange: (playing: boolean) => void },
  ): void {
    const anim = this.anim;
    const duration = anim ? animationLength(anim) : 0;
    if (!anim || !this.playing || duration <= 0) return;
    let t = this.time + dt * this.speed;
    if (anim.looping) {
      t = ((t % duration) + duration) % duration;
    } else if (t >= duration) {
      t = duration;
      this.playing = false;
      cb.onPlayingChange(false);
    }
    this.time = t;
    cb.onAnimTime(t);
  }

  /** Returns false when the model already has the pose. */
  pose(model: PosedModel): boolean {
    const anim = this.anim;
    if (anim) {
      if (this.appliedAnim === anim && Math.abs(this.appliedTime - this.time) <= 1e-6) return false;
      model.resetPose();
      model.pose(anim, this.time);
      this.appliedTime = this.time;
    } else {
      if (this.appliedAnim === null) return false;
      model.resetPose();
      if (this.bind) model.pose(this.bind, 0);
      this.appliedTime = -1;
    }
    this.appliedAnim = anim;

    if (this.rootMotion && anim?.delta) {
      this.sampleRootMotion(anim.delta, animationFrame(anim, this.time));
      model.object.matrix.compose(this.pos, this.rot, this.unitScale);
    } else {
      model.object.matrix.identity();
    }
    model.object.matrixWorldNeedsUpdate = true;
    model.object.updateMatrixWorld(true);
    return true;
  }

  private sampleRootMotion(delta: NonNullable<XAnim['delta']>, frame: number): void {
    const { pos, rot, rot0, trans, trans0, quat, quat0 } = this;
    pos.set(0, 0, 0);
    if (delta.translation) {
      sampleKeys(delta.translation, 0, 3, trans0);
      sampleKeys(delta.translation, frame, 3, trans);
      pos.set(trans[0] - trans0[0], trans[1] - trans0[1], trans[2] - trans0[2]);
    }
    rot.identity();
    if (delta.rotation) {
      sampleKeys(delta.rotation, 0, 4, quat0);
      sampleKeys(delta.rotation, frame, 4, quat);
      rot0.set(quat0[0], quat0[1], quat0[2], quat0[3]).normalize().invert();
      rot.set(quat[0], quat[1], quat[2], quat[3]).normalize().premultiply(rot0);
    }
  }
}
