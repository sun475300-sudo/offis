import { AgentProfile, getProfile } from '../agent/Directory';
import type { Orchestrator } from '../core/Orchestrator';
import { EventType, IEventBus, TaskInfo, TaskStatus } from '../types';
import { appendHistory, needsResultCheck } from './TaskHistory';
import type { TaskWorkspace } from './TaskWorkspace';
import { officeAvatar, officeTeam, setupScene } from './OfficeScene';
import { projectExample, renderProjectChat, showProjectIntro } from './ProjectChat';
import './team-office.css';


const status = {
  [TaskStatus.Pending]: '접수 완료 · 순서 대기 중',
  [TaskStatus.Assigned]: '배정 완료',
  [TaskStatus.InProgress]: '작업 중',
  [TaskStatus.Failed]: '실패',
  [TaskStatus.Completed]: '완료',
};

function text(tag: string, value: string) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}

export function setupTeamOffice(orchestrator: Orchestrator, bus: IEventBus, workspace: TaskWorkspace, setDashboard: (visible: boolean) => void) {
  const el = (id: string) => document.getElementById(id)!;
  const input = el('team-request') as HTMLTextAreaElement;
  const form = el('team-form') as HTMLFormElement;
  const drafts = new Map<string, string>();
  const service = orchestrator.getTaskService();
  let active = officeTeam[0];
  let chatting = false;
  let together = true;
  let revision: string | undefined;
  const draftKey = () => together ? 'project:' + (revision ?? '') : active.id;

  function updateRevision() {
    const previous = revision && service.getTask(revision);
    el('project-revision').hidden = !together || !previous;
    el('project-revision').querySelector('span')!.textContent = previous ? '수정 중 · ' + previous.requestPrompt : '';
    input.placeholder = !together ? active.name + '에게 맡길 업무를 적어 주세요.'
      : previous ? '이 결과에서 바꾸고 싶은 점을 적어 주세요.' : '팀과 함께 만들고 싶은 것을 알려 주세요.';
    input.value = drafts.get(draftKey()) ?? '';
  }

  const projectActions = {
    retry: (id: string) => workspace.retryProject(id),
    cancel: (id: string) => orchestrator.cancelProject(id),
    revise: (id: string) => {
      if (service.getTask(id)?.executionMode !== orchestrator.getLLMStatus().mode) {
        throw new Error('이전 결과와 같은 실행 모드에서 수정을 요청하세요.');
      }
      revision = id;
      updateRevision();
      input.focus();
    },
    error: (message: string) => { el('team-message').textContent = message; },
  };

  function updateGroup(tasks: TaskInfo[]) {
    const projects = tasks.filter(task => task.project);
    const working = new Set(projects.filter(t => t.status !== TaskStatus.Completed && t.status !== TaskStatus.Failed)
      .map(t => t.project!.id));
    el('open-project-chat').setAttribute('aria-current', String(together && chatting));
    el('project-summary').textContent = working.size ? working.size + '건 진행 중'
      : projects.some(t => t.status === TaskStatus.Failed) ? '확인 필요'
      : projects.length ? '결과 보기' : '함께 만들기';
  }

  el('team-office').addEventListener('keydown', event => event.stopPropagation());
  const updateScene = setupScene(el('office-scene'), select);
  function renderList(tasks: TaskInfo[]) {
    const recent = new Map<string, TaskInfo>();
    for (const task of [...tasks].reverse()) {
      if (!task.project && task.requestedAgentId && !recent.has(task.requestedAgentId)) recent.set(task.requestedAgentId, task);
    }
    const agents = new Set([...recent.keys()].map(id => getProfile(id)).filter(a => !!a));
    if (!officeTeam.includes(active)) agents.add(active);
    officeTeam.forEach(agent => agents.add(agent));
    const list = el('team-list');
    const focused = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.employee : undefined;
    list.replaceChildren();
    for (const agent of agents) {
      const button = document.createElement('button');
      button.dataset.employee = agent.id;
      button.setAttribute('aria-current', String(!together && agent === active));
      const title = text('strong', agent.title);
      const info = document.createElement('span');
      info.append(title, text('small', agent.name));
      button.append(officeAvatar(agent), info);
      const task = recent.get(agent.id);
      if (task) {
        const time = new Date(task.createdAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
        button.append(text('small', task.status === TaskStatus.Completed ? time : needsResultCheck(task) ? '확인 필요' : task.status === TaskStatus.Pending ? '대기' : status[task.status]));
      }
      button.addEventListener('click', () => select(agent));
      list.append(button);
      if (focused === agent.id) button.focus({ preventScroll: true });
    }
  }

  function showIntro() {
    const intro = el('team-intro');
    intro.replaceChildren(officeAvatar(active), text('h2', active.title + ' · ' + active.name),
      text('p', active.specialty), text('p', '준비할 자료 · ' + active.input),
      text('strong', '결과물 · ' + active.deliverable), text('p', '검토할 점 · ' + active.review));
    const details = document.createElement('details');
    const { skills, apps, schedules } = active.reference;
    details.append(text('summary', 'MyClaw 참고 정보 · Offis에서 실행되지 않음'),
      text('p', '스킬 · ' + skills.join(', ')),
      text('p', '앱과 도구 · ' + (apps.join(', ') || '공개 목록 없음')),
      text('p', '예약 예시 · ' + (schedules.join(' / ') || '공개 목록 없음')));
    intro.append(details);
  }

  function renderChat(tasks: TaskInfo[]) {
    const live = orchestrator.getLLMStatus().mode === 'live';
    el('team-mode').textContent = live ? '실제 AI · 전송 시 비용 발생' : '시뮬레이션 · AI 호출 없음';
    const history = el('team-history');
    if (together) {
      if (live) el('team-mode').textContent = '실제 AI · 최대 7회 호출 · 비용 발생';
      const projects = tasks.filter(t => !!t.project);
      showProjectIntro(el('team-intro'), live, projects.length > 0, useExample);
      renderProjectChat(history, projects, projectActions);
      return;
    }
    const open = new Set(Array.from(history.querySelectorAll<HTMLDetailsElement>('details[open]')).map(node => node.dataset.taskId));
    const focused = document.activeElement?.closest('#team-history article') as HTMLElement | null;
    history.replaceChildren();
    for (const task of tasks) {
      if (task.project || task.requestedAgentId !== active.id) continue;
      const request = text('p', task.requestPrompt ?? task.description);
      request.className = 'team-question';
      const answer = document.createElement('article');
      answer.dataset.status = task.status;
      answer.dataset.taskId = task.id;
      const mode = task.executionMode === 'live' ? '실제 AI' : '시뮬레이션';
      const state = needsResultCheck(task) ? '결과 확인 필요' : task.executionMode === 'demo' && task.status === TaskStatus.Completed ? '체험 종료' : status[task.status];
      answer.append(text('strong', `${active.name} · ${mode} · ${state}`));
      if (task.output || task.error) answer.append(text('p', task.output || task.error!));
      appendHistory(answer, task, open.has(task.id));
      if (task.status !== TaskStatus.Completed) {
        const retry = task.status === TaskStatus.Failed;
        const action = document.createElement('button');
        action.textContent = retry ? '재시도' : '취소';
        action.addEventListener('click', async () => {
          action.disabled = true;
          try {
            if (retry) await workspace.retry(task.id);
            else orchestrator.cancelTask(task.id);
          } catch (error) {
            action.disabled = false;
            el('team-message').textContent = error instanceof Error ? error.message : String(error);
          }
        });
        answer.append(action);
      }
      history.append(request, answer);
      if (focused?.dataset.taskId === task.id) answer.querySelector('summary')?.focus({ preventScroll: true });
    }
  }

  function refresh() {
    const tasks = service.getAllTasks();
    updateScene(tasks);
    updateGroup(tasks);
    renderList(tasks);
    if (chatting) renderChat(tasks);
  }

  function showChat(open: boolean) {
    chatting = open;
    el('team-office').classList.toggle('chatting', open);
    el('team-chat').hidden = !open;
    el('office-scene').hidden = open;
    el('show-chat').setAttribute('aria-pressed', String(open));
    el('show-office').setAttribute('aria-pressed', String(!open));
    el('team-heading').textContent = open ? (together ? '전체 채팅' : active.title) : '팀 오피스';
    el('team-together').hidden = together;
    el('team-chat').classList.toggle('project-room', together);
    el('team-example').textContent = together ? '요청 예시' : '업무 예시';
    el('team-chat').querySelector('.team-directory-trigger')!.textContent = together ? '개인 채팅' : '직원 변경';
    el('team-send').setAttribute('aria-label', together ? '팀에 요청 보내기' : '업무 보내기');
    el('team-message').textContent = '';
    if (open) {
      if (!together) showIntro();
      if (revision && !service.getTask(revision)) revision = undefined;
      updateRevision();
    }
    refresh();
    if (open) {
      el('team-feed').scrollTop = el('team-feed').scrollHeight;
      if (window.matchMedia('(min-width: 761px)').matches) input.focus();
    }
  }

  function select(agent: AgentProfile) {
    together = false;
    active = agent;
    showChat(true);
  }

  function dashboard(show: boolean) {
    el('team-office').hidden = show;
    el('app').inert = !show;
    setDashboard(show);
    if (show) el('back-office').focus();
    if (!show) {
      showChat(false);
      el('open-dashboard').focus();
    }
  }
  function openProjects() {
    together = true;
    showChat(true);
  }
  el('open-project-chat').addEventListener('click', openProjects);
  el('team-together').addEventListener('click', openProjects);
  el('new-project').addEventListener('click', () => {
    revision = undefined;
    updateRevision();
    input.focus();
  });
  el('chat-project').addEventListener('click', () => {
    const field = el('chat-input') as HTMLInputElement;
    const goal = field.value.trim().replace(/^@(all|모두|전체)(?:\s+|$)/i, '');
    if (goal && !drafts.get('project:')) {
      drafts.set('project:', goal);
      field.value = '';
    }
    revision = undefined;
    dashboard(false);
    openProjects();
  });
  setDashboard(false);
  el('open-dashboard').addEventListener('click', () => dashboard(true));
  el('back-office').addEventListener('click', () => dashboard(false));
  el('show-chat').addEventListener('click', () => showChat(true));
  el('show-office').addEventListener('click', () => showChat(false));
  for (const button of document.querySelectorAll('.team-directory-trigger')) {
    button.addEventListener('click', () => workspace.openDirectory(together ? undefined : active, select));
  }
  input.addEventListener('input', () => drafts.set(draftKey(), input.value));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  function useExample(example: string) {
    if (input.value.trim() && input.value !== example && !window.confirm('작성 중인 업무를 예시로 바꿀까요?')) return;
    input.value = example;
    drafts.set(draftKey(), input.value);
    input.focus();
  }
  el('team-example').addEventListener('click', () => {
    useExample(together ? (revision ? '첫 화면의 제목을 짧게 다듬고 모바일 구성을 개선해 줘.' : projectExample) : active.example);
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const request = input.value.trim();
    if (!request) return;
    const key = draftKey();
    input.value = '';
    drafts.delete(key);
    el('team-message').textContent = '';
    try {
      if (together) {
        orchestrator.processProject(request, revision);
        revision = undefined;
        updateRevision();
      } else await orchestrator.processCommand(request, active.id);
      if (together || draftKey() === key) {
        el('team-feed').scrollTop = el('team-feed').scrollHeight;
      }
    } catch (error) {
      if (!drafts.has(key)) drafts.set(key, request);
      if (draftKey() === key) input.value = drafts.get(key)!;
      el('team-message').textContent = error instanceof Error ? error.message : String(error);
    }
  });
  bus.on<{ task: TaskInfo }>(EventType.TaskUpdated, ({ payload: { task } }) => {
    const feed = el('team-feed');
    const atEnd = feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 30;
    const tasks = service.getAllTasks();
    updateScene(tasks);
    if (!task.requestedAgentId) return;
    if (task.project) updateGroup(tasks);
    else renderList(tasks);
    if (!chatting || (together ? !task.project : task.project || task.requestedAgentId !== active.id)) return;
    renderChat(tasks);
    const mode = task.executionMode === 'demo' ? '시뮬레이션' : '실제 AI';
    const speaker = getProfile(task.requestedAgentId)?.name ?? active.name;
    const result = task.history?.at(-1)?.type === 'cancelled' ? '취소됨' : status[task.status];
    el('team-message').textContent = `${speaker} · ${mode} · ${result}`;
    if (atEnd && chatting) feed.scrollTop = feed.scrollHeight;
  });
  refresh();
}
