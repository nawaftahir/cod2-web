import type { RecordedHit, ServerScore } from './types.js';
import { nameKey, plainText } from './text.js';

const COLUMNS = ['scores', 'assists', 'grenades', 'plants', 'defuses'] as const;

/**
 * zPAM's scoreboard as this client was sent it: one line per player in every column. The other team's numbers are
 * "-" until the end of the match, so only full rows count.
 */
export function readServerScores(
  cvars: ReadonlyMap<string, string>,
  into: Map<string, ServerScore>,
): void {
  const names = cvars.get('ui_scoreboard_names')?.split('\n');
  if (!names) return;
  const columns = COLUMNS.map((c) => cvars.get(`ui_scoreboard_${c}`)?.split('\n') ?? []);
  names.forEach((raw, i) => {
    // "[-] name" left the server, "o  name" is the ready-up mark
    const name = nameKey(plainText(raw).replace(/^(\[-\] |o {2})/, ''));
    if (!name) return;
    const cells = columns.map((c) => plainText(c[i] ?? '').trim());
    if (cells.some((c) => !/^-?\d+(\.\d+)?$/.test(c))) return;
    const [score, assists, grenades, plants, defuses] = cells.map(Number);
    into.set(name, { score, assists, grenades, plants, defuses });
  });
}

const HIT = /^(?:B )?\d\d:\d\d hit (\d+)hp(?: to ([A-Za-z ]+?))? \(([^)]+)\)/;
const KILL = /^(?:B )?\d\d:\d\d kill \d+(?: (\d+)hp)?(?: to ([A-Za-z ]+?))? \(([^)]+)\)/;

/**
 * A line of zPAM's round report: "01:37 hit 90hp to Torso Lower (M1 Garand)" or "00:48 kill 1 270hp to Head (Kar98k)".
 * A kill counts as the 100 health it took, with the hits before it.
 */
export function readReportLine(time: number, raw: string): RecordedHit | null {
  const text = plainText(raw).trim();
  const hit = HIT.exec(text);
  if (hit) {
    return {
      time,
      damage: Math.min(100, Number(hit[1])),
      part: hit[2] ?? '',
      weapon: hit[3],
      killed: false,
    };
  }
  const kill = KILL.exec(text);
  return kill ? { time, damage: 100, part: kill[2] ?? '', weapon: kill[3], killed: true } : null;
}
