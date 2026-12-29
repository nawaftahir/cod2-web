import { For, Show, createMemo, createSignal } from 'solid-js';
import { BUTTON, FIELD, Toggle } from '../effects/parts';
import { FIELDS, FIELD_GROUPS, UNKNOWN_GROUP, WORDS, fieldDef, type FieldDef } from './fields';
import { animTypes, editField, originalFile, problems } from './store';
import type { Weapon } from './types';
import { fieldNames, hasField, text } from './weaponFile';

const YES_NO = ['0', '1'];

function wordsFor(weapon: Weapon, def: FieldDef): readonly string[] | null {
  if (def.kind === 'yesno') return YES_NO;
  if (def.kind === 'anim') return weapon.mode === 'sp' ? ['none'] : [...(animTypes() ?? [])];
  return WORDS[def.kind] ?? null;
}

const WORD_LABEL: Record<string, string> = { '0': '0 (no)', '1': '1 (yes)' };

function FieldInput(props: { weapon: Weapon; def: FieldDef }) {
  const value = () => text(props.weapon.file, props.def.name);
  const words = createMemo(() => {
    const known = wordsFor(props.weapon, props.def);
    if (!known) return null;
    // The word as the file writes it stays, or choosing nothing would change the file
    const own = value();
    return ['', ...known.filter((w) => w.toLowerCase() !== own.toLowerCase()), own].filter(
      (w, i, all) => all.indexOf(w) === i,
    );
  });
  const change = (next: string) => editField(props.weapon, props.def.name, next);
  return (
    <Show
      when={words()}
      fallback={
        <input
          type="text"
          spellcheck={false}
          aria-label={props.def.name}
          title={`Value of ${props.def.name}`}
          value={value()}
          onInput={(e) => {
            const el = e.currentTarget;
            // The file has no way to store it
            if (el.value.includes('\\')) el.value = el.value.replaceAll('\\', '');
            change(el.value);
          }}
          class={`${FIELD} w-full font-mono`}
        />
      }
    >
      {(list) => (
        <select
          aria-label={props.def.name}
          title={`Value of ${props.def.name}`}
          value={value()}
          onChange={(e) => change(e.currentTarget.value)}
          class={`${FIELD} w-full font-mono`}
        >
          <For each={list()}>
            {(w) => (
              <option value={w} selected={w === value()}>
                {w === '' ? '(empty)' : props.def.kind === 'yesno' ? (WORD_LABEL[w] ?? w) : w}
              </option>
            )}
          </For>
        </select>
      )}
    </Show>
  );
}

function FieldRow(props: { weapon: Weapon; other: Weapon | null; def: FieldDef }) {
  const name = () => props.def.name;
  const original = () => text(originalFile(), name());
  const isChanged = () => text(props.weapon.file, name()) !== original();
  const otherValue = () => (props.other ? text(props.other.file, name()) : null);
  const isDifferent = () =>
    props.other !== null && otherValue() !== text(props.weapon.file, name());
  const own = createMemo(() => problems().filter((p) => p.field === name()));
  return (
    <div
      class={`grid gap-x-3 gap-y-1 border-t border-border px-3 py-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] ${
        isDifferent() ? 'bg-accent/5' : ''
      }`}
    >
      <div class="min-w-0">
        <span class="font-mono text-[12px] break-words text-text-0">{name()}</span>
        <Show when={!hasField(originalFile(), name())}>
          <span class="ml-2 text-[10px] text-text-2">not in the file</span>
        </Show>
        <p class="text-[11px] text-text-2">{props.def.help}</p>
      </div>
      <div class="flex min-w-0 flex-col gap-1">
        <div class="flex items-center gap-1.5">
          <FieldInput weapon={props.weapon} def={props.def} />
          <Show when={isChanged()}>
            <button
              type="button"
              title={`Back to ${original() || 'empty'}`}
              aria-label={`Undo ${name()}`}
              onClick={() => editField(props.weapon, name(), original())}
              class={BUTTON}
            >
              Undo
            </button>
          </Show>
        </div>
        <Show when={isDifferent()}>
          <span class="truncate font-mono text-[11px] text-text-1" title={otherValue() ?? ''}>
            {props.other?.id}: {otherValue() || '(empty)'}
          </span>
        </Show>
        <For each={own()} keyed={(p) => p.text}>
          {(p) => (
            <p class={`text-[11px] ${p().level === 'error' ? 'text-red' : 'text-accent'}`}>
              {p().text}
            </p>
          )}
        </For>
      </div>
    </div>
  );
}

export function FieldsTab(props: { weapon: Weapon; other: Weapon | null }) {
  const [query, setQuery] = createSignal('');
  const [onlyChanged, setOnlyChanged] = createSignal(false);
  const [onlyDifferent, setOnlyDifferent] = createSignal(false);
  const [showAll, setShowAll] = createSignal(false);

  const defs = createMemo(() => {
    const unknown = fieldNames(props.weapon.file)
      .map(fieldDef)
      .filter((d) => d.group === UNKNOWN_GROUP);
    return [...FIELDS, ...unknown];
  });
  const shown = createMemo(() => {
    const q = query().trim().toLowerCase();
    const file = props.weapon.file;
    const other = props.other;
    const isShown = (d: FieldDef) =>
      (showAll() || hasField(file, d.name) || (other !== null && hasField(other.file, d.name))) &&
      (!q || `${d.name} ${d.help} ${text(file, d.name)}`.toLowerCase().includes(q)) &&
      (!onlyChanged() || text(file, d.name) !== text(originalFile(), d.name)) &&
      (!onlyDifferent() || !other || text(file, d.name) !== text(other.file, d.name));
    const list = defs().filter(isShown);
    return FIELD_GROUPS.map((group) => ({ group, defs: list.filter((d) => d.group === group) }));
  });
  const count = () => shown().reduce((sum, g) => sum + g.defs.length, 0);

  return (
    <div class="pb-6">
      <div class="sticky top-0 z-10 flex flex-wrap items-center gap-1.5 border-b border-border bg-bg-0 p-3">
        <input
          type="search"
          aria-label="Search fields"
          placeholder="Search fields"
          title="Search names, descriptions and values"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          class={`${FIELD} min-w-32 flex-1`}
        />
        <Toggle
          label="Changed"
          title="Only the fields you changed"
          value={onlyChanged()}
          onChange={setOnlyChanged}
        />
        <Show when={props.other}>
          <Toggle
            label="Different"
            title="Only the fields that differ from the other weapon"
            value={onlyDifferent()}
            onChange={setOnlyDifferent}
          />
        </Show>
        <Toggle
          label="All fields"
          title="Also the fields the game knows that are not in this file"
          value={showAll()}
          onChange={setShowAll}
        />
        <span class="tabular text-[11px] text-text-2">
          {count() === 1 ? '1 field' : `${count()} fields`}
        </span>
      </div>
      <Show when={count() === 0}>
        <p class="p-6 text-center text-[12px] text-text-2">No fields match.</p>
      </Show>
      <For each={shown()} keyed={(g) => g.group}>
        {(g) => (
          <Show when={g().defs.length > 0}>
            <section>
              <h3 class="px-3 pt-4 pb-1.5 text-[12px] font-semibold text-text-0">{g().group}</h3>
              <Show when={g().group === UNKNOWN_GROUP}>
                <p class="px-3 pb-1.5 text-[11px] text-text-2">
                  The game knows no fields with these names. They stay in the file.
                </p>
              </Show>
              <For each={g().defs} keyed={(d) => d.name}>
                {(d) => <FieldRow weapon={props.weapon} other={props.other} def={d()} />}
              </For>
            </section>
          </Show>
        )}
      </For>
    </div>
  );
}
