import { describe, expect, it } from 'vitest';
import { parseCsvRows } from '@cod2-web/sound';
import { parseAnimQuery } from '../src/features/anims/search';
import {
  OTHER_MP,
  buildSoundIndex,
  csvLine,
  filterAliases,
  filterFiles,
  loadAliasOnMap,
  mapForAlias,
  scriptLines,
  volumeAt,
  type SoundIndex,
} from '../src/features/sounds/soundIndex';

const HEADER =
  'name,sequence,file,vol_min,vol_max,vol_mod,dist_min,dist_max,channel,type,loadspec,secondaryAliasName,volumefalloffcurve,loop,subtitle';

const CSV = `# a comment,,
${HEADER}
,,this row has no name and is skipped
Gun_Fire,2,Weapons\\Gun_02.wav,0.8,0.9,,100,1100,weapon,,,gun_tail,steep,,
gun_fire,1,weapons/gun_01.wav,0.8,0.9,quiet,100,1100,weapon,,,gun_tail,steep,,
gun_fire,,weapons/gun_sp.wav,1,,,,,weapon,,all_sp,,,,
gun_tail,,weapons/tail.wav,1,,,200,,item,,,,,,"one, ""two"""
mus_a,,music/a.mp3,1,,,,,local,streamed,mp_a,,,looping,
click,,ui/click.wav,1,,,,,menu,,menu,,,,
cut,,ui/click.wav,1,,,,,local,,old_a old_b,,,,
spaced,,ui/click.wav ,1,,,,,local,,,,,,
`;

const FILES: Record<string, string> = {
  'soundaliases/a.csv': CSV,
  'soundaliases/broken.csv': `name,file\nfirst,ui/click.wav\nnofile,\nafter,ui/click.wav\n`,
  'soundaliases/steep.vfcurve': 'SNDCURVE\r\n\r\n3\r\n0.0 1.0\r\n0.5 0.2\r\n1.0 0.0\r\n',
  'soundaliases/volumemodgroups.def': 'VOLUMEMODGROUPS\r\n\r\nquiet\t0.5\r\n',
  'maps/mp/mp_a.d3dbsp': '',
  'maps/mp/mp_b.d3dbsp': '',
  'maps/moscow.d3dbsp': '',
  'sound/weapons/gun_01.wav': '',
  'sound/weapons/gun_02.wav': '',
  'sound/weapons/tail.wav': '',
  'sound/music/a.mp3': '',
  'sound/ui/click.wav': '',
  'sound/ui/unused.wav': '',
};

const makeIndex = (extra: Record<string, string> = {}): Promise<SoundIndex> => {
  const files = { ...FILES, ...extra };
  return buildSoundIndex(
    {
      list: (folder) =>
        Object.keys(files)
          .filter((p) => p.startsWith(folder))
          .toSorted(),
      readText: (path) => Promise.resolve(files[path]),
      origin: () => undefined,
    },
    () => false,
  );
};

const index = await makeIndex();

function load(name: string, mapId: string) {
  const entry = index.aliasById.get(name)!;
  const map = mapForAlias(index, entry, mapId)!;
  return { entry, map, ...loadAliasOnMap(index, entry, map) };
}

describe('sound index', () => {
  it('puts the rows of one name together and finds missing files', () => {
    const gun = index.aliasById.get('gun_fire')!;
    expect(gun.name).toBe('Gun_Fire');
    expect(gun.files).toEqual(['weapons/gun_02.wav', 'weapons/gun_01.wav', 'weapons/gun_sp.wav']);
    expect(gun.missing).toEqual(['weapons/gun_sp.wav']);
    expect([gun.mp, gun.sp, gun.distMax]).toEqual([true, true, 1100]);
    expect(index.aliasById.get('gun_tail')!.distMax).toBe(1000);
  });

  it('stops at a row without a file, like the game, and reports it', () => {
    expect(index.aliasById.has('first')).toBe(true);
    expect(index.aliasById.has('after')).toBe(false);
    expect(index.problems).toHaveLength(2);
    expect(index.problems.join()).toMatch(/file name: 1\..*"nofile"/);
  });

  it('knows the maps of a loadspec', () => {
    const on = (name: string) =>
      index.maps
        .filter((m) => index.aliasById.get(name)!.rows.some((r) => r.maps.has(m.id)))
        .map((m) => m.id);
    expect(on('mus_a')).toEqual(['mp_a']);
    expect(on('click')).toEqual(['menu']);
    // A map that is not in the game files is still there to pick
    expect(on('cut')).toEqual(['old_a', 'old_b']);
    expect(load('cut', 'mp_a').byRow.size).toBe(1);
    expect(on('gun_tail').slice(0, 5)).toEqual([
      'mp_a',
      'mp_b',
      OTHER_MP,
      'moscow',
      'other_sp_map',
    ]);
  });

  it('says that too many curves stop the game', async () => {
    const curve = FILES['soundaliases/steep.vfcurve'];
    const many = Object.fromEntries(
      Array.from({ length: 15 }, (_, i) => [`soundaliases/c${i}.vfcurve`, curve]),
    );
    expect((await makeIndex(many)).problems.join()).toContain('More than 15 .vfcurve files');
  });
});

describe('alias on a map', () => {
  it('matches what the game loads to its rows', () => {
    const { entry, byRow } = load('gun_fire', 'mp_a');
    expect(byRow.size).toBe(2);
    expect(byRow.has(entry.rows[2])).toBe(false);
    expect(byRow.get(entry.rows[0])!.file).toBe('Weapons\\Gun_02.wav');
    // The volume group applies to its own row only
    expect(byRow.get(entry.rows[1])!.volMax).toBeCloseTo(0.45);
    expect(byRow.get(entry.rows[0])!.volMax).toBeCloseTo(0.9);
  });

  it('loads the second sound too, and other rows in single player', () => {
    expect(load('gun_fire', 'mp_a').table.find('gun_tail')!.entries).toHaveLength(1);
    expect(load('gun_fire', 'moscow').byRow.size).toBe(3);
    expect(load('gun_tail', 'mp_a').table.find('gun_tail')!.entries[0].subtitle).toBe('one, "two"');
  });

  it('uses the real curve for the distance', () => {
    const { entry, byRow } = load('gun_fire', 'mp_a');
    const at = [50, 100, 350, 600, 1100, 1101].map((d) => volumeAt(byRow.get(entry.rows[0])!, d));
    [1, 1, 0.6, 0.2, 0, 0].forEach((v, i) => expect(at[i]).toBeCloseTo(v));
  });
});

describe('copied lines', () => {
  it('writes a row that reads back the same', () => {
    const cells = ['a', 'b, c', 'say "hi"', '', ' x '];
    expect([...parseCsvRows(csvLine(cells))]).toEqual([cells]);
  });

  it('gives only the script lines that work', () => {
    const lines = (name: string, map: string) => {
      const { map: option, byRow } = load(name, map);
      return scriptLines(name, [...byRow.values()][0], option)
        .map((l) => l.code)
        .join('\n');
    };
    expect(lines('gun_fire', 'mp_a')).toContain('playSound("gun_fire")');
    expect(lines('gun_fire', 'mp_a')).not.toMatch(/waittill|playLoopSound|ambientPlay/);
    expect(lines('gun_fire', 'moscow')).toContain('waittill("sounddone")');
    expect(lines('mus_a', 'mp_a')).toMatch(/playLoopSound[^]*ambientPlay\("mus_a"/);
    expect(lines('click', 'menu')).toBe('play "click";');
  });
});

describe('sound filters', () => {
  const aliases = (q: string, more = {}) =>
    filterAliases(index.aliases, {
      terms: parseAnimQuery(q),
      game: 'all',
      channel: '',
      loop: false,
      mods: false,
      sort: 'name',
      ...more,
    }).map((a) => a.id);
  const files = (q: string, more = {}) =>
    filterFiles(index.files, {
      terms: parseAnimQuery(q),
      folder: '',
      unused: false,
      mods: false,
      sort: 'name',
      ...more,
    }).map((f) => f.path);

  it('searches aliases', () => {
    expect(aliases('gun')).toEqual(['gun_fire', 'gun_tail']);
    expect(aliases('gun -channel:item')).toEqual(['gun_fire']);
    expect(aliases('files>=3')).toEqual(['gun_fire']);
    expect(aliases('dist>=1100')).toEqual(['gun_fire']);
    expect(aliases('map:mp_a loop:yes')).toEqual(['mus_a']);
    expect(aliases('missing:yes')).toEqual(['gun_fire']);
    expect(aliases('second:gun_tail curve:steep')).toEqual(['gun_fire']);
    expect(aliases('type:streamed')).toEqual(['mus_a']);
    expect(aliases('nokey:x')).toEqual([]);
    expect(aliases('', { game: 'sp' })).toEqual(['first', 'gun_fire', 'gun_tail', 'spaced']);
    expect(aliases('', { channel: 'weapon' })).toEqual(['gun_fire']);
    expect(aliases('', { sort: 'files' })[0]).toBe('gun_fire');
  });

  it('searches files', () => {
    expect(files('', { unused: true })).toEqual(['ui/unused.wav']);
    expect(files('used:no')).toEqual(['ui/unused.wav']);
    expect(files('alias:gun_tail')).toEqual(['weapons/tail.wav']);
    expect(files('', { folder: 'music' })).toEqual(['music/a.mp3']);
    expect(files('', { sort: 'used' })[0]).toBe('ui/click.wav');
  });
});
