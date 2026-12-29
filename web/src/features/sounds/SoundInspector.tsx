import { For, Show, createMemo } from 'solid-js';
import { SND_CHANNELS, isChannel3D, type SoundAlias } from '@cod2-web/sound';
import { navigateTo } from '../../app/registry';
import { CopyButton, RefList, Section } from '../effects/parts';
import type { Clip } from './player';
import { formatSize } from './SoundCatalog';
import {
  csvLine,
  field,
  scriptLines,
  type AliasEntry,
  type AliasRow,
  type MapOption,
  type SoundFile,
} from './soundIndex';
import { soundIndex } from './store';

const openAlias = (name: string) => navigateTo('sounds', `alias=${encodeURIComponent(name)}`);
const openFile = (path: string) =>
  navigateTo('sounds', `tab=files&file=${encodeURIComponent(path)}`);

interface Fact {
  readonly name: string;
  readonly value: string;
  readonly hint: string;
}

const short = (n: number) => String(Number(n.toFixed(3)));
const range = (min: number, max: number) =>
  min === max ? short(min) : `${short(min)} to ${short(max)}`;

function aliasFacts(row: AliasRow, a: SoundAlias): Fact[] {
  const mod = field(row, 'vol_mod');
  const is3D = isChannel3D(a.channel);
  const facts: Fact[] = [
    {
      name: 'Volume',
      value: `${range(a.volMin, a.volMax)}${mod ? ` (group ${mod})` : ''}`,
      hint: 'vol_min and vol_max with the volume group applied. The game picks a value between them',
    },
    {
      name: 'Pitch',
      value: range(a.pitchMin, a.pitchMax),
      hint: 'pitch_min and pitch_max: 2 is twice as fast, 0.5 is half as fast',
    },
    {
      name: 'Channel',
      value: `${SND_CHANNELS[a.channel]} (${is3D ? '3D' : '2D'})`,
      hint: is3D ? 'It has a place in the world' : 'It sounds the same everywhere',
    },
    {
      name: 'Type',
      value: field(row, 'type').toLowerCase() || 'loaded',
      hint: 'loaded: kept in memory. streamed and primed: read while it plays',
    },
    { name: 'Loop', value: a.loop ? 'yes' : 'no', hint: 'loop: looping or nonlooping' },
    {
      name: 'Loads on',
      value: field(row, 'loadspec') || 'every map',
      hint: 'loadspec: the maps that load this row. A ! at the start means all other maps',
    },
  ];
  const add = (name: string, value: string | number, hint: string) => {
    if (value) facts.push({ name, value: String(value), hint });
  };
  add('Sequence', field(row, 'sequence'), 'sequence: tells rows with the same name apart');
  add('Start delay', a.startDelay && `${a.startDelay} ms`, 'startdelay: waits before it starts');
  add('Master', a.master ? 'yes' : '', 'masterslave: slave sounds get quieter while it plays');
  add(
    'Slave',
    a.slave ? `${Math.round(a.slavePercentage * 100)}% volume` : '',
    'masterslave: its volume while a master sound plays',
  );
  add('Subtitle', a.subtitle, 'subtitle: the text of this line');
  add('Reverb', field(row, 'reverb'), 'reverb: fulldrylevel or nowetlevel');
  add(
    'LFE',
    field(row, 'lfe percentage'),
    'lfe percentage: read by the game, but the 1.3 PC version does nothing with it',
  );
  add('Alias file', row.from.name, 'The file in soundaliases/ with this row');
  return facts;
}

function Facts(props: { items: readonly Fact[] }) {
  return (
    <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
      <For each={props.items}>
        {(f) => (
          <>
            <dt title={f.hint} class="text-text-2">
              {f.name}
            </dt>
            <dd title={f.hint} class="m-0 min-w-0 font-mono text-[11px] break-words text-text-0">
              {f.value}
            </dd>
          </>
        )}
      </For>
    </dl>
  );
}

const LINES_TITLE = {
  mp: 'Script lines (multiplayer)',
  sp: 'Script lines (single player)',
  menu: 'Menu line',
  none: 'Script lines',
};

const PANEL =
  'shrink-0 divide-y divide-border border-t border-border bg-bg-1 lg:w-80 lg:overflow-y-auto lg:border-t-0 lg:border-l';

export function AliasInspector(props: {
  entry: AliasEntry;
  row: AliasRow | null;
  alias: SoundAlias | null;
  map: MapOption;
}) {
  const secondary = () => props.alias?.secondaryAliasName ?? '';
  const secondOf = createMemo(() =>
    (soundIndex()?.aliases ?? []).filter((a) =>
      a.rows.some((r) => field(r, 'secondaryaliasname').toLowerCase() === props.entry.id),
    ),
  );
  const withHeader = (row: AliasRow) =>
    [row.from.header, ...props.entry.rows.filter((r) => r.from === row.from).map((r) => r.cells)]
      .map(csvLine)
      .join('\n');

  return (
    <aside class={PANEL}>
      <Show when={props.row}>
        {(row) => (
          <Section title="This row">
            <Show when={props.alias}>{(a) => <Facts items={aliasFacts(row(), a())} />}</Show>
            <div class="flex flex-wrap gap-1.5">
              <CopyButton label="Copy row" text={csvLine(row().cells)} />
              <CopyButton label="Copy all rows with header" text={withHeader(row())} />
            </div>
          </Section>
        )}
      </Show>

      <Show when={props.alias}>
        {(a) => (
          <Section title={LINES_TITLE[props.map.game]}>
            <ul class="m-0 flex list-none flex-col gap-2 p-0">
              <For each={scriptLines(props.entry.name, a(), props.map)}>
                {(l) => (
                  <li class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <code class="block text-[11px] break-words whitespace-pre-wrap text-text-0">
                        {l.code}
                      </code>
                      <span class="text-[11px] text-text-2">{l.hint}</span>
                    </div>
                    <CopyButton label="Copy" text={l.code} />
                  </li>
                )}
              </For>
            </ul>
          </Section>
        )}
      </Show>

      <Show when={secondary()}>
        {(name) => (
          <RefList
            title="Plays together with"
            items={[
              {
                name: name(),
                hint: 'secondary alias',
                isMissing: !soundIndex()?.aliasById.has(name().toLowerCase()),
                onOpen: () => openAlias(name()),
              },
            ]}
          />
        )}
      </Show>
      <RefList
        title="Second sound of"
        items={secondOf().map((a) => ({ name: a.name, onOpen: () => openAlias(a.name) }))}
      />
      <RefList
        title="Files"
        items={props.entry.files.map((path) => ({
          name: path,
          hint: formatSize(soundIndex()?.fileByPath.get(path)?.size ?? 0),
          isMissing: props.entry.missing.includes(path),
          onOpen: () => openFile(path),
        }))}
      />
    </aside>
  );
}

export function FileInspector(props: { file: SoundFile; clip: Clip | null }) {
  const facts = (): Fact[] => {
    const items: Fact[] = [
      { name: 'Path', value: `sound/${props.file.path}`, hint: 'The path in the game files' },
      { name: 'Size', value: formatSize(props.file.size), hint: 'The size of the file' },
    ];
    const clip = props.clip;
    if (clip?.path === props.file.path) {
      const { duration, numberOfChannels, sampleRate } = clip.buffer;
      const channels = numberOfChannels === 1 ? 'mono' : 'stereo';
      items.push(
        { name: 'Length', value: `${duration.toFixed(2)} s`, hint: 'How long it plays' },
        {
          name: 'Sound',
          value: clip.isWav ? `${channels}, ${sampleRate} Hz` : channels,
          hint: clip.isWav ? 'Channels and sample rate' : 'Channels',
        },
      );
    }
    return items;
  };

  return (
    <aside class={PANEL}>
      <Section title="File">
        <Facts items={facts()} />
        <div class="flex flex-wrap gap-1.5">
          <CopyButton label="Copy path for an alias" text={props.file.path} />
        </div>
      </Section>
      <Show when={props.file.users.length === 0}>
        <p class="m-0 p-3 text-[12px] text-text-2">
          No alias names this file. Scripts play aliases, so they cannot play it.
        </p>
      </Show>
      <RefList
        title="Used by aliases"
        items={props.file.users.map((a) => ({ name: a.name, onOpen: () => openAlias(a.name) }))}
      />
    </aside>
  );
}
