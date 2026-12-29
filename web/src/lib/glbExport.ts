import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  AlphaTest,
  BlendOp,
  CullFace,
  decodeIwiLevel,
  parseIwi,
  sampleKeys,
  type XAnim,
  type XBone,
  type XSurface,
  type XWeight,
} from '@cod2-web/formats';
import { bindPose, GAME_TO_SCENE, type AssetManager, type BoneTransform } from '@cod2-web/renderer';
import { ResourceTracker } from './resourceTracker';

const COD2_INCHES_TO_METERS = 0.0254;

export interface GlbAttachmentInput {
  readonly model: string;
  readonly tag?: string;
}

export interface GlbExportOptions {
  readonly assets: AssetManager;
  readonly modelId: string;
  readonly lodIndex: number;
  readonly attachments?: readonly GlbAttachmentInput[];
  readonly activeAnim?: { readonly id: string; readonly anim: XAnim } | null;
  readonly bindAnimation?: XAnim | null;
  readonly scaleToMeters?: boolean;
}

const FALLBACK_BONE: BoneTransform = {
  position: new THREE.Vector3(0, 0, 0),
  quaternion: new THREE.Quaternion(0, 0, 0, 1),
};

/**
 * Converts CoD2 DXT5 `-gggr` tangent-space normal pixels (X in alpha, DirectX -Y in green)
 * into glTF 2.0 OpenGL (+Y up) tangent-space RGB normal pixels.
 */
export function decodeGggrNormalToGlTf(rgba: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(new ArrayBuffer(rgba.length));
  for (let i = 0; i < rgba.length; i += 4) {
    const nx = (rgba[i + 3] / 255) * 2 - 1;
    const nyDx = (rgba[i + 1] / 255) * 2 - 1;
    // Flip Y from DirectX (-Y green) to glTF OpenGL (+Y green)
    const nyGl = -nyDx;
    const nz2 = 1 - nx * nx - nyGl * nyGl;
    const nz = nz2 > 0 ? Math.sqrt(nz2) : 0;
    out[i] = Math.round((nx * 0.5 + 0.5) * 255);
    out[i + 1] = Math.round((nyGl * 0.5 + 0.5) * 255);
    out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    out[i + 3] = 255;
  }
  return out;
}

async function decodeIwiToCanvasTexture(
  assets: AssetManager,
  imageName: string,
  mode: 'color' | 'normal-gggr' | 'specular-roughness',
): Promise<THREE.CanvasTexture | null> {
  const bytes = await assets.fs.tryRead(`images/${imageName}.iwi`);
  if (!bytes) return null;

  const img = parseIwi(bytes);
  const lvl = img.levels[0]?.[0];
  if (!lvl) return null;

  const rgba = decodeIwiLevel(img, 0, 0);
  const canvas = document.createElement('canvas');
  canvas.width = lvl.width;
  canvas.height = lvl.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let out: Uint8ClampedArray<ArrayBuffer>;
  if (mode === 'color') {
    out = new Uint8ClampedArray(new ArrayBuffer(rgba.length));
    out.set(rgba);
  } else if (mode === 'normal-gggr') {
    out = decodeGggrNormalToGlTf(rgba);
  } else {
    out = new Uint8ClampedArray(new ArrayBuffer(rgba.length));
    for (let i = 0; i < rgba.length; i += 4) {
      const lum = (rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114) / 255;
      const gloss = rgba[i + 3] / 255;
      const roughness = Math.max(0.15, Math.min(0.95, 1 - (lum * 0.55 + gloss * 0.35)));
      out[i] = 255;
      out[i + 1] = Math.round(roughness * 255);
      out[i + 2] = Math.round(lum * 64);
      out[i + 3] = 255;
    }
  }

  ctx.putImageData(new ImageData(out, lvl.width, lvl.height), 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.name = imageName;
  tex.flipY = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = mode === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

async function buildPbrMaterial(
  assets: AssetManager,
  matName: string,
  cache: Map<string, Promise<THREE.MeshStandardMaterial>>,
  tracker: ResourceTracker,
  hasVertexColors: boolean,
): Promise<THREE.MeshStandardMaterial> {
  const key = `${matName.toLowerCase()}|vc=${hasVertexColors ? 1 : 0}`;
  const existing = cache.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const mat = await assets.material(matName);
    const std = tracker.track(
      new THREE.MeshStandardMaterial({
        name: matName,
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.06,
        side: THREE.FrontSide,
        vertexColors: hasVertexColors,
      }),
    );
    if (!mat) return std;

    const findTex = (slot: string): string | undefined =>
      mat.textures.find((t) => t.name === slot)?.image || undefined;

    const colorName = findTex('colorMap');
    const normalName = findTex('normalMap');
    const specName = findTex('specularMap');

    const [colorTex, normalTex, roughTex] = await Promise.all([
      colorName ? decodeIwiToCanvasTexture(assets, colorName, 'color') : Promise.resolve(null),
      normalName
        ? decodeIwiToCanvasTexture(assets, normalName, 'normal-gggr')
        : Promise.resolve(null),
      specName
        ? decodeIwiToCanvasTexture(assets, specName, 'specular-roughness')
        : Promise.resolve(null),
    ]);

    if (colorTex) std.map = tracker.track(colorTex);
    if (normalTex) std.normalMap = tracker.track(normalTex);
    if (roughTex) {
      std.roughnessMap = tracker.track(roughTex);
      std.roughness = 1.0;
    }

    const st = mat.state;
    if (st.cullFace === CullFace.None) std.side = THREE.DoubleSide;
    else if (st.cullFace === CullFace.Front) std.side = THREE.BackSide;
    else std.side = THREE.FrontSide;

    if (st.alphaTest === AlphaTest.GreaterEqual128) {
      std.alphaTest = 0.5;
    } else if (st.alphaTest === AlphaTest.Greater0) {
      std.alphaTest = 0.02;
    } else if (st.blendOp !== BlendOp.Disable) {
      std.transparent = true;
      std.depthWrite = st.depthWrite;
    }

    return std;
  })();

  cache.set(key, promise);
  return promise;
}

export function surfaceHasNonWhiteVertexColors(
  surf: Pick<XSurface, 'color' | 'vertexCount'>,
): boolean {
  const c = surf.color;
  if (!c || c.length < surf.vertexCount * 4) return false;
  for (let i = 0; i < surf.vertexCount * 4; i += 4) {
    if (c[i] < 252 || c[i + 1] < 252 || c[i + 2] < 252) return true;
  }
  return false;
}

/**
 * Builds a Three.js BufferGeometry in bind pose with weighted multi-bone normal skinning,
 * optional vertex colors (`COLOR_0`), CCW winding for glTF, and up to 4 skin influences.
 */
export function buildSurfaceGeometry(
  surf: XSurface,
  pose: readonly BoneTransform[],
  boneMap: readonly number[],
  skinning: boolean,
  includeVertexColors: boolean,
): THREE.BufferGeometry {
  const n = surf.vertexCount;
  const position = new Float32Array(n * 3);
  const normal = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const color = includeVertexColors ? new Float32Array(n * 3) : null;
  const skinIndex = skinning ? new Uint16Array(n * 4) : null;
  const skinWeight = skinning ? new Float32Array(n * 4) : null;

  const v = new THREE.Vector3();
  const sumPos = new THREE.Vector3();
  const sumNrm = new THREE.Vector3();
  const baseNrm = new THREE.Vector3();
  const strongest: XWeight[] = [];

  for (let i = 0; i < n; i++) {
    const influences = surf.weights[i];
    sumPos.set(0, 0, 0);
    sumNrm.set(0, 0, 0);
    baseNrm.fromArray(surf.normal, i * 3);

    for (const w of influences) {
      const mappedBone = boneMap[w.bone] ?? w.bone;
      const bone = pose[mappedBone] ?? pose[0] ?? FALLBACK_BONE;
      v.set(w.position[0], w.position[1], w.position[2])
        .applyQuaternion(bone.quaternion)
        .add(bone.position)
        .multiplyScalar(w.weight);
      sumPos.add(v);

      v.copy(baseNrm).applyQuaternion(bone.quaternion).multiplyScalar(w.weight);
      sumNrm.add(v);
    }

    sumPos.toArray(position, i * 3);
    if (sumNrm.lengthSq() > 1e-10) sumNrm.normalize();
    else sumNrm.set(0, 0, 1);
    sumNrm.toArray(normal, i * 3);

    uv[i * 2] = surf.uv[i * 2];
    uv[i * 2 + 1] = surf.uv[i * 2 + 1];

    if (color) {
      color[i * 3] = surf.color[i * 4] / 255;
      color[i * 3 + 1] = surf.color[i * 4 + 1] / 255;
      color[i * 3 + 2] = surf.color[i * 4 + 2] / 255;
    }

    if (skinIndex && skinWeight) {
      let count = 0;
      for (const w of influences) {
        let at = count;
        while (at > 0 && strongest[at - 1].weight < w.weight) at--;
        if (at >= 4) continue;
        for (let k = Math.min(count, 3); k > at; k--) strongest[k] = strongest[k - 1];
        strongest[at] = w;
        count = Math.min(count + 1, 4);
      }
      let total = 0;
      for (let k = 0; k < count; k++) total += strongest[k].weight;
      total ||= 1;
      for (let k = 0; k < count; k++) {
        const mapped = boneMap[strongest[k].bone] ?? strongest[k].bone;
        skinIndex[i * 4 + k] = mapped >= 0 && mapped < pose.length ? mapped : 0;
        skinWeight[i * 4 + k] = strongest[k].weight / total;
      }
    }
  }

  // Flip Direct3D clockwise front faces to glTF CCW winding.
  const indices = new Uint32Array(surf.indices.length);
  for (let i = 0; i + 2 < surf.indices.length; i += 3) {
    indices[i] = surf.indices[i];
    indices[i + 1] = surf.indices[i + 2];
    indices[i + 2] = surf.indices[i + 1];
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (color) geom.setAttribute('color', new THREE.BufferAttribute(color, 3));
  if (skinIndex && skinWeight) {
    geom.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    geom.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  }
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  return geom;
}

function buildAnimationClip(
  animId: string,
  anim: XAnim,
  bones: readonly XBone[],
  threeBoneNames: readonly string[],
): THREE.AnimationClip | null {
  const fps = anim.framerate > 0 ? anim.framerate : 30;
  const frameCount = Math.max(1, anim.frameCount);
  const times = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) times[f] = f / fps;

  const boneByLower = new Map<string, number>();
  bones.forEach((b, i) => {
    const key = b.name.toLowerCase();
    if (key && !boneByLower.has(key)) boneByLower.set(key, i);
  });

  const tracks: THREE.KeyframeTrack[] = [];
  const tmp4 = [0, 0, 0, 1];
  const tmp3 = [0, 0, 0];
  const q = new THREE.Quaternion();

  for (const track of anim.bones) {
    const idx = boneByLower.get(track.name.toLowerCase());
    if (idx === undefined) continue;
    const nodeName = threeBoneNames[idx];
    const base = bones[idx];

    const qValues = new Float32Array(frameCount * 4);
    for (let f = 0; f < frameCount; f++) {
      if (track.rotation) {
        sampleKeys(track.rotation, f, 4, tmp4);
        q.set(tmp4[0], tmp4[1], tmp4[2], tmp4[3]).normalize();
      } else {
        q.identity();
      }
      qValues[f * 4] = q.x;
      qValues[f * 4 + 1] = q.y;
      qValues[f * 4 + 2] = q.z;
      qValues[f * 4 + 3] = q.w;
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, qValues));

    if (track.translation) {
      const pValues = new Float32Array(frameCount * 3);
      for (let f = 0; f < frameCount; f++) {
        sampleKeys(track.translation, f, 3, tmp3);
        pValues[f * 3] = base.position[0] + tmp3[0];
        pValues[f * 3 + 1] = base.position[1] + tmp3[1];
        pValues[f * 3 + 2] = base.position[2] + tmp3[2];
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${nodeName}.position`, times, pValues));
    }
  }

  if (tracks.length === 0) return null;
  return new THREE.AnimationClip(animId, (frameCount - 1) / fps, tracks);
}

/**
 * Exports a CoD2 XModel LOD (plus optional active tag attachments, PBR materials, vertex colors,
 * weighted normals, and optional XAnim clip) to a binary `.glb` buffer.
 */
export async function exportXModelToGlb(options: GlbExportOptions): Promise<Uint8Array> {
  const {
    assets,
    modelId,
    lodIndex,
    attachments = [],
    activeAnim = null,
    bindAnimation = null,
    scaleToMeters = true,
  } = options;

  const bodyModel = await assets.xmodel(modelId);
  if (!bodyModel) throw new Error(`XModel not found: xmodel/${modelId}`);
  const safeLod = Math.max(0, Math.min(lodIndex, Math.max(0, bodyModel.lods.length - 1)));
  const bodyLod = await assets.xmodelLod(bodyModel, safeLod);
  if (!bodyLod || bodyLod.surfaces.length === 0) {
    throw new Error(`No surfaces found for ${modelId} LOD ${safeLod}`);
  }

  const attachedParts = (
    await Promise.all(
      attachments.map(async (att) => {
        const m = await assets.xmodel(att.model);
        const l = m ? await assets.xmodelLod(m, 0) : null;
        return m && l ? { id: att.model, lod: l, tag: att.tag } : null;
      }),
    )
  ).filter((p): p is NonNullable<typeof p> => p !== null);

  // Merge body + attachment skeletons into one unified bone array (matching AnimatedModel.mergeSkeleton)
  const mergedBones: XBone[] = [];
  const byName = new Map<string, number>();

  const mergeBones = (bones: readonly XBone[], tag?: string): number[] => {
    const map: number[] = [];
    const attachIdx = tag ? (byName.get(tag.toLowerCase()) ?? -1) : -1;
    for (const b of bones) {
      const low = b.name.toLowerCase();
      const existing = low ? byName.get(low) : undefined;
      if (existing !== undefined) {
        map.push(existing);
        continue;
      }
      const nextIdx = mergedBones.length;
      const parent =
        b.parent >= 0
          ? (map[b.parent] ?? -1)
          : attachIdx >= 0
            ? attachIdx
            : mergedBones.length > 0
              ? 0
              : -1;
      mergedBones.push({
        name: b.name,
        parent,
        position: [...b.position],
        quaternion: [...b.quaternion],
      });
      if (low) byName.set(low, nextIdx);
      map.push(nextIdx);
    }
    return map;
  };

  const partsToBuild = [
    { name: modelId, lod: bodyLod, map: mergeBones(bodyLod.bones) },
    ...attachedParts.map((ap) => ({
      name: ap.id,
      lod: ap.lod,
      map: mergeBones(ap.lod.bones, ap.tag),
    })),
  ];

  const root = new THREE.Group();
  root.name = modelId;
  root.quaternion.setFromRotationMatrix(GAME_TO_SCENE);
  if (scaleToMeters) root.scale.setScalar(COD2_INCHES_TO_METERS);

  const effectiveBindAnim = bindAnimation ?? activeAnim?.anim ?? null;
  const poseBones: XBone[] = mergedBones.map((b) => ({
    name: b.name,
    parent: b.parent,
    position: [...b.position],
    quaternion: [...b.quaternion],
  }));
  if (effectiveBindAnim && /viewhands|viewmodel_hands/i.test(modelId)) {
    const tmp4 = [0, 0, 0, 1];
    const tmp3 = [0, 0, 0];
    const q = new THREE.Quaternion();
    for (const track of effectiveBindAnim.bones) {
      const idx = byName.get(track.name.toLowerCase());
      if (idx === undefined) continue;
      if (track.rotation) {
        sampleKeys(track.rotation, 0, 4, tmp4);
        q.set(tmp4[0], tmp4[1], tmp4[2], tmp4[3]).normalize();
        poseBones[idx].quaternion = [q.x, q.y, q.z, q.w];
      } else {
        poseBones[idx].quaternion = [0, 0, 0, 1];
      }
      if (track.translation) {
        sampleKeys(track.translation, 0, 3, tmp3);
        poseBones[idx].position = [
          mergedBones[idx].position[0] + tmp3[0],
          mergedBones[idx].position[1] + tmp3[1],
          mergedBones[idx].position[2] + tmp3[2],
        ];
      }
    }
  }

  const pose = bindPose(poseBones);
  const useSkinning =
    poseBones.length > 1 ||
    partsToBuild.some((p) => p.lod.surfaces.some((s) => s.bone === -1)) ||
    Boolean(activeAnim);

  const threeBones: THREE.Bone[] = [];
  const threeBoneNames: string[] = [];
  const usedNames = new Set<string>();
  let skeleton: THREE.Skeleton | null = null;

  if (useSkinning && poseBones.length > 0) {
    for (let i = 0; i < poseBones.length; i++) {
      const b = poseBones[i];
      let safeName = b.name || `bone_${i}`;
      if (usedNames.has(safeName)) safeName = `${safeName}_${i}`;
      usedNames.add(safeName);
      threeBoneNames.push(safeName);

      const bone = new THREE.Bone();
      bone.name = safeName;
      bone.position.set(b.position[0], b.position[1], b.position[2]);
      bone.quaternion.set(b.quaternion[0], b.quaternion[1], b.quaternion[2], b.quaternion[3]);
      threeBones.push(bone);
    }
    poseBones.forEach((b, i) => {
      if (b.parent >= 0 && b.parent < threeBones.length) {
        threeBones[b.parent].add(threeBones[i]);
      } else {
        root.add(threeBones[i]);
      }
    });
    root.updateMatrixWorld(true);

    const inverses = pose.map((bt) =>
      new THREE.Matrix4().compose(bt.position, bt.quaternion, new THREE.Vector3(1, 1, 1)).invert(),
    );
    skeleton = new THREE.Skeleton(threeBones, inverses);
  }

  const tracker = new ResourceTracker();
  const matCache = new Map<string, Promise<THREE.MeshStandardMaterial>>();

  try {
    const builtParts = await Promise.all(
      partsToBuild.map(async (part) => {
        const vcFlags = part.lod.surfaces.map((s) => surfaceHasNonWhiteVertexColors(s));
        const materials = await Promise.all(
          part.lod.surfaces.map((_, idx) => {
            const matName = part.lod.materials[idx] || `surface_${idx}`;
            return buildPbrMaterial(assets, matName, matCache, tracker, vcFlags[idx]);
          }),
        );
        return { part, vcFlags, materials };
      }),
    );

    for (const { part, vcFlags, materials } of builtParts) {
      for (let i = 0; i < part.lod.surfaces.length; i++) {
        const geom = tracker.track(
          buildSurfaceGeometry(part.lod.surfaces[i], pose, part.map, Boolean(skeleton), vcFlags[i]),
        );
        if (skeleton) {
          const mesh = new THREE.SkinnedMesh(geom, materials[i]);
          mesh.name = `${part.name}_surf_${i}`;
          mesh.bind(skeleton, new THREE.Matrix4());
          root.add(mesh);
        } else {
          const mesh = new THREE.Mesh(geom, materials[i]);
          mesh.name = `${part.name}_surf_${i}`;
          root.add(mesh);
        }
      }
    }

    root.updateMatrixWorld(true);

    const animations: THREE.AnimationClip[] = [];
    if (activeAnim && skeleton) {
      const clip = buildAnimationClip(activeAnim.id, activeAnim.anim, mergedBones, threeBoneNames);
      if (clip) animations.push(clip);
    }

    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(root, {
      binary: true,
      embedImages: true,
      trs: true,
      animations,
    });

    if (!(result instanceof ArrayBuffer)) {
      throw new Error('GLTFExporter did not return a binary GLB buffer');
    }
    return new Uint8Array(result);
  } finally {
    skeleton?.dispose();
    tracker.dispose();
  }
}
