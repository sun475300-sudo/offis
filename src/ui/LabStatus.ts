/**
 * AI Training Lab 학습 기록 요약을 보여 주는 읽기 전용 패널.
 * 서버가 준 상태만 그리고, 숫자나 문자열을 HTML로 해석하지 않는다.
 */
import './lab-status.css';

type LabRun = {
  id: number;
  gameTitle: string;
  methodTitle: string;
  characters: number;
  gen: number;
  targetGens: number;
  isRate: boolean;
  scoreName: string;
  unit: string;
  score: number | null;
  best: number | null;
  practice: number;
  startedAt: string;
};

type LabView =
  | { available: true; publishedAt: string; runs: LabRun[]; skipped: number }
  | { available: false; reason: string };

const REASONS: Record<string, string> = {
  'not-configured': 'Lab 상태 파일 경로(OFFIS_LAB_STATUS)가 설정되지 않았습니다.',
  missing: 'Lab 상태 파일이 아직 없습니다. Lab에서 학습을 한 세대 이상 진행하면 만들어집니다.',
  unreadable: 'Lab 상태 파일을 읽을 수 없습니다. 파일 권한을 확인하세요.',
  'too-large': 'Lab 상태 파일이 예상보다 큽니다. Lab에서 새로 만들어진 파일인지 확인하세요.',
  'invalid-json': 'Lab 상태 파일을 해석하지 못했습니다.',
  'unsupported-version': '이 Offis가 모르는 Lab 상태 파일 형식입니다.',
  'invalid-runs': 'Lab 상태 파일에 실행 목록이 없습니다.',
};

export function labScore(run: LabRun): string {
  if (run.score === null) return '미측정';
  if (run.isRate) return `${(run.score * 100).toFixed(1)}%`;
  return `${Math.round(run.score).toLocaleString('ko-KR')}${run.unit ? ' ' + run.unit : ''}`;
}

export function labRow(run: LabRun): string {
  const progress = run.targetGens ? ` · 목표 ${run.targetGens}세대` : '';
  return `#${run.id} ${run.gameTitle} · ${run.methodTitle} · 캐릭터 ${run.characters}개 · ${run.gen}세대${progress}` +
    ` · ${run.scoreName || '평가'} ${labScore(run)}`;
}

export function renderLab(root: HTMLElement, view: LabView): void {
  root.replaceChildren();
  if (!view.available) {
    const message = document.createElement('p');
    message.className = 'lab-status-empty';
    message.textContent = REASONS[view.reason] ?? 'Lab 상태를 표시할 수 없습니다.';
    root.append(message);
    return;
  }
  if (!view.runs.length) {
    const message = document.createElement('p');
    message.className = 'lab-status-empty';
    message.textContent = 'Lab에 저장된 실행 기록이 없습니다.';
    root.append(message);
  }
  const list = document.createElement('ul');
  list.className = 'lab-status-list';
  for (const run of view.runs) {
    const item = document.createElement('li');
    item.textContent = labRow(run);
    list.append(item);
  }
  root.append(list);
  if (view.skipped) {
    const note = document.createElement('p');
    note.className = 'lab-status-empty';
    note.textContent = `표시하지 않은 기록 ${view.skipped}건이 있습니다.`;
    root.append(note);
  }
}

/** 서버의 /api/offis/lab을 읽어 패널을 채운다. 실패해도 다른 화면 동작은 막지 않는다. */
export async function refreshLabStatus(root: HTMLElement, fetchImpl: typeof fetch = fetch): Promise<void> {
  try {
    const response = await fetchImpl('/api/offis/lab', { cache: 'no-store' });
    if (!response.ok) throw new Error(String(response.status));
    const view = await response.json() as LabView;
    if (!view || typeof view !== 'object' || typeof view.available !== 'boolean') throw new Error('shape');
    renderLab(root, view);
  } catch {
    renderLab(root, { available: false, reason: 'unreadable' });
  }
}
