import { createSignal } from 'solid-js';
import { decodeWav } from '@cod2-web/sound';
import { getActiveGameFs, initGameFiles } from '../../lib/sources';

/** A decoded sound file. */
export interface Clip {
  readonly path: string;
  readonly buffer: AudioBuffer;
  /** False when the browser decoded it (mp3), which hides the sample rate of the file. */
  readonly isWav: boolean;
  /** The highest sample of each slice of the file, 0..1. */
  readonly peaks: Float32Array;
}

export interface Part {
  readonly clip: Clip;
  readonly volume: number;
  readonly rate: number;
  /** Seconds before it starts. */
  readonly delay: number;
  readonly loop: boolean;
  /** The volume at a distance, 0..1. */
  readonly atDistance: (distance: number) => number;
}

/** The file is not in the game files, so loading it again would not help. */
export class MissingSound extends Error {}

const PEAKS = 600;
// 128 MB: a music file of 4 MB takes 90 MB once it is decoded
const MAX_SAMPLES = 32 * 1024 * 1024;
const FADE_S = 0.015;

const [playing, setPlaying] = createSignal(false);
/** Seconds into the file of the first part. */
const [playTime, setPlayTime] = createSignal(0);
const [volume, setVolumeSignal] = createSignal(0.8);

export { playTime, playing, volume };

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let live: { source: AudioBufferSourceNode; gain: GainNode; part: Part }[] = [];
let frame = 0;
let clips = new Map<string, Clip>();
let clipsFs: unknown = null;

/** Browsers only let sound start from a click or a key, so call this in the handler. */
export function wakeAudio(): void {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = volume();
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

function findPeaks(buffer: AudioBuffer): Float32Array {
  const peaks = new Float32Array(PEAKS);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const slot = Math.floor((i / data.length) * PEAKS);
      const level = Math.abs(data[i]);
      if (level > peaks[slot]) peaks[slot] = level;
    }
  }
  return peaks;
}

const sampleCount = ({ buffer }: Clip) => buffer.length * buffer.numberOfChannels;

export async function loadClip(path: string): Promise<Clip> {
  const fs = getActiveGameFs() ?? (await initGameFiles());
  if (fs !== clipsFs) {
    clips = new Map();
    clipsFs = fs;
  }
  const known = clips.get(path);
  if (known) return known;
  if (!fs?.exists(`sound/${path}`)) {
    throw new MissingSound(`sound/${path} is not in the game files.`);
  }
  const bytes = await fs.read(`sound/${path}`);

  let buffer: AudioBuffer;
  const wav = decodeWav(bytes);
  if (wav) {
    buffer = new AudioBuffer({
      length: Math.max(1, wav.channels[0].length),
      numberOfChannels: wav.channels.length,
      sampleRate: wav.sampleRate,
    });
    wav.channels.forEach((data, i) => buffer.copyToChannel(new Float32Array(data), i));
  } else {
    // decodeAudioData takes the bytes away, so it gets its own copy
    buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(
      new Uint8Array(bytes).buffer,
    );
  }
  const clip = { path, buffer, isWav: wav !== null, peaks: findPeaks(buffer) };
  if (clipsFs === fs) {
    clips.set(path, clip);
    // The oldest go first, the new one stays
    let samples = [...clips.values()].reduce((sum, c) => sum + sampleCount(c), 0);
    for (const [key, old] of clips) {
      if (samples <= MAX_SAMPLES || old === clip) break;
      clips.delete(key);
      samples -= sampleCount(old);
    }
  }
  return clip;
}

export function stopSound(): void {
  cancelAnimationFrame(frame);
  for (const { source } of live) {
    source.onended = null;
    source.stop();
  }
  live = [];
  setPlaying(false);
  setPlayTime(0);
}

/** Plays the parts together, from `from` seconds into the file of the first one. */
export function startSound(parts: readonly Part[], distance: number, from = 0): void {
  wakeAudio();
  stopSound();
  const first = parts[0];
  if (!ctx || !master || !first) return;
  const begin = ctx.currentTime + 0.01;
  const skipped = from > 0 ? first.delay + from / first.rate : 0;

  for (const part of parts) {
    const at = skipped - part.delay;
    const length = part.clip.buffer.duration;
    let offset = Math.max(0, at) * part.rate;
    if (offset >= length) {
      if (!part.loop) continue;
      offset %= length;
    }
    const gain = ctx.createGain();
    gain.gain.value = part.volume * part.atDistance(distance);
    gain.connect(master);
    const source = ctx.createBufferSource();
    source.buffer = part.clip.buffer;
    source.playbackRate.value = part.rate;
    source.loop = part.loop;
    source.connect(gain);
    source.start(begin + Math.max(0, -at), offset);
    const voice = { source, gain, part };
    source.onended = () => {
      live = live.filter((v) => v !== voice);
      if (live.length === 0) stopSound();
    };
    live.push(voice);
  }
  if (live.length === 0) return;

  const length = first.clip.buffer.duration;
  const tick = () => {
    if (!ctx) return;
    const t = (skipped + ctx.currentTime - begin - first.delay) * first.rate;
    setPlayTime(first.loop ? Math.max(0, t) % length : Math.min(length, Math.max(0, t)));
    frame = requestAnimationFrame(tick);
  };
  setPlaying(true);
  tick();
}

/** Moves the listener of the sound that plays. */
export function setListenDistance(distance: number): void {
  if (!ctx) return;
  for (const { gain, part } of live) {
    gain.gain.setTargetAtTime(part.volume * part.atDistance(distance), ctx.currentTime, FADE_S);
  }
}

export function setVolume(value: number): void {
  setVolumeSignal(value);
  if (ctx && master) master.gain.setTargetAtTime(value, ctx.currentTime, FADE_S);
}
