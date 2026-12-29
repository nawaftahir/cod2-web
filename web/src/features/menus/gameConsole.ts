/**
 * What the game prints in its console while it loads a menu file. Follows the 1.3 client step by step:
 * l_script (tokens), l_precomp (macros) and ui_shared_obj (keywords), with the odd things they do.
 */
import { ItemType } from '@cod2-web/ui';

export interface ConsoleLine {
  /** The text without its color code. */
  readonly text: string;
  readonly level: 'error' | 'warning' | 'info';
  /** Null for the lines that are about no place. */
  readonly place: { readonly file: string; readonly line: number } | null;
}

export interface ConsoleReport {
  readonly lines: readonly ConsoleLine[];
  /** The names of the menus the game has after it. */
  readonly loaded: readonly string[];
}

interface Token {
  readonly kind: 'name' | 'number' | 'string' | 'punct';
  /** A string is without its quotes. */
  readonly text: string;
  readonly value: number;
  /** Line ends in front of it. */
  readonly crossed: number;
  readonly spaced: boolean;
}

interface Script {
  readonly path: string;
  readonly text: string;
  /** The length before the comments were taken out. */
  readonly end: number;
  pos: number;
  line: number;
}

interface Define {
  readonly name: string;
  readonly params: string[];
  readonly body: Token[];
}

interface Indent {
  readonly kind: 'if' | 'else';
  readonly script: Script;
  readonly skip: number;
}

const PUNCTUATION =
  /^(?:>>=|<<=|\.\.\.|##|&&|\|\||>=|<=|==|!=|\*=|\/=|%=|\+=|-=|\+\+|--|&=|\|=|\^=|>>|<<|->|::|\.\*|[-*/%+=&|^~!><.,;:?(){}[\]\\#$])/;
const NUMBER = /^(?:0x[0-9a-fA]*|0b[01]*|[0-9.]+)/i;
const ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
  b: '\b',
  f: '\f',
  a: '\x07',
  "'": "'",
  '"': '"',
  '?': '?',
};
const MAX_PARAMS = 128;
const MAX_ITEMS = 256;
const MAX_LIST = 32;
const MAX_COLUMNS = 16;

/** Com_Compress: also cuts a string with // in it. */
export function withoutComments(text: string): string {
  return text.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (c) =>
    c.startsWith('/*') ? '\n'.repeat(c.split('\n').length - 1) : '',
  );
}

function numberValue(text: string): number {
  if (/^0x/i.test(text)) return Number.parseInt(text.slice(2) || '0', 16);
  if (/^0b/i.test(text)) return Number.parseInt(text.slice(2) || '0', 2);
  if (text.includes('.')) return Number.parseFloat(text) || 0;
  return Number.parseInt(text, /^0[0-7]*$/.test(text) ? 8 : 10);
}

const punct = (text: string): Token => ({
  kind: 'punct',
  text,
  value: 0,
  crossed: 0,
  spaced: false,
});
const quoted = (t: Token) => (t.kind === 'string' ? `"${t.text}"` : t.text);
const isPunct = (t: Token, text: string) => t.kind !== 'string' && t.text === text;

type Operator = (a: number, b: number) => number;
/** Weakest first. */
const OPERATORS: readonly Readonly<Record<string, Operator>>[] = [
  { '||': (a, b) => Number(a !== 0 || b !== 0) },
  { '&&': (a, b) => Number(a !== 0 && b !== 0) },
  { '==': (a, b) => Number(a === b), '!=': (a, b) => Number(a !== b) },
  {
    '<': (a, b) => Number(a < b),
    '>': (a, b) => Number(a > b),
    '<=': (a, b) => Number(a <= b),
    '>=': (a, b) => Number(a >= b),
  },
  { '+': (a, b) => a + b, '-': (a, b) => a - b },
  { '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => a % b },
];

/** The precompiler. A read that gives null is one that failed: the file may go on after it. */
class Source {
  readonly lines: ConsoleLine[] = [];
  private readonly stack: Script[] = [];
  /** Tokens to read before the text goes on, the next one last. */
  private readonly waiting: Token[] = [];
  private readonly defines = new Map<string, Define>();
  private readonly indents: Indent[] = [];
  private skip = 0;

  constructor(private readonly read: (path: string) => string | null) {}

  /** False when there is no such file. */
  open(path: string): boolean {
    const text = this.read(path);
    if (text === null) return false;
    if (this.stack.some((s) => s.path.toLowerCase() === path.toLowerCase())) {
      this.fail(`${path} recursively included`);
    } else {
      this.stack.push({ path, text: withoutComments(text), end: text.length, pos: 0, line: 1 });
    }
    return true;
  }

  private get top(): Script {
    return this.stack[this.stack.length - 1];
  }

  print(text: string, level: ConsoleLine['level'], hasPlace = true): void {
    const place = hasPlace ? { file: this.top.path, line: this.top.line } : null;
    this.lines.push({ text: text.trimEnd(), level, place });
  }

  private fail(text: string): null {
    this.print(`Error: file ${this.top.path}, line ${this.top.line}: ${text}`, 'error');
    return null;
  }

  private stop(text: string): false {
    this.fail(text);
    return false;
  }

  private warn(text: string): void {
    this.print(`Warning: file ${this.top.path}, line ${this.top.line}: ${text}`, 'warning');
  }

  /** PC_SourceError */
  menuError(text: string): void {
    this.print(`Menu load error: ${this.top.path}, line ${this.top.line}: ${text}`, 'error');
  }

  private skipSpace(s: Script): void {
    // The game's char is signed: a letter above 127 is white space
    while (s.pos < s.text.length) {
      const c = s.text.charCodeAt(s.pos);
      if (c > 32 && c < 128) return;
      if (c === 10) s.line++;
      s.pos++;
    }
  }

  private readString(s: Script, quote: string): string | null {
    let out = '';
    s.pos++;
    for (;;) {
      const c = s.text[s.pos];
      if (c === undefined) return this.fail('missing trailing quote');
      if (c === '\\') {
        out += this.readEscape(s);
      } else if (c === quote) {
        // The next string goes on with this one
        const { line } = s;
        const after = ++s.pos;
        this.skipSpace(s);
        if (s.text[s.pos] !== quote) {
          s.pos = after;
          s.line = line;
          // An unknown escape puts a zero in the text
          return out.split('\0', 1)[0];
        }
        s.pos++;
      } else if (c === '\n') {
        return this.fail(`newline inside string "${out}`);
      } else {
        out += c;
        s.pos++;
      }
    }
  }

  private readEscape(s: Script): string {
    const c = s.text[s.pos + 1] ?? '';
    s.pos += 2;
    if (Object.hasOwn(ESCAPES, c)) return ESCAPES[c];
    const isHex = c === 'x';
    if (!isHex) s.pos--;
    const digits = (isHex ? /^[0-9a-f]*/i : /^[0-9]*/).exec(s.text.slice(s.pos, s.pos + 64))?.[0];
    if (!digits && !isHex) this.fail('unknown escape char');
    s.pos += digits?.length ?? 0;
    const value = Number.parseInt(digits || '0', isHex ? 16 : 10);
    if (value > 255) this.warn('too large value in escape character');
    return String.fromCharCode(Math.min(255, value));
  }

  /** PS_ReadToken */
  private readText(s: Script): Token | null {
    const { pos, line } = s;
    this.skipSpace(s);
    if (s.pos >= s.text.length) return null;
    const about = { crossed: s.line - line, spaced: s.pos > pos };
    const c = s.text[s.pos];
    if (c === '"' || c === "'") {
      const text = this.readString(s, c);
      if (text === null) return null;
      return c === '"'
        ? { kind: 'string', text, value: 0, ...about }
        : { kind: 'punct', text: `'${text}'`, value: 0, ...about };
    }
    const rest = s.text.slice(s.pos, s.pos + 1024);
    if (/^\.?[0-9]/.test(rest)) {
      const text = NUMBER.exec(rest)?.[0] ?? '';
      s.pos += text.length + (/^(?:lu?|ul?)/i.exec(rest.slice(text.length))?.[0].length ?? 0);
      return { kind: 'number', text, value: numberValue(text), ...about };
    }
    const name = /^[a-z_][a-z0-9_]*/i.exec(rest)?.[0];
    const text = name ?? PUNCTUATION.exec(rest)?.[0];
    if (text === undefined) return this.fail("can't read token");
    s.pos += text.length;
    return { kind: name === undefined ? 'punct' : 'name', text, value: 0, ...about };
  }

  /** PC_ReadSourceToken: a text that can not be read ends its file, the including one goes on. */
  private readRaw(): Token | null {
    for (;;) {
      const known = this.waiting.pop();
      if (known) return known;
      const s = this.top;
      const token = this.readText(s);
      if (token) return token;
      while (s.pos >= s.end && this.indents.at(-1)?.script === s) {
        this.warn('missing #endif');
        this.popIndent();
      }
      if (this.stack.length === 1) return null;
      this.stack.pop();
    }
  }

  private pushIndent(kind: Indent['kind'], isSkipped: boolean): void {
    const skip = Number(isSkipped);
    this.indents.push({ kind, script: this.top, skip });
    this.skip += skip;
  }

  private popIndent(): Indent | null {
    const indent = this.indents.at(-1);
    if (!indent || indent.script !== this.top) return null;
    this.indents.pop();
    this.skip -= indent.skip;
    return indent;
  }

  /** PC_ReadDefineParms */
  private readArguments({ name, params }: Define): Token[][] | null {
    const open = this.readRaw();
    if (!open) return this.fail(`define ${name} missing parms`);
    if (!isPunct(open, '(')) {
      this.waiting.push(open);
      return this.fail(`define ${name} missing parms`);
    }
    const args: Token[][] = [];
    let depth = 0;
    for (;;) {
      if (args.length >= MAX_PARAMS) return this.fail(`define ${name} with too many parms`);
      if (args.length >= params.length) {
        this.warn(`define ${name} has too many parms`);
        return null;
      }
      const arg: Token[] = [];
      args.push(arg);
      let isAfterComma = true;
      for (;;) {
        const t = this.readRaw();
        if (!t) return this.fail(`define ${name} incomplete`);
        if (isPunct(t, ',') && depth <= 0) {
          if (isAfterComma) this.warn("too many comma's");
          break;
        }
        isAfterComma = false;
        if (isPunct(t, '(')) {
          depth++;
          continue;
        }
        // The first ) of an inner pair ends the arguments
        if (isPunct(t, ')') && --depth <= 0) {
          if (!args[params.length - 1]?.length) this.warn('too few define parms');
          return args;
        }
        arg.push(t);
      }
    }
  }

  /** PC_ExpandDefineIntoSource: a macro that is empty counts as a failed read. */
  private expand(define: Define): boolean {
    const args = define.params.length > 0 ? this.readArguments(define) : [];
    if (!args) return false;
    const out: Token[] = [];
    const { body, params } = define;
    for (let i = 0; i < body.length; i++) {
      const t = body[i];
      const param = t.kind === 'name' ? params.indexOf(t.text) : -1;
      if (param >= 0) {
        out.push(...(args[param] ?? []));
      } else if (isPunct(t, '#')) {
        const next = body[i + 1] ? params.indexOf(body[i + 1].text) : -1;
        if (next < 0) {
          this.warn('stringizing operator without define parameter');
          continue;
        }
        i++;
        out.push({ ...punct((args[next] ?? []).map(quoted).join('')), kind: 'string' });
      } else {
        out.push(t);
      }
    }
    for (let i = 0; i + 2 < out.length;) {
      if (!isPunct(out[i + 1], '##')) {
        i++;
        continue;
      }
      const [a, , b] = out.slice(i, i + 3);
      const isName = a.kind === 'name' && (b.kind === 'name' || b.kind === 'number');
      if (!isName && !(a.kind === 'string' && b.kind === 'string')) {
        this.fail(`can't merge ${quoted(a)} with ${quoted(b)}`);
        return false;
      }
      out.splice(i, 3, { ...a, text: a.text + b.text });
    }
    this.waiting.push(...out.toReversed());
    return out.length > 0;
  }

  /** PC_ReadLine: also puts in the macros, so a name that is a macro already can not be read. */
  private readOnLine(): Token | null {
    let crossed = 0;
    for (;;) {
      let t = this.readRaw();
      if (!t) return null;
      if (t.crossed > crossed) {
        this.waiting.push(t);
        return null;
      }
      const define = t.kind === 'name' ? this.defines.get(t.text) : undefined;
      if (define) {
        t = this.expand(define) ? this.readRaw() : null;
        if (!t) return null;
      }
      crossed = 1;
      if (!isPunct(t, '\\')) return t;
    }
  }

  private evaluate(isLine: boolean): number | null {
    if (!isLine) this.readRaw();
    const next = () => (isLine ? this.readOnLine() : this.readRaw());
    const tokens: Token[] = [];
    let depth = 1;
    let t = next();
    if (!t) return this.fail(isLine ? 'no value after #if/#elif' : 'nothing to evaluate');
    for (; t; t = next()) {
      const before = tokens.at(-1)?.text;
      if (t.kind === 'name' && t.text !== 'defined' && before !== 'defined') {
        const define = this.defines.get(t.text);
        if (!define) return this.fail(`can't evaluate ${t.text}, not defined`);
        if (!this.expand(define)) return null;
        continue;
      }
      if (t.kind === 'string') return this.fail(`can't evaluate ${quoted(t)}`);
      if (isPunct(t, '(')) depth++;
      if (isPunct(t, ')')) depth--;
      if (!isLine && depth <= 0) break;
      tokens.push(t);
    }
    let i = 0;
    const value = (): number => {
      const token = tokens[i++];
      if (!token) return Number.NaN;
      if (token.kind === 'number') return token.value;
      if (token.text === '-') return -value();
      if (token.text === '!') return Number(value() === 0);
      if (token.text === 'defined') {
        const hasParens = tokens[i]?.text === '(';
        const name = tokens[hasParens ? i + 1 : i]?.text ?? '';
        i += hasParens ? 3 : 1;
        return Number(this.defines.has(name));
      }
      if (token.text !== '(') return Number.NaN;
      const inner = binary(0);
      return tokens[i++]?.text === ')' ? inner : Number.NaN;
    };
    const binary = (level: number): number => {
      const table = OPERATORS[level];
      if (!table) return value();
      let left = binary(level + 1);
      while (tokens[i] && Object.hasOwn(table, tokens[i].text)) {
        left = table[tokens[i++].text](left, binary(level + 1));
      }
      return left;
    };
    const result = binary(0);
    if (!Number.isFinite(result) || i < tokens.length) {
      return this.fail('syntax error in #if/#elif');
    }
    return result;
  }

  private define(): boolean {
    const name = this.readOnLine();
    if (!name) return this.stop('#define without name');
    if (name.kind !== 'name') {
      this.waiting.push(name);
      return this.stop(`expected name after #define, found ${quoted(name)}`);
    }
    const made: Define = { name: name.text, params: [], body: [] };
    this.defines.set(name.text, made);
    let t = this.readOnLine();
    if (t && !t.spaced && isPunct(t, '(')) {
      t = this.readOnLine();
      while (t && !(made.params.length === 0 && isPunct(t, ')'))) {
        if (t.kind !== 'name') return this.stop('invalid define parameter');
        if (made.params.includes(t.text)) {
          return this.stop('two the same define parameters');
        }
        made.params.push(t.text);
        t = this.readOnLine();
        if (!t) return this.stop('define parameters not terminated');
        if (isPunct(t, ')')) break;
        if (!isPunct(t, ',')) return this.stop('define not terminated');
        t = this.readOnLine();
      }
      if (!t) return this.stop('expected define parameter');
      t = this.readOnLine();
    }
    for (; t; t = this.readOnLine()) {
      if (t.kind === 'name' && t.text === made.name) {
        this.fail('recursive define (removed recursion)');
      } else {
        made.body.push({ ...t, crossed: 0, spaced: false });
      }
    }
    const ends = [made.body[0], made.body.at(-1)];
    if (ends.some((e) => e && isPunct(e, '##'))) {
      return this.stop('define with misplaced ##');
    }
    return true;
  }

  private include(): boolean {
    let t = this.readRaw();
    if (!t || t.crossed > 0) return this.stop('#include without file name');
    let path = t.text;
    if (isPunct(t, '<')) {
      path = '';
      for (t = this.readRaw(); t && t.crossed === 0 && !isPunct(t, '>'); t = this.readRaw()) {
        path += t.text;
      }
      if (t && t.crossed > 0) this.waiting.push(t);
      if (!t || !isPunct(t, '>')) this.warn('#include missing trailing >');
      if (!path) return this.stop('#include without file name between < >');
    } else if (t.kind !== 'string') {
      return this.stop('#include without file name');
    }
    // The game shows the path with \ here
    path = path.replace(/[\\/]+/g, '/');
    return this.open(path) || this.stop(`file ${path.replaceAll('/', '\\')} not found`);
  }

  private directive(): boolean {
    const t = this.readRaw();
    if (!t) return this.stop('found # without name');
    if (t.crossed > 0) {
      this.waiting.push(t);
      return this.stop('found # at end of line');
    }
    const isSkipped = this.skip > 0;
    switch (t.kind === 'name' ? t.text : '') {
      case 'include':
        return isSkipped || this.include();
      case 'define':
        return isSkipped || this.define();
      case 'undef': {
        if (isSkipped) return true;
        const name = this.readOnLine();
        if (!name) return this.stop('undef without name');
        if (name.kind !== 'name') {
          this.waiting.push(name);
          return this.stop(`expected name, found ${quoted(name)}`);
        }
        this.defines.delete(name.text);
        return true;
      }
      case 'ifdef':
      case 'ifndef': {
        const name = this.readOnLine();
        if (!name) return this.stop('#ifdef without name');
        if (name.kind !== 'name') {
          this.waiting.push(name);
          return this.stop(`expected name after #ifdef, found ${quoted(name)}`);
        }
        this.pushIndent('if', this.defines.has(name.text) !== (t.text === 'ifdef'));
        return true;
      }
      case 'if':
      case 'elif': {
        if (t.text === 'elif' && this.popIndent()?.kind !== 'if') {
          return this.stop('misplaced #elif');
        }
        const value = this.evaluate(true);
        if (value === null) return false;
        this.pushIndent('if', Math.trunc(value) === 0);
        return true;
      }
      case 'else': {
        const indent = this.popIndent();
        if (!indent) return this.stop('misplaced #else');
        if (indent.kind === 'else') return this.stop('#else after #else');
        this.pushIndent('else', indent.skip === 0);
        return true;
      }
      case 'endif':
        return this.popIndent() !== null || this.stop('misplaced #endif');
      default:
        return this.stop(`unknown precompiler directive ${quoted(t)}`);
    }
  }

  private dollar(): boolean {
    const t = this.readRaw();
    if (!t) return this.stop('found $ without name');
    if (t.crossed > 0 || (t.text !== 'evalint' && t.text !== 'evalfloat')) {
      this.waiting.push(t);
      const text = t.crossed > 0 ? 'found $ at end of line' : null;
      return this.stop(text ?? `unknown precompiler directive ${quoted(t)}`);
    }
    const result = this.evaluate(false);
    if (result === null) return false;
    const value = t.text === 'evalint' ? Math.trunc(result) : result;
    const text = t.text === 'evalint' ? String(Math.abs(value)) : Math.abs(value).toFixed(2);
    this.waiting.push({ ...punct(text), kind: 'number', value: Math.abs(value) });
    if (value < 0) this.waiting.push(punct('-'));
    return true;
  }

  /** PC_ReadToken */
  next(): Token | null {
    for (;;) {
      let t = this.readRaw();
      if (!t) return null;
      if (t.kind === 'punct' && (t.text[0] === '#' || t.text === '$')) {
        if (!(t.text === '$' ? this.dollar() : this.directive())) return null;
        continue;
      }
      if (t.kind === 'string') {
        // What fails in here is printed but does not end the reading
        const after = this.next();
        if (after?.kind === 'string') t = { ...t, text: t.text + after.text };
        else if (after) this.waiting.push(after);
      }
      if (this.skip > 0) continue;
      const define = t.kind === 'name' ? this.defines.get(t.text) : undefined;
      if (!define) {
        if (t.text === '__LINE__') return { ...t, kind: 'number', value: this.top.line };
        return t;
      }
      if (!this.expand(define)) return null;
    }
  }

  /** PC_Float_Parse and PC_Int_Parse, `isLine` for PC_Int_ParseLine. */
  number(what: 'float' | 'integer', isLine = false): number | null {
    const read = () => (isLine ? this.readOnLine() : this.next());
    let t = read();
    const isNegative = t?.text.startsWith('-') === true;
    if (isNegative) t = read();
    if (!t) return null;
    if (t.kind !== 'number') {
      this.menuError(`expected ${what} but found ${t.text}`);
      return null;
    }
    const value = what === 'integer' ? Math.trunc(t.value) : t.value;
    return isNegative ? -value : value;
  }

  numbers(what: 'float' | 'integer', count: number): boolean {
    for (let i = 0; i < count; i++) if (this.number(what) === null) return false;
    return true;
  }

  /** PC_Script_Parse: the first } ends it. */
  script(): boolean {
    if (this.next()?.text !== '{') return false;
    for (;;) {
      const t = this.next();
      if (!t) return false;
      if (t.text === '}') return true;
    }
  }
}

/**
 * What follows a keyword: `s` a word, `i` an integer, `f` a float, `c` a color, `r` a rect, `S` a script.
 * `B` the blur, `b` a material, `I` an item, `C` columns, `M` / `F` a list of words / of floats, `N` a dvar enum.
 * Checks of the item: `T` settles its type, `D` that has data, `L` it is a list box, `E` an edit field.
 */
const SHARED = {
  name: 's',
  rect: 'r',
  style: 'i',
  visible: 'i',
  border: 'i',
  bordersize: 'f',
  backcolor: 'c',
  forecolor: 'c',
  bordercolor: 'c',
  outlinecolor: 'c',
  background: 'b',
  ownerdraw: 'i',
  ownerdrawflag: 'i',
  cinematic: 's',
  execkey: 'sS',
  execkeyint: 'iS',
};
const MENU_KEYS: Readonly<Record<string, string>> = {
  ...SHARED,
  fullscreen: 'i',
  onopen: 'S',
  onclose: 'S',
  onesc: 'S',
  focuscolor: 'c',
  disablecolor: 'c',
  outofboundsclick: '',
  soundloop: 's',
  itemdef: 'I',
  popup: '',
  fadeclamp: 'f',
  fadecycle: 'i',
  fadeamount: 'f',
  fadeinamount: 'f',
  blurworld: 'B',
  legacysplitscreenscale: '',
};
const ITEM_KEYS: Readonly<Record<string, string>> = {
  ...SHARED,
  text: 's',
  textfile: 's',
  textsavegame: '',
  group: 's',
  origin: 'ii',
  decoration: '',
  notselectable: 'TL',
  noscrollbars: 'TL',
  wrapped: '',
  autowrapped: '',
  horizontalscroll: '',
  type: 'iT',
  elementwidth: 'TLf',
  elementheight: 'TLf',
  feeder: 'f',
  elementtype: 'TDLi',
  columns: 'TDLC',
  align: 'i',
  textalign: 'i',
  textalignx: 'f',
  textaligny: 'f',
  textscale: 'f',
  textstyle: 'i',
  textfont: 'i',
  onfocus: 'S',
  leavefocus: 'S',
  mouseenter: 'S',
  mouseexit: 'S',
  mouseentertext: 'S',
  mouseexittext: 'S',
  action: 'S',
  accept: 'S',
  special: 'f',
  dvar: 'Ts',
  maxchars: 'TDiE',
  maxcharsgotonext: 'TDE',
  maxpaintchars: 'TDiE',
  focussound: 's',
  dvarfloat: 'TDEsfff',
  dvarstrlist: 'TDM',
  dvarfloatlist: 'TDF',
  dvarenumlist: 'TN',
  enabledvar: 'S',
  dvartest: 's',
  disabledvar: 'S',
  showdvar: 'S',
  hidedvar: 'S',
  focusdvar: 'S',
  doubleclick: 'TDLS',
};
const FIELD_TYPES: ReadonlySet<number> = new Set([
  ItemType.Text,
  ItemType.EditField,
  ItemType.NumericField,
  ItemType.Slider,
  ItemType.YesNo,
  ItemType.Bind,
  ItemType.ValidFileField,
  ItemType.DecimalField,
  ItemType.UpperEditField,
]);
const GLOBAL_KEYS: Readonly<Record<string, string>> = {
  font: 'si',
  smallfont: 'si',
  bigfont: 'si',
  boldfont: 'si',
  consolefont: 'si',
  cursor: 's',
  fadeclamp: 'f',
  fadecycle: 'i',
  fadeamount: 'f',
  fadeinamount: 'f',
  shadowx: 'f',
  shadowy: 'f',
  shadowcolor: 'c',
};

/** The type of an item, and the type its data was made for. */
interface ItemState {
  type: number;
  dataType: number;
  hasData: boolean;
}

class MenuLoader {
  readonly loaded: string[] = [];
  private name: string | null = null;
  private items = 0;
  private readonly lostImages = new Set<string>();

  constructor(
    private readonly source: Source,
    private readonly hasMaterial: (name: string) => boolean,
  ) {}

  /** UI_ParseMenuInternal */
  load(): void {
    for (let t = this.source.next(); t && !t.text.startsWith('}'); t = this.source.next()) {
      const key = t.text.toLowerCase();
      if (key === 'assetglobaldef' && !this.readGlobals()) return;
      if (key === 'menudef' && !this.readMenu()) return;
    }
  }

  private readGlobals(): boolean {
    if (this.source.next()?.text !== '{') return false;
    for (;;) {
      const t = this.source.next();
      if (!t) return false;
      if (t.text === '}') return true;
      const key = t.text.toLowerCase();
      if (!this.readValues(key, GLOBAL_KEYS[key] ?? (key.endsWith('sound') ? 's' : ''), null)) {
        return false;
      }
    }
  }

  private readMenu(): boolean {
    this.name = null;
    this.items = 0;
    if (!this.readBlock(MENU_KEYS, 'menu', null)) return false;
    if (this.name === null) {
      this.source.menuError('menu has no name');
      return false;
    }
    this.loaded.push(this.name);
    return true;
  }

  /** Menu_Parse and Item_Parse */
  private readBlock(
    keys: Readonly<Record<string, string>>,
    what: 'menu' | 'menu item',
    item: ItemState | null,
  ): boolean {
    if (!this.source.next()?.text.startsWith('{')) return false;
    for (;;) {
      const t = this.source.next();
      if (!t) {
        this.source.menuError(`end of file inside ${what}`);
        return false;
      }
      if (t.text.startsWith('}')) return true;
      const key = t.text.toLowerCase();
      if (!Object.hasOwn(keys, key)) {
        this.source.menuError(`unknown ${what} keyword ${t.text}`);
      } else if (!this.readValues(key, keys[key], item)) {
        this.source.menuError(`couldn't parse ${what} keyword ${t.text}`);
        return false;
      }
    }
  }

  private readValues(key: string, format: string, item: ItemState | null): boolean {
    return Array.from(format).every((step) => this.readValue(key, step, item));
  }

  private readValue(key: string, step: string, item: ItemState | null): boolean {
    const { source } = this;
    switch (step) {
      case 's': {
        const t = source.next();
        if (key === 'name' && !item && t) this.name = t.text;
        return t !== null;
      }
      case 'b': {
        const t = source.next();
        if (t) this.checkMaterial(t.text.toLowerCase().slice(0, 63));
        return t !== null;
      }
      case 'i': {
        const value = source.number('integer');
        if (item && value !== null && key === 'type') item.type = value;
        if (item && value !== null && key === 'ownerdraw') item.type = ItemType.OwnerDraw;
        return value !== null;
      }
      case 'f':
        return source.numbers('float', 1);
      case 'c':
        return source.numbers('float', 4);
      case 'r':
        if (!source.numbers('float', 4)) return false;
        source.number('integer', true);
        source.number('integer', true);
        return true;
      case 'S':
        return source.script();
      case 'B': {
        const value = source.number('float');
        if (value !== null && value < 0) {
          source.menuError(`blur must be >= 0; ${Number(value.toPrecision(6))} is invalid`);
        }
        return value !== null && value >= 0;
      }
      case 'I':
        // One too many is read as lines of the menu
        if (this.items >= MAX_ITEMS) return true;
        this.items++;
        return this.readBlock(ITEM_KEYS, 'menu item', { type: 0, dataType: 0, hasData: false });
      default:
        return item !== null && this.readTyped(step, item);
    }
  }

  private readTyped(step: string, item: ItemState): boolean {
    const { source } = this;
    switch (step) {
      case 'T':
        this.settleType(item);
        return true;
      case 'D':
        return item.hasData;
      case 'L':
        if (item.dataType === ItemType.ListBox) return true;
        source.print('Menu Error: Expecting type: ITEM_TYPE_LISTBOX', 'error');
        return false;
      case 'E':
        if (FIELD_TYPES.has(item.dataType)) return true;
        source.print(
          'Menu Error: Expecting type: ITEM_TYPE_EDITFIELD, ITEM_TYPE_NUMERICFIELD, ITEM_TYPE_DECIMALFIELD, ITEM_TYPE_VALIDFILEFIELD, ITEM_TYPE_UPREDITFIELD, ITEM_TYPE_YESNO, ITEM_TYPE_BIND, ITEM_TYPE_SLIDER, or ITEM_TYPE_TEXT',
          'error',
        );
        return false;
      case 'C': {
        const count = source.number('integer');
        return count !== null && source.numbers('integer', Math.min(count, MAX_COLUMNS) * 3);
      }
      case 'M':
      case 'F':
        return item.type === ItemType.Multi && this.readList(step === 'F');
      case 'N':
        if (item.type !== ItemType.DvarEnum) return false;
        if (item.hasData) {
          source.menuError('enumDvarList already given');
          return false;
        }
        item.hasData = true;
        return source.next() !== null;
      default:
        return false;
    }
  }

  /** Item_ValidateTypeData */
  private settleType(item: ItemState): void {
    if (item.hasData) {
      if (item.dataType !== item.type) {
        this.source.menuError(
          `Attempting to change type from ${item.dataType} to ${item.type}.\nMove the type definition higher up in the itemDef.`,
        );
      }
      return;
    }
    item.dataType = item.type;
    item.hasData =
      FIELD_TYPES.has(item.type) || item.type === ItemType.ListBox || item.type === ItemType.Multi;
  }

  private readList(isFloat: boolean): boolean {
    if (!this.source.next()?.text.startsWith('{')) return false;
    let count = 0;
    let isValue = false;
    for (;;) {
      const t = this.source.next();
      if (!t) {
        this.source.menuError('end of file inside menu item');
        return false;
      }
      if (t.text.startsWith('}')) return true;
      if (/^[,;]/.test(t.text)) continue;
      if (isFloat && this.source.number('float') === null) return false;
      isValue = !isValue;
      if ((isFloat || !isValue) && ++count >= MAX_LIST) return false;
    }
  }

  /** Material_Register: told once. */
  private checkMaterial(name: string): void {
    if (this.lostImages.has(name) || this.hasMaterial(name)) return;
    this.lostImages.add(name);
    if (!name.startsWith('$')) {
      this.source.print(`ERROR: Couldn't find material '${name}'`, 'error');
    }
    this.source.print(`WARNING: Could not find material '${name}'`, 'warning');
  }
}

/** Loads a menu file like the game does and gives what it prints. `read` gives null for a missing file. */
export function loadLikeGame(
  path: string,
  read: (path: string) => string | null,
  hasMaterial: (name: string) => boolean,
): ConsoleReport {
  const source = new Source(read);
  source.lines.push({ text: `Loading '${path}'...`, level: 'info', place: null });
  if (!source.open(path)) {
    const text = `WARNING: menu file not found: ${path}`;
    return { lines: [...source.lines, { text, level: 'warning', place: null }], loaded: [] };
  }
  const loader = new MenuLoader(source, hasMaterial);
  loader.load();
  return { lines: source.lines, loaded: loader.loaded };
}
