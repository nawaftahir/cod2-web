import { For, Show, createEffect, createMemo, onSettled } from 'solid-js';
import { navigationRevision } from '../../app/registry';
import { IconDownload } from '../../components/Icons';
import { triggerDownload } from '../../lib/dds';
import { vfsRevision } from '../../lib/sources';
import { BUTTON, FIELD } from '../effects/parts';
import { FieldsTab } from './FieldsTab';
import { FilesTab } from './FilesTab';
import { StatsTab } from './StatsTab';
import {
  activeWeapon,
  compareId,
  comparedWeapon,
  isEdited,
  loadWeapons,
  problems,
  selectedId,
  setCompareId,
  setSelectedId,
  setWeaponTab,
  syncWeaponsFromLocation,
  undoEdits,
  weaponTab,
  weapons,
  weaponsError,
  weaponsSearch,
  weaponsStatus,
  type WeaponTab,
} from './store';
import { TEAMS } from './teams';
import type { Weapon } from './types';
import { WeaponCatalog } from './WeaponCatalog';
import { weaponBytes } from './weaponFile';

const TABS: readonly { readonly id: WeaponTab; readonly label: string; readonly title: string }[] =
  [
    { id: 'stats', label: 'Stats', title: 'Damage, fire rate, reload and more, in plain words' },
    { id: 'fields', label: 'Fields', title: 'Every value of the file, to read and to change' },
    { id: 'files', label: 'Files and scripts', title: 'What the weapon uses, and script lines' },
  ];

function CatalogStatus() {
  return (
    <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <Show when={weaponsStatus() === 'error'} fallback={<p>Loading weapons...</p>}>
        <p>The weapons could not be loaded.</p>
        <code class="text-[12px] text-red">{weaponsError()}</code>
        <button
          type="button"
          title="Try loading the game files again"
          onClick={() => void loadWeapons()}
          class={BUTTON}
        >
          Retry
        </button>
      </Show>
    </div>
  );
}

function ComparePicker(props: { weapon: Weapon }) {
  const others = (mode: string) =>
    weapons().filter((w) => w.mode === mode && w.id !== props.weapon.id);
  const swap = () => {
    const other = comparedWeapon();
    if (!other) return;
    setCompareId(props.weapon.id);
    setSelectedId(other.id);
  };
  return (
    <div class="flex min-w-0 items-center gap-1.5">
      <select
        aria-label="Compare with"
        title="Show another weapon next to this one"
        value={comparedWeapon()?.id ?? ''}
        onChange={(e) => setCompareId(e.currentTarget.value || null)}
        class={`${FIELD} max-w-52 px-1`}
      >
        <option value="" selected={!comparedWeapon()}>
          Compare with...
        </option>
        <For each={['mp', 'sp']}>
          {(mode) => (
            <optgroup label={mode === 'mp' ? 'Multiplayer' : 'Singleplayer'}>
              <For each={others(mode)}>
                {(w) => (
                  <option value={w.id} selected={comparedWeapon()?.id === w.id}>
                    {w.id}
                  </option>
                )}
              </For>
            </optgroup>
          )}
        </For>
      </select>
      <Show when={comparedWeapon()}>
        <button type="button" title="Swap the two weapons" onClick={swap} class={BUTTON}>
          Swap
        </button>
        <button
          type="button"
          title="Stop comparing"
          onClick={() => setCompareId(null)}
          class={BUTTON}
        >
          End
        </button>
      </Show>
    </div>
  );
}

function WeaponHeader(props: { weapon: Weapon }) {
  const teams = () =>
    TEAMS.filter((t) => props.weapon.teams.includes(t.id))
      .map((t) => t.label)
      .join(', ');
  const undo = () => {
    if (window.confirm(`Undo all changes to ${props.weapon.name}?`)) undoEdits(props.weapon.id);
  };
  const download = () => triggerDownload(props.weapon.name, weaponBytes(props.weapon.file));
  return (
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border bg-bg-1 px-3 py-2">
      <div class="min-w-0">
        <h2 class="truncate text-[14px] font-semibold text-text-0">{props.weapon.label}</h2>
        <p class="truncate text-[11px] text-text-2">
          <span class="font-mono">{props.weapon.path}</span>{' '}
          {props.weapon.isCustom ? `in ${props.weapon.sourceName}` : 'in the stock game'}
          {teams() ? ` · ${teams()}` : ''}
        </p>
      </div>
      <Show when={!props.weapon.error}>
        <div class="flex flex-wrap items-center gap-1.5 sm:ml-auto">
          <ComparePicker weapon={props.weapon} />
          <Show when={isEdited(props.weapon.id)}>
            <button type="button" title="Back to the file as it was" onClick={undo} class={BUTTON}>
              Undo all
            </button>
          </Show>
          <button
            type="button"
            title={`Save the file with your changes. It goes in ${props.weapon.path} of a mod .iwd`}
            onClick={download}
            class={BUTTON}
          >
            <IconDownload />
            Download
          </button>
        </div>
      </Show>
    </div>
  );
}

function ProblemList() {
  return (
    <Show when={problems().length > 0}>
      <ul role="status" class="flex flex-col gap-1 border-b border-border bg-bg-1 px-3 py-2">
        <For each={problems()} keyed={(p) => `${p.field} ${p.text}`}>
          {(p) => (
            <li class="text-[12px] text-text-1">
              <b class={p().level === 'error' ? 'text-red' : 'text-accent'}>
                {p().level === 'error' ? 'Error' : 'Warning'}
              </b>{' '}
              <Show when={p().field}>
                <span class="font-mono text-text-0">{p().field}</span>{' '}
              </Show>
              {p().text}
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

function WeaponPage(props: { weapon: Weapon }) {
  const compared = createMemo(() => {
    const other = comparedWeapon();
    return other && !other.error && other.id !== props.weapon.id ? other : null;
  });
  const shown = createMemo(() => {
    const other = compared();
    return other ? [props.weapon, other] : [props.weapon];
  });
  return (
    <section aria-label="Weapon" class="flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
      <WeaponHeader weapon={props.weapon} />
      <Show
        when={!props.weapon.error}
        fallback={
          <div role="alert" class="flex flex-col items-center gap-3 p-6 text-center">
            <p>This weapon file could not be read.</p>
            <code class="text-[12px] break-words text-red">{props.weapon.error}</code>
            <button
              type="button"
              title="Try reading the file again"
              onClick={() => void loadWeapons()}
              class={BUTTON}
            >
              Retry
            </button>
          </div>
        }
      >
        <Show when={compareId() && (!comparedWeapon() || comparedWeapon()?.error)}>
          <p
            role="alert"
            class="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-[12px]"
          >
            {comparedWeapon()
              ? `${compareId()} could not be read: ${comparedWeapon()?.error}`
              : `There is no weapon named "${compareId()}" to compare with.`}
            <Show when={comparedWeapon()}>
              <button
                type="button"
                title="Try reading the file again"
                onClick={() => void loadWeapons()}
                class={BUTTON}
              >
                Retry
              </button>
            </Show>
            <button
              type="button"
              title="Stop comparing"
              onClick={() => setCompareId(null)}
              class={BUTTON}
            >
              OK
            </button>
          </p>
        </Show>
        <ProblemList />
        <Show when={isEdited(props.weapon.id)}>
          <p class="border-b border-border px-3 py-1.5 text-[11px] text-text-2">
            Your changes stay until you close this tab. Download the file to keep them.
          </p>
        </Show>
        <div
          role="tablist"
          aria-label="Weapon details"
          class="flex shrink-0 border-b border-border bg-bg-1"
        >
          <For each={TABS}>
            {(tab) => (
              <button
                type="button"
                role="tab"
                title={tab.title}
                aria-selected={weaponTab() === tab.id ? 'true' : 'false'}
                onClick={() => setWeaponTab(tab.id)}
                class="h-9 flex-1 border-b-2 border-transparent px-2 text-[12px] text-text-2 hover:text-text-0 aria-selected:border-accent aria-selected:text-text-0"
              >
                {tab.label}
              </button>
            )}
          </For>
        </div>
        <div class="min-w-0 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <Show when={weaponTab() === 'stats'}>
            <StatsTab weapons={shown()} />
          </Show>
          <Show when={weaponTab() === 'fields'}>
            <FieldsTab weapon={props.weapon} other={compared()} />
          </Show>
          <Show when={weaponTab() === 'files'}>
            <FilesTab weapon={props.weapon} />
          </Show>
        </div>
      </Show>
    </section>
  );
}

export default function WeaponsView() {
  onSettled(() => syncWeaponsFromLocation());
  createEffect(
    () => navigationRevision(),
    () => syncWeaponsFromLocation(),
    { defer: true },
  );
  createEffect(
    () => vfsRevision(),
    () => void loadWeapons(),
  );
  createEffect(
    () => (weaponsStatus() === 'ready' ? weaponsSearch() : null),
    (search) => {
      if (search === null) return;
      const next = `${window.location.pathname}${search ? `?${search}` : ''}`;
      if (window.location.pathname + window.location.search !== next) {
        window.history.replaceState(null, '', next);
      }
    },
    { defer: true },
  );

  return (
    <Show when={weaponsStatus() === 'ready'} fallback={<CatalogStatus />}>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <WeaponCatalog />
        <Show
          when={activeWeapon()}
          fallback={
            <div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p>There is no weapon named "{selectedId()}".</p>
              <button
                type="button"
                title="Show the first weapon"
                onClick={() => setSelectedId(null)}
                class={BUTTON}
              >
                Show another one
              </button>
            </div>
          }
        >
          {(weapon) => <WeaponPage weapon={weapon()} />}
        </Show>
      </div>
    </Show>
  );
}
