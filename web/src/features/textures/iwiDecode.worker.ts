import { decodeIwiLevel, parseIwi, type IwiImage } from '@cod2-web/formats';
import { buildDdsFromIwi } from '../../lib/dds';

export type CubeLayoutMode = 'sheet' | 'cross' | 'face';

export interface HistogramStats {
  readonly bins: number;
  readonly r: Uint32Array;
  readonly g: Uint32Array;
  readonly b: Uint32Array;
  readonly a: Uint32Array;
  readonly opaquePct: number;
  readonly cutoutPct: number;
  readonly translucentPct: number;
}

export type DecodeWorkerPayload =
  | { readonly kind: 'load'; readonly slot: 'main' | 'compare'; readonly bytes: Uint8Array }
  | {
      readonly kind: 'surface';
      readonly slot: 'main' | 'compare';
      readonly mip: number;
      readonly face: number;
      readonly layout: CubeLayoutMode;
    }
  | { readonly kind: 'faces'; readonly mip: number }
  | { readonly kind: 'dds' };

export type DecodeWorkerRequest = DecodeWorkerPayload & { readonly reqId: number };

export type DecodeWorkerResponse =
  | {
      readonly reqId: number;
      readonly kind: 'load';
      readonly ok: true;
      readonly format: number;
      readonly flags: number;
      readonly width: number;
      readonly height: number;
      readonly depth: number;
      readonly faces: number;
      readonly mipSizes: readonly { readonly width: number; readonly height: number }[];
    }
  | {
      readonly reqId: number;
      readonly kind: 'surface';
      readonly ok: true;
      readonly width: number;
      readonly height: number;
      readonly rgba: Uint8Array;
      readonly histogram: HistogramStats;
    }
  | {
      readonly reqId: number;
      readonly kind: 'faces';
      readonly ok: true;
      readonly width: number;
      readonly height: number;
      readonly faces: readonly Uint8Array[];
    }
  | {
      readonly reqId: number;
      readonly kind: 'dds';
      readonly ok: true;
      readonly bytes: Uint8Array;
    }
  | {
      readonly reqId: number;
      readonly kind: DecodeWorkerRequest['kind'];
      readonly ok: false;
      readonly error: string;
    };

const cached: Record<'main' | 'compare', IwiImage | null> = {
  main: null,
  compare: null,
};

function computeHistogram(rgba: Uint8Array): HistogramStats {
  const bins = 64;
  const r = new Uint32Array(bins);
  const g = new Uint32Array(bins);
  const b = new Uint32Array(bins);
  const a = new Uint32Array(bins);
  const total = Math.max(1, rgba.length >> 2);
  let opaque = 0;
  let cutout = 0;
  let translucent = 0;

  for (let i = 0; i < rgba.length; i += 4) {
    r[rgba[i] >> 2]++;
    g[rgba[i + 1] >> 2]++;
    b[rgba[i + 2] >> 2]++;
    const av = rgba[i + 3];
    a[av >> 2]++;
    if (av >= 252) opaque++;
    else if (av <= 20) cutout++;
    else translucent++;
  }

  return {
    bins,
    r,
    g,
    b,
    a,
    opaquePct: Math.round((opaque / total) * 1000) / 10,
    cutoutPct: Math.round((cutout / total) * 1000) / 10,
    translucentPct: Math.round((translucent / total) * 1000) / 10,
  };
}

function blitFace(
  dst: Uint8Array,
  dstW: number,
  src: Uint8Array,
  fw: number,
  fh: number,
  gx: number,
  gy: number,
): void {
  for (let y = 0; y < fh; y++) {
    const srcOff = y * fw * 4;
    const dstOff = ((gy * fh + y) * dstW + gx * fw) * 4;
    dst.set(src.subarray(srcOff, srcOff + fw * 4), dstOff);
  }
}

function decodeSurface(
  img: IwiImage,
  mipReq: number,
  faceReq: number,
  layout: CubeLayoutMode,
): { width: number; height: number; rgba: Uint8Array } {
  const maxMip = Math.max(0, (img.levels[0]?.length ?? 1) - 1);
  const mip = Math.max(0, Math.min(mipReq, maxMip));

  if (img.faces === 6 && layout === 'sheet') {
    const lvl0 = img.levels[0][mip];
    const fw = lvl0.width;
    const fh = lvl0.height;
    const outW = fw * 3;
    const outH = fh * 2;
    const sheet = new Uint8Array(outW * outH * 4);
    for (let f = 0; f < 6; f++) {
      const faceRgba = decodeIwiLevel(img, mip, f);
      blitFace(sheet, outW, faceRgba, fw, fh, f % 3, Math.floor(f / 3));
    }
    return { width: outW, height: outH, rgba: sheet };
  }

  if (img.faces === 6 && layout === 'cross') {
    // Horizontal cross (4x3):
    //         [+Y]
    // [-X]    [+Z]    [+X]    [-Z]
    //         [-Y]
    // CoD2 cubemap face order: 0:+X, 1:-X, 2:+Y, 3:-Y, 4:+Z, 5:-Z
    const lvl0 = img.levels[0][mip];
    const fw = lvl0.width;
    const fh = lvl0.height;
    const outW = fw * 4;
    const outH = fh * 3;
    const cross = new Uint8Array(outW * outH * 4);
    const placements: readonly [face: number, gx: number, gy: number][] = [
      [2, 1, 0],
      [1, 0, 1],
      [4, 1, 1],
      [0, 2, 1],
      [5, 3, 1],
      [3, 1, 2],
    ];
    for (const [f, gx, gy] of placements) {
      blitFace(cross, outW, decodeIwiLevel(img, mip, f), fw, fh, gx, gy);
    }
    return { width: outW, height: outH, rgba: cross };
  }

  const face = Math.max(0, Math.min(img.faces - 1, faceReq < 0 ? 0 : faceReq));
  const lvl = img.levels[face][mip];
  return { width: lvl.width, height: lvl.height, rgba: decodeIwiLevel(img, mip, face) };
}

function sendResponse(message: DecodeWorkerResponse, transfer: Transferable[] = []): void {
  const fn = Reflect.get(globalThis, 'postMessage');
  if (typeof fn === 'function') {
    Reflect.apply(fn, globalThis, transfer.length > 0 ? [message, transfer] : [message]);
  }
}

function isDecodeRequest(value: unknown): value is DecodeWorkerRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'reqId' in value &&
    'kind' in value &&
    typeof (value as { reqId?: unknown }).reqId === 'number' &&
    typeof (value as { kind?: unknown }).kind === 'string'
  );
}

globalThis.addEventListener('message', (event: Event) => {
  if (!(event instanceof MessageEvent) || !isDecodeRequest(event.data)) return;
  const req = event.data;
  try {
    if (req.kind === 'load') {
      const img = parseIwi(req.bytes);
      cached[req.slot] = img;
      const mipSizes = (img.levels[0] ?? []).map((l) => ({ width: l.width, height: l.height }));
      sendResponse({
        reqId: req.reqId,
        kind: 'load',
        ok: true,
        format: img.format,
        flags: img.flags,
        width: img.width,
        height: img.height,
        depth: img.depth,
        faces: img.faces,
        mipSizes,
      });
      return;
    }

    if (req.kind === 'surface') {
      const img = cached[req.slot];
      if (!img) throw new Error(`No IWI loaded in slot ${req.slot}`);
      const surf = decodeSurface(img, req.mip, req.face, req.layout);
      const histogram = computeHistogram(surf.rgba);
      sendResponse(
        {
          reqId: req.reqId,
          kind: 'surface',
          ok: true,
          width: surf.width,
          height: surf.height,
          rgba: surf.rgba,
          histogram,
        },
        [
          surf.rgba.buffer,
          histogram.r.buffer,
          histogram.g.buffer,
          histogram.b.buffer,
          histogram.a.buffer,
        ],
      );
      return;
    }

    if (req.kind === 'faces') {
      const img = cached.main;
      if (!img || img.faces !== 6) throw new Error('Active IWI is not a 6-face cubemap');
      const maxMip = Math.max(0, (img.levels[0]?.length ?? 1) - 1);
      const mip = Math.max(0, Math.min(req.mip, maxMip));
      const lvl = img.levels[0][mip];
      const faces = [0, 1, 2, 3, 4, 5].map((f) => decodeIwiLevel(img, mip, f));
      sendResponse(
        {
          reqId: req.reqId,
          kind: 'faces',
          ok: true,
          width: lvl.width,
          height: lvl.height,
          faces,
        },
        faces.map((f) => f.buffer),
      );
      return;
    }

    if (req.kind === 'dds') {
      const img = cached.main;
      if (!img) throw new Error('No IWI loaded');
      const bytes = buildDdsFromIwi(img);
      sendResponse({ reqId: req.reqId, kind: 'dds', ok: true, bytes }, [bytes.buffer]);
    }
  } catch (err) {
    sendResponse({
      reqId: req.reqId,
      kind: req.kind,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
