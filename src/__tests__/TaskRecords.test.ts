import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskService } from '../services/TaskService';
import { RECORD_LIMIT, loadRecords, removeRecords, saveRecord } from '../services/TaskRecords';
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
    store.setItem('offis-state', 'not a record');
    expect(loadRecords(store).map(record => record.id)).toEqual([task.id]);
    removeRecords(store, loadRecords(store));
    expect(store.getItem('offis-state')).toBe('not a record');
  });

  it('keeps only the newest records', () => {
    const tasks = Array.from({ length: RECORD_LIMIT + 3 }, (_, i) => ({ ...plan(new TaskService(bus), 1)[0], id: `task-${i}`, createdAt: 1000 + i }));
    tasks.forEach(task => saveRecord(store, task));
    expect(loadRecords(store).map(record => record.id)).toEqual(tasks.slice(3).map(task => task.id));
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
