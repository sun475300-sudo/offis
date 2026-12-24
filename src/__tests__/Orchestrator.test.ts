import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Agent } from '../agent/Agent';
import { AgentManager } from '../agent/AgentManager';
import { EventBus } from '../core/EventBus';
import { Orchestrator } from '../core/Orchestrator';
import { DebateManager } from '../debate/DebateManager';
import { GitHubService } from '../services/GitHubService';
import { LLMService } from '../services/LLMService';
import { AgentRole, EventType, GridCell, IPathfinder, ITilemap, LLMResponse, TaskInfo, TaskStatus } from '../types';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

const plan: LLMResponse = {
  tasks: [{ id: 'draft', agent: AgentRole.PM, task: '요구사항 문서 작성', dependencies: [] }],
  reasoning: '기획 초안', confidence: 1,
};

const disposables: Array<() => void> = [];

function setup(timeout = 90_000, roles: AgentRole[] = [AgentRole.PM, AgentRole.QA]) {
  const bus = new EventBus();
  const tilemap = {
    gridToWorld: (cell: GridCell) => ({ x: cell.col * 32, y: cell.row * 32 }),
    findNearestWalkable: (cell: GridCell) => cell,
    isWalkable: () => true,
    setOccupant: vi.fn(),
  } as unknown as ITilemap;
  const pathfinder = {
    findPath: (from: GridCell, to: GridCell) => ({
      found: true, cost: 1, nodesExplored: 1,
      path: from.col === to.col && from.row === to.row ? [from] : [from, to],
    }),
  } as IPathfinder;
  const agents = roles.map((role, i) => new Agent({
    id: `${role}-${i}`, name: role, role, homeDesk: { col: i, row: 0 }, speed: 100, color: 0,
  }, tilemap, pathfinder, bus));
  const manager = {
    getAllAgents: () => agents,
    getAgent: (id: string) => agents.find(a => a.id === id),
    findBestAgentForTask: (task: TaskInfo) => agents.find(a => a.role === task.requiredRole && a.isIdle()) ?? null,
  } as unknown as AgentManager;
  const github = { getPullRequest: vi.fn(), getPRDiff: vi.fn() } as unknown as GitHubService;
  const orchestrator = new Orchestrator(manager, bus, tilemap, github, {} as DebateManager,
    { provider: 'server' }, timeout);
  disposables.push(() => { orchestrator.destroy(); for (const agent of agents) agent.destroy(); });
  return { orchestrator, bus, agents, github, service: orchestrator.getTaskService() };
}

describe('Orchestrator managed draft execution', () => {
  beforeEach(() => {
    vi.spyOn(LLMService.prototype, 'decomposeTasks').mockResolvedValue(plan);
  });

  afterEach(async () => {
    for (const dispose of disposables.splice(0)) dispose();
    await flush();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('does not complete live work from elapsed animation time or a stray completion event', async () => {
    const response = deferred<string>();
    vi.spyOn(LLMService.prototype, 'complete').mockReturnValue(response.promise);
    const { orchestrator, service, agents, bus } = setup();
    const completed = vi.fn();
    bus.on(EventType.TaskCompleted, completed);
    await orchestrator.processCommand('문서를 작성해 주세요');
    await flush();
    const task = service.getAllTasks()[0];
    for (let i = 0; i < 30; i++) agents[0].update(1);
    expect(task.status).toBe(TaskStatus.InProgress);
    expect(task.output).toBeUndefined();
    expect(completed).not.toHaveBeenCalled();
    bus.emit(EventType.TaskCompleted, { taskId: task.id, agentId: agents[0].id });
    expect(task.status).toBe(TaskStatus.InProgress);
    expect(service.markCompleted(task.id)).toBe(false);
  });

  it('stores the actual nonempty output and provider metadata before publishing success', async () => {
    const response = deferred<string>();
    vi.spyOn(LLMService.prototype, 'complete').mockReturnValue(response.promise);
    const { orchestrator, service, bus, agents } = setup();
    const observed: Array<{ status: TaskStatus; output?: string }> = [];
    bus.on(EventType.TaskCompleted, () => {
      const task = service.getAllTasks()[0];
      observed.push({ status: task.status, output: task.output });
    });
    await orchestrator.processCommand('원래 요청');
    vi.spyOn(LLMService.prototype, 'getPublicConfig').mockReturnValue({ provider: 'openai', model: 'test-model', mode: 'live' });
    response.resolve('  # 실제 응답\n문서 본문  ');
    await flush();
    const task = service.getAllTasks()[0];
    expect(task).toMatchObject({ status: TaskStatus.Completed, output: '# 실제 응답\n문서 본문', provider: 'openai', model: 'test-model', executionMode: 'live' });
    expect(task.startedAt).toBeTypeOf('number');
    expect(task.completedAt! >= task.startedAt!).toBe(true);
    expect(observed).toEqual([{ status: TaskStatus.Completed, output: '# 실제 응답\n문서 본문' }]);
    expect(agents[0].getSnapshot().currentTask).toBeNull();
  });

  it.each(['', '   \n '])('rejects an empty artifact (%j)', async output => {
    vi.spyOn(LLMService.prototype, 'complete').mockResolvedValue(output);
    const { orchestrator, service } = setup();
    await orchestrator.processCommand('문서 작성');
    await flush();
    expect(service.getAllTasks()[0]).toMatchObject({ status: TaskStatus.Failed, error: expect.stringContaining('빈 응답') });
    expect(service.getAllTasks()[0].output).toBeUndefined();
  });

  it('records a provider failure without producing a sample artifact or success event', async () => {
    vi.spyOn(LLMService.prototype, 'complete').mockRejectedValue(new Error('공급자 응답 실패'));
    const { orchestrator, service, bus } = setup();
    const completed = vi.fn();
    bus.on(EventType.TaskCompleted, completed);
    await orchestrator.processCommand('문서 작성');
    await flush();
    expect(service.getAllTasks()[0]).toMatchObject({ status: TaskStatus.Failed, error: '공급자 응답 실패' });
    expect(service.getAllTasks()[0].output).toBeUndefined();
    expect(completed).not.toHaveBeenCalled();
  });

  it('cancels promptly and ignores a provider that answers after cancellation', async () => {
    const response = deferred<string>();
    const complete = vi.spyOn(LLMService.prototype, 'complete').mockReturnValue(response.promise);
    const { orchestrator, service } = setup();
    await orchestrator.processCommand('문서 작성');
    await flush();
    const task = service.getAllTasks()[0];
    orchestrator.cancelTask(task.id);
    expect(complete.mock.calls[0][2]?.aborted).toBe(true);
    response.resolve('취소 후 도착한 결과');
    await flush();
    expect(task.status).toBe(TaskStatus.Failed);
    expect(task.error).toContain('취소');
    expect(task.output).toBeUndefined();
  });

  it('times out an unresponsive provider even when it ignores the AbortSignal', async () => {
    vi.useFakeTimers();
    vi.spyOn(LLMService.prototype, 'complete').mockReturnValue(new Promise(() => {}));
    const { orchestrator, service } = setup(50);
    await orchestrator.processCommand('문서 작성');
    await vi.advanceTimersByTimeAsync(51);
    expect(service.getAllTasks()[0]).toMatchObject({ status: TaskStatus.Failed, error: expect.stringContaining('시간이 초과') });
  });

  it('hands the first artifact to the dependent role and waits for it before starting', async () => {
    vi.mocked(LLMService.prototype.decomposeTasks).mockResolvedValue({
      ...plan, tasks: [...plan.tasks, { id: 'review', agent: AgentRole.QA, task: '앞선 문서 검토', dependencies: ['draft'] }],
    });
    const draft = deferred<string>();
    const review = deferred<string>();
    const complete = vi.spyOn(LLMService.prototype, 'complete')
      .mockReturnValueOnce(draft.promise).mockReturnValueOnce(review.promise);
    const { orchestrator, service } = setup();
    await orchestrator.processCommand('기획 후 검토');
    await flush();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(service.getAllTasks()[1].status).toBe(TaskStatus.Pending);
    draft.resolve('선행 산출물: 요구사항 A와 B');
    await flush();
    expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[1][0]).toContain('선행 산출물: 요구사항 A와 B');
    expect(complete.mock.calls[1][1]).toContain('검토 담당');
    review.resolve('검토 초안: B에 완료 기준 필요');
    await flush();
    expect(service.getAllTasks().every(t => t.status === TaskStatus.Completed)).toBe(true);
  });

  it('blocks descendants of a failed dependency instead of generating unsupported results', async () => {
    vi.mocked(LLMService.prototype.decomposeTasks).mockResolvedValue({
      ...plan, tasks: [...plan.tasks, { id: 'review', agent: AgentRole.QA, task: '문서 검토', dependencies: ['draft'] }],
    });
    const complete = vi.spyOn(LLMService.prototype, 'complete').mockRejectedValue(new Error('초안 생성 실패'));
    const { orchestrator, service } = setup();
    await orchestrator.processCommand('기획 후 검토');
    await flush();
    expect(service.getAllTasks().map(t => t.status)).toEqual([TaskStatus.Failed, TaskStatus.Failed]);
    expect(service.getAllTasks()[1].error).toContain('선행 작업');
    expect(complete).toHaveBeenCalledTimes(1);
    expect(() => orchestrator.retryTask(service.getAllTasks()[1].id)).toThrow('선행 작업');
  });

  it('does not duplicate a provider call when dispatch is repeated', async () => {
    const complete = vi.spyOn(LLMService.prototype, 'complete').mockReturnValue(new Promise(() => {}));
    const { orchestrator } = setup();
    await orchestrator.processCommand('문서 작성');
    for (let i = 0; i < 20; i++) orchestrator.dispatchPendingTasks();
    await flush();
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('retries a cancelled task without letting the old response overwrite the new result', async () => {
    const old = deferred<string>();
    const current = deferred<string>();
    vi.spyOn(LLMService.prototype, 'complete').mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
    const { orchestrator, service } = setup();
    await orchestrator.processCommand('문서 작성');
    await flush();
    const task = service.getAllTasks()[0];
    orchestrator.cancelTask(task.id);
    await flush();
    orchestrator.retryTask(task.id);
    await flush();
    old.resolve('오래된 응답');
    await flush();
    expect(task.status).toBe(TaskStatus.InProgress);
    expect(task.output).toBeUndefined();
    current.resolve('새 시도의 산출물');
    await flush();
    expect(task.output).toBe('새 시도의 산출물');
  });

  it('does not reverse successful work after duplicate failure or completion events', async () => {
    vi.spyOn(LLMService.prototype, 'complete').mockResolvedValue('저장된 산출물');
    const { orchestrator, service, bus } = setup();
    await orchestrator.processCommand('문서 작성');
    await flush();
    const task = service.getAllTasks()[0];
    bus.emit(EventType.TaskFailed, { taskId: task.id, reason: '늦은 오류' });
    bus.emit(EventType.TaskCompleted, { taskId: task.id });
    orchestrator.cancelTask(task.id);
    expect(task).toMatchObject({ status: TaskStatus.Completed, output: '저장된 산출물' });
  });

  it('prevents model changes while a plan or managed job is outstanding', async () => {
    const planning = deferred<LLMResponse>();
    vi.mocked(LLMService.prototype.decomposeTasks).mockReturnValue(planning.promise);
    vi.spyOn(LLMService.prototype, 'complete').mockReturnValue(new Promise(() => {}));
    const { orchestrator, service } = setup();
    const creating = orchestrator.processCommand('문서 작성');
    expect(() => orchestrator.configureLLM({ provider: 'mock' })).toThrow('진행 중');
    planning.resolve(plan);
    await creating;
    expect(() => orchestrator.configureLLM({ provider: 'mock' })).toThrow('진행 중');
    orchestrator.cancelTask(service.getAllTasks()[0].id);
    await flush();
    orchestrator.configureLLM({ provider: 'mock' });
    expect(orchestrator.getLLMStatus().mode).toBe('demo');
  });

  it('does not reuse a demo artifact in a live retry after switching modes', async () => {
    vi.mocked(LLMService.prototype.decomposeTasks).mockResolvedValue({
      ...plan, tasks: [...plan.tasks, { id: 'review', agent: AgentRole.QA, task: '문서 검토', dependencies: ['draft'] }],
    });
    const complete = vi.spyOn(LLMService.prototype, 'complete')
      .mockResolvedValueOnce('[체험] 예시 초안').mockRejectedValueOnce(new Error('검토 실패'));
    const { orchestrator, service } = setup();
    orchestrator.configureLLM({ provider: 'mock' });
    await orchestrator.processCommand('문서 작성 후 검토');
    await flush();
    const review = service.getAllTasks()[1];
    expect(review.status).toBe(TaskStatus.Failed);
    orchestrator.configureLLM({ provider: 'server' });
    expect(() => orchestrator.retryTask(review.id)).toThrow('실행 모드를 바꾼');
    expect(review.executionMode).toBe('demo');
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it.each<{ tasks: LLMResponse['tasks'] }>([
    { tasks: [] },
    { tasks: Array.from({ length: 9 }, (_, i) => ({ id: `s-${i}`, task: '문서 작성', agent: AgentRole.PM })) },
    { tasks: [{ id: 'a', agent: AgentRole.PM, task: '잘못된 의존성', dependencies: ['later'] }] },
    { tasks: [{ id: 'same', agent: AgentRole.PM, task: '첫 작업' }, { id: 'same', agent: AgentRole.QA, task: '둘째 작업' }] },
  ])('rejects an invalid plan before inserting any tasks (%j)', async ({ tasks }) => {
    vi.mocked(LLMService.prototype.decomposeTasks).mockResolvedValue({ ...plan, tasks });
    const complete = vi.spyOn(LLMService.prototype, 'complete');
    const { orchestrator, service } = setup();
    await expect(orchestrator.processCommand('계획 생성')).rejects.toThrow();
    expect(service.getAllTasks()).toEqual([]);
    expect(complete).not.toHaveBeenCalled();
  });

  it('does not start a code review when the GitHub diff could not be fetched', async () => {
    const { orchestrator, github, service } = setup();
    vi.mocked(github.getPullRequest).mockResolvedValue({
      number: 1, title: '수정 사항', body: '검토 요청', author: 'author', state: 'open',
      createdAt: '', headBranch: 'feature', baseBranch: 'main', changedFiles: 1, additions: 1, deletions: 0,
    });
    vi.mocked(github.getPRDiff).mockResolvedValue('');
    await expect(orchestrator.handleGitHubWorkflow('owner', 'repo', 1)).rejects.toThrow('PR 변경 내용');
    expect(service.getAllTasks()).toEqual([]);
    expect(LLMService.prototype.decomposeTasks).not.toHaveBeenCalled();
  });

  it('fails a plan with no matching employee instead of keeping it pending forever', async () => {
    const complete = vi.spyOn(LLMService.prototype, 'complete');
    const { orchestrator, service } = setup(90_000, [AgentRole.QA]);
    await orchestrator.processCommand('문서 작성');
    await flush();
    expect(service.getAllTasks()[0].error).toContain('직원이 없습니다');
    expect(complete).not.toHaveBeenCalled();
  });

  it('preserves timer completion for explicit legacy simulation tasks', () => {
    const { orchestrator, service, agents } = setup();
    const [task] = service.createTasksFromDecomposition([{ agent: AgentRole.PM, task: '이동 시뮬레이션' }]);
    task.targetDesk = agents[0].homeDesk;
    task.estimatedDuration = 1;
    orchestrator.dispatchPendingTasks();
    agents[0].update(0);
    agents[0].update(2);
    agents[0].update(0);
    expect(task.status).toBe(TaskStatus.Completed);
    expect(task.output).toBeUndefined();
    expect(task.managedExecution).toBeUndefined();
  });

  it('marks explicit demo-generated output as demo, separate from live work', async () => {
    vi.spyOn(LLMService.prototype, 'complete').mockResolvedValue('[체험] 샘플 산출물');
    const { orchestrator, service } = setup();
    orchestrator.configureLLM({ provider: 'mock' });
    await orchestrator.processCommand('샘플 문서');
    await flush();
    expect(service.getAllTasks()[0]).toMatchObject({ executionMode: 'demo', provider: 'mock', output: '[체험] 샘플 산출물', status: TaskStatus.Completed });
  });
});
