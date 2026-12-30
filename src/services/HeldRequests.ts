import { getProfile } from '../agent/Directory';
import type { TaskInfo } from '../types';

export interface HeldInput {
  prompt: string;
  mode: 'demo' | 'live';
  agentId?: string;
  sourceId?: string;
  sourceLabel?: string;
  remindAt?: number;
}

export interface HeldRequest extends HeldInput {
  id: string;
  createdAt: number;
}

// Intentionally separate from offis-task: entries. A user-held instruction must
// never be picked up by the dispatcher, task history cleanup or a reload.
export const HELD_PREFIX = 'offis-held:';
const time = (n: unknown) => typeof n === 'number' && Number.isFinite(new Date(n).getTime());
const safeId = (id: unknown) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);

function valid(input: HeldInput) {
  return typeof input.prompt === 'string' && !!input.prompt.trim() && input.prompt.length <= 12000
    && (input.mode === 'demo' || input.mode === 'live')
    && (input.agentId === undefined || !!getProfile(input.agentId))
    && (input.sourceId === undefined || (input.agentId === undefined && safeId(input.sourceId)))
    && (input.sourceLabel === undefined || (typeof input.sourceLabel === 'string' && input.sourceLabel.length <= 150))
    && (input.remindAt === undefined || time(input.remindAt));
}

function read(store: Storage, key: string): HeldRequest | null {
  const raw = store.getItem(key);
  if (!raw) return null;
  try {
    const item = JSON.parse(raw) as HeldRequest;
    if (item && valid(item) && safeId(item.id) && key === HELD_PREFIX + item.id && time(item.createdAt)) return item;
  } catch { /* Skip corrupt entries without changing them or other records. */ }
  return null;
}

export function listHeld(store: Storage): HeldRequest[] {
  const items: HeldRequest[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(HELD_PREFIX)) continue;
    const item = read(store, key);
    if (item) items.push(item);
  }
  // Due items first, then upcoming reminders and unscheduled requests in insertion order.
  return items.sort((a, b) => (a.remindAt ?? Infinity) - (b.remindAt ?? Infinity) || a.createdAt - b.createdAt);
}

export function heldSourceIds(store: Storage): Set<string> {
  return new Set(listHeld(store).flatMap(r => r.sourceId ? [r.sourceId] : []));
}

export function saveHeld(store: Storage, input: HeldInput): HeldRequest {
  if (!valid(input)) throw new Error('담당자와 요청 내용을 확인하세요.');
  const createdAt = Date.now();
  if (input.remindAt !== undefined && input.remindAt <= createdAt) throw new Error('확인할 시간은 현재보다 늦어야 합니다.');
  const id = crypto.getRandomValues(new Uint32Array(4)).join('-');
  const entry = { ...input, prompt: input.prompt.trim(), id, createdAt };
  const key = HELD_PREFIX + id;
  if (store.getItem(key)) throw new Error('대기 번호가 중복되었습니다. 다시 저장하세요.');
  store.setItem(key, JSON.stringify(entry));
  return entry;
}

// IndexedDB serializes overlapping readwrite transactions across tabs on origins
// without Web Locks. The object store is a mutex only; it never holds user data.
export function fallbackLock<T>(operation: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const failed = () => reject(new Error('다른 창의 작업 상태를 확인할 수 없어 작업을 시작하지 않았습니다.'));
    if (!globalThis.indexedDB) return failed();
    const open = indexedDB.open('offis-held-lock', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('lock');
    open.onerror = failed;
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('lock', 'readwrite');
        tx.onabort = failed;
        tx.objectStore('lock').get(0).onsuccess = () => {
          try { resolve(operation()); } catch (error) { reject(error); }
        };
      } catch { failed(); } finally { db.close(); }
    };
  });
}

function exclusive<T>(store: Storage, id: string, action: (item: HeldRequest) => T): Promise<T> {
  const key = HELD_PREFIX + id;
  const initial = store.getItem(key);
  const execute = () => {
    const item = read(store, key);
    if (!item || initial !== store.getItem(key)) throw new Error('대기 요청이 이미 처리되었거나 변경되었습니다.');
    return action(item);
  };
  // Use the same key as orphan recovery. The owner queues its long-lived
  // execution lock before this short admission lock releases.
  if (!globalThis.navigator?.locks) return fallbackLock(execute);
  return navigator.locks.request('offis-task:task-held-' + id, { ifAvailable: true }, lock => {
    if (!lock) throw new Error('다른 창에서 이 요청을 처리하고 있습니다.');
    return execute();
  });
}

export async function removeHeld(store: Storage, id: string) {
  await exclusive(store, id, () => store.removeItem(HELD_PREFIX + id));
}

export async function releaseHeld(
  store: Storage, id: string, mode: () => HeldInput['mode'],
  register: (item: HeldRequest, persist: (task: TaskInfo) => void) => void,
): Promise<HeldRequest> {
  return exclusive(store, id, item => {
    if (item.mode !== mode()) throw new Error('저장할 때와 같은 실행 모드에서 요청을 시작하세요.');
    const taskKey = 'offis-task:task-held-' + item.id;
    if (store.getItem(taskKey)) throw new Error('이미 접수한 요청입니다. 채팅에서 실행 결과를 확인하세요.');
    let registered = false;
    register(item, task => {
      if (registered || taskKey !== 'offis-task:' + task.id || task.executionMode !== item.mode ||
          task.requestPrompt !== item.prompt || (item.agentId ? task.requestedAgentId !== item.agentId || !!task.project
            : task.requestedAgentId !== 'sunwoo' || task.project?.phase !== 'plan' || task.project.sourceId !== item.sourceId)) {
        throw new Error('저장한 요청과 배정 정보가 일치하지 않습니다.');
      }
      // Failure here must leave both the queue and the AI untouched. If the tab
      // closes between writes, the deterministic task key blocks another send.
      try { store.setItem(taskKey, JSON.stringify(task)); }
      catch (error) {
        if (error instanceof DOMException) {
          throw new Error('접수 기록을 저장할 수 없어 대기함에 유지했습니다. 브라우저 저장 공간과 권한을 확인하세요.');
        }
        throw error;
      }
      registered = true;
      store.removeItem(HELD_PREFIX + item.id);
    });
    if (!registered) throw new Error('업무 접수가 확인되지 않아 대기함에 유지했습니다.');
    return item;
  });
}
