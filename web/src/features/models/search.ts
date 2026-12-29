import type { ModelEntry, ModelRefData } from './types';

export interface ParsedModelTerm {
  readonly negated: boolean;
  readonly key: string | null;
  readonly op: '=' | '>=' | '<=' | '>' | '<' | null;
  readonly value: string;
  readonly numValue: number;
}

const KNOWN_KEYS = new Set([
  'cat',
  'category',
  'theme',
  'rig',
  'skinned',
  'tags',
  'tag',
  'coll',
  'collision',
  'mat',
  'material',
  'tex',
  'texture',
  'bone',
  'fx',
  'map',
  'src',
  'source',
]);

const REF_KEYS = new Set(['tag', 'mat', 'material', 'tex', 'texture', 'bone', 'fx', 'map']);

function parseNumOp(raw: string): ParsedModelTerm['op'] {
  if (raw === '=' || raw === '>=' || raw === '<=' || raw === '>' || raw === '<') return raw;
  return null;
}

export function parseModelQuery(raw: string): ParsedModelTerm[] {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  const terms: ParsedModelTerm[] = [];

  for (let tok of tokens) {
    let negated = false;
    if (tok.startsWith('-') && tok.length > 1) {
      negated = true;
      tok = tok.slice(1);
    }

    const numMatch = /^(tris|verts|lods|bones|tags|surfs|size)(>=|<=|>|<|=)(\d+(?:\.\d+)?)$/i.exec(
      tok,
    );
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

export function modelQueryNeedsRefs(terms: readonly ParsedModelTerm[]): boolean {
  for (const t of terms) {
    if (t.key !== null && REF_KEYS.has(t.key)) return true;
  }
  return false;
}

function cmpNum(actual: number, op: ParsedModelTerm['op'], target: number): boolean {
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

export function matchesModelQuery(
  item: ModelEntry,
  terms: readonly ParsedModelTerm[],
  refsById?: Record<string, ModelRefData>,
): boolean {
  const ref = item.customRefs ?? refsById?.[item.id];
  for (const t of terms) {
    let hit = false;
    switch (t.key) {
      case null:
        hit = item.searchBlob.includes(t.value);
        if (!hit && ref) {
          if (ref.mats?.some((m) => m.toLowerCase().includes(t.value))) hit = true;
          else if (ref.texs?.some((tx) => tx.toLowerCase().includes(t.value))) hit = true;
          else if (ref.bones?.some((b) => b.toLowerCase().includes(t.value))) hit = true;
          else if (ref.fxs?.some((f) => f.toLowerCase().includes(t.value))) hit = true;
          else if (ref.maps?.some((m) => m.toLowerCase().includes(t.value))) hit = true;
        }
        break;
      case 'tris':
        hit = cmpNum(item.tris, t.op, t.numValue);
        break;
      case 'verts':
        hit = cmpNum(item.verts, t.op, t.numValue);
        break;
      case 'lods':
        hit = cmpNum(item.lods.length, t.op, t.numValue);
        break;
      case 'bones':
        hit = cmpNum(item.bones, t.op, t.numValue);
        break;
      case 'surfs':
        hit = cmpNum(item.surfs, t.op, t.numValue);
        break;
      case 'size':
        hit = cmpNum(item.maxExtent, t.op, t.numValue);
        break;
      case 'tags':
        if (t.op === '=' && Number.isNaN(t.numValue)) hit = matchBool(item.tags > 0, t.value);
        else hit = cmpNum(item.tags, t.op, t.numValue);
        break;
      case 'cat':
      case 'category':
        hit = item.categoryName.toLowerCase().includes(t.value);
        break;
      case 'theme':
        hit = item.themeName.toLowerCase().includes(t.value);
        break;
      case 'src':
      case 'source':
        hit = item.sourceName.toLowerCase().includes(t.value);
        break;
      case 'rig':
        if (t.value === 'skinned') hit = item.skinned;
        else if (t.value === 'rigid') hit = !item.skinned;
        else if (t.value === 'tags') hit = item.tags > 0;
        else if (t.value === 'coll' || t.value === 'collision') hit = item.coll > 0;
        break;
      case 'skinned':
        hit = matchBool(item.skinned, t.value);
        break;
      case 'coll':
      case 'collision':
        hit = matchBool(item.coll > 0, t.value);
        break;
      case 'tag':
      case 'bone':
        hit = Boolean(ref?.bones?.some((b) => b.toLowerCase().includes(t.value)));
        break;
      case 'mat':
      case 'material':
        hit = Boolean(ref?.mats?.some((m) => m.toLowerCase().includes(t.value)));
        break;
      case 'tex':
      case 'texture':
        hit = Boolean(ref?.texs?.some((tx) => tx.toLowerCase().includes(t.value)));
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
