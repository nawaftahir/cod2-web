import { For, Show, createMemo } from 'solid-js';
import type { SoundAlias } from '@cod2-web/sound';
import { IconPlay } from '../../components/Icons';
import { SPACED_FILE, field, hasSpacedFile, type AliasEntry, type AliasRow } from './soundIndex';

/** A pair of columns as written in the alias file: the second one is blank when it is the same. */
const span = (row: AliasRow, min: string, max: string) => {
  const low = field(row, min) || '1';
  const high = field(row, max) || low;
  return low === high ? low : `${low} to ${high}`;
};

/** Every row of an alias: the ones the game loads on the map first. */
export function RowTable(props: {
  entry: AliasEntry;
  loaded: ReadonlyMap<AliasRow, SoundAlias>;
  mapId: string;
  current: AliasRow | null;
  onPlay: (row: AliasRow) => void;
}) {
  const total = () => [...props.loaded.values()].reduce((sum, a) => sum + a.probability, 0);
  const rows = createMemo(() =>
    props.entry.rows.toSorted((a, b) => Number(props.loaded.has(b)) - Number(props.loaded.has(a))),
  );
  const chance = (row: AliasRow) => {
    const alias = props.loaded.get(row);
    if (alias) return `${Math.round((alias.probability / (total() || 1)) * 100)}%`;
    return row.maps.has(props.mapId) ? 'not used' : 'other map';
  };

  return (
    <section class="flex flex-col gap-1.5 p-3">
      <h3 class="text-[12px] font-semibold text-text-0">
        Files it can pick ({props.loaded.size} on this map, {props.entry.rows.length} in all)
      </h3>
      <div class="overflow-x-auto rounded border border-border bg-bg-0">
        <table class="tabular w-full border-collapse text-left text-[11px]">
          <thead class="text-text-2">
            <tr class="[&>th]:px-2 [&>th]:py-1 [&>th]:font-normal">
              <th title="The file below sound/">File</th>
              <th title="Volume in the alias file, before the volume group">Volume</th>
              <th title="Speed of the sound">Pitch</th>
              <th title="Chance of the first pick. With more than 2 files the game does not pick the same one twice in a row">
                Chance
              </th>
              <th title="The maps that load this row">Maps</th>
            </tr>
          </thead>
          <tbody class="font-mono">
            <For each={rows()}>
              {(row) => (
                <tr
                  aria-current={props.current === row ? 'true' : undefined}
                  class="border-t border-border text-text-2 aria-[current]:bg-bg-3 [&>td]:px-2 [&>td]:py-0.5"
                >
                  <td>
                    <button
                      type="button"
                      disabled={!props.loaded.has(row)}
                      title={
                        props.loaded.has(row)
                          ? 'Play this file'
                          : 'The game does not use it on this map'
                      }
                      onClick={() => props.onPlay(row)}
                      class="flex items-center gap-1.5 text-left enabled:text-text-0 enabled:hover:text-accent"
                    >
                      <IconPlay class="shrink-0" />
                      <span class="min-w-40 break-all">{field(row, 'file')}</span>
                      <Show when={hasSpacedFile(row)}>
                        <span
                          class="text-red"
                          title={`There is a space next to this name. ${SPACED_FILE}`}
                        >
                          not found by the game
                        </span>
                      </Show>
                    </button>
                  </td>
                  <td class="whitespace-nowrap">{span(row, 'vol_min', 'vol_max')}</td>
                  <td class="whitespace-nowrap">{span(row, 'pitch_min', 'pitch_max')}</td>
                  <td class="whitespace-nowrap">{chance(row)}</td>
                  <td class="max-w-40 truncate" title={field(row, 'loadspec')}>
                    {field(row, 'loadspec') || 'every map'}
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </section>
  );
}
