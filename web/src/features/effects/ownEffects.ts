import { createMemo, createSignal } from 'solid-js';
import { parseEfx } from '@cod2-web/formats';
import { describeEffect } from '../../lib/customEffects';
import type { EffectEntry } from './types';

/** An effect the visitor wrote or opened. It exists only in this browser. */
export interface OwnEffect {
  /** The text it started from. */
  readonly base: string;
  /** The text in the editor, errors included. */
  readonly text: string;
}

const STORAGE_KEY = 'cod2-studio.effects';
const FOLDER = 'my_effects';

const STARTER = `// Two elements to start from: change a value and it plays at once.
// Curve lines are: time (0 to 1), then the value. "scale" multiplies the curve.
Particle
{
	name				smoke
	flags				useAlpha
	count				6 8
	life				1200 2000		// milliseconds
	delay				0 300
	origin				0 -8 -8 8 8 8		// forward, left, up: from and to
	rotation			0 360
	alpha
	{
		curve
		[
			0 0.7
			1 0
		]
	}
	size
	{
		curve
		[
			0 0.3
			1 1
		]
		scale			60
	}
	velocityX
	{
		curve
		[
			0 1
			1 0.3
		]
		scale			70		// forward, in units a second
	}
	shaders
	[
		gfx_whisp_spiral
	]
}
Light
{
	name				flash
	count				1
	life				250
	rgb
	{
		curve
		[
			0 1 0.7 0.3
			1 0 0 0
		]
	}
	size
	{
		curve
		[
			0 1
			1 0
		]
		scale			250
	}
}
`;

const ownPath = (id: string) => `fx/${id}.efx`;

function isOwnEffect(value: unknown): value is OwnEffect {
  if (typeof value !== 'object' || value === null) return false;
  const { base, text } = value as Partial<Record<keyof OwnEffect, unknown>>;
  return typeof base === 'string' && typeof text === 'string';
}

function readStored(): ReadonlyMap<string, OwnEffect> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (typeof stored !== 'object' || stored === null) return new Map();
    return new Map(
      Object.entries(stored).filter((e): e is [string, OwnEffect] => isOwnEffect(e[1])),
    );
  } catch {
    return new Map();
  }
}

/** By path, `fx/my_effects/name.efx`. */
const [ownEffects, setOwnEffects] = createSignal<ReadonlyMap<string, OwnEffect>>(readStored());
/** False once the browser refuses to store them, when full or in some private windows. */
const [isOwnStored, setIsOwnStored] = createSignal(true);

export { isOwnStored, ownEffects };

function change(edit: (effects: Map<string, OwnEffect>) => void): void {
  setOwnEffects((prev) => {
    const next = new Map(prev);
    edit(next);
    return next;
  });
}

/** Keeps them for the next visit. */
export function storeOwnEffects(effects: ReadonlyMap<string, OwnEffect>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(effects)));
    setIsOwnStored(true);
  } catch {
    setIsOwnStored(false);
  }
}

/** Takes over what another tab stored and gives it, null when there is nothing to take. */
export function syncOwnEffects(e: StorageEvent): ReadonlyMap<string, OwnEffect> | null {
  if (e.key !== STORAGE_KEY || !isOwnStored()) return null;
  const stored = readStored();
  setOwnEffects(stored);
  return stored;
}

/** Id of a new effect: the name as the game allows it, with a number when it is taken. */
export function freeEffectId(name: string, taken: { has: (path: string) => boolean }): string {
  const clean =
    name
      .toLowerCase()
      .replace(/\.efx$/, '')
      .replace(/[^a-z0-9_-]+/g, '_') || 'effect';
  let id = `${FOLDER}/${clean}`;
  for (let i = 2; taken.has(ownPath(id)); i++) id = `${FOLDER}/${clean}_${i}`;
  return id;
}

/** Adds effects and gives their ids. */
export function addOwnEffects(
  added: readonly { readonly name: string; readonly text: string }[],
): readonly string[] {
  const next = new Map(ownEffects());
  const ids = added.map(({ name, text }) => {
    const id = freeEffectId(name, next);
    next.set(ownPath(id), { base: text, text });
    return id;
  });
  setOwnEffects(next);
  return ids;
}

export function addStarterEffect(): string {
  return addOwnEffects([{ name: 'effect', text: STARTER }])[0];
}

export function setOwnText(path: string, text: string): void {
  change((effects) => {
    const own = effects.get(path);
    if (own) effects.set(path, { ...own, text });
  });
}

export function deleteOwnEffect(path: string): void {
  change((effects) => effects.delete(path));
}

const entries = new WeakMap<OwnEffect, EffectEntry>();

/** The list entries of the visitor's effects, made again only for the one that changed. */
export const ownEntries = createMemo<readonly EffectEntry[]>(() =>
  [...ownEffects()].map(([path, own]) => {
    let entry = entries.get(own);
    if (!entry) {
      const id = path.slice('fx/'.length, -'.efx'.length);
      const efx = parseEfx(own.text, path);
      entry = { ...describeEffect(efx, { id, file: path, sourceName: 'Yours' }), isOwn: true };
      entries.set(own, entry);
    }
    return entry;
  }),
);
