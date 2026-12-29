import { getProfile } from '../agent/Directory';
import { TaskStatus, type TaskInfo, type TaskLifecycleEvent } from '../types';

export function needsResultCheck(task: TaskInfo): boolean {
  return task.status === TaskStatus.Failed && task.history?.at(-1)?.type === 'interrupted';
}

const labels: Record<TaskLifecycleEvent['type'], string> = {
  registered: '접수', assigned: '담당자 배정', started: '실행 시작', completed: '완료',
  failed: '오류', cancelled: '사용자 취소', interrupted: '실행 결과 확인 필요', retried: '재시도 접수',
};

export function historyLine(event: TaskLifecycleEvent): string {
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
