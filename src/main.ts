import * as PIXI from 'pixi.js';

// Diagnostic: Global error handler to see silent crashes
window.onerror = (msg, url, line, col, error) => {
  const log = document.createElement('div');
  log.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;background:red;color:white;padding:10px;font-family:monospace;';
  log.textContent = `CRASH: ${msg} at ${line}:${col}`;
  document.body.appendChild(log);
  return false;
};

console.log('Offis Boot Sequence Started');
import { 
  AgentRole, 
  AgentState, 
  EventType, 
  GameEvent, 
  IEventBus, 
  TaskPriority, 
  TaskStatus 
} from './types';

// Core Systems
import { EventBus } from './core/EventBus';
import { CLIEngine } from './core/CLIEngine';
import { Orchestrator } from './core/Orchestrator';
import { AgentManager } from './agent/AgentManager';
import { Tilemap } from './spatial/Tilemap';
import { Pathfinder } from './spatial/Pathfinder';

// Rendering
import { TilemapRenderer } from './rendering/TilemapRenderer';
import { AgentRenderer } from './rendering/AgentRenderer';
import { CameraController } from './rendering/CameraController';
import { ParticleSystem } from './rendering/ParticleSystem';
import { SpeechBubbleRenderer } from './rendering/SpeechBubbleRenderer';
import { TaskProgressRenderer } from './rendering/TaskProgressRenderer';
import { MeetingRoomRenderer } from './rendering/MeetingRoomRenderer';
import { AgentSelectionSystem } from './rendering/AgentSelectionSystem';
import { MinimapRenderer } from './rendering/MinimapRenderer';
import { PerformanceOverlay } from './rendering/PerformanceOverlay';
import { StatsChartRenderer } from './rendering/StatsChartRenderer';

// Services & UI
import { SoundManager } from './core/SoundManager';
import { ToastManager } from './core/ToastManager';
import { ChatSystem } from './core/ChatSystem';
import { GroupChat } from './core/GroupChat';
import { DebateManager } from './debate/DebateManager';
import { RunnerManager } from './debate/RunnerManager';
import { GitHubService } from './services/GitHubService';
import { CollaborationSystem } from './agent/CollaborationSystem';

// Refactored Modules
import { INITIAL_AGENTS, REVIEW_AGENTS } from './agent/AgentData';
import { registerAllCommands } from './core/CLICommandRegistry';
import { setupAllEventHandlers } from './core/AppEventHandlers';
import { logger } from './core/Logger';
import { recordTaskHistory, registerToolCommands } from './core/ToolCommands';
import { setupTeamOffice } from './ui/TeamOffice';
import { mountVideoStudio } from './video/Menu';
import { HUDManager } from './ui/HUDManager';
import { TaskWorkspace, getTaskMetrics } from './ui/TaskWorkspace';

// Constants
const TILE_SIZE = 32;
const MAP_WIDTH = 60;
const MAP_HEIGHT = 40;
const MINIMAP_WIDTH = 180;
const MINIMAP_HEIGHT = 120;
const CHART_WIDTH = 320;
const OVERLAY_MARGIN = 12;

export class PixelOfficeApp {
  private app!: PIXI.Application;
  private eventBus!: EventBus;
  private cliEngine!: CLIEngine;
  private orchestrator!: Orchestrator;
  private agentManager!: AgentManager;
  private tilemap!: Tilemap;
  private pathfinder!: Pathfinder;

  private tilemapRenderer!: TilemapRenderer;
  private agentRenderer!: AgentRenderer;
  private camera!: CameraController;
  private particleSystem!: ParticleSystem;
  private speechBubbleRenderer!: SpeechBubbleRenderer;
  private taskProgressRenderer!: TaskProgressRenderer;
  private meetingRoomRenderer!: MeetingRoomRenderer;
  private agentSelection!: AgentSelectionSystem;
  private minimap!: MinimapRenderer;
  private performanceOverlay!: PerformanceOverlay;
  private statsChart!: StatsChartRenderer;

  private soundManager!: SoundManager;
  private toastManager!: ToastManager;
  private hud!: HUDManager;
  private taskWorkspace!: TaskWorkspace;
  private submitting = false;
  private chatSystem!: ChatSystem;
  private groupChat!: GroupChat;
  private collaborationSystem!: CollaborationSystem;
  private debateManager!: DebateManager;
  private runnerManager!: RunnerManager;
  private gitHubService!: GitHubService;

  private rootContainer!: PIXI.Container;

  constructor() {
    this.initSystems();
    this.initRendering();
    this.initUI();
    this.setupIntegration();
    this.startLoop();
  }

  private initSystems(): void {
    this.eventBus = new EventBus();
    this.tilemap = new Tilemap(MAP_WIDTH, MAP_HEIGHT);
    this.pathfinder = new Pathfinder(this.tilemap);
    
    // BUG FIX: debateManager/runnerManager must be initialized before Orchestrator
    this.gitHubService = new GitHubService();
    this.agentManager = new AgentManager(this.tilemap, this.pathfinder, this.eventBus);
    this.debateManager = new DebateManager();
    this.runnerManager = new RunnerManager();
    // Opening the office never starts a paid provider call.
    this.orchestrator = new Orchestrator(this.agentManager, this.eventBus, this.tilemap, this.gitHubService, this.debateManager, { provider: 'mock' });

    this.cliEngine = new CLIEngine();
    this.soundManager = new SoundManager();
    this.toastManager = new ToastManager();
    // BUG FIX: ChatSystem has no-arg constructor
    this.chatSystem = new ChatSystem();
    // BUG FIX: CollaborationSystem takes (agentManager, eventBus) — fixed arg order
    this.collaborationSystem = new CollaborationSystem(this.agentManager, this.eventBus);

    // Start Orchestrator's automatic assignment loop
    this.orchestrator.startDispatchLoop(2000);
  }

  private initRendering(): void {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const gameArea = document.getElementById('game-area') as HTMLElement;
    const w = gameArea?.clientWidth || window.innerWidth - 520;
    const h = gameArea?.clientHeight || window.innerHeight - 100;
    
    this.app = new PIXI.Application({
      view: canvas,
      width: w,
      height: h,
      backgroundColor: 0x05070a,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
      backgroundAlpha: 0,
    });

    this.rootContainer = new PIXI.Container();
    this.app.stage.addChild(this.rootContainer);

    this.camera = new CameraController(this.rootContainer, w, h);
    this.resetView();
    this.tilemapRenderer = new TilemapRenderer(this.rootContainer, this.app.renderer);
    const agentLayer = new PIXI.Container();
    this.agentRenderer = new AgentRenderer(agentLayer, this.app.renderer);
    this.particleSystem = new ParticleSystem(this.rootContainer, this.app.renderer);
    this.speechBubbleRenderer = new SpeechBubbleRenderer(this.rootContainer);
    this.taskProgressRenderer = new TaskProgressRenderer(this.rootContainer);

    this.tilemapRenderer.renderMap(this.tilemap);

    // Meeting rooms — registered at map tile coordinates
    this.meetingRoomRenderer = new MeetingRoomRenderer(this.rootContainer, this.app.renderer);
    // Conference area at tile (12, 3), smaller room at (24, 3)
    this.meetingRoomRenderer.addMeetingRoom('main-conf', { col: 12, row: 3 });
    this.meetingRoomRenderer.addMeetingRoom('video-room', { col: 24, row: 3 });

    // 직원 그림은 나중에 추가되므로 별도 층에 두어야 선택 팝업이 가려지지 않는다.
    this.rootContainer.addChild(agentLayer);
    this.agentSelection = new AgentSelectionSystem(this.rootContainer, this.eventBus);
    this.agentSelection.setupInteraction(this.app);

    // 카메라와 함께 움직이지 않도록 stage에 바로 올린다. AgentSelectionSystem이
    // stage의 첫 번째 자식을 지도로 쓰므로 rootContainer 뒤에 추가해야 한다.
    this.minimap = new MinimapRenderer(this.app.stage, MINIMAP_WIDTH, MINIMAP_HEIGHT);
    this.minimap.renderMap(this.tilemap);
    this.performanceOverlay = new PerformanceOverlay(this.app.stage);
    this.performanceOverlay.toggle(); // 처음에는 숨기고 /perf로 켠다
    this.statsChart = new StatsChartRenderer(this.app.stage);
    this.positionOverlays(w, h);
  }

  private positionOverlays(width: number, height: number): void {
    this.minimap.setPosition(OVERLAY_MARGIN, height - MINIMAP_HEIGHT - OVERLAY_MARGIN);
    this.performanceOverlay.setPosition(OVERLAY_MARGIN, OVERLAY_MARGIN);
    this.statsChart.setPosition(width - CHART_WIDTH - OVERLAY_MARGIN, OVERLAY_MARGIN);
  }

  /** Put the map's top-left corner, where the desks are, in the corner of the view. */
  private resetView(): void {
    this.camera.setZoom(1);
    this.camera.centerOn(this.app.screen.width / 2, this.app.screen.height / 2);
  }

  private initUI(): void {
    this.hud = new HUDManager();
    
    // Resize handler for 3-column layout
    const gameArea = document.getElementById('game-area');
    const resizeObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          this.app.renderer.resize(width, height);
          this.camera.updateScreenSize(width, height);
          this.positionOverlays(width, height);
        }
      }
    });
    if (gameArea) resizeObserver.observe(gameArea);
    
    window.addEventListener('resize', () => {
      // fallback
      const w = gameArea?.clientWidth || window.innerWidth - 520;
      const h = gameArea?.clientHeight || window.innerHeight - 100;
      this.app.renderer.resize(w, h);
      this.camera.updateScreenSize(w, h);
      this.positionOverlays(w, h);
    });
  }

  private setupIntegration(): void {
    // 1. Initial Agents
    INITIAL_AGENTS.forEach(config => this.agentManager.createAgent(config));
    REVIEW_AGENTS.forEach(config => this.agentManager.createAgent(config));

    // 2. Event Handlers
    setupAllEventHandlers(
      this.eventBus, 
      this.agentManager, 
      this.hud, 
      this.soundManager, 
      this.toastManager, 
      this.chatSystem,
      this.particleSystem,
      this.taskProgressRenderer,
      (id) => this.runDebateWithVisualization(id),
      (id) => this.orchestrator.getTaskService().getTask(id)
    );

    recordTaskHistory(this.eventBus, id => this.orchestrator.getTaskService().getTask(id));
    window.addEventListener('error', event => logger.fatal('앱', event.message));
    window.addEventListener('unhandledrejection', event => logger.error('앱', String(event.reason)));
    this.eventBus.on<{ agentId: string }>(EventType.CameraFollow, ({ payload }) => {
      const agent = this.agentManager.getAgent(payload.agentId);
      if (agent) this.camera.followPosition(agent.getPosition());
    });
    this.agentSelection.onSelect(id => { if (id === null) this.camera.clearFollow(); });

    // 3. CLI Commands
    registerAllCommands({
      agentManager: this.agentManager,
      orchestrator: this.orchestrator,
      tilemap: this.tilemap,
      tilemapRenderer: this.tilemapRenderer,
      camera: this.camera,
      soundManager: this.soundManager,
      toastManager: this.toastManager,
      collaborationSystem: this.collaborationSystem,
      chatSystem: this.chatSystem,
      debateManager: this.debateManager,
      runnerManager: this.runnerManager,
      gitHubService: this.gitHubService,
      cliEngine: this.cliEngine,
      particleSystem: this.particleSystem,
      meetingRoomRenderer: this.meetingRoomRenderer,
      logSystem: (msg, type) => this.hud.logSystem(msg, type),
      logUser: (msg) => this.hud.logUser(msg),
      logError: (msg) => this.hud.logError(msg),
      runDebateWithVisualization: async (id) => this.runDebateWithVisualization(id),
      startCodeReview: async (code, project) => {
        const session = await this.debateManager.startDebate(code, project);
        await this.runDebateWithVisualization(session.id);
      },
      updateTestDashboard: () => {
        const metrics = getTaskMetrics(this.orchestrator.getTaskService().getAllTasks());
        this.hud.updateTestDashboard({
          total: metrics.total,
          successRate: metrics.successRate,
          avgTime: metrics.averageTime,
          schedules: [],
        });
      }
    });

    registerToolCommands({ cliEngine: this.cliEngine, gitHubService: this.gitHubService }, {
      togglePerformance: () => this.performanceOverlay.toggle(),
      toggleCharts: () => this.statsChart.toggle(),
    });

    this.taskWorkspace = new TaskWorkspace(
      this.orchestrator,
      this.eventBus,
      (command, agentId) => this.submitCommand(command, agentId),
      message => this.hud.logError(message),
    );
    this.chatSystem.onMessage(message => this.hud.appendChatMessage(message));
    this.groupChat = new GroupChat({
      members: [...INITIAL_AGENTS, ...REVIEW_AGENTS],
      complete: (prompt, system, signal) => this.orchestrator.completeChat(prompt, system, signal),
      getMode: () => this.orchestrator.getLLMStatus().mode,
      onMessage: (member, text) => {
        this.chatSystem.sendMessage(member?.id ?? 'user', member?.name ?? '나', member?.role ?? 'user', text);
        const position = member && this.agentManager.getAgent(member.id)?.getSnapshot().position;
        if (position) {
          const line = text.length > 60 ? `${text.slice(0, 60)}…` : text;
          // One id: only the latest speaker has a bubble, so neighbours stay visible.
          this.speechBubbleRenderer.addBubble('group-chat', member.id, line, position, 0xffffff, 6000);
        }
      },
      onNotice: text => this.chatSystem.sendSystemMessage(text),
      onTyping: member => this.hud.setChatStatus(member ? `${member.name} 답하는 중…` : '', !!member),
    });
    this.setupDOMListeners();
    setupTeamOffice(this.orchestrator, this.eventBus, this.taskWorkspace, dashboard => {
      // The hidden pixel dashboard still advances its agents, without rendering the entire scene.
      this.app.stage.visible = dashboard;
      this.app.ticker.maxFPS = dashboard ? 0 : 12;
    });
    mountVideoStudio();
  }

  private setupDOMListeners(): void {
    const input = document.getElementById('cli-input') as HTMLInputElement;
    const submitBtn = document.getElementById('btn-submit');
    const submitFrom = async (field: HTMLInputElement | null) => {
      const command = field?.value.trim() ?? '';
      if (!command) return;
      const accepted = await this.submitCommand(command);
      // Preserve failed requests and text typed while the prior request ran.
      if (accepted && field && field.value.trim() === command) field.value = '';
    };

    submitBtn?.addEventListener('click', () => { void submitFrom(input); });
    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        void submitFrom(input);
      }
    });
    const chatInput = document.getElementById('chat-input') as HTMLInputElement | null;
    const sendChat = async () => {
      const text = chatInput?.value.trim() ?? '';
      // Without a mention the chat box still files a task, as before.
      if (!chatInput || (!text.startsWith('@') && !this.groupChat.mentions(text).length)) return submitFrom(chatInput);
      chatInput.value = '';
      // The room refused the message (busy, unknown name): give the text back.
      if (!await this.runChat(() => this.groupChat.send(text)) && !chatInput.value) chatInput.value = text;
    };
    document.getElementById('btn-send-chat')?.addEventListener('click', () => { void sendChat(); });
    document.getElementById('btn-chat-summary')?.addEventListener('click', () => { void this.runChat(() => this.groupChat.summarize()); });
    document.getElementById('btn-chat-stop')?.addEventListener('click', () => this.groupChat.stop());
    document.querySelectorAll<HTMLButtonElement>('[data-mention]').forEach(button => {
      button.addEventListener('click', () => {
        if (!chatInput) return;
        chatInput.value = `${button.dataset.mention} ${chatInput.value}`;
        chatInput.focus();
      });
    });
    chatInput?.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        void sendChat();
      }
    });
    document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
      const light = document.documentElement.dataset.theme !== 'light';
      document.documentElement.dataset.theme = light ? 'light' : 'dark';
      const icon = document.getElementById('theme-icon');
      if (icon) icon.textContent = light ? '☀️' : '🌙';
    });
    document.getElementById('btn-zoom-in')?.addEventListener('click', () => this.camera.setZoom(this.camera.getZoom() + 0.2));
    document.getElementById('btn-zoom-out')?.addEventListener('click', () => this.camera.setZoom(this.camera.getZoom() - 0.2));
    document.getElementById('btn-zoom-reset')?.addEventListener('click', () => this.resetView());
  }

  private async runChat(action: () => Promise<void>): Promise<boolean> {
    try {
      await action();
      return true;
    } catch (error) {
      this.chatSystem.sendSystemMessage(error instanceof Error ? error.message : String(error));
      return false;
    }
  }

  private async submitCommand(raw: string, agentId?: string): Promise<boolean> {
    const command = raw.trim();
    if (!command || this.submitting) return false;
    this.submitting = true;
    this.taskWorkspace?.setBusy(true);
    this.taskWorkspace?.setMessage('요청을 처리하고 있습니다…');
    for (const id of ['btn-submit', 'btn-send-chat']) {
      const button = document.getElementById(id) as HTMLButtonElement | null;
      if (button) button.disabled = true;
    }
    try {
      if (!agentId && command.startsWith('/')) {
        const result = await this.cliEngine.execute(command);
        if (result.output) result.output.split('\n').forEach(line => this.hud.logSystem(line, result.type));
        if (result.type === 'error') {
          this.taskWorkspace.setMessage(result.output, true);
          return false;
        }
        this.taskWorkspace.setMessage('명령을 처리했습니다. 아래 실행 로그를 확인하세요.');
      } else {
        // CommandReceived owns the CLI echo, so the request appears once.
        this.chatSystem.sendMessage('user', '나', 'user', command);
        await this.orchestrator.processCommand(command, agentId);
        this.taskWorkspace.setMessage('요청을 접수했습니다. 작업 목록에서 실행 상태와 결과를 확인하세요.');
      }
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.hud.logError(message);
      this.taskWorkspace.setMessage(message, true);
      return false;
    } finally {
      this.submitting = false;
      this.taskWorkspace?.setBusy(false);
      this.taskWorkspace?.refresh();
      for (const id of ['btn-submit', 'btn-send-chat']) {
        const button = document.getElementById(id) as HTMLButtonElement | null;
        if (button) button.disabled = false;
      }
    }
  }

  private startLoop(): void {
    let lastTime = performance.now();
    
    this.app.ticker.add(() => {
      const currentTime = performance.now();
      const deltaTime = (currentTime - lastTime) / 1000;
      lastTime = currentTime;

      // Update Systems
      this.agentManager.update(deltaTime);
      // NOTE: Orchestrator might not have a frame-by-frame update method, 
      // but it handles its own dispatch loop or state. 
      // Removed non-existent this.orchestrator.update(deltaTime);
      
      if (this.collaborationSystem) this.collaborationSystem.update();
      this.camera.update(deltaTime);
      this.particleSystem.update(deltaTime);
      this.speechBubbleRenderer.update();
      this.meetingRoomRenderer.update(deltaTime);
      // taskProgressRenderer does not have an update method for ticker loop

      // Rendering
      const snaps = this.agentManager.getAllAgents().map(a => a.getSnapshot());
      this.agentRenderer.update(snaps, deltaTime);
      this.agentSelection.setAgentCache(snaps);
      this.agentSelection.update(snaps, deltaTime);
      const { width, height } = this.app.screen;
      const center = this.camera.getPosition();
      this.minimap.update(snaps, center.x, center.y, width, height, this.camera.getZoom());

      // UI Update (Throttled)
      if (Math.random() < 0.1) {
        const report = this.orchestrator.getTaskReport();
        const tasks = this.orchestrator.getTaskService().getAllTasks();
        const metrics = getTaskMetrics(tasks);
        this.hud.updateStats({
          agents: snaps.length,
          idle: snaps.filter(s => s.state === AgentState.Idle).length,
          working: snaps.filter(s => s.state === AgentState.Working).length,
          tasks: report.pending + report.inProgress,
          fps: Math.round(this.app.ticker.FPS)
        });
        this.hud.updateAgentPanel(snaps);
        this.performanceOverlay.update(Math.round(this.app.ticker.FPS), snaps.length, report.pending + report.inProgress);
        this.statsChart.render(snaps, report.completed, tasks.length);

        // Update Full Monitor
        const runStats = this.runnerManager.getStats();
        this.hud.updateMonitorPanel({
          agents: snaps.length,
          runners: runStats.activeRunners,
          tasks: report.pending,
          debates: this.debateManager.getAllSessions().filter(s => s.status === 'active').length,
          tokens: this.debateManager.getTokenUsage(),
          loops: runStats.runningLoops,
          successRate: metrics.successRate,
          avgTime: metrics.averageTime,
        });

        // Only measured live tasks contribute to the workload summary.
        this.hud.updateTestDashboard({
          total: metrics.total,
          successRate: metrics.successRate,
          avgTime: metrics.averageTime,
          schedules: tasks.filter(task => task.status === TaskStatus.Pending || task.status === TaskStatus.InProgress || task.status === TaskStatus.Assigned)
            .slice(0, 5).map(task => `[${task.executionMode === 'live' ? '실제 AI' : '시뮬레이션'}] ${task.description}`),
        });
      }
    });
  }

  private async runDebateWithVisualization(sessionId: string): Promise<void> {
    const session = this.debateManager.getSession(sessionId);
    if (!session) return;

    this.hud.logSystem(`[시뮬레이션 토론] '${session.projectName}' 검토 시연을 시작합니다.`, 'info');

    // 1. Find Participants
    const participants = this.debateManager.getParticipants();
    const agents = participants.map(p => {
      const agent = this.agentManager.getAllAgents().find(a => a.role === p.role);
      return { p, agent };
    }).filter(pair => !!pair.agent);

    if (agents.length === 0) {
      this.hud.logError('토론에 참여할 수 있는 에이전트가 없습니다.');
      return;
    }

    // 2. Move to Conference Room
    const confPos = [
      { col: 13, row: 4 },
      { col: 14, row: 4 },
      { col: 15, row: 4 },
    ];

    agents.forEach((pair, idx) => {
      const target = confPos[idx] || confPos[0];
      // BUG FIX: TaskInfo requires assignedAgentId, progress, parentTaskId, createdAt
      pair.agent!.assignTask({
        // Include agent id so the whole forEach doesn't hand out a single
        // shared id (Date.now() resolves to the same ms for every element).
        id: `debate-move-${sessionId}-${pair.agent!.id}`,
        description: '회의실 이동 (기술 토론)',
        requiredRole: pair.agent!.role,
        targetDesk: target,
        priority: TaskPriority.High,
        estimatedDuration: 1,
        status: TaskStatus.Pending,
        assignedAgentId: pair.agent!.id,
        progress: 0,
        parentTaskId: null,
        createdAt: Date.now(),
      });
    });

    // Wait for arrival (wait 4 seconds for walk time)
    await new Promise(resolve => setTimeout(resolve, 4000));

    // 3. Execution (Turn by Turn)
    const runSession = await this.debateManager.runDebate(sessionId);
    
    for (const turn of runSession.turns) {
      const speakerPair = agents.find(pair => pair.agent!.role === turn.speakerRole);
      if (speakerPair) {
        // Trigger Speech Bubble
        this.eventBus.emit(EventType.AgentTalked, {
          agentId: speakerPair.agent!.id,
          message: turn.message
        });
        
        // Log to HUD
        this.hud.logSystem(`${speakerPair.p.name}: ${turn.message}`, 'info');
        
        // Delay between turns for readability
        await new Promise(resolve => setTimeout(resolve, 3500));
      }
    }

    this.hud.logSystem(`[시뮬레이션 토론] 종료. 예시 결론: ${runSession.finalConclusion}`, 'info');
  }
}

// Entry Point
// Initialize the application directly
const app = new PixelOfficeApp();

// Optional: expose for debugging
(window as any).__PIXEL_OFFICE__ = app;
