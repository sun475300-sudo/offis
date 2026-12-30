import { describe, expect, it, vi } from 'vitest';
import { TaskStatus } from '../types';
import {
  captionReview, cut, defaultShots, duration, FORMAT, FPS, frameAt, importShots, timecode, type ClipRecord,
} from '../video/Storyboard';
import { getTime, readFrame, type Recording } from '../video/Recording';
import { joinTracks, mp4, type AvcTrack } from '../video/Mp4';
import { produce, type Encode, type Log, type Update } from '../video/Production';

const order = ['sc2', 'atc', 'lab', 'sky', 'drone', 'offis'];

describe('portable storyboard', () => {
  it.each([[false, 90, 360], [true, 15, 60]] as const)('keeps all six shots, short cut = %s', (test, seconds, frames) => {
    const source = defaultShots();
    const shots = cut(source, test);
    expect(shots.map(s => s.id)).toEqual(order);
    expect(duration(shots)).toBe(seconds);
    expect(FPS).toBe(24);
    expect(source.map(s => s.seconds)).toEqual(Array(6).fill(15));
    for (let index = 0; index < shots.length; index++) {
      expect(frameAt(shots, index * frames / FPS)).toEqual({ index, t: 0 });
      expect(frameAt(shots, (index * frames + 1) / FPS).t).toBeCloseTo(1 / (frames - 1));
      expect(frameAt(shots, ((index + 1) * frames - 1) / FPS)).toEqual({ index, t: 1 });
    }
    expect(frameAt(shots, -1)).toEqual({ index: 0, t: 0 });
    expect(frameAt(shots, seconds)).toEqual({ index: 5, t: 1 });
  });

  it('accepts a portable edit without changing the default and follows the edited boundaries', () => {
    const shots = defaultShots();
    shots[0].seconds = 5;
    shots[1].seconds = 30;
    shots[1].caption = '  가상의 민항기입니다.  ';
    const edited = importShots(JSON.stringify({ format: FORMAT, shots }));
    expect(edited[1].caption).toBe('가상의 민항기입니다.');
    expect(timecode(duration(edited))).toBe('01:35');
    expect(frameAt(edited, 5)).toEqual({ index: 1, t: 0 });
    expect(frameAt(edited, 35)).toEqual({ index: 2, t: 0 });
    expect(defaultShots()[0].seconds).toBe(15);
  });

  it('rejects malformed, oversized, reordered, missing or extended documents', () => {
    const shots = defaultShots();
    const doc = { format: FORMAT, shots };
    for (const text of [
      '{', 'null', ' '.repeat(8193) + JSON.stringify(doc),
      JSON.stringify({ ...doc, format: 'other' }), JSON.stringify({ ...doc, secret: 'extra' }),
      JSON.stringify({ ...doc, shots: shots.slice(1) }), JSON.stringify({ ...doc, shots: [...shots].reverse() }),
      JSON.stringify({ ...doc, shots: shots.map(s => ({ ...s, url: 'extra' })) }),
    ]) expect(() => importShots(text)).toThrow();
  });

  it('rejects unsafe captions and invalid durations on both import and production paths', () => {
    const unsafe = [
      '  ', '가'.repeat(45), '두\n줄', '줄\u2028바꿈', '숨긴\u200b글자', 'user@example.test', 'https://example.test',
      'API_KEY', 'Bearer token', '비밀번호', 'sk-placeholder', 'ghp_sample', '사내 전용', '<img>',
    ];
    for (const edit of [...unsafe.map(caption => ({ caption })), ...[4, 31, 5.5, '12'].map(seconds => ({ seconds }))]) {
      const shots = defaultShots();
      Object.assign(shots[0], edit);
      expect(() => importShots(JSON.stringify({ format: FORMAT, shots }))).toThrow();
      expect(() => cut(shots, true)).toThrow();
    }
  });
});

// Deliberately small opaque sample bytes. These test packaging, not AVC decoding.
function track(count: number, marker = 0): AvcTrack {
  return {
    config: Uint8Array.of(1, 66, 0, 31),
    samples: Array.from({ length: count }, (_, i) => ({
      key: i === 0, data: i === 0 ? Uint8Array.of(marker, 0, 1) : Uint8Array.of(marker, i),
    })),
  };
}

function recorder() {
  const snapshots: { log: Log; frames: number }[] = [];
  const update: Update = (log, frames) => snapshots.push({ log: structuredClone(log), frames });
  return { update, snapshots, last: () => snapshots.at(-1)!.log };
}

describe('production lifecycle', () => {
  it('finishes the clips in order, feeds only their records to the making-of and then joins', async () => {
    const { update, snapshots, last } = recorder();
    const received: (readonly ClipRecord[])[] = [];
    const encode: Encode = async (shot, index, records, signal, progress) => {
      expect(shot.id).toBe(order[index]);
      expect(signal.aborted).toBe(false);
      received.push(records);
      progress(20);
      return track(60, index);
    };
    const output = await produce(defaultShots(), true, encode, new AbortController().signal, update);
    expect(output.clips).toHaveLength(6);
    expect(output.video.type).toBe('video/mp4');
    expect(output.records).toEqual(output.clips.slice(0, 5).map((clip, index) => ({ index, frames: 60, bytes: clip.size })));
    expect(received).toEqual(order.map((_, i) => output.records.slice(0, i)));
    const log = last();
    expect(log).toMatchObject({ test: true, fps: 24, status: 'completed', seconds: Array(6).fill(2.5) });
    expect(log.stages.map(s => [s.index, s.status])).toEqual(
      Array.from({ length: 7 }, (_, i) => [[i, TaskStatus.InProgress], [i, TaskStatus.Completed]]).flat(),
    );
    const progress = snapshots.map(s => s.frames);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress).toContain(320);
    expect(progress.at(-1)).toBe(360);
    expect(log.stages.at(-1)).toMatchObject({ frames: 360, bytes: output.video.size });
    expect(snapshots.slice(0, -1).every(s => s.log.status === 'running')).toBe(true);
    expect(JSON.stringify(log)).not.toContain(defaultShots()[0].caption);
  });

  it.each(['before', 'encoding', 'joining'])('cannot report success if cancelled %s', async point => {
    const controller = new AbortController();
    const { last, update, snapshots } = recorder();
    if (point === 'before') controller.abort();
    const encode = vi.fn<Encode>(async (_, index) => {
      if (point === 'encoding' && index === 2) controller.abort();
      return track(60); // A late encoder result must be discarded.
    });
    const job = produce(defaultShots(), true, encode, controller.signal, (log, frames) => {
      update(log, frames);
      if (point === 'joining' && log.stages.at(-1)?.index === 6) controller.abort();
    });
    await expect(job).rejects.toMatchObject({ name: 'AbortError' });
    expect(encode).toHaveBeenCalledTimes(point === 'before' ? 0 : point === 'encoding' ? 3 : 6);
    expect(last().status).toBe('cancelled');
    expect(last().stages.at(-1)?.status).toBe(TaskStatus.Failed);
    expect(snapshots.some(s => s.log.status === 'completed')).toBe(false);
  });

  it.each([59, 61])('rejects %i frames for a 60-frame shot before starting another', async count => {
    const { last, update } = recorder();
    const encode = vi.fn<Encode>(async () => track(count));
    await expect(produce(defaultShots(), true, encode, new AbortController().signal, update)).rejects.toThrow('프레임');
    expect(encode).toHaveBeenCalledTimes(1);
    expect(last().status).toBe('failed');
    expect(last().stages.at(-1)).toMatchObject({ index: 0, status: TaskStatus.Failed });
  });

  it('propagates the encoder error and starts the next job with clean records and a new log', async () => {
    const first = recorder(), second = recorder();
    const failure = new Error('encoder unavailable');
    const signal = new AbortController().signal;
    const encode = vi.fn<Encode>(async (_, index) => {
      if (index === 3) throw failure;
      return track(60);
    });
    await expect(produce(defaultShots(), true, encode, signal, first.update)).rejects.toBe(failure);
    expect(encode).toHaveBeenCalledTimes(4);
    expect(first.last().stages.at(-1)).toMatchObject({ index: 3, status: TaskStatus.Failed });
    const next = await produce(defaultShots(), false, async (_, index, records) => {
      expect(records).toHaveLength(index);
      return track(360);
    }, signal, second.update);
    expect(next.records.every(record => record.frames === 360)).toBe(true);
    expect(second.last().stages.at(-1)).toMatchObject({ index: 6, status: TaskStatus.Completed, frames: 2160 });
    expect(first.last().status).toBe('failed');
  });

  it('reports a failed join rather than a completed video when encoder configurations differ', async () => {
    const { last, update } = recorder();
    await expect(produce(defaultShots(), true, async (_, index) => {
      const clip = track(60);
      if (index === 5) clip.config[3]++;
      return clip;
    }, new AbortController().signal, update)).rejects.toThrow('호환');
    expect(last().status).toBe('failed');
    expect(last().stages.at(-1)).toMatchObject({ index: 6, status: TaskStatus.Failed });
  });
});

describe('single-track MP4', () => {
  it('rejects empty tracks, missing configuration, non-key starts and empty frame payloads', () => {
    const emptyConfig = { ...track(1), config: new Uint8Array(0) };
    const delta = track(2);
    delta.samples[0].key = false;
    for (const invalid of [track(0), emptyConfig, delta]) {
      expect(() => joinTracks([track(2), invalid])).toThrow();
      expect(() => mp4(invalid)).toThrow();
    }
    const emptyFrame = track(2);
    emptyFrame.samples[1].data = new Uint8Array(0);
    expect(() => mp4(emptyFrame)).toThrow();
    expect(() => joinTracks([])).toThrow();
  });

  it('points stco at the encoded bytes and indexes sizes, timing and keyframes across the splice', async () => {
    const reel = joinTracks([track(2, 10), track(3, 20)]);
    const bytes = new Uint8Array(await mp4(reel).arrayBuffer());
    const view = new DataView(bytes.buffer);
    // Parse actual box boundaries; never search for four-character codes inside the payload.
    function boxes(start: number, end: number) {
      const children: Record<string, number> = {};
      let at = start;
      while (at < end) {
        const size = view.getUint32(at);
        if (size < 8 || at + size > end) throw new Error('invalid box length');
        const type = String.fromCharCode(...bytes.slice(at + 4, at + 8));
        expect(children[type]).toBeUndefined();
        children[type] = at;
        at += size;
      }
      expect(at).toBe(end);
      return children;
    }
    const children = (offset: number, skip = 0) => boxes(offset + 8 + skip, offset + view.getUint32(offset));
    const words = (offset: number, count: number) => Array.from({ length: count }, (_, i) => view.getUint32(offset + 12 + i * 4));
    const root = boxes(0, bytes.length);
    expect(Object.keys(root)).toEqual(['ftyp', 'moov', 'mdat']);
    const movie = children(root.moov);
    const media = children(children(movie.trak).mdia);
    const table = children(children(media.minf).stbl);
    expect(words(movie.mvhd, 4).slice(2)).toEqual([24, 5]);
    expect(words(media.mdhd, 4).slice(2)).toEqual([24, 5]);
    expect(words(table.stts, 3)).toEqual([1, 5, 1]);
    expect(words(table.stss, 3)).toEqual([2, 1, 3]);
    expect(words(table.stsc, 4)).toEqual([1, 1, 5, 1]);
    expect(words(table.stsz, 7)).toEqual([0, 5, 3, 2, 3, 2, 2]);
    expect(words(table.stco, 2)).toEqual([1, root.mdat + 8]);
    expect([...bytes.slice(root.mdat + 8)]).toEqual([10, 0, 1, 10, 1, 20, 0, 1, 20, 1, 20, 2]);
    const { avc1 } = children(table.stsd, 8);
    expect([view.getUint16(avc1 + 32), view.getUint16(avc1 + 34)]).toEqual([1280, 720]);
    const { avcC } = children(avc1, 78);
    expect(bytes.slice(avcC + 8, avcC + view.getUint32(avcC))).toEqual(reel.config);
  });
});

describe('approved recording inputs', () => {
  it('flags possible Han characters without rewriting names or blocking valid captions', () => {
    const shots = defaultShots();
    shots[0].caption = '실험 甲';
    shots[3].caption = 'Class40 飛行';
    expect(captionReview(shots)).toEqual([1, 4]);
    expect(cut(shots, true)[3].caption).toBe('Class40 飛行');
    expect(captionReview(defaultShots())).toEqual([]);
  });

  it('maps both cuts to the same trimmed section, stopping one frame before the end', () => {
    const source = { media: { duration: 18 }, start: 2 } as Recording;
    expect(getTime(source, 15, 0)).toBe(2);
    expect(getTime(source, 15, 1)).toBeCloseTo(17 - 1 / FPS);
    expect(getTime(source, 15, 59 / 59)).toBe(getTime(source, 15, 359 / 359));
    expect(getTime(source, 30, 1)).toBeLessThan(18);
  });

  it('discards stale seek events, fails mismatched frames and interrupts a pending seek', async () => {
    const video = Object.assign(new EventTarget(), { duration: 18, readyState: 2, seeking: true, currentTime: 0 });
    const source = { media: video, start: 2 } as unknown as Recording;
    const cancel = new AbortController();
    const pending = readFrame(source, 15, 0, cancel.signal);
    video.dispatchEvent(new Event('seeked'));
    video.seeking = false;
    video.currentTime = 1;
    video.dispatchEvent(new Event('seeked'));
    await expect(pending).rejects.toThrow('구간');
    const next = readFrame(source, 15, .2, cancel.signal);
    cancel.abort();
    await expect(next).rejects.toThrow();
    await expect(readFrame(source, 15, .5, cancel.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('records source labels in order but excludes frame data and captions from the log', async () => {
    const { last, update } = recorder();
    const poster = { data: 'local-image-data' } as unknown as HTMLCanvasElement;
    const output = await produce(defaultShots(), true, async (_, index) => ({
      ...track(60), poster: index === 0 ? poster : undefined,
    }), new AbortController().signal, update, ['module','demo','module','mock','recording']);
    expect(output.records[0].poster).toBe(poster);
    expect(last().sources).toEqual(['module','demo','module','mock','recording','replay']);
    expect(JSON.stringify(last())).not.toContain('local-image-data');
    expect(JSON.stringify(last())).not.toContain(defaultShots()[1].caption);
  });
});
