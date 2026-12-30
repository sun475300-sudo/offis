import { FPS } from './Storyboard';

export const sources = {
  recording: '로컬 녹화',
  module: '모듈 실행 · 모의 입력',
  demo: '공개 데모 실행',
  mock: '모의 소재',
  still: '시연 이미지 · 정지 화면',
} as const;
export type Source = keyof typeof sources;
export type Recording = {
  media: HTMLVideoElement | HTMLImageElement;
  digest: string;
  kind: Source;
  start: number;
  release: () => void;
  limitToSafeArea?: boolean;
  credit?: (t: number) => string;
};

function waitFor(video: HTMLVideoElement, event: 'loadeddata' | 'seeked', signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      video.removeEventListener(event, completed);
      video.removeEventListener('error', failed);
      signal?.removeEventListener('abort', failed);
    };
    const completed = () => {
      if (event === 'seeked' && (video.seeking || video.readyState < 2)) return;
      finish();
      resolve();
    };
    const failed = () => { finish(); reject(new Error('녹화 영상을 읽을 수 없습니다.')); };
    const timer = setTimeout(failed, 12_000);
    video.addEventListener(event, completed);
    video.addEventListener('error', failed);
    signal?.addEventListener('abort', failed, { once: true });
    if (signal?.aborted) failed();
  });
}

export async function localRecording(file: File): Promise<Recording> {
  if (file.size > 256*1024*1024 || file.size < 16) throw new Error('파일 크기를 확인하세요.');
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const image = [137,80,78,71,13,10,26,10].every((n,i) => header[i] === n)
    || (header[0] === 255 && header[1] === 216 && header[2] === 255);
  if (!image && String.fromCharCode(...header.slice(4,8)) !== 'ftyp') throw new Error('지원하지 않는 형식입니다.');
  if (image && file.size > 16*1024*1024) throw new Error('이미지 크기를 확인하세요.');
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  const url = URL.createObjectURL(file);
  if (image) {
    const media = new Image();
    const release = () => { media.removeAttribute('src'); URL.revokeObjectURL(url); };
    try {
      media.src = url;
      await media.decode();
      if (!media.naturalWidth || media.naturalWidth * media.naturalHeight > 24000000)
        throw new Error('이미지 해상도를 확인하세요.');
      return { media, digest, release, kind: 'still', start: 0 };
    } catch (error) { release(); throw error; }
  }
  const media = document.createElement('video');
  media.preload = 'auto';
  media.muted = true;
  media.playsInline = true;
  const release = () => {
    media.removeAttribute('src');
    media.load();
    URL.revokeObjectURL(url);
  };
  try {
    const ready = waitFor(media, 'loadeddata');
    media.src = url;
    await ready;
    if (!media.videoWidth || !media.videoHeight || !Number.isFinite(media.duration) || media.duration < 5) {
      throw new Error('5초 이상의 영상 트랙이 필요합니다.');
    }
    return { media, digest, release, kind: 'recording', start: 0 };
  } catch (error) { release(); throw error; }
}

export function getTime(recording: Recording, length: number, progress: number, fps = FPS) {
  if (!('duration' in recording.media)) return 0;
  const span = Math.min(length, recording.media.duration - recording.start);
  return recording.start + Math.max(0, span - 1/fps) * progress;
}

export async function readFrame(recording: Recording, length: number, progress: number, signal: AbortSignal, fps = FPS) {
  signal.throwIfAborted();
  const target = getTime(recording, length, progress, fps);
  const video = recording.media;
  if (!('duration' in video)) return;
  if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - target) < .0001) return;
  const ready = waitFor(video, 'seeked', signal);
  video.currentTime = target;
  await ready;
  signal.throwIfAborted();
  if (Math.abs(video.currentTime - target) > .001) throw new Error('녹화 구간을 정확히 찾지 못했습니다.');
}

export function available(source: Recording) {
  return 'duration' in source.media ? source.media.duration : Infinity;
}
