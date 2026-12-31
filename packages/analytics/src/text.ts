import type { Message } from './types.js';

/** The game's texts of the messages worth keeping (localizedstrings/mp.str). `&&1` is the name after it. */
const TEXTS: Record<string, string> = {
  MP_CONNECTED: '&&1 connected',
  MP_DISCONNECTED: '&&1 disconnected',
  MP_JOINED_ALLIES: '&&1 joined Allies',
  MP_JOINED_AXIS: '&&1 joined Axis',
  MP_MATCHSTARTING: 'Match starting',
  MP_MATCHRESUMING: 'Match resuming',
  MP_EXPLOSIVESPLANTED: 'Explosives planted',
  MP_EXPLOSIVESDEFUSED: 'Explosives defused',
  MP_ALLIESHAVEBEENELIMINATED: 'Allies have been eliminated',
  MP_AXISHAVEBEENELIMINATED: 'Axis have been eliminated',
  MP_TIMEHASEXPIRED: 'Time has expired',
  MP_ALLIEDMISSIONACCOMPLISHED: 'Allied mission accomplished',
  MP_AXISMISSIONACCOMPLISHED: 'Axis mission accomplished',
  MP_ROUNDDRAW: 'Round draw',
  MP_SCORE_LIMIT_REACHED: 'Score limit reached',
  MP_ROUND_LIMIT_REACHED: 'Round limit reached',
  MP_TIME_LIMIT_REACHED: 'Time limit reached',
  MP_ENEMY_FLAG_TAKEN: 'Enemy flag taken',
  MP_YOUR_FLAG_WAS_TAKEN: 'Your flag was taken',
  MP_ENEMY_FLAG_CAPTURED: 'Enemy flag captured',
  MP_YOUR_FLAG_WAS_CAPTURED: 'Your flag was captured',
  MP_YOUR_FLAG_WAS_RETURNED: 'Your flag was returned',
  GAME_DEAD: 'Dead',
  GAME_SPECTATOR: 'Spectator',
  GAME_ALLIES: 'Allies',
  GAME_AXIS: 'Axis',
};

/** Text without unprintable characters and the ^ colour codes, also those written twice ("^^11"). */
export function plainText(text: string): string {
  let plain = text.replace(/[^\x20-\x7e\xa0-\xff]/g, '');
  for (let before = ''; before !== plain;) {
    before = plain;
    plain = plain.replace(/\^[0-9]/g, '');
  }
  return plain;
}

/** A name to compare by: zPAM and the game leave different colour codes in. */
export function nameKey(text: string): string {
  return plainText(text)
    .replace(/[^\x21-\x7e]/g, '')
    .toLowerCase();
}

/** The game marks a text key with \x14 and plain text with \x15. */
function parts(text: string): { key: boolean; text: string }[] {
  const out: { key: boolean; text: string }[] = [];
  // oxlint-disable-next-line no-control-regex -- the marks are control characters
  for (const [, mark, part] of text.matchAll(/([\x14\x15]?)([^\x14\x15]*)/g)) {
    if (part) out.push({ key: mark === '\x14', text: part });
  }
  return out;
}

/** "QUICKMESSAGE_ENEMY_SPOTTED" as "Enemy spotted". */
function readableKey(key: string): string {
  const words = key
    .replace(/^[A-Z]+_/, '')
    .replaceAll('_', ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A chat line, or null for one without text. */
export function chatMessage(time: number, kind: 'chat' | 'team', raw: string): Message | null {
  const text = parts(raw)
    .map((p) => (p.key ? (TEXTS[p.text] ?? readableKey(p.text)) : p.text))
    .join('')
    .trim();
  return plainText(text).trim() ? { time, kind, text } : null;
}

/** zPAM's round report, which only the recording player gets. */
const REPORT_LINE = /^(Round report:|(B )?\d\d:\d\d )/;

/** A line of the kill feed area: a known event of the match, or a plain print. Null for the rest. */
export function printMessage(time: number, raw: string): Message | null {
  // The key of the text comes first and without its mark
  const [, key, rest] = /^([A-Z0-9_]*)(.*)$/s.exec(raw) ?? [];
  const known = key ? TEXTS[key] : undefined;
  if (known) {
    const name = parts(rest)[0]?.text ?? '';
    return { time, kind: 'event', text: known.replace('&&1', () => `${name}^7`) };
  }
  if (key || !raw.startsWith('\x15') || REPORT_LINE.test(plainText(raw))) return null;
  // oxlint-disable-next-line no-control-regex -- the marks are control characters
  const text = raw.replace(/[\x14\x15]/g, '').trim();
  return plainText(text).trim() ? { time, kind: 'print', text } : null;
}
