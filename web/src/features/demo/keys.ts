import { spacePressesFocused } from '../../lib/focus';
import {
  currentTime,
  demoStart,
  loop,
  markClip,
  play,
  seek,
  setClip,
  setLoop,
  setSpeed,
  stepSpeed,
} from './clock';
import { setPickedPlayer, stepKill, stepPlayer, stepRound } from './store';
import { stepFrame, togglePlay } from './Transport';

const jump = (seconds: number) => seek(currentTime() + seconds * 1000);

interface PageKey {
  readonly keys: readonly string[];
  readonly shown: string;
  readonly does: string;
  readonly run: (e: KeyboardEvent) => void;
}

export const PAGE_KEYS: readonly PageKey[] = [
  { keys: [' '], shown: 'Space', does: 'Play or pause', run: togglePlay },
  {
    keys: ['ArrowLeft', 'ArrowRight'],
    shown: 'Left, Right',
    does: '3 seconds back or on, with Shift 10',
    run: (e) => jump((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 3)),
  },
  {
    keys: ['ArrowUp', 'ArrowDown'],
    shown: 'Up, Down',
    does: 'Faster or slower, with Shift normal speed',
    run: (e) => (e.shiftKey ? setSpeed(1) : stepSpeed(e.key === 'ArrowUp' ? 1 : -1)),
  },
  { keys: [','], shown: ',', does: 'One server frame back', run: () => stepFrame(-1) },
  { keys: ['.'], shown: '.', does: 'One server frame on', run: () => stepFrame(1) },
  { keys: ['['], shown: '[', does: 'Previous round', run: () => stepRound(-1) },
  { keys: [']'], shown: ']', does: 'Next round', run: () => stepRound(1) },
  { keys: ['j'], shown: 'J', does: 'Previous kill', run: () => stepKill(-1) },
  { keys: ['k'], shown: 'K', does: 'Next kill', run: () => stepKill(1) },
  { keys: ['p'], shown: 'P', does: 'Follow the previous player', run: () => stepPlayer(-1) },
  { keys: ['n'], shown: 'N', does: 'Follow the next player', run: () => stepPlayer(1) },
  {
    keys: ['r'],
    shown: 'R',
    does: 'Back to the player who recorded',
    run: () => setPickedPlayer(null),
  },
  { keys: ['i'], shown: 'I', does: 'The clip starts here', run: () => markClip('from') },
  { keys: ['o'], shown: 'O', does: 'The clip ends here', run: () => markClip('to') },
  { keys: ['l'], shown: 'L', does: 'Loop the clip', run: () => setLoop(!loop()) },
  {
    keys: ['x'],
    shown: 'X',
    does: 'Forget the clip',
    run: () => setClip({ from: null, to: null }),
  },
  { keys: ['Home'], shown: 'Home', does: 'Start of the demo', run: () => seek(demoStart()) },
];

/** The keys of the page while a demo is open. `more` are the ones only the open view has. */
export function bindDemoKeys(more: () => readonly PageKey[]): () => void {
  const onKey = (e: KeyboardEvent) => {
    // The free camera has the keys while it has the mouse
    if (document.pointerLockElement) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const focused = document.activeElement;
    if (focused?.matches('input:not([type=checkbox]), textarea, select')) return;
    if (e.key === ' ' && spacePressesFocused()) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const found = [...more(), ...PAGE_KEYS].find((k) => k.keys.includes(key));
    if (!found) return;
    e.preventDefault();
    found.run(e);
  };
  window.addEventListener('keydown', onKey);
  return () => {
    window.removeEventListener('keydown', onKey);
    play(false);
  };
}

export type { PageKey };
