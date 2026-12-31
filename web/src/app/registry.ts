import { createSignal } from 'solid-js';

export type FeatureId =
  | 'textures'
  | 'models'
  | 'effects'
  | 'anims'
  | 'sounds'
  | 'weapons'
  | 'menus'
  | 'demo'
  | 'studio';

export interface FeatureDef {
  readonly id: FeatureId;
  readonly path: string;
  readonly aliases: readonly string[];
  readonly label: string;
  readonly description: string;
  readonly enabled: boolean;
}

export const FEATURES: readonly FeatureDef[] = [
  {
    id: 'textures',
    path: '/textures',
    aliases: ['/iwi-gallery', '/'],
    label: 'Textures',
    description: 'IWI v5 texture gallery and technical inspector',
    enabled: true,
  },
  {
    id: 'models',
    path: '/models',
    aliases: ['/xmodel-gallery'],
    label: 'Models',
    description: 'XModel v20 catalog and CoD2 3D Studio',
    enabled: true,
  },
  {
    id: 'effects',
    path: '/effects',
    aliases: ['/fx', '/fx-gallery'],
    label: 'Effects',
    description: 'Real-time .efx particle previewer and live editor',
    enabled: true,
  },
  {
    id: 'anims',
    path: '/anims',
    aliases: ['/animations'],
    label: 'Animations',
    description: 'XAnim browser, model playback, notetracks, and effect-on-note testing',
    enabled: true,
  },
  {
    id: 'sounds',
    path: '/sounds',
    aliases: [],
    label: 'Sounds',
    description: 'Sound aliases and sound files: listen, distances, and script lines',
    enabled: true,
  },
  {
    id: 'weapons',
    path: '/weapons',
    aliases: [],
    label: 'Weapons',
    description: 'Weapon files: damage, fire rate, reload, compare, and edit',
    enabled: true,
  },
  {
    id: 'menus',
    path: '/menus',
    aliases: ['/menu'],
    label: 'Menus',
    description: 'Menu files drawn like in the game, with a live editor and checks',
    enabled: true,
  },
  {
    id: 'demo',
    path: '/demo',
    aliases: ['/demos'],
    label: 'Demo Viewer',
    description: 'Watch a demo from above and in 3D, with the scoreboard, rounds and kills',
    enabled: true,
  },
  {
    id: 'studio',
    path: '/studio',
    aliases: ['/mvm'],
    label: 'Movie Studio',
    description: 'CoD2MVM fragmovie studio (parked)',
    enabled: false,
  },
];

export const ENABLED_FEATURES: readonly FeatureDef[] = FEATURES.filter((f) => f.enabled);

export interface ResolvedRoute {
  readonly feature: FeatureId;
  readonly matchedPath: string;
  readonly inlineAssetId: string | null;
}

export function normalizePathname(pathname: string): string {
  const trimmed = pathname.trim().replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed.toLowerCase();
}

export function isFeatureEnabled(id: FeatureId): boolean {
  return FEATURES.some((f) => f.id === id && f.enabled);
}

export function featureById(id: FeatureId): FeatureDef {
  return FEATURES.find((f) => f.id === id) ?? FEATURES[0];
}

/** A malformed escape (`/textures/%`) stays as it is instead of throwing. */
function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Resolves any canonical path, first-class alias (`/iwi-gallery`, `/xmodel-gallery`, `/fx`),
 * or inline asset route (`/models/<id>`, `/textures/<id>`) to its workspace feature.
 */
export function resolveFeaturePath(pathname: string, includeDisabled = false): ResolvedRoute {
  const norm = normalizePathname(pathname);
  const pool = includeDisabled ? FEATURES : ENABLED_FEATURES;
  const fallback = pool[0] ?? FEATURES[0];

  for (const feat of pool) {
    const candidates = [feat.path, ...feat.aliases];
    for (const candidate of candidates) {
      if (norm === candidate) {
        return {
          feature: feat.id,
          matchedPath: candidate === '/' ? feat.path : candidate,
          inlineAssetId: null,
        };
      }
      if (candidate !== '/' && norm.startsWith(`${candidate}/`)) {
        const rest = safeDecode(norm.slice(candidate.length + 1));
        return {
          feature: feat.id,
          matchedPath: candidate,
          inlineAssetId: rest || null,
        };
      }
    }
  }

  return {
    feature: fallback.id,
    matchedPath: fallback.path,
    inlineAssetId: null,
  };
}

/**
 * Normalizes legacy `?view=<id>` into `?inspect=<id>` and preserves existing search params.
 */
export function normalizeLegacySearch(search: string, inlineAssetId: string | null): string {
  const params = new URLSearchParams(search);
  const legacyView = params.get('view');
  if (legacyView && !params.has('inspect') && !params.has('fx') && !params.has('anim')) {
    params.set('inspect', legacyView);
    params.delete('view');
  }
  if (inlineAssetId && !params.has('inspect') && !params.has('fx') && !params.has('anim')) {
    params.set('inspect', inlineAssetId);
  }
  const str = params.toString();
  return str ? `?${str}` : '';
}

function readBrowserRoute(): { feature: FeatureId; path: string } {
  if (typeof window === 'undefined') {
    return { feature: 'textures', path: '/textures' };
  }
  const resolved = resolveFeaturePath(window.location.pathname, false);
  return {
    feature: resolved.feature,
    path: resolved.matchedPath,
  };
}

const initial = readBrowserRoute();
const [activeFeature, setActiveFeature] = createSignal<FeatureId>(initial.feature);
const [activePath, setActivePath] = createSignal<string>(initial.path);
const [navigationRevision, setNavigationRevision] = createSignal<number>(0);

export { activeFeature, activePath, navigationRevision };

export function navigateTo(id: FeatureId, query?: string, preferredPath?: string): void {
  const def = featureById(id);
  const target = def.enabled ? def : (ENABLED_FEATURES[0] ?? FEATURES[0]);
  const current = readBrowserRoute();
  const nextPath =
    preferredPath && [target.path, ...target.aliases].includes(preferredPath)
      ? preferredPath
      : current.feature === target.id && [target.path, ...target.aliases].includes(current.path)
        ? current.path
        : target.path;

  const cleanQuery = query ? (query.startsWith('?') ? query : `?${query}`) : '';
  const url = `${nextPath}${cleanQuery}`;

  if (typeof window !== 'undefined') {
    if (window.location.pathname + window.location.search !== url) {
      window.history.pushState(null, '', url);
    }
  }

  setActiveFeature(target.id);
  setActivePath(nextPath);
  setNavigationRevision((n) => n + 1);
}

export function syncBrowserRoute(): void {
  if (typeof window === 'undefined') return;
  const resolved = resolveFeaturePath(window.location.pathname, false);
  const nextSearch = normalizeLegacySearch(window.location.search, resolved.inlineAssetId);
  const nextUrl = `${resolved.matchedPath}${nextSearch}`;

  if (
    window.location.pathname !== '/' &&
    window.location.pathname + window.location.search !== nextUrl
  ) {
    window.history.replaceState(null, '', nextUrl);
  } else if (window.location.pathname === '/' && nextSearch) {
    window.history.replaceState(null, '', `${resolved.matchedPath}${nextSearch}`);
  }

  setActiveFeature(resolved.feature);
  setActivePath(resolved.matchedPath);
  setNavigationRevision((n) => n + 1);
}

let popstateBound = false;

export function bindRouterListener(): void {
  if (typeof window === 'undefined' || popstateBound) return;
  popstateBound = true;
  syncBrowserRoute();
  window.addEventListener('popstate', () => {
    syncBrowserRoute();
  });
}
