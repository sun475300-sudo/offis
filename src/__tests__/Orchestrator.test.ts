import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INITIAL_AGENTS, REVIEW_AGENTS } from '../agent/AgentData';
import { AgentManager } from '../agent/AgentManager';
import { directory, getProfile } from '../agent/Directory';
import { EventBus } from '../core/EventBus';
import { Orchestrator } from '../core/Orchestrator';
import { DebateManager } from '../debate/DebateManager';
import { GitHubService } from '../services/GitHubService';
import { LLMService } from '../services/LLMService';
import { Pathfinder } from '../spatial/Pathfinder';
import { Tilemap } from '../spatial/Tilemap';
import { AgentRole, AgentState, EventType, GridCell, IPathfinder, ITilemap, LLMResponse, TaskStatus } from '../types';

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
  const manager = new AgentManager(tilemap, pathfinder, bus);
  const agents = roles.map((role, i) => manager.addAgent({
    id: `${role}-${i}`, name: role, role, homeDesk: { col: i, row: 0 }, speed: 100, color: 0,
  }));
  const github = { getPullRequest: vi.fn(), getPRDiff: vi.fn() } as unknown as GitHubService;
  const orchestrator = new Orchestrator(manager, bus, tilemap, github, {} as DebateManager,
    { provider: 'server' }, timeout);
  disposables.push(() => { orchestrator.destroy(); for (const agent of manager.getAllAgents()) agent.destroy(); });
  return { orchestrator, bus, agents, manager, pathfinder, github, service: orchestrator.getTaskService() };
}

function setupOffice() {
  const bus = new EventBus();
  const tilemap = new Tilemap(60, 40);
  const manager = new AgentManager(tilemap, new Pathfinder(tilemap), bus);
  for (const config of [...INITIAL_AGENTS, ...REVIEW_AGENTS]) manager.addAgent(config);
  const orchestrator = new Orchestrator(manager, bus, tilemap, {} as GitHubService, {} as DebateManager, { provider: 'server' });
  disposables.push(() => { orchestrator.destroy(); for (const agent of manager.getAllAgents()) agent.destroy(); });
  return { orchestrator, manager, service: orchestrator.getTaskService() };
}

function withSunwoo() {
  const fixture = setup();
  const profile = getProfile('sunwoo')!;
  const sunwoo = fixture.manager.addAgent({ ...profile, homeDesk: { col: 40, row: 0 }, speed: 100 });
  return { ...fixture, profile, sunwoo };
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

  describe('whole team projects', () => {
    const one = JSON.stringify({ brief: '자료 정리', steps: [{ agentId: 'research', task: '근거 비교', after: [] }] });
    const parallel = JSON.stringify({
      brief: '사이트 작성', steps: [
        { agentId: 'ds-1', task: '색상 설계', after: [] },
        { agentId: 'ds-3', task: '소개 문구', after: [] },
        { agentId: 'fe-1', task: '홈페이지 구현', after: [1, 2] },
      ],
    });

    it('registers synchronously, hands off only declared inputs and integrates the review exactly once', async () => {
      const { orchestrator, service } = setupOffice();
      const design = deferred<string>();
      const call = vi.spyOn(LLMService.prototype, 'complete')
        .mockResolvedValueOnce(parallel).mockReturnValueOnce(design.promise)
        .mockResolvedValueOnce('직원 문구').mockResolvedValueOnce('사이트 본문')
        .mockResolvedValueOnce('검토 의견').mockResolvedValueOnce('통합 결과');
      const id = orchestrator.processProject('가게 소개 웹사이트');
      expect(service.getTask(id)).toMatchObject({
        requestedAgentId: 'sunwoo', status: TaskStatus.InProgress, project: { id, phase: 'plan' },
      });
      await flush();
      expect(call).toHaveBeenCalledTimes(3);
      expect(call.mock.calls[0][1]).toContain('선우');
      expect(call.mock.calls[1][0]).toContain('색상 설계');
      expect(call.mock.calls[2][0]).not.toContain('직원 문구');
      const tasks = service.getAllTasks();
      expect(tasks.map(t => t.requestedAgentId)).toEqual(['sunwoo', 'ds-1', 'ds-3', 'fe-1', 'qa-3', 'pm-1']);
      expect(tasks[3].dependencyTaskIds).toEqual(tasks.slice(0, 3).map(t => t.id));
      expect(tasks[3].status).toBe(TaskStatus.Pending);
      design.resolve('디자인 원고');
      await flush();
      await flush();
      expect(call).toHaveBeenCalledTimes(6);
      for (const input of ['직원 문구', '디자인 원고']) expect(call.mock.calls[3][0]).toContain(input);
      expect(call.mock.calls[4][0]).toContain('사이트 본문');
      for (const input of ['가게 소개 웹사이트', '사이트 본문', '검토 의견']) expect(call.mock.calls[5][0]).toContain(input);
      expect(tasks.at(-1)?.output).toBe('통합 결과');
      expect(tasks.every(t => t.project?.id === id && t.status === TaskStatus.Completed)).toBe(true);
    });

    it('rejects invalid plans as one retryable task and never starts unvalidated assignments', async () => {
      const { orchestrator, service } = setupOffice();
      const call = vi.spyOn(LLMService.prototype, 'complete').mockResolvedValueOnce(
        JSON.stringify({ brief: 'bad', steps: [{ agentId: 'other', task: '미등록', after: [] }] })
      ).mockResolvedValueOnce(one).mockResolvedValue('복구');
      const id = orchestrator.processProject('자료 보고서');
      await flush();
      expect(service.getAllTasks()).toHaveLength(1);
      expect(service.getTask(id)?.status).toBe(TaskStatus.Failed);
      orchestrator.retryProject(id);
      orchestrator.retryProject(id);
      await flush();
      await flush();
      expect(call).toHaveBeenCalledTimes(5);
      expect(service.getAllTasks().map(t => t.project?.phase)).toEqual(['plan', 'work', 'review', 'final']);
      expect(service.getAllTasks().at(-1)?.output).toBe('복구');
    });

    it('keeps completed branches while one failed branch, review and integration resume together', async () => {
      const { orchestrator, service } = setupOffice();
      const call = vi.spyOn(LLMService.prototype, 'complete').mockResolvedValueOnce(parallel)
        .mockRejectedValueOnce(new Error('503')).mockResolvedValueOnce('보존할 문안').mockResolvedValue('복구');
      const id = orchestrator.processProject('동네 가게 웹사이트');
      await flush();
      await flush();
      const before = service.getAllTasks();
      expect(call).toHaveBeenCalledTimes(3);
      expect(before[1].error).toContain('503');
      expect(before[2].output).toBe('보존할 문안');
      expect(before.at(-1)?.status).toBe(TaskStatus.Failed);
      orchestrator.configureLLM({ provider: 'mock' });
      expect(() => orchestrator.retryProject(id)).toThrow('실행 모드');
      orchestrator.configureLLM({ provider: 'server' });
      orchestrator.retryProject(id);
      await flush();
      await flush();
      expect(call).toHaveBeenCalledTimes(7);
      expect(call.mock.calls[4][0]).toContain('보존할 문안');
      expect(service.getAllTasks().map(t => t.id)).toEqual(before.map(t => t.id));
      expect(before.every(t => t.status === TaskStatus.Completed)).toBe(true);
    });

    it('cancels the entire graph and ignores late answers even after an immediate retry', async () => {
      const { orchestrator, service } = setupOffice();
      const late = deferred<string>();
      const call = vi.spyOn(LLMService.prototype, 'complete').mockResolvedValueOnce(one)
        .mockReturnValueOnce(late.promise).mockResolvedValue('새 결과');
      const id = orchestrator.processProject('보고서');
      await flush();
      orchestrator.cancelProject(id);
      expect(service.getAllTasks().slice(1).every(t => t.history?.at(-1)?.type === 'cancelled')).toBe(true);
      orchestrator.retryProject(id);
      late.resolve('늦은 응답');
      await flush();
      await flush();
      expect(call).toHaveBeenCalledTimes(5);
      expect(service.getAllTasks().slice(1).every(t => t.output === '새 결과')).toBe(true);
    });

    it('never fans out a cancelled planning call, even when the provider ignores cancellation', async () => {
      const { orchestrator, service } = setupOffice();
      const pending = deferred<string>();
      const call = vi.spyOn(LLMService.prototype, 'complete').mockReturnValueOnce(pending.promise);
      const id = orchestrator.processProject('앱');
      await flush();
      orchestrator.cancelProject(id);
      pending.resolve(parallel);
      await flush();
      expect(call).toHaveBeenCalledTimes(1);
      expect(service.getAllTasks()).toHaveLength(1);
      expect(service.getTask(id)?.status).toBe(TaskStatus.Failed);
    });

    it('keeps concurrent projects separate and passes only an explicitly selected final into revisions', async () => {
      const { orchestrator, service } = setupOffice();
      const goals = ['첫 번째 독립 목표', '두 번째 독립 목표'];
      const call = vi.spyOn(LLMService.prototype, 'complete').mockImplementation(async (prompt, system) => {
        if (system?.includes('JSON 객체')) return one;
        if (prompt.includes('수정 요청')) return '수정본';
        return prompt.includes(goals[0]) ? '결과 A' : '결과 B';
      });
      const a = orchestrator.processProject(goals[0]);
      const b = orchestrator.processProject(goals[1]);
      expect(a).not.toBe(b);
      expect(() => orchestrator.processProject('너무 이른 수정', a)).toThrow('완료된');
      for (let i = 0; i < 4; i++) await flush();
      expect(call).toHaveBeenCalledTimes(8);
      for (const [prompt] of call.mock.calls) {
        expect(prompt.includes(goals[0]) !== prompt.includes(goals[1])).toBe(true);
        expect(prompt).not.toContain(prompt.includes(goals[0]) ? '결과 B' : '결과 A');
      }
      const next = orchestrator.processProject('수정 요청', a);
      await flush();
      await flush();
      expect(call).toHaveBeenCalledTimes(12);
      for (const [prompt] of call.mock.calls.slice(8)) {
        expect(prompt).toContain('결과 A');
        expect(prompt).not.toContain('결과 B');
      }
      expect(service.getTask(next)?.project?.sourceId).toBe(a);
      orchestrator.configureLLM({ provider: 'mock' });
      expect(() => orchestrator.processProject('모드 변경', a)).toThrow('같은 실행 모드');
    });

    it('shares only the selected direct request and its result with the team, including after a hold', async () => {
      const { orchestrator, service } = setupOffice();
      const call = vi.spyOn(LLMService.prototype, 'complete')
        .mockResolvedValueOnce('공유할 원고').mockResolvedValueOnce('공유 금지 정보')
        .mockResolvedValueOnce(one).mockResolvedValueOnce('분석').mockResolvedValueOnce('검토').mockResolvedValueOnce('통합본');
      await orchestrator.processCommand('보고서 자료', 'sunwoo');
      await flush();
      await orchestrator.processCommand('개인 일정', 'sunwoo');
      await flush();
      const [original] = service.getAllTasks();
      const held = { id: 'team', prompt: '종합 보고서', mode: 'live' as const, sourceId: original.id, createdAt: Date.now() };
      expect(() => orchestrator.processHeld({ ...held, sourceId: 'gone' }, vi.fn())).toThrow('완료된');
      expect(() => orchestrator.processHeld({ ...held, mode: 'demo' }, vi.fn())).toThrow('실행 모드');
      expect(call).toHaveBeenCalledTimes(2);
      const persist = vi.fn();
      orchestrator.processHeld(held, persist);
      expect(persist).toHaveBeenCalledTimes(1);
      expect(service.getTask('task-held-team')).toMatchObject({
        status: TaskStatus.InProgress, dependencyTaskIds: [original.id], project: { sourceId: original.id },
      });
      expect(() => orchestrator.processHeld(held, persist)).toThrow('중복');
      await flush();
      await flush();
      expect(call).toHaveBeenCalledTimes(6);
      for (const [prompt] of call.mock.calls.slice(2)) {
        expect(prompt).toContain('보고서 자료');
        expect(prompt).toContain('공유할 원고');
        expect(prompt).not.toMatch(/개인 일정|공유 금지 정보/);
      }
      expect(service.getAllTasks().at(-1)?.output).toBe('통합본');
    });

    it('makes no model call if saving the initial receipt fails', async () => {
      const { orchestrator, service } = setupOffice();
      const call = vi.spyOn(LLMService.prototype, 'complete').mockResolvedValue('결과');
      const held = { id: 'direct', prompt: '내일 안건', mode: 'live' as const, agentId: 'sunwoo', createdAt: Date.now() };
      const fail = () => { throw new Error('quota'); };
      expect(() => orchestrator.processHeld(held, fail)).toThrow('quota');
      expect(() => orchestrator.processHeld({ ...held, agentId: undefined }, fail)).toThrow('quota');
      await flush();
      expect(call).not.toHaveBeenCalled();
      expect(service.getAllTasks()).toHaveLength(0);
      orchestrator.processHeld(held, task => {
        expect(task.status).toBe(TaskStatus.Pending);
        expect(call).not.toHaveBeenCalled();
      });
      await flush();
      expect(service.getAllTasks()).toHaveLength(1);
      expect(call).toHaveBeenCalledTimes(1);
    });

    it('carries the first simulation goal into later revisions without mixing live data', async () => {
      const { orchestrator, service } = setupOffice();
      orchestrator.configureLLM({ provider: 'mock' });
      const first = orchestrator.processProject('책방 웹사이트 만들어 줘.');
      await flush();
      await flush();
      const second = orchestrator.processProject('운영시간 09:00-18:00 추가', first);
      await flush();
      await flush();
      const third = orchestrator.processProject('시간을 10:00-20:00으로 수정', second);
      await flush();
      await flush();
      const latest = service.getAllTasks().filter(t => t.project?.id === third).at(-1);
      expect(latest?.output).toContain('<b>운영 시간</b><p>10:00-20:00</p>');
      expect(latest?.output).toContain('이달의 독서 모임');
      expect(latest?.project?.sourceId).toBe(second);
    });

    it('renders an inert offline template with escaped data, with no provider call', async () => {
      const { orchestrator, service } = setupOffice();
      const call = vi.spyOn(LLMService.prototype, 'complete');
      orchestrator.configureLLM({ provider: 'mock' });
      orchestrator.processProject('책방 웹사이트 만들기 <script>bad()</script>');
      await flush();
      await flush();
      const tasks = service.getAllTasks();
      expect(tasks).toHaveLength(6);
      expect(tasks.every(t => t.status === TaskStatus.Completed)).toBe(true);
      const output = tasks.at(-1)!.output!;
      expect(output).toContain('[시뮬레이션]');
      const html = output.split('<!doctype html>')[1];
      expect(html).toContain('&lt;script&gt;bad()&lt;/script&gt;');
      expect(html).not.toContain('<script>');
      expect(html).toContain("default-src 'none'");
      expect(call).not.toHaveBeenCalled();
      expect(LLMService.prototype.decomposeTasks).not.toHaveBeenCalled();
    });
  });

  it.each(directory)('delivers immediately to $name ($id) with the selected profile and one call', async profile => {
    const { orchestrator, manager, service } = setupOffice();
    const response = deferred<string>();
    const complete = vi.spyOn(LLMService.prototype, 'complete').mockReturnValue(response.promise);
    const request = `이번 요청을 처리해 주세요.\n${profile.example}`;
    await orchestrator.processCommand(request, profile.id);
    expect(service.getAllTasks()).toHaveLength(1);
    const [task] = service.getAllTasks();
    expect(task).toMatchObject({
      requestedAgentId: profile.id, assignedAgentId: profile.id, requiredRole: profile.role,
      status: TaskStatus.InProgress, executionMode: 'live', requestPrompt: request,
    });
    expect(manager.getAgent(profile.id)?.getSnapshot().currentTask).toBe(task);
    expect(LLMService.prototype.decomposeTasks).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledTimes(1);
    const [prompt, system] = complete.mock.calls[0];
    expect(prompt.split(request)).toHaveLength(2);
    expect(system).toContain(profile.name);
    expect(system).toContain(profile.title);
    expect(system).toContain(profile.brief);
    response.resolve('전달 완료');
    await flush();
    expect(task).toMatchObject({ status: TaskStatus.Completed, output: '전달 완료' });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('queues for the same employee and resumes before the return animation finishes', async () => {
    const { orchestrator, service, profile, sunwoo } = withSunwoo();
    const first = deferred<string>();
    const complete = vi.spyOn(LLMService.prototype, 'complete').mockReturnValueOnce(first.promise).mockResolvedValue('일정 초안');
    await orchestrator.processCommand('먼저 할 일', profile.id);
    sunwoo.update(1);
    const request = '일정을 정리해 주세요.\n' + '회의 자료 '.repeat(40) + '마지막 요청';
    await orchestrator.processCommand(request, profile.id);
    await flush();
    expect(LLMService.prototype.decomposeTasks).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledTimes(1);
    const [running, task] = service.getAllTasks();
    expect(sunwoo.getSnapshot().currentTask).toBe(running);
    expect(task).toMatchObject({ requestedAgentId: 'sunwoo', assignedAgentId: null, status: TaskStatus.Pending });
    expect(task.description).toMatch(/^일정을 정리해 주세요.*…$/);
    first.resolve('첫 답변');
    await flush();
    expect(running.output).toBe('첫 답변');
    expect(task).toMatchObject({ assignedAgentId: 'sunwoo', status: TaskStatus.Completed, output: '일정 초안' });
    expect(complete).toHaveBeenCalledTimes(2);
    const [prompt, instructions] = complete.mock.calls[1];
    expect(prompt).toContain(request);
    expect(instructions).toContain(profile.name);
    expect(instructions).toContain(profile.brief);
  });

  it('starts different employees in parallel, then starts the next queued request when a slot opens', async () => {
    const { orchestrator, service } = setupOffice();
    const first = deferred<string>();
    const rest = deferred<string>();
    const complete = vi.spyOn(LLMService.prototype, 'complete').mockReturnValueOnce(first.promise).mockReturnValue(rest.promise);
    for (const { id } of directory.slice(0, 4)) await orchestrator.processCommand(`${id} 업무`, id);
    expect(complete).toHaveBeenCalledTimes(3);
    const fourth = service.getAllTasks()[3];
    expect(fourth.status).toBe(TaskStatus.Pending);
    first.resolve('첫 답변');
    await flush();
    expect(fourth.status).toBe(TaskStatus.InProgress);
    expect(complete).toHaveBeenCalledTimes(4);
    rest.resolve('완료');
    await flush();
    expect(service.getAllTasks().every(task => task.status === TaskStatus.Completed)).toBe(true);
  });

  it('counts an in-flight chat request toward the gateway limit and resumes as soon as it ends', async () => {
    const { orchestrator, service } = setupOffice();
    const chat = deferred<string>();
    const jobs = deferred<string>();
    const complete = vi.spyOn(LLMService.prototype, 'complete').mockReturnValueOnce(chat.promise).mockReturnValue(jobs.promise);
    const reply = orchestrator.completeChat('질문', '기획', new AbortController().signal);
    for (const { id } of directory.slice(0, 3)) await orchestrator.processCommand('직접 업무', id);
    const third = service.getAllTasks()[2];
    expect(third.status).toBe(TaskStatus.Pending);
    expect(complete).toHaveBeenCalledTimes(3);
    chat.resolve('채팅 답변');
    await reply;
    await flush();
    expect(third.status).toBe(TaskStatus.InProgress);
    expect(complete).toHaveBeenCalledTimes(4);
    jobs.resolve('완료');
    await flush();
  });

  it('queues plans and chat behind three active assignments and skips aborted waiters', async () => {
    const { orchestrator } = setupOffice();
    const slots = [deferred<string>(), deferred<string>(), deferred<string>()];
    const complete = vi.spyOn(LLMService.prototype, 'complete');
    for (const slot of slots) complete.mockReturnValueOnce(slot.promise);
    complete.mockResolvedValue('정상 답변');
    const planning = deferred<LLMResponse>();
    vi.mocked(LLMService.prototype.decomposeTasks).mockReturnValue(planning.promise);
    for (const { id } of directory.slice(0, 3)) await orchestrator.processCommand('먼저 실행', id);
    const planned = orchestrator.processCommand('자동 업무');
    const stop = new AbortController();
    const cancelled = orchestrator.completeChat('취소한 채팅', '답변', stop.signal);
    const replied = orchestrator.completeChat('정상 채팅', '답변', new AbortController().signal);
    stop.abort();
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    expect(LLMService.prototype.decomposeTasks).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledTimes(3);
    slots[0].resolve('첫 답변');
    await flush();
    expect(LLMService.prototype.decomposeTasks).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledTimes(3);
    slots[1].resolve('다음 답변');
    await expect(replied).resolves.toBe('정상 답변');
    expect(complete.mock.calls[3][0]).toBe('정상 채팅');
    slots[2].resolve('마지막 답변');
    planning.resolve(plan);
    await planned;
    await flush();
    expect(complete).toHaveBeenCalledTimes(5);
  });

  it('does not double-dispatch a cancelled request retried before its first call settles', async () => {
    const { orchestrator, service } = withSunwoo();
    const old = deferred<string>();
    const complete = vi.spyOn(LLMService.prototype, 'complete').mockReturnValueOnce(old.promise).mockResolvedValue('재시도 답변');
    await orchestrator.processCommand('회의 준비', 'sunwoo');
    const [task] = service.getAllTasks();
    orchestrator.cancelTask(task.id);
    orchestrator.cancelTask(task.id);
    orchestrator.retryTask(task.id);
    orchestrator.retryTask(task.id);
    old.resolve('무시할 답변');
    await flush();
    expect(complete).toHaveBeenCalledTimes(2);
    expect(task.output).toBe('재시도 답변');
    expect(task.history?.map(entry => entry.type)).toEqual([
      'registered', 'assigned', 'started', 'cancelled', 'retried', 'assigned', 'started', 'completed',
    ]);
    expect(task.history?.every(entry => entry.agentId === 'sunwoo' && Number.isFinite(entry.at))).toBe(true);
    expect(task.history?.[3].reason).toContain('취소');
  });

  it('does not reserve a sprite or call a provider if assignment is cancelled by a status listener', async () => {
    const { orchestrator, service, sunwoo, bus } = withSunwoo();
    const complete = vi.spyOn(LLMService.prototype, 'complete').mockResolvedValue('답변');
    bus.on<{ taskId: string }>(EventType.TaskUpdated, event => {
      const task = service.getTask(event.payload.taskId);
      if (task?.status === TaskStatus.Assigned) orchestrator.cancelTask(task.id);
    });
    await orchestrator.processCommand('회의 준비', 'sunwoo');
    await flush();
    expect(sunwoo.getSnapshot().currentTask).toBeNull();
    expect(complete).not.toHaveBeenCalled();
    expect(service.getAllTasks()[0].history?.map(event => event.type)).toEqual(['registered', 'assigned', 'cancelled']);
  });

  it('allows direct assignments alongside an automatic plan while keeping automatic steps serial', async () => {
    const { orchestrator, service } = withSunwoo();
    vi.mocked(LLMService.prototype.decomposeTasks).mockResolvedValue({
      ...plan, tasks: [...plan.tasks, { id: 'other', agent: AgentRole.QA, task: '검토', dependencies: [] }],
    });
    const first = deferred<string>();
    const complete = vi.spyOn(LLMService.prototype, 'complete').mockReturnValueOnce(first.promise).mockResolvedValue('완료');
    await orchestrator.processCommand('자동 업무');
    await orchestrator.processCommand('직접 업무', 'sunwoo');
    await flush();
    const [planning, review, direct] = service.getAllTasks();
    expect(planning.status).toBe(TaskStatus.InProgress);
    expect(review.status).toBe(TaskStatus.Pending);
    expect(direct.status).toBe(TaskStatus.Completed);
    expect(complete).toHaveBeenCalledTimes(2);
    first.resolve('계획');
    await flush();
    expect(review.status).toBe(TaskStatus.Completed);
  });

  it('answers in place when no path to the desk exists', async () => {
    const { orchestrator, service, pathfinder, bus, sunwoo } = withSunwoo();
    vi.spyOn(pathfinder, 'findPath').mockReturnValue({ found: false, path: [], cost: 0, nodesExplored: 0 });
    vi.spyOn(LLMService.prototype, 'complete').mockResolvedValue('답변');
    const failed = vi.fn();
    bus.on(EventType.TaskFailed, failed);
    await orchestrator.processCommand('직접 업무', 'sunwoo');
    expect(sunwoo.getState()).toBe(AgentState.Working);
    await flush();
    expect(failed).not.toHaveBeenCalled();
    expect(service.getAllTasks()[0]).toMatchObject({ status: TaskStatus.Completed, output: '답변' });
    expect(sunwoo.isIdle()).toBe(true);
  });

  it('keeps the same named employee on retry without asking a closer teammate', async () => {
    const { orchestrator, service } = withSunwoo();
    vi.spyOn(LLMService.prototype, 'complete').mockRejectedValueOnce(new Error('오류')).mockResolvedValue('답변');
    await orchestrator.processCommand('회의 준비', 'sunwoo');
    await flush();
    const [task] = service.getAllTasks();
    expect(task.status).toBe(TaskStatus.Failed);
    orchestrator.retryTask(task.id);
    await flush();
    expect(task).toMatchObject({ assignedAgentId: 'sunwoo', requestedAgentId: 'sunwoo', output: '답변' });
  });

  it('rejects unknown or absent directory employees without falling back to automatic planning', async () => {
    const { orchestrator, service } = setup();
    for (const id of ['missing', 'sunwoo', '']) {
      await expect(orchestrator.processCommand('회의 준비', id)).rejects.toThrow('직원');
    }
    expect(service.getAllTasks()).toHaveLength(0);
    expect(LLMService.prototype.decomposeTasks).not.toHaveBeenCalled();
  });

  it('identifies the specialist in demo output without an AI call', async () => {
    const { orchestrator, service, profile } = withSunwoo();
    orchestrator.configureLLM({ provider: 'mock' });
    await orchestrator.processCommand('회의 준비', profile.id);
    await flush();
    const [task] = service.getAllTasks();
    expect(task.output).toContain('[체험]');
    expect(task.output).toContain(profile.name);
    expect(task.output).toContain(profile.deliverable);
    expect(task.output).toContain(profile.review);
    expect(task.output).not.toContain(profile.brief);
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
    expect(service.getAllTasks()[0].history?.at(-1)).toMatchObject({ type: 'failed', reason: '공급자 응답 실패' });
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
