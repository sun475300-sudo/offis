import { AgentProfile, categories, Category, directory, findProfiles } from '../agent/Directory';
import { officeAvatar } from './OfficeScene';

function label(className: string, text: string): HTMLSpanElement {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  return node;
}

/** Selection changes only the task composer. It never sends a request or replaces a draft. */
export function setupAgentPicker(onSelect: (agent?: AgentProfile) => void) {
  const trigger = document.querySelector<HTMLButtonElement>('#agent-picker')!;
  const dialog = document.querySelector<HTMLDialogElement>('#agent-directory')!;
  const search = dialog.querySelector<HTMLInputElement>('#agent-search')!;
  const filters = dialog.querySelector('#directory-filters')!;
  const grid = dialog.querySelector('#directory-grid')!;
  const current = dialog.querySelector('#directory-current')!;
  const input = document.querySelector<HTMLTextAreaElement>('#task-request-text')!;
  const placeholder = input.placeholder;
  const example = document.querySelector<HTMLButtonElement>('#agent-example')!;
  let selected: AgentProfile | undefined;
  let officeSelect: ((agent: AgentProfile) => void) | undefined;
  let category: Category = '전체';

  function updateComposer(agent?: AgentProfile) {
    selected = agent;
    const portraits = agent ? [agent] : directory.slice(0, 3);
    trigger.querySelector('.picker-portraits')!.replaceChildren(...portraits.map(officeAvatar));
    trigger.querySelector('.picker-current')!.textContent = agent ? `${agent.name} · ${agent.title}` : '팀 자동 배정';
    trigger.querySelector('.picker-action')!.textContent = agent ? '변경' : '에이전트 선택';
    input.placeholder = agent ? `예: ${agent.example}` : placeholder;
    example.hidden = !agent;
    example.textContent = agent ? `${agent.title} 예시` : '';
    example.dataset.taskExample = agent?.example ?? '';
    for (const other of document.querySelectorAll<HTMLButtonElement>('[data-task-example]:not(#agent-example)')) {
      other.hidden = !!agent;
    }
  }

  function choose(agent?: AgentProfile) {
    dialog.close();
    if (officeSelect && agent) return officeSelect(agent);
    updateComposer(agent);
    onSelect(agent);
    input.focus();
  }

  let active: AgentProfile | undefined;
  function clearFilters() {
    search.value = '';
    category = '전체';
    render();
  }

  function render() {
    for (const button of filters.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.textContent === category));
    }
    const matches = findProfiles(category, search.value);
    dialog.querySelector('#directory-count')!.textContent = `${matches.length}명`;
    grid.replaceChildren();
    grid.scrollTop = 0;
    if (!matches.length) {
      const empty = label('directory-empty', '검색 조건에 맞는 에이전트가 없습니다.');
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = '검색과 필터 초기화';
      reset.addEventListener('click', () => {
        clearFilters();
        search.focus();
      });
      empty.append(reset);
      grid.append(empty);
    }
    for (const agent of matches) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'directory-card';
      card.dataset.agentId = agent.id;
      card.setAttribute('aria-pressed', String(agent === active));
      const heading = document.createElement('span');
      heading.append(label('directory-name', agent.title), label('directory-title', agent.name));
      const marker = label('directory-marker', active === agent ? '✓' : '→');
      marker.setAttribute('aria-hidden', 'true');
      card.append(officeAvatar(agent), heading, marker, label('directory-description', agent.specialty));
      card.addEventListener('click', () => choose(agent));
      grid.append(card);
    }
  }

  for (const value of categories) {
    const filter = document.createElement('button');
    filter.type = 'button';
    filter.textContent = value;
    filter.addEventListener('click', () => {
      category = value;
      render();
    });
    filters.append(filter);
  }
  updateComposer();
  function open(agent?: AgentProfile, select?: (agent: AgentProfile) => void) {
    officeSelect = select;
    active = agent;
    dialog.querySelector<HTMLElement>('#directory-auto')!.hidden = !!select;
    current.textContent = `현재 담당 · ${active?.name ?? '팀 자동 배정'}`;
    clearFilters();
    dialog.showModal();
    if (window.matchMedia('(pointer: fine)').matches) search.focus();
  }
  trigger.addEventListener('click', () => open(selected));
  search.addEventListener('input', render);
  dialog.addEventListener('keydown', event => {
    // Don't pass navigation keys to the office camera, or interrupt Korean IME input.
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
    } else if (event.target === search && (event.key === 'ArrowDown' || event.key === 'Enter')) {
      event.preventDefault();
      const results = grid.querySelectorAll<HTMLButtonElement>('.directory-card');
      if (event.key === 'Enter' && results.length === 1) results[0].click();
      else grid.querySelector('button')?.focus();
    }
  });
  dialog.querySelector('#directory-close')!.addEventListener('click', () => dialog.close());
  dialog.querySelector('#directory-auto')!.addEventListener('click', () => choose());
  return open;
}
