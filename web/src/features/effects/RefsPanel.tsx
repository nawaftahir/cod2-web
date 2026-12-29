import { For, Show } from 'solid-js';
import { isFeatureEnabled, navigateTo } from '../../app/registry';
import { BUTTON, CopyButton, RefList, Section } from './parts';
import { effectParents, effectsById, setSelectedEffectId } from './store';
import type { EffectEntry } from './types';

const MAX_TREE_DEPTH = 6;

interface TreeRow {
  readonly id: string;
  readonly depth: number;
  readonly isMissing: boolean;
}

/** The effects an effect plays and the ones those play. One that plays itself is not followed again. */
export function effectTree(
  root: EffectEntry,
  byId: ReadonlyMap<string, EffectEntry>,
): readonly TreeRow[] {
  const rows: TreeRow[] = [];
  const visit = (entry: EffectEntry, path: readonly string[]) => {
    for (const id of entry.children) {
      const child = byId.get(id);
      rows.push({ id, depth: path.length - 1, isMissing: !child });
      if (child && !path.includes(id) && path.length < MAX_TREE_DEPTH) visit(child, [...path, id]);
    }
  };
  visit(root, [root.idLower]);
  return rows;
}

/** Key of `level._effect` for an effect. */
function gscKey(id: string): string {
  return (id.split('/').pop() ?? id).replace(/\W/g, '_').toLowerCase();
}

export function RefsPanel(props: { entry: EffectEntry }) {
  const tree = () => effectTree(props.entry, effectsById());
  const parents = () => effectParents().get(props.entry.idLower) ?? [];
  const loopSeconds = () => (props.entry.loopDelayMs > 0 ? props.entry.loopDelayMs / 1000 : 1);

  return (
    <div class="flex min-h-0 flex-1 flex-col divide-y divide-border overflow-y-auto">
      <Section title="Copy for GSC">
        <div class="flex flex-wrap gap-1.5">
          <CopyButton
            label="loadfx"
            text={`level._effect["${gscKey(props.entry.id)}"] = loadfx("${props.entry.file}");`}
          />
          <CopyButton
            label="playfx"
            text={`playfx(level._effect["${gscKey(props.entry.id)}"], origin, anglesToForward(angles), anglesToUp(angles));`}
          />
          <CopyButton
            label="loopfx"
            text={`maps\\mp\\_fx::loopfx("${gscKey(props.entry.id)}", origin, ${loopSeconds()});`}
          />
          <Show when={isFeatureEnabled('anims')}>
            <button
              type="button"
              title="Open Animations with this effect ready to attach to a notetrack"
              onClick={() => navigateTo('anims', `fx=${encodeURIComponent(props.entry.id)}`)}
              class={BUTTON}
            >
              Try on an animation
            </button>
          </Show>
        </div>
      </Section>

      <Show when={tree().length > 0}>
        <Section title="Plays">
          <For each={tree()}>
            {(row) => (
              <button
                type="button"
                title="Show this effect"
                onClick={() => setSelectedEffectId(row.id)}
                style={{ 'padding-left': `${row.depth * 14}px` }}
                class={`truncate text-left font-mono text-[11px] hover:text-accent ${
                  row.isMissing ? 'text-red' : 'text-text-0'
                }`}
              >
                {row.id}
                {row.isMissing ? ' (missing)' : ''}
              </button>
            )}
          </For>
        </Section>
      </Show>

      <RefList
        title="Played by"
        items={parents().map((id) => ({ name: id, onOpen: () => setSelectedEffectId(id) }))}
      />
      <RefList
        title="Textures"
        items={props.entry.texs.map((name) => ({
          name,
          onOpen: () => navigateTo('textures', `inspect=${encodeURIComponent(name)}`),
        }))}
      />
      <RefList
        title="Materials"
        items={props.entry.mats.map((name) => ({
          name,
          onOpen: () => navigateTo('textures', `q=mat:${encodeURIComponent(name)}`),
        }))}
      />
      <RefList
        title="Models"
        items={props.entry.models.map((name) => ({
          name,
          onOpen: () => navigateTo('models', `inspect=${encodeURIComponent(name)}`),
        }))}
      />
      <Show when={props.entry.maps.length > 0}>
        <Section title={`Stock maps (${props.entry.maps.length})`}>
          <p class="font-mono text-[11px] text-text-1">{props.entry.maps.join(', ')}</p>
        </Section>
      </Show>
    </div>
  );
}
