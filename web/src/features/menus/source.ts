import {
  ItemType,
  MenuSourceError,
  WindowStyle,
  parseMenuFile,
  preprocess,
  type ItemDef,
  type MenuDef,
  type Token,
} from '@cod2-web/ui';

import { loadLikeGame, type ConsoleReport } from './gameConsole';

export interface Place {
  readonly file: string;
  readonly line: number;
}

/** A line in the file, and the line in the macro when the text comes from one. */
export interface SourcePlace extends Place {
  readonly macro: Place | null;
}

export interface KeyUse {
  readonly key: string;
  readonly values: readonly Token[];
  readonly place: SourcePlace;
}

export interface ItemSource {
  readonly def: ItemDef;
  readonly place: SourcePlace;
  readonly keys: readonly KeyUse[];
}

export interface MenuSource {
  readonly def: MenuDef;
  readonly place: SourcePlace;
  readonly keys: readonly KeyUse[];
  readonly items: readonly ItemSource[];
  /** The files its lines and macros come from, in lower case. */
  readonly files: ReadonlySet<string>;
}

export interface SourceMessage {
  readonly text: string;
  readonly place: SourcePlace;
}

export interface ParsedFile {
  readonly path: string;
  /** The file that includes this one, when it only works there. The rest is about that file then. */
  readonly host?: string;
  /** Every file read, itself included, in lower case. */
  readonly files: ReadonlySet<string>;
  readonly menus: readonly MenuSource[];
  /** The game stops reading the file here. */
  readonly error: SourceMessage | null;
  /** The game reports these and goes on. */
  readonly warnings: readonly SourceMessage[];
  /** Includes that do not exist. The game stops reading at the first one. */
  readonly missing: readonly string[];
  /** What the game prints when it loads the file. */
  readonly console: ConsoleReport;
}

/** Keywords of the game's menuParseKeywords and itemParseKeywords, in lower case. */
const KEYWORDS = new Set(
  `name fullscreen rect style visible onopen onclose onesc border bordersize backcolor forecolor
  bordercolor focuscolor disablecolor outlinecolor background ownerdraw ownerdrawflag outofboundsclick
  soundloop itemdef cinematic popup fadeclamp fadecycle fadeamount fadeinamount execkey execkeyint
  blurworld legacysplitscreenscale text textfile textsavegame group origin decoration notselectable
  noscrollbars wrapped autowrapped horizontalscroll type elementwidth elementheight feeder elementtype
  columns align textalign textalignx textaligny textscale textstyle textfont onfocus leavefocus
  mouseenter mouseexit mouseentertext mouseexittext action accept special dvar maxchars maxcharsgotonext
  maxpaintchars focussound dvarfloat dvarstrlist dvarfloatlist dvarenumlist enabledvar dvartest
  disabledvar showdvar hidedvar focusdvar doubleclick`.split(/\s+/),
);
/** These take the next word, even one that looks like a keyword. */
const TAKES_WORD = new Set(
  `name text textfile group background dvar dvartest dvarfloat dvarenumlist focussound soundloop
  cinematic execkey`.split(/\s+/),
);

export function placeOf(t: Token): SourcePlace {
  const here = { file: t.file, line: t.line };
  return t.use ? { ...t.use, macro: here } : { ...here, macro: null };
}

/** The index after the block that opens at or after `open`. */
function blockEnd(tokens: readonly Token[], open: number): number {
  let depth = 0;
  for (let i = open; i < tokens.length; i++) {
    if (tokens[i].text === '{' && tokens[i].kind === 'punct') depth++;
    else if (tokens[i].text === '}' && tokens[i].kind === 'punct' && --depth <= 0) return i + 1;
  }
  return tokens.length;
}

/** The keywords inside a `{ ... }` block with what follows each one. */
function readKeys(tokens: readonly Token[], open: number, end: number): KeyUse[] {
  const keys: KeyUse[] = [];
  for (let i = open + 1; i < end - 1;) {
    const start = i;
    const key = tokens[i++].text.toLowerCase();
    if (TAKES_WORD.has(key)) i++;
    while (i < end - 1) {
      const t = tokens[i];
      if (t.kind === 'punct' && t.text === '{') i = blockEnd(tokens, i);
      else if (t.kind === 'name' && KEYWORDS.has(t.text.toLowerCase())) break;
      else i++;
    }
    keys.push({ key, values: tokens.slice(start + 1, i), place: placeOf(tokens[start]) });
  }
  return keys;
}

function messageOf(text: string, tokens: readonly Token[]): SourceMessage {
  const m = /^(.+?):(\d+): ([\s\S]*)$/.exec(text);
  if (!m) return { text, place: { file: '', line: 0, macro: null } };
  const at = { file: m[1], line: Number(m[2]) };
  const token = tokens.find((t) => t.file === at.file && t.line === at.line);
  return { text: m[3], place: token ? placeOf(token) : { ...at, macro: null } };
}

function readMenu(
  tokens: readonly Token[],
  onWarning: (text: string, tokens: readonly Token[]) => void,
): MenuSource {
  const [def] = parseMenuFile([...tokens], { onWarning: (w) => onWarning(w, tokens) }).menus;
  const keys = readKeys(tokens, 1, tokens.length);
  const items = keys
    .filter((k) => k.key === 'itemdef')
    .slice(0, def.items.length)
    .map((k, i) => ({
      def: def.items[i],
      place: k.place,
      keys: readKeys(k.values, 0, k.values.length),
    }));
  const files = new Set(tokens.flatMap((t) => (t.use ? [t.file, t.use.file] : t.file)));
  return {
    def,
    place: placeOf(tokens[0]),
    keys,
    items,
    files: new Set([...files].map((f) => f.toLowerCase())),
  };
}

/**
 * Reads a menu file like the game: menus one after the other until the first top level `}` or the first
 * error, which drops its menu and all after it (UI_ParseMenuInternal, Menu_New).
 */
export async function parseMenuSource(
  path: string,
  readFile: (path: string) => Promise<string | null>,
  hasMaterial: (name: string) => boolean = () => true,
): Promise<ParsedFile> {
  const texts = new Map<string, string>();
  const missing: string[] = [];
  const warnings: SourceMessage[] = [];
  const menus: MenuSource[] = [];
  const read = async (p: string) => {
    const text = await readFile(p);
    if (text === null) missing.push(p);
    else texts.set(p.toLowerCase(), text);
    return text;
  };
  const done = (error: SourceMessage | null): ParsedFile => ({
    path,
    files: new Set([path.toLowerCase(), ...texts.keys()]),
    menus,
    error,
    warnings,
    missing,
    console: loadLikeGame(path, (p) => texts.get(p.toLowerCase()) ?? null, hasMaterial),
  });

  let tokens: Token[];
  try {
    tokens = await preprocess(path, { readFile: read });
  } catch (err) {
    if (err instanceof MenuSourceError) return done(messageOf(err.message, []));
    throw err;
  }
  // The file wraps its menus in one block
  let i = tokens[0]?.text === '{' ? 1 : 0;
  while (i < tokens.length && tokens[i].text !== '}') {
    const key = tokens[i].text.toLowerCase();
    if (key !== 'menudef' && key !== 'assetglobaldef') {
      i++;
      continue;
    }
    const end = blockEnd(tokens, i + 1);
    if (key === 'menudef') {
      const block = tokens.slice(i, end);
      try {
        const menu = readMenu(block, (text, t) => warnings.push(messageOf(text, t)));
        if (!menu.def.name) return done({ text: 'the menu has no name', place: menu.place });
        menus.push(menu);
      } catch (err) {
        if (err instanceof MenuSourceError) return done(messageOf(err.message, block));
        throw err;
      }
    }
    i = end;
  }
  return done(null);
}

export interface ScriptCall {
  readonly command: string;
  readonly args: readonly string[];
}

/** Script commands of the game (commandList) with the words each one takes. */
const COMMANDS: Readonly<Record<string, number>> = {
  fadein: 1,
  fadeout: 1,
  show: 1,
  hide: 1,
  setcolor: 5,
  open: 1,
  openforgametype: 1,
  closeforgametype: 1,
  close: 1,
  ingameopen: 1,
  ingameclose: 1,
  setbackground: 1,
  setitemcolor: 6,
  setfocus: 1,
  setfocusbydvar: 1,
  transition: 11,
  setdvar: 2,
  exec: 1,
  execnow: 1,
  execondvarstringvalue: 3,
  execondvarintvalue: 3,
  execondvarfloatvalue: 3,
  execnowondvarstringvalue: 3,
  execnowondvarintvalue: 3,
  execnowondvarfloatvalue: 3,
  play: 1,
  orbit: 6,
  getautoupdate: 0,
  scriptmenuresponse: 1,
};

export function isScriptCommand(word: string): boolean {
  return Object.hasOwn(COMMANDS, word.toLowerCase());
}

/** The commands of a script. A word that is not a command is `uiScript` for the game, whatever it says. */
export function parseScript(script: string): ScriptCall[] {
  const words = [...script.matchAll(/"([^"]*)"?|(\S+)/g)].map((m) => ({
    text: m[1] ?? m[2],
    isEnd: m[2] === ';',
  }));
  const calls: ScriptCall[] = [];
  for (let i = 0; i < words.length;) {
    const word = words[i++];
    if (word.isEnd) continue;
    const args: string[] = [];
    const count = isScriptCommand(word.text) ? COMMANDS[word.text.toLowerCase()] : Infinity;
    while (args.length < count && i < words.length && !words[i].isEnd) {
      // The words after a uiScript are its own only up to the next command
      if (count === Infinity && isScriptCommand(words[i].text)) break;
      args.push(words[i++].text);
    }
    calls.push({ command: word.text, args });
  }
  return calls;
}

export interface MenuScript {
  /** What starts it: `onOpen`, `action`, `key 113` ... */
  readonly when: string;
  readonly script: string;
  readonly item: ItemSource | null;
  readonly place: SourcePlace;
}

/** Every script of a menu and its items. */
export function menuScripts(menu: MenuSource): MenuScript[] {
  const out: MenuScript[] = [];
  const add = (def: MenuDef | ItemDef, keys: readonly KeyUse[], item: ItemSource | null) => {
    const place = (key: string, n = 0) =>
      keys.filter((k) => k.key.startsWith(key))[n]?.place ?? item?.place ?? menu.place;
    for (const [when, script] of Object.entries(def.scripts)) {
      out.push({ when, script, item, place: place(when.toLowerCase()) });
    }
    def.execKeys.forEach((k, i) =>
      out.push({
        when: `key ${keyLabel(k.key)}`,
        script: k.script,
        item,
        place: place('execkey', i),
      }),
    );
  };
  add(menu.def, menu.keys, null);
  for (const item of menu.items) add(item.def, item.keys, item);
  return out;
}

export function keyLabel(key: number): string {
  return key > 32 && key < 127 ? String.fromCharCode(key) : String(key);
}

export interface DvarUse {
  readonly name: string;
  /** Values the menu compares with, offers or sets. */
  readonly values: readonly string[];
  readonly range: { readonly min: number; readonly max: number } | null;
  readonly uses: readonly { readonly what: string; readonly place: SourcePlace }[];
}

/** The dvars a menu reads, in the order of the file. */
export function menuDvars(menu: MenuSource): DvarUse[] {
  const found = new Map<
    string,
    { name: string; values: Set<string>; range: DvarUse['range']; uses: DvarUse['uses'][number][] }
  >();
  const add = (name: string | null, what: string, place: SourcePlace, values: string[] = []) => {
    if (!name) return null;
    const key = name.toLowerCase();
    let d = found.get(key);
    if (!d) found.set(key, (d = { name, values: new Set(), range: null, uses: [] }));
    d.uses.push({ what, place });
    for (const v of values) d.values.add(v);
    return d;
  };
  const DVAR_ARGS: Record<string, string> = {
    setfocusbydvar: 'chooses the item with the focus',
    execondvarstringvalue: 'decides if a command runs',
    execondvarintvalue: 'decides if a command runs',
    execondvarfloatvalue: 'decides if a command runs',
    execnowondvarstringvalue: 'decides if a command runs',
    execnowondvarintvalue: 'decides if a command runs',
    execnowondvarfloatvalue: 'decides if a command runs',
  };

  for (const { def, place, keys } of menu.items) {
    const at = (key: string) => keys.find((k) => k.key === key)?.place ?? place;
    const isText = def.type === ItemType.Text || def.type === ItemType.Button;
    const isImage = def.style === WindowStyle.DvarShader;
    // Not read: the command a Bind names, and the dvar of a text that has its own words
    const isRead = def.type !== ItemType.Bind && (!isText || isImage || def.text === null);
    const what = isImage ? 'the image shown' : isText ? 'the text shown' : 'the value shown';
    const shown = add(isRead ? def.dvar : null, what, at(def.dvarFloat ? 'dvarfloat' : 'dvar'), [
      ...(def.multi ?? []).map((m) => String(m.value)),
      ...(def.type === ItemType.YesNo ? ['0', '1'] : []),
    ]);
    if (shown && def.dvarFloat) shown.range = { min: def.dvarFloat.min, max: def.dvarFloat.max };
    for (const [key, list, does] of [
      ['showdvar', def.showDvar, 'shows an item'],
      ['hidedvar', def.hideDvar, 'hides an item'],
      ['enabledvar', def.enableDvar, 'enables an item'],
      ['disabledvar', def.disableDvar, 'disables an item'],
    ] as const) {
      if (list) add(def.dvarTest, does, at(key), list);
    }
  }
  for (const { script, place } of menuScripts(menu)) {
    for (const { command, args } of parseScript(script)) {
      const low = command.toLowerCase();
      if (DVAR_ARGS[low]) add(args[0], DVAR_ARGS[low], place, args.length > 1 ? [args[1]] : []);
      else if (!isScriptCommand(low) && /^(open|close)menuondvar(not)?$/i.test(args[0] ?? '')) {
        add(args[1] ?? null, 'decides if a menu opens or closes', place, args[2] ? [args[2]] : []);
      } else if (low === 'setdvar' && args[1] !== undefined) {
        found.get(args[0].toLowerCase())?.values.add(args[1]);
      }
    }
  }
  return [...found.values()].map((d) => ({ ...d, values: [...d.values] }));
}

/** Materials a menu names, without the ones it takes from a dvar. */
export function menuImages(menu: MenuSource): string[] {
  const names = [menu.def, ...menu.def.items]
    .filter((w) => w.background && w.style !== WindowStyle.DvarShader)
    .map((w) => w.background ?? '');
  for (const { script } of menuScripts(menu)) {
    for (const { command, args } of parseScript(script)) {
      if (command.toLowerCase() === 'setbackground' && args[0]) names.push(args[0]);
    }
  }
  return [...new Map(names.map((n) => [n.toLowerCase(), n])).values()];
}

/** Menus the scripts of a menu open. */
export function menuOpens(menu: MenuSource): string[] {
  const names = new Map<string, string>();
  for (const { script } of menuScripts(menu)) {
    for (const call of parseScript(script)) {
      const name = openedMenu(call);
      if (name) names.set(name.toLowerCase(), name);
    }
  }
  return [...names.values()];
}

/** The menu a command opens, null for the other commands. */
export function openedMenu({ command, args }: ScriptCall): string | null {
  const low = command.toLowerCase();
  if (low === 'open' || low === 'ingameopen') return args[0] ?? null;
  if (!isScriptCommand(low) && /^openmenuondvar(not)?$/i.test(args[0] ?? '')) {
    return args[3] ?? null;
  }
  return null;
}

/** The answers a menu can send to the server script, `menuresponse`. */
export function menuResponses(menu: MenuSource): string[] {
  const out = new Set<string>();
  for (const { script } of menuScripts(menu)) {
    for (const { command, args } of parseScript(script)) {
      if (command.toLowerCase() === 'scriptmenuresponse' && args[0]) out.add(args[0]);
      const sent = /^openscriptmenu\s+\S+\s+(\S+)/i.exec(
        /^exec(now)?$/i.test(command) ? (args[0] ?? '') : '',
      );
      if (sent) out.add(sent[1]);
    }
  }
  return [...out];
}

/** What `uiScript` can be followed by: UI_RunMenuScript of the 1.3 client. */
const UI_SCRIPTS: ReadonlySet<string> = new Set(
  'addfavorite addplayerprofiles clearerror closeingame closejoin closemenuondvar closemenuondvarnot controls createfavorite createplayerprofile deletefavorite deleteplayerprofile getcdkey getlanguage joinserver leave loadarenas loadcontrols loadgameinfo loadmods loadmovies loadplayerprofile muteplayer nextskirmish openmenuondvar openmenuondvarnot playmovie quit refreshfilter refreshservers resetdefaults runmod savecontrols selectactiveplayerprofile serversort serverstatus setpbclstatus skirmishstart sortplayerprofiles startserver startsingleplayer stoprefresh update updatefilter updatelanguage verifycdkey verifylanguage votegame votekick votemap votetempban votetypemap'.split(
    ' ',
  ),
);

export const isUiScript = (name: string) => UI_SCRIPTS.has(name.toLowerCase());

/**
 * A file that other files include can need the macros of those: then it is shown as it is in one of them, with
 * the menus that come from it, else the first menu that has lines of it.
 */
export function inHost(file: ParsedFile, all: readonly ParsedFile[]): ParsedFile {
  if (file.menus.length > 0 && !file.error && file.warnings.length === 0) return file;
  const key = file.path.toLowerCase();
  let best: ParsedFile | null = null;
  for (const host of all) {
    if (host === file || !host.files.has(key)) continue;
    const using = host.menus.filter((m) => m.files.has(key));
    const own = using.filter((m) => m.place.file.toLowerCase() === key);
    if (own.length > 0) return { ...host, path: file.path, host: host.path, menus: own };
    if (using.length > 0) {
      best ??= { ...host, path: file.path, host: host.path, menus: using.slice(0, 1) };
    }
  }
  return best ?? file;
}
