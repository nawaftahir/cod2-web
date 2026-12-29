import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkWeapon } from '../src/features/weapons/checks';
import { FIELDS, UNKNOWN_GROUP, fieldDef } from '../src/features/weapons/fields';
import { scriptLines } from '../src/features/weapons/scripts';
import { matchesWeapon } from '../src/features/weapons/search';
import {
  blastDamage,
  blastKillDistance,
  bulletDamage,
  hitDamage,
  hitRows,
  killRanges,
  reloadDuration,
  roundsPerMinute,
  shotInterval,
  shotIntervalAt,
  shotsToKill,
  timeToKill,
} from '../src/features/weapons/stats';
import { teamsOf } from '../src/features/weapons/teams';
import type { Weapon } from '../src/features/weapons/types';
import {
  fieldNames,
  hasField,
  int,
  ms,
  parseWeapon,
  setField,
  text,
  weaponText,
  type WeaponFile,
} from '../src/features/weapons/weaponFile';

const make = (fields: Record<string, string | number>): WeaponFile =>
  parseWeapon(['WEAPONFILE', ...Object.entries(fields).flat()].join('\\'));

const weapon = (id: string, file: WeaponFile): Weapon => ({
  id,
  name: id.slice(3),
  mode: id.startsWith('sp/') ? 'sp' : 'mp',
  path: `weapons/${id}`,
  label: id.slice(3),
  teams: teamsOf(id),
  sourceName: 'test.iwd',
  isCustom: false,
  file,
  error: null,
});

describe('weapon files', () => {
  const source = 'WEAPONFILE\\damage\\90\\oddThing\\a b\\Damage\\5\\hudIcon\\';

  it('keeps every byte that is not edited', () => {
    const file = parseWeapon(source);
    expect(weaponText(file)).toBe(source);
    expect(weaponText(setField(file, 'damage', '80'))).toBe(source.replace('90', '80'));
    expect(weaponText(setField(setField(file, 'damage', '80'), 'damage', '90'))).toBe(source);
  });

  it('reads the first name that fits, in upper or lower case, as the engine does', () => {
    const file = parseWeapon(source);
    expect(text(file, 'DAMAGE')).toBe('90');
    expect(fieldNames(file)).toEqual(['damage', 'oddThing', 'hudIcon']);
    expect(text(file, 'clipSize')).toBe('');
  });

  it('adds a field that is not in the file, but not an empty one', () => {
    const file = parseWeapon(source);
    expect(weaponText(setField(file, 'clipSize', '5'))).toBe(`${source}\\clipSize\\5`);
    expect(setField(file, 'clipSize', '')).toBe(file);
  });

  it('never lets a value start a new field', () => {
    expect(text(setField(parseWeapon(source), 'damage', '1\\2'), 'damage')).toBe('12');
  });

  it('cuts times to whole milliseconds', () => {
    expect(ms(make({ fireTime: '0.0857' }), 'fireTime')).toBe(85);
    expect(ms(make({ fireTime: '' }), 'fireTime')).toBe(0);
  });
});

describe('weapon fields', () => {
  it('lists each of the 366 engine fields once', () => {
    expect(new Set(FIELDS.map((f) => f.name.toLowerCase())).size).toBe(366);
    expect(FIELDS).toHaveLength(366);
  });

  it('puts other names in a group of their own', () => {
    expect(fieldDef('GRABARC').group).toBe(UNKNOWN_GROUP);
    expect(fieldDef('FIRETIME').name).toBe('fireTime');
  });
});

const RIFLE = make({
  weaponType: 'bullet',
  weaponClass: 'rifle',
  weaponSlot: 'primary',
  damage: 50,
  minDamage: 40,
  maxDamageRange: 1000,
  minDamageRange: 2000,
  locTorsoUpper: 0.9,
  locHead: 3,
  locGun: 0,
  fireTime: 0.33,
  rechamberTime: 1,
  boltAction: 1,
  clipSize: 5,
  reloadTime: 2,
  reloadEmptyTime: 3,
});

describe('weapon stats', () => {
  it('lowers the damage in a straight line between the two ranges', () => {
    expect([0, 999, 1000, 1500, 1999, 2000, 9000].map((d) => bulletDamage(RIFLE, d))).toEqual([
      50, 50, 50, 45, 40, 40, 40,
    ]);
    expect(bulletDamage(make({ damage: 70, minDamage: 10 }), 8000)).toBe(70);
  });

  it('cuts the damage after the hit location', () => {
    // 50 * 0.9 is a little less than 45 in 32 bit floats
    expect(hitDamage(50, 0.9)).toBe(44);
    // The singleplayer game rounds the product to 32 bit first
    expect(hitDamage(50, 0.9, 'sp')).toBe(45);
    expect(hitDamage(50, 0)).toBe(0);
  });

  it('counts the shots to kill', () => {
    expect(shotsToKill(RIFLE, 0, 3)).toBe(1);
    expect(shotsToKill(RIFLE, 0, 0.9)).toBe(3);
    expect(shotsToKill(RIFLE, 0, 0)).toBeNull();
    const half = make({ damage: 50, minDamage: 30, maxDamageRange: 100, minDamageRange: 200 });
    // At 180 the 32 bit math of the engine gives a little less than 34
    expect(killRanges(half, 1)).toEqual([
      { from: 0, to: 100, shots: 2 },
      { from: 101, to: 179, shots: 3 },
      { from: 180, to: 8192, shots: 4 },
    ]);
  });

  it('counts all pellets, which end at the smallest damage', () => {
    const shotgun = make({
      weaponClass: 'spread',
      shotCount: 8,
      damage: 50,
      minDamage: 5,
      maxDamageRange: 384,
      minDamageRange: 800,
    });
    expect(shotsToKill(shotgun, 0, 1)).toBe(1);
    expect(shotsToKill(shotgun, 801, 1)).toBeNull();
    expect(killRanges(shotgun, 1).at(-1)?.to).toBe(800);
  });

  it('works the bolt after every shot', () => {
    expect(shotInterval(RIFLE)).toBe(1330);
    expect(timeToKill(RIFLE)).toBe(2660);
    // 8 ms frames: 336 + 1000
    expect(shotIntervalAt(RIFLE, 125)).toBe(1336);
  });

  it('fires a turret in whole server frames', () => {
    const turret = make({ weaponClass: 'turret', fireTime: 0.06 });
    expect(roundsPerMinute(shotInterval(turret))).toBe(600);
  });

  it('puts both sides of the body in one row when they are the same', () => {
    const rows = hitRows(
      make({ locLeftFoot: 1, locRightFoot: 1, locLeftHand: 1, locRightHand: 2 }),
    );
    expect(rows.filter((r) => /foot|hand/i.test(r.label)).map((r) => r.label)).toEqual([
      'Hand',
      'Left hand',
      'Foot',
    ]);
  });

  it('times a reload from the clip', () => {
    expect(reloadDuration(RIFLE, 0)).toBe(3000);
    expect(reloadDuration(RIFLE, 4)).toBe(2000);
    expect(reloadDuration(RIFLE, 5)).toBeNull();
    expect(reloadDuration(setField(RIFLE, 'noPartialReload', '1'), 4)).toBeNull();
  });

  it('times a reload in steps', () => {
    const steps = make({
      clipSize: 6,
      segmentedReload: 1,
      reloadAmmoAdd: 1,
      reloadStartTime: 1.4,
      reloadStartAdd: 1,
      reloadStartAddTime: 1.3,
      reloadTime: 0.6,
      reloadEmptyTime: 0.7,
      reloadEndTime: 0.5,
    });
    expect(reloadDuration(steps, 0)).toBe(1400 + 5 * 600 + 500);
    expect(reloadDuration(steps, 5)).toBe(1400 + 500);
    expect(reloadDuration(setField(steps, 'reloadStartAdd', '0'), 0)).toBe(
      1400 + 700 + 5 * 600 + 500,
    );
  });

  it('lowers the damage of an explosion to its edge', () => {
    const frag = make({
      weaponType: 'grenade',
      explosionRadius: 256,
      explosionInnerDamage: 200,
      explosionOuterDamage: 50,
    });
    expect([0, 128, 255, 256].map((d) => blastDamage(frag, d))).toEqual([200, 125, 50, 0]);
    expect(blastKillDistance(frag)).toBe(170);
    expect(blastDamage(setField(frag, 'explosionInnerDamage', '0'), 0)).toBe(0);
  });
});

describe('weapon checks', () => {
  const check = (file: WeaponFile, others: { name: string; file: WeaponFile }[] = []) =>
    checkWeapon(file, { others, exists: () => false, animTypes: new Set(['kar98k']) }).map(
      (p) => `${p.level} ${p.field}`,
    );

  it('finds what the engine refuses', () => {
    expect(check(RIFLE)).toEqual([]);
    expect(check(parseWeapon('damage\\5'))).toEqual(['error null']);
    expect(check(setField(RIFLE, 'hudIcon', 'a;b'))).toEqual(['error null']);
    expect(check(setField(RIFLE, 'hudIcon', 'x'.repeat(8192)))).toEqual(['error null']);
    expect(check(setField(RIFLE, 'weaponClass', 'laser'))).toContain('error weaponClass');
    expect(check(setField(RIFLE, 'weaponClass', 'SMG'))).toEqual([]);
    expect(check(setField(RIFLE, 'playerAnimType', 'laser'))).toEqual(['error playerAnimType']);
    expect(check(setField(RIFLE, 'enemyCrosshairRange', '15001'))).toEqual([
      'error enemyCrosshairRange',
    ]);
    expect(check(setField(RIFLE, 'aiVsAiAccuracyGraph', 'x.accu'))).toEqual([
      'error aiVsAiAccuracyGraph',
    ]);
    expect(check(setField(RIFLE, 'weaponType', 'projectile'))).toEqual([
      'error projectileSpeed',
      'error destabilizationBaseTime',
      'error destabilizationTimeReductionRatio',
    ]);
  });

  it('warns about numbers the engine reads in another way', () => {
    expect(check(setField(RIFLE, 'damage', '50.5'))).toEqual(['warn damage']);
    expect(check(setField(RIFLE, 'fireTime', 'fast'))).toEqual(['warn fireTime']);
  });

  it('warns about other weapons that share the ammo or the clip', () => {
    const mine = make({ ammoName: 'A', maxAmmo: 10, altWeapon: 'b' });
    expect(check(mine, [{ name: 'b', file: make({ ammoName: 'a', maxAmmo: 20 }) }])).toEqual([
      'warn maxAmmo',
    ]);
    expect(check(mine)).toEqual(['error altWeapon']);
  });
});

describe('weapon search and script lines', () => {
  const kar = weapon('mp/kar98k_mp', RIFLE);

  it('searches names, stats and fields', () => {
    for (const q of [
      'kar',
      'class:rifle team:german',
      'rpm<50',
      'reload>=3',
      'damage>40 -class:smg',
    ])
      expect(matchesWeapon(kar, q), q).toBe(true);
    for (const q of [
      'mp40',
      'team:british',
      'rpm>50',
      '-kar',
      'radius>0',
      'clipsize:6',
      'nofield:x',
    ])
      expect(matchesWeapon(kar, q), q).toBe(false);
  });

  it('writes lines for the game the weapon is for', () => {
    const codes = (w: Weapon) => scriptLines(w).map((l) => l.code);
    expect(codes(kar)).toContain('self setWeaponSlotWeapon("primary", "kar98k_mp");');
    expect(codes(weapon('sp/kar98k', RIFLE)).join()).not.toMatch(/self |setSpawnWeapon/);
    expect(codes(weapon('mp/mg_mp', make({ weaponClass: 'turret' })))[0]).toBe(
      'precacheTurret("mg_mp");',
    );
    expect(codes(weapon('sp/tank', make({ weaponClass: 'non-player' })))).toEqual([
      'precacheItem("tank");',
    ]);
  });
});

const MAIN = resolve(
  process.env.COD2_PATH ?? join(import.meta.dirname, '..', '..', '..', '..', 'main'),
);
const IWD = join(MAIN, 'iw_13.iwd');

describe.skipIf(!existsSync(IWD))('the 103 stock weapon files', () => {
  const unzip = (...args: string[]) =>
    execFileSync('unzip', args, { encoding: 'latin1', maxBuffer: 1 << 26 });
  const stock = () =>
    unzip('-Z1', IWD, 'weapons/*')
      .split('\n')
      .filter((p) => /^weapons\/[ms]p\/[^/]+$/.test(p))
      .map((path) => ({ path, source: unzip('-p', IWD, path) }));

  it('stay the same through an edit and back', { timeout: 60_000 }, () => {
    const files = stock();
    expect(files).toHaveLength(103);
    for (const { path, source } of files) {
      const file = parseWeapon(source);
      expect(weaponText(file), path).toBe(source);
      for (const name of fieldNames(file)) {
        const old = text(file, name);
        const edited = weaponText(setField(file, name, `${old}7`));
        expect(edited.length, `${path} ${name}`).toBe(source.length + 1);
        expect(weaponText(setField(parseWeapon(edited), name, old)), `${path} ${name}`).toBe(
          source,
        );
      }
    }
  });

  it('have no error by our checks and fields we know', { timeout: 60_000 }, () => {
    const files = stock().map(({ path, source }) => ({
      name: path.slice('weapons/mp/'.length),
      mode: path.slice('weapons/'.length, 'weapons/mp'.length),
      file: parseWeapon(source),
    }));
    for (const one of files) {
      const others = files.filter((f) => f !== one && f.mode === one.mode);
      expect(checkWeapon(one.file, { others }), one.name).toEqual([]);
    }
    const kar = files.find((f) => f.name === 'kar98k_mp')!.file;
    expect(hasField(kar, 'damage') && int(kar, 'damage')).toBe(90);
  });
});
