import { describe, expect, it } from 'vitest';
import { parseAnimQuery } from '../src/features/anims/search';
import { checkFile, checkMenu } from '../src/features/menus/checks';
import {
  gameBytes,
  keepLineEnds,
  withNewMenu,
  withOwnText,
  type OwnFiles,
} from '../src/features/menus/ownMenus';
import { menuScriptLines, scriptMenuName } from '../src/features/menus/scriptLines';
import { describeMenu, matchesMenu } from '../src/features/menus/search';
import {
  inHost,
  menuDvars,
  menuImages,
  menuOpens,
  menuResponses,
  parseMenuSource,
  parseScript,
} from '../src/features/menus/source';
import { gameKey } from '../src/features/menus/stageControl';

const PATH = 'ui_mp/scriptmenus/test.menu';

/** Parses a menu made of these lines, with other files next to it. */
function parse(lines: string, others: Record<string, string> = {}) {
  const files: Record<string, string> = {
    [PATH]: `{\nmenuDef {\nname "test"\n${lines}\n}\n}`,
    ...others,
  };
  return parseMenuSource(PATH, (path) => Promise.resolve(files[path.toLowerCase()] ?? null));
}

async function findings(lines: string, menus: readonly string[] = ['test']) {
  const file = await parse(lines);
  expect(file.error).toBeNull();
  return checkMenu(file.menus[0], new Set(menus)).map((f) => `${f.place.line} ${f.text}`);
}

describe('menu source', () => {
  it('keeps the place of a line behind includes and macros', async () => {
    const file = await parse(
      '#include "ui_mp/row.h"\nROW("a")\nitemDef { name "b" visible 1 dvar "x" }',
      { 'ui_mp/row.h': '\n#define ROW(t) itemDef { name t visible 1 }' },
    );
    expect(file.error).toBeNull();
    const [a, b] = file.menus[0].items;
    expect([a.def.name, b.def.name]).toEqual(['a', 'b']);
    expect(a.place).toMatchObject({ file: PATH, line: 5, macro: { file: 'ui_mp/row.h', line: 2 } });
    expect(b.place).toMatchObject({ file: PATH, line: 6, macro: null });
    expect([...file.files]).toContain('ui_mp/row.h');
  });

  it('tells the file and line of an error and of a missing include', async () => {
    const broken = await parse('itemDef { rect 1 2 }');
    expect(broken.error?.place).toMatchObject({ file: PATH, line: 4 });
    expect(broken.menus).toEqual([]);
    const lost = await parse('#include "ui_mp/none.h"');
    expect(lost.missing).toEqual(['ui_mp/none.h']);
    expect(checkFile(lost).some((f) => f.text.includes('ui_mp/none.h'))).toBe(true);
  });

  it('splits scripts into commands the way the game reads them', () => {
    expect(parseScript('play "mouse click" ; open a ; close b')).toEqual([
      { command: 'play', args: ['mouse click'] },
      { command: 'open', args: ['a'] },
      { command: 'close', args: ['b'] },
    ]);
    // Stock menus leave out the ; after a uiScript
    expect(parseScript('uiScript loadControls setdvar x 1')).toEqual([
      { command: 'uiScript', args: ['loadControls'] },
      { command: 'setdvar', args: ['x', '1'] },
    ]);
  });

  it('finds the dvars, images, menus and answers', async () => {
    const file = await parse(`
      itemDef { visible 1 dvarTest "ui_on" showDvar { "1" ; "2" } style 3 background "pic" }
      itemDef { visible 1 dvar "ui_text" }
      itemDef { visible 1 type 1 text "Label" dvar "not_read" }
      itemDef { visible 1 type 10 text "Speed" dvarFloat "sens" 5 1 30 }
      itemDef { visible 1 type 14 text "Jump" dvar "+gostand" action { open "next"; scriptMenuResponse "yes"; } }`);
    const [menu] = file.menus;
    const dvars = menuDvars(menu);
    expect(dvars.map((d) => d.name).toSorted()).toEqual(['sens', 'ui_on', 'ui_text']);
    expect(dvars.find((d) => d.name === 'ui_on')?.values).toEqual(['1', '2']);
    expect(dvars.find((d) => d.name === 'sens')?.range).toEqual({ min: 1, max: 30 });
    expect(menuImages(menu)).toEqual(['pic']);
    expect(menuOpens(menu)).toEqual(['next']);
    expect(menuResponses(menu)).toEqual(['yes']);
  });
});

describe('menu checks', () => {
  it('is silent on a menu that works', async () => {
    const own = withNewMenu(new Map(), () => false);
    const text = own.files.get(own.path)?.text ?? '';
    const file = await parseMenuSource(own.path, (p) =>
      Promise.resolve(
        p === own.path
          ? text
          : '#define WINDOW_STYLE_FILLED 1\n#define ITEM_TYPE_TEXT 0\n#define ITEM_TYPE_BUTTON 1\n#define UI_FONT_NORMAL 1\n',
      ),
    );
    expect(checkFile(file)).toEqual([]);
    expect(checkMenu(file.menus[0], new Set([own.name]))).toEqual([]);
  });

  it('finds what the game ignores, with the line', async () => {
    expect(await findings('itemDef { name "a" }')).toEqual([
      '4 "a" is never drawn: it has no "visible 1" and no script shows it.',
    ]);
    expect(await findings('itemDef { name "a" }\nonOpen { show a }')).toEqual([]);
    expect((await findings('onOpen { show none }'))[0]).toContain('4 This menu has no item');
    expect((await findings('onOpen { open none }'))[0]).toContain('No menu is named "none"');
    expect((await findings('itemDef { visible 1 showDvar { "1" } }'))[0]).toContain('dvarTest');
    expect((await findings('execKey "ab" { close test }'))[0]).toContain('first letter');
    expect((await findings('execKeyInt 205 { close test }'))[0]).toContain('mouse wheel');
    expect((await findings('execKey "1" { close test }\nexecKey "1" { close test }'))[0]).toMatch(
      /^4 This key is used again/,
    );
    expect((await findings('onOpen { scriptMenuResponse "a b" }'))[0]).toContain('"bad"');
    expect((await findings('itemDef { visible 1 decoration action { close test } }'))[0]).toContain(
      'never gets the focus',
    );
  });
});

describe('menu search', () => {
  it('matches names, dvars and counts', async () => {
    const file = await parse('itemDef { visible 1 dvar "ui_motd" }');
    const facts = describeMenu(file.menus[0], PATH);
    const matches = (q: string) => matchesMenu(facts, parseAnimQuery(q));
    expect(matches('test')).toBe(true);
    expect(matches('dvar:motd items>=1')).toBe(true);
    expect(matches('items>=2')).toBe(false);
    expect(matches('-file:scriptmenus')).toBe(false);
  });
});

describe('console of the game', () => {
  const printed = async (lines: string, others: Record<string, string> = {}) => {
    const { console: report } = await parse(lines, others);
    return { loaded: report.loaded, lines: report.lines.slice(1).map((l) => l.text) };
  };

  it('is quiet about a good file', async () => {
    const good = await parse('rect 0 0 640 480 4 4\nitemDef { name "a" type 1 }');
    expect(good.console.lines.map((l) => l.text)).toEqual([`Loading '${PATH}'...`]);
    expect(good.console.loaded).toEqual(['test']);
  });

  it('names a bad value and the keyword it was for', async () => {
    const { lines, loaded } = await printed('style WIDE');
    expect(lines).toEqual([
      `Menu load error: ${PATH}, line 4: expected integer but found WIDE`,
      `Menu load error: ${PATH}, line 4: couldn't parse menu keyword style`,
    ]);
    expect(loaded).toEqual([]);
  });

  it('goes on after an unknown keyword', async () => {
    const { lines, loaded } = await printed('bananas');
    expect(lines).toEqual([`Menu load error: ${PATH}, line 4: unknown menu keyword bananas`]);
    expect(loaded).toEqual(['test']);
  });

  it('reads nothing after a missing include', async () => {
    const { lines, loaded } = await printed('visible 1\n#include "ui_mp/none.h"');
    expect(lines[0]).toBe(`Error: file ${PATH}, line 5: file ui_mp\\none.h not found`);
    expect(loaded).toEqual([]);
  });

  it('goes on after a failure right behind a string', async () => {
    const { lines, loaded } = await printed('#include "ui_mp/none.h"\nvisible 1');
    expect(lines).toHaveLength(1);
    expect(loaded).toEqual(['test']);
  });

  it('cuts a string at // like the game', async () => {
    const { lines } = await printed('itemDef { text "http://x" }');
    expect(lines[0]).toContain('newline inside string "http:');
  });

  it('can not test for a macro that is there, or read on after an empty one', async () => {
    const tested = await printed('#define A 1\n#ifdef A\n#endif');
    expect(tested.lines[0]).toContain('expected name after #ifdef, found 1');
    expect((await printed('style 1\n#define A\nA')).loaded).toEqual([]);
    expect((await printed('#ifndef A\n#define A 1\n#endif\nstyle A')).loaded).toEqual(['test']);
  });

  it('tells about a missing material once', async () => {
    const text = `{ menuDef { name "test" background "Gone" itemDef { background "gone" } } }`;
    const file = await parseMenuSource(
      PATH,
      () => Promise.resolve(text),
      () => false,
    );
    expect(file.console.lines.slice(1).map((l) => [l.level, l.text])).toEqual([
      ['error', "ERROR: Couldn't find material 'gone'"],
      ['warning', "WARNING: Could not find material 'gone'"],
    ]);
  });
});

describe('a file that needs the one that includes it', () => {
  it('is shown as it is in there', async () => {
    const files: Record<string, string> = {
      'ui_mp/all.menu':
        '#define WIDE 2\n{\n#include "ui_mp/part.menu"\nmenuDef { name "other" }\n}',
      'ui_mp/part.menu': 'menuDef { name "part" style WIDE }',
    };
    const read = (p: string) => Promise.resolve(files[p.toLowerCase()] ?? null);
    const [all, part] = await Promise.all(Object.keys(files).map((p) => parseMenuSource(p, read)));
    expect(part.error).not.toBeNull();
    const shown = inHost(part, [all, part]);
    expect([shown.path, shown.host, shown.error]).toEqual([part.path, all.path, null]);
    expect(shown.menus.map((m) => m.def.name)).toEqual(['part']);
    expect(inHost(all, [all, part])).toBe(all);
  });
});

describe('own menu files', () => {
  it('leaves the line ends of untouched lines alone', () => {
    const before = 'a\r\nb\nc\r\n';
    expect(keepLineEnds(before, 'a\nb\nc\n')).toBe(before);
    expect(keepLineEnds(before, 'a\nB\nc\n')).toBe('a\r\nB\r\nc\r\n');
    expect(keepLineEnds(before, 'a\nb\nnew\nc\n')).toBe('a\r\nb\nnew\nc\r\n');
    expect(keepLineEnds(before, 'a\nc\n')).toBe('a\r\nc\r\n');
    expect([...gameBytes('\u00e9\r\n')]).toEqual([0xe9, 13, 10]);
  });

  it('forgets a file that is the text of the game again', () => {
    const none: OwnFiles = new Map();
    const edited = withOwnText(none, 'ui/Main.menu', 'old', 'new');
    expect(edited.get('ui/main.menu')).toEqual({ base: 'old', text: 'new', isNew: false });
    expect(withOwnText(edited, 'ui/main.menu', 'old', 'old').size).toBe(0);
    const taken = withNewMenu(none, (p) => p.endsWith('/my_menu.menu'));
    expect(taken.path).toBe('ui_mp/scriptmenus/my_menu_2.menu');
  });
});

describe('script lines and keys', () => {
  it('only gives script lines for files a script can open', () => {
    expect(scriptMenuName('ui_mp/scriptmenus/team.menu')).toBe('team');
    expect(scriptMenuName('ui_mp/main.menu')).toBeNull();
    const text = menuScriptLines('team', ['a"b', 'c'])[2].text;
    expect(text).toContain('if(response == "a\\"b")');
    expect(text).toContain('else if(response == "c")');
  });

  it('knows the keys of the game', () => {
    expect(['A', 'Enter', 'ArrowUp', 'Tab', 'Shift', 'toString'].map(gameKey)).toEqual([
      97,
      13,
      154,
      null,
      null,
      null,
    ]);
  });
});
