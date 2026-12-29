import { describe, expect, it } from 'vitest';
import { IwiFormat, type IwiImage } from '@cod2-web/formats';
import { buildDdsFromIwi } from '../src/lib/dds';

describe('buildDdsFromIwi', () => {
  it('writes a valid DXT5 DDS header with mipmaps', () => {
    const mip0 = new Uint8Array(16 * 4);
    const mip1 = new Uint8Array(16);
    const img: IwiImage = {
      format: IwiFormat.DXT5,
      flags: 0,
      width: 8,
      height: 8,
      depth: 1,
      faces: 1,
      levels: [
        [
          { width: 8, height: 8, data: mip0 },
          { width: 4, height: 4, data: mip1 },
        ],
      ],
    };

    const dds = buildDdsFromIwi(img);
    expect(dds.byteLength).toBe(128 + mip0.byteLength + mip1.byteLength);
    const view = new DataView(dds.buffer);
    expect(view.getUint32(0, true)).toBe(0x20534444); // 'DDS '
    expect(view.getUint32(12, true)).toBe(8);
    expect(view.getUint32(16, true)).toBe(8);
    expect(view.getUint32(28, true)).toBe(2);
    expect(String.fromCharCode(dds[84], dds[85], dds[86], dds[87])).toBe('DXT5');
  });

  it('converts RGBA wavelet pixels to BGRA A8R8G8B8 and flags cubemaps', () => {
    const rgba = new Uint8Array([10, 20, 30, 200]);
    const img: IwiImage = {
      format: IwiFormat.WaveletRGBA,
      flags: 0x04,
      width: 1,
      height: 1,
      depth: 1,
      faces: 6,
      levels: Array.from({ length: 6 }, () => [{ width: 1, height: 1, data: rgba }]),
    };

    const dds = buildDdsFromIwi(img);
    expect(dds.byteLength).toBe(128 + 6 * 4);
    const view = new DataView(dds.buffer);
    expect(view.getUint32(112, true) & 0xfe00).toBe(0xfe00); // CUBEMAP | ALLFACES
    // First pixel at offset 128 should be BGRA = [30, 20, 10, 200]
    expect([dds[128], dds[129], dds[130], dds[131]]).toEqual([30, 20, 10, 200]);
  });
});
