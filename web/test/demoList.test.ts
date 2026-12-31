import { flush } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const opened = vi.fn();
vi.mock('@cod2-web/cgame', async (original) => ({
  ...(await original<object>()),
  DemoPlayback: {
    open: async (bytes: Uint8Array) => {
      opened();
      const report = { start: 0, end: bytes.length * 1000, players: [], rounds: [], kills: [] };
      return { info: { mapname: 'mp_test', snapshots: 1, extras: { report, guns: new Map() } } };
    },
  },
}));
vi.mock('@cod2-studio/analytics', async (original) => ({
  ...(await original<object>()),
  REPORT: 'report',
}));
vi.stubGlobal('requestAnimationFrame', () => 0);
vi.stubGlobal('cancelAnimationFrame', () => {});

const {
  cancelOpen,
  closeDemo,
  demo,
  demos,
  openDemoFiles,
  pickedPlayer,
  setPickedPlayer,
  showDemo,
} = await import('../src/features/demo/store');
const { currentTime, seek } = await import('../src/features/demo/clock');

const file = (name: string, size: number) => new File([new Uint8Array(size)], name);
const names = () => demos().map((d) => d.name);

describe('open demos', () => {
  beforeEach(() => {
    while (demos().length) {
      closeDemo();
      flush();
    }
    opened.mockClear();
  });

  it('keeps every demo, reads each once and shows the first', async () => {
    await openDemoFiles([file('a.dm_1', 10), file('b.dm_1', 20)]);
    flush();
    expect(names()).toEqual(['a.dm_1', 'b.dm_1']);
    expect(demo()?.name).toBe('a.dm_1');
    await openDemoFiles([file('b.dm_1', 20)]);
    flush();
    expect(demo()?.name).toBe('b.dm_1');
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it('opens one more while another is still being read', async () => {
    const first = openDemoFiles([file('a.dm_1', 10)]);
    await Promise.all([first, openDemoFiles([file('b.dm_1', 20)])]);
    flush();
    expect(names()).toEqual(['a.dm_1', 'b.dm_1']);
    expect(demo()?.name).toBe('b.dm_1');
  });

  it('opens nothing that waited when it is cancelled', async () => {
    const waiting = openDemoFiles([file('a.dm_1', 10), file('b.dm_1', 20)]);
    cancelOpen();
    await waiting;
    await openDemoFiles([file('c.dm_1', 30)]);
    flush();
    expect(names()).toEqual(['c.dm_1']);
  });

  it('goes back to the time and the player of a demo', async () => {
    await openDemoFiles([file('a.dm_1', 10), file('b.dm_1', 20)]);
    flush();
    seek(5000);
    setPickedPlayer(3);
    flush();
    showDemo(demos()[1]);
    flush();
    expect([currentTime(), pickedPlayer()]).toEqual([0, null]);
    showDemo(demos()[0]);
    flush();
    expect([currentTime(), pickedPlayer()]).toEqual([5000, 3]);
  });

  it('shows the next one when one is closed', async () => {
    await openDemoFiles([file('a.dm_1', 1), file('b.dm_1', 2), file('c.dm_1', 3)]);
    flush();
    closeDemo();
    flush();
    expect(demo()?.name).toBe('b.dm_1');
    expect(names()).toEqual(['b.dm_1', 'c.dm_1']);
  });
});
