import { describe, expect, it } from 'vitest';
import { AgentRole, TaskPriority, TaskStatus, type TaskInfo, type TaskLifecycleEvent } from '../types';
import { latestLifecycleEvent, taskLifecycleDisplay, historyLine } from '../ui/TaskHistory';

const task = (changes: Partial<TaskInfo> = {}): TaskInfo => ({
  id: 'test-task', description: '시험 업무', requiredRole: AgentRole.PM,
  targetDesk: { col: 1, row: 1 }, priority: TaskPriority.Normal,
  status: TaskStatus.InProgress, assignedAgentId: null, estimatedDuration: 10, progress: 0,
  parentTaskId: null, createdAt: 1000, executionMode: 'live',
  history: [{ type: 'started', at: 1000 }], ...changes,
});

describe('actual AI lifecycle display', () => {
  it('uses recorded lifecycle time rather than a heartbeat or status timestamp', () => {
    const source = task({ lastPulse: 90_000, startedAt: 89_000 });
    expect(latestLifecycleEvent(source)).toEqual({ type: 'started', at: 1000 });
    const display = taskLifecycleDisplay(source, false, 31_000);
    expect(display.lastEvent).toContain(historyLine({ type: 'started', at: 1000 }));
    expect(display.waiting).toContain('실제 연산 진행 여부 미확인');
    expect(display.caution).toContain('30초 이상');
    expect(display.caution).toContain('확정할 수 없음');
  });

  it('shows caution exactly at 30 seconds, not before', () => {
    expect(taskLifecycleDisplay(task(), false, 30_999).caution).toBe('');
    expect(taskLifecycleDisplay(task(), false, 31_000).caution).not.toBe('');
  });

  it('does not claim present ownership or computation in another window', () => {
    const display = taskLifecycleDisplay(task(), true, 31_000);
    expect(display.waiting).toContain('현재 작업 소유권 및 AI 실행 상태 미확인');
    expect(display.caution).toContain('확정할 수 없음');
  });

  it.each([TaskStatus.Completed, TaskStatus.Failed])('has no waiting or caution for terminal state %s', status => {
    const view = taskLifecycleDisplay(task({ status }), false, 90_000);
    expect(view.waiting).toBe('');
    expect(view.caution).toBe('');
  });

  it('does not invent last event times even with a recent heartbeat', () => {
    for (const history of [undefined, [], [
      { type: 'started', at: NaN },
      { type: 'assigned', at: Infinity },
      { type: 'completed', at: Number.MAX_VALUE },
      { type: 'unknown', at: 90_000 },
      { type: 'started', at: '1234' },
    ] as unknown as TaskLifecycleEvent[]]) {
      const view = taskLifecycleDisplay(task({ history, lastPulse: 90_000 }), false, 100_000);
      expect(view.lastEvent).toBe('마지막 처리 기록: 미기록');
      expect(view.caution).toBe('');
    }
  });

  it('selects the most recent validated event; retry supersedes a prior failure', () => {
    const source = task({ status: TaskStatus.Pending, history: [
      { type: 'failed', at: 1000 }, { type: 'retried', at: 2000 },
      { type: 'assigned', at: NaN }, { type: 'registered', at: 500 },
    ] });
    expect(latestLifecycleEvent(source)).toEqual({ type: 'retried', at: 2000 });
    const view = taskLifecycleDisplay(source, false, 32_000);
    expect(view.lastEvent).toContain('재시도 접수');
    expect(view.waiting).toContain('배정 대기');
    expect(view.caution).toContain('30초 이상');
  });

  it('does not claim a wait after an explicitly recorded terminal event', () => {
    const source = task({ history: [{ type: 'started', at: 1000 }, { type: 'completed', at: 2000 }] });
    const view = taskLifecycleDisplay(source, false, 90_000);
    expect(view.lastEvent).toContain('완료');
    expect(view.waiting).toBe('');
    expect(view.caution).toBe('');
  });

  it('uses the most recently recorded event when timestamps tie', () => {
    const source = task({ status: TaskStatus.Pending, history: [
      { type: 'failed', at: 1000 }, { type: 'retried', at: 1000 },
    ] });
    expect(latestLifecycleEvent(source)?.type).toBe('retried');
    expect(taskLifecycleDisplay(source, false, 31_000).caution).not.toBe('');
  });

  it('does not present a simulated task as a real AI wait', () => {
    const view = taskLifecycleDisplay(task({ executionMode: 'demo' }), false, 90_000);
    expect(view.waiting).toBe('');
    expect(view.caution).toBe('');
  });
});