import { createSignal } from 'solid-js';

/** What moves the time while the 3D view plays. Without one the page counts by itself. */
export interface ClockDriver {
  seek(time: number): void;
  /** The time line is being dragged. */
  scrub(time: number): void;
  play(on: boolean): void;
  setSpeed(speed: number): void;
}

export const SPEEDS = [0.1, 0.25, 0.5, 1, 1.5, 2, 4, 8, 16];
/** A tab that was in the background must not jump ahead. */
const MAX_FRAME_MS = 250;

const [time, setTimeSignal] = createSignal(0);
const [playing, setPlayingSignal] = createSignal(false);
const [speed, setSpeedSignal] = createSignal(1);
const [clip, setClipSignal] = createSignal<Clip>({ from: null, to: null });
const [loop, setLoopSignal] = createSignal(false);
export { clip, loop, playing, speed, time };

export interface Clip {
  readonly from: number | null;
  readonly to: number | null;
}

// Signals change after the current task, so the clock counts in plain variables
let now = 0;
let start = 0;
let end = 0;
let running = false;
let rate = 1;
let range: Clip = { from: null, to: null };
let looping = false;
let driver: ClockDriver | null = null;
let held = false;
let frame = 0;
let last = 0;

const clamp = (t: number) => Math.min(end, Math.max(start, t));

function tick(at: number): void {
  const step = Math.min(MAX_FRAME_MS, at - last) * rate;
  last = at;
  frame = requestAnimationFrame(tick);
  if (!held) moved(now + step);
}

/** The time of the page stands while there is no picture to see yet. */
export function hold(on: boolean): void {
  held = on;
}

function count(on: boolean): void {
  cancelAnimationFrame(frame);
  if (!on) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

/** The time went on to `t` by itself: loops the clip, stops at the end. */
export function moved(t: number): void {
  if (looping && running && range.from !== null && range.to !== null && t >= range.to) {
    seek(range.from);
    return;
  }
  now = clamp(t);
  setTimeSignal(now);
  if (now >= end && running) play(false);
}

export const currentTime = () => now;
export const clipRange = () => range;
export const isRunning = () => running;
export const demoStart = () => start;
export const demoEnd = () => end;

export function setDemoTimes(from: number, to: number): void {
  play(false);
  start = from;
  end = to;
  setClip({ from: null, to: null });
  setLoop(false);
  now = start;
  setTimeSignal(now);
}

export function seek(t: number): void {
  now = clamp(t);
  setTimeSignal(now);
  driver?.seek(now);
}

export function scrub(t: number): void {
  now = clamp(t);
  setTimeSignal(now);
  driver?.scrub(now);
}

export function play(on: boolean): void {
  if (on && now >= end) seek(start);
  running = on;
  setPlayingSignal(on);
  if (driver) driver.play(on);
  else count(on);
}

export function setSpeed(value: number): void {
  rate = value;
  setSpeedSignal(value);
  driver?.setSpeed(value);
}

export function stepSpeed(by: 1 | -1): void {
  const next = by > 0 ? SPEEDS.find((s) => s > rate) : SPEEDS.findLast((s) => s < rate);
  if (next) setSpeed(next);
}

export function setClip(value: Clip): void {
  range = value;
  setClipSignal(value);
}

/** A new start after the end (or an end before the start) drops the other one. */
export function markClip(edge: 'from' | 'to'): void {
  const next = { ...range, [edge]: now };
  const isBackwards = next.from !== null && next.to !== null && next.from >= next.to;
  setClip(isBackwards ? { from: null, to: null, [edge]: now } : next);
}

export function setLoop(on: boolean): void {
  looping = on;
  setLoopSignal(on);
}

export function setDriver(next: ClockDriver | null): void {
  driver = next;
  count(!next && running);
  if (!next) return;
  next.setSpeed(rate);
  next.seek(now);
  next.play(running);
}

/** `m:ss`, with tenths `m:ss.t`. Counted from the start of the demo. */
export function clock(t: number, tenths = false): string {
  const ms = Math.max(0, t - start);
  const s = Math.floor(ms / 1000);
  const text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return tenths ? `${text}.${Math.floor((ms % 1000) / 100)}` : text;
}

/** "90", "1:30" or "1:30.5" as a time of the demo, null when it is none. */
export function parseClock(text: string): number | null {
  const parts = text.trim().split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  return start + parts.reduce((sum, p) => sum * 60 + Number(p), 0) * 1000;
}
