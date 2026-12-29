import { For, Show } from 'solid-js';
import { efxName, efxPath, type EfxElement, type EfxRange } from '@cod2-web/formats';
import { navigateTo } from '../../app/registry';
import { previewNote } from './elements';
import { ownEffects } from './ownEffects';
import { BUTTON, RefList } from './parts';
import {
  effectSource,
  hiddenElements,
  inspectedElement,
  isElementShown,
  selectedElement,
  setSelectedElement,
  showAllElements,
  shownElements,
  soloElement,
  telemetry,
  toggleHidden,
  toggleSolo,
} from './stageStore';
import { setSelectedEffectId } from './store';

const round = (n: number) => String(Number(n.toFixed(2)));

function formatRange({ min, max }: EfxRange, unit = ''): string {
  return min === max ? round(min) + unit : `${round(min)} to ${round(max)}${unit}`;
}

const isSet = (r: EfxRange) => r.min !== 0 || r.max !== 0;

/** The values worth reading: the ones an element leaves at the game's default are left out. */
function elementFacts(el: EfxElement): readonly (readonly [string, string])[] {
  const axis = (k: number) => formatRange({ min: el.origin.min[k], max: el.origin.max[k] });
  const hasOrigin = [...el.origin.min, ...el.origin.max].some((n) => n !== 0);
  const facts: (readonly [string, string])[] = [
    ['Count', formatRange(el.count)],
    ['Life', formatRange(el.life, ' ms')],
  ];
  if (isSet(el.delay)) facts.push(['Delay', formatRange(el.delay, ' ms')]);
  if (isSet(el.gravity)) facts.push(['Gravity', formatRange(el.gravity)]);
  if (isSet(el.bounce)) facts.push(['Bounce', formatRange(el.bounce)]);
  if (isSet(el.rotation)) facts.push(['Rotation', formatRange(el.rotation, '\u00b0')]);
  if (isSet(el.spawnRange)) facts.push(['Seen from', formatRange(el.spawnRange, ' units')]);
  if (hasOrigin) facts.push(['Offset', `${axis(0)}, ${axis(1)}, ${axis(2)}`]);
  if (el.type === 'Emitter' && el.emitFx.length > 0) {
    facts.push(['Emits every', formatRange(el.density, ' units')]);
  }
  return facts;
}

function ElementRow(props: { el: EfxElement; index: number }) {
  const live = () => telemetry().byElement.get(props.index) ?? 0;
  return (
    <div
      class={`flex items-center gap-1.5 border-b border-border px-3 py-1 ${
        selectedElement() === props.index ? 'bg-bg-3' : 'hover:bg-bg-2'
      } ${isElementShown(props.index) ? '' : 'opacity-50'}`}
    >
      <button
        type="button"
        onClick={() => setSelectedElement(props.index)}
        class="flex min-w-0 flex-1 items-center gap-2 text-left text-[12px]"
      >
        <span class="w-20 shrink-0 truncate font-mono text-[11px] text-accent">
          {props.el.type === 'OrientedParticle' ? 'Oriented' : props.el.type}
        </span>
        <span class="min-w-0 flex-1 truncate text-text-0">{props.el.name || 'unnamed'}</span>
        <span title="Alive right now" class="tabular font-mono text-[11px] text-green">
          {live() || ''}
        </span>
      </button>
      <Show
        when={!previewNote(props.el)}
        fallback={
          <span title={previewNote(props.el) ?? ''} class="text-[11px] text-text-2">
            not shown
          </span>
        }
      >
        <button
          type="button"
          aria-pressed={hiddenElements().has(props.index) ? 'true' : 'false'}
          title="Leave this part out"
          onClick={() => toggleHidden(props.index)}
          class={BUTTON}
        >
          Hide
        </button>
        <button
          type="button"
          aria-pressed={soloElement() === props.index ? 'true' : 'false'}
          title="Show only this part"
          onClick={() => toggleSolo(props.index)}
          class={BUTTON}
        >
          Solo
        </button>
      </Show>
    </div>
  );
}

function isMissing(path: string): boolean {
  const source = effectSource();
  return source.state === 'ready' && !source.fs.exists(path) && !ownEffects().has(path);
}

function ElementDetails(props: { el: EfxElement }) {
  const effects = () =>
    (
      [
        ['plays', props.el.playFx],
        ['emits', props.el.emitFx],
        ['on impact', props.el.impactFx],
        ['on death', props.el.deathFx],
      ] as const
    ).flatMap(([hint, paths]) =>
      paths.map((path) => ({
        name: efxName(path),
        hint,
        isMissing: isMissing(efxPath(path)),
        onOpen: () => setSelectedEffectId(efxName(path)),
      })),
    );
  const models = () => props.el.models.map((m) => m.replace(/^xmodel\//i, ''));

  return (
    <div class="divide-y divide-border">
      <div class="p-3 text-[12px]">
        <Show when={previewNote(props.el)}>
          <p class="mb-2 text-accent">{previewNote(props.el)}</p>
        </Show>
        <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <For each={elementFacts(props.el)}>
            {([label, value]) => (
              <>
                <dt class="text-text-2">{label}</dt>
                <dd class="tabular font-mono text-text-0">{value}</dd>
              </>
            )}
          </For>
        </dl>
        <Show when={props.el.flags.size + props.el.spawnFlags.size > 0}>
          <p class="mt-2 font-mono text-[11px] text-text-1">
            {[...props.el.flags, ...props.el.spawnFlags].join(' ')}
          </p>
        </Show>
      </div>
      <RefList
        title="Materials"
        items={props.el.materials.map((name) => ({
          name,
          isMissing: isMissing(`materials/${name}`),
          onOpen: () => navigateTo('textures', `q=mat:${encodeURIComponent(name)}`),
        }))}
      />
      <RefList
        title="Models"
        items={models().map((name) => ({
          name,
          isMissing: isMissing(`xmodel/${name}`),
          onOpen: () => navigateTo('models', `inspect=${encodeURIComponent(name)}`),
        }))}
      />
      <RefList title="Effects" items={effects()} />
    </div>
  );
}

export function ElementInspector() {
  return (
    <div class="min-h-0 flex-1 overflow-y-auto">
      <Show when={soloElement() !== null || hiddenElements().size > 0}>
        <div class="border-b border-border px-3 py-2">
          <button
            type="button"
            title="Undo every Hide and Solo"
            onClick={() => showAllElements()}
            class={BUTTON}
          >
            Show all elements
          </button>
        </div>
      </Show>
      <For
        each={shownElements()}
        fallback={<p class="p-6 text-center text-[12px] text-text-2">No elements.</p>}
      >
        {(el, i) => <ElementRow el={el} index={i()} />}
      </For>
      <Show when={inspectedElement()}>{(el) => <ElementDetails el={el()} />}</Show>
    </div>
  );
}
