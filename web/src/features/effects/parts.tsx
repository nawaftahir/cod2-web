import { For, Show, createSignal } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { IconCheck, IconCopy } from '../../components/Icons';

export const BUTTON =
  'inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded border border-border bg-bg-0 px-2 text-[11px] text-text-1 hover:border-border-strong hover:text-text-0 aria-pressed:bg-bg-3 aria-pressed:text-text-0';
/** The one thing to do next. */
export const MAIN_BUTTON =
  'inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded bg-accent px-3 text-[12px] font-medium text-bg-0 transition-[background-color] duration-150 hover:bg-accent-bright';
export const FIELD =
  'h-7 min-w-0 rounded border border-border bg-bg-0 px-2 text-[12px] text-text-0 focus:border-accent focus:outline-none';

export function Toggle(props: {
  label: string;
  title?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.value ? 'true' : 'false'}
      title={props.title}
      onClick={() => props.onChange(!props.value)}
      class={BUTTON}
    >
      {props.label}
    </button>
  );
}

export function Segmented<T extends string | number>(props: {
  label: string;
  options: readonly { readonly id: T; readonly label: string; readonly title?: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={props.label}
      class="inline-flex overflow-hidden rounded border border-border bg-bg-0"
    >
      <For each={props.options}>
        {(opt) => (
          <button
            type="button"
            aria-pressed={props.value === opt.id ? 'true' : 'false'}
            title={opt.title}
            onClick={() => props.onChange(opt.id)}
            class="h-7 px-2 text-[11px] text-text-2 hover:text-text-0 aria-pressed:bg-bg-3 aria-pressed:text-text-0"
          >
            {opt.label}
          </button>
        )}
      </For>
    </div>
  );
}

export function CopyButton(props: { text: string; label: string }) {
  const [copied, setCopied] = createSignal(false);
  const copy = async () => {
    await navigator.clipboard.writeText(props.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };
  return (
    <button type="button" title={props.text} onClick={() => void copy()} class={BUTTON}>
      <Show when={copied()} fallback={<IconCopy />}>
        <IconCheck class="text-green" />
      </Show>
      {props.label}
    </button>
  );
}

export interface RefItem {
  readonly name: string;
  readonly hint?: string;
  readonly isMissing?: boolean;
  readonly onOpen: () => void;
}

/** A titled list of links, nothing at all when it is empty. */
export function RefList(props: { title: string; items: readonly RefItem[] }) {
  return (
    <Show when={props.items.length > 0}>
      <Section title={`${props.title} (${props.items.length})`}>
        <div class="divide-y divide-border rounded border border-border bg-bg-0">
          <For each={props.items}>
            {(item) => (
              <button
                type="button"
                title={item.name}
                onClick={() => item.onOpen()}
                class="flex w-full items-center justify-between gap-2 px-2 py-1 text-left font-mono text-[11px] text-text-0 hover:text-accent"
              >
                <span class="truncate">{item.name}</span>
                <span class={`shrink-0 ${item.isMissing ? 'text-red' : 'text-text-2'}`}>
                  {item.isMissing ? 'missing' : item.hint}
                </span>
              </button>
            )}
          </For>
        </div>
      </Section>
    </Show>
  );
}

export function Section(props: { title: string; children: JSX.Element }) {
  return (
    <section class="flex flex-col gap-1.5 p-3">
      <h3 class="text-[12px] font-semibold text-text-0">{props.title}</h3>
      {props.children}
    </section>
  );
}
