import { getProfile } from '../agent/Directory';
import { agentPortrait } from './AgentPortrait';
import './auto-video.css';

type Length = 15 | 90;
type Job = {
  id: string;
  seconds: Length;
  state: 'queued' | 'running' | 'held' | 'failed' | 'completed';
  progress: number;
  epoch: number;
  mode?: 'live' | 'archive';
  events: { at: string; role: string; detail: string; stage: string }[];
  error?: string;
};
type Command = { action: 'start'; id: string; seconds: Length } | { action: 'hold' | 'resume'; id: string; epoch: number };
const labels = { queued: '접수 완료', running: '제작 중', held: '보류', failed: '오류', completed: '완료' };
const inProgress = (job: Job) => job.state === 'running' || job.state === 'queued';
// Jobs are listed by creation time. A resumed older order still needs its result in view.
export function featuredJob(jobs: Job[]): Job | undefined {
  const last = (job: Job) => job.events.at(-1)?.at ?? '';
  return jobs.find(inProgress) ?? jobs.reduce<Job | undefined>(
    (best, job) => !best || last(job) > last(best) ? job : best, undefined);
}
export const autoHelp = '자동 제작은 /자동영상 15초 또는 /자동영상 90초로 요청하세요.';

// A deliberately small grammar. Never interpret a question, pasted brief or revision as consent.
export function autoLength(request: string, natural: boolean): Length | 'invalid' | undefined {
  const value = request.trim();
  if (/^\/자동영상(?:\s|$)/u.test(value)) {
    const match = /^\/자동영상(?:[ \t]+(15|90)\s*초?)?$/u.exec(value);
    return !match ? 'invalid' : match[1] === '15' ? 15 : 90;
  }
  if (natural) {
    const match = /^(?:내|우리)\s*프로젝트(?:들)?\s*(?:(15|90)\s*초(?:짜리)?\s*)?홍보\s*영상(?:을)?\s*(?:만들어|제작해)\s*(?:줘|주세요)[.!]?$/u.exec(value);
    if (match) return match[1] === '15' ? 15 : 90;
  }
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, content = '') {
  const el = document.createElement(tag);
  el.textContent = content;
  return el;
}

function button(label: string, action: () => void) {
  const el = node('button', label);
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
}

function timestamp(value?: string) {
  const date = new Date(value ?? '');
  return Number.isFinite(date.getTime()) ? date.toLocaleString('ko-KR', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }) : '';
}

// These are visual assignments for actual local stages, not LLM executions.
// Never write synthetic tasks to an employee's personal queue.
const crew = [
  ['선우','sunwoo','기획'], ['촬영','fe-5','촬영'], ['편집','fe-6','편집'],
  ['검수','qa-3','검수'], ['전달','pm-1','전달'],
] as const;

export function roleIndex(job: Job) {
  if (job.state === 'completed') return 4;
  if (job.state === 'queued') return 0;
  if (!inProgress(job)) return -1;
  return crew.findIndex(([key]) => job.events.at(-1)?.role === key);
}

function handoff(job: Job) {
  const steps = node('ol');
  steps.className = 'auto-crew';
  steps.setAttribute('aria-label', '로컬 작업 단계별 담당 표시 · AI 호출 없음');
  const current = roleIndex(job);
  crew.forEach(([, id, title], i) => {
    const profile = getProfile(id)!;
    const step = node('li');
    const icon = agentPortrait(profile);
    icon.setAttribute('aria-hidden', 'true');
    const stage = i === 1 && job.mode === 'archive' ? '소재' : title;
    step.append(icon, node('span', stage), node('small', profile.name));
    if (current === i) step.setAttribute('aria-current', 'step');
    steps.append(step);
  });
  return steps;
}

function card(job: Job, act: (cmd: Command) => void) {
  const row = node('article');
  row.dataset.autoId = job.id;
  row.dataset.state = job.state;
  const head = node('header');
  const title = node('h3', `${job.seconds}초 · ${labels[job.state]} · ${job.progress}%`);
  head.append(title, node('small', timestamp(job.events[0]?.at)));
  const progress = node('progress');
  progress.max = 100;
  progress.value = job.progress;
  progress.setAttribute('aria-label', `${job.seconds}초 영상 제작 진행률`);
  row.append(head, progress, handoff(job));
  const current = job.events.at(-1);
  if (current) {
    const detail = node('p');
    detail.append(node('strong', current.role), ' · ' + current.detail);
    row.append(detail);
  }
  if (job.error && current?.detail !== job.error) {
    const message = node('p', job.error);
    message.className = 'auto-error';
    row.append(message);
  }
  const actions = node('div');
  if (job.state === 'completed') {
    const link = node('a', 'MP4 저장');
    link.dataset.action = 'download';
    link.href = '/api/auto/' + encodeURIComponent(job.id) + '/video';
    link.download = 'offis-' + job.seconds + 's.mp4';
    actions.append(link);
  } else {
    const action = inProgress(job) ? 'hold' : 'resume';
    const label = action === 'hold' ? '보류' : job.state === 'failed' ? '재시도' : '이어서 제작';
    const control = button(label, () => act({ action, id: job.id, epoch: job.epoch }));
    control.dataset.action = action;
    actions.append(control);
  }
  const log = node('details');
  const list = node('ol');
  for (const event of job.events) {
    const item = node('li');
    item.append(node('small', timestamp(event.at)), node('strong', event.role), ' ' + event.detail);
    list.append(item);
  }
  log.append(node('summary', `작업 기록 ${job.events.length}건`), list);
  actions.append(log);
  row.append(actions);
  return row;
}

export function setupAutoVideo(openChat: () => void, suggest: (text: string) => void) {
  const token = document.querySelector<HTMLMetaElement>('meta[name="offis-auto"]')?.content;
  if (!token) return;
  const headers = { 'X-Offis-Token': token };
  const feed = document.getElementById('team-feed')!;
  const panel = node('section');
  panel.id = 'auto-video';
  panel.setAttribute('aria-label', '로컬 영상 자동 제작');
  panel.hidden = true;
  const sources = document.querySelector<HTMLMetaElement>('meta[name="offis-sources"]')?.content;
  const heading = node('header');
  const trial = button('15초 시험', () => suggest('/자동영상 15초'));
  const full = button('90초 본편', () => suggest('/자동영상 90초'));
  trial.id = 'auto-trial';
  full.id = 'auto-full';
  heading.append(node('h2', '영상 자동 제작'), trial, full);
  const intro = node('p', '로컬 실행 · AI 호출 없음' + (sources ? ' · ' + sources : ''));
  const status = node('p');
  status.setAttribute('role', 'status');
  const latest = node('div');
  const archive = node('details');
  const summary = node('summary');
  const previous = node('div');
  archive.append(summary, previous);
  archive.hidden = true;
  panel.append(heading, intro, node('small', '길이를 선택해 보내세요. 직원 표시는 로컬 작업 단계를 나타냅니다.'), status, latest, archive);
  feed.append(panel);
  const indicator = button('', () => {
    openChat();
    panel.scrollIntoView({ block: 'start' });
    panel.focus({ preventScroll: true });
  });
  panel.tabIndex = -1;
  indicator.id = 'auto-office';
  indicator.hidden = true;
  indicator.setAttribute('aria-controls', panel.id);
  document.getElementById('office-scene')!.append(indicator);

  let version = 0;
  let sending = false;
  let polling = false;
  let active = false;
  let disconnected = false;
  let lastJobs = '';
  let pending: Extract<Command, { action: 'start' }> | undefined;
  function announce(message: string, warning = false) {
    if (status.textContent !== message) status.textContent = message;
    status.classList.toggle('auto-error', warning);
  }
  function act(command: Command) {
    void send(command).catch(error => announce(error.message, true));
  }
  function render(jobs: Job[]) {
    if (jobs.some(j => j.id === pending?.id)) pending = undefined;
    const key = JSON.stringify(jobs);
    if (key === lastJobs) return;
    lastJobs = key;
    const job = featuredJob(jobs);
    active = !!job && inProgress(job);
    const follow = feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 24;
    const focused = document.activeElement as HTMLElement | null;
    const owner = focused?.closest<HTMLElement>('[data-auto-id]')?.dataset.autoId;
    const opened = new Set(Array.from(panel.querySelectorAll('[data-auto-id] details[open]'),
      el => el.closest<HTMLElement>('[data-auto-id]')?.dataset.autoId));
    latest.replaceChildren();
    previous.replaceChildren();
    archive.hidden = jobs.length < 2;
    summary.textContent = `다른 제작 요청 ${Math.max(0, jobs.length - 1)}건`;
    indicator.hidden = !job;
    if (!job) return;
    const who = active && job.events.at(-1)?.role;
    const index = roleIndex(job);
    const stage = who === '촬영' && job.mode === 'archive' ? '소재' : who;
    indicator.replaceChildren();
    if (index >= 0) {
      const icon = agentPortrait(getProfile(crew[index][1])!);
      icon.setAttribute('aria-hidden', 'true');
      indicator.append(icon);
    }
    indicator.append(`영상 · ${stage || labels[job.state]} ${job.progress}%`);
    indicator.dataset.state = job.state;
    indicator.setAttribute('aria-label', `전체 채팅 열기 · ${indicator.textContent} · ${labels[job.state]}`);
    for (const entry of jobs) {
      const row = card(entry, act);
      (job === entry ? latest : previous).append(row);
      row.querySelector('details')!.open = opened.has(entry.id);
      if (entry.id === owner) {
        if (entry !== job) archive.open = true;
        row.querySelector<HTMLElement>(focused?.tagName === 'SUMMARY' ? 'summary' : '[data-action]')?.focus({ preventScroll: true });
      }
    }
    if (follow && !owner) feed.scrollTop = feed.scrollHeight;
    announce(`${job.seconds}초 영상 ${labels[job.state]} ${job.progress}% · ${job.events.at(-1)?.detail ?? ''}`);
  }

  async function sync(command?: Command) {
    // Invalidate a slow GET as soon as the user sends a newer command.
    const ticket = ++version;
    let reason = '로컬 제작 서버에 연결할 수 없습니다. 다시 연결되면 상태를 확인하세요.';
    try {
      const response = await fetch('/api/auto', {
        method: command ? 'POST' : 'GET', mode: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: command ? { ...headers, 'Content-Type': 'application/json' } : headers,
        body: command && JSON.stringify(command), signal: AbortSignal.timeout(12000),
      });
      if (response.status === 401 || response.status === 403) reason = '서버 연결이 바뀌었습니다. 페이지를 새로고침하세요.';
      if (response.status === 503) reason = '제작 서비스가 멈췄습니다. 저장 공간과 서버 상태를 확인하세요.';
      if (!response.ok && response.status !== 409) throw new Error();
      const { jobs } = await response.json() as { jobs: Job[] };
      if (ticket !== version) return;
      if (disconnected) lastJobs = '';
      if (disconnected || command) announce('');
      disconnected = false;
      render(jobs);
      return response.status;
    } catch {
      if (ticket !== version) return;
      disconnected = true;
      indicator.hidden = false;
      indicator.textContent = '영상 · 연결 확인';
      indicator.dataset.state = 'failed';
      indicator.setAttribute('aria-label', '영상 서버 연결 상태 확인');
      announce(reason, true);
      if (command) throw new Error(reason);
    }
  }

  async function send(command: Command) {
    if (sending) throw new Error('먼저 보낸 요청을 확인하고 있습니다.');
    sending = true;
    panel.setAttribute('aria-busy', 'true');
    try {
      if (await sync(command) === 409) {
        if (command.action === 'start') pending = undefined;
        throw new Error('이미 제작 중이거나 작업 상태가 바뀌었습니다. 작업 기록과 녹화 설정을 확인하세요.');
      }
    } finally {
      sending = false;
      panel.removeAttribute('aria-busy');
    }
  }

  async function poll() {
    if (polling || sending || document.hidden) return;
    polling = true;
    try { await sync(); } finally { polling = false; }
  }
  async function watch() {
    await poll();
    window.setTimeout(watch, active && !disconnected ? 1500 : 5000);
  }
  document.addEventListener('visibilitychange', poll);
  void watch();

  return {
    show(group: boolean, revising: boolean) {
      panel.hidden = !group;
      trial.disabled = full.disabled = revising;
      if (group) void poll();
    },
    async start(seconds: Length) {
      if (sending) throw new Error('먼저 보낸 요청을 확인하고 있습니다.');
      if (active) throw new Error('영상 제작이 진행 중입니다. 현재 작업을 보류하거나 완료된 뒤 다시 보내세요.');
      // Retry an ambiguous POST with its original id. Never forward the conversation.
      if (pending?.seconds !== seconds) pending = { action: 'start', id: crypto.randomUUID(), seconds };
      await send(pending);
    },
  };
}
