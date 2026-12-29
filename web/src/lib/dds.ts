import { IwiFormat, type IwiImage } from '@cod2-web/formats';

const DDS_MAGIC = 0x20534444;
const DDSD_CAPS = 0x1;
const DDSD_HEIGHT = 0x2;
const DDSD_WIDTH = 0x4;
const DDSD_PITCH = 0x8;
const DDSD_PIXELFORMAT = 0x1000;
const DDSD_MIPMAPCOUNT = 0x20000;
const DDSD_LINEARSIZE = 0x80000;

const DDPF_ALPHAPIXELS = 0x1;
const DDPF_ALPHA = 0x2;
const DDPF_FOURCC = 0x4;
const DDPF_RGB = 0x40;
const DDPF_LUMINANCE = 0x20000;

const DDSCAPS_COMPLEX = 0x8;
const DDSCAPS_TEXTURE = 0x1000;
const DDSCAPS_MIPMAP = 0x400000;
const DDSCAPS2_CUBEMAP = 0x200;
const DDSCAPS2_CUBEMAP_ALLFACES = 0xfc00;

function fourCC(s: string): number {
  return (
    s.charCodeAt(0) | (s.charCodeAt(1) << 8) | (s.charCodeAt(2) << 16) | (s.charCodeAt(3) << 24)
  );
}

/**
 * Serializes a parsed IwiImage (DXT, uncompressed, or wavelet -> BGRA32) into a standard 128-byte-header .dds file.
 */
export function buildDdsFromIwi(image: IwiImage): Uint8Array {
  const faces = image.faces;
  const mipCount = image.levels[0]?.length ?? 1;
  const isWavelet = image.format >= IwiFormat.WaveletRGBA && image.format <= IwiFormat.WaveletA;
  const isDxt =
    image.format === IwiFormat.DXT1 ||
    image.format === IwiFormat.DXT3 ||
    image.format === IwiFormat.DXT5;

  const chunks: Uint8Array[] = [];
  let payloadBytes = 0;

  for (let face = 0; face < faces; face++) {
    for (let mip = 0; mip < mipCount; mip++) {
      const lvl = image.levels[face][mip];
      let data = lvl.data;
      if (isWavelet) {
        // Wavelet levels are decoded RGBA; DDS A8R8G8B8 expects BGRA byte order.
        const bgra = new Uint8Array(data.length);
        for (let i = 0; i < data.length; i += 4) {
          bgra[i + 0] = data[i + 2];
          bgra[i + 1] = data[i + 1];
          bgra[i + 2] = data[i + 0];
          bgra[i + 3] = data[i + 3];
        }
        data = bgra;
      }
      chunks.push(data);
      payloadBytes += data.byteLength;
    }
  }

  const out = new Uint8Array(128 + payloadBytes);
  const view = new DataView(out.buffer);
  view.setUint32(0, DDS_MAGIC, true);
  view.setUint32(4, 124, true);

  let flags = DDSD_CAPS | DDSD_HEIGHT | DDSD_WIDTH | DDSD_PIXELFORMAT;
  if (mipCount > 1) flags |= DDSD_MIPMAPCOUNT;
  flags |= isDxt ? DDSD_LINEARSIZE : DDSD_PITCH;

  view.setUint32(8, flags, true);
  view.setUint32(12, image.height, true);
  view.setUint32(16, image.width, true);

  const bpp =
    image.format === IwiFormat.RGB24
      ? 3
      : image.format === IwiFormat.LA16
        ? 2
        : image.format === IwiFormat.L8 || image.format === IwiFormat.A8
          ? 1
          : 4;

  const pitchOrLinear = isDxt ? (image.levels[0]?.[0]?.data.byteLength ?? 0) : image.width * bpp;
  view.setUint32(20, pitchOrLinear, true);
  view.setUint32(24, Math.max(1, image.depth), true);
  view.setUint32(28, mipCount, true);

  view.setUint32(76, 32, true);
  if (isDxt) {
    view.setUint32(80, DDPF_FOURCC, true);
    const cc =
      image.format === IwiFormat.DXT1 ? 'DXT1' : image.format === IwiFormat.DXT3 ? 'DXT3' : 'DXT5';
    view.setUint32(84, fourCC(cc), true);
  } else if (image.format === IwiFormat.RGB24) {
    view.setUint32(80, DDPF_RGB, true);
    view.setUint32(88, 24, true);
    view.setUint32(92, 0x00ff0000, true);
    view.setUint32(96, 0x0000ff00, true);
    view.setUint32(100, 0x000000ff, true);
    view.setUint32(104, 0, true);
  } else if (image.format === IwiFormat.LA16) {
    view.setUint32(80, DDPF_LUMINANCE | DDPF_ALPHAPIXELS, true);
    view.setUint32(88, 16, true);
    view.setUint32(92, 0x00ff, true);
    view.setUint32(104, 0xff00, true);
  } else if (image.format === IwiFormat.L8) {
    view.setUint32(80, DDPF_LUMINANCE, true);
    view.setUint32(88, 8, true);
    view.setUint32(92, 0xff, true);
  } else if (image.format === IwiFormat.A8) {
    view.setUint32(80, DDPF_ALPHA, true);
    view.setUint32(88, 8, true);
    view.setUint32(104, 0xff, true);
  } else {
    view.setUint32(80, DDPF_RGB | DDPF_ALPHAPIXELS, true);
    view.setUint32(88, 32, true);
    view.setUint32(92, 0x00ff0000, true);
    view.setUint32(96, 0x0000ff00, true);
    view.setUint32(100, 0x000000ff, true);
    view.setUint32(104, 0xff000000, true);
  }

  let caps = DDSCAPS_TEXTURE;
  if (mipCount > 1 || faces === 6) caps |= DDSCAPS_COMPLEX;
  if (mipCount > 1) caps |= DDSCAPS_MIPMAP;
  view.setUint32(108, caps, true);
  if (faces === 6) {
    view.setUint32(112, DDSCAPS2_CUBEMAP | DDSCAPS2_CUBEMAP_ALLFACES, true);
  }

  let cursor = 128;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return out;
}

export function triggerDownload(
  filename: string,
  data: Uint8Array | Blob,
  mime = 'application/octet-stream',
): void {
  const blob = data instanceof Blob ? data : new Blob([data.slice().buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
