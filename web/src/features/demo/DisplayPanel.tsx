import { For } from 'solid-js';
import { FIELD, Section, Segmented } from '../effects/parts';
import { PRESETS, QUALITY_SETTINGS, presetOf } from './quality';
import { DISPLAY, RANGES, display, setDisplay, type Display, type Xray } from './view';

const XRAYS: readonly { id: Xray; label: string; title: string }[] = [
  { id: 'off', label: 'Off', title: 'Players behind walls are hidden' },
  { id: 'outline', label: 'Outline', title: 'Outlines of players through walls' },
  { id: 'glow', label: 'Glow', title: 'Glowing players through walls' },
];

type Switch = { [K in keyof Display]: Display[K] extends boolean ? K : never }[keyof Display];
interface SwitchLine {
  readonly id: Switch;
  readonly label: string;
}

const HUD_PARTS: readonly SwitchLine[] = [
  { id: 'crosshair', label: 'Crosshair' },
  { id: 'compass', label: 'Compass' },
  { id: 'health', label: 'Health' },
  { id: 'stance', label: 'Stance' },
  { id: 'ammo', label: 'Weapon and ammo' },
  { id: 'grenades', label: 'Grenades' },
  { id: 'killFeed', label: 'Kill messages' },
  { id: 'center', label: 'Text in the middle' },
  { id: 'chat', label: 'Chat' },
  { id: 'server', label: 'Score, timer and texts of the server' },
  { id: 'hints', label: 'Key hints' },
];
const OTHERS: readonly SwitchLine[] = [
  { id: 'gun', label: 'Weapon in hand' },
  { id: 'names', label: 'Names over players' },
  { id: 'grenadeTrails', label: 'Lines behind grenades' },
  { id: 'playerTrails', label: 'Lines behind players' },
  { id: 'bright', label: 'No shadows on the map' },
  { id: 'fps', label: 'Frames per second' },
];

function Switches(props: { lines: readonly SwitchLine[]; disabled?: boolean }) {
  return (
    <For each={props.lines}>
      {(s) => (
        <label class={`flex items-center gap-2 ${props.disabled ? 'text-text-2' : 'text-text-1'}`}>
          <input
            type="checkbox"
            disabled={props.disabled}
            checked={display()[s.id]}
            onChange={(e) => setDisplay({ [s.id]: e.currentTarget.checked })}
            class="accent-accent"
          />
          {s.label}
        </label>
      )}
    </For>
  );
}

/** A slider for the usual values, and a field that takes any value the game does. */
function NumberSetting(props: {
  id: 'fov' | 'brightness';
  label: string;
  from: number;
  to: number;
  step: number;
}) {
  const [least, most] = RANGES[props.id];
  const set = (text: string) => {
    const value = Number(text);
    if (text.trim() && value >= least && value <= most) setDisplay({ [props.id]: value });
  };
  return (
    <div class="flex items-center gap-2">
      <input
        type="range"
        min={props.from}
        max={props.to}
        step={props.step}
        aria-label={`${props.label}, slider`}
        value={display()[props.id]}
        onInput={(e) => set(e.currentTarget.value)}
        class="min-w-0 flex-1 accent-accent"
      />
      <input
        type="number"
        min={least}
        max={most}
        step={props.step}
        placeholder={String(DISPLAY[props.id])}
        aria-label={props.label}
        title={`Any value from ${least} to ${most}`}
        value={display()[props.id]}
        onInput={(e) => set(e.currentTarget.value)}
        onBlur={(e) => {
          // What the game does not take goes back to what is set
          e.currentTarget.value = String(display()[props.id]);
        }}
        class={`tabular w-16 text-right ${FIELD}`}
      />
    </div>
  );
}

/** How the 3D view looks. */
export function DisplayPanel() {
  const quality = () => display().quality;
  return (
    <div class="absolute right-2 bottom-full z-20 mb-1 max-h-[60vh] w-80 max-w-[calc(100%-1rem)] overflow-y-auto rounded border border-border-strong bg-bg-1 text-[12px] shadow-lg">
      <Section title="Picture quality">
        <Segmented
          label="Quality"
          options={PRESETS}
          value={presetOf(quality())}
          onChange={(id) => {
            const preset = PRESETS.find((p) => p.id === id);
            if (preset) setDisplay({ quality: preset.quality });
          }}
        />
        <details>
          <summary class="cursor-pointer text-text-1 hover:text-text-0">All settings</summary>
          <div class="mt-1.5 flex flex-col gap-1">
            <For each={QUALITY_SETTINGS}>
              {(s) => (
                <label
                  class="flex items-center justify-between gap-2 text-text-1"
                  title={'title' in s ? s.title : undefined}
                >
                  {s.label}
                  <select
                    value={String(quality()[s.id])}
                    onChange={(e) =>
                      setDisplay({
                        quality: { ...quality(), [s.id]: Number(e.currentTarget.value) },
                      })
                    }
                    class={`w-32 ${FIELD}`}
                  >
                    <For each={s.options}>
                      {([value, label]) => <option value={String(value)}>{label}</option>}
                    </For>
                  </select>
                </label>
              )}
            </For>
          </div>
        </details>
      </Section>
      <Section title="Brightness">
        <NumberSetting id="brightness" label="Brightness" from={0.5} to={2} step={0.1} />
      </Section>
      <Section title="Field of view">
        <NumberSetting id="fov" label="Field of view" from={65} to={120} step={1} />
      </Section>
      <Section title="Players through walls">
        <Segmented
          label="Players through walls"
          options={XRAYS}
          value={display().xray}
          onChange={(xray) => setDisplay({ xray })}
        />
      </Section>
      <Section title="On the screen (HUD)">
        <Switches lines={[{ id: 'hud', label: 'All of it' }]} />
        <div class="flex flex-col gap-1.5 pl-5">
          <Switches lines={HUD_PARTS} disabled={!display().hud} />
        </div>
      </Section>
      <Section title="In the world">
        <Switches lines={OTHERS} />
      </Section>
    </div>
  );
}
