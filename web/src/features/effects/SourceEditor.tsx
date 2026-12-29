import { For, Show, createMemo, createSignal } from 'solid-js';
import { triggerDownload } from '../../lib/dds';
import { IconDownload } from '../../components/Icons';
import { diffHunks, diffLines } from './diff';
import { isOwnStored } from './ownEffects';
import { BUTTON, Toggle } from './parts';
import {
  applyDraft,
  autoApply,
  discardDraft,
  draftEfx,
  draftText,
  isEdited,
  originalText,
  removeOwnEffect,
  setAutoApply,
  setDraft,
  sourcePath,
} from './stageStore';

const DIFF_CLASS = { same: 'text-text-2', added: 'text-green', removed: 'text-red' };
const DIFF_SIGN = { same: ' ', added: '+', removed: '-' };

/** Text as the game stores it, one byte a character. */
function gameBytes(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(text, (c) => (c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63));
}

function insertTab(area: HTMLTextAreaElement): void {
  area.setRangeText('\t', area.selectionStart, area.selectionEnd, 'end');
  setDraft(area.value);
}

function onEditorKey(e: KeyboardEvent & { currentTarget: HTMLTextAreaElement }): void {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    applyDraft();
  } else if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    insertTab(e.currentTarget);
  }
}

export function SourceEditor(props: { effectId: string; isOwn: boolean }) {
  const [showDiff, setShowDiff] = createSignal(false);
  let gutter: HTMLPreElement | undefined;

  const lineNumbers = createMemo(() =>
    draftText()
      .split('\n')
      .map((_, i) => i + 1)
      .join('\n'),
  );
  const hunks = createMemo(() =>
    showDiff() ? diffHunks(diffLines(originalText(), draftText())) : [],
  );

  const download = () => {
    const name = props.effectId.split('/').pop() ?? 'effect';
    triggerDownload(`${name}.efx`, new Blob([gameBytes(draftText())], { type: 'text/plain' }));
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
        <Toggle
          label="Auto"
          title="Play every change as you type, unless it has an error"
          value={autoApply()}
          onChange={setAutoApply}
        />
        <button
          type="button"
          onClick={() => applyDraft()}
          title="Play the text now (Ctrl+Enter)"
          class={BUTTON}
        >
          Apply
        </button>
        <Toggle
          label="Changes"
          title="Show only the lines you changed"
          value={showDiff()}
          onChange={setShowDiff}
        />
        <button
          type="button"
          disabled={!isEdited()}
          title="Go back to the original text"
          onClick={() => {
            if (window.confirm('Throw away all your changes to this effect?')) discardDraft();
          }}
          class={BUTTON}
        >
          Undo all
        </button>
        <button
          type="button"
          onClick={download}
          title="Download the .efx, ready to put in your mod"
          aria-label="Download the .efx"
          class={BUTTON}
        >
          <IconDownload />
        </button>
        <Show when={props.isOwn}>
          <button
            type="button"
            title="Delete this effect of yours from this browser"
            onClick={() => {
              if (window.confirm(`Delete ${props.effectId}? This can not be undone.`)) {
                removeOwnEffect();
              }
            }}
            class={BUTTON}
          >
            Delete
          </button>
        </Show>
        <span class={`ml-auto text-[11px] ${draftEfx()?.failed ? 'text-red' : 'text-text-2'}`}>
          {draftEfx()?.failed ? 'Error' : isEdited() ? 'Edited' : 'Original'}
        </span>
      </div>

      <Show when={props.isOwn && !isOwnStored()}>
        <p class="border-b border-border px-3 py-2 text-[11px] text-red">
          This browser can not store your effect. Download it before you leave.
        </p>
      </Show>
      <Show when={draftEfx()?.failed}>
        <p class="border-b border-border px-3 py-2 font-mono text-[11px] text-red">
          {draftEfx()?.log.at(-1)}
        </p>
      </Show>

      <Show
        when={!showDiff()}
        fallback={
          <pre class="min-h-0 flex-1 overflow-auto bg-bg-0 p-2 text-[11px]">
            <For each={hunks()} fallback="No changes.">
              {(line) => (
                <div class={line ? DIFF_CLASS[line.kind] : 'text-text-2'}>
                  {line ? `${DIFF_SIGN[line.kind]} ${line.text}` : '...'}
                </div>
              )}
            </For>
          </pre>
        }
      >
        <div class="flex min-h-64 flex-1 overflow-hidden bg-bg-0 font-mono text-[12px]">
          <pre
            ref={(el) => {
              gutter = el;
            }}
            aria-hidden="true"
            class="w-10 shrink-0 overflow-hidden border-r border-border px-1.5 py-2 text-right text-text-2 select-none"
          >
            {lineNumbers()}
          </pre>
          <textarea
            aria-label="Source of the effect"
            spellcheck={false}
            readonly={sourcePath() === null}
            wrap="off"
            value={draftText()}
            onInput={(e) => setDraft(e.currentTarget.value)}
            onKeyDown={onEditorKey}
            onScroll={(e) => {
              if (gutter) gutter.scrollTop = e.currentTarget.scrollTop;
            }}
            class="min-h-0 flex-1 resize-none bg-bg-0 p-2 text-text-0 focus:outline-none"
          />
        </div>
      </Show>
    </div>
  );
}
