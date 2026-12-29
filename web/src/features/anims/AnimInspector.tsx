import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import type { SkeletonBone } from '@cod2-web/renderer';
import { navigateTo } from '../../app/registry';
import { allModels } from '../models/store';
import type { ModelEntry, XAnimIndexEntry } from '../models/types';
import { customEffectIndexing } from '../../lib/customEffects';
import {
  allEffects,
  effectsById,
  effectsError,
  effectsStatus,
  loadEffectsManifest,
} from '../effects/store';
import { BUTTON, CopyButton, FIELD, Section } from '../effects/parts';
import {
  buildAnimGscSnippets,
  START_NOTE_TOKEN,
  suggestTagForNote,
  type NoteEffectBinding,
} from './noteTriggers';
import {
  activeBindings,
  addNoteBinding,
  compatibleModels,
  prefillEffectId,
  removeNoteBinding,
  setPrefillEffectId,
  setSelectedModelId,
} from './store';

const MAX_EFFECT_OPTIONS = 400;

type AnimTab = 'notes' | 'model' | 'script';

const TABS: readonly { readonly id: AnimTab; readonly label: string; readonly title: string }[] = [
  { id: 'notes', label: 'Notes & FX', title: 'Notetracks and test effects played when they fire' },
  { id: 'model', label: 'Model', title: 'Choose which model plays this animation' },
  { id: 'script', label: 'Script & Info', title: 'Copy GSC lines and inspect bones' },
];

const SCRIPTS = [
  { id: 'playFx', text: 'Play the effect' },
  { id: 'playAnim', text: 'Play the animation, with the effect on its note' },
  { id: 'query', text: 'Length and notes' },
] as const;

export function AnimInspector(props: {
  anim: XAnimIndexEntry;
  model: ModelEntry | null;
  modelBones: readonly SkeletonBone[];
  lastFiredNote: string | null;
  onSeekToNote: (timeFrac: number) => void;
  onTestBinding: (binding: NoteEffectBinding) => void;
}) {
  const [tab, setTab] = createSignal<AnimTab>('notes');
  const [pickedNote, setPickedNote] = createSignal<string>(START_NOTE_TOKEN);
  const [pickedTag, setPickedTag] = createSignal<string>('');
  const [effectFilter, setEffectFilter] = createSignal<string>('');
  const [pickedEffect, setPickedEffect] = createSignal<string>('');
  const [modelScope, setModelScope] = createSignal<'fit' | 'all'>('fit');
  const [modelFilter, setModelFilter] = createSignal<string>('');

  const uniqueNotes = createMemo(() => [...new Set(props.anim.notes.map((n) => n.name))]);

  const sortedBoneNames = createMemo(() => {
    const names = props.modelBones.map((b) => b.name).filter(Boolean);
    const tags = names.filter((n) => n.toLowerCase().startsWith('tag_')).toSorted();
    const rest = names.filter((n) => !n.toLowerCase().startsWith('tag_')).toSorted();
    return [...tags, ...rest];
  });

  const matchingEffects = createMemo(() => {
    const q = effectFilter().trim().toLowerCase();
    const list = allEffects()
      .filter((e) => !q || e.idLower.includes(q) || e.pretty.toLowerCase().includes(q))
      .slice(0, MAX_EFFECT_OPTIONS);
    const picked = allEffects().find((e) => e.id === pickedEffect());
    return picked && !list.includes(picked) ? [picked, ...list] : list;
  });

  // Keep sensible defaults when switching animations or arriving from /effects?fx=...
  createEffect(
    () => props.anim.id,
    () => {
      const note = uniqueNotes()[0] ?? START_NOTE_TOKEN;
      setPickedNote(note);
      setPickedTag(suggestTagForNote(note, sortedBoneNames()));
    },
  );

  createEffect(
    () => ({ note: pickedNote(), bones: sortedBoneNames() }),
    ({ note, bones }) => {
      if (bones.length === 0) return;
      if (!bones.includes(pickedTag())) {
        setPickedTag(suggestTagForNote(note, bones));
      }
    },
  );

  createEffect(
    () => ({ prefill: prefillEffectId(), effects: allEffects() }),
    ({ prefill, effects }) => {
      const wanted = prefill && effects.find((e) => e.idLower === prefill.toLowerCase());
      if (wanted) {
        setPickedEffect(wanted.id);
        setPrefillEffectId(null);
        return;
      }
      if (!pickedEffect() && effects.length > 0) {
        const flash = effects.find((e) => e.idLower.includes('muzzleflash'));
        setPickedEffect(flash?.id ?? effects[0].id);
      }
    },
  );

  const visibleModels = createMemo(() => {
    const q = modelFilter().trim().toLowerCase();
    if (modelScope() === 'fit') {
      const list = compatibleModels();
      const filtered = q
        ? list.filter(
            (m) => m.model.idLower.includes(q) || m.model.pretty.toLowerCase().includes(q),
          )
        : list;
      return filtered.slice(0, 120).map((m) => ({
        model: m.model,
        hint: `${m.matchedBones}/${m.totalAnimBones} bones`,
      }));
    }
    const list = allModels();
    const filtered = q
      ? list.filter((m) => m.idLower.includes(q) || m.pretty.toLowerCase().includes(q))
      : list;
    return filtered.slice(0, 120).map((model) => ({
      model,
      hint: `${model.bones} bones`,
    }));
  });

  const activeSnippetTarget = createMemo(() => {
    const firstBinding = activeBindings()[0];
    return {
      note: firstBinding?.noteName ?? pickedNote(),
      tag: firstBinding?.tag ?? pickedTag(),
      fx: firstBinding?.effectId ?? (pickedEffect() || null),
    };
  });

  const snippets = createMemo(() => {
    const t = activeSnippetTarget();
    return buildAnimGscSnippets({
      animId: props.anim.id,
      looping: props.anim.looping,
      isHuman: props.anim.boneSet.has('j_spine4') || props.anim.boneSet.has('j_hip_le'),
      noteName: t.note,
      tag: t.tag,
      effectId: t.fx,
    });
  });

  const bindingProblem = (b: NoteEffectBinding): string | null => {
    if (effectsStatus() === 'ready' && !customEffectIndexing()) {
      if (!effectsById().has(b.effectId.toLowerCase())) return 'This effect no longer exists.';
    }
    const bones = sortedBoneNames();
    return b.tag && bones.length > 0 && !bones.includes(b.tag)
      ? 'This model does not have the tag, so it plays at the origin.'
      : null;
  };

  const handleAddBinding = () => {
    const fx = pickedEffect().trim();
    if (!fx) return;
    addNoteBinding(props.anim.id, pickedNote(), pickedTag(), fx);
  };

  return (
    <aside class="flex shrink-0 flex-col border-border bg-bg-1 max-lg:border-t lg:w-96 lg:border-l">
      <div role="tablist" aria-label="Animation details" class="flex border-b border-border">
        <For each={TABS}>
          {(item) => (
            <button
              type="button"
              role="tab"
              title={item.title}
              aria-selected={tab() === item.id ? 'true' : 'false'}
              onClick={() => setTab(item.id)}
              class="h-9 flex-1 border-b-2 border-transparent text-[12px] text-text-2 hover:text-text-0 aria-selected:border-accent aria-selected:text-text-0"
            >
              {item.label}
              {item.id === 'notes' && activeBindings().length > 0
                ? ` (${activeBindings().length})`
                : ''}
            </button>
          )}
        </For>
      </div>

      <Show when={tab() === 'notes'}>
        <div class="flex min-h-0 flex-1 flex-col divide-y divide-border overflow-y-auto">
          <p class="px-3 py-2.5 text-[11px] leading-relaxed text-text-1">
            An <span class="font-mono text-text-0">.xanim</span> holds bone movement and named notes
            at specific frames. It holds <strong class="text-text-0">no</strong> effects or sounds:
            scripts and weapon files decide what a note plays.
          </p>

          <Section title={`Notetracks (${props.anim.notes.length})`}>
            <Show
              when={props.anim.notes.length > 0}
              fallback={
                <p class="text-[11px] text-text-2">
                  This animation has no notetracks. You can still test an effect at frame 0 below.
                </p>
              }
            >
              <div class="divide-y divide-border rounded border border-border bg-bg-0">
                <For each={props.anim.notes}>
                  {(note) => (
                    <button
                      type="button"
                      title="Jump the timeline to this note"
                      onClick={() => props.onSeekToNote(note.time)}
                      class={`flex w-full items-center justify-between gap-2 px-2 py-1 text-left font-mono text-[11px] hover:bg-bg-2 ${
                        props.lastFiredNote === note.name ? 'text-accent' : 'text-text-0'
                      }`}
                    >
                      <span class="truncate text-cyan">{note.name}</span>
                      <span class="tabular shrink-0 text-text-2">
                        f{note.frame} · {(note.time * props.anim.duration).toFixed(2)}s
                      </span>
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </Section>

          <Section title="Try an effect on a note">
            <div class="flex flex-col gap-1.5">
              <label class="flex flex-col gap-0.5 text-[11px] text-text-2">
                <span>When note fires</span>
                <select
                  aria-label="Note trigger"
                  title="Pick which note starts the effect"
                  value={pickedNote()}
                  onChange={(e) => {
                    const next = e.currentTarget.value;
                    setPickedNote(next);
                    const suggested = suggestTagForNote(next, sortedBoneNames());
                    if (suggested) setPickedTag(suggested);
                  }}
                  class={FIELD}
                >
                  <For each={uniqueNotes()}>{(name) => <option value={name}>{name}</option>}</For>
                  <option value={START_NOTE_TOKEN}>Start of animation (frame 0)</option>
                </select>
              </label>

              <label class="flex flex-col gap-0.5 text-[11px] text-text-2">
                <span>Tag / bone on model</span>
                <select
                  aria-label="Target bone or tag"
                  title="Bone or tag where the effect spawns and follows"
                  value={pickedTag()}
                  onChange={(e) => setPickedTag(e.currentTarget.value)}
                  class={FIELD}
                >
                  <option value="">Model origin</option>
                  <For each={sortedBoneNames()}>
                    {(bone) => <option value={bone}>{bone}</option>}
                  </For>
                </select>
              </label>

              <label class="flex flex-col gap-0.5 text-[11px] text-text-2">
                <span>Effect (.efx, stock / mod / yours)</span>
                <input
                  type="search"
                  placeholder="Filter effects (e.g. muzzle, smoke, blood)..."
                  title="Filter available effects"
                  value={effectFilter()}
                  onInput={(e) => setEffectFilter(e.currentTarget.value)}
                  class={FIELD}
                />
              </label>

              <div class="flex gap-1.5">
                <select
                  aria-label="Effect to play"
                  title="Choose an effect to play on this note"
                  value={pickedEffect()}
                  onChange={(e) => {
                    setPrefillEffectId(null);
                    setPickedEffect(e.currentTarget.value);
                  }}
                  class={`${FIELD} flex-1 font-mono`}
                >
                  <For each={matchingEffects()}>
                    {(fx) => (
                      <option value={fx.id}>
                        {fx.isOwn ? '[Yours] ' : fx.isCustom ? '[Mod] ' : ''}
                        {fx.id}
                      </option>
                    )}
                  </For>
                </select>
                <button
                  type="button"
                  title="Play this effect whenever the animation reaches the chosen note"
                  onClick={handleAddBinding}
                  class={`${BUTTON} border-accent/60 text-accent`}
                >
                  Add
                </button>
              </div>
            </div>

            <Show when={effectsStatus() === 'error'}>
              <div class="flex items-center gap-2 text-[11px] text-red">
                <span class="min-w-0 flex-1 break-words">
                  The list of effects could not be loaded. {effectsError()}
                </span>
                <button
                  type="button"
                  title="Try loading the list of effects again"
                  onClick={() => void loadEffectsManifest()}
                  class={BUTTON}
                >
                  Retry
                </button>
              </div>
            </Show>
            <Show
              when={effectsStatus() === 'ready' && !customEffectIndexing() && prefillEffectId()}
            >
              {(id) => (
                <p class="text-[11px] text-red">There is no effect named &quot;{id()}&quot;.</p>
              )}
            </Show>

            <Show when={activeBindings().length > 0}>
              <div class="mt-1.5 flex flex-col gap-1.5">
                <For each={activeBindings()}>
                  {(b) => (
                    <div class="flex flex-col gap-1 rounded border border-border bg-bg-0 p-2 text-[11px]">
                      <div class="flex items-center justify-between gap-2">
                        <span class="truncate font-mono text-cyan">
                          {b.noteName === START_NOTE_TOKEN ? 'frame 0' : b.noteName}
                        </span>
                        <span class="truncate font-mono text-text-2">{b.tag || 'origin'}</span>
                      </div>
                      <Show when={bindingProblem(b)}>
                        {(problem) => <p class="text-red">{problem()}</p>}
                      </Show>
                      <div class="flex items-center gap-1.5">
                        <button
                          type="button"
                          title="Open this effect in Effects"
                          onClick={() =>
                            navigateTo('effects', `fx=${encodeURIComponent(b.effectId)}`)
                          }
                          class="min-w-0 flex-1 truncate text-left font-mono text-text-0 hover:text-accent"
                        >
                          {b.effectId}
                        </button>
                        <button
                          type="button"
                          title="Play this effect once right now on the current pose"
                          onClick={() => props.onTestBinding(b)}
                          class={BUTTON}
                        >
                          Play
                        </button>
                        <button
                          type="button"
                          title="Remove this note effect"
                          onClick={() => removeNoteBinding(props.anim.id, b.id)}
                          class={BUTTON}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Section>
        </div>
      </Show>

      <Show when={tab() === 'model'}>
        <div class="flex min-h-0 flex-1 flex-col gap-2 p-3">
          <div class="flex items-center justify-between gap-2">
            <div class="grid flex-1 grid-cols-2 overflow-hidden rounded border border-border bg-bg-0 text-[11px]">
              <button
                type="button"
                title="Models whose bones match this animation"
                onClick={() => setModelScope('fit')}
                class={`h-7 ${
                  modelScope() === 'fit' ? 'bg-bg-3 text-text-0' : 'text-text-2 hover:text-text-0'
                }`}
              >
                Fitting ({compatibleModels().length})
              </button>
              <button
                type="button"
                title="Every model in the catalog"
                onClick={() => setModelScope('all')}
                class={`h-7 ${
                  modelScope() === 'all' ? 'bg-bg-3 text-text-0' : 'text-text-2 hover:text-text-0'
                }`}
              >
                All ({allModels().length})
              </button>
            </div>
            <Show when={props.model}>
              {(m) => (
                <button
                  type="button"
                  title="Open this model in Models"
                  onClick={() => navigateTo('models', `inspect=${encodeURIComponent(m().id)}`)}
                  class={BUTTON}
                >
                  Open in Models
                </button>
              )}
            </Show>
          </div>

          <input
            type="search"
            placeholder="Filter models..."
            title="Filter models by name"
            value={modelFilter()}
            onInput={(e) => setModelFilter(e.currentTarget.value)}
            class={FIELD}
          />

          <div class="min-h-0 flex-1 divide-y divide-border overflow-y-auto rounded border border-border bg-bg-0">
            <For
              each={visibleModels()}
              fallback={<p class="p-4 text-center text-[11px] text-text-2">No matching models.</p>}
            >
              {(row) => (
                <button
                  type="button"
                  title={row.model.id}
                  aria-current={props.model?.id === row.model.id ? 'true' : undefined}
                  onClick={() => setSelectedModelId(row.model.id)}
                  class="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-[11px] hover:bg-bg-2 aria-[current]:bg-bg-3 aria-[current]:text-accent"
                >
                  <span class="min-w-0 truncate font-mono">{row.model.id}</span>
                  <span class="tabular shrink-0 text-text-2">{row.hint}</span>
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>

      <Show when={tab() === 'script'}>
        <div class="flex min-h-0 flex-1 flex-col divide-y divide-border overflow-y-auto">
          <Section title="Copy for GSC">
            <p class="text-[11px] leading-relaxed text-text-1">
              Scripts play animations and hear their notes only in single player. In multiplayer the
              game plays them itself: player animations through{' '}
              <span class="font-mono text-text-0">mp/playeranim.script</span>, weapon animations
              through the weapon file.
            </p>
            <For each={SCRIPTS}>
              {(s) => (
                <div class="flex flex-col gap-1">
                  <div class="flex items-center justify-between gap-2 text-[11px] text-text-1">
                    {s.text}
                    <CopyButton label="Copy" text={snippets()[s.id]} />
                  </div>
                  <pre class="overflow-x-auto rounded border border-border bg-bg-0 p-2 font-mono text-[11px] text-text-1">
                    {snippets()[s.id]}
                  </pre>
                </div>
              )}
            </For>
          </Section>

          <Section title="Details">
            <dl class="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
              <dt class="text-text-2">File</dt>
              <dd class="truncate font-mono text-text-0">xanim/{props.anim.id}</dd>
              <dt class="text-text-2">Frames</dt>
              <dd class="tabular font-mono text-text-0">
                {props.anim.frames} @ {props.anim.fps} fps
              </dd>
              <dt class="text-text-2">Length</dt>
              <dd class="tabular font-mono text-text-0">{props.anim.duration.toFixed(3)} s</dd>
              <dt class="text-text-2">Flags</dt>
              <dd class="text-text-0">
                {[
                  props.anim.looping ? 'Looping' : 'One-shot',
                  props.anim.delta ? 'Root motion' : 'In-place',
                ].join(', ')}
              </dd>
              <dt class="text-text-2">Bones</dt>
              <dd class="tabular font-mono text-text-0">{props.anim.boneCount}</dd>
            </dl>
          </Section>

          <Section title={`Animated bones (${props.anim.boneCount})`}>
            <div class="max-h-56 overflow-y-auto rounded border border-border bg-bg-0 p-2 font-mono text-[11px] text-text-1">
              {[...props.anim.boneSet].toSorted().join(', ')}
            </div>
          </Section>
        </div>
      </Show>
    </aside>
  );
}
