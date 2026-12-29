import { getProfile } from '../agent/Directory';
import { demoProjectPlan } from './ProjectPlan';
import type { TaskInfo } from '../types';

function excerpt(text: string) {
  const line = text.trim().replace(/\s+/g, ' ');
  return line.length > 90 ? line.slice(0, 90) + '…' : line;
}

function escapeText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('`', '&#96;');
}

/** Plain-text draft supplied by the content specialist. The site worker reuses each line. */
function siteCopy(goal: string) {
  const shop = /책방|서점|독서|도서관/.test(goal);
  const cafe = /카페|커피|베이커리/.test(goal);
  const restaurant = /식당|음식점|레스토랑|맛집/.test(goal);
  const name = goal.match(/[“「‘"']([^”」’"'\n]{1,28})[”」’"']/)?.[1];
  const hours = goal.match(/\d{1,2}:\d{2}\s*[~–-]\s*\d{1,2}:\d{2}/g)?.at(-1);
  const lines = shop
    ? ['동네 책방', '다음 페이지에서 만나요', '천천히 책을 고르고 서로의 문장을 나누는 작은 동네 책방입니다.',
      '이달의 독서 모임', '오래 간직한 한 문장을 가져오세요. 함께 읽고 각자의 이야기를 나눕니다.']
    : cafe ? ['동네 카페', '한 잔의 여유가 있는 곳', '갓 내린 커피와 따스한 빵으로 오늘의 휴식을 준비합니다.',
      '오늘의 메뉴', '핸드드립 커피 · 카페라테 · 오늘 구운 빵']
    : restaurant ? ['동네 식당', '계절을 담은 한 끼', '작은 주방에서 제철 재료로 정성스럽게 차린 밥상을 만나보세요.',
      '오늘의 메뉴', '제철 나물 비빔밥 · 구운 두부 정식 · 오늘의 국']
    : ['우리의 프로젝트', '작은 아이디어에서 시작합니다', '함께 만들고 싶은 변화를 소개합니다.',
      '프로젝트 소개', excerpt(goal)];
  if (name) lines[0] = name;
  if (/짧게|간결하게/.test(goal)) lines[1] = lines[0];
  if (/영업시간|운영시간/.test(goal) || hours) lines.push('운영 시간', hours ?? '영업일과 시간을 확인한 뒤 기재하세요.');
  if (shop || restaurant || cafe || /주소|오시는\s?길/.test(goal)) lines.push('오시는 길', '도로명 주소와 가까운 정류장을 추가하세요.');
  return lines.join('\n');
}

// The sample is a self-contained static document. No scripts, remote assets or executable user content.
function siteSample(goal: string, inputs: TaskInfo[]) {
  const copy = inputs.find(t => t.requestedAgentId === 'ds-3')?.output ?? siteCopy(goal);
  const [name, headline, tagline, ...details] = copy.split('\n').map(escapeText);
  const columns = inputs.find(t => t.requestedAgentId === 'ds-1')?.output?.includes('한 열') ? '1fr' : '1fr 1fr';
  const cards = [];
  for (let i = 0; i + 1 < details.length; i += 2) {
    cards.push('<article><b>' + details[i] + '</b><p>' + details[i + 1] + '</p></article>');
  }
  return [
    '<!doctype html><html lang="ko"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escapeText(excerpt(goal)) + '</title>',
    '<style>*{box-sizing:border-box}body{margin:0;padding:5%;background:#fffaef;color:#193e33;font:14px/1.65 system-ui;word-break:keep-all;overflow-wrap:anywhere}',
    'header{display:flex;align-items:center;justify-content:space-between;gap:14px;border-bottom:1px solid #b6baa9;padding-bottom:11px;font-weight:bold}small{color:#715e4c;white-space:nowrap;font-weight:500}',
    'section{position:relative;padding:24px 20% 24px 0}section:after{content:"";position:absolute;right:3%;top:12%;width:15%;height:76%;max-width:100px;border-radius:55px 55px 5px 5px;background:radial-gradient(circle at 60% 35%,#fff1c1 0 14%,transparent 15%),radial-gradient(ellipse at 75% 115%,#195846 0 43%,transparent 44%),radial-gradient(ellipse at 15% 115%,#87aa80 0 50%,transparent 51%),#ffc88e}',
    'h1{font:700 clamp(24px,5vw,38px)/1.35 serif;letter-spacing:-1px;margin:0}p{margin:6px 0 0;font-size:13px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}article{background:#e0ecdd;padding:15px;border-radius:4px 14px 14px 14px}article:nth-child(even){background:#fae4d0}',
    '@media(max-width:420px){main{grid-template-columns:' + columns + '}section{padding-block:18px}}',
    '</style></head><body><header>' + name + '<small>OFFIS &nbsp; / &nbsp; 예시 페이지</small></header>',
    '<section><h1>' + headline + '</h1><p>' + tagline + '</p></section><main>' + cards.join('') + '</main></body></html>',
  ].join('\n');
}

const examples: Record<string, string> = {
  'ds-1': '첫 화면에는 제목과 핵심 행동 하나를 놓고, 설명과 이용 방법을 그 아래에 배치합니다. 모바일에서는 한 열로 읽도록 구성합니다.',
  'ds-3': '제목은 한 문장으로 쓰고, 소개 → 참여 방법 → 자주 묻는 질문 순으로 안내합니다. 확인 전인 날짜와 가격은 공개하지 않습니다.',
  'be-1': '첫 버전은 입력 → 유효성 검사 → 저장 → 목록 갱신 순서입니다. 빈 입력, 중복 제출, 저장 실패 시 재시도를 각각 확인합니다.',
  'be-2': '예시 계약 · POST /items 에서 이름을 검증하고 201과 항목 ID를 반환합니다. 잘못된 입력은 400으로 구분합니다.',
  'research': '자료 정리표 · 주장 | 출처 | 작성일 | 인용 근거 | 추가 확인. 제공되지 않은 수치와 출처는 빈칸으로 남깁니다.',
  'fe-3': '첫 실험은 소개 문구 두 가지를 비교합니다. 유입 경로와 공개 기간을 같게 두고 참여율을 기록합니다.',
  'do-4': '게시안 · 첫 장은 독자의 질문, 둘째 장은 사용 장면, 마지막 장은 참여 방법을 적습니다. 게시 전 링크와 공개 범위를 확인합니다.',
};

export function demoGoal(task: TaskInfo, source?: TaskInfo): string {
  const previous = [task.project?.demoContext, source?.requestPrompt].filter(Boolean);
  return [...new Set(previous), task.requestPrompt].join(' → ');
}

/** Local simulation passes deterministic template outputs along the same graph as live work. */
export function demoContribution(task: TaskInfo, inputs: TaskInfo[], source?: TaskInfo) {
  const work = inputs.filter(t => t.project?.phase === 'work');
  const person = getProfile(task.requestedAgentId!)!;
  const goal = demoGoal(task, source);
  if (task.project?.phase === 'work') {
    if (person.id === 'ds-3' && demoProjectPlan(goal).steps.some(t => t.agentId === 'fe-1')) {
      return siteCopy(goal);
    }
    if (person.id === 'fe-1') return '웹사이트 예시\n\n```html\n' + siteSample(goal, work) + '\n```';
    const inputNames = work.map(t => getProfile(t.requestedAgentId!)!.name).join(', ');
    return (inputNames ? inputNames + '의 자료를 바탕으로 정리한 예시입니다.\n' : '')
      + (examples[person.id] ?? [person.deliverable, '준비할 자료 · ' + person.input, '검토 기준 · ' + person.review].join('\n'));
  }
  if (task.project?.phase === 'review') {
    return '담당자 초안 ' + work.length + '건을 모았습니다. 확인할 항목\n'
      + work.map(t => '• ' + getProfile(t.requestedAgentId!)!.review).join('\n');
  }
  const review = inputs.find(t => t.project?.phase === 'review')!;
  const site = work.find(t => t.requestedAgentId === 'fe-1');
  return ['[시뮬레이션] ' + excerpt(goal), site?.output ?? work.map(t =>
    getProfile(t.requestedAgentId!)!.title + '\n' + t.output).join('\n\n'), review.output,
    '로컬 서식으로 만든 예시입니다. 실제 AI 작성이나 외부 실행은 없었습니다.'].join('\n\n');
}
