import { EventType, GameEvent, IEventBus, TaskInfo, TaskStatus } from '../types';
import { AgentProfile, getProfile } from '../agent/Directory';
import { setupAgentPicker } from './AgentPicker';
import { refreshLabStatus } from './LabStatus';
import type { Orchestrator } from '../core/Orchestrator';
import { auditTrail } from '../services/AuditTrail';
import { appendHistory, historyLine, needsResultCheck, taskLifecycleDisplay } from './TaskHistory';
import { setupTaskSync } from '../services/TaskSync';
import { heldSourceIds } from '../services/HeldRequests';
import { canRetryRecords, isRemoteTask, removeRecords, saveRecord } from '../services/TaskRecords';

type ExecutionMode = 'demo' | 'live';
type WorkspaceTask = TaskInfo & {
  executionMode?: ExecutionMode;
  output?: string;
  error?: string;
  startedAt?: number;
  completedAt?: number;
  requestPrompt?: string;
  dependencyTaskIds?: string[];
  provider?: string;
  model?: string;
};

interface ServerStatus {
  configured: boolean;
  provider: string | null;
  model: string | null;
  error?: string;
}

const roleNames: Record<string, string> = {
  frontend: '프론트엔드', backend: '백엔드', designer: '디자인', pm: '기획',
  qa: '검토', devops: '운영', architect: '설계', security: '보안', performance: '성능',
};

const statusNames: Record<string, string> = {
  pending: '대기', assigned: '배정됨', in_progress: '실행 중', completed: '완료',
  failed: '실패', cancelled: '취소됨', canceled: '취소됨',
};

export function getTaskMetrics(tasks: readonly WorkspaceTask[]) {
  // A moving sprite or an elapsed demo timer is never an AI result.
  const live = tasks.filter(task => task.executionMode === 'live');
  const completed = live.filter(task => task.status === TaskStatus.Completed && !!task.output?.trim());
  const failed = live.filter(task => task.status === TaskStatus.Failed && !needsResultCheck(task));
  const measured = completed.filter(task =>
    typeof task.startedAt === 'number' && typeof task.completedAt === 'number'
    && Number.isFinite(task.startedAt) && Number.isFinite(task.completedAt)
    && task.completedAt >= task.startedAt,
  );
  const finished = completed.length + failed.length;
  return {
    total: live.length,
    completed: completed.length,
    failed: failed.length,
    demo: tasks.length - live.length,
    successRate: finished ? `${Math.round(completed.length / finished * 100)}%` : '미측정',
    averageTime: measured.length
      ? `${(measured.reduce((sum, task) => sum + task.completedAt! - task.startedAt!, 0) / measured.length / 1000).toFixed(1)}초`
      : '미측정',
  };
}

function timestamp(value?: number): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

/** Explicit allowlist: configuration objects, credentials and runtime handles never enter exports. */
export function taskExportRecord(task: WorkspaceTask) {
  return {
    id: task.id,
    description: task.description,
    role: task.requiredRole,
    status: task.status,
    ...(task.project && { project: { id: task.project.id, phase: task.project.phase, sourceId: task.project.sourceId } }),
    executionMode: task.executionMode ?? 'demo',
    requestPrompt: task.requestPrompt ?? null,
    assignedAgentId: task.assignedAgentId,
    ...(task.requestedAgentId ? {
      requestedAgentId: task.requestedAgentId,
      requestedAgentName: getProfile(task.requestedAgentId)?.name,
      requestedAgentTitle: getProfile(task.requestedAgentId)?.title,
    } : {}),
    history: task.history?.map(({ type, at, agentId, reason }) => ({ type, at: timestamp(at), agentId, reason })),
    dependencyTaskIds: [...(task.dependencyTaskIds ?? [])],
    provider: task.provider ?? null,
    model: task.model ?? null,
    createdAt: timestamp(task.createdAt),
    startedAt: timestamp(task.startedAt),
    completedAt: timestamp(task.completedAt),
    output: task.output ?? null,
    error: task.error ?? null,
  };
}

export function taskMarkdown(task: WorkspaceTask): string {
  const record = taskExportRecord(task);
  const mode = record.executionMode === 'live' ? '실제 AI' : '시뮬레이션 (실제 AI 호출 없음)';
  return [
    '# Offis 작업 결과', '',
    `- 작업 ID: ${record.id}`, `- 실행 모드: ${mode}`,
    ...(record.project ? [`- 전체 채팅 프로젝트: ${record.project.id}`] : []),
    `- 담당 역할: ${record.requestedAgentTitle ?? roleNames[record.role] ?? record.role}`,
    ...(record.requestedAgentId ? [`- 지정 직원: ${record.requestedAgentName ?? record.requestedAgentId}`] : []),
    `- 상태: ${needsResultCheck(task) ? '결과 확인 필요' : statusNames[record.status] ?? record.status}`,
    `- 공급자 / 모델: ${record.provider ?? '해당 없음'} / ${record.model ?? '해당 없음'}`,
    `- 요청 시각: ${record.createdAt ?? '미기록'}`,
    `- 시작 시각: ${record.startedAt ?? '미기록'}`,
    `- 종료 시각: ${record.completedAt ?? '미기록'}`, '',
    '## 업무', '', record.description, '',
    ...(record.requestPrompt ? ['## 원래 요청', '', record.requestPrompt, ''] : []),
    ...(task.history?.length ? ['## 처리 이력', '', ...task.history.map(event => '- ' + historyLine(event)), ''] : []),
    '## 결과', '', record.output || '생성된 결과 없음', '',
    ...(record.error ? ['## 오류', '', record.error, ''] : []),
    'AI 응답은 검토가 필요한 초안입니다. 시뮬레이션 기록은 실제 업무 성과를 의미하지 않습니다.', '',
  ].join('\n');
}

function download(text: string, filename: string, contentType: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: contentType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class TaskWorkspace {
  private serverStatus: ServerStatus | null = null;
  private checking = false;
  private submitting = false;
  readonly openDirectory: ReturnType<typeof setupAgentPicker>;
  private selectedAgent?: AgentProfile;
  private lastSignature = '';
  private actionPending = new Set<string>();
  private detach: Array<() => void> = [];

  constructor(
    private orchestrator: Orchestrator,
    eventBus: IEventBus,
    private submitCommand: (command: string, agentId?: string) => Promise<boolean>,
    private logError: (message: string) => void,
  ) {
    this.openDirectory = setupAgentPicker(agent => {
      this.selectedAgent = agent;
      this.setBusy(this.submitting);
      this.setMessage(agent
        ? '선택한 직원 한 명이 담당합니다. 실제 AI 모드에서는 한 번 호출합니다.'
        : '여러 직원이 업무를 나눠 진행합니다.');
    });
    const form = document.getElementById('task-request-form');
    form?.addEventListener('submit', event => {
      event.preventDefault();
      void this.submitRequest();
    });
    document.getElementById('btn-check-connection')?.addEventListener('click', () => { void this.checkConnection(); });
    const lab = document.getElementById('lab-status-body');
    const refreshLab = () => { if (lab) void refreshLabStatus(lab); };
    document.getElementById('btn-lab-refresh')?.addEventListener('click', refreshLab);
    this.detach.push(() => document.getElementById('btn-lab-refresh')?.removeEventListener('click', refreshLab));
    refreshLab();
    document.getElementById('execution-mode')?.addEventListener('change', () => this.changeMode());
    document.getElementById('btn-export-tasks')?.addEventListener('click', () => {
      const tasks = this.orchestrator.getTaskService().getAllTasks();
      download(JSON.stringify({ format: 'offis-tasks-v1', exportedAt: new Date().toISOString(), tasks: tasks.map(taskExportRecord) }, null, 2), 'offis-task-results.json', 'application/json;charset=utf-8');
    });
    document.getElementById('btn-clear-tasks')?.addEventListener('click', () => {
      const service = this.orchestrator.getTaskService();
      if (!window.confirm(`업무 기록 ${service.getAllTasks().length}건을 지울까요? 지운 기록은 되돌릴 수 없습니다.`)) return;
      try {
        if (heldSourceIds(localStorage).size) {
          this.setMessage('대기 중인 지시가 이전 결과를 참조하고 있어 기록을 지우지 않았습니다. 대기함을 확인하세요.', true);
          return;
        }
        if (!removeRecords(localStorage, service.getAllTasks())) {
          this.setMessage('다른 창에서 변경되었거나 진행 중인 업무가 있어 지우지 않았습니다. 새로고침 후 확인하세요.', true);
          return;
        }
        service.clearFinished();
      } catch { warnStorage(); }
      this.refresh();
    });
    const warnStorage = () => {
      const warning = document.getElementById('storage-warning');
      if (warning) warning.textContent = '업무 기록을 읽거나 저장할 수 없습니다. 창을 닫기 전에 대시보드에서 결과를 저장하세요.';
    };
    try {
      this.detach.push(setupTaskSync(this.orchestrator.getTaskService(), localStorage, () => {
        this.refresh();
        eventBus.emit(EventType.TaskRecordsSynced, {});
      }, warnStorage));
    } catch { warnStorage(); }
    const save = (event: GameEvent<unknown>) => {
      const { task } = event.payload as { task: TaskInfo };
      if (!task.managedExecution || isRemoteTask(task)) return;
      try { saveRecord(localStorage, task); } catch {
        warnStorage();
      }
    };
    eventBus.on(EventType.TaskUpdated, save);
    this.detach.push(() => eventBus.off(EventType.TaskUpdated, save));
    document.querySelectorAll<HTMLButtonElement>('[data-task-example]').forEach(button => {
      button.addEventListener('click', () => {
        const input = document.getElementById('task-request-text') as HTMLTextAreaElement | null;
        if (input) {
          input.value = button.dataset.taskExample ?? '';
          input.focus();
        }
      });
    });
    const refresh = () => this.refresh();
    for (const type of [EventType.TasksParsed, EventType.TaskAssigned, EventType.TaskUpdated, EventType.TaskCompleted, EventType.TaskFailed]) {
      eventBus.on(type, refresh);
      this.detach.push(() => eventBus.off(type, refresh));
    }
    this.renderConnection();
    this.refresh();
    const lifecycleTimer = window.setInterval(() => this.refreshLifecycleDisplays(), 5000);
    this.detach.push(() => window.clearInterval(lifecycleTimer));
    void this.checkConnection();
  }

  setBusy(busy: boolean): void {
    this.submitting = busy;
    const submit = document.getElementById('btn-task-submit') as HTMLButtonElement | null;
    if (submit) {
      submit.disabled = busy;
      submit.textContent = busy ? '요청 처리 중…'
        : this.selectedAgent ? `${this.selectedAgent.name}에게 맡기기` : '업무 시작';
    }
    const form = document.getElementById('task-request-form');
    form?.setAttribute('aria-busy', String(busy));
    this.renderConnection();
  }

  setMessage(message: string, error = false): void {
    const node = document.getElementById('task-request-message');
    if (node) {
      node.textContent = message;
      node.classList.toggle('is-error', error);
    }
  }

  private async submitRequest(): Promise<void> {
    const input = document.getElementById('task-request-text') as HTMLTextAreaElement | null;
    const command = input?.value.trim() ?? '';
    if (!command || this.submitting) return;
    const success = await this.submitCommand(command, this.selectedAgent?.id);
    if (success && input && input.value.trim() === command) input.value = '';
  }

  private async checkConnection(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    this.renderConnection();
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch('/api/offis/status', { signal: controller.signal, cache: 'no-store' });
      if (!response.ok) throw new Error(`서버 상태 확인 실패 (HTTP ${response.status})`);
      const data: unknown = await response.json();
      if (!data || typeof data !== 'object' || typeof (data as ServerStatus).configured !== 'boolean') {
        throw new Error('서버 상태 응답 형식이 올바르지 않습니다.');
      }
      const status = data as ServerStatus;
      this.serverStatus = {
        configured: status.configured && typeof status.provider === 'string' && status.provider.length > 0,
        provider: typeof status.provider === 'string' ? status.provider : null,
        model: typeof status.model === 'string' ? status.model : null,
        error: typeof status.error === 'string' ? status.error : undefined,
      };
    } catch (error) {
      this.serverStatus = {
        configured: false, provider: null, model: null,
        error: error instanceof Error && error.name === 'AbortError'
          ? '설정 확인 시간이 초과되었습니다. 로컬 서버 실행 상태를 확인하세요.'
          : 'AI 서버에 연결할 수 없습니다. 실행 안내에 따라 로컬 서버를 시작한 뒤 다시 확인하세요.',
      };
    } finally {
      clearTimeout(timeout);
      this.checking = false;
      this.renderConnection();
    }
  }

  private changeMode(): void {
    const select = document.getElementById('execution-mode') as HTMLSelectElement | null;
    if (!select) return;
    try {
      if (this.submitting) throw new Error('요청을 처리하는 동안에는 실행 모드를 변경할 수 없습니다.');
      if (select.value === 'live') {
        if (!this.serverStatus?.configured) throw new Error('서버 설정을 먼저 확인하세요.');
        this.orchestrator.configureLLM({ provider: 'server', model: this.serverStatus.model ?? undefined });
      } else {
        this.orchestrator.configureLLM({ provider: 'mock' });
      }
      auditTrail.log('config_change', 'execution_mode', select.value, { text: select.value === 'live' ? '실제 AI' : '시뮬레이션' });
      this.setMessage(select.value === 'live' ? '실제 AI 모드입니다. 업무를 보내면 설정된 API 사용량이 발생합니다.' : '시뮬레이션 모드입니다. 실제 AI를 호출하지 않습니다.');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setMessage(message, true);
      this.logError(message);
    } finally {
      this.renderConnection();
    }
  }

  private renderConnection(): void {
    const mode = this.orchestrator.getLLMStatus().mode === 'live' ? 'live' : 'demo';
    const select = document.getElementById('execution-mode') as HTMLSelectElement | null;
    if (select) {
      select.value = mode;
      select.disabled = this.submitting;
      const live = select.querySelector<HTMLOptionElement>('option[value="live"]');
      if (live) live.disabled = !this.serverStatus?.configured && mode !== 'live';
    }
    const badge = document.getElementById('execution-mode-badge');
    if (badge) {
      badge.textContent = mode === 'live' ? '실제 AI' : '시뮬레이션';
      badge.dataset.mode = mode;
    }
    const notice = document.getElementById('execution-mode-notice');
    if (notice) notice.textContent = mode === 'live'
      ? '역할별 AI 초안을 생성합니다. 결과 본문을 확인하고 필요한 파일을 저장하세요.'
      : '직원의 이동과 업무 배분을 체험합니다. 시뮬레이션 결과는 실제 AI 작업이 아닙니다.';
    const check = document.getElementById('btn-check-connection') as HTMLButtonElement | null;
    if (check) {
      check.disabled = this.checking;
      check.textContent = this.checking ? '확인 중…' : '서버 설정 확인';
    }
    const connection = document.getElementById('connection-status');
    if (connection) {
      if (this.checking) connection.textContent = '서버 설정을 확인하고 있습니다.';
      else if (this.serverStatus?.configured) {
        const serverStatus = this.serverStatus;
        const calls = (this.orchestrator.getTaskService().getAllTasks() as WorkspaceTask[])
          .filter(task => task.executionMode === 'live' && task.completedAt
            && task.provider === serverStatus.provider
            && (!serverStatus.model || task.model === serverStatus.model))
          .sort((a, b) => b.completedAt! - a.completedAt!);
        const last = calls[0];
        const outcome = last && needsResultCheck(last) ? '최근 업무 결과 확인 필요' : last?.status === TaskStatus.Completed && last.output?.trim()
          ? '최근 응답 수신됨'
          : last?.status === TaskStatus.Failed ? '최근 업무 실패·취소 · 오류 확인' : '설정됨, 응답 확인 전';
        connection.textContent = `${this.serverStatus.provider} · ${this.serverStatus.model ?? '서버 기본 모델'} · ${outcome}`;
      } else connection.textContent = this.serverStatus?.error || 'API 설정이 필요합니다. 실행 안내의 서버 설정을 완료한 뒤 다시 확인하세요.';
    }
  }

  refresh(): void {
    const tasks = this.orchestrator.getTaskService().getAllTasks() as WorkspaceTask[];
    this.renderConnection();
    const signature = JSON.stringify(tasks.map(task => [task.id, task.status, isRemoteTask(task), task.history, task.output, task.error, task.assignedAgentId, task.startedAt, task.completedAt]));
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;
    const list = document.getElementById('task-results');
    if (!list) return;
    const openIds = new Set(Array.from(list.querySelectorAll<HTMLDetailsElement>('.task-output[open]')).map(node => node.dataset.taskId));
    const histories = new Set(Array.from(list.querySelectorAll<HTMLDetailsElement>('.task-history[open]')).map(node => node.dataset.taskId));
    list.replaceChildren();
    if (!tasks.length) {
      list.appendChild(element('p', 'task-empty', '첫 업무를 입력하세요. 담당 직원과 결과가 여기에 표시됩니다.'));
    } else {
      for (const task of [...tasks].reverse()) list.appendChild(this.taskCard(task, openIds.has(task.id), histories.has(task.id)));
    }
    const exportButton = document.getElementById('btn-export-tasks') as HTMLButtonElement | null;
    if (exportButton) exportButton.disabled = tasks.length === 0;
    const clearButton = document.getElementById('btn-clear-tasks') as HTMLButtonElement | null;
    if (clearButton) clearButton.disabled = !tasks.length || tasks.some(task => ![TaskStatus.Completed, TaskStatus.Failed].includes(task.status));
    const summary = document.getElementById('task-results-summary');
    if (summary) {
      const stats = getTaskMetrics(tasks);
      const unchecked = tasks.filter(t => t.executionMode === 'live' && needsResultCheck(t)).length;
      summary.textContent = `실제 AI ${stats.total}건 · 결과 ${stats.completed}건 · 실패 ${stats.failed}건${unchecked ? ` · 확인 필요 ${unchecked}건` : ''} · 시뮬레이션 ${stats.demo}건`;
    }
  }

  private refreshLifecycleDisplays(): void {
    const tasks = this.orchestrator.getTaskService().getAllTasks() as WorkspaceTask[];
    const byId = new Map(tasks.map(task => [task.id, task]));
    document.querySelectorAll<HTMLElement>('#task-results .task-card').forEach(card => {
      const task = byId.get(card.dataset.taskId ?? '');
      const target = card.querySelector<HTMLElement>('.task-lifecycle-display');
      if (task && target) this.updateLifecycleDisplay(target, task);
    });
  }

  private updateLifecycleDisplay(target: HTMLElement, task: WorkspaceTask): void {
    const view = taskLifecycleDisplay(task, isRemoteTask(task));
    const lines = [view.lastEvent, view.waiting, view.caution].filter(Boolean);
    const signature = lines.join('\n');
    if (target.dataset.lifecycleSignature === signature) return;
    target.dataset.lifecycleSignature = signature;
    target.replaceChildren(...lines.map(line => element('p', 'task-card-role', line)));
  }

  private taskCard(task: WorkspaceTask, wasOpen: boolean, historyOpen: boolean): HTMLElement {
    const mode = task.executionMode ?? 'demo';
    const card = element('article', 'task-card');
    card.dataset.status = task.status;
    card.dataset.taskId = task.id;
    const meta = element('div', 'task-card-meta');
    meta.appendChild(element('span', `task-mode task-mode-${mode}`, mode === 'live' ? '실제 AI' : '시뮬레이션'));
    let status = needsResultCheck(task) ? '결과 확인 필요' : statusNames[task.status] ?? task.status;
    if (mode === 'demo' && task.status === TaskStatus.Completed) status = '시뮬레이션 종료';
    if (mode === 'live' && task.status === TaskStatus.Completed && !task.output?.trim()) status = '결과 없음 · 확인 필요';
    if (mode === 'live' && task.status === TaskStatus.InProgress) {
      status = taskLifecycleDisplay(task, isRemoteTask(task)).waiting ? 'AI 응답 대기' : '실행 상태 확인 필요';
    }
    if (isRemoteTask(task)) status = '다른 창 기록 · ' + status;
    meta.appendChild(element('span', 'task-card-status', status));
    card.appendChild(meta);
    card.appendChild(element('h3', 'task-card-title', task.description));
    const profile = task.requestedAgentId ? getProfile(task.requestedAgentId) : undefined;
    card.appendChild(element('p', 'task-card-role', profile
      ? `${profile.name} · ${profile.title} · ${task.project ? '전체 채팅' : '직접 배정'}`
      : `${roleNames[task.requiredRole] ?? task.requiredRole}${task.assignedAgentId ? ` · ${task.assignedAgentId}` : ''}`));
    if (task.dependencyTaskIds?.length) card.appendChild(element('p', 'task-card-role', `선행 업무 ${task.dependencyTaskIds.length}건`));
    if (task.error) card.appendChild(element('p', 'task-card-error', task.error));
    if (task.output) {
      const details = element('details', 'task-output');
      details.dataset.taskId = task.id;
      details.open = wasOpen;
      details.appendChild(element('summary', '', mode === 'live' ? '결과 본문 보기' : '시뮬레이션 기록 보기'));
      // Model output is untrusted text, never HTML.
      details.appendChild(element('pre', 'task-output-text', task.output));
      card.appendChild(details);
    } else if (task.status === TaskStatus.Completed && mode === 'demo') {
      card.appendChild(element('p', 'task-card-role', '배분·이동 시뮬레이션이 끝났습니다. 실제 AI 결과는 없습니다.'));
    }
    if (mode === 'live') {
      const lifecycleDisplay = element('div', 'task-lifecycle-display');
      this.updateLifecycleDisplay(lifecycleDisplay, task);
      card.appendChild(lifecycleDisplay);
    }
    appendHistory(card, task, historyOpen);
    const actions = element('div', 'task-card-actions');
    const addButton = (label: string, action: () => void, disabled = false) => {
      const button = element('button', 'workspace-button', label);
      button.type = 'button';
      button.disabled = disabled;
      button.addEventListener('click', action);
      actions.appendChild(button);
    };
    const fileStem = `offis-${task.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    addButton('Markdown 저장', () => download(taskMarkdown(task), `${fileStem}.md`, 'text/markdown;charset=utf-8'));
    addButton('JSON 저장', () => download(JSON.stringify(taskExportRecord(task), null, 2), `${fileStem}.json`, 'application/json;charset=utf-8'));
    if (!isRemoteTask(task) && [TaskStatus.Pending, TaskStatus.Assigned, TaskStatus.InProgress].includes(task.status)) {
      addButton('취소', () => { void this.taskAction(task.id, 'cancel'); }, this.actionPending.has(task.id));
    } else if (task.status === TaskStatus.Failed || ['cancelled', 'canceled'].includes(task.status)) {
      addButton(task.project ? '팀 작업 이어가기' : '재시도', () => { void this.taskAction(task.id, 'retry'); }, this.actionPending.has(task.id));
    }
    card.appendChild(actions);
    return card;
  }

  async retry(id: string): Promise<void> {
    const task = this.orchestrator.getTaskService().getTask(id);
    if (!task || task.status !== TaskStatus.Failed) return;
    if (task.project) return this.retryProject(task.project.id);
    if (!await canRetryRecords(localStorage, [task], () => this.orchestrator.retryTask(id))) {
      throw new Error('다른 창에서 처리 중이거나 결과가 변경되었습니다. 새로고침해 확인하세요.');
    }
  }

  async retryProject(projectId: string): Promise<void> {
    const failed = this.orchestrator.getTaskService().getAllTasks().filter(task =>
      task.project?.id === projectId && task.status === TaskStatus.Failed);
    if (!failed.length) return;
    if (!await canRetryRecords(localStorage, failed, () => this.orchestrator.retryProject(projectId))) {
      throw new Error('다른 창에서 처리 중이거나 결과가 변경되었습니다. 새로고침해 확인하세요.');
    }
  }

  private async taskAction(id: string, action: 'cancel' | 'retry'): Promise<void> {
    if (this.actionPending.has(id)) return;
    this.actionPending.add(id);
    try {
      if (action === 'cancel') await this.orchestrator.cancelTask(id);
      else await this.retry(id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setMessage(message, true);
      this.logError(message);
    } finally {
      this.actionPending.delete(id);
      this.lastSignature = '';
      this.refresh();
    }
  }

  destroy(): void {
    this.detach.forEach(unsubscribe => unsubscribe());
  }
}
