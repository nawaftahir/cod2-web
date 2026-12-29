import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { XSurface } from '@cod2-web/formats';
import type { BoneTransform } from '@cod2-web/renderer';
import {
  buildSurfaceGeometry,
  decodeGggrNormalToGlTf,
  surfaceHasNonWhiteVertexColors,
} from '../src/lib/glbExport';

describe('glbExport helpers', () => {
  it('converts CoD2 -gggr DirectX normals to OpenGL +Y glTF normals', () => {
    // Neutral flat normal: nx = 0 (alpha 128), ny = 0 (green 128) -> RGB approx (128, 128, 255)
    const neutral = decodeGggrNormalToGlTf(new Uint8Array([0, 128, 0, 128]));
    expect(neutral[0]).toBeGreaterThanOrEqual(127);
    expect(neutral[0]).toBeLessThanOrEqual(129);
    expect(neutral[2]).toBe(255);
    expect(neutral[3]).toBe(255);

    // DirectX +Y green (255 -> +1) should flip to OpenGL -Y (0)
    const flipped = decodeGggrNormalToGlTf(new Uint8Array([0, 255, 0, 128]));
    expect(flipped[1]).toBe(0);
  });

  it('skins normals across multiple weighted bones and preserves non-white vertex colors', () => {
    const q0 = new THREE.Quaternion();
    const q90z = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    const pose: BoneTransform[] = [
      { position: new THREE.Vector3(0, 0, 0), quaternion: q0 },
      { position: new THREE.Vector3(0, 0, 0), quaternion: q90z },
    ];

    const surf: XSurface = {
      bone: -1,
      vertexCount: 3,
      normal: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]),
      color: new Uint8Array([128, 255, 64, 255, 255, 255, 255, 255, 255, 255, 255, 255]),
      uv: new Float32Array([0, 0, 1, 0, 0, 1]),
      tangent: new Float32Array(9),
      binormal: new Float32Array(9),
      weights: [
        [
          { bone: 0, position: [1, 0, 0], weight: 0.5 },
          { bone: 1, position: [1, 0, 0], weight: 0.5 },
        ],
        [{ bone: 0, position: [0, 1, 0], weight: 1 }],
        [{ bone: 1, position: [0, 0, 1], weight: 1 }],
      ],
      indices: new Uint16Array([0, 1, 2]),
    };

    expect(surfaceHasNonWhiteVertexColors(surf)).toBe(true);
    const geom = buildSurfaceGeometry(surf, pose, [0, 1], true, true);
    const nrm = geom.getAttribute('normal');
    // 50% (1,0,0) + 50% (0,1,0) normalized -> (0.7071, 0.7071, 0)
    expect(nrm.getX(0)).toBeCloseTo(Math.SQRT1_2, 3);
    expect(nrm.getY(0)).toBeCloseTo(Math.SQRT1_2, 3);
    expect(geom.getAttribute('color')).toBeDefined();
    // Winding flipped from [0, 1, 2] to [0, 2, 1]
    expect(Array.from(geom.getIndex()!.array)).toEqual([0, 2, 1]);
    geom.dispose();
  });
});
