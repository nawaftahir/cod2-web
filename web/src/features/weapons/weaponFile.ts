export const WEAPON_IDENT = 'WEAPONFILE';

/** A weapon file cut at every `\`: the ident, then name and value in turn. Joining it gives the same text back. */
export type WeaponFile = readonly string[];

export function parseWeapon(text: string): WeaponFile {
  return text.split('\\');
}

export function weaponText(file: WeaponFile): string {
  return file.join('\\');
}

/** Where a value is: the engine takes the first name that fits and does not look at upper or lower case. */
function valueIndex(file: WeaponFile, name: string): number {
  const low = name.toLowerCase();
  for (let i = 1; i + 1 < file.length; i += 2) {
    if (file[i].toLowerCase() === low) return i + 1;
  }
  return -1;
}

export function hasField(file: WeaponFile, name: string): boolean {
  return valueIndex(file, name) >= 0;
}

export function text(file: WeaponFile, name: string): string {
  return file[valueIndex(file, name)] ?? '';
}

/** Changes one value and nothing else. A `\` can not be stored, it would start the next name. */
export function setField(file: WeaponFile, name: string, value: string): WeaponFile {
  const clean = value.replaceAll('\\', '');
  const at = valueIndex(file, name);
  if (at < 0) {
    if (clean === '') return file;
    // A last name without a value would take the new name as its value
    return file.length % 2 === 0 ? [...file, '', name, clean] : [...file, name, clean];
  }
  return file.with(at, clean);
}

/** Names in the order of the file, each once. */
export function fieldNames(file: WeaponFile): string[] {
  const seen = new Map<string, string>();
  for (let i = 1; i + 1 < file.length; i += 2) {
    const low = file[i].toLowerCase();
    if (!seen.has(low)) seen.set(low, file[i]);
  }
  return [...seen.values()];
}

/** `atoi` */
export function int(file: WeaponFile, name: string): number {
  return Number.parseInt(text(file, name), 10) || 0;
}

/** `atof`, kept as a 32 bit float */
export function float(file: WeaponFile, name: string): number {
  return Math.fround(Number.parseFloat(text(file, name)) || 0);
}

/** Times are written in seconds and kept as whole milliseconds. */
export function ms(file: WeaponFile, name: string): number {
  return Math.trunc((Number.parseFloat(text(file, name)) || 0) * 1000);
}

export function flag(file: WeaponFile, name: string): boolean {
  return int(file, name) !== 0;
}

/** The text as the game stores it, one byte a character. */
export function weaponBytes(file: WeaponFile): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(weaponText(file), (c) => (c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63));
}
