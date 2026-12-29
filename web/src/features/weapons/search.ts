import { cmpNum, parseAnimQuery, type AnimSearchTerm } from '../anims/search';
import { statById, weaponClass, weaponType } from './stats';
import type { Weapon } from './types';
import { text } from './weaponFile';

function matchesTerm(weapon: Weapon, term: AnimSearchTerm): boolean {
  const { key, value } = term;
  if (key === null) {
    return `${weapon.id} ${weapon.label}`.toLowerCase().includes(value);
  }
  if (key === 'class') return weaponClass(weapon.file).includes(value);
  if (key === 'type') return weaponType(weapon.file).includes(value);
  if (key === 'team') return weapon.teams.some((t) => t.includes(value));

  const stat = statById.get(key);
  if (stat && Number.isFinite(term.num)) {
    const actual = stat.value(weapon.file, weapon.mode);
    if (actual === null) return false;
    // Times are searched in seconds, as they are shown
    return cmpNum(stat.unit === 'time' ? actual / 1000 : actual, term.op, term.num);
  }
  // Any other word is a field of the file
  const own = text(weapon.file, key).toLowerCase();
  if (term.op === '=' && !Number.isFinite(term.num)) return own.includes(value) && own !== '';
  return cmpNum(Number.parseFloat(own), term.op, term.num);
}

export function matchesWeapon(weapon: Weapon, query: string): boolean {
  return parseAnimQuery(query).every((term) => matchesTerm(weapon, term) !== term.negate);
}
