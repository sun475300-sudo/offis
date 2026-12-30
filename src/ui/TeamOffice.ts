import { isPromo, type Notice } from '../video/Promo';
import { AgentProfile, getProfile } from '../agent/Directory';
import type { Orchestrator } from '../core/Orchestrator';
import { EventType, IEventBus, TaskInfo, TaskStatus } from '../types';
import { appendHistory, needsResultCheck } from './TaskHistory';
import type { TaskWorkspace } from './TaskWorkspace';
import { officeAvatar, officeTeam, setupScene } from './OfficeScene';
import { projectExample, renderProjectChat, showProjectIntro } from './ProjectChat';
import { autoHelp, autoLength, setupAutoVideo } from './AutoVideo';
import { selectedSource } from '../services/ProjectExecution';
import { isRemoteTask, isSavedTask, loadRecords } from '../services/TaskRecords';
import { HELD_PREFIX, type HeldInput, listHeld, saveHeld, releaseHeld, removeHeld } from '../services/HeldRequests';
import { setupHeldRequests } from './HeldRequests';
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
  const promoCard = text('section','');
  promoCard.id = 'promo-receipt';
  promoCard.hidden = true;
  promoCard.setAttribute('aria-label','이 탭의 최근 영상 요청');
  el('team-history').after(promoCard);
  let launching = false;
  let resultUrl: string | undefined;
  async function requestPromo() {
    if (launching) throw new Error('영상 제작을 여는 중입니다.');
    launching = true;
    try {
      const studio = await import('../video/Studio');
      const notice: Notice = (state, detail, movie) => {
        if (state === 'waiting' || movie) {
          if (resultUrl) URL.revokeObjectURL(resultUrl);
          resultUrl = movie ? URL.createObjectURL(movie) : undefined;
        }
        promoCard.dataset.state = state;
        promoCard.hidden = !together;
        const current = text('p',detail);
        current.setAttribute('role','status');
        promoCard.replaceChildren(text('strong','Video Studio · 로컬 홍보영상'), current);
        if (resultUrl) {
          const save = document.createElement('a');
          save.href = resultUrl;
          save.textContent = state === 'completed' ? '완성본 MP4 저장' : '직전 성공본 저장';
          save.download = 'offis-promo.mp4';
          promoCard.append(save);
        }
        promoCard.append(text('small','이 탭에서만 유지됩니다. 새로고침 전에 저장하세요.'));
      };
      if (!together || !chatting || revision || !studio.openStudio(notice)) throw new Error('요청을 보류했습니다. 기존 작업은 유지됩니다.');
    } finally { launching = false; }
  }
  const service = orchestrator.getTaskService();
  let active = officeTeam[0];
  let chatting = false;
  let together = true;
  let revision: string | undefined;
  const draftKey = () => together ? 'project:' + (revision ?? '') : active.id;

  function showMode() {
    const live = orchestrator.getLLMStatus().mode === 'live';
    const local = together && autoLength(input.value, !!auto && !revision);
    const fallback = live ? (together ? '실제 AI · 최대 7회 호출 · 비용 발생' : '실제 AI · 전송 시 비용 발생')
      : '시뮬레이션 · AI 호출 없음';
    el('team-mode').textContent = together && isPromo(input.value) ? '영상 수동 편집 · AI 호출 없음'
      : local ? '영상 자동 제작 · AI 호출 없음'
      : (auto && together ? '일반 요청 · ' : '') + fallback;
  }

  function updateRevision() {
    const previous = selectedSource(service.getAllTasks(), revision);
    const direct = previous && !previous.project;
    el('project-revision').hidden = !together || !revision;
    input.setAttribute('aria-describedby', together && revision ? 'project-revision team-mode team-message' : 'team-mode team-message');
    const label = direct ? getProfile(previous.requestedAgentId!)?.name + '의 요청과 결과를 팀에 전달' : '수정 중';
    el('project-revision').querySelector('span')!.textContent = previous
      ? label + ' · ' + previous.requestPrompt : '기존 결과를 찾을 수 없습니다. 새 요청을 선택하세요.';
    input.placeholder = !together ? active.name + '에게 맡길 업무를 적어 주세요.'
      : direct ? '이 결과로 팀이 완성할 일을 알려 주세요.' : previous ? '이 결과에서 바꾸고 싶은 점을 적어 주세요.' : '팀과 함께 만들고 싶은 것을 알려 주세요.';
    const draft = drafts.get(draftKey()) ?? '';
    if (input.value !== draft) input.value = draft;
    auto?.show(together, !!revision);
    showMode();
  }

  const projectActions = {
    retry: (id: string) => workspace.retryProject(id),
    cancel: (id: string) => orchestrator.cancelProject(id),
    revise: (id: string) => {
      if (service.getTask(id)?.executionMode !== orchestrator.getLLMStatus().mode) {
        throw new Error('이전 결과와 같은 실행 모드에서 수정을 요청하세요.');
      }
      revision = id;
      if (!together) openProjects();
      else updateRevision();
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
  const auto = setupAutoVideo(openProjects, useExample);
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
    showMode();
    const history = el('team-history');
    if (together) {
      const projects = tasks.filter(t => !!t.project);
      showProjectIntro(el('team-intro'), live, projects.length > 0, useExample, !!auto);
      renderProjectChat(history, tasks, projectActions);
      return;
    }
    const open = new Set(Array.from(history.querySelectorAll<HTMLDetailsElement>('details[open]')).map(node => node.dataset.taskId));
    const focused = document.activeElement?.closest('#team-history article') as HTMLElement | null;
    const onButton = document.activeElement instanceof HTMLButtonElement;
    history.replaceChildren();
    for (const task of tasks) {
      if (task.project || task.requestedAgentId !== active.id) continue;
      const request = text('p', task.requestPrompt ?? task.description);
      request.className = 'team-question';
      const answer = document.createElement('article');
      answer.dataset.status = task.status;
      answer.dataset.taskId = task.id;
      const mode = task.executionMode === 'live' ? '실제 AI' : '시뮬레이션';
      const state = isRemoteTask(task) ? '다른 창 · ' + status[task.status] : needsResultCheck(task) ? '결과 확인 필요' : task.executionMode === 'demo' && task.status === TaskStatus.Completed ? '체험 종료' : status[task.status];
      answer.append(text('strong', `${active.name} · ${mode} · ${state}`));
      if (task.output || task.error) answer.append(text('p', task.output || task.error!));
      appendHistory(answer, task, open.has(task.id));
      if (task.status === TaskStatus.Completed && task.output?.trim()) {
        const share = document.createElement('button');
        share.type = 'button';
        share.textContent = '팀에 이어 맡기기';
        share.dataset.handoff = task.id;
        share.addEventListener('click', () => {
          try { projectActions.revise(task.id); } catch (error) {
            projectActions.error(error instanceof Error ? error.message : String(error));
          }
        });
        answer.append(share);
      } else if (task.status !== TaskStatus.Completed && !isRemoteTask(task)) {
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
      if (focused?.dataset.taskId === task.id) {
        const target = onButton ? answer.querySelector('button') : null;
        (target ?? answer.querySelector('summary'))?.focus({ preventScroll: true });
      }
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
    promoCard.hidden = !together || !promoCard.dataset.state;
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
  const mode = () => orchestrator.getLLMStatus().mode;
  function heldSource(item: HeldInput) {
    if (!item.sourceId) return;
    const source = selectedSource(service.getAllTasks(), item.sourceId);
    if (source && isSavedTask(source) && source.executionMode === item.mode
        && source.status === TaskStatus.Completed && source.output?.trim()) return source;
  }

  function verifySource(item: HeldInput) {
    if (!item.sourceId) return;
    const source = heldSource(item);
    const stored = selectedSource(loadRecords(localStorage), item.sourceId);
    if (!source || !stored || stored.status !== TaskStatus.Completed || stored.executionMode !== item.mode ||
        stored.id !== source.id || stored.requestPrompt !== source.requestPrompt || stored.output !== source.output) {
      throw new Error('저장된 이전 결과를 확인할 수 없습니다. 요청을 복사해 새로 작성하세요.');
    }
  }

  // The text inbox has its own dispatcher. Never route a Studio command to it.
  function checkHeldTarget(item: HeldInput) {
    if (!item.agentId && (isPromo(item.prompt) || autoLength(item.prompt, !!auto && !item.sourceId))) {
      throw new Error('영상 명령은 전체 채팅에서 직접 보내세요. 자동 제작을 시작한 뒤 보류할 수 있습니다.');
    }
  }

  const heldDialog = setupHeldRequests({
    mode,
    source: heldSource,
    list: () => listHeld(localStorage),
    save: item => {
      checkHeldTarget(item);
      verifySource(item);
      try { saveHeld(localStorage, item); }
      catch (error) {
        if (error instanceof DOMException) throw new Error('대기 요청을 저장할 수 없습니다. 브라우저 저장 공간과 권한을 확인하세요.');
        throw error;
      }
      drafts.delete(draftKey());
      if (together) revision = undefined;
      updateRevision();
      refreshHeld();
      el('team-message').textContent = '대기함에 저장했습니다. 지금 실행을 선택할 때까지 전송하지 않습니다.';
    },
    run: async id => {
      const item = await releaseHeld(localStorage, id, mode, (saved, persist) => {
        checkHeldTarget(saved);
        verifySource(saved);
        orchestrator.processHeld(saved, persist);
      });
      refreshHeld();
      if (item.agentId) select(getProfile(item.agentId)!);
      else {
        revision = undefined;
        openProjects();
      }
      el('team-message').textContent = '대기 요청을 접수했습니다.';
    },
    remove: async id => {
      await removeHeld(localStorage, id);
      refreshHeld();
    },
  });
  let dueTimer: number | undefined;
  function refreshHeld() {
    clearTimeout(dueTimer);
    const count = el('held-count');
    try {
      const items = listHeld(localStorage);
      const now = Date.now();
      const due = items.filter(t => t.remindAt !== undefined && t.remindAt <= now).length;
      count.textContent = String(items.length);
      count.classList.toggle('due', !!due);
      const summary = '대기함 ' + items.length + '건' + (due ? ' · 확인할 시간 ' + due + '건' : '');
      el('open-held-requests').setAttribute('aria-label', summary);
      el('open-held-requests').title = summary;
      // The timer updates the inbox badge only. Dispatch requires a user action.
      const next = items.find(t => t.remindAt && t.remindAt > now)?.remindAt;
      if (next) dueTimer = window.setTimeout(refreshHeld, Math.min(next - now + 20, 2_147_000_000));
    } catch { count.textContent = '?'; }
    heldDialog.refresh();
  }
  refreshHeld();
  window.addEventListener('storage', event => {
    if (event.key === null || event.key.startsWith(HELD_PREFIX)) refreshHeld();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshHeld(); });
  const inbox = el('open-held-requests') as HTMLButtonElement;
  inbox.addEventListener('click', heldDialog.open);
  inbox.disabled = false;
  el('hold-request').addEventListener('click', () => {
    const sourceId = together ? revision : undefined;
    const source = selectedSource(service.getAllTasks(), sourceId);
    if (sourceId && (!source || source.executionMode !== mode())) {
      projectActions.error('같은 모드로 완료한 결과를 선택하세요.');
      return;
    }
    heldDialog.hold({
      prompt: input.value, mode: mode(), agentId: together ? undefined : active.id,
      sourceId, sourceLabel: source?.requestPrompt?.slice(0, 120),
    });
  });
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
  input.addEventListener('input', () => {
    drafts.set(draftKey(), input.value);
    showMode();
  });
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
    showMode();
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
      const seconds = together && autoLength(request, !!auto && !revision);
      if (seconds) {
        if (!auto) throw new Error('로컬 자동 제작 서버를 실행해 주세요. npm run auto -- --config <파일>');
        if (revision) throw new Error('기존 수정 요청을 마친 후 새 프로젝트에서 영상을 요청하세요.');
        if (seconds === 'invalid') throw new Error(autoHelp);
        await auto.start(seconds);
      } else if (together && isPromo(request)) {
        if (revision) throw new Error('기존 수정 요청을 마친 후 새 프로젝트에서 홍보영상을 요청하세요.');
        await requestPromo();
      } else if (together) {
        orchestrator.processProject(request, revision);
        revision = undefined;
        updateRevision();
      } else await orchestrator.processCommand(request, active.id);
      if (together || draftKey() === key) {
        el('team-feed').scrollTop = el('team-feed').scrollHeight;
      }
    } catch (error) {
      if (!drafts.has(key)) drafts.set(key, request);
      if (draftKey() === key) {
        input.value = drafts.get(key)!;
        el('team-message').textContent = error instanceof Error ? error.message : String(error);
      }
    } finally { showMode(); }
  });
  bus.on(EventType.TaskRecordsSynced, () => {
    const feed = el('team-feed');
    const atEnd = feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 30;
    refresh();
    heldDialog.refresh();
    if (chatting && together && revision) updateRevision();
    if (chatting && atEnd) feed.scrollTop = feed.scrollHeight;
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
    const result = needsResultCheck(task) ? '결과 확인 필요'
      : task.history?.at(-1)?.type === 'cancelled' ? '취소됨' : status[task.status];
    el('team-message').textContent = `${speaker} · ${mode} · ${result}`;
    if (atEnd && chatting) feed.scrollTop = feed.scrollHeight;
  });
  refresh();
}
