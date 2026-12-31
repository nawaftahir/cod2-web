import type { DemoPlayer, Group, MatchRound, Side } from './types.js';
import { nameKey, plainText } from './text.js';

interface Client {
  readonly number: number;
  readonly team: number;
  readonly name: string;
}

interface Person {
  readonly id: number;
  rawName: string;
  key: string;
  readonly sessions: { client: number; start: number; end: number }[];
  /** The side from a time on, 0 while not connected. */
  readonly sides: { time: number; side: Side }[];
}

const SIDES = new Set([1, 2]);

/** Who is behind each client number. Someone who leaves and comes back is the same player. */
export class Roster {
  private readonly people: Person[] = [];
  private readonly connected = new Map<number, Person>();
  private readonly latest = new Map<number, Person>();

  update(time: number, clients: Iterable<Client>): void {
    const seen = new Set<number>();
    for (const c of clients) {
      if (!c.name) continue;
      seen.add(c.number);
      let person = this.connected.get(c.number);
      if (!person) {
        person = this.join(time, c);
        this.connected.set(c.number, person);
        this.latest.set(c.number, person);
      }
      if (person.rawName !== c.name) {
        person.rawName = c.name;
        person.key = nameKey(c.name);
      }
      person.sessions.at(-1)!.end = time;
      this.setSide(person, time, c.team as Side);
    }
    for (const [number, person] of this.connected) {
      if (seen.has(number)) continue;
      this.connected.delete(number);
      this.setSide(person, time, 0);
    }
  }

  private setSide(person: Person, time: number, side: Side): void {
    if (person.sides.at(-1)?.side !== side) person.sides.push({ time, side });
  }

  private join(time: number, c: Client): Person {
    const key = nameKey(c.name);
    const online = new Set(this.connected.values());
    let person = key ? this.people.find((p) => p.key === key && !online.has(p)) : undefined;
    if (!person) {
      person = { id: this.people.length, rawName: c.name, key, sessions: [], sides: [] };
      this.people.push(person);
    }
    const last = person.sessions.at(-1);
    // A new gamestate empties the client list for a moment: not a new visit
    if (last?.client !== c.number || time - last.end > 5000) {
      person.sessions.push({ client: c.number, start: time, end: time });
    }
    return person;
  }

  /** The player with a client number now, or the last one who had it. -1 for none. */
  idOf(client: number): number {
    return this.latest.get(client)?.id ?? -1;
  }

  keyOf(id: number): string {
    return this.people[id].key;
  }

  sideAt(id: number, time: number): Side {
    return this.people[id].sides.findLast((s) => s.time <= time)?.side ?? 0;
  }

  /** Everybody on a side at a time. */
  membersAt(time: number, side: Side): number[] {
    return this.people.filter((p) => this.sideAt(p.id, time) === side).map((p) => p.id);
  }

  /** The first time after `time` a player was no longer on `side`. */
  leftSide(id: number, side: Side, time: number): number {
    return this.people[id].sides.find((s) => s.time > time && s.side !== side)?.time ?? Infinity;
  }

  /** Players with their team: from the rounds when zPAM says which team played axis, else the side they were on longest. */
  finish(end: number, rounds: readonly Pick<MatchRound, 'end' | 'axisGroup'>[]): DemoPlayer[] {
    return this.people.map((p) => {
      const votes = [0, 0, 0];
      for (const r of rounds) {
        const side = this.sideAt(p.id, r.end);
        if (r.axisGroup && SIDES.has(side)) votes[side === 1 ? r.axisGroup : 3 - r.axisGroup]++;
      }
      if (!votes[1] && !votes[2]) {
        p.sides.forEach((s, i) => {
          if (SIDES.has(s.side)) votes[s.side] += (p.sides[i + 1]?.time ?? end) - s.time + 1;
        });
      }
      const group = (votes[1] || votes[2] ? (votes[1] >= votes[2] ? 1 : 2) : 0) as Group;
      return {
        id: p.id,
        name: plainText(p.rawName).trim() || `Player ${p.id + 1}`,
        rawName: p.rawName,
        group,
        sessions: p.sessions,
      };
    });
  }
}
