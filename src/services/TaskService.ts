import {
  AgentRole,
  EventType,
  GridCell,
  IEventBus,
  ITilemap,
  LLMTaskDecomposition,
  ProjectStep,
  TaskInfo,
  TaskLifecycleEvent,
  TaskPriority,
  TaskStatus,
} from '../types';
import { isRemoteTask, isSavedTask, trackSnapshot } from './TaskRecords';

export interface ManagedTaskOptions {
  executionMode: 'demo' | 'live';
  requestPrompt: string;
  requestedAgentId?: string;
  heldId?: string;
  /** Persist a released request before it can enter the dispatcher. */
  onReady?: (task: TaskInfo) => void;
  /** Supplied by the local coordinator only, never read from a model's decomposition. */
  project?: {
    members: { agentId: string; phase: ProjectStep['phase'] }[];
    source?: TaskInfo;
  };
  provider: string;
  model?: string;
}

/**
 * Task decomposition and reporting aggregation service.
 * Converts LLM output into TaskInfo objects and manages task lifecycle.
 */
export class TaskService {
  private tasks: Map<string, TaskInfo> = new Map();
  private taskIdCounter: number = 0;
  // getRandomValues also works on HTTP LAN previews where randomUUID is unavailable.
  private readonly instanceId = crypto.getRandomValues(new Uint32Array(3)).join('-');

  // Map roles to designated work desks on the office tilemap
  private readonly roleDeskMap: Map<AgentRole, GridCell[]> = new Map([
    [AgentRole.Frontend, [{ col: 3, row: 15 }, { col: 5, row: 15 }]],
    [AgentRole.Backend, [{ col: 9, row: 15 }, { col: 11, row: 15 }]],
    [AgentRole.Designer, [{ col: 17, row: 9 }, { col: 19, row: 9 }]],
    [AgentRole.PM, [{ col: 17, row: 15 }, { col: 19, row: 15 }]],
    [AgentRole.QA, [{ col: 3, row: 11 }, { col: 5, row: 11 }]],
    [AgentRole.DevOps, [{ col: 9, row: 11 }, { col: 11, row: 11 }]],
  ]);

  constructor(private eventBus: IEventBus, private tilemap?: ITilemap) {}

  /** Convert LLM decomposition output into TaskInfo objects */
  createTasksFromDecomposition(
    decompositions: LLMTaskDecomposition[],
    parentTaskId: string | null = null,
    execution?: ManagedTaskOptions,
  ): TaskInfo[] {
    const created: TaskInfo[] = [];

    // Validate the whole plan before inserting anything. A rejected plan must
    // not leave a partially executable queue behind.
    if (execution) this.validatePlan(decompositions);
    const project = execution?.project;
    if (project && project.members.length !== decompositions.length) throw new Error('팀 배정 정보가 누락되었습니다.');
    const planIds = decompositions.map((step, i) => step.id ?? `step-${i + 1}`);
    const heldId = execution?.heldId;
    if (heldId !== undefined && (!heldId.trim() || decompositions.length !== 1 || this.tasks.has(`task-held-${heldId}`))) {
      throw new Error('보류 요청은 한 번에 한 건만 등록할 수 있으며 같은 요청을 중복 등록할 수 없습니다.');
    }
    const taskIds = decompositions.map(() => {
      this.taskIdCounter++;
      return heldId === undefined ? `task-${this.taskIdCounter}-${this.instanceId}` : `task-held-${heldId}`;
    });
    const idMap = new Map(planIds.map((id, i) => [id, taskIds[i]]));

    for (const [index, decomp] of decompositions.entries()) {
      const taskId = taskIds[index];
      const desks = this.roleDeskMap.get(decomp.agent) || [{ col: 10, row: 10 }];
      const deskIndex = this.taskIdCounter - decompositions.length + index + 1;
      let desk = desks[deskIndex % desks.length];

      // Fix: Ensure the target desk cell is actually walkable
      if (this.tilemap) {
        desk = this.tilemap.findNearestWalkable(desk);
      }

      const task: TaskInfo = {
        id: taskId,
        description: decomp.task,
        requiredRole: decomp.agent,
        targetDesk: desk,
        priority: decomp.priority ?? TaskPriority.Normal,
        status: TaskStatus.Pending,
        assignedAgentId: null,
        estimatedDuration: this.estimateDuration(decomp),
        progress: 0,
        parentTaskId,
        createdAt: Date.now(),
        ...(execution ? {
          managedExecution: true,
          executionMode: execution.executionMode,
          requestPrompt: execution.requestPrompt,
          requestedAgentId: project?.members[index].agentId ?? execution.requestedAgentId,
          ...(project && {
            project: {
              id: parentTaskId ?? taskId, phase: project.members[index].phase,
              sourceId: project.source?.project?.id ?? project.source?.id,
              ...(execution.executionMode === 'demo' && project.source && {
                demoContext: project.source.project?.demoContext ?? project.source.requestPrompt,
              }),
            },
          }),
          provider: execution.provider,
          model: execution.model,
          dependencyTaskIds: [
            ...(project?.source ? [project.source.id] : []),
            ...(project && parentTaskId ? [parentTaskId] : []),
            ...(decomp.dependencies ?? (index ? [planIds[index - 1]] : [])).map(id => idMap.get(id)!),
          ],
        } : {}),
      };

      this.record(task, 'registered', task.createdAt);
      if (heldId !== undefined) execution?.onReady?.(task);
      this.tasks.set(taskId, task);
      created.push(task);
    }

    for (const task of created) this.notify(task);

    return created;
  }

  getTask(id: string): TaskInfo | undefined {
    return this.tasks.get(id);
  }

  getPendingTasks(): TaskInfo[] {
    return Array.from(this.tasks.values())
      .filter(t => t.status === TaskStatus.Pending && !isRemoteTask(t))
      .sort((a, b) => b.priority - a.priority); // higher priority first
  }

  /** Return every task regardless of status. */
  getAllTasks(): TaskInfo[] {
    return Array.from(this.tasks.values());
  }

  markAssigned(taskId: string, agentId: string): void {
    const task = this.tasks.get(taskId);
    if (task && !isRemoteTask(task) && task.status === TaskStatus.Pending && (!task.requestedAgentId || agentId === task.requestedAgentId)) {
      task.status = TaskStatus.Assigned;
      task.assignedAgentId = agentId;
      task.lastPulse = Date.now();
      this.record(task, 'assigned', task.lastPulse);
      this.notify(task);
    }
  }

  pulseTask(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (task && !isRemoteTask(task)) {
      task.lastPulse = Date.now();
    }
  }

  markInProgress(taskId: string): void {
    const task = this.tasks.get(taskId);
    if (task && !isRemoteTask(task) && task.status === TaskStatus.Assigned) {
      task.status = TaskStatus.InProgress;
      // Refresh the watchdog pulse so the stale-task check (which
      // measures inactivity from lastPulse) doesn't reset a task that
      // just started.
      task.lastPulse = Date.now();
      task.startedAt = task.lastPulse;
      this.record(task, 'started', task.startedAt);
      this.notify(task);
    }
  }

  markCompleted(taskId: string, output?: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task || isRemoteTask(task) || task.status === TaskStatus.Completed || task.status === TaskStatus.Failed) return false;
    if (task.managedExecution && (task.status !== TaskStatus.InProgress || !output?.trim())) return false;
    if (output !== undefined) task.output = output.trim();
    task.status = TaskStatus.Completed;
    task.progress = 1;
    task.completedAt = Date.now();
    task.error = undefined;
    this.record(task, 'completed', task.completedAt);
    this.notify(task);
    // NOTE: Do NOT re-emit TaskCompleted here — the caller (Orchestrator) already
    // received the event from Agent. Re-emitting would cause infinite recursion.
    return true;
  }

  markFailed(taskId: string, error = '작업 실행에 실패했습니다.', type: 'failed' | 'cancelled' | 'interrupted' = 'failed'): boolean {
    const task = this.tasks.get(taskId);
    if (!task || isRemoteTask(task) || task.status === TaskStatus.Failed || task.status === TaskStatus.Completed) return false;
    task.status = TaskStatus.Failed;
    task.error = error;
    task.output = undefined;
    task.completedAt = Date.now();
    this.record(task, type, task.completedAt, error);
    this.notify(task);
    // NOTE: Do NOT re-emit TaskFailed here — the caller (Orchestrator) already
    // received the event from Agent. Re-emitting would cause infinite recursion.
    return true;
  }

  /** An explicit retry is the only way out of a terminal failure. */
  resetForRetry(taskId: string, execution?: ManagedTaskOptions): boolean {
    const task = this.tasks.get(taskId);
    if (!task || task.status !== TaskStatus.Failed) return false;
    task.status = TaskStatus.Pending;
    task.assignedAgentId = null;
    task.progress = 0;
    task.output = undefined;
    task.error = undefined;
    task.startedAt = undefined;
    task.completedAt = undefined;
    task.lastPulse = Date.now();
    if (execution) {
      task.executionMode = execution.executionMode;
      task.provider = execution.provider;
      task.model = execution.model;
    }
    this.record(task, 'retried', task.lastPulse);
    this.notify(task);
    return true;
  }

  /** Apply a storage snapshot silently. Never replace the object an active local run is using. */
  syncRecords(records: TaskInfo[]): boolean {
    let changed = false;
    const ids = new Set(records.map(task => task.id));
    for (const [id, current] of this.tasks) {
      if (!ids.has(id) && isSavedTask(current) && (isRemoteTask(current) ||
        current.status === TaskStatus.Completed || current.status === TaskStatus.Failed)) {
        this.tasks.delete(id);
        changed = true;
      }
    }
    for (const record of records) {
      const current = this.tasks.get(record.id);
      if (current && !isRemoteTask(current) && (!isSavedTask(current)
        || (current.status !== TaskStatus.Completed && current.status !== TaskStatus.Failed))) continue;
      if (current && JSON.stringify(current) === JSON.stringify(record)) continue;
      trackSnapshot(record);
      this.tasks.set(record.id, record);
      changed = true;
    }
    return changed;
  }

  /** Only invoked after the sync layer has checked ownership and re-read this exact attempt. */
  recoverInterrupted(snapshot: TaskInfo): TaskInfo | undefined {
    if (!isRemoteTask(snapshot) || this.tasks.get(snapshot.id) !== snapshot) return;
    const task = { ...snapshot, history: snapshot.history?.slice() };
    this.interrupt(task);
    trackSnapshot(task);
    this.tasks.set(task.id, task);
    return task;
  }

  private interrupt(task: TaskInfo): void {
    task.status = TaskStatus.Failed;
    task.error = '이 창에서 결과를 확인할 수 없습니다. 다른 창에서 진행 중인지 확인하고 중단된 업무만 재시도하세요.';
    task.output = undefined;
    task.completedAt = Date.now();
    this.record(task, 'interrupted', task.completedAt, task.error);
  }

  /** Restore an offline snapshot. Browser tabs use setupTaskSync to check live owners first. */
  restore(records: TaskInfo[], persistInterrupted?: (task: TaskInfo) => void): void {
    for (const task of records) {
      if (this.tasks.has(task.id)) continue;
      if (task.status !== TaskStatus.Completed && task.status !== TaskStatus.Failed) {
        this.interrupt(task);
        persistInterrupted?.(task);
      }
      this.tasks.set(task.id, task);
    }
  }

  /** Forget finished work; does nothing while any task is still waiting or running. */
  clearFinished(): TaskInfo[] {
    const all = this.getAllTasks();
    if (all.some(t => t.status !== TaskStatus.Completed && t.status !== TaskStatus.Failed)) return [];
    this.tasks.clear();
    return all;
  }

  private record(task: TaskInfo, type: TaskLifecycleEvent['type'], at: number, reason?: string): void {
    if (!task.managedExecution) return;
    const agentId = task.assignedAgentId ?? task.requestedAgentId;
    (task.history ??= []).push({ type, at, ...(agentId && { agentId }), ...(reason && { reason }) });
  }

  private notify(task: TaskInfo): void {
    this.eventBus.emit(EventType.TaskUpdated, { taskId: task.id, task });
  }

  private validatePlan(plan: LLMTaskDecomposition[]): void {
    if (!Array.isArray(plan) || plan.length < 1 || plan.length > 8) {
      throw new Error('업무 계획은 1개 이상 8개 이하의 단계여야 합니다.');
    }
    const seen = new Set<string>();
    for (const [index, step] of plan.entries()) {
      if (!step || !Object.values(AgentRole).includes(step.agent) || typeof step.task !== 'string' || !step.task.trim()) {
        throw new Error('역할 또는 작업 내용이 올바르지 않은 업무 계획입니다.');
      }
      const id = step.id ?? `step-${index + 1}`;
      if (typeof id !== 'string' || !id.trim() || seen.has(id)) {
        throw new Error('업무 단계 ID는 비어 있지 않은 고유 문자열이어야 합니다.');
      }
      if (step.dependencies !== undefined && (!Array.isArray(step.dependencies) ||
          step.dependencies.some(dep => typeof dep !== 'string' || !seen.has(dep)))) {
        throw new Error('작업은 계획에 포함된 앞선 단계에만 의존할 수 있습니다.');
      }
      seen.add(id);
    }
  }

  getCompletionReport(): { total: number; completed: number; failed: number; pending: number; inProgress: number } {
    const all = Array.from(this.tasks.values());
    return {
      total: all.length,
      completed: all.filter(t => t.status === TaskStatus.Completed).length,
      failed: all.filter(t => t.status === TaskStatus.Failed).length,
      pending: all.filter(t => t.status === TaskStatus.Pending).length,
      inProgress: all.filter(t => t.status === TaskStatus.InProgress || t.status === TaskStatus.Assigned).length,
    };
  }

  private estimateDuration(decomp: LLMTaskDecomposition): number {
    // Mock duration estimation: 5-15 seconds based on complexity keywords
    const text = decomp.task.toLowerCase();
    if (text.includes('simple') || text.includes('간단')) return 5;
    if (text.includes('complex') || text.includes('복잡')) return 15;
    return 8 + Math.random() * 4; // 8-12 seconds default
  }
}
