import { getProfile } from '../agent/Directory';
import { TASK_LIFECYCLE_TYPES, TaskStatus, type TaskInfo, type TaskLifecycleEvent } from '../types';

export function needsResultCheck(task: TaskInfo): boolean {
  return task.status === TaskStatus.Failed && task.history?.at(-1)?.type === 'interrupted';
}

const labels: Record<TaskLifecycleEvent['type'], string> = {
  registered: '접수', assigned: '담당자 배정', started: '실행 시작', completed: '완료',
  failed: '오류', cancelled: '사용자 취소', interrupted: '실행 결과 확인 필요', retried: '재시도 접수',
};

const WAIT_CAUTION_MS = 30_000;
const isActive = (task: TaskInfo) =>
  [TaskStatus.Pending, TaskStatus.Assigned, TaskStatus.InProgress].includes(task.status);

function isValidEvent(event: TaskLifecycleEvent): boolean {
  return !!event && TASK_LIFECYCLE_TYPES.includes(event.type)
    && typeof event.at === 'number' && Number.isFinite(event.at)
    && Number.isFinite(new Date(event.at).getTime())
    && (event.agentId === undefined || typeof event.agentId === 'string')
    && (event.reason === undefined || typeof event.reason === 'string');
}

/** Only lifecycle entries are evidence of change; heartbeats are not task progress. */
export function latestLifecycleEvent(task: TaskInfo): TaskLifecycleEvent | undefined {
  if (!Array.isArray(task.history)) return undefined;
  let latest: TaskLifecycleEvent | undefined;
  for (const event of task.history) {
    if (isValidEvent(event) && (!latest || event.at >= latest.at)) latest = event;
  }
  return latest;
}

export function taskLifecycleDisplay(task: TaskInfo, remote: boolean, now = Date.now()) {
  const latest = latestLifecycleEvent(task);
  const terminal = latest && ['completed', 'failed', 'cancelled', 'interrupted'].includes(latest.type);
  const active = task.executionMode === 'live' && isActive(task) && !terminal;
  const stale = active && latest !== undefined && now - latest.at >= WAIT_CAUTION_MS;
  return {
    lastEvent: latest ? `마지막 처리 기록: ${historyLine(latest)}` : '마지막 처리 기록: 미기록',
    waiting: active
      ? remote
        ? '다른 창의 기록 · 현재 작업 소유권 및 AI 실행 상태 미확인'
        : task.status === TaskStatus.InProgress
          ? 'AI 응답 대기 · 실제 연산 진행 여부 미확인'
          : '업무 접수·배정 대기 · AI 실행 여부 미확인'
      : '',
    caution: stale ? '30초 이상 새 처리 기록 없음 · 오류나 중단으로 확정할 수 없음' : '',
  };
}

export function historyLine(event: TaskLifecycleEvent): string {
  if (!isValidEvent(event)) return '유효한 처리 기록 없음 · 미기록';
  const time = new Date(event.at).toLocaleString('ko-KR', { hour12: false });
  const name = event.agentId && (getProfile(event.agentId)?.name ?? event.agentId);
  return [time, labels[event.type], name, event.reason].filter(Boolean).join(' · ');
}

export function appendHistory(parent: HTMLElement, task: TaskInfo, open: boolean) {
  if (!task.history?.length) return;
  const details = document.createElement('details');
  details.className = 'task-history';
  details.dataset.taskId = task.id;
  details.open = open;
  const summary = document.createElement('summary');
  summary.textContent = `처리 이력 (${task.history.length})`;
  const list = document.createElement('ol');
  for (const event of task.history) {
    const item = document.createElement('li');
    item.textContent = historyLine(event);
    list.append(item);
  }
  details.append(summary, list);
  parent.append(details);
}
