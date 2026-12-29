import { For, Show, createSignal, onSettled } from 'solid-js';
import { IconSearch } from '../../components/Icons';
import { BUTTON, FIELD, Segmented, Toggle } from '../effects/parts';
import { STATS, STAT_GROUPS, showStat, statById, weaponClass } from './stats';
import {
  activeWeapon,
  changeFilters,
  clearFilters,
  customWeaponCount,
  filteredWeapons,
  filters,
  hasFilters,
  isEdited,
  setSelectedId,
  weaponClasses,
  weaponTypes,
  weapons,
} from './store';
import { TEAMS } from './teams';
import type { Weapon } from './types';

const SEARCH_HELP = [
  'class:smg  type:grenade  team:german',
  'rpm>=600  damage>40  reload<2.5  clip=30',
  'Any field: hudIcon:mg42  semiAuto=1',
  'A minus leaves out: -turret -class:mg',
];

const MODES = [
  { id: 'all', label: 'All', title: 'Weapons of both games' },
  { id: 'mp', label: 'MP', title: 'Only multiplayer, from weapons/mp' },
  { id: 'sp', label: 'SP', title: 'Only singleplayer, from weapons/sp' },
] as const;

function bindSlashFocus(getInput: () => HTMLInputElement | undefined): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== '/' || document.activeElement?.matches('input, textarea, select')) return;
    e.preventDefault();
    getInput()?.focus();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

function Pick(props: {
  all: string;
  title: string;
  value: string;
  options: readonly { readonly id: string; readonly label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label={props.title}
      title={props.title}
      value={props.value}
      onChange={(e) => props.onChange(e.currentTarget.value)}
      class={`${FIELD} flex-1 px-1`}
    >
      <option value="" selected={props.value === ''}>
        {props.all}
      </option>
      <For each={props.options} keyed={(o) => o.id}>
        {(o) => (
          <option value={o().id} selected={props.value === o().id}>
            {o().label}
          </option>
        )}
      </For>
    </select>
  );
}

function WeaponRow(props: { weapon: Weapon }) {
  // The number the list is sorted by, or the fire rate
  const shown = () => {
    const stat = statById.get(filters().sort) ?? statById.get('rpm');
    const value = stat?.value(props.weapon.file, props.weapon.mode) ?? null;
    if (!stat || value === null) return '';
    return stat.unit === 'rpm' ? `${showStat(stat, value)} rpm` : showStat(stat, value);
  };
  return (
    <button
      type="button"
      aria-current={activeWeapon()?.id === props.weapon.id ? 'true' : undefined}
      title={props.weapon.path}
      onClick={() => setSelectedId(props.weapon.id)}
      class="flex w-full flex-col justify-center border-b border-border px-3 py-1.5 text-left hover:bg-bg-2 aria-[current]:bg-bg-3"
    >
      <span class="flex w-full items-center gap-1.5">
        <span class="min-w-0 flex-1 truncate text-[12px] text-text-0">
          {props.weapon.label}
          {isEdited(props.weapon.id) ? ' *' : ''}
        </span>
        <Show when={props.weapon.isCustom}>
          <span class="rounded bg-accent/20 px-1 font-mono text-[10px] text-accent">MOD</span>
        </Show>
        <span class="font-mono text-[10px] text-text-2">
          {props.weapon.error ? 'ERROR' : weaponClass(props.weapon.file)}
        </span>
      </span>
      <span class="tabular flex w-full items-center justify-between gap-2 text-[11px] text-text-2">
        <span class="truncate font-mono">{props.weapon.id}</span>
        <span class="shrink-0">{shown()}</span>
      </span>
    </button>
  );
}

const asOptions = (words: readonly string[]) => words.map((id) => ({ id, label: id }));

export function WeaponCatalog() {
  const [showHelp, setShowHelp] = createSignal(false);
  let searchEl: HTMLInputElement | undefined;
  let listEl: HTMLDivElement | undefined;
  onSettled(() => {
    listEl?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
    return bindSlashFocus(() => searchEl);
  });

  return (
    <aside class="flex max-h-80 shrink-0 flex-col border-b border-border bg-bg-1 lg:max-h-none lg:w-76 lg:border-r lg:border-b-0">
      <div class="flex flex-col gap-1.5 border-b border-border p-3">
        <div class="relative flex items-center gap-1.5">
          <IconSearch class="pointer-events-none absolute left-2 text-text-2" />
          <input
            ref={(el) => {
              searchEl = el;
            }}
            type="search"
            aria-label="Search weapons"
            placeholder="Search weapons (/)"
            title="Search by name, class:smg, rpm>600, or any field of the file"
            value={filters().q}
            onInput={(e) => changeFilters({ q: e.currentTarget.value })}
            class={`${FIELD} flex-1 pl-7`}
          />
          <Toggle
            label="?"
            title="What you can type in the search"
            value={showHelp()}
            onChange={setShowHelp}
          />
        </div>

        <Show when={showHelp()}>
          <pre class="overflow-x-auto text-[11px] text-text-1">{SEARCH_HELP.join('\n')}</pre>
        </Show>

        <div class="flex flex-wrap items-center gap-1.5">
          <Segmented
            label="Game"
            options={MODES}
            value={filters().mode}
            onChange={(mode) => changeFilters({ mode })}
          />
          <Show when={customWeaponCount() > 0}>
            <Toggle
              label={`Mods (${customWeaponCount()})`}
              title="Only weapons from your .iwd files"
              value={filters().mods}
              onChange={(mods) => changeFilters({ mods })}
            />
          </Show>
        </div>

        <div class="flex items-center gap-1.5">
          <Pick
            all="Class"
            title="Only weapons of this weaponClass"
            value={filters().class}
            options={asOptions(weaponClasses())}
            onChange={(value) => changeFilters({ class: value })}
          />
          <Pick
            all="Type"
            title="Only weapons of this weaponType"
            value={filters().type}
            options={asOptions(weaponTypes())}
            onChange={(type) => changeFilters({ type })}
          />
          <Pick
            all="Team"
            title="Only weapons the stock multiplayer scripts give to this team"
            value={filters().team}
            options={TEAMS}
            onChange={(team) => changeFilters({ team })}
          />
        </div>

        <div class="flex items-center gap-1.5 text-[11px] text-text-2">
          <span class="tabular flex-1">
            {filteredWeapons().length} of {weapons().length}
          </span>
          <Show when={hasFilters()}>
            <button
              type="button"
              title="Remove the search and all filters"
              onClick={() => clearFilters()}
              class={BUTTON}
            >
              Clear
            </button>
          </Show>
          <select
            aria-label="Sort weapons"
            title="Sort weapons, the best first"
            value={filters().sort}
            onChange={(e) => changeFilters({ sort: e.currentTarget.value })}
            class={`${FIELD} max-w-44 px-1`}
          >
            <option value="name" selected={filters().sort === 'name'}>
              Sort: name
            </option>
            <For each={STAT_GROUPS}>
              {(group) => (
                <optgroup label={group}>
                  <For each={STATS.filter((s) => s.group === group)}>
                    {(s) => (
                      <option value={s.id} selected={filters().sort === s.id}>
                        {s.label}
                      </option>
                    )}
                  </For>
                </optgroup>
              )}
            </For>
          </select>
        </div>
      </div>

      <div
        ref={(el) => {
          listEl = el;
        }}
        class="min-h-0 flex-1 overflow-y-auto"
      >
        <For
          each={filteredWeapons()}
          fallback={<p class="p-6 text-center text-[12px] text-text-2">No weapons match.</p>}
        >
          {(weapon) => <WeaponRow weapon={weapon} />}
        </For>
      </div>
    </aside>
  );
}
