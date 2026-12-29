import { EFX_ELEMENT_TYPES } from '../../lib/taxonomy';
import type { EffectEntry } from './types';

export interface ParsedEffectTerm {
  readonly negated: boolean;
  readonly key: string | null;
  readonly op: '=' | '>=' | '<=' | '>' | '<' | null;
  readonly value: string;
  readonly numValue: number;
}

const KNOWN_KEYS = new Set([
  'type',
  'el',
  'element',
  'cat',
  'category',
  'theme',
  'mat',
  'material',
  'tex',
  'texture',
  'model',
  'xmodel',
  'map',
  'child',
  'parent',
  'loop',
  'looping',
  'mod',
  'mods',
  'src',
  'source',
]);

const ELEMENT_TYPE_ALIASES: Record<string, number> = {
  particle: 0,
  sprite: 0,
  line: 1,
  tail: 2,
  trail: 2,
  cylinder: 3,
  emitter: 4,
  decal: 5,
  mark: 5,
  orientedparticle: 6,
  oriented: 6,
  fxrunner: 7,
  runner: 7,
  light: 8,
  dlight: 8,
  camerashake: 9,
  shake: 9,
  flash: 10,
  cloud: 11,
};

function parseNumOp(raw: string): ParsedEffectTerm['op'] {
  if (raw === '=' || raw === '>=' || raw === '<=' || raw === '>' || raw === '<') return raw;
  return null;
}

export function parseEffectQuery(raw: string): ParsedEffectTerm[] {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  const terms: ParsedEffectTerm[] = [];

  for (let tok of tokens) {
    let negated = false;
    if (tok.startsWith('-') && tok.length > 1) {
      negated = true;
      tok = tok.slice(1);
    }

    const numMatch = /^(els|elements|dur|duration)(>=|<=|>|<|=)(\d+(?:\.\d+)?)$/i.exec(tok);
    const op = numMatch ? parseNumOp(numMatch[2]) : null;
    if (numMatch && op) {
      terms.push({
        negated,
        key: numMatch[1].toLowerCase(),
        op,
        value: numMatch[3],
        numValue: Number.parseFloat(numMatch[3]),
      });
      continue;
    }

    const colonIdx = tok.indexOf(':');
    if (colonIdx > 0 && colonIdx < tok.length - 1) {
      const key = tok.slice(0, colonIdx).toLowerCase();
      const value = tok.slice(colonIdx + 1).toLowerCase();
      if (KNOWN_KEYS.has(key)) {
        terms.push({ negated, key, op: '=', value, numValue: Number.NaN });
        continue;
      }
    }

    terms.push({
      negated,
      key: null,
      op: null,
      value: tok.toLowerCase(),
      numValue: Number.NaN,
    });
  }
  return terms;
}

function cmpNum(actual: number, op: ParsedEffectTerm['op'], target: number): boolean {
  switch (op) {
    case '=':
      return Math.abs(actual - target) < 0.05;
    case '>=':
      return actual >= target;
    case '<=':
      return actual <= target;
    case '>':
      return actual > target;
    case '<':
      return actual < target;
    default:
      return false;
  }
}

function matchBool(actual: boolean, val: string): boolean {
  if (val === '1' || val === 'yes' || val === 'true') return actual;
  if (val === '0' || val === 'no' || val === 'false') return !actual;
  return false;
}

function matchesElementType(elMask: number, val: string): boolean {
  const exactBit = ELEMENT_TYPE_ALIASES[val];
  if (exactBit !== undefined) {
    return (elMask & (1 << exactBit)) !== 0;
  }
  for (let i = 0; i < EFX_ELEMENT_TYPES.length; i++) {
    if ((elMask & (1 << i)) !== 0 && EFX_ELEMENT_TYPES[i].toLowerCase().includes(val)) {
      return true;
    }
  }
  return false;
}

export function matchesEffectQuery(item: EffectEntry, terms: readonly ParsedEffectTerm[]): boolean {
  for (const t of terms) {
    let hit = false;
    switch (t.key) {
      case null:
        hit =
          item.searchBlob.includes(t.value) ||
          item.mats.some((m) => m.includes(t.value)) ||
          item.texs.some((tx) => tx.includes(t.value)) ||
          item.models.some((md) => md.includes(t.value)) ||
          item.children.some((c) => c.includes(t.value)) ||
          item.maps.some((mp) => mp.includes(t.value));
        break;
      case 'type':
      case 'el':
      case 'element':
        hit = matchesElementType(item.elMask, t.value);
        break;
      case 'cat':
      case 'category':
        hit = item.categoryName.toLowerCase().includes(t.value);
        break;
      case 'theme':
        hit = item.themeName.toLowerCase().includes(t.value);
        break;
      case 'mat':
      case 'material':
        hit = item.mats.some((m) => m.includes(t.value));
        break;
      case 'tex':
      case 'texture':
        hit = item.texs.some((tx) => tx.includes(t.value));
        break;
      case 'model':
      case 'xmodel':
        hit = item.models.some((m) => m.includes(t.value));
        break;
      case 'map':
        hit = item.maps.some((m) => m.includes(t.value));
        break;
      case 'child':
        hit = item.children.some((c) => c.includes(t.value));
        break;
      case 'parent':
        hit = item.parents.some((p) => p.includes(t.value));
        break;
      case 'loop':
      case 'looping':
        hit = matchBool(item.looping, t.value);
        break;
      case 'mod':
      case 'mods':
        hit = matchBool(Boolean(item.isCustom), t.value);
        break;
      case 'src':
      case 'source':
        hit = item.sourceName.toLowerCase().includes(t.value);
        break;
      case 'els':
      case 'elements':
        hit = cmpNum(item.elCount, t.op, t.numValue);
        break;
      case 'dur':
      case 'duration':
        hit = cmpNum(item.durMs, t.op, t.numValue);
        break;
    }
    if (t.negated ? hit : !hit) return false;
  }
  return true;
}
