import { describe, expect, it, vi } from 'vitest';
import { setupAllEventHandlers } from '../core/AppEventHandlers';
import { EventBus } from '../core/EventBus';
import { AgentRole, EventType, TaskInfo, TaskPriority, TaskStatus } from '../types';

function setup(task?: TaskInfo) {
  const bus = new EventBus();
  const agents = { getAgent: vi.fn(() => undefined) };
  const hud = { logError: vi.fn(), logSystem: vi.fn(), logUser: vi.fn(), logGitHub: vi.fn() };
  const sound = { playTaskComplete: vi.fn(), playTaskAssigned: vi.fn() };
  const toast = { error: vi.fn(), success: vi.fn(), info: vi.fn() };
  const chat = { sendSystemMessage: vi.fn(), sendMessage: vi.fn() };
  const particles = { emitSparkle: vi.fn(), emitPuff: vi.fn() };
  const progress = { addProgress: vi.fn(), removeProgress: vi.fn() };
  setupAllEventHandlers(bus, agents as never, hud as never, sound as never,
    toast as never, chat as never, particles as never, progress as never, undefined, () => task);
  return { bus, hud, sound, toast, chat, progress };
}

const task = (changes: Partial<TaskInfo>): TaskInfo => ({
  id: 'task-1', description: '검토 초안', requiredRole: AgentRole.QA,
  targetDesk: { col: 1, row: 1 }, priority: TaskPriority.Normal,
  status: TaskStatus.Completed, assignedAgentId: null, estimatedDuration: 10,
  progress: 1, parentTaskId: null, createdAt: 0, ...changes,
});

describe('task event feedback', () => {
  it('shows system-level failures without requiring an agent to exist', () => {
    const { bus, hud, toast, chat, progress } = setup();
    bus.emit(EventType.TaskFailed, { agentId: 'system', taskId: 'github-wf', reason: '저장소 읽기 실패' });
    expect(hud.logError).toHaveBeenCalledWith('시스템: 저장소 읽기 실패');
    expect(toast.error).toHaveBeenCalledWith('업무 실패', '시스템: 저장소 읽기 실패');
    expect(chat.sendSystemMessage).toHaveBeenCalledWith('업무 실패 · 시스템: 저장소 읽기 실패');
    expect(progress.removeProgress).toHaveBeenCalledWith('github-wf');
  });

  it('does not announce a successful live task when an output is missing', () => {
    const { bus, hud, sound, toast } = setup(task({ executionMode: 'live' }));
    bus.emit(EventType.TaskCompleted, { agentId: 'missing-agent', taskId: 'task-1' });
    expect(hud.logError).toHaveBeenCalledWith('업무 task-1: 완료 신호가 왔지만 결과 본문이 없습니다.');
    expect(hud.logSystem).not.toHaveBeenCalled();
    expect(sound.playTaskComplete).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('labels demo completion explicitly even when no visual agent remains', () => {
    const { bus, hud, progress } = setup(task({ executionMode: 'demo', output: '예시' }));
    bus.emit(EventType.TaskCompleted, { agentId: 'removed-agent', taskId: 'task-1' });
    expect(hud.logSystem).toHaveBeenCalledWith('시뮬레이션 종료: removed-agent', 'info');
    expect(progress.removeProgress).toHaveBeenCalledWith('task-1');
  });

  it('labels an actual received output separately from demo completion', () => {
    const { bus, hud } = setup(task({ executionMode: 'live', output: '검토할 실제 응답' }));
    bus.emit(EventType.TaskCompleted, { agentId: 'worker-1', taskId: 'task-1' });
    expect(hud.logSystem).toHaveBeenCalledWith('AI 응답 수신: worker-1', 'success');
  });
});
