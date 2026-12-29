import type { ConsoleLine } from './gameConsole';
import { ItemType, MENU_CONSTANTS, WindowBorder, WindowStyle } from '@cod2-web/ui';
import {
  isScriptCommand,
  menuScripts,
  openedMenu,
  parseScript,
  type ItemSource,
  type MenuScript,
  type MenuSource,
  type ParsedFile,
  type SourcePlace,
} from './source';

export interface Finding {
  /** `error`: the game drops a menu. `warning`: something is ignored or never seen. */
  readonly level: 'error' | 'warning';
  readonly text: string;
  readonly place: SourcePlace;
}

const MAX_ITEMS = 256;
const MAX_LIST = 32;
/** PC_Script_Parse and Item_RunScript keep a script in 1024 bytes. */
const MAX_SCRIPT = 1023;

/** Item types with the data of an edit field (Item_ValidateTypeData). */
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
/** Keywords the game only takes for one kind of item: another kind makes it drop the menu. */
const NEEDS_LISTBOX = new Set(
  'notselectable noscrollbars elementwidth elementheight elementtype columns doubleclick'.split(
    ' ',
  ),
);
const NEEDS_FIELD = new Set('maxchars maxcharsgotonext maxpaintchars dvarfloat'.split(' '));
const NEEDS_MULTI = new Set(['dvarstrlist', 'dvarfloatlist']);
/** Keywords after which the type of an item is fixed. */
const FIXES_TYPE = new Set([
  ...NEEDS_LISTBOX,
  ...NEEDS_FIELD,
  ...NEEDS_MULTI,
  'dvar',
  'type',
  'dvarenumlist',
]);
/** Script commands only the single player game has. Its menus are in ui/. */
const SINGLE_PLAYER_COMMANDS = new Set(['savegamehide', 'savegameshow', 'nextlevel']);
/** Commands that take the name of an item or group. */
const ITEM_COMMANDS = new Set(['show', 'hide', 'fadein', 'fadeout', 'setitemcolor', 'setfocus']);
const DVAR_LISTS = new Set(['showdvar', 'hidedvar', 'enabledvar', 'disabledvar', 'focusdvar']);

const itemName = (item: ItemSource) => (item.def.name ? `"${item.def.name}"` : 'This item');

/** Follows Item_ValidateTypeData: which keywords the item's type does not take. */
function checkTypeOrder(item: ItemSource, out: Finding[]): void {
  let type: number = ItemType.Text;
  /** The type the item's data was made for, null while it has none. */
  let data: number | null = null;
  for (const { key, values, place } of item.keys) {
    if (key === 'ownerdraw') type = ItemType.OwnerDraw;
    if (key === 'type' && values[0]) {
      type = values[0].kind === 'number' ? values[0].value : MENU_CONSTANTS[values[0].text];
    }
    if (!FIXES_TYPE.has(key)) continue;
    if (data === null) {
      const hasData = FIELD_TYPES.has(type) || type === ItemType.ListBox || type === ItemType.Multi;
      if (hasData) data = type;
    } else if (key === 'type' && data !== type) {
      out.push({
        level: 'warning',
        text: 'The type comes after a line that already fixed it. Move "type" to the top of the item.',
        place,
      });
    }
    const need = NEEDS_LISTBOX.has(key)
      ? data === ItemType.ListBox
        ? null
        : 'ITEM_TYPE_LISTBOX'
      : NEEDS_FIELD.has(key)
        ? data !== null && FIELD_TYPES.has(data)
          ? null
          : 'an edit field, slider, yes/no, bind or text type'
        : NEEDS_MULTI.has(key)
          ? data !== null && type === ItemType.Multi
            ? null
            : 'ITEM_TYPE_MULTI'
          : key === 'dvarenumlist' && type !== ItemType.DvarEnum
            ? 'ITEM_TYPE_DVARENUM'
            : null;
    if (need) {
      out.push({
        level: 'error',
        text: `"${key}" needs ${need} above it. The game drops this menu and all after it in the file.`,
        place,
      });
      return;
    }
  }
}

function checkItem(item: ItemSource, out: Finding[]): void {
  const { def, keys, place } = item;
  const at = (key: string) => keys.find((k) => k.key === key)?.place ?? place;
  checkTypeOrder(item, out);

  const lists = keys.filter((k) => DVAR_LISTS.has(k.key));
  if (lists.length > 0 && !def.dvarTest && lists.some((l) => l.key !== 'focusdvar')) {
    out.push({
      level: 'warning',
      text: `"${lists[0].key}" does nothing without "dvarTest" in the same item.`,
      place: lists[0].place,
    });
  }
  const listValues = lists.map((l) =>
    l.values
      .map((v) => v.text)
      .filter((v) => v !== ';')
      .join(),
  );
  if (new Set(listValues).size > 1) {
    out.push({
      level: 'warning',
      text: `An item has room for one dvar list: "${lists.at(-1)?.key}" replaces the values of "${lists[0].key}".`,
      place: lists.at(-1)?.place ?? place,
    });
  }
  if ((def.multi?.length ?? 0) >= MAX_LIST) {
    out.push({
      level: 'error',
      text: `A list can have ${MAX_LIST - 1} entries. The game drops this menu and all after it in the file.`,
      place: at('dvarstrlist'),
    });
  }
  if (def.decoration && def.scripts.action) {
    out.push({
      level: 'warning',
      text: `${itemName(item)} is a decoration: it never gets the focus, so its "action" can not run.`,
      place: at('action'),
    });
  }
  if (def.style === WindowStyle.Gradient) {
    out.push({ level: 'warning', text: 'Style 2 (gradient) draws nothing.', place: at('style') });
  }
  if (def.border === WindowBorder.Gradient) {
    out.push({ level: 'warning', text: 'Border 4 (gradient) draws nothing.', place: at('border') });
  }
}

function checkKeys(keys: MenuSource['keys'], out: Finding[]): void {
  const seen = new Set<string>();
  const binds = keys.filter((k) => k.key === 'execkey' || k.key === 'execkeyint').toReversed();
  for (const { key, values, place } of binds) {
    const code = key === 'execkey' ? (values[0]?.text.charCodeAt(0) ?? 0) : (values[0]?.value ?? 0);
    if (seen.has(String(code))) {
      out.push({
        level: 'warning',
        text: 'This key is used again further down. Only the last one runs.',
        place,
      });
    }
    seen.add(String(code));
    if (key === 'execkey' && (values[0]?.text.length ?? 0) > 1) {
      out.push({
        level: 'warning',
        text: `"execKey" only takes the first letter, "${values[0].text[0]}". Use "execKeyInt" for other keys.`,
        place,
      });
    }
    if (code === 205 || code === 206) {
      out.push({
        level: 'warning',
        text: 'The mouse wheel runs no "execKeyInt", unless a list box has the focus.',
        place,
      });
    } else if (code < 1 || code > 255) {
      out.push({ level: 'warning', text: 'Only keys from 1 to 255 can run a script.', place });
    }
  }
}

function matcher(menu: MenuSource): (name: string) => boolean {
  const names = menu.def.items.flatMap((i) => [i.name, i.group ?? '']).filter((n) => n !== '');
  const low = names.map((n) => n.toLowerCase());
  return (name) => {
    const star = name.indexOf('*');
    const want = (star >= 0 ? name.slice(0, star) : name).toLowerCase();
    return low.some((n) => (star >= 0 ? n.startsWith(want) : n === want));
  };
}

/** Each missing name is told once for a menu. */
function checkScript(
  { script, place }: MenuScript,
  hasItem: (name: string) => boolean,
  menuNames: ReadonlySet<string>,
  told: Set<string>,
  out: Finding[],
): void {
  const warn = (text: string, key = '') => {
    if (key && told.has(key)) return;
    if (key) told.add(key);
    out.push({ level: 'warning', text, place });
  };
  if (script.length > MAX_SCRIPT) {
    warn(`This script has ${script.length} characters. The game cuts it after ${MAX_SCRIPT}.`);
  }
  for (const call of parseScript(script)) {
    const { command, args } = call;
    const low = command.toLowerCase();
    if (!isScriptCommand(low) && low !== 'uiscript') {
      if (!SINGLE_PLAYER_COMMANDS.has(low) || /^ui_mp\//i.test(place.file)) {
        warn(
          `"${command}" is not a script command. The game skips it and takes the next word as a UI script.`,
        );
      }
      continue;
    }
    const target = openedMenu(call);
    if (target && !menuNames.has(target.toLowerCase())) {
      warn(`No menu is named "${target}", so "${command}" does nothing.`, `menu ${target}`);
    }
    if (ITEM_COMMANDS.has(low) && args[0] && !hasItem(args[0])) {
      warn(
        `This menu has no item or group named "${args[0]}", so "${command}" does nothing.`,
        `item ${args[0].toLowerCase()}`,
      );
    }
    if (low === 'scriptmenuresponse' && /\s/.test(args[0]?.trim() ?? '')) {
      warn(
        `An answer with a space reaches the server script as "bad". Write "${args[0]}" as one word.`,
      );
    }
  }
}

/** Items without a word on `visible` (off by default) that no script of the menu shows. */
function checkHidden(menu: MenuSource, scripts: readonly MenuScript[], out: Finding[]): void {
  const shown = scripts.flatMap((s) =>
    parseScript(s.script)
      .filter((c) => /^(show|fadein|fadeout)$/i.test(c.command) && c.args[0])
      .map((c) => c.args[0].toLowerCase()),
  );
  for (const item of menu.items) {
    if (item.keys.some((k) => k.key === 'visible')) continue;
    const names = [item.def.name, item.def.group ?? '']
      .filter((n) => n)
      .map((n) => n.toLowerCase());
    const isShown = shown.some((s) =>
      names.some((n) => (s.includes('*') ? n.startsWith(s.slice(0, s.indexOf('*'))) : n === s)),
    );
    if (isShown) continue;
    out.push({
      level: 'warning',
      text: `${itemName(item)} is never drawn: it has no "visible 1" and no script shows it.`,
      place: item.place,
    });
  }
}

export function checkMenu(menu: MenuSource, menuNames: ReadonlySet<string>): Finding[] {
  const out: Finding[] = [];
  if (menu.items.length > MAX_ITEMS) {
    out.push({
      level: 'error',
      text: `A menu holds ${MAX_ITEMS} items. The game reads this one as lines of the menu itself, and its "}" ends the menu.`,
      place: menu.items[MAX_ITEMS].place,
    });
  }
  const blurLine = menu.keys.find((k) => k.key === 'blurworld');
  if (blurLine && menu.def.blurWorld < 0) {
    out.push({
      level: 'error',
      text: '"blurWorld" can not be below 0. The game drops this menu and all after it in the file.',
      place: blurLine.place,
    });
  }
  checkKeys(menu.keys, out);
  for (const item of menu.items) {
    checkItem(item, out);
    checkKeys(item.keys, out);
  }
  const scripts = menuScripts(menu);
  const hasItem = matcher(menu);
  const told = new Set<string>();
  for (const script of scripts) checkScript(script, hasItem, menuNames, told, out);
  checkHidden(menu, scripts, out);
  return out;
}

/** What is wrong with the file itself, for every menu in it. */
export function checkFile(file: ParsedFile): Finding[] {
  const out: Finding[] = [];
  const start: SourcePlace = { file: file.path, line: 1, macro: null };
  if (file.error) {
    out.push({
      level: 'error',
      text: `The game stops reading the file here: ${file.error.text}.`,
      place: file.error.place,
    });
  }
  const printed = file.console.lines.filter((l) => l.level !== 'info');
  const placeOfLine = (l?: ConsoleLine) => (l?.place ? { ...l.place, macro: null } : start);
  const lost = file.menus.filter((m) => !file.console.loaded.includes(m.def.name));
  const lostNames = lost.map((m) => `"${m.def.name}"`).join(', ');
  for (const path of file.missing) {
    const line = printed.find((l) =>
      l.text.endsWith(`file ${path.replaceAll('/', '\\')} not found`),
    );
    out.push({
      level: 'error',
      text: `#include "${path}": there is no such file.${lostNames && ` The game stops there and does not load ${lostNames}.`}`,
      place: placeOfLine(line),
    });
  }
  for (const w of file.warnings) {
    out.push({ level: 'warning', text: `The game skips this: ${w.text}.`, place: w.place });
  }
  if (lost.length > 0 && file.missing.length === 0) {
    out.push({
      level: 'error',
      text: `The game does not load ${lostNames}, its console tells why.`,
      place: placeOfLine(printed.findLast((l) => l.level === 'error')),
    });
  }
  // Lost materials are told with their item
  const reason = printed.find((l) => l.level === 'error' && !l.text.startsWith('ERROR:'));
  if (out.length === 0 && reason) {
    out.push({
      level: 'warning',
      text: 'The game prints an error about this file but loads its menus.',
      place: placeOfLine(reason),
    });
  }
  const script = /^ui_mp\/scriptmenus\/([^/]+)\.menu$/i.exec(file.path);
  const names = file.menus.map((m) => m.def.name.toLowerCase());
  if (script && !file.host && names.length > 0 && !names.includes(script[1].toLowerCase())) {
    out.push({
      level: 'warning',
      text: `A script opens this file with openMenu("${script[1]}"), but no menu in it has that name.`,
      place: file.menus[0].place,
    });
  }
  return out;
}
