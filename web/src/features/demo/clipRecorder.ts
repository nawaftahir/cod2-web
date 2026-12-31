import type { Engine } from '@cod2-web/engine';

/** The first one the browser can write. */
const FORMATS = [
  { type: 'video/mp4;codecs=avc1.640028,mp4a.40.2', extension: 'mp4' },
  { type: 'video/webm;codecs=vp9,opus', extension: 'webm' },
  { type: 'video/webm', extension: 'webm' },
];
const BITS_PER_SECOND = 16_000_000;

export interface Recording {
  /** Ends it and gives the video. */
  stop(): Promise<{ readonly blob: Blob; readonly extension: string }>;
}

/** A slow computer can end a short clip before its first picture is encoded. */
async function hasPicture(blob: Blob): Promise<boolean> {
  const video = document.createElement('video');
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      video.addEventListener('loadedmetadata', () => resolve(video.videoWidth > 0));
      video.addEventListener('error', () => resolve(false));
      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

const WARM_UP_MS = 8000;

/** The first use of the video encoder can take seconds: waits until it gives a picture. */
async function warmUp(video: MediaStream, options: MediaRecorderOptions): Promise<void> {
  const recorder = new MediaRecorder(video, options);
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, WARM_UP_MS);
    recorder.addEventListener('dataavailable', (e) => {
      if (!e.data.size) return;
      clearTimeout(timer);
      resolve();
    });
    recorder.start(100);
  });
  recorder.stop();
}

/** Records the picture and the sound of the 3D view as they play. */
export async function recordView(engine: Engine): Promise<Recording> {
  const format = FORMATS.find((f) => window.MediaRecorder?.isTypeSupported(f.type));
  if (!format) throw new Error('This browser cannot record video.');
  const options = { mimeType: format.type, videoBitsPerSecond: BITS_PER_SECOND };
  const video = engine.renderer.domElement.captureStream(60);
  try {
    await warmUp(video, options);
  } catch (err) {
    for (const track of video.getTracks()) track.stop();
    throw err;
  }
  const audio = engine.sounds?.sound.capture() ?? null;
  const stream = new MediaStream([
    ...video.getVideoTracks(),
    ...(audio?.stream.getAudioTracks() ?? []),
  ]);
  const recorder = new MediaRecorder(stream, options);
  const parts: Blob[] = [];
  recorder.addEventListener('dataavailable', (e) => parts.push(e.data));
  const ended = new Promise<void>((resolve) => {
    recorder.addEventListener('stop', () => resolve(), { once: true });
  });
  recorder.start(1000);
  return {
    async stop() {
      if (recorder.state !== 'inactive') recorder.stop();
      await ended;
      for (const track of stream.getTracks()) track.stop();
      audio?.stop();
      const blob = new Blob(parts, { type: format.type });
      if (!(await hasPicture(blob))) {
        throw new Error(
          'The clip came out without a picture. Record a longer one, or pick a lower quality.',
        );
      }
      return { blob, extension: format.extension };
    },
  };
}
