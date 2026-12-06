import { EventType, AgentState, IEventBus, TaskInfo } from '../types';
import { AgentManager } from '../agent/AgentManager';
import { HUDManager } from '../ui/HUDManager';
import { SoundManager } from './SoundManager';
import { ToastManager } from './ToastManager';
import { ChatSystem } from './ChatSystem';
import { ParticleSystem } from '../rendering/ParticleSystem';
import { TaskProgressRenderer } from '../rendering/TaskProgressRenderer';

export function setupAllEventHandlers(
  eventBus: IEventBus,
  agentManager: AgentManager,
  hud: HUDManager,
  sound: SoundManager,
  toast: ToastManager,
  chat: ChatSystem,
  particle: ParticleSystem,
  taskProgress: TaskProgressRenderer,
  runDebateWithVisualization?: (sessionId: string) => Promise<void>,
  getTask?: (taskId: string) => TaskInfo | undefined,
): void {
  
  eventBus.on(EventType.CommandReceived, (event) => {
    try {
      const { prompt } = event.payload as { prompt: string };
      if (prompt.startsWith('/github')) {
        hud.logGitHub(`Starting workflow: ${prompt}`);
      } else {
        hud.logUser(prompt);
      }
    } catch (e) {
      console.error('[EventBus] Error in CommandReceived handler:', e);
    }
  });

  eventBus.on(EventType.TasksParsed, (event) => {
    try {
      const { tasks } = event.payload as { tasks: any[] };
      hud.logSystem(`업무 ${tasks.length}건을 생성했습니다. 작업 목록에서 상태와 결과를 확인하세요.`, 'system');
    } catch (e) {
      console.error('[EventBus] Error in TasksParsed handler:', e);
    }
  });

  eventBus.on(EventType.TaskAssigned, (event) => {
    try {
      const { agentId, taskDescription, taskId } = event.payload as { agentId: string; taskDescription: string; taskId?: string };
      const agent = agentManager.getAgent(agentId);
      if (agent) {
        const snap = agent.getSnapshot();
        hud.logSystem(`Assigned to ${agent.name}: "${taskDescription.substring(0, 30)}..."`, 'success');
        sound.playTaskAssigned();
        toast.info('Task Assigned', `${agent.name}: ${taskDescription.substring(0, 40)}`, 3000);
        const mode = taskId && getTask?.(taskId)?.executionMode === 'live' ? '실제 AI' : '시뮬레이션';
        chat.sendSystemMessage(`[${mode}] ${agent.name}(${snap.role})에게 "${taskDescription.substring(0, 40)}" 배정`);
        
        if (taskId) {
          taskProgress.addProgress(taskId, agentId, taskDescription.substring(0, 20), snap.position);
        }
      }
    } catch (e) {
      console.error('[EventBus] Error in TaskAssigned handler:', e);
    }
  });

  eventBus.on(EventType.AgentStateChanged, (event) => {
    try {
      const { agentId, newState } = event.payload as { agentId: string; newState: AgentState };
      const agent = agentManager.getAgent(agentId);
      if (agent && newState === AgentState.Working) {
        chat.sendMessage(agentId, agent.name, agent.role, '작업 자리로 이동했습니다. 실행 상태는 업무 카드에서 확인하세요.');
      }
    } catch (e) {
      console.error('[EventBus] Error in AgentStateChanged handler:', e);
    }
  });

  eventBus.on(EventType.AgentTalked, (event) => {
    try {
      const { message } = event.payload as { message: string };
      hud.logSystem(`에이전트 발언: ${message}`, 'info');
    } catch (e) {
      console.error('[EventBus] Error in AgentTalked handler:', e);
    }
  });

  eventBus.on(EventType.TechnicalDebateTriggered, (event) => {
    try {
      const { sessionId } = event.payload as { sessionId: string };
      if (runDebateWithVisualization) {
        runDebateWithVisualization(sessionId).catch(err => {
          console.error('[EventBus] runDebateWithVisualization rejected:', err);
        });
      }
    } catch (e) {
      console.error('[EventBus] Error in TechnicalDebateTriggered handler:', e);
    }
  });

  eventBus.on(EventType.TaskCompleted, (event) => {
    try {
      const { agentId, taskId } = event.payload as { agentId: string; taskId: string };
      const agent = agentManager.getAgent(agentId);
      const task = getTask?.(taskId);
      const live = task?.executionMode === 'live';
      if (live && !task?.output?.trim()) {
        hud.logError(`업무 ${taskId}: 완료 신호가 왔지만 결과 본문이 없습니다.`);
        return;
      }
      const label = live ? 'AI 응답 수신' : '시뮬레이션 종료';
      hud.logSystem(`${label}: ${agent?.name ?? agentId}`, live ? 'success' : 'info');
      if (agent) {
        sound.playTaskComplete();
        toast.success(label, `${agent.name} · 작업 목록에서 결과 확인`);
        chat.sendMessage(agentId, agent.name, agent.role, live ? 'AI 초안을 받았습니다. 작업 목록에서 결과를 검토하세요.' : '시뮬레이션이 끝났습니다. 실제 AI를 호출하지 않았습니다.');
        
        const snap = agent.getSnapshot();
        particle.emitSparkle(snap.position, 0x3fb950, 15);
        
      }
      if (taskId) taskProgress.removeProgress(taskId);
    } catch (e) {
      console.error('[EventBus] Error in TaskCompleted handler:', e);
    }
  });

  eventBus.on(EventType.AgentArrived, (event) => {
    try {
      const { agentId } = event.payload as { agentId: string };
      const agent = agentManager.getAgent(agentId);
      if (agent) {
        particle.emitPuff(agent.getSnapshot().position);
      }
    } catch (e) {
      console.error('[EventBus] Error in AgentArrived handler:', e);
    }
  });

  eventBus.on(EventType.TaskFailed, (event) => {
    try {
      const { agentId, taskId, reason } = event.payload as { agentId: string; taskId: string; reason?: string };
      const agent = agentManager.getAgent(agentId);
      const message = reason || getTask?.(taskId)?.error || '실패 원인을 확인할 수 없습니다.';
      const name = agent?.name ?? (agentId === 'system' ? '시스템' : agentId ?? '업무');
      hud.logError(`${name}: ${message}`);
      toast.error('업무 실패', `${name}: ${message}`);
      chat.sendSystemMessage(`업무 실패 · ${name}: ${message}`);
      if (taskId) taskProgress.removeProgress(taskId);
    } catch (e) {
      console.error('[EventBus] Error in TaskFailed handler:', e);
    }
  });
}
