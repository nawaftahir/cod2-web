import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { skippedLevels } from '@cod2-web/renderer';
import { memoryAssets } from './fixtures.js';

const image = (width: number, height: number, levels: number, flags = 0, faces = 1) => ({
    width, height, flags, faces, levels: [Array.from({ length: levels }, () => ({ width, height, data: new Uint8Array() }))],
});

test('r_picmip leaves out the largest levels, never below 4 pixels (Image_ClampPicmip)', () => {
    assert.equal(skippedLevels(image(512, 256, 10), 0), 0);
    assert.equal(skippedLevels(image(512, 256, 10), 2), 2);
    assert.equal(skippedLevels(image(512, 8, 10), 3), 1);
    assert.equal(skippedLevels(image(512, 512, 1), 3), 0);
});

test('images marked so and cube maps stay in full size', () => {
    assert.equal(skippedLevels(image(512, 512, 10, 1), 3), 0);
    assert.equal(skippedLevels(image(512, 512, 10, 2), 3), 0);
    assert.equal(skippedLevels(image(512, 512, 10, 0, 6), 3), 0);
});

/** An uncompressed 16 x 16 image with its levels, the smallest first as in the file. */
function mippedFile(): Uint8Array {
    const sides = [1, 2, 4, 8, 16];
    const out = new Uint8Array(28 + sides.reduce((sum, s) => sum + s * s * 4, 0));
    out.set([0x49, 0x57, 0x69, 5, 1, 0]);
    const v = new DataView(out.buffer);
    v.setUint16(6, 16, true);
    v.setUint16(8, 16, true);
    v.setUint16(10, 1, true);
    for (let i = 0; i < 4; i++) {
        v.setUint32(12 + i * 4, out.length, true);
    }
    return out;
}

test('setQuality changes loaded textures in place, and their variants with them', async () => {
    const assets = await memoryAssets({ 'images/wall.iwi': mippedFile() });
    const wall = await assets.texture('wall');
    const variant = await assets.texture('wall', { samplerState: 0x61 });
    assert.ok(wall && variant && variant !== wall);
    const sizes = () => (wall.mipmaps ?? []).map((m) => (m as { width: number }).width);
    const full = sizes();
    assert.equal(full[0], 16);
    let freed = 0;
    wall.addEventListener('dispose', () => freed++);

    assets.setQuality({ picmip: 1, filter: 'bilinear' });
    assert.deepEqual(sizes(), full.slice(1));
    assert.equal(variant.source, wall.source);
    assert.equal(wall.minFilter, THREE.LinearMipmapNearestFilter);
    assert.equal(freed, 1);

    assets.setQuality({ picmip: 1, filter: 'bilinear' });
    assert.equal(freed, 1);

    assets.setQuality({ picmip: 0, filter: 'anisotropic' });
    assert.deepEqual(sizes(), full);
    assert.ok(wall.anisotropy > 1);
    assert.equal(await assets.texture('wall'), wall);
});
