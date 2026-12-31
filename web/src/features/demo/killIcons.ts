import { decodeIwiLevel, parseIwi, parseMaterial, parseWeaponFile } from '@cod2-web/formats';
import type { GameFileSystem } from '@cod2-web/vfs';

/** A picture of the kill messages, `wide` is drawn twice as wide as high. */
export interface KillPicture {
  readonly src: string;
  readonly wide: boolean;
  readonly flip: boolean;
}

/** `CG_Obituary` (cg_event_mp.cpp): the pictures of deaths that are not by a weapon. */
const WAYS: Partial<Record<string, string>> = {
  melee: 'killiconmelee',
  headshot: 'killiconheadshot',
  crush: 'killiconcrush',
  falling: 'killiconfalling',
  suicide: 'killiconsuicide',
};
const OTHER = 'killicondied';

/** The image a material shows. */
export async function materialPicture(
  fs: GameFileSystem,
  name: string,
): Promise<HTMLCanvasElement | null> {
  const material = await fs.tryRead(`materials/${name}`);
  if (!material) return null;
  const { textures } = parseMaterial(material);
  const image = (textures.find((t) => t.name === 'colorMap') ?? textures[0])?.image;
  const bytes = image ? await fs.tryRead(`images/${image}.iwi`) : undefined;
  if (!bytes) return null;
  const iwi = parseIwi(bytes);
  const { width, height } = iwi.levels[0][0];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pixels = new Uint8ClampedArray(decodeIwiLevel(iwi, 0, 0));
  canvas.getContext('2d')?.putImageData(new ImageData(pixels, width, height), 0, 0);
  return canvas;
}

async function load(fs: GameFileSystem, way: string): Promise<KillPicture | null> {
  let icon = WAYS[way] ?? '';
  let [wide, flip] = [false, false];
  if (!icon) {
    const text = await fs.tryReadText(`weapons/mp/${way}`);
    const weapon = text ? parseWeaponFile(text) : {};
    icon = weapon.killIcon ?? '';
    wide = icon !== '' && weapon.wideKillIcon === '1';
    flip = icon !== '' && weapon.flipKillIcon === '1';
  }
  const canvas = await materialPicture(fs, icon || OTHER);
  return canvas && { src: canvas.toDataURL(), wide, flip };
}

const loaded = new WeakMap<GameFileSystem, Map<string, Promise<KillPicture | null>>>();

/** The picture of a weapon or another way to die, null when the game files do not have it. */
export function killPicture(fs: GameFileSystem, way: string): Promise<KillPicture | null> {
  const known = loaded.get(fs) ?? new Map<string, Promise<KillPicture | null>>();
  loaded.set(fs, known);
  const picture = known.get(way) ?? load(fs, way).catch(() => null);
  known.set(way, picture);
  return picture;
}
