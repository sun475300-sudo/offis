import { type AgentProfile, getProfile } from '../agent/Directory';
import { type TaskInfo, TaskStatus } from '../types';
import { needsResultCheck } from './TaskHistory';
import { agentPortrait } from './AgentPortrait';
import './office-scene.css';

// Face crop, speech bubble tip and desk label in the 1536 × 1024 illustration.
const seats = [
  { id: 'sunwoo', face: [561, 664, 180], bubble: [552, 577], label: [589, 956] },
  { id: 'do-4', face: [959, 677, 166], bubble: [929, 569], label: [1023, 953] },
  { id: 'leads', face: [716, 424, 158], bubble: [697, 348], label: [766, 646] },
  { id: 'be-1', face: [1049, 414, 150], bubble: [1049, 339], label: [1111, 652] },
  { id: 'followup', face: [281, 218, 147], bubble: [268, 143], label: [238, 448] },
  { id: 'research', face: [415, 440, 156], bubble: [413, 363], label: [378, 668] },
  { id: 'fe-3', face: [531, 204, 125], bubble: [529, 143], label: [548, 404] },
  { id: 'ds-1', face: [782, 216, 138], bubble: [781, 146], label: [871, 401] },
];
export const officeTeam: AgentProfile[] = seats.map(seat => getProfile(seat.id)!);

export function officeAvatar(agent: AgentProfile): HTMLElement {
  const avatar = document.createElement('span');
  avatar.className = 'office-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  const seat = seats.find(s => s.id === agent.id);
  if (seat) {
    const [x, y, size] = seat.face;
    avatar.style.backgroundSize = `${1536 / size * 100}% auto`;
    avatar.style.backgroundPosition = `${(x - size / 2) / (1536 - size) * 100}% ${(y - size / 2) / (1024 - size) * 100}%`;
  } else {
    avatar.append(agentPortrait(agent));
  }
  return avatar;
}

const statusLabels = {
  idle: '대화 가능',
  unconfirmed: '결과 확인 필요',
  [TaskStatus.Pending]: '배정 대기',
  [TaskStatus.Assigned]: '배정됨',
  [TaskStatus.InProgress]: '업무 진행 중',
  [TaskStatus.Completed]: '업무 완료',
  [TaskStatus.Failed]: '업무 실패',
};

export function setupScene(root: HTMLElement, select: (agent: AgentProfile) => void): (tasks: readonly TaskInfo[]) => void {
  const stage = document.createElement('div');
  stage.className = 'office-stage';
  const buttons = officeTeam.map((agent, index) => {
    const { face: [x, y], bubble, label } = seats[index];
    const button = document.createElement('button');
    button.className = 'office-seat';
    button.type = 'button';
    button.dataset.agent = agent.id;
    button.style.left = `${x / 1536 * 100}%`;
    button.style.top = `${y / 1024 * 100}%`;
    button.addEventListener('click', () => select(agent));
    const overlay = (className: string, [left, top]: number[]) => {
      const item = document.createElement('span');
      item.className = className;
      item.style.left = `${50 + (left - x) / 220 * 100}%`;
      item.style.top = `${35 + (top - y) / 220 * 100}%`;
      button.append(item);
      return item;
    };
    const indicator = overlay('office-bubble', bubble);
    indicator.setAttribute('aria-hidden', 'true');
    overlay('office-name', label).textContent = agent.name;
    stage.append(button);
    return { agent, button, indicator };
  });
  root.replaceChildren(stage);
  const update = (tasks: readonly TaskInfo[]) => {
    for (const { agent, button, indicator } of buttons) {
      const own = tasks.filter(t => (t.assignedAgentId ?? t.requestedAgentId) === agent.id);
      const current = own.find(t => t.status === TaskStatus.InProgress || t.status === TaskStatus.Assigned)
        ?? own.find(t => t.status === TaskStatus.Pending) ?? own.at(-1);
      const status = current && needsResultCheck(current) ? 'unconfirmed' : current?.status ?? 'idle';
      const mode = !current ? '' : current.executionMode === 'live' ? 'live' : 'demo';
      if (button.dataset.status === status && button.dataset.mode === mode) continue;
      button.dataset.status = status;
      button.dataset.mode = mode;
      indicator.textContent = mode === 'demo' ? '체험'
        : status === 'unconfirmed' ? '?' : status === TaskStatus.Completed ? '✓' : status === TaskStatus.Failed ? '!' : '•••';
      const prefix = mode === 'demo' ? '시뮬레이션 · ' : '';
      button.title = `${agent.name} · ${agent.title} · ${prefix}${statusLabels[status]}`;
      button.setAttribute('aria-label', `${button.title} · 대화 열기`);
    }
  };
  update([]);
  return update;
}
