import { describe, expect, it, vi } from 'vitest';
import { TaskStatus } from '../types';
import { loadProject, newProject, PROJECT, snapshot, type Binding } from '../video/Project';
import { getTime, readFrame, type Recording } from '../video/Recording';
import { produce, type Encode, type Log } from '../video/Production';
import {
  captionAt, captionReview, cut, defaultShots, FORMAT, locate, presentationShots, timelineLength,
} from '../video/Storyboard';

const order = ['sc2', 'atc', 'lab', 'sky', 'drone', 'offis', 'opening', 'ending'];
const binding: Binding = { index: 3, digest: 'a1'.repeat(32), start: 7.3, kind: 'module' };
const project = () => ({ ...newProject(presentationShots(), true), revision: 17, bindings: [binding] });
const load = (doc: unknown) => loadProject(JSON.stringify(doc));

describe('v2 portable projects', () => {
  it('restores linked and pending sources by scene, without local details or media', () => {
    const p = project();
    const image = {
      kind: 'still', start: 0, digest: '02'.repeat(32), release() {},
      media: { src: 'blob:local-file', naturalWidth: 1080 } as HTMLImageElement,
    } satisfies Recording;
    const video = { ...image, kind: 'demo', start: .1, digest: 'bc'.repeat(32) } satisfies Recording;
    const saved = snapshot(p, new Map<number, Recording>([[4, video], [0, image]]), new Map([[3, binding]]));
    expect(load(saved)).toEqual({
      ...p, format: PROJECT, bindings: [
        { index: 0, kind: 'still', start: 0, digest: image.digest },
        binding,
        { index: 4, kind: 'demo', start: .1, digest: video.digest },
      ],
    });
    expect(JSON.stringify(saved)).not.toContain('blob:');
    expect(p.bindings).toEqual([binding]);
    // Saving while disconnected must preserve every relink constraint.
    const reopened = load(saved);
    expect(snapshot(reopened, new Map(), new Map(reopened.bindings.map(b => [b.index,b])))).toEqual(saved);
  });

  it('upgrades a v1 storyboard as a fresh 720p project without introducing new v1 fields', () => {
    const original = { format: FORMAT, shots: defaultShots() };
    const restored = load(original);
    expect(restored).toMatchObject({ format: PROJECT, revision: 1, wide: false, bindings: [], shots: original.shots });
    expect(load(restored)).toEqual(restored);
    expect(load(original).id).not.toBe(restored.id);
    expect(() => load({ ...original, shots: presentationShots() })).toThrow();
    expect(() => load({ ...original, bindings: [] })).toThrow();
  });

  it('rejects unapproved metadata, incorrect order, invalid identity and versions', () => {
    const p = project();
    for (const change of [
      { format: 'unknown' }, { wide: 'false' }, { id: null }, { id: 'project' },
      { revision: 0 }, { revision: 2.2 }, { revision: 1e9 + 1 },
      { path: '/local/file' }, { shots: [...p.shots].reverse() }, { shots: p.shots.slice(0,5) },
      { shots: p.shots.map(shot => ({ ...shot, action: 'extra' })) },
    ]) expect(() => load({ ...p, ...change })).toThrow();
    const valid = JSON.stringify(p);
    expect(loadProject(valid.padEnd(valid.length + 8192 - new TextEncoder().encode(valid).length))).toEqual(p);
    const oversized = valid.padEnd(8192);
    expect(() => loadProject(oversized)).toThrow();
  });

  it('rejects malformed, duplicate, out-of-bounds and extended bindings', () => {
    const p = project();
    for (const bindings of [
      null, {}, [null], [binding,binding], [binding, { ...binding, kind: 'demo' }],
      ...[
        { index: '2' }, { index: -1 }, { index: 1.5 }, { index: 5 }, { index: 6 },
        { kind: 'still' }, { kind: 'title' }, { kind: 'toString' }, { kind: '__proto__' },
        { start: null }, { start: '7.3' }, { start: .01 }, { start: -1 }, { start: 1e18 },
        { digest: 'f'.repeat(63) }, { digest: 'z'.repeat(64) }, { digest: undefined },
        { url: 'local' }, { filename: 'clip.mp4' },
      ].map(change => [{ ...binding, ...change }]),
    ]) expect(() => load({ ...p, bindings })).toThrow();
  });

  it('validates every caption cut on both import and export and reviews embedded Han text', () => {
    const p = project();
    const scene = p.shots[2];
    scene.parts = ['  자막 甲  ', '두 번째', '세 번째', '네 번째'];
    const restored = load(p);
    expect(restored.shots[2].parts?.[0]).toBe('자막 甲');
    expect(captionReview(restored.shots)).toEqual([3]);
    for (const parts of [null, 'text', ['가','나','다','라','마'], [2], [''], ['안전', '비밀번호'], ['두\n줄']]) {
      const shots = p.shots.map(s => s === scene ? { ...scene, parts } : s);
      expect(() => load({ ...p, shots })).toThrow();
      expect(() => cut(shots as typeof p.shots, false)).toThrow();
    }
  });
});

describe('showreel timeline and source seeking', () => {
  it('locates the first and last 30fps frame of every scene in playback order', () => {
    const shots = presentationShots();
    expect(timelineLength(shots, true)).toBe(90);
    expect(timelineLength(shots, false)).toBe(80);
    const starts = [0, 4, 16, 28, 40, 52, 64, 84, 90];
    for (const [i, index] of [6,0,1,2,3,4,5,7].entries()) {
      expect(locate(shots, starts[i], true)).toEqual({ index, t: 0 });
      expect(locate(shots, starts[i+1] - 1/30, true)).toEqual({ index, t: 1 });
    }
    expect(locate(shots, -1, true)).toEqual({index: 6, t: 0});
    expect(locate(shots, 91, true)).toEqual({index: 7, t: 1});
    shots[1].seconds = 7;
    expect(locate(shots, 23, true)).toEqual({index: 2, t: 0});
    expect(locate(shots, 79, true)).toEqual({index: 7, t: 0});
    expect(locate(shots, 19, false)).toEqual({index: 2, t: 0});
  });

  it('keeps all three Lab captions aligned to the cut boundaries and the final frame', () => {
    const shots = presentationShots();
    const lab = shots[2];
    const at = (frame: number) => captionAt(lab, locate(shots, 28 + frame/30, true).t);
    const [second, third] = lab.parts!;
    expect([0,119,120,239,240,359].map(at)).toEqual([lab.caption, lab.caption, second, second, third, third]);
    expect(cut(shots, true)[2].parts).toEqual(lab.parts);
  });

  it('uses the last frame of the approved segment at each output rate', async () => {
    const media = Object.assign(new EventTarget(), { duration: 20, readyState: 2, seeking: false, currentTime: 0 });
    const recording = { media, start: 2 } as unknown as Recording;
    for (const fps of [24, 30]) {
      const frames = 12 * fps;
      for (const i of [0, 1, 87, frames - 1]) {
        expect(getTime(recording, 12, i / (frames - 1), fps)).toBeCloseTo(2 + i / fps, 8);
      }
      const done = readFrame(recording, 12, 1, new AbortController().signal, fps);
      media.dispatchEvent(new Event('seeked'));
      await done;
      expect(media.currentTime).toBeCloseTo(14 - 1/fps, 8);
    }
  });
});

// Three opaque bytes per frame make every clip and sample independently identifiable.
const track = (count: number, index: number) => ({
  config: Uint8Array.of(1, 66, 0, 40),
  samples: Array.from({length: count}, (_, i) => ({ key: i === 0, data: Uint8Array.of(index, i >> 8, i) })),
});

async function inspect(file: Blob, width: number, height: number, fps: number, frames: number) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  function find(name: string, parent = -1, skip = 0) {
    const end = parent < 0 ? file.size : parent + view.getUint32(parent);
    for (let i = parent < 0 ? 0 : parent + 8 + skip; i < end;) {
      const length = view.getUint32(i);
      if (length < 8 || i + length > end) throw new Error('Invalid MP4 box');
      if (String.fromCharCode(...bytes.subarray(i+4,i+8)) === name) return i;
      i += length;
    }
    throw new Error('Missing ' + name);
  }
  const movie = find('moov');
  const media = find('mdia', find('trak', movie));
  const table = find('stbl', find('minf', media));
  const entry = find('avc1', find('stsd', table), 8);
  expect([view.getUint16(entry+32), view.getUint16(entry+34)]).toEqual([width,height]);
  for (const header of [find('mvhd', movie),find('mdhd', media)]) {
    expect(view.getUint32(header+20)).toBe(fps);
    expect(view.getUint32(header+24)).toBe(frames);
  }
  const data = find('mdat');
  expect(view.getUint32(data)).toBe(8 + frames * 3);
  return bytes.slice(data + 8);
}

describe('showreel rendering', () => {
  it('renders the office after its five inputs, then plays opening, six scenes and ending at 1080p30', async () => {
    const frames = [360,360,360,360,360,600,120,180];
    let log!: Log;
    const encode: Encode = async (shot, i, records) => {
      expect(shot.id).toBe(order[i]);
      expect(records.map(r => r.index)).toEqual([0,1,2,3,4].slice(0,i));
      return track(frames[i], i);
    };
    const output = await produce(presentationShots(), false, encode, new AbortController().signal, current => {
      log = current;
    }, ['recording', 'still', 'module', 'mock', 'demo'], true);
    expect(log).toMatchObject({
      format: 'offis-video-log-v2', status: 'completed', fps: 30, seconds: [12,12,12,12,12,20,4,6],
      sources: ['recording','still','module','mock','demo','replay','title','title'],
    });
    expect(log.stages.map(s => [s.index, s.status])).toEqual(
      Array.from({length: 9}, (_, i) => [[i, TaskStatus.InProgress], [i, TaskStatus.Completed]]).flat(),
    );
    expect(log.stages.at(-1)).toMatchObject({ frames: 2700, bytes: output.video.size });
    expect(output.clips).toHaveLength(8);
    expect(output.records).toEqual(output.clips.slice(0,5).map((file, index) => ({ index, frames: 360, bytes: file.size })));
    const master = await inspect(output.video, 1920,1080,30,2700);
    let offset = 0;
    for (const i of [6,0,1,2,3,4,5,7]) {
      const clip = await inspect(output.clips[i],1920,1080,30,frames[i]);
      const expected = Uint8Array.from(track(frames[i], i).samples.flatMap(s => [...s.data]));
      expect(clip).toEqual(expected);
      expect(master.subarray(offset, offset + clip.length)).toEqual(clip);
      offset += clip.length;
    }
    expect(offset).toBe(master.length);
  });

  it('keeps the short test at six 720p24 clips without bookends', async () => {
    let log!: Log;
    const output = await produce(presentationShots(), true, async (_, i) => track(60, i),
      new AbortController().signal, current => { log = current; }, [], true);
    expect(log).toMatchObject({format: 'offis-video-log-v1', test: true, fps: 24, seconds: Array(6).fill(2.5)});
    expect(output.clips).toHaveLength(6);
    await inspect(output.video, 1280,720,24,360);
  });

  it.each([6,7,8])('aborts before title or join stage %i can complete', async index => {
    const controller = new AbortController();
    const encode = vi.fn<Encode>(async (shot, i) => track(shot.seconds * 30, i));
    const statuses: string[] = [];
    let last!: Log;
    const job = produce(presentationShots(), false, encode, controller.signal, log => {
      last = log;
      statuses.push(log.status);
      if (log.stages.at(-1)?.index === index) controller.abort();
    }, [], true);
    await expect(job).rejects.toMatchObject({name:'AbortError'});
    expect(encode).toHaveBeenCalledTimes(index);
    expect(statuses).not.toContain('completed');
    expect(last.status).toBe('cancelled');
    expect(last.stages.at(-1)).toMatchObject({ index, status: TaskStatus.Failed });
    expect(last.stages.at(-1)?.frames).toBeUndefined();
  });
});
