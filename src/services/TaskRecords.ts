import { AgentRole, TaskInfo, TaskStatus } from '../types';

// One key per task: a second tab adds its own records instead of overwriting these.
const PREFIX = 'offis-task:';
export const RECORD_LIMIT = 50;

const isText = (value: unknown) => value === undefined || typeof value === 'string';

function parse(text: string | null): TaskInfo | null {
  try {
    const task = JSON.parse(text ?? '') as TaskInfo;
    return typeof task.id === 'string' && typeof task.description === 'string' && Number.isFinite(task.createdAt)
      && Object.values(AgentRole).includes(task.requiredRole) && Object.values(TaskStatus).includes(task.status)
      && Number.isInteger(task.targetDesk?.col) && Number.isInteger(task.targetDesk?.row)
      && isText(task.output) && isText(task.error) && isText(task.requestPrompt)
      && (task.dependencyTaskIds === undefined || Array.isArray(task.dependencyTaskIds))
      ? task : null;
  } catch {
    return null;
  }
}

/** Oldest first. Steps of one plan share a timestamp, so the counter inside the id breaks the tie. */
export function loadRecords(store: Storage): TaskInfo[] {
  const keys = Array.from({ length: store.length }, (_, i) => store.key(i)!).filter(key => key.startsWith(PREFIX));
  return keys.map(key => parse(store.getItem(key))).filter((task): task is TaskInfo => task !== null)
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id, 'en', { numeric: true }));
}

/** Throws when the browser refuses the write, so the caller can tell the user to download the result. */
export function saveRecord(store: Storage, task: TaskInfo): void {
  store.setItem(PREFIX + task.id, JSON.stringify(task));
  removeRecords(store, loadRecords(store).slice(0, -RECORD_LIMIT));
}

export function removeRecords(store: Storage, tasks: readonly TaskInfo[]): void {
  for (const task of tasks) store.removeItem(PREFIX + task.id);
}
