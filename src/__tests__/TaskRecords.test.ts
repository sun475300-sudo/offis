import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskService } from '../services/TaskService';
import { RECORD_LIMIT, canRetryRecord, canRetryRecords, isRemoteTask, loadRecords, removeRecords, saveRecord } from '../services/TaskRecords';
import { setupTaskSync } from '../services/TaskSync';
import { HELD_PREFIX, saveHeld } from '../services/HeldRequests';
import * as heldRequests from '../services/HeldRequests';
import { AgentRole, IEventBus, TaskInfo, TaskStatus } from '../types';

class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() { return this.items.size; }
  key(index: number) { return [...this.items.keys()][index] ?? null; }
  getItem(key: string) { return this.items.get(key) ?? null; }
  setItem(key: string, value: string) { this.items.set(key, value); }
  removeItem(key: string) { this.items.delete(key); }
  clear() { this.items.clear(); }
}

const execution = { executionMode: 'live' as const, requestPrompt: '원래 요청', provider: 'openai', model: 'm' };
const bus = { emit: vi.fn(), on: vi.fn(), off: vi.fn() } as unknown as IEventBus;
let store: MemoryStorage;

function plan(service: TaskService, steps = 2): TaskInfo[] {
  return service.createTasksFromDecomposition(
    Array.from({ length: steps }, (_, i) => ({ agent: AgentRole.PM, task: `단계 ${i + 1}` })), null, execution);
}

beforeEach(() => { store = new MemoryStorage(); vi.mocked(bus.emit).mockClear(); });

describe('task records', () => {
  it('brings finished results back unchanged and in plan order', () => {
    const tasks = plan(new TaskService(bus), 8);
    for (const task of tasks) Object.assign(task, { status: TaskStatus.Completed, output: `# 결과\n${task.description}` });
    [...tasks].reverse().forEach(task => saveRecord(store, task));
    const service = new TaskService(bus);
    service.restore(loadRecords(store));
    expect(service.getAllTasks()).toEqual(tasks);
  });

  it('turns interrupted work into a retryable failure without running or announcing anything', () => {
    const first = new TaskService(bus);
    const [task] = plan(first, 1);
    first.markAssigned(task.id, 'agent-1');
    first.markInProgress(task.id);
    saveRecord(store, task);
    vi.mocked(bus.emit).mockClear();

    const service = new TaskService(bus);
    service.restore(loadRecords(store));
    expect(service.getTask(task.id)).toMatchObject({ status: TaskStatus.Failed, requestPrompt: '원래 요청' });
    expect(service.getTask(task.id)!.error).toContain('중단된 업무');
    expect(service.getPendingTasks()).toEqual([]);
    expect(bus.emit).not.toHaveBeenCalled();
    expect(service.resetForRetry(task.id, execution)).toBe(true);
  });

  it('skips damaged entries and leaves other keys alone', () => {
    const [task] = plan(new TaskService(bus), 1);
    saveRecord(store, task);
    store.setItem('offis-task:cut', '{"id":"cut"');
    store.setItem('offis-task:role', JSON.stringify({ ...task, id: 'role', requiredRole: 'root-shell' }));
    store.setItem('offis-task:output', JSON.stringify({ ...task, id: 'output', output: { html: 'x' } }));
    store.setItem('offis-task:employee', JSON.stringify({ ...task, id: 'employee', requestedAgentId: 123 }));
    store.setItem('offis-state', 'not a record');
    expect(loadRecords(store).map(record => record.id)).toEqual([task.id]);
    expect(removeRecords(store, loadRecords(store))).toBe(false);
    task.status = TaskStatus.Failed;
    saveRecord(store, task);
    expect(removeRecords(store, loadRecords(store))).toBe(true);
    expect(loadRecords(store)).toHaveLength(0);
    expect(store.getItem('offis-state')).toBe('not a record');
  });

  it('retains a named assignment when a queued request is restored and retried', () => {
    const [task] = new TaskService(bus).createTasksFromDecomposition(
      [{ agent: AgentRole.PM, task: '회의 준비' }], null, { ...execution, requestedAgentId: 'sunwoo' });
    saveRecord(store, task);
    const service = new TaskService(bus);
    service.restore(loadRecords(store));
    expect(service.resetForRetry(task.id, execution)).toBe(true);
    expect(service.getPendingTasks()[0]).toMatchObject({ requestedAgentId: 'sunwoo', assignedAgentId: null });
  });

  it('keeps only the newest finished records', () => {
    const tasks = Array.from({ length: RECORD_LIMIT + 3 }, (_, i) => ({
      ...plan(new TaskService(bus), 1)[0], id: `task-${i}`, createdAt: 1000 + i, status: TaskStatus.Completed, output: '문서',
    }));
    tasks.forEach(task => saveRecord(store, task));
    expect(loadRecords(store).map(record => record.id)).toEqual(tasks.slice(3).map(task => task.id));
  });

  it('retains unfinished steps and their prerequisites when later requests fill the record limit', () => {
    const [first, next] = plan(new TaskService(bus));
    first.status = TaskStatus.Completed;
    first.output = '선행 자료';
    saveRecord(store, first);
    saveRecord(store, next);
    for (let i = 0; i < RECORD_LIMIT; i++) {
      saveRecord(store, { ...first, id: `new-${i}`, createdAt: next.createdAt + i + 1 });
    }
    expect(loadRecords(store).slice(0, 2)).toEqual([first, next]);
    saveRecord(store, { ...next, status: TaskStatus.Completed, output: '완료' });
    expect(loadRecords(store)).toHaveLength(RECORD_LIMIT);
  });

  it('keeps same-millisecond requests in two tabs and after a reload distinct', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(123456789);
    try {
      const groups = [plan(new TaskService(bus)), plan(new TaskService(bus))];
      groups.flat().forEach(task => saveRecord(store, task));
      const fresh = new TaskService(bus);
      fresh.restore(loadRecords(store));
      const [another] = plan(fresh, 1);
      expect(fresh.getAllTasks()).toHaveLength(5);
      expect(fresh.getTask(another.id)).toBe(another);
      for (const [first, next] of groups) {
        expect(fresh.getTask(next.id)?.dependencyTaskIds).toEqual([first.id]);
      }
    } finally { clock.mockRestore(); }
  });

  it('persists one interruption in the owning tab and preserves earlier events across retry', () => {
    const owner = new MemoryStorage();
    const service = new TaskService(bus);
    const [task] = plan(service, 1);
    service.markAssigned(task.id, 'pm-1');
    service.markInProgress(task.id);
    saveRecord(store, task, owner);
    new TaskService(bus).restore(loadRecords(store), item => saveRecord(store, item, new MemoryStorage()));
    expect(loadRecords(store)[0].status).toBe(TaskStatus.InProgress);
    new TaskService(bus).restore(loadRecords(store), item => saveRecord(store, item, owner));
    const fresh = new TaskService(bus);
    fresh.restore(loadRecords(store), item => saveRecord(store, item, owner));
    const saved = fresh.getTask(task.id)!;
    expect(saved.status).toBe(TaskStatus.Failed);
    expect(saved.history?.at(-1)).toMatchObject({ type: 'interrupted', at: saved.completedAt, agentId: 'pm-1', reason: saved.error });
    fresh.resetForRetry(task.id, execution);
    fresh.markAssigned(task.id, 'pm-2');
    fresh.markInProgress(task.id);
    fresh.markCompleted(task.id, '완료');
    saveRecord(store, saved, owner);
    expect(loadRecords(store)[0].history?.map(entry => entry.type)).toEqual([
      'registered', 'assigned', 'started', 'interrupted', 'retried', 'assigned', 'started', 'completed',
    ]);
  });

  it('ignores damaged history without dropping valid results and rejects invalid dependency arrays', () => {
    const [task] = plan(new TaskService(bus), 1);
    const valid = { type: 'completed', at: Date.now(), agentId: 'pm-1' };
    const write = (history: unknown, dependencyTaskIds: unknown = []) =>
      store.setItem('offis-task:' + task.id, JSON.stringify({ ...task, status: TaskStatus.Completed, output: '완료', history, dependencyTaskIds }));
    write([null, {}, { type: 'other', at: 1 }, { ...valid, reason: true }, { ...valid, at: 1e20 }, { ...valid, secret: 'private' }]);
    expect(loadRecords(store)[0]).toMatchObject({ output: '완료', history: [valid] });
    write('bad');
    expect(loadRecords(store)[0].history).toBeUndefined();
    write([], [42]);
    expect(loadRecords(store)).toEqual([]);
  });

  it('rejects a retry while another tab holds a lock, then allows recovery once the owner is gone', async () => {
    const [task] = plan(new TaskService(bus), 1);
    saveRecord(store, task);
    const service = new TaskService(bus);
    service.restore(loadRecords(store));
    const copy = service.getTask(task.id)!;
    const retry = vi.fn();
    let held = true;
    const request = vi.fn((_key: string, options: { ifAvailable: boolean }, fn: (lock: object | null) => boolean) => {
      expect(options.ifAvailable).toBe(true);
      return Promise.resolve(fn(held ? null : {}));
    });
    vi.stubGlobal('window', { navigator: { locks: { request } } });
    try {
      expect(await canRetryRecord(store, copy, retry)).toBe(false);
      held = false;
      expect(await canRetryRecord(store, copy, retry)).toBe(true);
      expect(retry).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it('falls back to a current-record check on HTTP and permits retrying an older saved failure', async () => {
    const [task] = plan(new TaskService(bus), 1);
    task.status = TaskStatus.Failed;
    delete task.history;
    saveRecord(store, task);
    const retry = vi.fn();
    expect(await canRetryRecord(store, task, retry)).toBe(true);
    saveRecord(store, { ...task, status: TaskStatus.Completed, output: '다른 창에서 완료' });
    expect(await canRetryRecord(store, task, retry)).toBe(false);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('prevents stale tabs from clearing an active plan, its inputs or newer results', () => {
    const service = new TaskService(bus);
    const [first, second] = plan(service);
    Object.assign(first, { status: TaskStatus.Completed, output: '선행 작업' });
    saveRecord(store, first);
    saveRecord(store, second);
    const other = new TaskService(bus);
    other.restore(loadRecords(store));
    expect(removeRecords(store, [first])).toBe(false);
    expect(removeRecords(store, other.getAllTasks())).toBe(false);
    Object.assign(second, { status: TaskStatus.Completed, output: '다른 탭에서 완료' });
    saveRecord(store, second);
    expect(removeRecords(store, other.getAllTasks())).toBe(false);
    expect(loadRecords(store)).toEqual([first, second]);
    expect(removeRecords(store, [first, second])).toBe(true);
    expect(loadRecords(store)).toEqual([]);
  });

  it('cannot re-submit a stale failure after a newer record was cleared in another tab', async () => {
    const [task] = plan(new TaskService(bus), 1);
    task.status = TaskStatus.Failed;
    saveRecord(store, task);
    const retry = vi.fn();
    removeRecords(store, [task]);
    expect(await canRetryRecord(store, task, retry)).toBe(false);
    expect(retry).not.toHaveBeenCalled();
  });

  it('refuses a stale delete even when the replacement was saved in the same millisecond', () => {
    const [task] = plan(new TaskService(bus), 1);
    task.status = TaskStatus.Completed;
    task.output = '원래 내용';
    saveRecord(store, task);
    saveRecord(store, { ...task, output: '새 내용' });
    expect(removeRecords(store, [task])).toBe(false);
    expect(loadRecords(store)[0].output).toBe('새 내용');
  });

  it('does not let a suspended owner overwrite a result saved by a newer attempt', () => {
    const [task] = plan(new TaskService(bus), 1);
    saveRecord(store, task);
    saveRecord(store, { ...task, status: TaskStatus.Completed, output: '새 시도' });
    task.status = TaskStatus.Completed;
    task.output = '늦은 응답';
    saveRecord(store, task);
    expect(loadRecords(store)[0].output).toBe('새 시도');
  });

  it('shows the held plan before its numbered phases when all timestamps coincide', () => {
    const [base] = plan(new TaskService(bus), 1);
    const id = 'task-held-42';
    for (const [taskId, phase] of [['task-12', 'final'], ['task-3', 'work'], [id, 'plan'],
      ['task-2', 'work'], ['task-11', 'review']] as const) {
      saveRecord(store, { ...base, id: taskId, project: { id, phase },
        requestedAgentId: 'sunwoo', status: TaskStatus.Completed, output: '결과' });
    }
    expect(loadRecords(store).map(t => t.id)).toEqual([id, 'task-2', 'task-3', 'task-11', 'task-12']);
  });

  it('preserves whole project threads and their revision source at the retention cutoff', () => {
    const [base] = plan(new TaskService(bus), 1);
    const sample = { ...base, requestedAgentId: 'sunwoo', status: TaskStatus.Completed, output: '결과', dependencyTaskIds: [] };
    const original = { ...sample, id: 'original', project: { id: 'original', phase: 'final' as const } };
    const lead = { ...sample, id: 'new', createdAt: base.createdAt + 1,
      project: { id: 'new', phase: 'plan' as const, sourceId: 'original' } };
    const final = { ...sample, id: 'end', createdAt: base.createdAt + 2,
      project: { ...lead.project, phase: 'final' as const } };
    for (const record of [original, lead, final]) saveRecord(store, record);
    for (let n = 0; n < RECORD_LIMIT - 1; n++) {
      saveRecord(store, { ...sample, id: 'other-' + n, createdAt: base.createdAt + n + 3 });
    }
    expect(loadRecords(store).slice(0, 3)).toEqual([original, lead, final]);
    saveRecord(store, { ...sample, id: 'last', createdAt: base.createdAt + 200 });
    expect(loadRecords(store)).toHaveLength(RECORD_LIMIT);
    expect(loadRecords(store).some(t => t.project)).toBe(false);
  });

  it('rejects the entire retry if a single later step has changed or is locked in another tab', async () => {
    const tasks = plan(new TaskService(bus), 3);
    for (const t of tasks) {
      t.status = TaskStatus.Failed;
      saveRecord(store, t);
    }
    const retry = vi.fn();
    const blocked = 'offis-task:' + tasks[2].id;
    const request = vi.fn((key: string, _options: object, fn: (lock: object | null) => Promise<boolean>) =>
      fn(key === blocked ? null : {}));
    vi.stubGlobal('window', { navigator: { locks: { request } } });
    try {
      expect(await canRetryRecords(store, tasks, retry)).toBe(false);
      expect(request).toHaveBeenCalledTimes(3);
    } finally { vi.unstubAllGlobals(); }
    saveRecord(store, { ...tasks[1], status: TaskStatus.Completed, output: '이미 완료' });
    expect(await canRetryRecords(store, tasks, retry)).toBe(false);
    expect(retry).not.toHaveBeenCalled();
  });

  it('refuses to clear the list while work is still active', () => {
    const service = new TaskService(bus);
    const [task] = plan(service, 1);
    expect(service.clearFinished()).toEqual([]);
    expect(service.getAllTasks()).toHaveLength(1);
    service.markFailed(task.id, '오류');
    expect(service.clearFinished()).toHaveLength(1);
    expect(service.getAllTasks()).toEqual([]);
  });

  it('persists a held registration before insertion and never dispatches it twice or after a failed save', () => {
    const service = new TaskService(bus);
    const work = [{ agent: AgentRole.PM, task: '회의 준비' }];
    const options = { ...execution, heldId: 'abc', requestedAgentId: 'sunwoo' };
    const rejected = () => { throw new Error('저장 오류'); };
    expect(() => service.createTasksFromDecomposition(work, null, { ...options, onReady: rejected })).toThrow('저장 오류');
    expect(service.getAllTasks()).toEqual([]);
    expect(bus.emit).not.toHaveBeenCalled();
    const onReady = vi.fn((task: TaskInfo) => {
      expect(task.id).toBe('task-held-abc');
      expect(task.history?.[0].type).toBe('registered');
      expect(service.getTask(task.id)).toBeUndefined();
      expect(bus.emit).not.toHaveBeenCalled();
    });
    const [task] = service.createTasksFromDecomposition(work, null, { ...options, onReady });
    expect(() => service.createTasksFromDecomposition(work, null, { ...options, onReady })).toThrow('중복');
    expect(() => service.createTasksFromDecomposition([...work, ...work], null, { ...options, heldId: 'xyz', onReady })).toThrow();
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(service.getPendingTasks()).toEqual([task]);
  });

  it('protects a direct handoff and held source projects during cleanup', () => {
    const service = new TaskService(bus);
    const [source] = plan(service, 1);
    Object.assign(source, { status: TaskStatus.Completed, output: '조사 결과' });
    const [lead] = service.createTasksFromDecomposition([{ agent: AgentRole.PM, task: '팀 기획' }], null,
      { ...execution, project: { source, members: [{ agentId: 'sunwoo', phase: 'plan' }] } });
    expect(lead.project?.sourceId).toBe(source.id);
    Object.assign(lead, { status: TaskStatus.Completed, output: '기획' });
    saveRecord(store, source);
    saveRecord(store, lead);
    for (let i = 0; i < RECORD_LIMIT - 1; i++) {
      saveRecord(store, { ...source, id: 'other-' + i, createdAt: lead.createdAt + i + 1 });
    }
    expect(loadRecords(store)[0].id).toBe(source.id);
    const hold = saveHeld(store, { mode: 'live', prompt: '다음 단계', sourceId: lead.id });
    const work = { ...lead, id: 'step', project: { ...lead.project!, phase: 'work' as const } };
    saveRecord(store, work);
    saveRecord(store, { ...source, id: 'newer', createdAt: lead.createdAt + 200 });
    expect(loadRecords(store).map(t => t.id)).toEqual(expect.arrayContaining([source.id, lead.id, work.id]));
    expect(removeRecords(store, [source, lead, work])).toBe(false);
    expect(removeRecords(store, [work])).toBe(false);
    store.removeItem(HELD_PREFIX + hold.id);
    expect(removeRecords(store, [source, lead, work])).toBe(true);
  });
});

describe('cross-tab snapshots', () => {
  const page = new EventTarget();
  const documentEvents = new EventTarget();
  const refresh = vi.fn();
  const warn = vi.fn();
  let stop: () => void;

  function watch(service: TaskService, request?: unknown) {
    vi.stubGlobal('window', Object.assign(page, { navigator: { locks: request ? { request } : undefined } }));
    vi.stubGlobal('document', documentEvents);
    stop = setupTaskSync(service, store, refresh, warn);
  }

  function send(key: string | null) {
    page.dispatchEvent(Object.assign(new Event('storage'), { storageArea: store, key, newValue: null }));
  }

  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    warn.mockClear();
  });
  afterEach(() => {
    stop?.();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('keeps live work read-only even with a copied tab marker, then mirrors completion and removal', async () => {
    const owner = new TaskService(bus);
    const [work] = plan(owner, 1);
    const key = 'offis-task:' + work.id;
    saveRecord(store, work);
    const copy = new MemoryStorage();
    copy.setItem(key, 'running');
    vi.stubGlobal('sessionStorage', copy);
    const observer = new TaskService(bus);
    vi.mocked(bus.emit).mockClear();
    const request = vi.fn((_key, _options, fn) => Promise.resolve(fn(null)));
    watch(observer, request);
    await vi.advanceTimersByTimeAsync(0);
    const snapshot = observer.getTask(work.id)!;
    expect(isRemoteTask(snapshot)).toBe(true);
    expect(observer.getPendingTasks()).toEqual([]);
    expect(observer.clearFinished()).toEqual([]);
    observer.markAssigned(work.id, 'wrong');
    expect(observer.markFailed(work.id)).toBe(false);
    expect(snapshot.status).toBe(TaskStatus.Pending);
    expect(bus.emit).not.toHaveBeenCalled();
    expect(loadRecords(store)[0].status).toBe(TaskStatus.Pending);
    owner.markAssigned(work.id, 'pm-1');
    owner.markInProgress(work.id);
    store.setItem(key, JSON.stringify(work));
    send(key);
    expect(observer.getTask(work.id)?.status).toBe(TaskStatus.InProgress);
    owner.markCompleted(work.id, '완료된 문서');
    store.setItem(key, JSON.stringify(work));
    documentEvents.dispatchEvent(new Event('visibilitychange'));
    expect(observer.getTask(work.id)?.output).toBe('완료된 문서');
    expect(isRemoteTask(observer.getTask(work.id)!)).toBe(false);
    send(key); // Late deletion event must not delete a newer saved record.
    expect(observer.getTask(work.id)).toBeDefined();
    store.removeItem(key);
    send(null);
    expect(observer.getTask(work.id)).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('recovers an orphan only after the owner lock disappears, with no implicit execution', async () => {
    const [work] = plan(new TaskService(bus), 1);
    saveRecord(store, work);
    const observer = new TaskService(bus);
    let held = true;
    watch(observer, (_key: string, _opts: object, fn: (lock: unknown) => boolean) => Promise.resolve(fn(held ? null : {})));
    await vi.advanceTimersByTimeAsync(0);
    expect(isRemoteTask(observer.getTask(work.id)!)).toBe(true);
    held = false;
    await vi.advanceTimersByTimeAsync(15_000);
    const interrupted = observer.getTask(work.id)!;
    expect(interrupted.status).toBe(TaskStatus.Failed);
    expect(loadRecords(store)[0].history?.at(-1)?.type).toBe('interrupted');
    expect(observer.getPendingTasks()).toEqual([]);
    const retry = vi.fn(() => observer.resetForRetry(work.id, execution));
    expect(await canRetryRecord(store, interrupted, retry)).toBe(true);
    expect(observer.getPendingTasks()).toEqual([interrupted]);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('refreshes active state conservatively without locks and leaves stored data alone', async () => {
    const [work] = plan(new TaskService(bus), 1);
    saveRecord(store, work);
    const observer = new TaskService(bus);
    watch(observer);
    await vi.advanceTimersByTimeAsync(75_000);
    expect(isRemoteTask(observer.getTask(work.id)!)).toBe(true);
    saveRecord(store, work); // The owner was still waiting for a worker.
    await vi.advanceTimersByTimeAsync(75_000);
    expect(isRemoteTask(observer.getTask(work.id)!)).toBe(true);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(observer.getTask(work.id)?.status).toBe(TaskStatus.Failed);
    expect(loadRecords(store)[0].status).toBe(TaskStatus.Pending);
    expect(observer.getPendingTasks()).toEqual([]);
  });

  it('serializes HTTP recovery and retry, checking again if an owner wakes up while waiting', async () => {
    const [work] = plan(new TaskService(bus), 1);
    saveRecord(store, work);
    const observer = new TaskService(bus);
    const lock = vi.spyOn(heldRequests, 'fallbackLock').mockImplementation(async operation => operation());
    try {
      watch(observer);
      Object.assign(page, { location: { protocol: 'http:' } });
      await vi.advanceTimersByTimeAsync(75_000);
      expect(lock).not.toHaveBeenCalled();
      lock.mockImplementationOnce(async operation => {
        saveRecord(store, work);
        return operation();
      });
      await vi.advanceTimersByTimeAsync(15_000);
      expect(lock).toHaveBeenCalledTimes(1);
      expect(isRemoteTask(observer.getTask(work.id)!)).toBe(true);
      await vi.advanceTimersByTimeAsync(90_000);
      const interrupted = observer.getTask(work.id)!;
      expect(interrupted.status).toBe(TaskStatus.Failed);
      expect(lock).toHaveBeenCalledTimes(2);
      const retry = vi.fn();
      lock.mockImplementationOnce(async operation => {
        saveRecord(store, { ...work, status: TaskStatus.Completed, output: '다른 창의 새 결과' });
        return operation();
      });
      expect(await canRetryRecord(store, interrupted, retry)).toBe(false);
      expect(lock).toHaveBeenCalledTimes(3);
      expect(retry).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(page, 'location');
      lock.mockRestore();
    }
  });

  it('does not replace a local pending task on storage updates or sync after disposal', () => {
    const service = new TaskService(bus);
    const [local] = plan(service, 1);
    saveRecord(store, local);
    watch(service);
    send(null);
    expect(service.getPendingTasks()[0]).toBe(local);
    expect(isRemoteTask(local)).toBe(false);
    stop();
    const [other] = plan(new TaskService(bus), 1);
    saveRecord(store, other);
    send('offis-task:' + other.id);
    expect(service.getAllTasks()).toEqual([local]);
  });

  it('keeps an unsaved local result available when an older active record remains after a quota error', () => {
    const service = new TaskService(bus);
    const [local] = plan(service, 1);
    saveRecord(store, local);
    watch(service);
    service.markAssigned(local.id, 'pm-1');
    service.markInProgress(local.id);
    service.markCompleted(local.id, '저장 전 결과');
    vi.spyOn(store, 'setItem').mockImplementationOnce(() => { throw new Error('quota'); });
    expect(() => saveRecord(store, local)).toThrow('quota');
    send(null);
    expect(service.getTask(local.id)?.output).toBe('저장 전 결과');
    expect(service.getPendingTasks()).toEqual([]);
  });

  it('does not overwrite a finished record that arrived during an outstanding lock probe', async () => {
    const [work] = plan(new TaskService(bus), 1);
    saveRecord(store, work);
    const observer = new TaskService(bus);
    let check!: () => void;
    watch(observer, (_key: string, _opts: object, fn: (lock: unknown) => boolean) =>
      new Promise<boolean>(resolve => { check = () => resolve(fn({})); }));
    const key = 'offis-task:' + work.id;
    store.setItem(key, JSON.stringify({ ...work, status: TaskStatus.Completed, output: '결과 도착' }));
    check();
    await vi.advanceTimersByTimeAsync(0);
    expect(loadRecords(store)[0].status).toBe(TaskStatus.Completed);
    send(key);
    expect(observer.getTask(work.id)?.output).toBe('결과 도착');
  });
});
