import { heartbeat, isRemoteTask, loadRecords, recoverOrphan, TASK_PREFIX } from './TaskRecords';
import type { TaskService } from './TaskService';

/** Import other tabs' records for display. Only an explicit retry can turn an imported task into local work. */
export function setupTaskSync(
  service: TaskService, store: Storage, refresh: () => void, warn: () => void,
): () => void {
  let disposed = false;
  const checking = new Set<string>();

  function checkOwners() {
    for (const task of service.getAllTasks()) {
      if (!task.managedExecution) continue;
      if (!isRemoteTask(task)) {
        heartbeat(store, task);
        continue;
      }
      if (checking.has(task.id)) continue;
      checking.add(task.id);
      void recoverOrphan(store, task, () => disposed ? undefined : service.recoverInterrupted(task))
        .then(changed => { if (changed && !disposed) refresh(); })
        .catch(() => { if (!disposed) { refresh(); warn(); } })
        .finally(() => checking.delete(task.id));
    }
  }

  function sync() {
    if (disposed) return;
    try {
      // A queued StorageEvent may be stale. Always read the current values, including on a clear.
      if (service.syncRecords(loadRecords(store))) refresh();
      checkOwners();
    } catch { warn(); }
  }

  function storage(event: StorageEvent) {
    if (event.storageArea && event.storageArea !== store) return;
    if (event.key === null || event.key?.startsWith(TASK_PREFIX)) sync();
  }
  function visible() {
    if (!document.hidden) sync();
  }

  window.addEventListener('storage', storage);
  window.addEventListener('pageshow', sync);
  document.addEventListener('visibilitychange', visible);
  // A crashed tab releases its locks without necessarily sending a storage event.
  const timer = setInterval(() => {
    try { checkOwners(); } catch { warn(); }
  }, 15_000);
  sync();
  return () => {
    disposed = true;
    clearInterval(timer);
    window.removeEventListener('storage', storage);
    window.removeEventListener('pageshow', sync);
    document.removeEventListener('visibilitychange', visible);
  };
}
