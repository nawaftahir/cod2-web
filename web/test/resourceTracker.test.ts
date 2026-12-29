import { describe, expect, it } from 'vitest';
import { ResourceTracker } from '../src/lib/resourceTracker';

describe('ResourceTracker', () => {
  it('disposes tracked resources and cleanups once and resets counts to zero', () => {
    const tracker = new ResourceTracker();
    let disposedA = 0;
    let disposedB = 0;
    let cleaned = 0;

    const a = tracker.track({
      dispose() {
        disposedA++;
      },
    });
    tracker.track({
      dispose() {
        disposedB++;
      },
    });
    tracker.addCleanup(() => {
      cleaned++;
    });

    expect(tracker.counts()).toEqual({ disposables: 2, objectUrls: 0, cleanups: 1 });

    tracker.untrack(a);
    expect(tracker.counts().disposables).toBe(1);

    tracker.dispose();
    expect(disposedA).toBe(0);
    expect(disposedB).toBe(1);
    expect(cleaned).toBe(1);
    expect(tracker.counts()).toEqual({ disposables: 0, objectUrls: 0, cleanups: 0 });

    // Double dispose is a safe no-op
    tracker.dispose();
    expect(disposedB).toBe(1);
    expect(cleaned).toBe(1);
  });
});
