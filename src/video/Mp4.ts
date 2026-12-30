import { standard } from './Storyboard';

// Narrow ISO BMFF writer for WebCodecs AVC, one constant-rate track, no audio.
// A flat track with one contiguous chunk suffices. Keep encoded bytes in Blob
// parts so joining the reel does not allocate another video-sized Uint8Array.
export interface AvcTrack {
  config: Uint8Array<ArrayBuffer>;
  samples: { key: boolean; data: Uint8Array<ArrayBuffer> }[];
}
const u32 = (...ns: number[]) => ns.flatMap(n => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255]);
const u16 = (...ns: number[]) => ns.flatMap(n => [n >>> 8 & 255, n & 255]);
const ascii = (s: string) => [...s].map(ch => ch.charCodeAt(0));
const zero = (n: number) => Array<number>(n).fill(0);
type Part = number[] | Uint8Array<ArrayBuffer>;
function box(name: string, ...parts: Part[]) {
  const data = new Uint8Array(8 + parts.reduce((n, p) => n + p.length, 0));
  data.set([...u32(data.length), ...ascii(name)]);
  let offset = 8;
  for (const part of parts) { data.set(part, offset); offset += part.length; }
  return data;
}
const full = (name: string, ...parts: Part[]) => box(name, u32(0), ...parts);
const matrix = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000);

export function joinTracks(tracks: AvcTrack[]): AvcTrack {
  const config = tracks[0]?.config;
  if (!config?.length || tracks.some(t => !t.samples[0]?.key || t.config.length !== config.length
    || !config.every((v, i) => t.config[i] === v))) throw new Error('호환되지 않는 클립입니다.');
  return { config, samples: tracks.flatMap(t => t.samples) };
}

export function mp4(track: AvcTrack, profile = standard) {
  const { fps: FPS, width: WIDTH, height: HEIGHT } = profile;
  const { config, samples } = track;
  const count = samples.length;
  const bytes = samples.reduce((sum, s) => sum + s.data.byteLength, 0);
  if (!samples[0]?.key || samples.some(s => !s.data.length) || !config.length || bytes >= 0xfffffff0) {
    throw new Error('MP4에 쓸 프레임을 확인하세요.');
  }
  const ftyp = box('ftyp', ascii('isom'), u32(512), ascii('isomiso2avc1mp41'));
  const times = u32(0, 0, FPS, count);
  const movie = full('mvhd', times, u32(65536), u16(256), zero(10), matrix, zero(24), u32(2));
  const header = box('tkhd', u32(7, 0, 0, 1, 0, count), zero(16), matrix, u32(WIDTH << 16, HEIGHT << 16));
  const media = full('mdhd', times, u16(0x55c4, 0));
  const handler = full('hdlr', u32(0), ascii('vide'), zero(12), ascii('Offis Video Studio\0'));
  const avc = box('avc1', zero(6), u16(1), zero(16), u16(WIDTH, HEIGHT), u32(0x480000, 0x480000, 0),
    u16(1), zero(32), u16(24, 0xffff), box('avcC', config));
  const keyframes = samples.flatMap((s, i) => s.key ? [i+1] : []);
  const table = (offset: number) => box('stbl',
    full('stsd', u32(1), avc), full('stts', u32(1, count, 1)),
    full('stss', u32(keyframes.length, ...keyframes)),
    full('stsc', u32(1, 1, count, 1)), full('stsz', u32(0, count, ...samples.map(s => s.data.length))),
    full('stco', u32(1, offset)));
  const data = box('dinf', full('dref', u32(1), box('url ', u32(1))));
  const moov = (offset: number) => box('moov', movie, box('trak', header,
    box('mdia', media, handler, box('minf', box('vmhd', u32(1, 0, 0)), data, table(offset)))));
  const metadata = moov(ftyp.length + moov(0).length + 8);
  return new Blob([ftyp, metadata, new Uint8Array([...u32(bytes + 8), ...ascii('mdat')]),
    ...samples.map(s => s.data)], { type: 'video/mp4' });
}
