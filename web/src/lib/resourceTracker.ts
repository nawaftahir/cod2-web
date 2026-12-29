export interface Disposable {
  dispose(): void;
}

export interface TrackerCounts {
  readonly disposables: number;
  readonly objectUrls: number;
  readonly cleanups: number;
}

/**
 * Deterministic lifecycle tracker for Three.js GPU objects (geometries, materials,
 * textures, render targets), browser Object URLs, and arbitrary cleanup callbacks.
 */
export class ResourceTracker {
  private readonly disposables = new Set<Disposable>();
  private readonly objectUrls = new Set<string>();
  private readonly cleanups = new Set<() => void>();

  track<T extends Disposable>(resource: T): T {
    this.disposables.add(resource);
    return resource;
  }

  untrack(resource: Disposable): void {
    this.disposables.delete(resource);
  }

  trackObjectUrl(url: string): string {
    this.objectUrls.add(url);
    return url;
  }

  revokeObjectUrl(url: string): void {
    if (!this.objectUrls.delete(url)) return;
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }

  addCleanup(fn: () => void): () => void {
    this.cleanups.add(fn);
    return fn;
  }

  counts(): TrackerCounts {
    return {
      disposables: this.disposables.size,
      objectUrls: this.objectUrls.size,
      cleanups: this.cleanups.size,
    };
  }

  dispose(): void {
    for (const fn of this.cleanups) {
      try {
        fn();
      } catch {
        // Continue disposing remaining resources.
      }
    }
    this.cleanups.clear();

    for (const resource of this.disposables) {
      try {
        resource.dispose();
      } catch {
        // Continue disposing remaining resources.
      }
    }
    this.disposables.clear();

    for (const url of this.objectUrls) {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    }
    this.objectUrls.clear();
  }
}
