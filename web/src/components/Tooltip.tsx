import { Show, createSignal, onSettled } from 'solid-js';

const DELAY_MS = 350;
/** Moving on to the next button this soon after a hint shows its hint at once. */
const WARM_MS = 400;
const MAX_WIDTH = 260;
const GAP = 6;

interface Hint {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly isAbove: boolean;
}

function placeHint(el: Element, text: string): Hint {
  const box = el.getBoundingClientRect();
  const half = MAX_WIDTH / 2 + GAP;
  const center = box.left + box.width / 2;
  const isAbove = box.bottom > window.innerHeight - 90;
  return {
    text,
    left: Math.max(half, Math.min(window.innerWidth - half, center)),
    top: isAbove ? box.top - GAP : box.bottom + GAP,
    isAbove,
  };
}

/** Shows the `title` of what is hovered or focused, sooner and easier to read than the browser does. */
export function Tooltip() {
  const [hint, setHint] = createSignal<Hint | null>(null);

  onSettled(() => {
    let target: Element | null = null;
    let title = '';
    /** Pressed: no hint again until the pointer has been elsewhere. */
    let pressed: Element | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isShown = false;
    let hiddenAt = -WARM_MS;

    const leave = () => {
      clearTimeout(timer);
      // Taken off while hovered so the browser does not show its own
      if (target && !target.hasAttribute('title')) target.setAttribute('title', title);
      target = null;
      if (isShown) hiddenAt = performance.now();
      isShown = false;
      setHint(null);
    };
    const enter = (from: EventTarget | null) => {
      const el = from instanceof Element ? from.closest('[title]') : null;
      if (from instanceof Node && target?.contains(from)) return;
      leave();
      if (el && el === pressed) return;
      pressed = null;
      const text = el?.getAttribute('title');
      if (!el || !text) return;
      target = el;
      title = text;
      el.removeAttribute('title');
      const wait = performance.now() - hiddenAt < WARM_MS ? 0 : DELAY_MS;
      timer = setTimeout(() => {
        if (!el.isConnected) return;
        isShown = true;
        setHint(placeHint(el, text));
      }, wait);
    };

    const events = new AbortController();
    const options = { signal: events.signal, capture: true, passive: true };
    document.addEventListener(
      'pointerover',
      (e) => {
        if (e.pointerType !== 'touch') enter(e.target);
      },
      options,
    );
    document.addEventListener(
      'focusin',
      (e) => {
        if (e.target instanceof Element && e.target.matches(':focus-visible')) enter(e.target);
      },
      options,
    );
    document.documentElement.addEventListener('pointerleave', leave, { signal: events.signal });
    document.addEventListener(
      'pointerdown',
      (e) => {
        leave();
        pressed = e.target instanceof Element ? e.target.closest('[title]') : null;
      },
      options,
    );
    for (const type of ['focusout', 'keydown', 'scroll'] as const) {
      document.addEventListener(type, leave, options);
    }
    return () => {
      events.abort();
      leave();
    };
  });

  return (
    <Show when={hint()}>
      {(h) => (
        <div
          role="tooltip"
          style={{
            left: `${h().left}px`,
            top: `${h().top}px`,
            'max-width': `${MAX_WIDTH}px`,
            transform: `translate(-50%, ${h().isAbove ? '-100%' : '0'})`,
          }}
          class="pointer-events-none fixed z-50 rounded border border-border-strong bg-bg-3 px-2 py-1 text-[12px] text-text-0"
        >
          {h().text}
        </div>
      )}
    </Show>
  );
}
