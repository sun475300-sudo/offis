import { AgentState, EventType, GameEvent, IEventBus, ITilemap, TaskInfo, TaskStatus } from '../types';
import { AgentManager } from '../agent/AgentManager';
import { getProfile } from '../agent/Directory';
import { LLMService, LLMServiceConfig, UnconfirmedResultError } from '../services/LLMService';
import { ManagedTaskOptions, TaskService } from '../services/TaskService';
import { GitHubService } from '../services/GitHubService';
import { DebateManager } from '../debate/DebateManager';
import { awaitWithAbort, buildTaskPrompts } from '../services/TaskExecution';
import { assignProject, projectPrompts, startProject } from '../services/ProjectExecution';
import { isRemoteTask } from '../services/TaskRecords';
import type { HeldRequest } from '../services/HeldRequests';
import { profiler } from '../services/PerformanceProfiler';

// Match the local gateway's concurrent request limit. One planned step can run alongside direct work.
const MAX_CONCURRENT_REQUESTS = 3;

interface ExecutionRun {
  task: TaskInfo;
  controller: AbortController;
  timeout: ReturnType<typeof setTimeout>;
}

/** Task planning and draft generation. Office animation never certifies a managed result. */
export class Orchestrator {
  private llmService: LLMService;
  private taskService: TaskService;
  private dispatchInterval: ReturnType<typeof setInterval> | null = null;
  private activeRuns = new Map<string, ExecutionRun>();
  private planningControllers = new Set<AbortController>();
  private waitingRequests = new Set<() => void>();
  private dispatching = false;
  private destroyed = false;

  constructor(
    private agentManager: AgentManager,
    private eventBus: IEventBus,
    private tilemap: ITilemap,
    private gitHubService: GitHubService,
    private debateManager: DebateManager,
    llmConfig?: LLMServiceConfig,
    private executionTimeoutMs: number = 90_000,
  ) {
    this.llmService = new LLMService(llmConfig);
    this.taskService = new TaskService(eventBus, tilemap);
    this.registerEventHandlers();
  }

  /** Resolves when planning and queue registration finish; generated outputs arrive as events. */
  async processCommand(userPrompt: string, requestedAgentId?: string): Promise<void> {
    if (this.destroyed) throw new Error('종료된 업무 실행기입니다.');
    if (!userPrompt.trim()) throw new Error('직원에게 맡길 업무를 입력하세요.');
    if (requestedAgentId !== undefined) {
      this.registerDirect(userPrompt, requestedAgentId, this.executionOptions(userPrompt));
      return;
    }
    this.eventBus.emit(EventType.CommandReceived, { prompt: userPrompt });
    const response = await this.planTasks(userPrompt);
    if (this.destroyed) throw new Error('업무 계획 생성이 취소되었습니다.');
    const tasks = this.taskService.createTasksFromDecomposition(response.tasks, null, this.executionOptions(userPrompt));
    this.eventBus.emit(EventType.TasksParsed, { tasks, reasoning: response.reasoning });
    this.dispatchPendingTasks();
  }

  private registerDirect(prompt: string, agentId: string, options: ManagedTaskOptions): void {
    const profile = getProfile(agentId);
    if (!profile || this.agentManager.getAgent(agentId)?.role !== profile.role) {
      throw new Error('선택한 직원을 찾을 수 없습니다. 직원을 다시 선택하세요.');
    }
    const task = prompt.trim().replace(/\s+/g, ' ').replace(/^(.{96}).+$/u, '$1…');
    const tasks = this.taskService.createTasksFromDecomposition([{ agent: profile.role, task }], null, {
      ...options, requestedAgentId: agentId,
    });
    this.eventBus.emit(EventType.CommandReceived, { prompt });
    this.eventBus.emit(EventType.TasksParsed, { tasks, reasoning: profile.name + '에게 직접 맡긴 업무입니다.' });
    this.dispatchPendingTasks();
  }

  /** User action only. Admit the exact saved instruction before any model call. */
  processHeld(item: HeldRequest, onReady: (task: TaskInfo) => void): void {
    if (this.destroyed || item.mode !== this.llmService.getMode()) throw new Error('저장한 실행 모드를 확인하세요.');
    const options = { ...this.executionOptions(item.prompt), heldId: item.id, onReady };
    if (item.agentId) return this.registerDirect(item.prompt, item.agentId, options);
    this.registerProject(options, item.sourceId);
  }

  /** Register the user's goal synchronously; the planner is a normal cancellable, persisted assignment. */
  processProject(goal: string, sourceId?: string): string {
    if (this.destroyed) throw new Error('종료된 업무 실행기입니다.');
    const request = goal.trim();
    if (!request || request.length > 12000) throw new Error('팀에 맡길 목표를 1~12,000자로 입력하세요.');
    return this.registerProject(this.executionOptions(request), sourceId);
  }

  private registerProject(options: ManagedTaskOptions, sourceId?: string): string {
    const lead = startProject(this.taskService, options, sourceId);
    this.eventBus.emit(EventType.CommandReceived, { prompt: options.requestPrompt });
    this.dispatchPendingTasks();
    return lead.id;
  }

  cancelProject(projectId: string): void {
    for (const task of this.taskService.getAllTasks()) {
      if (task.project?.id === projectId) this.cancelTask(task.id);
    }
  }

  retryProject(projectId: string): void {
    if (this.destroyed) throw new Error('종료된 업무 실행기입니다.');
    const group = this.taskService.getAllTasks().filter(t => t.project?.id === projectId);
    const failed = group.filter(t => t.status === TaskStatus.Failed);
    if (!failed.length) return;
    if (group.some(t => t.executionMode !== this.llmService.getMode())) {
      throw new Error('이전 작업과 같은 실행 모드에서만 이어갈 수 있습니다.');
    }
    if (group.some(t => ![TaskStatus.Completed, TaskStatus.Failed].includes(t.status))) {
      throw new Error('다른 단계가 진행 중입니다. 끝난 뒤 다시 시도하세요.');
    }
    const plan = group.find(t => t.id === projectId && t.project?.phase === 'plan');
    if (!plan || (group.length > 1 && (plan.status !== TaskStatus.Completed ||
        !group.some(t => t.project?.phase === 'final'))) ||
        (group.length === 1 && plan.status !== TaskStatus.Failed) ||
        failed.some(t => t.dependencyTaskIds?.some(id => {
          const dep = this.taskService.getTask(id);
          return !dep || (dep.project?.id !== projectId && dep.status !== TaskStatus.Completed);
        }))) {
      throw new Error('필요한 팀 작업 기록이 일부 없습니다. 새 요청으로 시작하세요.');
    }
    // Reset the whole unfinished branch before dispatch so no step observes stale dependency failures.
    for (const task of failed) this.taskService.resetForRetry(task.id, this.executionOptions(task.requestPrompt!));
    this.dispatchPendingTasks();
  }

  private async planTasks(userPrompt: string) {
    const controller = new AbortController();
    this.planningControllers.add(controller);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const wait = this.waitForSlot(controller.signal);
      if (wait) await wait;
      timer = setTimeout(() => controller.abort(new Error('업무 계획 생성 시간이 초과되었습니다.')), this.executionTimeoutMs);
      return await awaitWithAbort(
        () => profiler.profileAsync(this.profileName('업무 계획'), () => this.llmService.decomposeTasks(userPrompt, controller.signal)),
        controller.signal,
      );
    } finally {
      clearTimeout(timer);
      this.planningControllers.delete(controller);
      this.scheduleDispatch();
    }
  }

  configureLLM(config: LLMServiceConfig): void {
    if (this.destroyed) throw new Error('종료된 업무 실행기입니다.');
    const queued = this.taskService.getAllTasks().some(t => !isRemoteTask(t) && t.managedExecution &&
      [TaskStatus.Pending, TaskStatus.Assigned, TaskStatus.InProgress].includes(t.status));
    if (this.planningControllers.size || this.activeRuns.size || queued) {
      throw new Error('진행 중이거나 대기 중인 업무를 마치거나 취소한 후 연결 설정을 변경하세요.');
    }
    this.llmService.configure(config);
  }

  getLLMStatus(): ReturnType<LLMService['getPublicConfig']> {
    return this.llmService.getPublicConfig();
  }

  /** One group-chat reply. Tracked like planning so the provider cannot change mid-request. */
  async completeChat(prompt: string, systemPrompt: string, signal: AbortSignal): Promise<string> {
    if (this.destroyed) throw new Error('종료된 업무 실행기입니다.');
    const controller = new AbortController();
    this.planningControllers.add(controller);
    const combined = AbortSignal.any([signal, controller.signal]);
    try {
      const wait = this.waitForSlot(combined);
      if (wait) await wait;
      return await awaitWithAbort(() => this.llmService.complete(prompt, systemPrompt, combined), combined);
    } finally {
      this.planningControllers.delete(controller);
      this.scheduleDispatch();
    }
  }

  /** Plans and chat share the same gateway slots as direct assignments. Controllers include waiters. */
  private waitForSlot(signal: AbortSignal): Promise<void> | undefined {
    signal.throwIfAborted();
    if (this.activeRuns.size + this.planningControllers.size <= MAX_CONCURRENT_REQUESTS) return;
    return new Promise<void>((resolve, reject) => {
      const resume = () => {
        this.waitingRequests.delete(resume);
        signal.removeEventListener('abort', cancel);
        resolve();
      };
      const cancel = () => {
        this.waitingRequests.delete(resume);
        reject(signal.reason);
      };
      signal.addEventListener('abort', cancel, { once: true });
      this.waitingRequests.add(resume);
    });
  }

  private profileName(step: string): string {
    return `${this.llmService.getMode() === 'live' ? '실제 AI' : '시뮬레이션'} ${step}`;
  }

  private executionOptions(requestPrompt: string): ManagedTaskOptions {
    const config = this.llmService.getPublicConfig();
    return { executionMode: this.llmService.getMode(), requestPrompt, provider: config.provider, model: config.model };
  }

  async handleGitHubWorkflow(owner: string, repo: string, prNumber: number): Promise<void> {
    this.eventBus.emit(EventType.CommandReceived, { prompt: `/github ${owner}/${repo} ${prNumber}` });
    try {
      const pr = await this.gitHubService.getPullRequest(owner, repo, prNumber);
      const diff = await this.gitHubService.getPRDiff(owner, repo, prNumber);
      if (!diff.trim()) throw new Error('PR 변경 내용을 가져오지 못했습니다. 변경 내용을 확인한 뒤 다시 요청하세요.');
      await this.processCommand([
        '다음 GitHub Pull Request의 코드 검토 초안을 작성하세요. 코드를 실행하거나 테스트를 수행한 것은 아닙니다.',
        '제공된 변경 내용 범위만 검토하고, 전체 PR을 검토했다고 표현하지 마세요.',
        `PR 제목: ${pr.title}`, `작성자: ${pr.author}`, `내용: ${pr.body}`,
        `코드 변경 내용(최대 3000자):\n${diff.substring(0, 3000)}`,
      ].join('\n'));
    } catch (error) {
      this.eventBus.emit(EventType.TaskFailed, {
        agentId: 'system', taskId: 'github-wf', reason: error instanceof Error ? error.message : 'GitHub 리뷰 계획 생성 실패',
      });
      throw error;
    }
  }

  private canStartGeneration(task: TaskInfo): boolean {
    if (this.activeRuns.size + this.planningControllers.size >= MAX_CONCURRENT_REQUESTS) return false;
    for (const run of this.activeRuns.values()) {
      if (run.task === task) return false; // Cancellation may still be unwinding during an immediate retry.
      if (task.requestedAgentId === undefined) {
        if (run.task.requestedAgentId === undefined) return false;
      } else if (run.task.assignedAgentId === task.requestedAgentId) return false;
    }
    return true;
  }

  /** Direct requests take the next available slot. Automatic plans still run one step at a time. */
  dispatchPendingTasks(): void {
    if (this.destroyed || this.dispatching) return;
    this.dispatching = true;
    try {
      const running = this.activeRuns.size + this.planningControllers.size - this.waitingRequests.size;
      let slots = MAX_CONCURRENT_REQUESTS - running;
      for (const resume of this.waitingRequests) {
        if (slots-- <= 0) break;
        resume();
      }
      const pending = this.taskService.getPendingTasks();
      pending.sort((a, b) => Number(!!b.requestedAgentId) - Number(!!a.requestedAgentId));
      for (const task of pending) {
        if (task.managedExecution) {
          const dependencies = (task.dependencyTaskIds ?? []).map(id => this.taskService.getTask(id));
          const failed = dependencies.find(dep => !dep || dep.status === TaskStatus.Failed);
          if (dependencies.some(dep => !dep) || failed) {
            this.failTask(task, `선행 작업이 실패하여 실행하지 않았습니다.${failed ? ` (${failed.description})` : ''}`);
            continue;
          }
          if (dependencies.some(dep => dep!.executionMode !== task.executionMode)) {
            this.failTask(task, '선행 산출물과 실행 모드가 다릅니다. 같은 모드의 새 업무로 제출하세요.');
            continue;
          }
          if (dependencies.some(dep => dep!.status !== TaskStatus.Completed || !dep!.output?.trim())) continue;
          if (!this.canStartGeneration(task)) continue;
          if (task.requestedAgentId !== undefined && this.agentManager.getAgent(task.requestedAgentId)?.role !== task.requiredRole) {
            this.failTask(task, '선택한 직원이 없습니다. 다른 직원을 선택해 새 업무로 제출하세요.');
            continue;
          }
          if (!this.agentManager.getAllAgents().some(agent => agent.role === task.requiredRole)) {
            this.failTask(task, `담당 역할(${task.requiredRole})의 직원이 없습니다.`);
            continue;
          }
        }
        const agent = this.agentManager.findBestAgentForTask(task);
        if (!agent) continue;
        this.assignTaskToAgent(task, agent.id);
        // A path failure emits TaskFailed synchronously inside assignTask().
        if (task.managedExecution && task.status === TaskStatus.Assigned) this.startManagedExecution(task);
      }
    } finally {
      this.dispatching = false;
    }
  }

  private startManagedExecution(task: TaskInfo): void {
    if (this.activeRuns.has(task.id)) return;
    const controller = new AbortController();
    const run: ExecutionRun = {
      task,
      controller,
      timeout: setTimeout(() => controller.abort(new UnconfirmedResultError('작업 응답 시간이 초과되었습니다. 재시도 전에 처리 여부를 확인하세요.')), this.executionTimeoutMs),
    };
    // Reserve synchronously, before calling async code or notifying listeners.
    this.activeRuns.set(task.id, run);
    this.taskService.markInProgress(task.id);
    void this.executeManagedTask(task, run);
  }

  private async executeManagedTask(task: TaskInfo, run: ExecutionRun): Promise<void> {
    try {
      const dependencies = (task.dependencyTaskIds ?? []).map(id => this.taskService.getTask(id)!);
      const { prompt, systemPrompt, demoReceipt } = task.project
        ? projectPrompts(task, dependencies) : buildTaskPrompts(task, dependencies);
      const output = await awaitWithAbort(
        () => profiler.profileAsync(this.profileName('단계별 생성'), () =>
          demoReceipt !== undefined ? Promise.resolve(demoReceipt) : this.llmService.complete(prompt, systemPrompt, run.controller.signal)),
        run.controller.signal,
      );
      if (!this.canApplyResult(task, run)) return;
      if (typeof output !== 'string' || !output.trim()) throw new Error('빈 응답이 반환되어 산출물을 만들지 못했습니다.');
      const metadata = this.llmService.getPublicConfig();
      task.provider = metadata.provider;
      task.model = metadata.model;
      const result = task.project?.phase === 'plan' ? assignProject(this.taskService, task, output) : output;
      if (!this.taskService.markCompleted(task.id, result)) return;
      const agent = task.assignedAgentId ? this.agentManager.getAgent(task.assignedAgentId) : undefined;
      agent?.finishExternalTask(task.id);
      this.eventBus.emit(EventType.TaskCompleted, { taskId: task.id, agentId: task.assignedAgentId, task });
    } catch (error) {
      // A cancelled old attempt may finish after a retry. Its result must not
      // change the new attempt or reverse an already stored success.
      if (this.activeRuns.get(task.id) === run && task.status === TaskStatus.InProgress) {
        this.failTask(task, error instanceof Error ? error.message : '작업 실행 중 오류가 발생했습니다.',
          error instanceof UnconfirmedResultError ? 'interrupted' : 'failed');
      }
    } finally {
      clearTimeout(run.timeout);
      if (this.activeRuns.get(task.id) === run) this.activeRuns.delete(task.id);
      this.scheduleDispatch();
    }
  }

  private canApplyResult(task: TaskInfo, run: ExecutionRun): boolean {
    return !this.destroyed && !run.controller.signal.aborted &&
      this.activeRuns.get(task.id) === run && task.status === TaskStatus.InProgress;
  }

  private failTask(task: TaskInfo, reason: string, type: 'failed' | 'cancelled' | 'interrupted' = 'failed'): void {
    if (isRemoteTask(task) || !this.taskService.markFailed(task.id, reason, type)) return;
    this.activeRuns.get(task.id)?.controller.abort(new Error(reason));
    if (task.assignedAgentId) this.agentManager.getAgent(task.assignedAgentId)?.releaseTask(task.id);
    this.eventBus.emit(EventType.TaskFailed, { taskId: task.id, agentId: task.assignedAgentId ?? 'system', reason, task });
    this.scheduleDispatch();
  }

  cancelTask(taskId: string): void {
    const task = this.taskService.getTask(taskId);
    if (task) this.failTask(task, '사용자가 작업을 취소했습니다.', 'cancelled');
  }

  retryTask(taskId: string): void {
    if (this.destroyed) throw new Error('종료된 업무 실행기입니다.');
    const task = this.taskService.getTask(taskId);
    if (!task || task.status !== TaskStatus.Failed) return;
    if (task.project) return this.retryProject(task.project.id);
    if (task.managedExecution && task.executionMode !== this.llmService.getMode()) {
      throw new Error('실행 모드를 바꾼 업무는 재시도할 수 없습니다. 원래 모드로 돌아가거나 새 업무로 제출하세요.');
    }
    const blocked = (task.dependencyTaskIds ?? []).some(id => {
      const dependency = this.taskService.getTask(id);
      return !dependency || dependency.status === TaskStatus.Failed;
    });
    if (blocked) throw new Error('실패한 선행 작업을 먼저 다시 시도하세요.');
    this.taskService.resetForRetry(taskId, task.managedExecution ? this.executionOptions(task.requestPrompt ?? task.description) : undefined);
    this.dispatchPendingTasks();
  }

  private scheduleDispatch(): void {
    queueMicrotask(() => this.dispatchPendingTasks());
  }

  startDispatchLoop(intervalMs: number = 2000): void {
    this.stopDispatchLoop();
    if (this.destroyed) return;
    this.dispatchInterval = setInterval(() => {
      try { this.dispatchPendingTasks(); } catch (error) { console.error('[Orchestrator] Dispatch failed:', error); }
      try { this.checkStaleTasks(); } catch (error) { console.error('[Orchestrator] Watchdog failed:', error); }
    }, intervalMs);
  }

  private checkStaleTasks(): void {
    for (const task of this.taskService.getAllTasks()) {
      // Managed calls have a real response deadline, independent of animation.
      if (isRemoteTask(task) || task.managedExecution || ![TaskStatus.Assigned, TaskStatus.InProgress].includes(task.status)) continue;
      const agent = task.assignedAgentId ? this.agentManager.getAgent(task.assignedAgentId) : undefined;
      if (agent && [AgentState.Working, AgentState.Moving, AgentState.Returning].includes(agent.getState())) continue;
      if (Date.now() - (task.lastPulse ?? task.createdAt) > 15_000) {
        agent?.releaseTask(task.id);
        task.status = TaskStatus.Pending;
        task.assignedAgentId = null;
        task.lastPulse = Date.now();
        this.eventBus.emit(EventType.TaskUpdated, { taskId: task.id, task });
      }
    }
  }

  stopDispatchLoop(): void {
    if (this.dispatchInterval !== null) clearInterval(this.dispatchInterval);
    this.dispatchInterval = null;
  }

  getTaskReport() { return this.taskService.getCompletionReport(); }
  getTaskService(): TaskService { return this.taskService; }

  private assignTaskToAgent(task: TaskInfo, agentId: string): void {
    const agent = this.agentManager.getAgent(agentId);
    if (!agent || task.status !== TaskStatus.Pending) return;
    this.taskService.markAssigned(task.id, agentId);
    // TaskUpdated listeners may have cancelled this assignment synchronously.
    if (this.taskService.getTask(task.id)?.status !== TaskStatus.Assigned) return;
    agent.assignTask(task);
    if (this.taskService.getTask(task.id)?.status === TaskStatus.Assigned) {
      this.eventBus.emit(EventType.TaskAssigned, { taskId: task.id, agentId, taskDescription: task.description });
    }
  }

  private onTaskCompleted = (event: GameEvent<unknown>) => {
    const payload = event.payload as { taskId: string; agentId: string };
    const task = this.taskService.getTask(payload.taskId);
    // Managed success is committed by executeManagedTask with a non-empty
    // artifact. Late animation events cannot bypass that contract.
    if (task && !task.managedExecution) this.taskService.markCompleted(payload.taskId);
    this.scheduleDispatch();
  };

  private onTaskFailed = (event: GameEvent<unknown>) => {
    const payload = event.payload as { taskId: string; reason?: string };
    const task = this.taskService.getTask(payload.taskId);
    if (!task || [TaskStatus.Completed, TaskStatus.Failed].includes(task.status)) return;
    if (task.managedExecution) {
      // Only assignment path errors originate from the sprite. Managed
      // generation errors are owned by executeManagedTask/cancelTask.
      if (task.status === TaskStatus.Assigned && payload.reason === 'pathfinding_failed') {
        this.failTask(task, payload.reason);
      }
    } else this.taskService.markFailed(task.id, payload.reason);
  };

  private registerEventHandlers(): void {
    this.eventBus.on(EventType.TaskCompleted, this.onTaskCompleted);
    this.eventBus.on(EventType.TaskFailed, this.onTaskFailed);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopDispatchLoop();
    for (const controller of this.planningControllers) controller.abort(new Error('앱 종료로 계획 생성이 취소되었습니다.'));
    for (const task of this.taskService.getAllTasks()) {
      if (task.managedExecution) this.failTask(task, '앱 종료로 작업이 취소되었습니다.', 'interrupted');
    }
    this.eventBus.off(EventType.TaskCompleted, this.onTaskCompleted);
    this.eventBus.off(EventType.TaskFailed, this.onTaskFailed);
  }
}
