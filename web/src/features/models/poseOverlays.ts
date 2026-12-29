import * as THREE from 'three';
import type { XModel } from '@cod2-web/formats';
import { GAME_TO_SCENE, type AnimatedModel, type SkeletonBone } from '@cod2-web/renderer';
import type { ResourceTracker } from '../../lib/resourceTracker';
import type { DisplayFlags } from './types';

export interface TagPinMeta {
  readonly boneIndex: number;
  readonly name: string;
}

export interface ProjectedTagPin {
  readonly boneIndex: number;
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
}

type Rgb = readonly [number, number, number];
type ColoredLines = THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;

const MAX_TAG_PINS = 28;
const AXIS_COLORS: readonly Rgb[] = [
  [1, 0.32, 0.32],
  [0.3, 0.92, 0.45],
  [0.35, 0.65, 1],
];

function isTag(bone: SkeletonBone): boolean {
  return bone.name.toLowerCase().startsWith('tag_');
}

/** Positions and colors to fill in later. */
function coloredGeometry(tracker: ResourceTracker, vertices: number): THREE.BufferGeometry {
  const geom = tracker.track(new THREE.BufferGeometry());
  for (const name of ['position', 'color']) {
    const data = new Float32Array(Math.max(1, vertices) * 3);
    geom.setAttribute(name, new THREE.BufferAttribute(data, 3));
  }
  geom.setDrawRange(0, vertices);
  return geom;
}

/** The skeleton, tag axes and collision boxes of one model, drawn on its pose. `root` is game space. */
export class PoseOverlays {
  readonly root = new THREE.Group();
  /** Indices of the tag bones. */
  private readonly tags: readonly number[];
  private readonly skelLines: ColoredLines;
  private readonly skelPoints: THREE.Points;
  private readonly tagAxes: ColoredLines;
  private readonly collision = new THREE.Group();
  private readonly collBoxes: {
    readonly mesh: THREE.LineSegments;
    readonly boneIdx: number;
    readonly offset: THREE.Vector3;
  }[] = [];
  private poseBuffer: Float32Array = new Float32Array(0);

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();

  constructor(
    tracker: ResourceTracker,
    private readonly model: AnimatedModel,
    xmodel: XModel,
    /** Length of the tag axes. */
    private readonly axisLength: number,
  ) {
    const bones = model.bones;
    this.tags = bones.flatMap((b, i) => (isTag(b) ? [i] : []));

    const edgeCount = bones.filter((b) => b.parent >= 0 && b.parent < bones.length).length;
    this.skelLines = new THREE.LineSegments(
      coloredGeometry(tracker, edgeCount * 2),
      tracker.track(
        new THREE.LineBasicMaterial({
          vertexColors: true,
          depthTest: false,
          transparent: true,
          opacity: 0.9,
        }),
      ),
    );
    this.skelLines.renderOrder = 900;

    this.skelPoints = new THREE.Points(
      coloredGeometry(tracker, bones.length),
      tracker.track(
        new THREE.PointsMaterial({
          size: 5,
          sizeAttenuation: false,
          vertexColors: true,
          depthTest: false,
        }),
      ),
    );
    this.skelPoints.renderOrder = 901;

    // One more for the selected bone
    this.tagAxes = new THREE.LineSegments(
      coloredGeometry(tracker, (this.tags.length + 1) * 6),
      tracker.track(new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false })),
    );
    this.tagAxes.renderOrder = 902;

    this.root.add(this.skelLines, this.skelPoints, this.tagAxes, this.collision);
    for (const obj of this.root.children) obj.frustumCulled = false;
    this.addCollision(tracker, xmodel);
  }

  private addCollision(tracker: ResourceTracker, xmodel: XModel): void {
    if (xmodel.collSurfs.length === 0) return;
    const material = tracker.track(
      new THREE.LineBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.78,
        depthTest: true,
      }),
    );
    for (const { mins, maxs, boneIdx } of xmodel.collSurfs) {
      const box = new THREE.BoxGeometry(
        Math.max(0.1, maxs[0] - mins[0]),
        Math.max(0.1, maxs[1] - mins[1]),
        Math.max(0.1, maxs[2] - mins[2]),
      );
      const mesh = new THREE.LineSegments(tracker.track(new THREE.EdgesGeometry(box)), material);
      box.dispose();
      mesh.renderOrder = 890;
      const offset = new THREE.Vector3(
        (mins[0] + maxs[0]) * 0.5,
        (mins[1] + maxs[1]) * 0.5,
        (mins[2] + maxs[2]) * 0.5,
      );
      this.collision.add(mesh);
      this.collBoxes.push({ mesh, boneIdx, offset });
    }
  }

  /** Follows the pose of the model. */
  update(flags: DisplayFlags): void {
    const selected =
      flags.selectedBoneIndex < this.model.bones.length ? flags.selectedBoneIndex : -1;
    this.skelLines.visible = flags.showSkeleton;
    this.skelPoints.visible = flags.showSkeleton;
    this.tagAxes.visible = flags.showTags || selected >= 0;
    this.collision.visible = flags.showCollision;
    if (!flags.showSkeleton && !flags.showCollision && !this.tagAxes.visible) return;

    this.poseBuffer = this.model.posedBones(this.poseBuffer);
    if (flags.showSkeleton) this.updateSkeleton(selected);
    if (this.tagAxes.visible) this.updateTagAxes(flags.showTags, selected);
    if (flags.showCollision) this.updateCollision();
  }

  private updateSkeleton(selected: number): void {
    const pb = this.poseBuffer;
    const bones = this.model.bones;
    const linePos = this.skelLines.geometry.getAttribute('position');
    const lineCol = this.skelLines.geometry.getAttribute('color');
    const ptPos = this.skelPoints.geometry.getAttribute('position');
    const ptCol = this.skelPoints.geometry.getAttribute('color');
    let li = 0;
    bones.forEach((bone, i) => {
      const tag = isTag(bone);
      const x = pb[i * 16 + 12];
      const y = pb[i * 16 + 13];
      const z = pb[i * 16 + 14];
      ptPos.setXYZ(i, x, y, z);
      if (i === selected) ptCol.setXYZ(i, 0.25, 0.95, 0.6);
      else if (tag) ptCol.setXYZ(i, 0.22, 0.74, 0.97);
      else ptCol.setXYZ(i, 0.96, 0.62, 0.08);

      const parent = bone.parent;
      if (parent < 0 || parent >= bones.length) return;
      linePos.setXYZ(li, pb[parent * 16 + 12], pb[parent * 16 + 13], pb[parent * 16 + 14]);
      linePos.setXYZ(li + 1, x, y, z);
      const [r, g, b]: Rgb =
        i === selected ? [0.25, 0.92, 0.6] : tag ? [0.22, 0.74, 0.97] : [0.96, 0.62, 0.08];
      lineCol.setXYZ(li, r * 0.7, g * 0.7, b * 0.7);
      lineCol.setXYZ(li + 1, r, g, b);
      li += 2;
    });
    for (const attr of [linePos, lineCol, ptPos, ptCol]) attr.needsUpdate = true;
  }

  private updateTagAxes(showTags: boolean, selected: number): void {
    const pb = this.poseBuffer;
    const pos = this.tagAxes.geometry.getAttribute('position');
    const col = this.tagAxes.geometry.getAttribute('color');
    const drawn = showTags ? [...this.tags] : [];
    if (selected >= 0 && !drawn.includes(selected)) drawn.push(selected);

    let vi = 0;
    for (const bi of drawn) {
      const o = bi * 16;
      const x = pb[o + 12];
      const y = pb[o + 13];
      const z = pb[o + 14];
      const length = bi === selected ? this.axisLength * 1.45 : this.axisLength;
      AXIS_COLORS.forEach((color, axis) => {
        const a = o + axis * 4;
        pos.setXYZ(vi, x, y, z);
        pos.setXYZ(vi + 1, x + pb[a] * length, y + pb[a + 1] * length, z + pb[a + 2] * length);
        col.setXYZ(vi, ...color);
        col.setXYZ(vi + 1, ...color);
        vi += 2;
      });
    }
    this.tagAxes.geometry.setDrawRange(0, vi);
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  private updateCollision(): void {
    const n = this.model.bones.length;
    if (n === 0) return;
    for (const { mesh, boneIdx, offset } of this.collBoxes) {
      const bi = boneIdx >= 0 && boneIdx < n ? boneIdx : 0;
      this.tmpMat.fromArray(this.poseBuffer, bi * 16);
      this.tmpMat.decompose(this.tmpPos, this.tmpQuat, this.tmpScale);
      mesh.quaternion.copy(this.tmpQuat);
      mesh.position.copy(offset).applyQuaternion(this.tmpQuat).add(this.tmpPos);
    }
  }

  tagPins(): TagPinMeta[] {
    return this.tags
      .slice(0, MAX_TAG_PINS)
      .map((boneIndex) => ({ boneIndex, name: this.model.bones[boneIndex].name }));
  }

  /** Where the tag names go on a view of `w` x `h` pixels. */
  projectTagPins(camera: THREE.Camera, w: number, h: number): ProjectedTagPin[] {
    const pb = this.poseBuffer;
    return this.tags.slice(0, MAX_TAG_PINS).map((boneIndex) => {
      const p = this.tmpPos
        .fromArray(pb, boneIndex * 16 + 12)
        .applyMatrix4(GAME_TO_SCENE)
        .project(camera);
      return {
        boneIndex,
        x: (p.x * 0.5 + 0.5) * w,
        y: (-p.y * 0.5 + 0.5) * h,
        visible: p.z >= -1 && p.z <= 1,
      };
    });
  }
}
