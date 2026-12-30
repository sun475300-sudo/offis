import { getProfile } from '../agent/Directory';
import { selectedSource } from '../services/ProjectExecution';
import { isRemoteTask } from '../services/TaskRecords';
import { demoContribution } from '../services/ProjectTemplates';
import { type TaskInfo, TaskStatus } from '../types';
import { officeAvatar } from './OfficeScene';
import { appendHistory, needsResultCheck } from './TaskHistory';
import './project-chat.css';

interface ProjectActions {
  retry: (projectId: string) => Promise<void>;
  cancel: (projectId: string) => void;
  revise: (projectId: string) => void;
  error: (message: string) => void;
}

export const projectExample = '동네 책방 “문장 사이”의 웹사이트를 만들고 싶어. 책방 소개, 독서 모임, 운영 시간 10:00–19:00, 오시는 길을 넣어 줘.';

const phases = { plan: '업무 분담', work: '초안 작성', review: '검토', final: '최종 통합' };
const states = {
  [TaskStatus.Pending]: '대기 중',
  [TaskStatus.Assigned]: '배정됨',
  [TaskStatus.InProgress]: '진행 중',
  [TaskStatus.Completed]: '완료',
  [TaskStatus.Failed]: '실패',
};

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

export function showProjectIntro(intro: HTMLElement, live: boolean, hasHistory: boolean, suggest: (goal: string) => void, automatic = false): void {
  const note = node('span', 'project-mode', live
    ? '실제 AI · 요청당 최대 7회 호출하며 비용이 발생합니다.'
    : '시뮬레이션 · AI 호출 없이 예시 양식으로 진행합니다.');
  if (automatic) note.prepend('일반 요청 · ');
  const welcome = node('div', 'project-intro');
  if (!hasHistory) {
    const faces = node('div', 'project-faces');
    for (const id of ['research', 'sunwoo', 'leads']) {
      const profile = getProfile(id);
      if (profile) faces.append(officeAvatar(profile));
    }
    welcome.append(faces, node('h2', '', '팀에 어떤 일을 맡길까요?'),
      node('p', '', '목표와 자료를 보내면 선우가 업무를 나눕니다. 담당자들이 초안을 작성하고, 검토를 거쳐 프로젝트 관리자가 한 문서로 정리합니다.'));
  }
  welcome.append(note);
  if (!hasHistory) {
    const starters = node('div', 'project-starters');
    const prompts = [
      ['책방 웹사이트', projectExample],
      ['습관 기록 앱', '매일 물 마시기와 독서를 기록할 수 있는 모바일 앱을 만들고 싶어. 화면 설계와 코드 초안을 준비해 줘.'],
      [automatic ? '영상 수동 편집' : '홍보영상 · 로컬', '/홍보영상 다섯 프로젝트와 Offis 제작 과정을 90초 영상으로 만들어 줘.'],
      ['신제품 캠페인', '직장인을 위한 재사용 텀블러의 출시 캠페인을 만들어 줘. 인스타그램 소개 문구와 첫 주 게시 계획이 필요해.'],
    ];
    for (const [label, goal] of prompts) {
      const button = node('button', '', label);
      button.type = 'button';
      button.addEventListener('click', () => suggest(goal));
      starters.append(button);
    }
    welcome.append(starters, node('p','',automatic
      ? '직접 편집하려면 /홍보영상으로 90초 콘티를 여세요.'
      : '/홍보영상 명령은 AI 호출 없이 90초 고정 콘티를 엽니다. 소재와 자막은 직접 확인하세요.'));
  }
  intro.replaceChildren(welcome);
}

function member(task: TaskInfo) {
  return getProfile(task.requestedAgentId ?? task.assignedAgentId ?? '');
}

// Recreate the offline sample from known templates. Never load stored HTML or a model response.
function sitePreview(final: TaskInfo, group: TaskInfo[], source?: TaskInfo) {
  if (final.executionMode !== 'demo' || final.status !== TaskStatus.Completed ||
      !final.output?.startsWith('[시뮬레이션] ')) return;
  const site = group.find(t => t.project?.phase === 'work' && t.requestedAgentId === 'fe-1');
  if (!site || site.executionMode !== 'demo' || site.project?.sourceId !== (source?.project?.id ?? source?.id) ||
      (source && source.executionMode !== 'demo')) return;
  const inputs = group.filter(t => t.project?.phase === 'work' && site.dependencyTaskIds?.includes(t.id));
  if (inputs.some(t => !t.requestedAgentId || !member(t) || !t.output || t.executionMode !== 'demo')) return;
  const template = demoContribution(site, inputs, source);
  if (!final.output.includes(template)) return;
  const html = /\n```html\n(<!doctype html>[\s\S]*?)\n```$/.exec(template)?.[1];
  if (!html) return;
  const frame = node('iframe', 'project-preview');
  frame.title = '웹사이트 예시';
  frame.setAttribute('sandbox', '');
  frame.referrerPolicy = 'no-referrer';
  frame.loading = 'lazy';
  frame.srcdoc = html;
  return { frame, text: final.output.replace(template, '').replace(/\n{3,}/g, '\n\n') };
}

function contribution(task: TaskInfo, group: TaskInfo[], source?: TaskInfo) {
  const phase = task.project!.phase;
  const person = member(task);
  const article = node('article', 'project-step');
  article.dataset.phase = phase;
  article.dataset.status = task.status;
  article.dataset.taskId = task.id;
  const content = node('div', 'project-content');
  const name = node('h3', 'project-speaker', person ? person.name : task.requiredRole);
  const state = isRemoteTask(task) ? '다른 창 · ' + states[task.status] : needsResultCheck(task) ? '결과 확인 필요'
    : task.history?.at(-1)?.type === 'cancelled' ? '취소됨' : states[task.status];
  if (person) name.append(node('span', 'project-role', person.title));
  name.append(node('span', 'project-state', `${phases[phase]} · ${state}`));
  article.append(person ? officeAvatar(person) : node('span', 'office-avatar'), content);
  content.append(name);
  if (task.error) content.append(node('p', 'project-error', task.error));

  if (phase !== 'final' && task.output) {
    const details = node('details', 'project-contribution');
    const recipients = group.filter(t => t.dependencyTaskIds?.includes(task.id) &&
      (phase === 'plan' ? t.project?.phase === 'work' : phase === 'review' || t.project?.phase !== 'final'));
    const names = new Set(recipients.map(t => member(t)?.name).filter(Boolean));
    const summary = node('summary', '', { plan: '분담안 보기', work: '초안 보기', review: '검토 의견 보기' }[phase]);
    if (names.size) summary.append(node('span', 'project-handoff', ' → ' + [...names].join(', ')));
    details.append(summary, node('p', 'project-output', task.output));
    appendHistory(details, task, false);
    content.append(details);
  } else {
    if (task.output) {
      const result = node('div', 'project-result');
      const title = task.executionMode === 'live' ? '팀 통합 초안' : '팀 통합 예시 · 시뮬레이션';
      const preview = sitePreview(task, group, source);
      result.append(node('h4', '', title), node('p', 'project-output', preview?.text ?? task.output));
      if (preview) result.append(preview.frame);
      content.append(result);
    } else if (!task.error) {
      content.append(node('p', 'project-assignment', task.description));
    }
    appendHistory(content, task, false);
  }
  return article;
}

function download(contents: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function saveResult(final: TaskInfo) {
  const mode = final.executionMode === 'live' ? '실제 AI 초안' : '시뮬레이션 · 실제 AI 호출 없음';
  const markdown = [
    '# Offis 팀 프로젝트', '', mode, '', '## 요청', '', final.requestPrompt ?? final.description,
    '', '## 통합 결과', '', final.output, '',
  ].join('\n');
  download(markdown, 'text/markdown;charset=utf-8', `offis-project-${final.createdAt}.md`);
}

function thread(group: TaskInfo[], actions: ProjectActions, source?: TaskInfo) {
  const first = group[0];
  const { id, sourceId } = first.project!;
  const section = node('section', 'project-thread');
  section.dataset.projectId = id;
  const mode = first.executionMode === 'live' ? '실제 AI' : '시뮬레이션';
  const date = new Date(first.createdAt).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const handoff = source && !source.project;
  const heading = node('h2', 'project-heading', `${handoff ? '개인 업무 인계' : sourceId ? '수정 요청' : '팀 프로젝트'} · ${mode} · ${date}`);
  heading.tabIndex = -1;
  section.append(heading);
  if (sourceId) {
    const previous = source?.requestPrompt;
    section.append(node('p', 'project-source', previous
      ? (handoff ? member(source)?.name + '의 요청과 결과 · ' : '기존 요청 · ') + (previous.length > 70 ? previous.slice(0, 70) + '…' : previous)
      : '기존 요청을 불러올 수 없습니다.'));
  }
  section.append(node('p', 'team-question', first.requestPrompt ?? first.description));
  for (const task of group) section.append(contribution(task, group, source));

  const footer = node('div', 'project-actions');
  const button = (action: string, label: string, run: () => void | Promise<void>) => {
    const control = node('button', '', label);
    control.type = 'button';
    control.dataset.projectAction = action;
    control.addEventListener('click', async () => {
      if (control.ariaDisabled === 'true') return;
      control.ariaDisabled = 'true';
      try {
        await run();
      } catch (error) {
        actions.error(error instanceof Error ? error.message : String(error));
      } finally {
        control.ariaDisabled = 'false';
      }
    });
    footer.append(control);
  };
  const final = group.find(task => task.project!.phase === 'final');
  if (group.some(isRemoteTask)) {
    footer.append(node('span', 'project-source', '다른 창의 업무는 실행한 창에서 관리하세요.'));
  } else if (group.some(task => task.status !== TaskStatus.Completed && task.status !== TaskStatus.Failed)) {
    button('cancel', '프로젝트 취소', () => actions.cancel(id));
  } else if (group.some(task => task.status === TaskStatus.Failed)) {
    if (group.some(needsResultCheck)) footer.append(node('span', 'project-warning', '중단된 요청의 처리 결과를 확인한 뒤 재시도하세요.'));
    button('retry', '재시도', () => actions.retry(id));
  } else if (final?.status === TaskStatus.Completed && final.output) {
    button('plan', '업무 분담 보기', () => {
      const plan = section.querySelector<HTMLDetailsElement>('[data-phase=plan] .project-contribution');
      if (plan) plan.open = true;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'start' });
    });
    footer.lastElementChild!.classList.add('project-jump');
    const sample = section.querySelector<HTMLIFrameElement>('iframe.project-preview');
    if (sample) {
      const html = sample.srcdoc;
      button('html', 'HTML 예시 저장', () => download(html, 'text/html;charset=utf-8', `offis-sample-${final.createdAt}.html`));
    }
    button('save', 'Markdown 저장', () => saveResult(final));
    button('revise', '이어서 수정', () => actions.revise(id));
  }
  section.append(footer);
  return section;
}

export function renderProjectChat(history: HTMLElement, tasks: readonly TaskInfo[], actions: ProjectActions): void {
  const groups = new Map<string, TaskInfo[]>();
  for (const task of tasks) {
    if (!task.project) continue;
    const group = groups.get(task.project.id) ?? [];
    group.push(task);
    groups.set(task.project.id, group);
  }

  // Keep native disclosures and keyboard navigation stable while other agents finish.
  const open = new Set<string>();
  const focused = document.activeElement as HTMLElement | null;
  const focusGroup = focused?.closest<HTMLElement>('.project-thread')?.dataset.projectId;
  const key = (details: HTMLDetailsElement) =>
    `${details.className}-${details.closest<HTMLElement>('[data-task-id]')?.dataset.taskId}`;
  const focusKey = focused?.parentElement instanceof HTMLDetailsElement ? key(focused.parentElement) : '';
  history.querySelectorAll<HTMLDetailsElement>('.project-thread details[open]').forEach(details => open.add(key(details)));
  let restore: HTMLElement | null = null;
  const next = node('div', 'project-conversation');
  for (const group of groups.values()) {
    const source = selectedSource(tasks, group[0].project!.sourceId);
    const section = thread(group, actions, source);
    next.append(section);
    if (section.dataset.projectId === focusGroup) {
      restore = section.querySelector('.project-heading');
      for (const action of section.querySelectorAll<HTMLButtonElement>('button')) {
        if (action.dataset.projectAction === focused?.dataset.projectAction) restore = action;
      }
    }
    for (const details of section.querySelectorAll('details')) {
      details.open = open.has(key(details));
      if (key(details) === focusKey) {
        restore = details.querySelector('summary');
        if (details.parentElement instanceof HTMLDetailsElement) details.parentElement.open = true;
      }
    }
  }
  history.replaceChildren(next);
  restore?.focus({ preventScroll: true });
}
