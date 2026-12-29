/** The name a script opens a menu file with, null for files a script can not open. */
export function scriptMenuName(path: string): string | null {
  return /^ui_mp\/scriptmenus\/([^/]+)\.menu$/i.exec(path)?.[1] ?? null;
}

const quoted = (text: string) => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

/** Lines that open a script menu and take its answers, the way maps/mp/gametypes/_menus.gsc does. */
export function menuScriptLines(name: string, responses: readonly string[]) {
  const answers = responses.length > 0 ? responses : ['yes'];
  const cases = answers.flatMap((r, i) => [
    `\t\t${i > 0 ? 'else ' : ''}if(response == ${quoted(r)})`,
    '\t\t{',
    '\t\t}',
  ]);
  return [
    {
      id: 'precache',
      label: 'Load it',
      title: 'Before the game starts, in the init of your script. A server can load 32 menus.',
      text: `precacheMenu(${quoted(name)});`,
    },
    {
      id: 'open',
      label: 'Open it',
      title: 'Opens the menu for one player',
      text: `self openMenu(${quoted(name)});`,
    },
    {
      id: 'answers',
      label: 'Take its answers',
      title: 'Start it as a thread on each player that connects',
      text: [
        'onMenuResponse()',
        '{',
        '\tself endon("disconnect");',
        '',
        '\tfor(;;)',
        '\t{',
        '\t\tself waittill("menuresponse", menu, response);',
        '',
        `\t\tif(menu != ${quoted(name)})`,
        '\t\t\tcontinue;',
        '',
        ...cases,
        '\t}',
        '}',
      ].join('\n'),
    },
  ];
}
