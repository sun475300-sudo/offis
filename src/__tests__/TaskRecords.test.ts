import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskService } from '../services/TaskService';
import { RECORD_LIMIT, canRetryRecord, canRetryRecords, loadRecords, removeRecords, saveRecord } from '../services/TaskRecords';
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
});
