import { createSignal } from 'solid-js';
import type { GameFileSystem } from '@cod2-web/vfs';
import { IWI_FORMATS, TEXTURE_TYPES, THEMES, classifyTexture, type AlphaMode } from './taxonomy';
import { isCustomOrigin } from './sources';
import type { TextureEntry } from '../features/textures/types';

const [customTextures, setCustomTextures] = createSignal<readonly TextureEntry[]>([]);
const [customTexIndexing, setCustomTexIndexing] = createSignal<boolean>(false);

export { customTexIndexing, customTextures };

let indexGeneration = 0;

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function classifyAlpha(rgba: Uint8Array): AlphaMode {
  const total = rgba.length / 4;
  if (total === 0) return 0;
  let nonOpaque = 0;
  let nearZero = 0;
  let midAlpha = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    const a = rgba[i];
    if (a < 252) {
      nonOpaque++;
      if (a <= 20) nearZero++;
      else if (a < 235) midAlpha++;
    }
  }
  if (nonOpaque === 0) return 0;
  if (midAlpha === 0) return 1;
  if (nearZero > midAlpha * 2 && midAlpha * 100 < total * 3) return 1;
  return 2;
}

function renderThumbDataUrl(
  id: string,
  rgba: Uint8Array,
  w: number,
  h: number,
  isNormal: boolean,
  isSpecular: boolean,
): string {
  if (typeof document === 'undefined') return '';
  const isGggr = id.toLowerCase().includes('-gggr') || isNormal;
  const out = new Uint8ClampedArray(rgba.length);

  for (let i = 0; i < rgba.length; i += 4) {
    if (isGggr) {
      const nx = (rgba[i + 3] / 255) * 2 - 1;
      const ny = (rgba[i + 1] / 255) * 2 - 1;
      const nz2 = 1 - nx * nx - ny * ny;
      const nz = nz2 > 0 ? Math.sqrt(nz2) : 0;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    } else if (isSpecular) {
      out[i] = rgba[i];
      out[i + 1] = rgba[i + 1];
      out[i + 2] = rgba[i + 2];
      out[i + 3] = 255;
    } else {
      out[i] = rgba[i];
      out[i + 1] = rgba[i + 1];
      out[i + 2] = rgba[i + 2];
      out[i + 3] = rgba[i + 3];
    }
  }

  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const sctx = src.getContext('2d');
  if (!sctx) return '';
  sctx.putImageData(new ImageData(out, w, h), 0, 0);

  const maxDim = 256;
  const target = w <= maxDim && h <= maxDim ? src : document.createElement('canvas');
  if (target !== src) {
    const scale = maxDim / Math.max(w, h);
    target.width = Math.max(1, Math.round(w * scale));
    target.height = Math.max(1, Math.round(h * scale));
    const dctx = target.getContext('2d');
    dctx?.drawImage(src, 0, 0, target.width, target.height);
  }

  try {
    return target.toDataURL('image/webp', 0.84);
  } catch {
    return target.toDataURL('image/png');
  }
}

export function clearCustomTextures(): void {
  indexGeneration++;
  setCustomTextures([]);
  setCustomTexIndexing(false);
}

/**
 * Scans any mounted VFS (`local` main/ with non-stock IWDs/loose files OR `session` mod IWDs)
 * for custom `.iwi` textures, lazily importing `@cod2-web/formats` so the initial landing bundle
 * never downloads IWI or wavelet decoders.
 */
export async function indexCustomTexturesFromVfs(
  fs: GameFileSystem | null,
  stockMap: ReadonlyMap<string, TextureEntry>,
): Promise<number> {
  const gen = ++indexGeneration;
  if (!fs) {
    setCustomTextures([]);
    setCustomTexIndexing(false);
    return 0;
  }

  const candidates: { path: string; id: string; sourceName: string }[] = [];
  for (const path of fs.list('images/')) {
    if (!path.endsWith('.iwi') || path.length <= 11) continue;
    const origin = fs.origin(path);
    const id = path.slice(7, -4);
    const idLow = id.toLowerCase();
    const isCustomSrc = isCustomOrigin(origin);
    if (!isCustomSrc && (stockMap.size === 0 || stockMap.has(idLow))) continue;
    const sourceName =
      origin?.kind === 'archive'
        ? (origin.archive.split('/').pop()?.replace(/#\d+$/, '') ?? origin.archive)
        : (origin?.source ?? 'mod');
    candidates.push({ path, id, sourceName });
  }

  if (candidates.length === 0) {
    if (gen === indexGeneration) {
      setCustomTextures([]);
      setCustomTexIndexing(false);
    }
    return 0;
  }

  setCustomTexIndexing(true);
  const { decodeIwiLevel, parseIwi } = await import('@cod2-web/formats');
  if (gen !== indexGeneration) return -1;

  const built: TextureEntry[] = [];
  const batchSize = 12;

  const processBatch = async (offset: number): Promise<void> => {
    if (gen !== indexGeneration || offset >= candidates.length) return;
    const slice = candidates.slice(offset, offset + batchSize);
    const results = await Promise.all(
      slice.map(async (c): Promise<TextureEntry | null> => {
        try {
          const bytes = await fs.tryRead(c.path);
          if (!bytes || gen !== indexGeneration) return null;
          const img = parseIwi(bytes);
          const mipCount = img.levels[0]?.length ?? 1;
          let thumbMip = 0;
          for (let m = 0; m < mipCount; m++) {
            const lvl = img.levels[0][m];
            thumbMip = m;
            if (Math.max(lvl.width, lvl.height) <= 256) break;
          }
          const lvl = img.levels[0][thumbMip];
          const rgba = decodeIwiLevel(img, thumbMip, 0);
          const cls = classifyTexture(c.id, img.faces === 6, []);
          const isNormal = cls.typeIndex === 1;
          const isSpec = cls.typeIndex === 2;
          const alphaMode: AlphaMode = isNormal || isSpec ? 0 : classifyAlpha(rgba);
          const thumbUrl = renderThumbDataUrl(c.id, rgba, lvl.width, lvl.height, isNormal, isSpec);

          const fmtName = IWI_FORMATS[img.format] ?? `Fmt${img.format}`;
          const typeName = TEXTURE_TYPES[cls.typeIndex] ?? 'Color';
          const themeName = THEMES[cls.themeIndex] ?? '';
          const stock = stockMap.get(c.id.toLowerCase());

          return {
            id: c.id,
            idLower: c.id.toLowerCase(),
            pretty: cls.pretty,
            thumbUrl,
            file: c.path,
            w: img.width,
            h: img.height,
            mips: mipCount,
            fmt: img.format,
            fmtName,
            type: cls.typeIndex,
            typeName,
            theme: cls.themeIndex,
            themeName,
            src: -1,
            sourceName: c.sourceName,
            flags: img.flags,
            alphaMode,
            cube: img.faces === 6,
            matCount: stock?.matCount ?? 0,
            modelCount: stock?.modelCount ?? 0,
            fxCount: stock?.fxCount ?? 0,
            mapCount: stock?.mapCount ?? 0,
            searchBlob:
              `${c.id} ${cls.pretty} ${fmtName} ${typeName} ${themeName} ${c.sourceName} mod custom`.toLowerCase(),
            isCustom: true,
            overridesStock: Boolean(stock),
            stockThumbUrl: stock?.thumbUrl,
          };
        } catch {
          return null;
        }
      }),
    );

    if (gen !== indexGeneration) return;
    for (const item of results) {
      if (item) built.push(item);
    }
    setCustomTextures([...built]);
    if (offset + batchSize < candidates.length) {
      await yieldFrame();
      await processBatch(offset + batchSize);
    }
  };

  await processBatch(0);
  if (gen === indexGeneration) {
    setCustomTextures(built);
    setCustomTexIndexing(false);
    return built.length;
  }
  return -1;
}
