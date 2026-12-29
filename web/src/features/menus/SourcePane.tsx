import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import { IconDownload } from '../../components/Icons';
import { triggerDownload } from '../../lib/dds';
import { vfsRevision } from '../../lib/sources';
import { diffHunks, diffLines } from '../effects/diff';
import { BUTTON, FIELD, Toggle } from '../effects/parts';
import { gameBytes, isOwnStored, keepLineEnds, ownFiles } from './ownMenus';
import { showSource, sourceTarget } from './stageStore';
import { dropOwnFile, editFile, gameText, type MenuEntry } from './store';

const DIFF_CLASS = { same: 'text-text-2', added: 'text-green', removed: 'text-red' };
const DIFF_SIGN = { same: ' ', added: '+', removed: '-' };
const LINE_H = 18;
const EDIT_DELAY_MS = 200;

const lines = (text: string) => text.replace(/\r\n?/g, '\n');

interface Draft {
  readonly path: string;
  /** The text of the game, null for a file made here. */
  readonly base: string | null;
  readonly text: string;
}

export function SourcePane(props: { entry: MenuEntry }) {
  const [draft, setDraft] = createSignal<Draft | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [retries, setRetries] = createSignal(0);
  const [showDiff, setShowDiff] = createSignal(false);
  let area: HTMLTextAreaElement | undefined;
  let gutter: HTMLPreElement | undefined;
  let timer = 0;
  let unsaved: Draft | null = null;

  const files = createMemo(() => {
    const { path } = props.entry.file;
    return [
      path,
      ...[...props.entry.file.files].filter((f) => f !== path.toLowerCase()).toSorted(),
    ];
  });
  const shownPath = createMemo(() => {
    const wanted = sourceTarget()?.file.toLowerCase();
    return files().find((f) => f.toLowerCase() === wanted) ?? props.entry.file.path;
  });
  const own = createMemo(() => ownFiles().get(shownPath().toLowerCase()));

  const save = () => {
    window.clearTimeout(timer);
    if (unsaved) editFile(unsaved.path, unsaved.base ?? '', unsaved.text);
    unsaved = null;
  };

  createEffect(
    () => ({ path: shownPath(), own: own(), rev: vfsRevision(), retry: retries() }),
    ({ path, own: mine }, before) => {
      if (before && before.path !== path) save();
      // What is typed is newer than what is stored
      if (unsaved) return;
      setLoadError(null);
      if (mine) {
        setDraft({ path, base: mine.isNew ? null : mine.base, text: mine.text });
        return;
      }
      let isOld = false;
      void gameText(path).then(
        (text) => {
          if (!isOld && !unsaved) setDraft({ path, base: text ?? '', text: text ?? '' });
        },
        (err: unknown) => {
          if (isOld) return;
          setDraft(null);
          setLoadError(err instanceof Error ? err.message : String(err));
        },
      );
      return () => {
        isOld = true;
      };
    },
  );
  // Leaving the tab must not lose the last letters
  createEffect(
    () => undefined,
    () => save,
  );

  // Go to a line once its file is there
  createEffect(
    () => ({ target: sourceTarget(), path: draft()?.path }),
    ({ target, path }) => {
      if (!area || !target || !path || target.file.toLowerCase() !== path.toLowerCase()) return;
      const all = area.value.split('\n');
      const start = all.slice(0, target.line - 1).reduce((n, l) => n + l.length + 1, 0);
      area.scrollIntoView({ block: 'nearest' });
      area.focus({ preventScroll: true });
      area.setSelectionRange(start, start + (all[target.line - 1]?.length ?? 0));
      area.scrollTop = Math.max(0, (target.line - 1) * LINE_H - area.clientHeight / 3);
      area.scrollLeft = 0;
    },
  );

  const setText = (value: string) => {
    const old = draft();
    if (!old) return;
    unsaved = { ...old, text: keepLineEnds(old.text, value) };
    setDraft(unsaved);
    window.clearTimeout(timer);
    timer = window.setTimeout(save, EDIT_DELAY_MS);
  };
  const isEdited = () => {
    const d = draft();
    return d !== null && d.base !== null && d.text !== d.base;
  };
  const isNew = () => draft()?.base === null;
  const text = createMemo(() => lines(draft()?.text ?? ''));
  const lineNumbers = createMemo(() =>
    text()
      .split('\n')
      .map((_, i) => i + 1)
      .join('\n'),
  );
  const hunks = createMemo(() =>
    showDiff() ? diffHunks(diffLines(lines(draft()?.base ?? ''), text())) : [],
  );
  const error = createMemo(() => props.entry.file.error);

  const drop = () => {
    const d = draft();
    if (!d) return;
    const ask = d.base === null ? `Delete ${d.path}?` : `Throw away your changes to ${d.path}?`;
    if (!window.confirm(`${ask} This can not be undone.`)) return;
    window.clearTimeout(timer);
    unsaved = null;
    dropOwnFile(d.path);
  };
  const download = () => {
    const d = draft();
    if (!d) return;
    const name = d.path.split('/').pop() ?? 'my.menu';
    triggerDownload(name, new Blob([gameBytes(d.text)], { type: 'text/plain' }));
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
        <select
          aria-label="File to edit"
          title="The menu file and the files it includes"
          value={shownPath()}
          onChange={(e) => showSource({ file: e.currentTarget.value, line: 1 })}
          class={`${FIELD} w-full`}
        >
          <For each={files()}>
            {(f) => (
              <option value={f}>
                {f}
                {ownFiles().has(f.toLowerCase()) ? ' (edited)' : ''}
              </option>
            )}
          </For>
        </select>
        <Toggle
          label="Changes"
          title="Show only the lines that are not as in the game"
          value={showDiff()}
          onChange={setShowDiff}
        />
        <button
          type="button"
          disabled={!isEdited() && !isNew()}
          title={
            isNew() ? 'Delete this file of yours from this browser' : 'Go back to the game’s text'
          }
          onClick={drop}
          class={BUTTON}
        >
          {isNew() ? 'Delete' : 'Undo all'}
        </button>
        <button
          type="button"
          disabled={!draft()}
          onClick={download}
          title={`Download the file, to put in your mod as ${shownPath()}`}
          aria-label="Download the file"
          class={BUTTON}
        >
          <IconDownload />
        </button>
      </div>

      <Show when={!isOwnStored()}>
        <p class="border-b border-border px-3 py-2 text-[11px] text-red">
          This browser can not store your changes. Download the file before you leave.
        </p>
      </Show>
      <Show when={shownPath() !== props.entry.file.path && isEdited()}>
        <p class="border-b border-border px-3 py-2 text-[11px] text-text-1">
          Every menu that includes this file uses your version now.
        </p>
      </Show>
      <Show when={error()}>
        {(err) => (
          <button
            type="button"
            title="Go to this line"
            onClick={() => showSource(err().place)}
            class="border-b border-border px-3 py-2 text-left font-mono text-[11px] text-red hover:underline"
          >
            {err().place.file}:{err().place.line} {err().text}
          </button>
        )}
      </Show>
      <Show when={loadError()}>
        {(message) => (
          <div role="alert" class="flex items-center gap-3 px-3 py-2 text-[12px]">
            <span class="min-w-0 flex-1 break-words">Could not load the file. {message()}</span>
            <button
              type="button"
              title="Try loading the file again"
              onClick={() => setRetries((n) => n + 1)}
              class={BUTTON}
            >
              Retry
            </button>
          </div>
        )}
      </Show>

      <Show when={showDiff()}>
        <pre class="min-h-0 flex-1 overflow-auto bg-bg-0 p-2 text-[11px]">
          <For each={hunks()} fallback="No changes.">
            {(line) => (
              <div class={line ? DIFF_CLASS[line.kind] : 'text-text-2'}>
                {line ? `${DIFF_SIGN[line.kind]} ${line.text}` : '...'}
              </div>
            )}
          </For>
        </pre>
      </Show>
      <div
        class={`h-96 overflow-hidden bg-bg-0 lg:h-auto lg:flex-1 font-mono text-[12px] leading-[18px] ${showDiff() ? 'hidden' : 'flex'}`}
      >
        <pre
          ref={(el) => {
            gutter = el;
          }}
          aria-hidden="true"
          class="w-10 shrink-0 overflow-hidden border-r border-border px-1.5 py-2 text-right leading-[18px] text-text-2 select-none"
        >
          {lineNumbers()}
        </pre>
        <textarea
          ref={(el) => {
            area = el;
          }}
          aria-label="Source of the menu"
          title={shownPath()}
          spellcheck={false}
          readonly={!draft()}
          wrap="off"
          value={text()}
          onInput={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Tab' || e.shiftKey) return;
            e.preventDefault();
            const el = e.currentTarget;
            el.setRangeText('\t', el.selectionStart, el.selectionEnd, 'end');
            setText(el.value);
          }}
          onScroll={(e) => {
            if (gutter) gutter.scrollTop = e.currentTarget.scrollTop;
          }}
          class="min-h-0 min-w-0 flex-1 resize-none bg-bg-0 p-2 leading-[18px] text-text-0 focus:outline-none"
        />
      </div>
    </div>
  );
}
