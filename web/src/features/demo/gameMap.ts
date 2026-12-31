import type { GameFileSystem } from '@cod2-web/vfs';

/** `mp_burgundy_fix`, `mp_toujane_fix_v2`: a stock map with small repairs, used in matches. */
const FIXED_MAP = /^(mp_[a-z]+)_fix(?:_v\d+)?$/;

/** The stock map a fixed one was made from, null for any other map. */
export const stockMapOf = (map: string): string | null =>
  FIXED_MAP.exec(map.toLowerCase())?.[1] ?? null;

/**
 * Lets the stock map stand in for its fixed version when the game files do not have that one.
 * Gives the name of the stand-in, null when the map itself is there or nothing fits.
 */
export function useStandIn(fs: GameFileSystem, map: string): string | null {
  const stock = stockMapOf(map);
  if (!stock) return null;
  const target = `maps/mp/${stock}.d3dbsp`;
  const path = `maps/mp/${map}.d3dbsp`;
  if (!fs.origin(target)) return null;
  // Linked before: the same file under both names
  const isLinked = fs.origin(path) === fs.origin(target);
  if (!isLinked && !fs.link(path, target)) return null;
  for (const file of fs.list(`maps/mp/${stock}.`)) {
    fs.link(file.replace(`/${stock}.`, `/${map}.`), file);
  }
  return stock;
}
