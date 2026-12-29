import { describe, expect, it } from 'vitest';
import type { ModelEntry, ModelRefData, XAnimIndexEntry } from '../src/features/models/types';
import { matchesAnimQuery, parseAnimQuery } from '../src/features/anims/search';
import {
  buildAnimGscSnippets,
  crossedNotes,
  effectFile,
  finishedPlays,
  rankCompatibleModels,
  START_NOTE_TOKEN,
  suggestTagForNote,
} from '../src/features/anims/noteTriggers';

function makeAnim(overrides: Partial<XAnimIndexEntry> = {}): XAnimIndexEntry {
  const notes = overrides.notes ?? [
    { name: 'fire', frame: 6, time: 0.2 },
    { name: 'footstep_left_small', frame: 24, time: 0.8 },
  ];
  return {
    id: 'american_buffalo_30_cal_fire_cycle',
    frames: 31,
    fps: 30,
    duration: 1.0,
    looping: true,
    delta: false,
    boneSet: new Set(['tag_flash', 'tag_barrel', 'j_spine4']),
    boneCount: 3,
    notes,
    noteNamesLower: [...new Set(notes.map((n) => n.name.toLowerCase()))],
    ...overrides,
  };
}

function makeModel(id: string, cat = 3): ModelEntry {
  return {
    id,
    idLower: id.toLowerCase(),
    pretty: id,
    thumbUrl: '',
    file: `xmodel/${id}`,
    cat,
    categoryName: 'Characters',
    theme: 0,
    themeName: '',
    src: 0,
    sourceName: 'iw_00.iwd',
    tris: 100,
    verts: 80,
    surfs: 1,
    bones: 10,
    tags: 2,
    coll: 0,
    skinned: true,
    bounds: [10, 10, 70],
    maxExtent: 70,
    lods: [],
    matCount: 1,
    texCount: 1,
    fxCount: 0,
    mapCount: 0,
    searchBlob: id.toLowerCase(),
  };
}

const play = (handle: number, bornAtMs: number) => ({ handle, file: 'a', tag: '', bornAtMs });

describe('animation structured search', () => {
  it('matches notes, bones, numeric bounds, flags, and negation', () => {
    const anim = makeAnim();
    expect(matchesAnimQuery(anim, parseAnimQuery('note:fire loop:yes dur>=0.5 bones>=3'))).toBe(
      true,
    );
    expect(matchesAnimQuery(anim, parseAnimQuery('bone:tag_flash -root:yes'))).toBe(true);
    expect(matchesAnimQuery(anim, parseAnimQuery('note:dialog'))).toBe(false);
    expect(matchesAnimQuery(anim, parseAnimQuery('-note:fire'))).toBe(false);
    expect(matchesAnimQuery(anim, parseAnimQuery('notes:no'))).toBe(false);
  });
});

describe('notetrack crossing and tag helpers', () => {
  it('detects crossed notes across linear steps and loop wrap-around', () => {
    const notes = [
      { name: 'early', frame: 3, time: 0.1 },
      { name: 'mid', frame: 15, time: 0.5 },
      { name: 'late', frame: 27, time: 0.9 },
    ];
    expect(crossedNotes(notes, 0.0, 0.2, 1.0, false).map((n) => n.name)).toEqual(['early']);
    expect(crossedNotes(notes, 0.2, 0.4, 1.0, false)).toEqual([]);
    expect(crossedNotes(notes, 0.85, 0.15, 1.0, true).map((n) => n.name)).toEqual([
      'early',
      'late',
    ]);
  });

  it('fires a note right at the time that was jumped to, once', () => {
    const notes = [{ name: 'fire', frame: 15, time: 0.5 }];
    expect(crossedNotes(notes, 0.5, 0.6, 1, false)).toEqual([]);
    expect(crossedNotes(notes, 0.5, 0.6, 1, false, true)).toEqual(notes);
    // One frame long: every note is at 0
    const single = [{ name: 'only', frame: 0, time: 0 }];
    expect(crossedNotes(single, 0, 0, 0, false, true)).toEqual(single);
    expect(crossedNotes(single, 0, 0, 0, false)).toEqual([]);
  });

  it('takes out effects that are over and the oldest of too many', () => {
    const over = play(1, 0);
    const alive = play(2, 900);
    expect([...finishedPlays([over, alive], 1000, () => 500)]).toEqual([over]);
    expect(finishedPlays([over, alive], 1000, () => Infinity).size).toBe(0);
    const many = Array.from({ length: 40 }, (_, i) => play(i, i));
    const out = [...finishedPlays(many, 50, () => 12_000)];
    expect(out.map((p) => p.handle)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('finds the file of an effect', () => {
    expect(effectFile('explosions/tank_explosion')).toBe('fx/explosions/tank_explosion.efx');
    expect(effectFile('My_Effects/a')).toBe('fx/my_effects/a.efx');
  });

  it('ranks fitting models and demotes debug preview models', () => {
    const anim = makeAnim({
      id: 'pb_stand_alert',
      boneSet: new Set(['j_spine4', 'j_hip_le', 'j_head', 'tag_weapon_right']),
      boneCount: 4,
    });
    const models = [
      makeModel('character_german_josh_preview', 3),
      makeModel('playerbody_american_normandy01', 3),
      makeModel('prop_crate_01', 0),
    ];
    const refs: Record<string, ModelRefData> = {
      character_german_josh_preview: {
        bones: ['j_spine4', 'j_hip_le', 'j_head', 'tag_weapon_right'],
      },
      playerbody_american_normandy01: {
        bones: ['j_spine4', 'j_hip_le', 'j_head', 'tag_weapon_right'],
      },
      prop_crate_01: { bones: ['tag_origin'] },
    };
    const ranked = rankCompatibleModels(anim, models, refs);
    expect(ranked[0]?.model.id).toBe('playerbody_american_normandy01');
    expect(ranked.some((r) => r.model.id === 'prop_crate_01')).toBe(false);
  });

  it('suggests matching tags', () => {
    expect(suggestTagForNote('fire', ['j_spine4', 'tag_flash', 'j_ankle_le'])).toBe('tag_flash');
    expect(suggestTagForNote('footstep_left_small', ['j_spine4', 'j_ankle_le', 'j_ankle_ri'])).toBe(
      'j_ankle_le',
    );
  });

  it('writes script lines for one shot, looping and note-less targets', () => {
    const target = {
      animId: 'armed_walk_slow',
      looping: true,
      isHuman: true,
      noteName: 'anim_pose = "crouch"',
      tag: 'j_ankle_le',
      effectId: 'dust/footstep_dust',
    };
    const loop = buildAnimGscSnippets(target);
    expect(loop.playFx).toContain('loadfx("fx/dust/footstep_dust.efx");');
    expect(loop.playFx).toContain(
      'playfxontag(level._effect["footstep_dust"], ent, "j_ankle_le");',
    );
    expect(loop.playFx).not.toContain('waittill');
    expect(loop.playAnim).toContain('if (notetrack == "anim_pose = \\"crouch\\"")');
    expect(loop.playAnim).not.toContain('"end"');
    expect(loop.query).toContain('#using_animtree("generic_human");');

    expect(buildAnimGscSnippets({ ...target, looping: false }).playAnim).toContain('"end"');

    expect(buildAnimGscSnippets({ ...target, isHuman: false }).query).toContain('"my_tree"');

    const start = buildAnimGscSnippets({ ...target, noteName: START_NOTE_TOKEN, tag: '' });
    expect(start.playFx).toContain('playfx(level._effect["footstep_dust"], ent.origin);');
    expect(start.playAnim).not.toContain('waittill');
    expect(start.query).not.toContain('animhasnotetrack');
  });
});
