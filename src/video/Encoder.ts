import { type Encode } from './Production';
import { type AvcTrack } from './Mp4';
import { WIDTH, HEIGHT, standard, cinema } from './Storyboard';
import { readFrame, type Recording } from './Recording';
import { paint } from './Frames';
import type { TaskReplay } from './TaskReplay';

function configFor(wide: boolean): VideoEncoderConfig {
  const { width, height, fps } = wide ? cinema : standard;
  return { codec: wide ? 'avc1.420028' : 'avc1.42001f', width, height, framerate: fps,
    bitrate: wide ? 7_500_000 : 4_800_000, latencyMode: 'realtime', avc: { format: 'avc' } };
}
export async function supportsMP4(wide = false) {
  try {
    return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'
      && !!(await VideoEncoder.isConfigSupported(configFor(wide))).supported;
  } catch { return false; }
}
const yieldToUI = () => new Promise<void>(resolve => setTimeout(resolve, 0));

export function encoderFor(media: ReadonlyMap<number, Recording>, durations: readonly number[], wide = false, presentation = wide, replay?: TaskReplay): Encode {
  return (shot, index, records, signal, progress) =>
    encodeClip(shot, index, records, signal, progress, media.get(index), durations[index], wide, presentation, replay);
}

async function encodeClip(...args: [...Parameters<Encode>, Recording | undefined, number, boolean, boolean, TaskReplay | undefined]): ReturnType<Encode> {
  const [shot, index, records, signal, progress, recording, seconds, wide, presentation, replay] = args;
  const config = configFor(wide);
  const FPS = (wide ? cinema : standard).fps;
  const stamp = (i: number) => Math.round(i * 1_000_000 / FPS);
  const canvas = document.createElement('canvas');
  canvas.width = config.width;
  canvas.height = config.height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('캔버스를 열 수 없습니다.');
  context.scale(canvas.width / WIDTH, canvas.height / HEIGHT);
  const track: AvcTrack = { config: new Uint8Array(), samples: [] };
  let poster: HTMLCanvasElement | undefined;
  let failure = false;
  const encoder = new VideoEncoder({
    error: () => { failure = true; },
    output: (chunk, meta) => {
      // AVC Baseline uses presentation order. Reject dropped or reordered frames.
      if (chunk.timestamp !== stamp(track.samples.length)) failure = true;
      const desc = meta?.decoderConfig?.description;
      if (desc) {
        const next = ArrayBuffer.isView(desc)
          ? new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength) : new Uint8Array(desc);
        if (track.config.length && (next.length !== track.config.length ||
            next.some((v, i) => track.config[i] !== v))) failure = true;
        track.config = new Uint8Array(next);
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      track.samples.push({ key: chunk.type === 'key', data });
    },
  });
  const close = () => { if (encoder.state !== 'closed') encoder.close(); };
  signal.addEventListener('abort', close, { once: true });
  try {
    encoder.configure(config);
    const count = shot.seconds * FPS;
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      if (failure) throw new Error('인코딩 순서 오류');
      const t = i / (count - 1);
      if (recording) await readFrame(recording, seconds, t, signal, presentation ? cinema.fps : standard.fps);
      paint(context, index, t, shot, records, recording, presentation, replay);
      if (recording && i === Math.floor(count * .67)) {
        // Only the artwork from this approved, trimmed shot goes on the office wall.
        poster = document.createElement('canvas');
        poster.width = 94;
        poster.height = 45;
        const thumbnail = poster.getContext('2d')!;
        thumbnail.imageSmoothingQuality = 'high';
        thumbnail.drawImage(canvas, 0, 82 * canvas.width / WIDTH, canvas.width, 455 * canvas.width / WIDTH, 0, 0, 94, 45);
      }
      const frame = new VideoFrame(canvas, { timestamp: stamp(i), duration: stamp(i+1) - stamp(i) });
      try { encoder.encode(frame, { keyFrame: i % (FPS*2) === 0 }); }
      finally { frame.close(); }
      if (i % 6 === 5) {
        progress(i + 1);
        await yieldToUI();
        if (encoder.encodeQueueSize >= 12) await encoder.flush();
      }
    }
    await encoder.flush();
    if (failure) throw new Error('인코딩 검증 오류');
    return { ...track, poster };
  } finally {
    signal.removeEventListener('abort', close);
    close();
    canvas.width = 0;
  }
};
