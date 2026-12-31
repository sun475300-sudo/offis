import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseLabStatus, readLabStatus, resolveStatusPath } from '../lab-status.mjs';

const run = (changes = {}) => ({
  id: 3, game: 'piano', gameTitle: '피아노', method: 'supervised', methodTitle: '지도학습',
  characters: 8, gen: 120, targetGens: 200, isRate: true, scoreName: '정답률', unit: '문제',
  score: 0.864, best: 0.9, practice: 512000, startedAt: '2026-12-30 12:00:00', elapsed: 12.5, ...changes,
});
const document = (runs = [run()]) => JSON.stringify({
  schemaVersion: 1, publishedAt: '2026-12-30T12:00:00Z', runs,
});

describe('Lab status file', () => {
  it('accepts the documented shape and reports rates outside 0..1 as plain numbers', () => {
    const ok = parseLabStatus(document());
    expect(ok).toMatchObject({ available: true, publishedAt: '2026-12-30T12:00:00Z', skipped: 0 });
    expect(ok.runs[0]).toMatchObject({ id: 3, game: 'piano', isRate: true, score: 0.864 });

    const odd = parseLabStatus(document([run({ score: 864, isRate: true })]));
    expect(odd.runs[0].isRate).toBe(false);
  });

  it('keeps a missing score as null so the panel can say it was not measured', () => {
    const result = parseLabStatus(document([run({ score: null, best: null })]));
    expect(result.runs[0].score).toBeNull();
    expect(result.runs[0].isRate).toBe(false);
  });

  it('drops rows with an unknown game or method instead of guessing labels', () => {
    const result = parseLabStatus(document([run(), run({ id: 4, game: 'chess' }), run({ id: 5, method: 'magic' })]));
    expect(result.available).toBe(true);
    expect(result.runs.map(r => r.id)).toEqual([3]);
    expect(result.skipped).toBe(2);
  });

  it('bounds the list and the text it keeps', () => {
    const many = Array.from({ length: 25 }, (_, i) => run({ id: i + 1, gameTitle: 'x'.repeat(500) }));
    const result = parseLabStatus(document(many));
    expect(result.runs).toHaveLength(20);
    expect(result.skipped).toBe(5);
    expect(result.runs[0].gameTitle).toHaveLength(120);
  });

  it('reports unreadable or foreign files without throwing', () => {
    expect(parseLabStatus('not json')).toEqual({ available: false, reason: 'invalid-json' });
    expect(parseLabStatus(JSON.stringify({ schemaVersion: 2, runs: [] }))).toMatchObject({ available: false });
    expect(parseLabStatus(JSON.stringify({ schemaVersion: 1 }))).toMatchObject({ available: false, reason: 'invalid-runs' });
    expect(parseLabStatus('null')).toMatchObject({ available: false });
  });
});

describe('reading the file from disk', () => {
  let dir;
  beforeAll(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'offis-lab-')); });
  afterAll(async () => { await rm(dir, { recursive: true }); });

  it('distinguishes a missing file, an unconfigured path and a directory', async () => {
    expect(await readLabStatus(undefined)).toEqual({ available: false, reason: 'not-configured' });
    expect(await readLabStatus(path.join(dir, 'nope.json'))).toEqual({ available: false, reason: 'missing' });
    const folder = path.join(dir, 'as-dir');
    await mkdir(folder, { recursive: true });
    expect(await readLabStatus(folder)).toEqual({ available: false, reason: 'unreadable' });
  });

  it('reads a valid file and rejects one that is too large', async () => {
    const good = path.join(dir, 'lab-status.json');
    await writeFile(good, document());
    expect(await readLabStatus(good)).toMatchObject({ available: true });
    const huge = path.join(dir, 'huge.json');
    await writeFile(huge, ' ' + 'x'.repeat(200 * 1024));
    expect(await readLabStatus(huge)).toEqual({ available: false, reason: 'too-large' });
  });

  it('resolves a relative path from the folder the app was given, not from wherever it was started', async () => {
    const nested = path.join(dir, 'nested');
    await mkdir(nested, { recursive: true });
    await writeFile(path.join(nested, 'lab-status.json'), document());
    expect(await readLabStatus(path.join('nested', 'lab-status.json'), { baseDir: dir })).toMatchObject({ available: true });
    expect(resolveStatusPath('nested/lab-status.json', dir)).toBe(path.join(dir, 'nested', 'lab-status.json'));
    expect(await readLabStatus('   ')).toEqual({ available: false, reason: 'not-configured' });
  });

  it('expands a home-relative path', () => {
    expect(resolveStatusPath('~')).toBe(os.homedir());
    expect(resolveStatusPath('~/lab/lab-status.json')).toBe(path.join(os.homedir(), 'lab', 'lab-status.json'));
  });
});
