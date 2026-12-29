import { ItemType } from '@cod2-web/ui';
import type { AnimSearchTerm } from '../anims/search';
import { menuDvars, menuImages, menuOpens, menuResponses, type MenuSource } from './source';

/** What the search knows about a menu, all in lower case. */
export interface MenuFacts {
  readonly name: string;
  readonly path: string;
  readonly items: number;
  readonly dvars: readonly string[];
  readonly images: readonly string[];
  readonly opens: readonly string[];
  readonly responses: readonly string[];
  readonly texts: readonly string[];
  readonly types: readonly string[];
}

export function typeName(type: number): string {
  return ItemType[type] ?? `Type ${type}`;
}

const known = new WeakMap<MenuSource, MenuFacts>();
const low = (list: readonly string[]) => list.map((s) => s.toLowerCase());

export function describeMenu(menu: MenuSource | null, path: string): MenuFacts {
  const cached = menu && known.get(menu);
  if (cached) return cached;
  const facts: MenuFacts = {
    name: (menu?.def.name ?? path.split('/').pop() ?? path).toLowerCase(),
    path: path.toLowerCase(),
    items: menu?.items.length ?? 0,
    dvars: menu ? low(menuDvars(menu).map((d) => d.name)) : [],
    images: menu ? low(menuImages(menu)) : [],
    opens: menu ? low(menuOpens(menu)) : [],
    responses: menu ? low(menuResponses(menu)) : [],
    texts: menu ? low(menu.def.items.flatMap((i) => i.text ?? [])) : [],
    types: menu ? [...new Set(low(menu.def.items.map((i) => typeName(i.type))))] : [],
  };
  if (menu) known.set(menu, facts);
  return facts;
}

function compare(count: number, { op, num }: AnimSearchTerm): boolean {
  if (op === '>=') return count >= num;
  if (op === '<=') return count <= num;
  if (op === '>') return count > num;
  if (op === '<') return count < num;
  return count === num;
}

function matchesTerm(m: MenuFacts, term: AnimSearchTerm): boolean {
  const { value } = term;
  const has = (list: readonly string[]) => list.some((s) => s.includes(value));
  switch (term.key) {
    case null:
      return m.name.includes(value) || m.path.includes(value);
    case 'file':
      return m.path.includes(value);
    case 'dvar':
      return has(m.dvars);
    case 'image':
      return has(m.images);
    case 'opens':
      return has(m.opens);
    case 'response':
      return has(m.responses);
    case 'text':
      return has(m.texts);
    case 'type':
      return has(m.types);
    case 'items':
      return compare(m.items, term);
    case 'dvars':
      return compare(m.dvars.length, term);
    default:
      return m.name.includes(`${term.key}:${value}`);
  }
}

export function matchesMenu(m: MenuFacts, terms: readonly AnimSearchTerm[]): boolean {
  return terms.every((term) => matchesTerm(m, term) !== term.negate);
}
