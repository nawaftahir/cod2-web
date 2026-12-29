import { Show } from 'solid-js';
import { CardGrid, type CardSpec } from '../../components/CardGrid';
import { textureListKey } from './store';
import type { BackdropMode, CardDensity, TextureEntry } from './types';

const DENSITY_SPEC: Record<CardDensity, CardSpec> = {
  sm: { minCol: 148, thumbH: 112, footerH: 48 },
  md: { minCol: 192, thumbH: 148, footerH: 50 },
  lg: { minCol: 248, thumbH: 196, footerH: 52 },
};

function stageBackdropClass(mode: BackdropMode): string {
  if (mode === 'checker') return 'bg-checker';
  if (mode === 'light') return 'bg-[#e6e9ef]';
  if (mode === 'mid') return 'bg-[#6b7280]';
  return 'bg-[#090b0e]';
}

function alphaText(mode: number): string {
  if (mode === 1) return 'Cutout';
  if (mode === 2) return 'Alpha';
  return '';
}

export function TextureGrid(props: {
  items: readonly TextureEntry[];
  density: CardDensity;
  backdrop: BackdropMode;
  onSelect: (id: string) => void;
}) {
  return (
    <CardGrid
      items={props.items}
      spec={DENSITY_SPEC[props.density]}
      listKey={textureListKey()}
      thumbClass={stageBackdropClass(props.backdrop)}
      thumbSize={[256, 256]}
      title={(item) => `${item.id} (${item.w}x${item.h} ${item.fmtName})`}
      meta={(item) => (
        <>
          <span>
            {item.w}x{item.h}
          </span>
          <span>·</span>
          <span>{item.fmtName}</span>
          <Show when={item.cube}>
            <span>·</span>
            <span class="text-cyan">Cube</span>
          </Show>
          <Show when={!item.cube && alphaText(item.alphaMode)}>
            {(label) => (
              <>
                <span>·</span>
                <span>{label()}</span>
              </>
            )}
          </Show>
        </>
      )}
      onSelect={(id) => props.onSelect(id)}
    />
  );
}
