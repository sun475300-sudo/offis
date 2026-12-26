import type { ChatMessage } from '../core/ChatSystem';
import { logger } from '../core/Logger';

/**
 * HUDManager - Handles all DOM updates and UI panel management.
 * Separates UI logic from the main game loop.
 */
export class HUDManager {
  constructor() {
    this.setupPanelMinimizers();
  }

  updateStats(stats: { agents: number; idle: number; working: number; tasks: number; fps: number }): void {
    this.setElementText('stat-agents', stats.agents.toString());
    this.setElementText('stat-idle', stats.idle.toString());
    this.setElementText('stat-working', stats.working.toString());
    this.setElementText('stat-tasks', stats.tasks.toString());
    this.setElementText('stat-fps', stats.fps.toString());
  }

  updateMonitorPanel(stats: {
    agents: number;
    runners: number;
    tasks: number;
    debates: number;
    tokens: number;
    loops: number;
    successRate: string;
    avgTime: string;
  }): void {
    this.setElementText('monitor-agents', `${stats.agents}명 활성`);
    this.setElementText('monitor-runners', `${stats.runners}대 시뮬레이션`);
    this.setElementText('monitor-tasks', `${stats.tasks}건`);
    this.setElementText('monitor-debates', `${stats.debates}건`);
    this.setElementText('monitor-tokens', stats.tokens.toLocaleString());
    
    // CI/CD
    this.setElementText('monitor-loops', `${stats.loops}건`);
    this.setElementText('monitor-success', stats.successRate);
    this.setElementText('monitor-avg-time', stats.avgTime);
  }

  updateTestDashboard(stats: { total: number; successRate: string; avgTime: string; schedules: string[] }): void {
    this.setElementText('test-total-count', stats.total.toString());
    this.setElementText('test-success-rate', stats.successRate);
    this.setElementText('test-avg-time', stats.avgTime);

    // Update schedules
    const list = document.getElementById('test-schedule-list');
    if (list) {
      if (stats.schedules.length === 0) {
        list.innerHTML = `<div class="test-schedule-item">대기·진행 중인 업무 없음</div>`;
      } else {
        // Schedule strings may come from runner names / task descriptions;
        // escape before injecting into HTML.
        const esc = (s: string) => s.replace(/[&<>"']/g, ch => ({
          '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
        }[ch] as string));
        list.innerHTML = stats.schedules.map(s => `<div class="test-schedule-item">${esc(s)}</div>`).join('');
      }
    }
  }

  updateAgentPanel(agents: any[]): void {
    const list = document.getElementById('agent-list');
    if (!list) return;

    // Escape any user/agent-sourced strings before interpolating into HTML
    // so a crafted name/id cannot inject markup.
    const esc = (s: unknown): string =>
      String(s ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      }[ch] as string));

    list.innerHTML = agents.map(agent => {
      // Provide a fallback color based on role if agent.color is undefined in Snapshot
      const safeColor = agent.color ?? this.getRoleColor(agent.role);
      const colorHex = safeColor.toString(16).padStart(6, '0');
      return `
      <div class="agent-item" data-id="${esc(agent.id)}" data-state="${esc(agent.state)}">
        <div class="agent-avatar" style="background-color: #${colorHex}"></div>
        <div class="agent-info">
          <div class="agent-name">${esc(agent.name)}</div>
          <div class="agent-role">${esc(agent.role)}</div>
        </div>
        <div class="agent-state" data-state="${esc(agent.state)}">${esc(agent.state)}</div>
      </div>
    `;
    }).join('');
  }

  private getRoleColor(role: string): number {
    const ROLE_COLORS: Record<string, number> = {
      frontend: 0x4FC3F7,
      backend: 0x81C784,
      designer: 0xFFB74D,
      pm: 0xE57373,
      qa: 0xBA68C8,
      devops: 0x90A4AE,
      architect: 0x7E57C2,
      security: 0xEF5350,
      performance: 0x26A69A,
    };
    return ROLE_COLORS[role] || 0xAAAAAA;
  }

  logSystem(message: string, type: string = 'info'): void {
    this.appendToCLIOutput(`[SYSTEM] ${message}`, type);
  }

  logGitHub(message: string): void {
    this.appendToCLIOutput(`🐙 [GitHub] ${message}`, 'success');
  }

  logUser(message: string): void {
    this.appendToCLIOutput(`❯ ${message}`, 'user');
  }

  logError(message: string): void {
    this.appendToCLIOutput(`[ERROR] ${message}`, 'error');
  }

  appendChatMessage(message: ChatMessage): void {
    const panel = document.getElementById('chat-messages');
    if (!panel) return;
    panel.querySelector('.chat-empty')?.remove();
    const entry = document.createElement('article');
    entry.className = `workspace-chat-message chat-type-${message.type}${message.senderId === 'user' ? ' chat-mine' : ''}`;
    const header = document.createElement('div');
    header.className = 'workspace-chat-sender';
    header.textContent = `${message.senderName} · ${new Date(message.timestamp).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}`;
    const content = document.createElement('p');
    content.textContent = message.content;
    entry.append(header, content);
    panel.appendChild(entry);
    while (panel.children.length > 100) panel.firstElementChild?.remove();
    panel.scrollTop = panel.scrollHeight;
  }

  setChatStatus(text: string, busy: boolean): void {
    this.setElementText('chat-status', text);
    const stop = document.getElementById('btn-chat-stop');
    if (stop) stop.hidden = !busy;
    const summary = document.getElementById('btn-chat-summary') as HTMLButtonElement | null;
    if (summary) summary.disabled = busy;
  }

  private appendToCLIOutput(text: string, type: string): void {
    // 화면에는 50줄만 남으므로 전체 기록은 Logger가 보관한다(/logs).
    if (type === 'error') logger.error('화면', text);
    else logger.info('화면', text);

    const output = document.getElementById('cli-output');
    if (!output) return;

    const entry = document.createElement('div');
    entry.className = `cli-line cli-line-${type}`;
    entry.textContent = text;
    
    output.appendChild(entry);
    output.scrollTop = output.scrollHeight;
    
    // Limit lines
    while (output.childNodes.length > 50) {
      output.removeChild(output.firstChild!);
    }
  }

  private setElementText(id: string, text: string): void {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  private setupPanelMinimizers(): void {
    const panels = [
      { btn: 'btn-minimize-panel', panel: 'agent-panel' },
      { btn: 'btn-minimize-history', panel: 'history-panel' },
      { btn: 'btn-minimize-monitor', panel: 'monitor-panel' },
      { btn: 'btn-minimize-test-dashboard', panel: 'test-dashboard-panel' },
      { btn: 'btn-minimize-chat', panel: 'chat-panel' },
    ];

    panels.forEach(({ btn, panel }) => {
      const btnEl = document.getElementById(btn);
      const panelEl = document.getElementById(panel);
      if (btnEl && panelEl) {
        btnEl.onclick = () => {
          panelEl.classList.toggle('minimized');
          btnEl.textContent = panelEl.classList.contains('minimized') ? '+' : '−';
        };
      }
    });
  }
}
