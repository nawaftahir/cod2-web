import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import { IconPlus } from '../../components/Icons';
import { allModels } from './store';
import type { AttachmentSpec } from './types';

interface QuickPreset {
  readonly label: string;
  readonly tag: string;
  readonly match: RegExp;
}

const QUICK_PRESETS: readonly QuickPreset[] = [
  { label: 'Head', tag: 'j_head', match: /^head_/i },
  { label: 'Helmet', tag: 'j_helmet', match: /^helmet_/i },
  {
    label: 'Weapon (R)',
    tag: 'tag_weapon_right',
    match: /^weapon_(kar98k|mp40|thompson|m1garand)/i,
  },
  { label: 'Viewhands', tag: '', match: /^viewmodel_hands_cloth$/i },
];

export function AttachmentsPanel(props: {
  boneNames: readonly string[];
  attachments: readonly AttachmentSpec[];
  onAdd: (model: string, tag: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  const [selectedTag, setSelectedTag] = createSignal<string>('');
  const [modelQuery, setModelQuery] = createSignal<string>('');

  createEffect(
    () => props.boneNames,
    (names) => {
      setSelectedTag((cur) => (cur && !names.includes(cur) ? '' : cur));
    },
  );

  const availableTags = createMemo(() => {
    const names = props.boneNames.filter((b) => b.length > 0);
    const prioritized = names.filter((b) => /^(tag_|j_head|j_helmet|j_spine)/i.test(b));
    return prioritized.length > 0 ? prioritized : names.slice(0, 40);
  });

  const matchingModels = createMemo(() => {
    const q = modelQuery().trim().toLowerCase();
    const list = allModels();
    if (!q) {
      return list.filter((m) => m.cat === 1 || m.cat === 2 || m.cat === 4).slice(0, 40);
    }
    return list
      .filter((m) => m.idLower.includes(q) || m.pretty.toLowerCase().includes(q))
      .slice(0, 50);
  });

  const applyPreset = (preset: QuickPreset) => {
    const hit = allModels().find((m) => preset.match.test(m.id));
    if (!hit) return;
    const boneHit = preset.tag
      ? (props.boneNames.find((b) => b.toLowerCase() === preset.tag.toLowerCase()) ?? '')
      : '';
    props.onAdd(hit.id, boneHit);
  };

  return (
    <div class="flex flex-col divide-y divide-border">
      <section class="flex flex-col gap-2.5 p-4">
        <div class="flex items-baseline justify-between">
          <h3 class="text-[13px] font-semibold text-text-0">
            Active attachments ({props.attachments.length})
          </h3>
          <Show when={props.attachments.length > 0}>
            <button
              type="button"
              onClick={() => props.onClear()}
              class="text-[12px] text-text-2 transition-[color] duration-150 hover:text-text-0"
            >
              Clear all
            </button>
          </Show>
        </div>

        <p class="text-[12px] text-text-2">
          Attach heads, helmets, weapons, or viewhands onto matching bones or tags. Attached models
          animate together with the active XAnim.
        </p>

        <div class="flex flex-wrap gap-1.5">
          <For each={QUICK_PRESETS}>
            {(preset) => (
              <button
                type="button"
                onClick={() => applyPreset(preset)}
                class="inline-flex h-6 items-center gap-1 rounded border border-border bg-bg-0 px-2 text-[12px] text-text-1 transition-[border-color,color] duration-150 hover:border-border-strong hover:text-text-0"
              >
                <IconPlus />
                <span>{preset.label}</span>
              </button>
            )}
          </For>
        </div>

        <Show when={props.attachments.length > 0}>
          <div class="divide-y divide-border border-y border-border">
            <For each={props.attachments}>
              {(att) => (
                <div class="flex items-center justify-between gap-2 py-1.5 text-[12px]">
                  <div class="min-w-0">
                    <div class="truncate font-mono text-text-0">{att.model}</div>
                    <div class="font-mono text-[11px] text-text-2">
                      {att.tag ? `@ ${att.tag}` : 'merged by bone name'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => props.onRemove(att.id)}
                    class="shrink-0 text-text-2 transition-[color] duration-150 hover:text-red"
                  >
                    Remove
                  </button>
                </div>
              )}
            </For>
          </div>
        </Show>
      </section>

      <section class="flex flex-col gap-2 p-4">
        <h3 class="text-[13px] font-semibold text-text-0">Add attachment</h3>

        <select
          aria-label="Target bone or tag"
          title="Where the model attaches. Auto-merge joins bones with the same name"
          value={selectedTag()}
          onChange={(e) => setSelectedTag(e.currentTarget.value)}
          class="h-7 rounded border border-border bg-bg-2 px-2 font-mono text-[12px] text-text-0"
        >
          <option value="">Auto-merge matching bones</option>
          <For each={availableTags()}>{(bone) => <option value={bone}>{bone}</option>}</For>
        </select>

        <input
          type="text"
          placeholder="Search model to attach (e.g. head_, weapon_, helmet_)..."
          value={modelQuery()}
          onInput={(e) => setModelQuery(e.currentTarget.value)}
          class="h-7 rounded border border-border bg-bg-0 px-2 text-[12px] text-text-0 placeholder:text-text-2"
        />

        <div class="max-h-56 divide-y divide-border overflow-y-auto border-y border-border">
          <For
            each={matchingModels()}
            fallback={<p class="py-2 text-[12px] text-text-2">No matching models</p>}
          >
            {(m) => (
              <button
                type="button"
                onClick={() => props.onAdd(m.id, selectedTag())}
                class="flex w-full items-center justify-between gap-2 py-1.5 text-left text-[12px] transition-[color] duration-150 hover:text-accent"
              >
                <span class="min-w-0 truncate font-mono text-text-0">{m.id}</span>
                <span class="shrink-0 text-text-2">{m.categoryName}</span>
              </button>
            )}
          </For>
        </div>
      </section>
    </div>
  );
}
