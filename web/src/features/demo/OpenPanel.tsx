import { Show, createSignal } from 'solid-js';
import { BUTTON, FIELD, MAIN_BUTTON } from '../effects/parts';
import { cancelOpen, demoError, loading, openDemoFiles, openDemoUrl } from './store';

/** The button that opens a file of the visitor. */
export function PickDemo(props: { label: string; isMain?: boolean }) {
  let input: HTMLInputElement | undefined;
  return (
    <>
      <input
        ref={(el) => {
          input = el;
        }}
        type="file"
        accept=".dm_1"
        multiple
        class="hidden"
        aria-label="Demo files"
        onChange={(e) => {
          void openDemoFiles([...(e.currentTarget.files ?? [])]);
          e.currentTarget.value = '';
        }}
      />
      <button
        type="button"
        title="Open .dm_1 files from your computer. They stay on your computer"
        onClick={() => input?.click()}
        class={props.isMain ? MAIN_BUTTON : BUTTON}
      >
        {props.label}
      </button>
    </>
  );
}

const STEPS = { download: 'Downloading', read: 'Reading' };

/** What is being opened and how far it is. */
export function LoadingBar() {
  return (
    <Show when={loading()}>
      {(l) => (
        <div role="status" class="flex w-full max-w-md flex-col gap-1.5 text-[12px] text-text-1">
          <div class="flex items-center gap-2">
            <span class="min-w-0 flex-1 truncate">
              {STEPS[l().step]} {l().name}
              {l().map ? ` (${l().map})` : ''}
            </span>
            <span class="tabular">
              {l().fraction === null ? '' : `${Math.round((l().fraction ?? 0) * 100)}%`}
            </span>
            <button type="button" title="Stop opening it" onClick={cancelOpen} class={BUTTON}>
              Cancel
            </button>
          </div>
          <div class="h-1.5 overflow-hidden rounded bg-bg-3">
            <div class="h-full bg-accent" style={{ width: `${(l().fraction ?? 0) * 100}%` }} />
          </div>
        </div>
      )}
    </Show>
  );
}

export function OpenError() {
  return (
    <Show when={demoError()}>
      {(text) => (
        <p role="alert" class="m-0 max-w-md text-[12px] break-words text-red">
          {text()}
        </p>
      )}
    </Show>
  );
}

/** The page without a demo. */
export function OpenPanel() {
  const [address, setAddress] = createSignal('');
  return (
    <div class="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 class="m-0 text-[15px] font-semibold">Watch a Call of Duty 2 demo</h1>
      <p class="m-0 max-w-md text-text-1">
        Drop .dm_1 files here to see the match from above or in 3D, the scoreboard, every round and
        every kill. The files stay on your computer.
      </p>
      <p class="m-0 max-w-md text-[12px] text-text-2">
        The game saves demos in the <code>demos</code> folder of <code>main</code>, or of the mod
        you played with. To record one, type <code>/record</code> in the console of the game.
      </p>
      <Show when={!loading()} fallback={<LoadingBar />}>
        <PickDemo label="Choose a demo" isMain />
        <form
          class="flex w-full max-w-md gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void openDemoUrl(address());
          }}
        >
          <input
            type="url"
            required
            aria-label="Address of a demo"
            placeholder="or https://.../match.dm_1"
            value={address()}
            onInput={(e) => setAddress(e.currentTarget.value)}
            class={`${FIELD} flex-1`}
          />
          <button type="submit" title="Download the demo and open it" class={BUTTON}>
            Open
          </button>
        </form>
      </Show>
      <OpenError />
    </div>
  );
}
