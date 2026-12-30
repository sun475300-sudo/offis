import { AgentRole, TASK_LIFECYCLE_TYPES, TaskInfo, TaskLifecycleEvent, TaskStatus } from '../types';
import { fallbackLock, heldSourceIds } from './HeldRequests';

// One key per task: a second tab adds its own records instead of overwriting these.
export const TASK_PREFIX = 'offis-task:';
const PREFIX = TASK_PREFIX;
export const RECORD_LIMIT = 50;

const isText = (value: unknown) => value === undefined || typeof value === 'string';
const isActive = (task: TaskInfo) => task.status !== TaskStatus.Completed && task.status !== TaskStatus.Failed;

// Ownership belongs to the live JS context. A duplicated tab can inherit sessionStorage.
const remote = new WeakSet<TaskInfo>();
const saved = new WeakSet<TaskInfo>();
export const isRemoteTask = (task: TaskInfo) => remote.has(task);
export const isSavedTask = (task: TaskInfo) => saved.has(task);
export function trackSnapshot(task: TaskInfo): void {
  saved.add(task);
  if (isActive(task)) remote.add(task);
}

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

// A held plan has a deterministic ID, unlike its numbered child steps. At
// equal timestamps keep a project together and put its plan before its work.
const compareId = new Intl.Collator('en', { numeric: true }).compare;
export function loadRecords(store: Storage): TaskInfo[] {
  const keys = Array.from({ length: store.length }, (_, i) => store.key(i)).filter((key): key is string => !!key?.startsWith(PREFIX));
  return keys.map(key => parse(key, store.getItem(key))).filter((task): task is TaskInfo => task !== null)
    .sort((a, b) => a.createdAt - b.createdAt
      || compareId(a.project?.id ?? a.id, b.project?.id ?? b.id)
      || Number(b.project?.phase === 'plan') - Number(a.project?.phase === 'plan')
      || compareId(a.id, b.id));
}

const owners = new WeakMap<Storage, Set<string>>();
const lastWritten = new WeakMap<TaskInfo, string>();
const leaseKey = (id: string) => 'offis-running:' + id;
export function heartbeat(store: Storage, task: TaskInfo): void {
  if (!globalThis.window?.navigator?.locks && !isRemoteTask(task) && isActive(task)) {
    if (lastWritten.get(task) !== store.getItem(PREFIX + task.id)) return;
    store.setItem(leaseKey(task.id), String(Date.now()));
  }
}

function recentOwner(store: Storage, task: TaskInfo): boolean {
  const lastSeen = Math.max(Number(store.getItem(leaseKey(task.id))) || 0, task.lastPulse ?? task.createdAt);
  return Date.now() - lastSeen < 90_000;
}

// Plain HTTP may lack Web Locks. Serialize the last ownership check and registration across tabs.
function withoutWebLocks(check: () => boolean): Promise<boolean> {
  return globalThis.window?.location ? fallbackLock(check) : Promise.resolve(check());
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

/** Verify the owner's absence and re-read the record inside the lock before recovering a stopped run. */
export async function recoverOrphan(
  store: Storage, snapshot: TaskInfo, recover: () => TaskInfo | undefined,
): Promise<boolean> {
  const key = PREFIX + snapshot.id;
  const locks = globalThis.window?.navigator?.locks;
  const check = () => {
    const latest = parse(key, store.getItem(key));
    if (!latest || !isActive(latest) || JSON.stringify(latest) !== JSON.stringify(snapshot)) return false;
    if (!locks && recentOwner(store, latest)) return false;
    const interrupted = recover();
    if (!interrupted) return false;
    // Without an exclusive lock, show a retryable local copy but never overwrite a potential owner.
    if (locks) store.setItem(key, JSON.stringify(interrupted));
    return true;
  };
  if (!locks) {
    if (recentOwner(store, snapshot)) return false;
    return withoutWebLocks(check);
  }
  return locks.request(key, { ifAvailable: true }, lock => !!lock && check());
}

function sameAttempt(store: Storage, task: TaskInfo, locked: boolean): boolean {
  const key = PREFIX + task.id;
  const latest = parse(key, store.getItem(key));
  if (!latest || task.status !== TaskStatus.Failed || latest.status === TaskStatus.Completed) return false;
  if (latest.status === TaskStatus.Failed) {
    return latest.completedAt === task.completedAt && latest.history?.length === task.history?.length
      && latest.error === task.error && latest.requestPrompt === task.requestPrompt && latest.requestedAgentId === task.requestedAgentId;
  }
  // An interrupted record can outlive its owner. Never replay a newer attempt observed in another tab.
  if (task.history?.at(-1)?.type !== 'interrupted' || (latest.history?.length ?? 0) !== task.history.length - 1) return false;
  return locked || !recentOwner(store, latest);
}

/** Recheck the full set under task locks, then start every unfinished step or none of them. */
export async function canRetryRecords(store: Storage, tasks: TaskInfo[], retry: () => void): Promise<boolean> {
  if (!tasks.length || tasks.length > 7) return false;
  const locks = globalThis.window?.navigator?.locks;
  const ids = tasks.map(task => task.id).sort();
  const check = () => {
    if (!tasks.every(task => sameAttempt(store, task, !!locks))) return false;
    retry();
    return true;
  };
  if (!locks) return withoutWebLocks(check);
  const enter = async (i: number): Promise<boolean> => {
    if (i === ids.length) return check();
    return locks.request(PREFIX + ids[i], { ifAvailable: true }, async lock => !!lock && await enter(i + 1));
  };
  return enter(0);
}

export function canRetryRecord(store: Storage, task: TaskInfo, retry: () => void): Promise<boolean> {
  return canRetryRecords(store, [task], retry);
}

/** Only a local task may publish updates. Browser reloads use recoverOrphan under a lock. */
export function saveRecord(store: Storage, task: TaskInfo, tab = store): void {
  if (isRemoteTask(task)) return;
  const key = PREFIX + task.id;
  const local = owners.get(tab) ?? new Set<string>();
  if (task.history?.at(-1)?.type === 'interrupted' && !local.has(key)) return;
  const active = isActive(task);
  // A suspended HTTP tab may wake after another tab recovered and retried its abandoned request.
  // Its old response must not replace the newer attempt or renew that attempt's lease.
  const previous = lastWritten.get(task);
  if (previous !== undefined && previous !== store.getItem(key)) {
    updateLock(key, false);
    local.delete(key);
    return;
  }
  const payload = JSON.stringify(task);
  updateLock(key, active);
  try {
    store.setItem(key, payload);
  } catch (error) {
    saved.delete(task); // A later storage event must not replace an unsaved result with an older snapshot.
    if (!local.has(key)) updateLock(key, false);
    throw error;
  }
  saved.add(task);
  owners.set(tab, local);
  if (active) {
    lastWritten.set(task, payload);
    local.add(key);
    heartbeat(store, task);
  } else {
    lastWritten.delete(task);
    local.delete(key);
    store.removeItem(leaseKey(task.id));
  }

  // A large batch must not evict unfinished requests or inputs they still need.
  const records = loadRecords(store);
  if (records.length <= RECORD_LIMIT) return;
  const keep = activeTaskInputs(records, heldSourceIds(store));
  // A project crossing the cutoff remains a complete thread, including the plan and handoffs.
  const projects = new Set<string>();
  for (const [i, record] of records.entries()) {
    if (!record.project || (!keep.has(record.id) && i < records.length - RECORD_LIMIT)) continue;
    projects.add(record.project.id);
    if (record.project.sourceId) projects.add(record.project.sourceId);
  }
  const expired = records.slice(0, -RECORD_LIMIT).filter(r =>
    !keep.has(r.id) && !projects.has(r.id) && (!r.project || !projects.has(r.project.id)));
  if (expired.length) removeRecords(store, expired);
}

function activeTaskInputs(records: TaskInfo[], held: Set<string>) {
  const byId = new Map(records.map(record => [record.id, record]));
  const projects = new Map<string, string[]>();
  for (const task of records) {
    if (!task.project) continue;
    const group = projects.get(task.project.id) ?? [];
    group.push(task.id);
    projects.set(task.project.id, group);
  }
  const keep = new Set(records.filter(record => isActive(record) || held.has(record.id)
    || (record.project && held.has(record.project.id))).map(record => record.id));
  for (const id of keep) {
    const task = byId.get(id);
    for (const dependency of task?.dependencyTaskIds ?? []) keep.add(dependency);
    if (task?.project?.sourceId) {
      const source = task.project.sourceId;
      for (const sourceTask of projects.get(source) ?? [source]) keep.add(sourceTask);
    }
  }
  return keep;
}

/** Stale tabs must not discard newer results, or the inputs of another tab's running plan. */
export function removeRecords(store: Storage, tasks: readonly TaskInfo[]): boolean {
  const protectedIds = activeTaskInputs(loadRecords(store), heldSourceIds(store));
  const keys: string[] = [];
  for (const task of tasks) {
    if (isActive(task) || protectedIds.has(task.id)) return false;
    const key = PREFIX + task.id;
    const latest = parse(key, store.getItem(key));
    if (!latest) continue;
    if (latest.status !== task.status || latest.completedAt !== task.completedAt || latest.output !== task.output || latest.error !== task.error ||
        latest.history?.length !== task.history?.length) return false;
    keys.push(key);
  }
  for (const key of keys) store.removeItem(key);
  return true;
}
