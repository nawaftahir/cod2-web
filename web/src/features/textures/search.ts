import type { TextureEntry, TextureRefData } from './types';

export interface ParsedTextureTerm {
  readonly negated: boolean;
  readonly key: string | null;
  readonly op: '=' | '>=' | '<=' | '>' | '<' | null;
  readonly value: string;
  readonly numValue: number;
}

const KNOWN_KEYS = new Set([
  'type',
  'theme',
  'fmt',
  'format',
  'alpha',
  'cube',
  'aspect',
  'flags',
  'flag',
  'used',
  'mat',
  'model',
  'fx',
  'map',
  'src',
  'source',
]);

const REF_QUERY_KEYS = new Set(['mat', 'model', 'fx', 'map']);

function parseNumOp(raw: string): ParsedTextureTerm['op'] {
  if (raw === '=' || raw === '>=' || raw === '<=' || raw === '>' || raw === '<') return raw;
  return null;
}

export function parseTextureQuery(raw: string): ParsedTextureTerm[] {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  const terms: ParsedTextureTerm[] = [];

  for (let tok of tokens) {
    let negated = false;
    if (tok.startsWith('-') && tok.length > 1) {
      negated = true;
      tok = tok.slice(1);
    }

    const numMatch = /^(w|h|mips)(>=|<=|>|<|=)(\d+)$/i.exec(tok);
    const op = numMatch ? parseNumOp(numMatch[2]) : null;
    if (numMatch && op) {
      terms.push({
        negated,
        key: numMatch[1].toLowerCase(),
        op,
        value: numMatch[3],
        numValue: Number.parseInt(numMatch[3], 10),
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

export function queryNeedsRefs(terms: readonly ParsedTextureTerm[]): boolean {
  for (const t of terms) {
    if (t.key !== null && REF_QUERY_KEYS.has(t.key)) return true;
  }
  return false;
}

function cmpNum(actual: number, op: ParsedTextureTerm['op'], target: number): boolean {
  switch (op) {
    case '=':
      return actual === target;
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

function matchAlpha(mode: number, val: string): boolean {
  if (val === 'none' || val === 'opaque' || val === 'no' || val === '0' || val === 'false') {
    return mode === 0;
  }
  if (val === 'cutout' || val === 'binary' || val === '1') return mode === 1;
  if (val === 'blend' || val === 'translucent' || val === 'smooth' || val === '2') {
    return mode === 2;
  }
  if (val === 'yes' || val === 'true' || val === 'any') return mode > 0;
  return false;
}

function matchAspect(w: number, h: number, val: string): boolean {
  if (val === 'square' || val === '1:1') return w === h;
  if (val === 'wide' || val === 'landscape') return w > h;
  if (val === 'tall' || val === 'portrait') return h > w;
  return false;
}

function matchFlags(flags: number, val: string): boolean {
  if (val === 'nopicmip') return (flags & 0x01) !== 0;
  if (val === 'nomipmaps' || val === 'nomip') return (flags & 0x02) !== 0;
  if (val === 'cube' || val === 'cubemap') return (flags & 0x04) !== 0;
  return false;
}

export function matchesTextureQuery(
  item: TextureEntry,
  terms: readonly ParsedTextureTerm[],
  refsById?: Record<string, TextureRefData>,
): boolean {
  const ref = refsById?.[item.id];
  for (const t of terms) {
    let hit = false;
    switch (t.key) {
      case null:
        hit = item.searchBlob.includes(t.value);
        if (!hit && ref) {
          if (ref.mats?.some(([m]) => m.toLowerCase().includes(t.value))) hit = true;
          else if (ref.models?.some((m) => m.toLowerCase().includes(t.value))) hit = true;
          else if (ref.fxs?.some((f) => f.toLowerCase().includes(t.value))) hit = true;
          else if (ref.maps?.some((m) => m.toLowerCase().includes(t.value))) hit = true;
        }
        break;
      case 'w':
        hit = cmpNum(item.w, t.op, t.numValue);
        break;
      case 'h':
        hit = cmpNum(item.h, t.op, t.numValue);
        break;
      case 'mips':
        hit = cmpNum(item.mips, t.op, t.numValue);
        break;
      case 'type':
        hit = item.typeName.toLowerCase().includes(t.value);
        break;
      case 'theme':
        hit = item.themeName.toLowerCase().includes(t.value);
        break;
      case 'fmt':
      case 'format':
        hit = item.fmtName.toLowerCase().includes(t.value);
        break;
      case 'src':
      case 'source':
        hit = item.sourceName.toLowerCase().includes(t.value);
        break;
      case 'alpha':
        hit = matchAlpha(item.alphaMode, t.value);
        break;
      case 'cube':
        hit = matchBool(item.cube, t.value);
        break;
      case 'aspect':
        hit = matchAspect(item.w, item.h, t.value);
        break;
      case 'flags':
      case 'flag':
        hit = matchFlags(item.flags, t.value);
        break;
      case 'used':
        if (t.value === 'model' || t.value === 'models') hit = item.modelCount > 0;
        else if (t.value === 'mat' || t.value === 'mats' || t.value === 'material') {
          hit = item.matCount > 0;
        } else if (t.value === 'fx' || t.value === 'fxs' || t.value === 'effect') {
          hit = item.fxCount > 0;
        } else if (t.value === 'map' || t.value === 'maps') hit = item.mapCount > 0;
        else if (t.value === 'unused' || t.value === 'none') {
          hit =
            item.matCount === 0 &&
            item.modelCount === 0 &&
            item.fxCount === 0 &&
            item.mapCount === 0;
        } else {
          hit = item.matCount > 0 || item.modelCount > 0 || item.fxCount > 0 || item.mapCount > 0;
        }
        break;
      case 'mat':
        hit = Boolean(
          ref?.mats?.some(
            ([m, slot]) =>
              m.toLowerCase().includes(t.value) || slot.toLowerCase().includes(t.value),
          ),
        );
        break;
      case 'model':
        hit = Boolean(ref?.models?.some((m) => m.toLowerCase().includes(t.value)));
        break;
      case 'fx':
        hit = Boolean(ref?.fxs?.some((f) => f.toLowerCase().includes(t.value)));
        break;
      case 'map':
        hit = Boolean(ref?.maps?.some((m) => m.toLowerCase().includes(t.value)));
        break;
    }
    if (t.negated ? hit : !hit) return false;
  }
  return true;
}
