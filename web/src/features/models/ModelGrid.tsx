import { Show } from 'solid-js';
import { CardGrid, type CardSpec } from '../../components/CardGrid';
import { modelListKey } from './store';
import type { ModelCardDensity, ModelEntry } from './types';

const DENSITY_SPEC: Record<ModelCardDensity, CardSpec> = {
  sm: { minCol: 176, thumbH: 132, footerH: 50 },
  md: { minCol: 224, thumbH: 168, footerH: 52 },
  lg: { minCol: 288, thumbH: 216, footerH: 54 },
};

function formatTris(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k tris`;
  return `${n} tris`;
}

export function ModelGrid(props: {
  items: readonly ModelEntry[];
  density: ModelCardDensity;
  onSelect: (id: string) => void;
}) {
  return (
    <CardGrid
      items={props.items}
      spec={DENSITY_SPEC[props.density]}
      listKey={modelListKey()}
      thumbClass="bg-[radial-gradient(circle_at_50%_40%,#1b212c_0%,#0c0f14_100%)]"
      thumbSize={[384, 288]}
      title={(item) => `${item.id} (${item.tris.toLocaleString()} tris, ${item.lods.length} LODs)`}
      meta={(item) => (
        <>
          <span>{formatTris(item.tris)}</span>
          <span>·</span>
          <span>
            {item.lods.length} {item.lods.length === 1 ? 'LOD' : 'LODs'}
          </span>
          <Show when={item.skinned}>
            <span>·</span>
            <span class="text-cyan">{item.bones}b</span>
          </Show>
          <Show when={!item.skinned && item.tags > 0}>
            <span>·</span>
            <span>{item.tags}t</span>
          </Show>
        </>
      )}
      onSelect={(id) => props.onSelect(id)}
    />
  );
}
