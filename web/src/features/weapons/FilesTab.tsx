import { For, createMemo } from 'solid-js';
import { parseMaterial } from '@cod2-web/formats';
import { isFeatureEnabled, navigateTo, type FeatureId } from '../../app/registry';
import { getActiveGameFs, vfsRevision } from '../../lib/sources';
import { CopyButton, RefList, Section, type RefItem } from '../effects/parts';
import { FIELDS } from './fields';
import { scriptLines } from './scripts';
import type { Weapon } from './types';
import { text, type WeaponFile } from './weaponFile';

const inGroup = (group: string) => FIELDS.filter((f) => f.group === group).map((f) => f.name);

interface LinkKind {
  readonly title: string;
  readonly feature: FeatureId;
  readonly fields: readonly string[];
  /** The name on its own page. */
  readonly id: (value: string) => string;
  /** Left out for sound aliases, which are no files. */
  readonly path?: (id: string) => string;
  /** Left out for materials, see openMaterial. */
  readonly query?: (id: string) => string;
}

const SOUND_FIELDS = FIELDS.map((f) => f.name).filter((n) => /Sound(Player|[A-D])?$/.test(n));

const LINKS: readonly LinkKind[] = [
  {
    title: 'Models',
    feature: 'models',
    fields: ['gunModel', 'handModel', 'worldModel', 'projectileModel'],
    id: (v) => v.replace(/^xmodel\//, ''),
    path: (id) => `xmodel/${id}`,
    query: (id) => `inspect=${encodeURIComponent(id)}`,
  },
  {
    title: 'Animations',
    feature: 'anims',
    fields: inGroup('Animations'),
    id: (v) => v,
    path: (id) => `xanim/${id}`,
    query: (id) => `anim=${encodeURIComponent(id)}`,
  },
  {
    title: 'Effects',
    feature: 'effects',
    fields: [
      'viewFlashEffect',
      'worldFlashEffect',
      'shellEjectEffect',
      'lastShotEjectEffect',
      'projExplosionEffect',
      'projTrailEffect',
    ],
    id: (v) => v.replace(/^fx\//, '').replace(/\.efx$/, ''),
    path: (id) => `fx/${id}.efx`,
    query: (id) => `fx=${encodeURIComponent(id)}`,
  },
  {
    title: 'Materials',
    feature: 'textures',
    fields: ['hudIcon', 'modeIcon', 'killIcon', 'reticleCenter', 'reticleSide', 'adsOverlayShader'],
    id: (v) => v,
    path: (id) => `materials/${id}`,
  },
  {
    title: 'Sounds',
    feature: 'sounds',
    fields: SOUND_FIELDS,
    id: (v) => v,
    query: (id) => `alias=${encodeURIComponent(id)}`,
  },
];

/** The Textures page lists images, and which one a material shows is in its file. */
async function openMaterial(id: string): Promise<void> {
  let image = '';
  try {
    const bytes = await getActiveGameFs()?.tryRead(`materials/${id}`);
    if (bytes) {
      const { textures } = parseMaterial(bytes);
      image = (textures.find((t) => t.name === 'colorMap') ?? textures[0])?.image ?? '';
    }
  } catch {
    // The name of the material is searched instead
  }
  navigateTo(
    'textures',
    image
      ? `inspect=${encodeURIComponent(image.toLowerCase())}`
      : `q=${encodeURIComponent(`mat:${id}`)}`,
  );
}

/** Each value once, with all the fields that use it. */
function usedNames(file: WeaponFile, fields: readonly string[], id = (v: string) => v) {
  const out = new Map<string, string[]>();
  for (const field of fields) {
    const name = id(text(file, field).trim().toLowerCase());
    if (name) out.set(name, [...(out.get(name) ?? []), field]);
  }
  return [...out];
}

export function FilesTab(props: { weapon: Weapon }) {
  const links = createMemo(() => {
    vfsRevision();
    const fs = getActiveGameFs();
    return LINKS.filter((kind) => isFeatureEnabled(kind.feature)).map((kind) => ({
      title: kind.title,
      items: usedNames(props.weapon.file, kind.fields, kind.id).map(([name, fields]): RefItem => ({
        name,
        hint: fields.join(' '),
        isMissing: fs && kind.path ? !fs.exists(kind.path(name)) : false,
        onOpen: () =>
          kind.query ? navigateTo(kind.feature, kind.query(name)) : void openMaterial(name),
      })),
    }));
  });
  const lines = createMemo(() => scriptLines(props.weapon));

  return (
    <div class="grid pb-6 xl:grid-cols-2">
      <div class="min-w-0">
        <For each={links()} keyed={(l) => l.title}>
          {(l) => <RefList title={l().title} items={l().items} />}
        </For>
      </div>
      <div class="min-w-0">
        <Section
          title={`Script lines for ${props.weapon.mode === 'mp' ? 'multiplayer' : 'singleplayer'}`}
        >
          <p class="text-[11px] text-text-2">
            {props.weapon.mode === 'mp' ? 'self is a player.' : 'level.player is the player.'}
          </p>
          <For each={lines()} keyed={(l) => l.help}>
            {(line) => (
              <div class="flex items-start gap-2 rounded border border-border bg-bg-1 p-2">
                <div class="min-w-0 flex-1">
                  <code class="block font-mono text-[12px] break-words text-text-0">
                    {line().code}
                  </code>
                  <span class="text-[11px] text-text-2">{line().help}</span>
                </div>
                <CopyButton text={line().code} label="Copy" />
              </div>
            )}
          </For>
        </Section>
      </div>
    </div>
  );
}
