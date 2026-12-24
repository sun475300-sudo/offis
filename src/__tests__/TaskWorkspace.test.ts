import { describe, expect, it } from 'vitest';
import { AgentRole, TaskInfo, TaskPriority, TaskStatus } from '../types';
import { getTaskMetrics, taskExportRecord, taskMarkdown } from '../ui/TaskWorkspace';

const task = (changes: Partial<TaskInfo> = {}): TaskInfo => ({
  id: 'task-1', description: '기능 명세 초안', requiredRole: AgentRole.PM,
  targetDesk: { col: 2, row: 2 }, priority: TaskPriority.Normal,
  status: TaskStatus.Pending, assignedAgentId: null, estimatedDuration: 10,
  progress: 0, parentTaskId: null, createdAt: 1000, ...changes,
});

describe('actual task metrics', () => {
  it('shows unmeasured values before any actual result, including completed demos', () => {
    for (const tasks of [[], [task({ executionMode: 'demo', status: TaskStatus.Completed, output: '예시 결과', startedAt: 1, completedAt: 2 })]]) {
      const metrics = getTaskMetrics(tasks);
      expect(metrics.total).toBe(0);
      expect(metrics.completed).toBe(0);
      expect(metrics.successRate).toBe('미측정');
      expect(metrics.averageTime).toBe('미측정');
    }
  });

  it('counts live successful outputs and failures while excluding demos and queued work from the rate', () => {
    const metrics = getTaskMetrics([
      task({ executionMode: 'live', status: TaskStatus.Completed, output: '실제 응답', startedAt: 1000, completedAt: 3500 }),
      task({ id: 'failed', executionMode: 'live', status: TaskStatus.Failed, error: 'HTTP 401' }),
      task({ id: 'queued', executionMode: 'live', status: TaskStatus.Pending }),
      task({ id: 'demo', executionMode: 'demo', status: TaskStatus.Completed, output: '예시' }),
    ]);
    expect(metrics).toEqual({ total: 3, completed: 1, failed: 1, demo: 1, successRate: '50%', averageTime: '2.5초' });
  });

  it('never treats a completed flag without a nonempty output as an actual result', () => {
    const metrics = getTaskMetrics([
      task({ executionMode: 'live', status: TaskStatus.Completed }),
      task({ executionMode: 'live', status: TaskStatus.Completed, output: ' \n ' }),
    ]);
    expect(metrics.completed).toBe(0);
    expect(metrics.successRate).toBe('미측정');
  });

  it('excludes invalid or missing timing from response duration', () => {
    const metrics = getTaskMetrics([
      task({ executionMode: 'live', status: TaskStatus.Completed, output: '응답', startedAt: 1000, completedAt: 500 }),
      task({ executionMode: 'live', status: TaskStatus.Completed, output: '응답', startedAt: NaN, completedAt: 500 }),
      task({ executionMode: 'live', status: TaskStatus.Completed, output: '응답' }),
    ]);
    expect(metrics.completed).toBe(3);
    expect(metrics.averageTime).toBe('미측정');
  });
});

describe('task exports', () => {
  it('uses an explicit field allowlist and excludes runtime secrets', () => {
    const source = Object.assign(task({ executionMode: 'live', output: '완성된 초안', provider: 'example-provider', model: 'example-model' }), {
      apiKey: 'test-secret-that-must-not-export',
      config: { Authorization: 'test-hidden-credential' },
      controller: { secret: 'internal-runtime-object' },
    });
    const record = taskExportRecord(source);
    const json = JSON.stringify(record);
    expect(record.output).toBe('완성된 초안');
    expect(record.provider).toBe('example-provider');
    expect(json).not.toContain('test-secret');
    expect(json).not.toContain('Authorization');
    expect(json).not.toContain('internal-runtime');
    expect(json).not.toContain('targetDesk');
  });

  it('labels legacy/demo records explicitly and includes errors without inventing output', () => {
    const source = task({ status: TaskStatus.Failed, error: '사용자가 작업을 취소했습니다.' });
    expect(taskExportRecord(source).executionMode).toBe('demo');
    const markdown = taskMarkdown(source);
    expect(markdown).toContain('시뮬레이션 (실제 AI 호출 없음)');
    expect(markdown).toContain('생성된 결과 없음');
    expect(markdown).toContain('사용자가 작업을 취소했습니다.');
  });

  it('preserves multiline output and request text without reading arbitrary object properties', () => {
    const source = task({ executionMode: 'live', status: TaskStatus.Completed,
      requestPrompt: '사용자 요청\n두 번째 줄', output: '# 결과\n<script>example()</script>\n검토할 초안',
      dependencyTaskIds: ['previous-step'], startedAt: 1000, completedAt: 2500,
    });
    const exported = taskExportRecord(source);
    expect(exported.output).toBe(source.output);
    expect(taskMarkdown(source)).toContain(source.requestPrompt);
    expect(taskMarkdown(source)).toContain(source.output);
    exported.dependencyTaskIds.push('new-id');
    expect(source.dependencyTaskIds).toEqual(['previous-step']);
  });

  it('handles invalid timestamps without crashing a download', () => {
    const exported = taskExportRecord(task({ createdAt: Infinity, startedAt: Number.MAX_VALUE, completedAt: NaN }));
    expect(exported.createdAt).toBeNull();
    expect(exported.startedAt).toBeNull();
    expect(exported.completedAt).toBeNull();
  });
});
