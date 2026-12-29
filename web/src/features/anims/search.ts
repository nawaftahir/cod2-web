import type { XAnimIndexEntry } from '../models/types';

export interface AnimSearchTerm {
  readonly negate: boolean;
  readonly key: string | null;
  readonly op: '=' | '>=' | '<=' | '>' | '<';
  readonly value: string;
  readonly num: number;
}

function parseOp(raw: string): AnimSearchTerm['op'] {
  if (raw === '>=' || raw === '<=' || raw === '>' || raw === '<') return raw;
  return '=';
}

const KEY_RE = /^([a-z]+)(>=|<=|>|<|:|=)(.*)$/i;

export function parseAnimQuery(raw: string): AnimSearchTerm[] {
  const tokens: string[] = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      inQuote = !inQuote;
    } else if (!inQuote && /\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);

  const terms: AnimSearchTerm[] = [];
  for (let tok of tokens) {
    let negate = false;
    if (tok.startsWith('-') && tok.length > 1) {
      negate = true;
      tok = tok.slice(1);
    }
    const m = KEY_RE.exec(tok);
    if (m) {
      const key = m[1].toLowerCase();
      const op = parseOp(m[2]);
      const value = m[3].toLowerCase();
      const num = Number.parseFloat(value);
      terms.push({ negate, key, op, value, num });
    } else {
      terms.push({ negate, key: null, op: '=', value: tok.toLowerCase(), num: Number.NaN });
    }
  }
  return terms;
}

export function cmpNum(actual: number, op: AnimSearchTerm['op'], target: number): boolean {
  if (!Number.isFinite(target)) return false;
  switch (op) {
    case '>=':
      return actual >= target;
    case '<=':
      return actual <= target;
    case '>':
      return actual > target;
    case '<':
      return actual < target;
    default:
      return Math.abs(actual - target) < 1e-4;
  }
}

export function parseBool(v: string): boolean | null {
  if (v === '1' || v === 'yes' || v === 'true' || v === 'y') return true;
  if (v === '0' || v === 'no' || v === 'false' || v === 'n') return false;
  return null;
}

function matchesTerm(item: XAnimIndexEntry, term: AnimSearchTerm): boolean {
  if (term.key === null) {
    if (item.id.toLowerCase().includes(term.value)) return true;
    return item.noteNamesLower.some((n) => n.includes(term.value));
  }

  switch (term.key) {
    case 'note':
    case 'notetrack':
      return item.noteNamesLower.some((n) => n.includes(term.value));
    case 'notes': {
      const b = parseBool(term.value);
      if (b !== null) return item.notes.length > 0 === b;
      return cmpNum(item.notes.length, term.op, term.num);
    }
    case 'bone':
    case 'tag':
      for (const b of item.boneSet) {
        if (b.includes(term.value)) return true;
      }
      return false;
    case 'bones':
      return cmpNum(item.boneCount, term.op, term.num);
    case 'frames':
    case 'f':
      return cmpNum(item.frames, term.op, term.num);
    case 'fps':
      return cmpNum(item.fps, term.op, term.num);
    case 'dur':
    case 'len':
    case 'length':
      return cmpNum(item.duration, term.op, term.num);
    case 'loop':
    case 'looping': {
      const b = parseBool(term.value);
      return b !== null && item.looping === b;
    }
    case 'delta':
    case 'root': {
      const b = parseBool(term.value);
      return b !== null && item.delta === b;
    }
    case 'mod':
    case 'mods':
    case 'custom': {
      const b = parseBool(term.value);
      return b !== null && Boolean(item.isCustom) === b;
    }
    default:
      return item.id.toLowerCase().includes(`${term.key}:${term.value}`);
  }
}

export function matchesAnimQuery(item: XAnimIndexEntry, terms: readonly AnimSearchTerm[]): boolean {
  for (const term of terms) {
    const ok = matchesTerm(item, term);
    if (term.negate ? ok : !ok) return false;
  }
  return true;
}
