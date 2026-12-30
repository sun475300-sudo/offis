import { getProfile } from '../agent/Directory';
import type { TaskInfo } from '../types';
import type { HeldInput, HeldRequest } from '../services/HeldRequests';
import { officeAvatar } from './OfficeScene';
import './held-requests.css';

interface HeldActions {
  list: () => HeldRequest[];
  save: (input: HeldInput) => void;
  run: (id: string) => Promise<void>;
  remove: (id: string) => void | Promise<void>;
  source: (input: HeldInput) => TaskInfo | undefined;
  mode: () => HeldInput['mode'];
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label: string, action: string) {
  const control = element('button', '', label);
  control.type = 'button';
  control.dataset.heldAction = action;
  return control;
}

function recipient(input: HeldInput, source?: TaskInfo) {
  if (source && !source.project) return getProfile(source.requestedAgentId!)?.name + ' → 전체 채팅';
  if (!input.agentId) return source ? '전체 채팅 · 수정 요청' : '전체 채팅';
  const agent = getProfile(input.agentId);
  return agent ? `${agent.name} · ${agent.title}` : '담당자 확인 필요';
}

function identity(input: HeldInput, source?: TaskInfo) {
  const row = element('div', 'held-recipient');
  const faces = element('span', 'held-faces');
  for (const id of input.agentId ? [input.agentId] : ['sunwoo', 'research', 'leads']) {
    const agent = getProfile(id);
    if (agent) faces.append(officeAvatar(agent));
  }
  const mode = element('span', 'held-mode', input.mode === 'live' ? '실제 AI' : '시뮬레이션');
  mode.dataset.mode = input.mode;
  row.append(faces, element('strong', '', recipient(input, source)), mode);
  const summary = element('div', 'held-summary');
  summary.append(row);
  if (input.sourceId) {
    if (!source) {
      summary.append(element('p', 'held-mismatch', '이전 결과를 확인할 수 없어 실행할 수 없습니다. 요청을 복사해 새로 작성하세요.'));
    } else {
      const details = element('details', 'held-source');
      details.append(element('summary', '', '함께 전달할 요청과 결과 보기'),
        element('p', '', source.requestPrompt), element('p', '', source.output));
      summary.append(details);
    }
  }
  return summary;
}

function sourceNote(input: HeldInput) {
  return '이전 요청과 결과를 포함합니다.' + (input.sourceLabel ? ' · ' + input.sourceLabel : '');
}

function localMinute(at: number) {
  const value = new Date(at);
  return new Date(at - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const date = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });

/** A reminder is a label in the local inbox. Only the user's run button dispatches work. */
export function setupHeldRequests(actions: HeldActions) {
  const dialog = element('dialog', 'held-dialog');
  dialog.id = 'held-dialog';
  dialog.setAttribute('aria-labelledby', 'held-title');
  dialog.setAttribute('aria-describedby', 'held-help');
  const header = element('header', 'held-header');
  const title = element('h2', '');
  title.id = 'held-title';
  const close = button('×', 'close');
  close.id = 'held-close';
  close.setAttribute('aria-label', '닫기');
  close.addEventListener('click', () => dialog.close());
  header.append(title, close);
  const note = element('p', 'held-help', '이 브라우저에만 보관합니다. 확인 시간이 지나도 자동 실행하거나 알림을 보내지 않습니다.');
  note.id = 'held-help';
  const error = element('p', 'held-error');
  error.id = 'held-error';
  error.setAttribute('role', 'alert');
  const content = element('div', 'held-content');
  dialog.append(header, note, error, content);
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('close', () => {
    if (!dialog.open) content.replaceChildren();
  });
  document.body.append(dialog);
  let pending: { id: string; remove: boolean } | undefined;

  function report(reason: unknown) {
    error.textContent = reason instanceof Error ? reason.message : String(reason);
  }

  function show(view: 'review' | 'list') {
    dialog.dataset.view = view;
    error.textContent = '';
    content.replaceChildren();
    if (!dialog.open) dialog.showModal();
    content.scrollTop = 0;
  }

  function hold(input: HeldInput) {
    title.textContent = '대기함에 보관';
    show('review');
    const form = element('form', 'held-review');
    form.noValidate = true;
    const prompt = element('textarea', '');
    prompt.id = 'held-prompt';
    prompt.maxLength = 12_000;
    prompt.required = true;
    prompt.rows = 5;
    prompt.value = input.prompt;
    const promptLabel = element('label', '', '요청 내용');
    promptLabel.htmlFor = prompt.id;
    const reminder = element('input', '');
    reminder.id = 'held-remind-at';
    reminder.type = 'datetime-local';
    reminder.min = localMinute(Date.now() + 60_000);
    if (input.remindAt !== undefined) reminder.value = localMinute(input.remindAt);
    const dateLabel = element('label', '', '다시 확인할 시간 (선택 · 현지 시간)');
    dateLabel.htmlFor = reminder.id;
    const save = button('대기함에 저장', 'save');
    save.id = 'held-save';
    save.type = 'submit';
    form.append(identity(input, actions.source(input)), promptLabel, prompt, dateLabel, reminder, save);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!dialog.open || !content.contains(form)) return;
      if (!prompt.value.trim() || prompt.value.length > prompt.maxLength) {
        report('요청 내용을 1~12,000자로 입력하세요.');
        prompt.focus();
        return;
      }
      const remindAt = reminder.value ? new Date(reminder.value).getTime() : undefined;
      if (reminder.validity.badInput || (remindAt !== undefined && (!Number.isFinite(remindAt)
        || remindAt <= Date.now() || localMinute(remindAt) !== reminder.value))) {
        report('다시 확인할 시간은 현재보다 늦은 날짜와 시간으로 입력하거나 비워 두세요.');
        reminder.focus();
        return;
      }
      try {
        actions.save({ ...input, prompt: prompt.value.trim(), remindAt });
        dialog.close();
      } catch (reason) {
        report(reason);
      }
    });
    content.append(form);
    if (window.matchMedia('(pointer: fine)').matches) prompt.focus();
  }

  async function act(item: HeldRequest, remove: boolean) {
    if (pending || !dialog.open || dialog.dataset.view !== 'list') return;
    error.textContent = '';
    try {
      if (remove) {
        if (!window.confirm(`${recipient(item, actions.source(item))} 요청을 대기함에서 삭제할까요? 삭제한 내용은 복구할 수 없습니다.`)) return;
      } else {
        if (actions.mode() !== item.mode) throw new Error('저장한 실행 모드와 현재 모드가 다릅니다.');
        if (item.mode === 'live') {
          const calls = item.agentId ? '1회' : '최대 7회';
          const context = item.sourceId ? '\n' + sourceNote(item) : '';
          if (!window.confirm(`${recipient(item, actions.source(item))} 요청을 지금 실행할까요? 실제 AI를 ${calls} 호출하며 비용이 발생합니다.${context}`)) return;
        }
      }
      // The request may have been taken or changed in another tab during confirmation.
      const current = actions.list().find(entry => entry.id === item.id);
      if (!current || current.mode !== item.mode || current.prompt !== item.prompt ||
          current.agentId !== item.agentId || current.sourceId !== item.sourceId || current.sourceLabel !== item.sourceLabel) {
        throw new Error('다른 창에서 요청이 처리되었거나 변경되었습니다. 대기함을 다시 확인하세요.');
      }
      pending = { id: item.id, remove };
      refresh();
      if (remove) {
        await actions.remove(item.id);
      } else {
        await actions.run(item.id);
        if (dialog.dataset.view === 'list') dialog.close();
      }
    } catch (reason) {
      if (dialog.dataset.view === 'list') report(reason);
    } finally {
      pending = undefined;
      refresh();
    }
  }

  function card(item: HeldRequest) {
    const article = element('article', 'held-item');
    article.dataset.heldId = item.id;
    const due = item.remindAt !== undefined && item.remindAt <= Date.now();
    article.dataset.due = String(due);
    const dates = element('div', 'held-dates');
    dates.append(element('span', '', '저장 · ' + date.format(item.createdAt)));
    if (item.remindAt !== undefined) {
      dates.append(element('span', 'held-reminder', (due ? '확인할 시간 · ' : '확인 예정 · ') + date.format(item.remindAt)));
    }
    const source = actions.source(item);
    article.append(identity(item, source), element('p', 'held-prompt', item.prompt), dates);
    const mismatch = actions.mode() !== item.mode;
    if (mismatch) {
      const mode = item.mode === 'live' ? '실제 AI' : '시뮬레이션';
      article.append(element('p', 'held-mismatch', `업무 대시보드에서 실행 모드를 ‘${mode}’로 바꾸면 실행할 수 있습니다.`));
    }
    const controls = element('div', 'held-actions');
    const busy = pending?.id === item.id;
    const remove = button(busy && pending?.remove ? '삭제 중…' : '삭제', 'remove');
    const run = button(busy && !pending?.remove ? '접수 중…' : '지금 실행', 'run');
    remove.disabled = !!pending;
    run.disabled = !!pending || mismatch || (!!item.sourceId && !source);
    remove.addEventListener('click', () => void act(item, true));
    run.addEventListener('click', () => void act(item, false));
    controls.append(remove, run);
    article.append(controls);
    return article;
  }

  function refresh() {
    // Storage events must never replace a draft or reset an unfinished date picker.
    if (!dialog.open || dialog.dataset.view !== 'list') return;
    const focused = document.activeElement as HTMLElement | null;
    const id = focused?.closest<HTMLElement>('.held-item')?.dataset.heldId;
    const scroll = content.scrollTop;
    try {
      const requests = actions.list();
      const expanded = new Set(Array.from(content.querySelectorAll('details[open]'),
        details => details.closest<HTMLElement>('.held-item')?.dataset.heldId));
      title.textContent = `대기함 · ${requests.length}건`;
      content.replaceChildren(...requests.map(card));
      for (const details of content.querySelectorAll<HTMLDetailsElement>('details')) {
        if (expanded.has(details.closest<HTMLElement>('.held-item')?.dataset.heldId)) details.open = true;
      }
      if (!requests.length) {
        const empty = element('div', 'held-empty');
        empty.append(element('h3', '', '보관한 요청이 없습니다.'), element('p', '', '채팅에서 작성한 요청을 대기함에 저장하면 여기에서 다시 확인할 수 있습니다.'));
        content.append(empty);
      }
      content.scrollTop = scroll;
      if (id) {
        const match = Array.from(content.querySelectorAll<HTMLElement>('button:enabled, summary')).find(control =>
          control.closest<HTMLElement>('.held-item')?.dataset.heldId === id &&
          control.dataset.heldAction === focused?.dataset.heldAction);
        (match ?? close).focus({ preventScroll: true });
      }
    } catch (reason) {
      report(reason);
    }
  }

  function open() {
    title.textContent = '대기함';
    show('list');
    refresh();
  }
  return { open, hold, refresh };
}
