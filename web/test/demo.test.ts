import { GameFileSystem } from '@cod2-web/vfs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clock,
  currentTime,
  hold,
  isRunning,
  markClip,
  moved,
  parseClock,
  play,
  seek,
  setDemoTimes,
  setDriver,
  setLoop,
} from '../src/features/demo/clock';
import { stockMapOf, useStandIn } from '../src/features/demo/gameMap';
import { areaMatrix, project } from '../src/features/demo/mapImage';
import {
  MAX_DEMO_BYTES,
  demoNameOf,
  fetchDemo,
  isDemoName,
  parseDemoUrl,
} from '../src/features/demo/remoteDemo';
import { DISPLAY, readDisplay } from '../src/features/demo/view';

const PAGE = 'https://studio.example';

describe('demo clock', () => {
  const driver = () => ({ seek: vi.fn(), scrub: vi.fn(), play: vi.fn(), setSpeed: vi.fn() });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  afterEach(() => setDriver(null));

  it('stands while the 3D picture loads and goes on from there', () => {
    let tick = (_at: number) => {};
    vi.stubGlobal('requestAnimationFrame', (run: typeof tick) => {
      tick = run;
      return 0;
    });
    setDriver(null);
    setDemoTimes(1000, 9000);
    hold(true);
    play(true);
    const from = performance.now();
    tick(from + 100);
    tick(from + 200);
    expect(currentTime()).toBe(1000);
    hold(false);
    tick(from + 300);
    expect(currentTime()).toBeCloseTo(1100);
    play(false);
    vi.stubGlobal('requestAnimationFrame', () => 0);
  });

  it('keeps the time inside the demo and stops at its end', () => {
    setDemoTimes(1000, 61_000);
    const view = driver();
    setDriver(view);
    seek(0);
    expect(currentTime()).toBe(1000);
    play(true);
    moved(70_000);
    expect(currentTime()).toBe(61_000);
    expect(isRunning()).toBe(false);
    expect(view.play).toHaveBeenLastCalledWith(false);
    // Play at the end starts over
    play(true);
    expect(view.seek).toHaveBeenLastCalledWith(1000);
  });

  it('gives a new view the time, and loops the clip', () => {
    setDemoTimes(0, 60_000);
    seek(10_000);
    markClip('from');
    seek(20_000);
    markClip('to');
    setLoop(true);
    const view = driver();
    setDriver(view);
    expect(view.seek).toHaveBeenLastCalledWith(20_000);
    play(true);
    moved(20_010);
    expect(currentTime()).toBe(10_000);
    expect(isRunning()).toBe(true);
  });

  it('reads and writes times from the start of the demo', () => {
    setDemoTimes(5000, 600_000);
    expect(clock(95_500, true)).toBe('1:30.5');
    expect(parseClock('1:30.5')).toBe(95_500);
    expect(parseClock('90')).toBe(95_000);
    for (const wrong of ['', 'a', '1:', '-5', '1:2:3:4']) expect(parseClock(wrong)).toBeNull();
  });
});

describe('demo from an address', () => {
  const none = new AbortController().signal;

  it('takes only https addresses without a password', () => {
    expect(demoNameOf(parseDemoUrl(`${PAGE}/a/my%20match.dm_1`, PAGE))).toBe('my match.dm_1');
    expect(isDemoName('A.DM_1')).toBe(true);
    const wrong = ['x.dm_1', 'http://a.b/x.dm_1', 'javascript:1', 'https://me:pw@a.b/x.dm_1'];
    for (const text of wrong) expect(() => parseDemoUrl(text, PAGE), text).toThrow(/address/);
  });

  it('gives the bytes, and an error for a refusal or a file that is too large', async () => {
    const url = new URL(`${PAGE}/x.dm_1`);
    const answer = (response: Response) => vi.stubGlobal('fetch', async () => response);
    answer(new Response(new Uint8Array([1, 2, 3])));
    expect([...(await fetchDemo(url, () => {}, none))]).toEqual([1, 2, 3]);
    answer(new Response('', { status: 404 }));
    await expect(fetchDemo(url, () => {}, none)).rejects.toThrow('404');
    answer(new Response('x', { headers: { 'content-length': String(MAX_DEMO_BYTES + 1) } }));
    await expect(fetchDemo(url, () => {}, none)).rejects.toThrow('larger');
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(fetchDemo(url, () => {}, none)).rejects.toThrow('CORS');
  });
});

describe('demo map', () => {
  it('puts north up', () => {
    const matrix = areaMatrix({ minX: -100, minY: -100, span: 200, top: 0 });
    expect(project(matrix, -100, 100)).toEqual([0, 0]);
    expect(project(matrix, 100, -100)).toEqual([1, 1]);
  });

  it('lets the stock map stand in for a fixed one', async () => {
    expect(stockMapOf('mp_toujane_fix_v2')).toBe('mp_toujane');
    expect(stockMapOf('mp_toujane')).toBeNull();
    const open = async () => ({ size: 0, read: async () => new Uint8Array() });
    const paths = ['maps/mp/mp_burgundy.d3dbsp', 'maps/mp/mp_burgundy.gsc'];
    const list = async () => paths.map((path) => ({ path, size: 0, open }));
    const fs = await GameFileSystem.open([{ name: 'test', list }]);
    // Asked again it still says so
    expect(useStandIn(fs, 'mp_burgundy_fix')).toBe('mp_burgundy');
    expect(useStandIn(fs, 'mp_burgundy_fix')).toBe('mp_burgundy');
    expect(fs.exists('maps/mp/mp_burgundy_fix.gsc')).toBe(true);
    expect(useStandIn(fs, 'mp_dawnville_fix')).toBeNull();
    expect(useStandIn(fs, 'mp_burgundy')).toBeNull();
  });
});

it('keeps only known display options', () => {
  expect(readDisplay(null)).toEqual(DISPLAY);
  expect(readDisplay('not json')).toEqual(DISPLAY);
  expect(readDisplay('{"quality":"ultra","hud":"no","gun":false,"other":1}')).toEqual({
    ...DISPLAY,
    gun: false,
  });
});
