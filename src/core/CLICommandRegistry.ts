import { CLIEngine } from './CLIEngine';
import { AgentManager } from '../agent/AgentManager';
import { Orchestrator } from './Orchestrator';
import { Tilemap } from '../spatial/Tilemap';
import { TilemapRenderer } from '../rendering/TilemapRenderer';
import { CameraController } from '../rendering/CameraController';
import { SoundManager } from './SoundManager';
import { ToastManager } from './ToastManager';
import { CollaborationSystem, MeetingType } from '../agent/CollaborationSystem';
import { ChatSystem } from './ChatSystem';
import { DebateManager } from '../debate/DebateManager';
import { RunnerManager, FeedbackLoopState } from '../debate/RunnerManager';
import { GitHubService } from '../services/GitHubService';
import { AgentRole, AgentState, EventType, TaskPriority, TaskStatus } from '../types';
import { testSuite, StressTestConfig } from '../services/TestSuite';
import { agentPersona, taskQueue, snippetManager, themeManager, configManager, resourceMonitor, collaborationHub } from '../services/FeatureServices';
import { getHarness, getHarnessSummary, buildSystemPrompt, sessionManager } from '../services/AgentHarness';
import { getTaskMetrics } from '../ui/TaskWorkspace';

export interface CLIContext {
  agentManager: AgentManager;
  orchestrator: Orchestrator;
  tilemap: Tilemap;
  tilemapRenderer: TilemapRenderer;
  camera: CameraController;
  soundManager: SoundManager;
  toastManager: ToastManager;
  collaborationSystem: CollaborationSystem;
  chatSystem: ChatSystem;
  debateManager: DebateManager;
  runnerManager: RunnerManager;
  gitHubService: GitHubService;
  cliEngine: CLIEngine;
  meetingRoomRenderer: any; // Simplified for now
  particleSystem: any;
  logSystem: (msg: string, type?: string) => void;
  logUser: (msg: string) => void;
  logError: (msg: string) => void;
  runDebateWithVisualization: (id: string) => Promise<void>;
  startCodeReview: (code: string, projectName: string) => Promise<void>;
  updateTestDashboard: () => void;
}

function requireDemoMode(ctx: CLIContext): void {
  if (ctx.orchestrator.getLLMStatus().mode === 'live') {
    throw new Error('이 명령은 시뮬레이션 전용입니다. 진행 중인 업무를 마친 뒤 실행 모드를 시뮬레이션으로 바꾸세요.');
  }
}

export function registerAllCommands(ctx: CLIContext): void {
  const { cliEngine, agentManager, orchestrator, camera, soundManager, toastManager, collaborationSystem, chatSystem, debateManager, runnerManager, gitHubService, logSystem } = ctx;

  // Track per-room auto-deactivate timers so a subsequent /meeting
  // call that activates the same room can cancel the prior timer.
  // Without this, the old setTimeout still fired after 5 minutes and
  // deactivated a freshly-activated room mid-meeting.
  const roomDeactivateTimers = new Map<string, ReturnType<typeof setTimeout>>();

  cliEngine.registerCommand({
    name: 'help',
    aliases: ['h', '도움말'],
    description: 'Show available commands',
    usage: '/help',
    handler: async () => {
      const cmds = cliEngine.getRegisteredCommands();
      const lines = cmds.map(c => `  /${c.name} — ${c.description}`);
      return 'Available commands:\n' + lines.join('\n');
    },
  });

  cliEngine.registerCommand({
    name: 'status',
    aliases: ['s', '상태'],
    description: 'Show system status',
    usage: '/status',
    handler: async () => {
      const agents = agentManager.getAllAgents().map(a => a.getSnapshot());
      const idle = agents.filter(a => a.state === AgentState.Idle).length;
      const working = agents.filter(a => a.state === AgentState.Working).length;
      const moving = agents.filter(a => a.state === AgentState.Moving).length;
      const report = orchestrator.getTaskReport();
      return [
        `Agents: ${agents.length} total | ${idle} idle | ${working} working | ${moving} moving`,
        `Tasks: ${report.completed} done | ${report.pending} pending | ${report.inProgress} active | ${report.failed} failed`,
        `실행 모드: ${orchestrator.getLLMStatus().mode === 'live' ? '실제 AI' : '시뮬레이션'}`,
        '실제 AI 결과와 시뮬레이션은 업무 카드에서 구분됩니다.',
      ].join('\n');
    },
  });

  cliEngine.registerCommand({
    name: 'agents',
    aliases: ['a', '에이전트'],
    description: 'List all agents',
    usage: '/agents [role]',
    handler: async (args) => {
      let agents = agentManager.getAllAgents().map(a => a.getSnapshot());
      if (args[0]) {
        agents = agents.filter(a => a.role.includes(args[0].toLowerCase()));
      }
      const lines = agents.map(a => `  [${a.state.padEnd(10)}] ${a.name} (${a.role}) ${a.currentTask ? '→ ' + a.currentTask.description.substring(0, 30) : ''}`);
      return `Agents (${agents.length}):\n` + lines.join('\n');
    },
  });

  cliEngine.registerCommand({
    name: 'follow',
    aliases: ['f', '추적'],
    description: 'Follow an agent by ID',
    usage: '/follow <agent-id>',
    handler: async (args) => {
      if (!args[0]) return 'Usage: /follow <agent-id>';
      const agent = agentManager.getAgent(args[0]);
      if (!agent) return `Agent "${args[0]}" not found`;
      camera.followPosition(agent.getPosition());
      return `Following ${agent.name} (${args[0]})`;
    },
  });

  cliEngine.registerCommand({
    name: 'unfollow',
    aliases: ['uf'],
    description: 'Stop following agent',
    usage: '/unfollow',
    handler: async () => {
      camera.clearFollow();
      return 'Camera released';
    },
  });

  cliEngine.registerCommand({
    name: 'meeting',
    aliases: ['m', '회의'],
    description: '회의실 이동 시뮬레이션 (standup|review|planning|video)',
    usage: '/meeting <standup|review|planning|video> [role1,role2]',
    handler: async (args) => {
      requireDemoMode(ctx);
      const typeMap: Record<string, MeetingType> = {
        standup: MeetingType.StandUp,
        review: MeetingType.CodeReview,
        planning: MeetingType.Planning,
        pair: MeetingType.PairProgramming,
        video: MeetingType.VideoConference,
      };
      const meetingType = typeMap[args[0]?.toLowerCase()] || MeetingType.StandUp;
      const roles = args[1]
        ? args[1].split(',').map(r => r.trim() as AgentRole)
        : [AgentRole.Frontend, AgentRole.Backend, AgentRole.Designer];

      const meeting = collaborationSystem.callMeeting(meetingType, roles, 'Team sync', 12);
      if (meeting) {
        soundManager.playMeetingStart();
        // Activate visual meeting room renderer
        const { meetingRoomRenderer } = ctx;
        if (meetingRoomRenderer) {
          const roomId = meetingType === MeetingType.VideoConference ? 'video-room' : 'main-conf';
          meetingRoomRenderer.activateRoom(roomId, meeting.participants);
          // Auto-deactivate after 5 minutes; cancel any earlier pending
          // timer for the same room first.
          const prevTimer = roomDeactivateTimers.get(roomId);
          if (prevTimer !== undefined) clearTimeout(prevTimer);
          const timer = setTimeout(() => {
            meetingRoomRenderer.deactivateRoom(roomId);
            roomDeactivateTimers.delete(roomId);
          }, 5 * 60 * 1000);
          roomDeactivateTimers.set(roomId, timer);
        }
        if (meetingType === MeetingType.VideoConference) {
          toastManager.info('Video Meeting', `화상 회의 시작: ${meeting.participants.length}명 참가`);
          logSystem(`📹 화상 회의실 활성화: ${meeting.participants.length}명`, 'system');
        } else {
          logSystem(`🤝 회의실 활성화: ${meetingType} (${meeting.participants.length}명)`, 'system');
        }
        return `[시뮬레이션] ${meeting.type} 회의실 이동: ${meeting.participants.length}명. 실제 화상회의 연결은 없습니다.`;
      }
      return 'Could not start meeting (no available room or insufficient agents)';
    },
  });

  cliEngine.registerCommand({
    name: 'pair',
    aliases: ['pp', '페어'],
    description: '페어 프로그래밍 배치 시뮬레이션',
    usage: '/pair <driver-role> <navigator-role>',
    handler: async (args) => {
      requireDemoMode(ctx);
      const driver = (args[0] || 'frontend') as AgentRole;
      const navigator = (args[1] || 'backend') as AgentRole;
      const session = collaborationSystem.startPairProgramming(driver, navigator, 'Collaborative coding session');
      if (session) {
        return `[시뮬레이션] Pair programming: ${session.driverId} (driver) + ${session.navigatorId} (navigator)`;
      }
      return 'Could not start pair session (no idle agents for given roles)';
    },
  });

  // Simplified registration for others to keep this readable for now
  // In a real refactor, these would be in separate handler files
  registerTestCommands(ctx);
  registerServiceCommands(ctx);
}

function registerTestCommands(ctx: CLIContext): void {
  const { cliEngine, runnerManager, toastManager, chatSystem, logSystem, logError, orchestrator, agentManager } = ctx;

  cliEngine.registerCommand({
    name: 'test',
    aliases: ['스트레스', '부하'],
    description: '화면 부하 시뮬레이션 (실제 AI 호출 없음)',
    usage: '/test [agents] [concurrent] [duration]',
    handler: async (args) => {
      requireDemoMode(ctx);
      // Fall back only when the arg is absent or non-numeric, so "0" and
      // negatives reach the range check below instead of becoming 30.
      const parseArg = (raw: string | undefined, fallback: number): number => {
        const n = parseInt(raw ?? '', 10);
        return Number.isNaN(n) ? fallback : n;
      };
      const agentTarget = parseArg(args[0], 30);
      const taskCount = parseArg(args[1], 50);
      if (agentTarget < 1 || agentTarget > 100 || taskCount < 1 || taskCount > 200) {
        throw new Error('시뮬레이션 범위: 직원 1~100명, 작업 1~200건.');
      }
      
      logSystem(`🔧 시각적 부하 테스트 시작: 목표 에이전트 ${agentTarget}명, 작업 ${taskCount}개`, 'system');
      toastManager.info('Stress Test', `시각적 부하 테스트 스폰 중...`);
      
      const roles = Object.values(AgentRole);
      
      // 1. 맞춰서 에이전트 추가 스폰
      const currentCount = agentManager.getAllAgents().length;
      if (currentCount < agentTarget) {
        for (let i = currentCount; i < agentTarget; i++) {
          const randomRole = roles[Math.floor(Math.random() * roles.length)];
          agentManager.createAgent({
            id: `auto-agent-${Date.now()}-${i}`,
            name: `Clone-${i}`,
            role: randomRole,
            homeDesk: { col: 5 + (i % 15), row: 5 + Math.floor(i / 15) },
            speed: 50 + Math.random() * 40,
            color: Math.floor(Math.random() * 0xFFFFFF)
          });
        }
      }

      // 2. 가짜 분해 작업 리스트 생성
      const mockDecompositions = [];
      const priorityLevels = [0, 1, 2, 3];
      for (let i = 0; i < taskCount; i++) {
        mockDecompositions.push({
          agent: roles[Math.floor(Math.random() * roles.length)],
          task: `자동 생성 부하 테스트용 더미 태스크 #${i + 1}`,
          priority: priorityLevels[Math.floor(Math.random() * priorityLevels.length)],
        });
      }

      // 3. Orchestrator에 우회 주입하여 시각적 작업 배분 유도
      const taskService = (orchestrator as any).taskService;
      if (taskService) {
         const tasks = taskService.createTasksFromDecomposition(mockDecompositions);
         tasks.forEach((task: { executionMode?: 'demo' | 'live' }) => { task.executionMode = 'demo'; });
         (orchestrator as any).eventBus.emit(EventType.TasksParsed, { tasks, reasoning: "Visual Load Test Triggered" });
         orchestrator.dispatchPendingTasks();
      }
      
      ctx.updateTestDashboard();
      return `[시뮬레이션] 직원 ${agentTarget}명, 예시 작업 ${taskCount}건을 배치했습니다. 실제 AI 호출·코드 실행·품질 검증 결과는 아닙니다.`;
    },
  });

  cliEngine.registerCommand({
    name: 'runner',
    aliases: ['test-run', '테스트'],
    description: '가상 러너·피드백 루프 시뮬레이션',
    usage: '/runner [loop]',
    handler: async (args) => {
      requireDemoMode(ctx);
      logSystem('[시뮬레이션] 러너 결과는 생성된 예시입니다. 실제 컴퓨터에서 코드를 실행하지 않습니다.', 'info');
      const runners = runnerManager.getActiveRunners();
      if (runners.length === 0) return 'No active test runners available';

      if (args[0] === 'loop') {
        const loop = await runnerManager.startFeedbackLoop('office-app', 'const app = new PixelOffice();', runners[0].id, { minFps: 55, maxFrameDrop: 0.02 });
        toastManager.info('시뮬레이션', `예시 피드백 루프 시작: ${loop.id}`);
        chatSystem.sendSystemMessage(`[시뮬레이션] 예시 피드백 루프가 시작되었습니다 (${loop.id})`);

        runnerManager.runFeedbackCycle(loop.id).then(result => {
          const status = result.state === FeedbackLoopState.Complete ? 'success' : 'failed';
          toastManager[status === 'success' ? 'success' : 'error']('시뮬레이션', `예시 루프 종료: ${result.iteration}회 반복`);
          chatSystem.sendSystemMessage(`[시뮬레이션] 예시 루프 ${status}: ${result.iteration}회 반복`);
        }).catch(err => {
          const msg = err instanceof Error ? err.message : String(err);
          toastManager.error('시뮬레이션', `예시 루프 오류: ${msg}`);
          chatSystem.sendSystemMessage(`[시뮬레이션] 예시 루프 오류: ${msg}`);
        });

        return `[시뮬레이션] Feedback loop started: ${loop.id}`;
      }

      const runner = runners.find(r => r.status === 'idle') || runners[0];
      toastManager.info('시뮬레이션', `${runner.name} 가상 테스트 예시 생성 중...`);
      const result = await runnerManager.submitTest(runner.id, 'test code');
      return `[시뮬레이션] Runner: ${runner.name} | 예시 결과: ${result.status}`;
    },
  });
}

function registerServiceCommands(ctx: CLIContext): void {
  const { cliEngine, logSystem, agentManager } = ctx;

  cliEngine.registerCommand({
    name: 'system',
    aliases: ['시스템'],
    description: 'Show system information',
    usage: '/system',
    handler: async () => {
      const lines = [
        '═══════════════════════════════',
        '     시스템 정보 (Refactored)',
        '═══════════════════════════════',
        `에이전트: ${agentManager.getAllAgents().length}개`,
        `테스트 히스토리: ${testSuite.getHistory().length}개`,
        `테마: ${themeManager.getCurrentTheme().name}`,
        `═══════════════════════════════`,
      ];
      return lines.join('\n');
    },
  });
  
  registerMetaSkillCommands(ctx);
}

// ─── jangpm-meta-skills 4종 통합 ─────────────────────────────────────────────
// 출처: https://github.com/byungjunjang/jangpm-meta-skills
// 워크플로우: blueprint → deep-dive → [구현] → autoresearch → reflect
function registerMetaSkillCommands(ctx: CLIContext) {
  const { cliEngine, agentManager, orchestrator, logSystem } = ctx;

  // 1. BLUEPRINT — 에이전트 시스템 설계 문서 작성
  cliEngine.registerCommand({
    name: 'blueprint',
    aliases: ['설계', 'bp'],
    description: '현재 구성으로 설계 템플릿 출력',
    usage: '/blueprint <시스템명> [목표]',
    handler: async (args) => {
      const systemName = args[0] || '현재 오피스 시스템';
      const goal = args.slice(1).join(' ') || '멀티에이전트 협업 자동화';
      logSystem(`📐 Blueprint 스킬 시작: "${systemName}"`, 'system');

      const agents = agentManager.getAllAgents();
      const roles = [...new Set(agents.map(a => a.role))];

      const doc = [
        `╔══════════════════════════════════════════╗`,
        `║  📐 BLUEPRINT: ${systemName.substring(0, 28).padEnd(28)}  ║`,
        `╚══════════════════════════════════════════╝`,
        ``,
        `🎯 목표: ${goal}`,
        ``,
        `▶ 구조 개요`,
        `  • 에이전트 팀: ${agents.length}명 (역할: ${roles.join(', ')})`,
        `  • 오케스트레이터: 작업 분배 자동화`,
        `  • 이벤트 버스: 비동기 메시지 흐름`,
        ``,
        `▶ 핵심 컴포넌트`,
        `  1. AgentManager   — 에이전트 생성/관리/경로탐색`,
        `  2. Orchestrator   — 태스크 분배 및 상태 추적`,
        `  3. DebateManager  — 다자간 코드리뷰 토론`,
        `  4. RunnerManager  — CI/CD 피드백 루프`,
        `  5. GitHubService  — PR diff 및 저장소 분석`,
        `  6. LLMService     — 자연어 명령 분해`,
        ``,
        `▶ 확인할 항목 (자동 검증 결과가 아닌 설계 템플릿)`,
        `  □ 에이전트 스폰 → 경로탐색 → 작업 → 복귀`,
        `  □ 태스크 큐 → 우선순위 → 배정 → 완료`,
        `  □ 실제 결과 본문과 오류 표시 확인`,
        ``,
        `→ 다음 단계: /deep-dive 로 상세 스펙 구체화`,
      ];
      return doc.join('\n');
    },
  });

  // 2. DEEP-DIVE — 다단계 인터뷰로 상세 스펙 생성
  cliEngine.registerCommand({
    name: 'deep-dive',
    aliases: ['dive', '스펙', 'dd'],
    description: '기능 설계 질문 템플릿 출력',
    usage: '/deep-dive <기능명>',
    handler: async (args) => {
      const feature = args.join(' ') || '새 기능';
      logSystem(`🔍 Deep-Dive 스킬 시작: "${feature}"`, 'system');

      const questions = [
        `기능 설계 질문 템플릿: ${feature}`,
        `아래 답변을 작성해 업무로 제출하면 선택한 실행 모드에서 처리합니다.`,
        `Q1. 이 기능을 사용하는 주요 사용자는 누구인가?`,
        `Q2. 핵심 성공 지표는?`,
        `Q3. 엣지케이스 및 실패 시나리오는?`,
        `Q4. 기술 제약 조건은?`,
        `Q5. 반드시 필요한 기능과 이후 추가할 기능은?`,
        `Q6. 최종 산출물의 형식과 검토 기준은?`,
      ];
      return questions.join('\n');
    },
  });

  // 3. REFLECT — 작업 세션 요약 및 다음 액션 정리
  cliEngine.registerCommand({
    name: 'reflect',
    aliases: ['회고', 'r'],
    description: '현재 세션 요약 및 다음 액션 정리 (jangpm reflect 스킬)',
    usage: '/reflect',
    handler: async () => {
      const agents = agentManager.getAllAgents();
      const snaps = agents.map(a => a.getSnapshot());
      const working = snaps.filter(s => s.state === 'working').length;
      const idle = snaps.filter(s => s.state === 'idle').length;
      const report = orchestrator.getTaskReport();

      logSystem('🪞 Reflect 스킬 시작…', 'system');

      const summary = [
        `╔══════════════════════════════════════════╗`,
        `║  🪞  세션 회고 (Reflect)                  ║`,
        `╚══════════════════════════════════════════╝`,
        ``,
        `📊 현재 시스템 상태`,
        `  에이전트: ${agents.length}명 (작업중: ${working} | 대기: ${idle})`,
        `  태스크:  완료 ${report.completed} | 진행중 ${report.inProgress} | 대기 ${report.pending}`,
        ``,
        `실행 기록`,
        `  실제 AI 결과: ${getTaskMetrics(orchestrator.getTaskService().getAllTasks()).completed}건`,
        `  실패: ${report.failed}건`,
        `  시뮬레이션: ${getTaskMetrics(orchestrator.getTaskService().getAllTasks()).demo}건`,
        ``,
        `다음 확인`,
        `  1. 업무 카드에서 결과 본문과 오류 확인`,
        `  2. 필요한 결과를 Markdown 또는 JSON으로 저장`,
        `  3. 실제 업무 품질은 결과를 직접 검토해 판단`,
        ``,
        `이 요약은 현재 창의 기록입니다. 미실행 작업의 성과를 포함하지 않습니다.`,
      ];
      return summary.join('\n');
    },
  });

  // 4. AUTORESEARCH — 자동 평가 루프 + 개선
  cliEngine.registerCommand({
    name: 'autoresearch',
    aliases: ['auto', '자동연구', 'ar'],
    description: '실제 AI 업무 실행 기록 집계 (자동 최적화 미구현)',
    usage: '/autoresearch',
    handler: async () => {
      const metrics = getTaskMetrics(orchestrator.getTaskService().getAllTasks());
      return [
        '현재 실제 AI 실행 기록',
        `요청 ${metrics.total}건 | 결과 ${metrics.completed}건 | 실패 ${metrics.failed}건`,
        `종료 업무 완료율: ${metrics.successRate} | 완료 업무 평균 시간: ${metrics.averageTime}`,
        `시뮬레이션 ${metrics.demo}건은 위 수치에서 제외합니다.`,
        '응답 성공은 결과 품질의 검증을 의미하지 않습니다.',
        '자동 코드 수정·학습·성능 최적화 루프는 아직 연결되지 않았습니다.',
      ].join('\n');
    },
  });

  // ── /harness — 에이전트 하네스 현황 (Harness Engineering 개념)
  cliEngine.registerCommand({
    name: 'harness',
    // 'h' previously collided with /help's 'h' alias and silently
    // stole it via Map overwrite. Use 'hn' instead.
    aliases: ['하네스', 'hn'],
    description: '에이전트 역할별 하네스(시스템 프롬프트+툴+컨텍스트) 현황 조회',
    usage: '/harness [role]',
    handler: async (args) => {
      if (args[0]) {
        // 특정 역할 상세 조회
        const roleKey = args[0] as AgentRole;
        const harness = getHarness(roleKey);
        if (!harness) return `❌ 알 수 없는 역할: ${args[0]}`;
        const toolList = harness.availableTools.map(t =>
          `  ${t.emoji} ${t.name.padEnd(20)} — ${t.description}`
        ).join('\n');
        return [
          `🔧 하네스: ${harness.role}`,
          ``,
          `📜 시스템 프롬프트:`,
          harness.systemPrompt.split('\n').map(l => `  ${l}`).join('\n'),
          ``,
          `🛠️ 툴셋:`,
          toolList,
          ``,
          `⚙️ 설정:`,
          `  컨텍스트 전략: ${harness.contextStrategy}`,
          `  최대 토큰:     ${harness.maxContextTokens}`,
          `  Temperature:   ${harness.temperature}`,
          ``,
          `💬 격언: "${harness.motto}"`,
        ].join('\n');
      }
      return getHarnessSummary();
    },
  });

  // ── /persona <role> — 특정 역할 LLM 시스템 프롬프트 전체 출력
  cliEngine.registerCommand({
    name: 'persona',
    aliases: ['페르소나', 'p'],
    description: '특정 에이전트 역할의 전체 시스템 프롬프트+툴 목록 출력',
    usage: '/persona <role>',
    handler: async (args) => {
      const role = (args[0] as AgentRole) || AgentRole.Backend;
      return buildSystemPrompt(role, '현재 오피스 시스템 컨텍스트');
    },
  });

  // ── /session — Managed Agent Sessions 조회 (Anthropic Managed Agents 개념)
  // 참조: https://youtu.be/IAEV_fUAdWk
  cliEngine.registerCommand({
    name: 'session',
    // 's' previously collided with /status's 's' alias and stole it
    // via Map overwrite. Use 'sn' instead.
    aliases: ['세션', 'sessions', 'sn'],
    description: 'Managed Agent 세션 목록 조회 / 상세 메모리 보기',
    usage: '/session [session-id | demo]',
    handler: async (args) => {
      if (args[0] === 'demo') {
        requireDemoMode(ctx);
        // 데모: 현재 에이전트들로 샘플 세션 생성
        const agents = agentManager.getAllAgents().slice(0, 5);
        for (const agent of agents) {
          const taskDesc = `${agent.role} 전담 태스크 수행`;
          const session = sessionManager.startSession(agent.id, agent.role, taskDesc);
          sessionManager.addMemory(session.id, `${agent.name}(${agent.role}) 세션 초기화 완료`);
          sessionManager.addMemory(session.id, `하네스 로드: T=${getHarness(agent.role).temperature}, ctx=${getHarness(agent.role).contextStrategy}`);
          sessionManager.addMemory(session.id, '시뮬레이션 세션입니다. 실제 도구 호출·AI 작업을 실행하지 않았습니다.');

          // ✅ NEW: Trigger actual agent work through Orchestrator
          const tasks = orchestrator.getTaskService().createTasksFromDecomposition([{
            agent: agent.role,
            task: `[Managed Session] ${taskDesc}`,
            priority: TaskPriority.Normal
          }]);
          tasks.forEach(task => { task.executionMode = 'demo'; });
        }
        orchestrator.dispatchPendingTasks();
        return `[시뮬레이션] ${agents.length}개의 예시 세션을 생성했습니다. 실제 도구 실행 기록은 없습니다.\n→ /session 으로 목록을 확인하세요.`;
      }

      if (args[0]) {
        return sessionManager.getSessionDetail(args[0]);
      }

      return sessionManager.getSummary();
    },
  });

  // ── /github <owner/repo> <pr_number> — GitHub PR 분석 및 워크플로우 시작
  cliEngine.registerCommand({
    name: 'github',
    aliases: ['gh', '깃헙'],
    description: 'GitHub Pull Request 분석 및 리뷰 태스크 자동 생성',
    usage: '/github <owner/repo> <pr_number>',
    handler: async (args) => {
      if (args.length < 2) {
        return '❌ 사용법: /github <owner/repo> <pr_number>\n예: /github sun475300-sudo/offis 1';
      }

      const repoPath = args[0];
      const prNumber = parseInt(args[1]);

      const parts = repoPath.split('/');
      if (parts.length !== 2 || isNaN(prNumber)) {
        return '❌ 잘못된 명령 형식입니다. <owner/repo> 형식을 확인해주세요.';
      }

      const [owner, repo] = parts;
      
      await orchestrator.handleGitHubWorkflow(owner, repo, prNumber);
      
      return `[GitHub] ${owner}/${repo} PR #${prNumber} 요청을 처리했습니다. 업무 목록과 오류 로그를 확인하세요.`;
    },
  });
}
