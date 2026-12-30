import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HELD_PREFIX, heldSourceIds, listHeld, releaseHeld, removeHeld, saveHeld,
  type HeldRequest,
} from '../services/HeldRequests';
import type { TaskInfo } from '../types';

function storage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    key: index => [...data.keys()][index] ?? null,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: key => { data.delete(key); },
    clear: () => data.clear(),
  };
}

describe('instructions held by the user', () => {
  const direct = { mode: 'live' as const, agentId: 'sunwoo', prompt: '회의 준비' };
  const live = () => 'live' as const;
  const register = (item: HeldRequest, persist: (task: TaskInfo) => void) => persist({
    id: 'task-held-' + item.id, requestPrompt: item.prompt, requestedAgentId: item.agentId, executionMode: item.mode,
  } as TaskInfo);
  let store: Storage;
  beforeEach(() => {
    store = storage();
    vi.stubGlobal('navigator', { locks: {
      request: async (key: string, _: unknown, callback: (lock: { name: string }) => unknown) => {
        await Promise.resolve();
        return callback({ name: key });
      },
    } });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('only labels due times and keeps the original text, source and mode across reads', () => {
    vi.useFakeTimers();
    const now = Date.now();
    const first = saveHeld(store, direct);
    const later = saveHeld(store, { prompt: '이어서 검토', sourceId: 'original', mode: 'demo', remindAt: now + 3000 });
    const earlier = saveHeld(store, { ...direct, remindAt: now + 1000 });
    vi.advanceTimersByTime(5000);
    expect(listHeld(store)).toEqual([earlier, later, first]);
    expect(heldSourceIds(store)).toEqual(new Set(['original']));
    expect(store.length).toBe(3);
  });

  it('rejects invalid content and skips corrupt items without overwriting them', () => {
    const damaged = HELD_PREFIX + 'bad';
    store.setItem(damaged, '{');
    store.setItem(HELD_PREFIX + 'stale', JSON.stringify({ ...direct, id: 'wrong', createdAt: Date.now() }));
    for (const change of [{ agentId: 'unknown' }, { prompt: ' ' }, { sourceId: 'original' },
      { prompt: 'a'.repeat(12001) }, { remindAt: Date.now() }, { remindAt: Infinity }]) {
      expect(() => saveHeld(store, { ...direct, ...change })).toThrow();
    }
    expect(listHeld(store)).toEqual([]);
    expect(store.getItem(damaged)).toBe('{');
    expect(store.length).toBe(2);
  });

  it('keeps the instruction intact on mode change, missing receipt or incorrect assignee', async () => {
    const item = saveHeld(store, direct);
    const start = vi.fn();
    await expect(releaseHeld(store, item.id, () => 'demo', start)).rejects.toThrow('모드');
    expect(start).not.toHaveBeenCalled();
    await expect(releaseHeld(store, item.id, live, start)).rejects.toThrow('접수');
    await expect(releaseHeld(store, item.id, live, (r, persist) =>
      register({ ...r, agentId: 'research' }, persist))).rejects.toThrow('일치');
    expect(listHeld(store)).toEqual([item]);
    expect(store.length).toBe(1);
  });

  it('never dispatches after quota failure and admits a later launch only once', async () => {
    const item = saveHeld(store, direct);
    const dispatch = vi.fn();
    const run = () => releaseHeld(store, item.id, live, (r, persist) => {
      register(r, persist);
      dispatch();
    });
    vi.spyOn(store, 'setItem').mockImplementationOnce(() => { throw new Error('quota'); });
    await expect(run()).rejects.toThrow('quota');
    expect(listHeld(store)).toEqual([item]);
    expect(dispatch).not.toHaveBeenCalled();
    const results = await Promise.allSettled([run(), run()]);
    expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(listHeld(store)).toEqual([]);
    expect(store.getItem('offis-task:task-held-' + item.id)).toContain(item.prompt);
  });

  it('blocks stale actions, including a reload between recording the receipt and removing the instruction', async () => {
    const item = saveHeld(store, direct);
    const start = vi.fn();
    store.setItem('offis-task:task-held-' + item.id, 'existing');
    await expect(releaseHeld(store, item.id, live, start)).rejects.toThrow('이미 접수');
    const removal = removeHeld(store, item.id);
    store.setItem(HELD_PREFIX + item.id, JSON.stringify({ ...item, prompt: '새 요청' }));
    await expect(removal).rejects.toThrow('변경');
    expect(listHeld(store)[0].prompt).toBe('새 요청');
    await removeHeld(store, item.id);
    await expect(releaseHeld(store, item.id, live, start)).rejects.toThrow('처리');
    expect(start).not.toHaveBeenCalled();
    expect(store.length).toBe(1);
  });

  it('fails closed if neither Web Locks nor IndexedDB is available', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('indexedDB', undefined);
    const item = saveHeld(store, direct);
    await expect(releaseHeld(store, item.id, live, register)).rejects.toThrow('다른 창');
    expect(listHeld(store)).toEqual([item]);
  });
});
