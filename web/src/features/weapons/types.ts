import type { WeaponFile } from './weaponFile';

export type WeaponMode = 'mp' | 'sp';

export interface Weapon {
  /** `mp/kar98k_mp`, as in the address. */
  readonly id: string;
  readonly name: string;
  readonly mode: WeaponMode;
  readonly path: string;
  /** Name in the game, in English, or the file name. */
  readonly label: string;
  readonly teams: readonly string[];
  readonly sourceName: string;
  readonly isCustom: boolean;
  readonly file: WeaponFile;
  /** Set when the file could not be read. */
  readonly error: string | null;
}
