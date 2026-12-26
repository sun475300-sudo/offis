import { AgentState, EventType, GameEvent, IEventBus, ITilemap, TaskInfo, TaskStatus } from '../types';
import { AgentManager } from '../agent/AgentManager';
import { LLMService, LLMServiceConfig } from '../services/LLMService';
import { ManagedTaskOptions, TaskService } from '../services/TaskService';
import { GitHubService } from '../services/GitHubService';
import { DebateManager } from '../debate/DebateManager';
import { awaitWithAbort, buildTaskPrompts } from '../services/TaskExecution';
import { profiler } from '../services/PerformanceProfiler';

interface ExecutionRun {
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
  async processCommand(userPrompt: string): Promise<void> {
    if (this.destroyed) throw new Error('종료된 업무 실행기입니다.');
    if (!userPrompt.trim()) throw new Error('직원에게 맡길 업무를 입력하세요.');
    const controller = new AbortController();
    this.planningControllers.add(controller);
    const timer = setTimeout(() => controller.abort(new Error('업무 계획 생성 시간이 초과되었습니다.')), this.executionTimeoutMs);
    this.eventBus.emit(EventType.CommandReceived, { prompt: userPrompt });
    try {
      const response = await awaitWithAbort(
        () => profiler.profileAsync(this.profileName('업무 계획'), () => this.llmService.decomposeTasks(userPrompt, controller.signal)),
        controller.signal,
      );
      if (this.destroyed || controller.signal.aborted) throw new Error('업무 계획 생성이 취소되었습니다.');
      const tasks = this.taskService.createTasksFromDecomposition(response.tasks, null, this.executionOptions(userPrompt));
      this.eventBus.emit(EventType.TasksParsed, { tasks, reasoning: response.reasoning });
      this.dispatchPendingTasks();
    } finally {
      clearTimeout(timer);
      this.planningControllers.delete(controller);
    }
  }

  configureLLM(config: LLMServiceConfig): void {
    if (this.destroyed) throw new Error('종료된 업무 실행기입니다.');
    const queued = this.taskService.getAllTasks().some(t => t.managedExecution &&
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
    try {
      return await this.llmService.complete(prompt, systemPrompt, AbortSignal.any([signal, controller.signal]));
    } finally {
      this.planningControllers.delete(controller);
    }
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

  /** One managed generation at a time bounds cost and preserves the dependency handoff. */
  dispatchPendingTasks(): void {
    if (this.destroyed || this.dispatching) return;
    this.dispatching = true;
    try {
      for (const task of this.taskService.getPendingTasks()) {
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
          if (this.activeRuns.size) continue;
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
      controller,
      timeout: setTimeout(() => controller.abort(new Error('작업 응답 시간이 초과되었습니다. 다시 시도할 수 있습니다.')), this.executionTimeoutMs),
    };
    // Reserve synchronously, before calling async code or notifying listeners.
    this.activeRuns.set(task.id, run);
    this.taskService.markInProgress(task.id);
    void this.executeManagedTask(task, run);
  }

  private async executeManagedTask(task: TaskInfo, run: ExecutionRun): Promise<void> {
    try {
      const dependencies = (task.dependencyTaskIds ?? []).map(id => this.taskService.getTask(id)!);
      const { prompt, systemPrompt } = buildTaskPrompts(task, dependencies);
      const output = await awaitWithAbort(
        () => profiler.profileAsync(this.profileName('단계별 생성'), () => this.llmService.complete(prompt, systemPrompt, run.controller.signal)),
        run.controller.signal,
      );
      if (!this.canApplyResult(task, run)) return;
      if (typeof output !== 'string' || !output.trim()) throw new Error('빈 응답이 반환되어 산출물을 만들지 못했습니다.');
      const metadata = this.llmService.getPublicConfig();
      task.provider = metadata.provider;
      task.model = metadata.model;
      if (!this.taskService.markCompleted(task.id, output)) return;
      const agent = task.assignedAgentId ? this.agentManager.getAgent(task.assignedAgentId) : undefined;
      agent?.finishExternalTask(task.id);
      this.eventBus.emit(EventType.TaskCompleted, { taskId: task.id, agentId: task.assignedAgentId, task });
    } catch (error) {
      // A cancelled old attempt may finish after a retry. Its result must not
      // change the new attempt or reverse an already stored success.
      if (this.activeRuns.get(task.id) === run && task.status === TaskStatus.InProgress) {
        this.failTask(task, error instanceof Error ? error.message : '작업 실행 중 오류가 발생했습니다.');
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

  private failTask(task: TaskInfo, reason: string): void {
    if (!this.taskService.markFailed(task.id, reason)) return;
    this.activeRuns.get(task.id)?.controller.abort(new Error(reason));
    if (task.assignedAgentId) this.agentManager.getAgent(task.assignedAgentId)?.releaseTask(task.id);
    this.eventBus.emit(EventType.TaskFailed, { taskId: task.id, agentId: task.assignedAgentId ?? 'system', reason, task });
    this.scheduleDispatch();
  }

  cancelTask(taskId: string): void {
    const task = this.taskService.getTask(taskId);
    if (task) this.failTask(task, '사용자가 작업을 취소했습니다.');
  }

  retryTask(taskId: string): void {
    if (this.destroyed) throw new Error('종료된 업무 실행기입니다.');
    const task = this.taskService.getTask(taskId);
    if (!task || task.status !== TaskStatus.Failed) return;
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
      if (task.managedExecution || ![TaskStatus.Assigned, TaskStatus.InProgress].includes(task.status)) continue;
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
      if (task.managedExecution) this.failTask(task, '앱 종료로 작업이 취소되었습니다.');
    }
    this.eventBus.off(EventType.TaskCompleted, this.onTaskCompleted);
    this.eventBus.off(EventType.TaskFailed, this.onTaskFailed);
  }
}
