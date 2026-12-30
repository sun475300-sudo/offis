import type { Source } from './Recording';
import { TaskStatus } from '../types';
import { bookends, cinema, standard, cut, type ClipRecord, type Shot } from './Storyboard';
import { type AvcTrack, joinTracks, mp4 } from './Mp4';

export type Stage = {
  index: number; status: TaskStatus; elapsedMs: number; frames?: number; bytes?: number;
};
export type Log = {
  format: 'offis-video-log-v1' | 'offis-video-log-v2'; started: string; test: boolean; fps: number; seconds: number[];
  sources: (Source | 'replay' | 'title')[];
  status: 'running' | 'completed' | 'cancelled' | 'failed'; stages: Stage[];
};
export type Output = { video: Blob; clips: Blob[]; records: ClipRecord[] };
export type Encode = (shot: Shot, index: number, records: readonly ClipRecord[],
  signal: AbortSignal, progress: (frames: number) => void) => Promise<AvcTrack & { poster?: HTMLCanvasElement }>;
export type Update = (log: Log, frames: number) => void;

/** A separate task lifecycle for local render jobs. It cannot enqueue chat/AI tasks. */
export async function produce(
  input: Shot[], test: boolean, encode: Encode, signal: AbortSignal, update: Update, sources: readonly Source[] = [], wide = false,
): Promise<Output> {
  const shots = cut(input, test);
  const showreel = wide && !test;
  const profile = showreel ? cinema : standard;
  if (showreel) shots.push(...bookends);
  const log: Log = {
    format: showreel ? 'offis-video-log-v2' : 'offis-video-log-v1', started: new Date().toISOString(), test, fps: profile.fps,
    sources: shots.map((_, i) => i > 5 ? 'title' : i === 5 ? 'replay' : sources[i] ?? 'mock'),
    seconds: shots.map(s => s.seconds), status: 'running', stages: [],
  };
  const started = performance.now();
  let done = 0;
  const event = (index: number, status: TaskStatus, detail = {}) => {
    log.stages.push({ index, status, elapsedMs: Math.round(performance.now() - started), ...detail });
    update(log, done);
  };
  const tracks: AvcTrack[] = [];
  const clips: Blob[] = [];
  const records: ClipRecord[] = [];
  let step = 0;
  try {
    for (const [index, shot] of shots.entries()) {
      step = index;
      signal.throwIfAborted();
      event(step, TaskStatus.InProgress);
      signal.throwIfAborted();
      // The making-of receives the five *finished* clips of this exact run.
      const track = await encode(shot, index, records.slice(), signal, n => update(log, done + n));
      signal.throwIfAborted();
      const frames = shot.seconds * profile.fps;
      if (track.samples.length !== frames) throw new Error('출력 프레임 수가 일치하지 않습니다.');
      const file = mp4(track, profile);
      tracks.push(track);
      clips.push(file);
      const record = { index, bytes: file.size, frames };
      if (index < 5) records.push(track.poster ? { ...record, poster: track.poster } : record);
      done += frames;
      event(step, TaskStatus.Completed, { frames, bytes: file.size });
    }
    step = shots.length;
    signal.throwIfAborted();
    event(step, TaskStatus.InProgress);
    signal.throwIfAborted();
    // Production order preserves the five actual completions before the making-of.
    const playback = showreel ? [tracks[6], ...tracks.slice(0, 6), tracks[7]] : tracks;
    const video = mp4(joinTracks(playback), profile);
    log.status = 'completed';
    event(step, TaskStatus.Completed, { frames: done, bytes: video.size });
    return { video, clips, records };
  } catch (e) {
    log.status = signal.aborted ? 'cancelled' : 'failed';
    event(step, TaskStatus.Failed);
    throw e;
  }
}
