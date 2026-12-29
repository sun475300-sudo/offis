import { AgentRole, TASK_LIFECYCLE_TYPES, TaskInfo, TaskLifecycleEvent, TaskStatus } from '../types';

// One key per task: a second tab adds its own records instead of overwriting these.
const PREFIX = 'offis-task:';
export const RECORD_LIMIT = 50;

const isText = (value: unknown) => value === undefined || typeof value === 'string';
const isActive = (task: TaskInfo) => task.status !== TaskStatus.Completed && task.status !== TaskStatus.Failed;

function readHistory(value: unknown): TaskLifecycleEvent[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries: TaskLifecycleEvent[] = [];
  for (const item of value) {
    if (!item || !TASK_LIFECYCLE_TYPES.includes(item.type) || !Number.isFinite(item.at)
      || !Number.isFinite(new Date(item.at).getTime()) || !isText(item.agentId) || !isText(item.reason)) continue;
    const { type, at, agentId, reason } = item;
    entries.push({ type, at, ...(agentId && { agentId }), ...(reason && { reason }) });
  }
  return entries;
}

function parse(key: string, text: string | null): TaskInfo | null {
  try {
    const task = JSON.parse(text ?? '') as TaskInfo;
    if (task.history !== undefined) task.history = readHistory(task.history);
    return typeof task.id === 'string' && key === PREFIX + task.id && typeof task.description === 'string' && Number.isFinite(task.createdAt)
      && Object.values(AgentRole).includes(task.requiredRole) && Object.values(TaskStatus).includes(task.status)
      && Number.isInteger(task.targetDesk?.col) && Number.isInteger(task.targetDesk?.row)
      && isText(task.output) && isText(task.error) && isText(task.requestPrompt)
      && isText(task.requestedAgentId)
      && (task.project === undefined || (typeof task.project?.id === 'string' && task.project.id.length > 0
        && ['plan', 'work', 'review', 'final'].includes(task.project.phase) && isText(task.project.sourceId) && isText(task.project.demoContext)
        && typeof task.requestedAgentId === 'string' && typeof task.requestPrompt === 'string'
        && ['demo', 'live'].includes(task.executionMode!)))
      && (task.assignedAgentId === null || isText(task.assignedAgentId))
      && (task.dependencyTaskIds === undefined || (Array.isArray(task.dependencyTaskIds)
        && task.dependencyTaskIds.every(id => typeof id === 'string' && id !== task.id)))
      ? task : null;
  } catch {
    return null;
  }
}

/** Oldest first. Steps of one plan share a timestamp, so the counter inside the id breaks the tie. */
export function loadRecords(store: Storage): TaskInfo[] {
  const keys = Array.from({ length: store.length }, (_, i) => store.key(i)).filter((key): key is string => !!key?.startsWith(PREFIX));
  return keys.map(key => parse(key, store.getItem(key))).filter((task): task is TaskInfo => task !== null)
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id, 'en', { numeric: true }));
}

function tabStorage(): Storage | undefined {
  try { return globalThis.sessionStorage; } catch { return undefined; }
}

// Web Locks expire automatically on navigation, including a crash or tab close.
const activeLocks = new Map<string, () => void>();

function updateLock(key: string, active: boolean): void {
  if (!active) {
    activeLocks.get(key)?.();
    activeLocks.delete(key);
    return;
  }
  const locks = globalThis.window?.navigator?.locks;
  if (!locks || activeLocks.has(key)) return;
  const done = new Promise<void>(resolve => activeLocks.set(key, resolve));
  void locks.request(key, () => done).catch(() => activeLocks.delete(key));
}

function sameAttempt(store: Storage, task: TaskInfo, locked: boolean): boolean {
  const key = PREFIX + task.id;
  const latest = parse(key, store.getItem(key));
  if (!latest || task.status !== TaskStatus.Failed || latest.status === TaskStatus.Completed) return false;
  if (latest.status === TaskStatus.Failed) {
    return latest.completedAt === task.completedAt && latest.history?.length === task.history?.length;
  }
  // An interrupted record can outlive its owner. Never replay a newer attempt observed in another tab.
  if (task.history?.at(-1)?.type !== 'interrupted' || (latest.history?.length ?? 0) !== task.history.length - 1) return false;
  return locked || !latest.history?.length || Date.now() - (latest.lastPulse ?? latest.createdAt) >= 90_000;
}

/** Recheck the full set under task locks, then start every unfinished step or none of them. */
export async function canRetryRecords(store: Storage, tasks: TaskInfo[], retry: () => void): Promise<boolean> {
  if (!tasks.length || tasks.length > 7) return false;
  const locks = globalThis.window?.navigator?.locks;
  const ids = tasks.map(task => task.id).sort();
  const enter = async (i: number): Promise<boolean> => {
    if (locks && i < ids.length) {
      return await locks.request(PREFIX + ids[i], { ifAvailable: true }, async lock => !!lock && await enter(i + 1));
    }
    if (!tasks.every(task => sameAttempt(store, task, !!locks))) return false;
    retry();
    return true;
  };
  return enter(0);
}

export function canRetryRecord(store: Storage, task: TaskInfo, retry: () => void): Promise<boolean> {
  return canRetryRecords(store, [task], retry);
}

/** Only the tab that started work may save its interruption on reload. */
export function saveRecord(store: Storage, task: TaskInfo, tab = tabStorage()): void {
  const key = PREFIX + task.id;
  if (tab && task.history?.at(-1)?.type === 'interrupted' && !tab.getItem(key)) return;
  updateLock(key, isActive(task));
  store.setItem(key, JSON.stringify(task));
  if (isActive(task)) tab?.setItem(key, 'running');
  else tab?.removeItem(key);

  // A large batch must not evict unfinished requests or inputs they still need.
  const records = loadRecords(store);
  if (records.length <= RECORD_LIMIT) return;
  const keep = activeTaskInputs(records);
  // A project crossing the cutoff remains a complete thread, including the plan and handoffs.
  const projects = new Set<string>();
  for (const [i, record] of records.entries()) {
    if (!record.project || (!keep.has(record.id) && i < records.length - RECORD_LIMIT)) continue;
    projects.add(record.project.id);
    if (record.project.sourceId) projects.add(record.project.sourceId);
  }
  const expired = records.slice(0, -RECORD_LIMIT).filter(r =>
    !keep.has(r.id) && (!r.project || !projects.has(r.project.id)));
  if (expired.length) removeRecords(store, expired);
}

function activeTaskInputs(records: TaskInfo[]) {
  const byId = new Map(records.map(record => [record.id, record]));
  const keep = new Set(records.filter(isActive).map(record => record.id));
  for (const id of keep) {
    for (const dependency of byId.get(id)?.dependencyTaskIds ?? []) keep.add(dependency);
  }
  return keep;
}

/** Stale tabs must not discard newer results, or the inputs of another tab's running plan. */
export function removeRecords(store: Storage, tasks: readonly TaskInfo[]): boolean {
  const protectedIds = activeTaskInputs(loadRecords(store));
  const keys: string[] = [];
  for (const task of tasks) {
    if (isActive(task) || protectedIds.has(task.id)) return false;
    const key = PREFIX + task.id;
    const latest = parse(key, store.getItem(key));
    if (!latest) continue;
    if (latest.status !== task.status || latest.completedAt !== task.completedAt ||
        latest.history?.length !== task.history?.length) return false;
    keys.push(key);
  }
  for (const key of keys) store.removeItem(key);
  return true;
}
