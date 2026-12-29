import { createSignal } from 'solid-js';

/** A menu file the visitor changed or made. It exists only in this browser. */
export interface OwnFile {
  /** The text it started from. */
  readonly base: string;
  readonly text: string;
  /** Made here, not a changed game file. */
  readonly isNew: boolean;
}

export type OwnFiles = ReadonlyMap<string, OwnFile>;

const STORAGE_KEY = 'cod2-studio.menus';
const FOLDER = 'ui_mp/scriptmenus';

export const starterMenu = (name: string) => `#include "ui/menudef.h"

{
	menuDef
	{
		name			"${name}"		// the same as the file
		rect			0 0 640 480
		focuscolor		1 0.8 0.4 1
		onEsc			{ close "${name}"; }

		itemDef
		{
			style			WINDOW_STYLE_FILLED
			rect			170 150 300 150
			backcolor		0 0 0 0.6
			visible			1
			decoration
		}
		itemDef
		{
			type			ITEM_TYPE_TEXT
			text			"My menu"
			rect			170 150 300 30
			textfont		UI_FONT_NORMAL
			textscale		0.4
			textalignx		16
			textaligny		26
			visible			1
			decoration
		}
		itemDef
		{
			name			"yes"
			type			ITEM_TYPE_BUTTON
			text			"1. Yes"
			rect			170 200 300 24
			textfont		UI_FONT_NORMAL
			textscale		0.3
			textalignx		16
			textaligny		18
			visible			1
			action			{ scriptMenuResponse "yes"; close "${name}"; }
		}
		execKey			"1" { scriptMenuResponse "yes"; close "${name}"; }
	}
}
`;

function isOwnFile(value: unknown): value is OwnFile {
  if (typeof value !== 'object' || value === null) return false;
  const { base, text, isNew } = value as Partial<Record<keyof OwnFile, unknown>>;
  return typeof base === 'string' && typeof text === 'string' && typeof isNew === 'boolean';
}

function readStored(): OwnFiles {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (typeof stored !== 'object' || stored === null) return new Map();
    return new Map(Object.entries(stored).filter((e): e is [string, OwnFile] => isOwnFile(e[1])));
  } catch {
    return new Map();
  }
}

/** By path in lower case. */
const [ownFiles, setOwnFiles] = createSignal<OwnFiles>(readStored());
/** False once the browser refuses to store them, when full or in some private windows. */
const [isOwnStored, setIsOwnStored] = createSignal(true);

export { isOwnStored, ownFiles };

export function storeOwnFiles(files: OwnFiles): void {
  setOwnFiles(files);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(files)));
    setIsOwnStored(true);
  } catch {
    setIsOwnStored(false);
  }
}

/** Takes over what another tab stored and gives it, null when there is nothing to take. */
export function syncOwnFiles(e: StorageEvent): OwnFiles | null {
  if (e.key !== STORAGE_KEY || !isOwnStored()) return null;
  const stored = readStored();
  setOwnFiles(stored);
  return stored;
}

/** Keeps a new text of a file, or forgets it when it is the game's text again. */
export function withOwnText(files: OwnFiles, path: string, base: string, text: string): OwnFiles {
  const key = path.toLowerCase();
  const own = files.get(key) ?? { base, isNew: false };
  const next = new Map(files);
  if (!own.isNew && text === own.base) next.delete(key);
  else next.set(key, { ...own, text });
  return next;
}

/** A new script menu with a free name. */
export function withNewMenu(
  files: OwnFiles,
  isTaken: (path: string) => boolean,
): { path: string; name: string; files: OwnFiles } {
  let name = 'my_menu';
  for (let i = 2; isTaken(`${FOLDER}/${name}.menu`); i++) name = `my_menu_${i}`;
  const path = `${FOLDER}/${name}.menu`;
  const text = starterMenu(name);
  return { path, name, files: new Map(files).set(path, { base: text, text, isNew: true }) };
}

/**
 * Puts the line ends of a file back into a text from a text box, which only knows `\n`. Lines that did
 * not change keep theirs, new ones get the one of the line before.
 */
export function keepLineEnds(before: string, value: string): string {
  const parts = before.split(/(\r\n|\r|\n)/);
  const oldLines = parts.filter((_, i) => i % 2 === 0);
  const oldEnds = parts.filter((_, i) => i % 2 === 1);
  const lines = value.split('\n');
  const shared = Math.min(lines.length, oldLines.length);
  let head = 0;
  while (head < shared && lines[head] === oldLines[head]) head++;
  let tail = 0;
  while (tail < shared - head && lines.at(-1 - tail) === oldLines.at(-1 - tail)) tail++;
  const near = oldEnds[Math.max(0, head - 1)] ?? oldEnds[0] ?? '\n';
  const firstKept = lines.length - tail;
  return lines
    .map((line, i) => {
      if (i === lines.length - 1) return line;
      const from = i < head ? i : i >= firstKept ? i + oldLines.length - lines.length : -1;
      return line + (oldEnds[from] ?? near);
    })
    .join('');
}

/** Text as the game stores it, one byte a character. */
export function gameBytes(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(text, (c) => (c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63));
}
