import { efxPath } from '@cod2-web/formats';
import type { ModelEntry, ModelRefData, XAnimIndexEntry } from '../models/types';

export interface NoteEffectBinding {
  readonly id: string;
  /** Exact note name, or `__start__` when firing at frame 0. */
  readonly noteName: string;
  readonly tag: string;
  readonly effectId: string;
}

export const START_NOTE_TOKEN = '__start__';

/** Path of an effect in the game files: `muzzleflashes/mg42` is `fx/muzzleflashes/mg42.efx`. */
export function effectFile(effectId: string): string {
  return efxPath(`fx/${effectId}`);
}

/** An effect that was started and follows its tag. */
export interface FollowedPlay {
  readonly handle: number;
  readonly file: string;
  readonly tag: string;
  readonly bornAtMs: number;
}

/** A short looping animation starts a long effect faster than it ends. */
const MAX_PLAYS = 32;

/** The plays to take out: the ones that are over, and the oldest while there are too many. */
export function finishedPlays<T extends FollowedPlay>(
  plays: readonly T[],
  nowMs: number,
  durationOf: (file: string) => number,
): ReadonlySet<T> {
  const extra = plays.length - MAX_PLAYS;
  return new Set(plays.filter((p, i) => i < extra || nowMs - p.bornAtMs > durationOf(p.file)));
}

export interface CompatibleModelMatch {
  readonly model: ModelEntry;
  readonly matchedBones: number;
  readonly totalAnimBones: number;
  readonly coverage: number;
  readonly score: number;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Ranks models whose skeletons fit a given animation's bones.
 * Prefers real in-game characters/viewhands/vehicles over debug/preview placeholders.
 */
export function rankCompatibleModels(
  anim: XAnimIndexEntry,
  models: readonly ModelEntry[],
  refs: Record<string, ModelRefData>,
): CompatibleModelMatch[] {
  if (anim.boneCount === 0 || models.length === 0) return [];

  const animLow = anim.id.toLowerCase();
  const isViewmodelAnim = animLow.startsWith('viewmodel_') || animLow.includes('viewhands');
  const isVehicleAnim =
    animLow.startsWith('v_') ||
    animLow.startsWith('vehicle_') ||
    animLow.includes('tank') ||
    animLow.includes('buffalo') ||
    animLow.includes('kubelwagon') ||
    animLow.includes('halftrack') ||
    animLow.includes('jeep');
  const isHumanAnim =
    !isViewmodelAnim &&
    (anim.boneSet.has('j_spine4') ||
      anim.boneSet.has('j_hip_le') ||
      animLow.startsWith('pb_') ||
      animLow.startsWith('pt_'));

  const minOverlap = anim.boneCount >= 16 ? 4 : anim.boneCount >= 4 ? 2 : 1;
  const out: CompatibleModelMatch[] = [];

  for (const model of models) {
    const bones = model.customRefs?.bones ?? refs[model.id]?.bones;
    if (!bones || bones.length === 0) continue;

    let matched = 0;
    for (const b of bones) {
      if (anim.boneSet.has(b.toLowerCase())) matched++;
    }
    if (matched < minOverlap) continue;

    const coverage = matched / anim.boneCount;
    if (coverage < 0.2) continue;

    const mid = model.idLower;
    let boost = 0;
    if (isViewmodelAnim) {
      if (mid.startsWith('viewmodel_hands_')) boost += 0.45;
      else if (mid.startsWith('viewmodel_')) boost += 0.25;
    } else if (isHumanAnim) {
      if (mid.startsWith('playerbody_')) boost += 0.35;
      else if (mid.startsWith('character_')) boost += 0.3;
      if (mid.includes('preview') || mid === 'defaultactor') boost -= 0.25;
    } else if (isVehicleAnim && (mid.startsWith('vehicle_') || model.cat === 5)) {
      boost += 0.35;
    }
    if (mid === 'defaultvehicle' || mid === 'defaultactor') boost -= 0.15;

    out.push({
      model,
      matchedBones: matched,
      totalAnimBones: anim.boneCount,
      coverage,
      score: coverage + boost + Math.min(0.2, matched * 0.002),
    });
  }

  out.sort(
    (a, b) =>
      b.score - a.score || b.matchedBones - a.matchedBones || compareAscii(a.model.id, b.model.id),
  );
  return out;
}

/**
 * Notes passed while the time went from `prevSec` to `nextSec`; `wrapped` when it went over the end of a loop.
 * `withStart` counts notes right at `prevSec` too, for the first step after a jump to that time.
 */
export function crossedNotes<T extends { readonly time: number }>(
  notes: readonly T[],
  prevSec: number,
  nextSec: number,
  duration: number,
  wrapped: boolean,
  withStart = false,
): T[] {
  // A note's time goes through text in the timeline, which can round it
  const from = withStart ? prevSec - 1e-6 : prevSec;
  return notes.filter((note) => {
    const t = note.time * duration;
    const isAfter = t > from;
    const isBefore = t <= nextSec;
    return wrapped ? isAfter || isBefore : isAfter && isBefore;
  });
}

/** Picks a sensible default bone/tag on the active model for a given note name. */
export function suggestTagForNote(noteName: string, modelBones: readonly string[]): string {
  if (modelBones.length === 0) return '';
  const lowMap = new Map<string, string>();
  for (const b of modelBones) lowMap.set(b.toLowerCase(), b);

  const pick = (...candidates: string[]): string | null => {
    for (const c of candidates) {
      const found = lowMap.get(c);
      if (found) return found;
    }
    return null;
  };

  const noteLow = noteName.toLowerCase();
  if (/fire|shoot|muzzle|flash/.test(noteLow)) {
    const found = pick('tag_flash', 'tag_flash_1', 'tag_weapon_right', 'j_gun', 'tag_barrel');
    if (found) return found;
  }
  if (/brass|eject|shell/.test(noteLow)) {
    const found = pick('tag_brass', 'tag_flash', 'j_gun');
    if (found) return found;
  }
  if (/footstep.*left|left.*foot/.test(noteLow)) {
    const found = pick('j_ball_le', 'j_ankle_le', 'tag_origin');
    if (found) return found;
  }
  if (/footstep.*right|right.*foot/.test(noteLow)) {
    const found = pick('j_ball_ri', 'j_ankle_ri', 'tag_origin');
    if (found) return found;
  }
  if (/footstep|footscrape|landing/.test(noteLow)) {
    const found = pick('j_ankle_le', 'j_ankle_ri', 'tag_origin');
    if (found) return found;
  }
  if (/dialog|talk|mouth/.test(noteLow)) {
    const found = pick('j_head', 'tag_eye', 'j_jaw');
    if (found) return found;
  }

  return (
    pick('tag_flash', 'tag_weapon_right', 'tag_origin') ??
    modelBones.find((b) => b.toLowerCase().startsWith('tag_')) ??
    modelBones[0]
  );
}

function gscFxKey(effectId: string): string {
  return (effectId.split('/').pop() ?? effectId).replace(/\W/g, '_').toLowerCase();
}

export interface AnimGscSnippets {
  readonly playFx: string;
  readonly playAnim: string;
  readonly query: string;
}

export interface AnimGscTarget {
  readonly animId: string;
  readonly looping: boolean;
  readonly isHuman: boolean;
  readonly noteName: string;
  readonly tag: string;
  readonly effectId: string | null;
}

/**
 * Script lines, checked against the stock scripts and the MP server's builtin table. Stock MP scripts play no
 * animations, and MP has no `useAnimTree` or `setFlaggedAnim*`, so notes reach scripts only in single player.
 */
export function buildAnimGscSnippets(target: AnimGscTarget): AnimGscSnippets {
  const { animId, looping, isHuman, noteName, tag, effectId } = target;
  const key = effectId ? gscFxKey(effectId) : 'my_fx';
  const file = effectId ? `fx/${effectId}.efx` : 'fx/folder/my_fx.efx';
  const play = tag
    ? `playfxontag(level._effect["${key}"], ent, "${tag}");`
    : `playfx(level._effect["${key}"], ent.origin);`;
  const note = noteName === START_NOTE_TOKEN ? null : noteName.replace(/"/g, '\\"');
  const tree = [
    `// Has to be a file in animtrees/ that lists this animation`,
    `#using_animtree("${isHuman ? 'generic_human' : 'my_tree'}");`,
    ``,
  ];

  const playFx = [
    `// Multiplayer and single player. Load it in the level script, before any wait`,
    `level._effect["${key}"] = loadfx("${file}");`,
    ``,
    ...(tag ? [`// The model of ent needs this tag`] : []),
    play,
  ].join('\n');

  const body = [
    `\tent endon("death");`,
    `\tent useAnimTree(#animtree);`,
    `\tent setFlaggedAnimKnobRestart("animdone", %${animId}, 1, 0.1, 1);`,
  ];
  if (note === null) {
    body.push(`\t${play}`);
  } else {
    body.push(
      `\tfor (;;)`,
      `\t{`,
      `\t\tent waittill("animdone", notetrack);`,
      `\t\tif (notetrack == "${note}")`,
      `\t\t\t${play}`,
      // The game adds "end" to every animation; a looping one sends it each time round
      ...(looping ? [] : [`\t\tif (notetrack == "end")`, `\t\t\tbreak;`]),
      `\t}`,
    );
  }
  const playAnim = [`// Single player only`, ...tree, `play_anim(ent)`, `{`, ...body, `}`].join(
    '\n',
  );

  const query = [
    `// Single player only`,
    ...tree,
    `anim_info()`,
    `{`,
    `\tlength = getanimlength(%${animId});`,
    ...(note === null ? [] : [`\thasNote = animhasnotetrack(%${animId}, "${note}");`]),
    `}`,
  ].join('\n');

  return { playFx, playAnim, query };
}
