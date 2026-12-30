/** The portable document contains only approved fields. No URLs, task payloads or HTML. */
export const scenes = [
  ['sc2', 'SC2 게임 AI', '관찰하고, 경로를 고르고, 움직입니다.', '경로 탐색', '#6ee3bd'],
  ['atc', '민간 ATC 연구용 시뮬레이터', '가상의 항적으로 관제 상황을 그립니다.', '항적 관찰', '#8ecaf9'],
  ['lab', 'AI Training Lab', '표본에서 검토까지, 한 번의 학습 흐름을 따라갑니다.', '학습 흐름', '#afafff'],
  ['sky', 'SKY LOG Class40', '드론축구 경기에서 기체를 구별하고 이동 경로를 검토합니다.', '경기 분석', '#ffda8b'],
  ['drone', '드론축구 시뮬레이터', '방향을 바꾸며 링에 접근합니다.', '링 접근', '#ff9976'],
  ['offis', 'Offis 직원들의 영상 제작 과정', '다섯 클립의 제작 기록을 픽셀 사무실에서 되짚습니다.', '메이킹', '#f5acd1'],
] as const;
export const FPS = 24;
export const WIDTH = 1280;
export const HEIGHT = 720;
export const FORMAT = 'offis-storyboard-v1';
export type Shot = { id: string; caption: string; seconds: number; parts?: string[] };
export type ClipRecord = { index: number; frames: number; bytes: number; poster?: HTMLCanvasElement };
export const defaultShots = (): Shot[] => scenes.map(([id, , caption]) => ({ id, caption, seconds: 15 }));
export const duration = (shots: Shot[]) => shots.reduce((total, shot) => total + shot.seconds, 0);
export const timecode = (seconds: number) =>
  [Math.floor(seconds / 60), Math.floor(seconds % 60)].map(n => String(n).padStart(2, '0')).join(':');

export function frameAt(shots: Shot[], seconds: number, fps = FPS) {
  let offset = 0;
  for (const [index, shot] of shots.entries()) {
    if (seconds < offset + shot.seconds || index === shots.length - 1) {
      const local = Math.max(0, Math.min(shot.seconds * fps - 1, Math.floor((seconds - offset) * fps + 1e-6)));
      return { index, t: local / (shot.seconds * fps - 1) };
    }
    offset += shot.seconds;
  }
  throw new Error('장면이 없습니다.');
}

export function checkCaption(text: unknown) {
  if (typeof text !== 'string' || !text.trim() || text.length > 44 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text)) {
    throw new Error('자막은 한 줄에 1~44자로 입력하세요.');
  }
  // A guard for common mistakes, not a substitute for the author's review.
  if (/(?:https?:|www\.|@|[<>]|(?:api[ _-]?key|bearer|token|password|비밀번호|비밀키|기밀|사내 전용)|sk[-_]|gh[pousr]_|github_pat_|AKIA|[a-z0-9_-]{24})/i.test(text)) {
    throw new Error('연락처, 링크, 키 또는 비공개 정보가 의심됩니다. 공개 가능한 설명만 입력하세요.');
  }
}

export function validateShots(value: unknown): Shot[] {
  if (!Array.isArray(value) || value.length !== scenes.length) throw new Error('콘티에는 6개 장면이 필요합니다.');
  return scenes.map(([id], i) => {
    const item = value[i];
    if (!item || item.id !== id || Object.keys(item).some(key => !['id','caption','seconds','parts'].includes(key))) {
      throw new Error('정해진 장면 순서와 콘티 형식을 확인하세요.');
    }
    checkCaption(item.caption);
    if (!Number.isInteger(item.seconds) || item.seconds < 5 || item.seconds > 30) {
      throw new Error('장면 길이는 5~30초 사이의 정수로 입력하세요.');
    }
    const shot: Shot = { id, caption: item.caption.trim(), seconds: item.seconds };
    if ('parts' in item) {
      if (!Array.isArray(item.parts) || item.parts.length > 4) throw new Error('세부 컷은 장면당 5개까지 지원합니다.');
      shot.parts = item.parts.map((part: unknown) => { checkCaption(part); return (part as string).trim(); });
    }
    return shot;
  });
}

export function importShots(text: string) {
  if (text.length > 8192) throw new Error('콘티 파일은 8 KB까지 지원합니다.');
  let doc;
  try { doc = JSON.parse(text); } catch { throw new Error('올바른 JSON 파일을 선택하세요.'); }
  if (doc?.format !== FORMAT || Object.keys(doc).length !== 2) throw new Error('Offis 콘티 파일을 선택하세요.');
  const shots = validateShots(doc.shots);
  if (shots.some(s => s.parts)) throw new Error('세부 컷은 v2 프로젝트로 열어 주세요.');
  return shots;
}

export function cut(shots: Shot[], test: boolean) {
  return validateShots(shots).map(shot => ({ ...shot, seconds: test ? 2.5 : shot.seconds }));
}

// Advisory only. Proper nouns may legitimately contain these characters.
export function captionReview(shots: Shot[]) {
  return shots.flatMap((s, i) => /\p{Script=Han}/u.test([s.caption, ...s.parts ?? []].join("")) ? [i + 1] : []);
}

export const standard = { width: 1280, height: 720, fps: 24 };
export const cinema = { width: 1920, height: 1080, fps: 30 };
export const bookends = [
  { id: 'opening', caption: '오프닝', seconds: 4 },
  { id: 'ending', caption: '엔딩', seconds: 6 },
];
export const timelineLength = (shots: Shot[], wide: boolean) => duration(shots) + (wide ? 10 : 0);
export function locate(shots: Shot[], position: number, wide: boolean) {
  if (!wide) return frameAt(shots, position);
  const start = bookends[0].seconds;
  const end = start + duration(shots);
  if (position < start) return { index: 6, t: frameAt([bookends[0]], position, cinema.fps).t };
  if (position >= end) return { index: 7, t: frameAt([bookends[1]], position - end, cinema.fps).t };
  return frameAt(shots, position - start, cinema.fps);
}
export function captionAt(shot: Shot, t: number) {
  const captions = [shot.caption, ...shot.parts ?? []];
  return captions[Math.min(captions.length - 1, Math.floor(t * captions.length))];
}

/** The six subjects stay locked. Within each subject, captions form editable cuts. */
export function presentationShots(): Shot[] {
  const shots = defaultShots().map((shot, i) => ({ ...shot, seconds: i === 5 ? 20 : 12 }));
  shots[0].caption = '봇이 목표를 향해 이동하는 경로를 살펴봅니다.';
  shots[1].caption = '가상의 도심을 배경으로 민간 공역을 연구합니다.';
  shots[2].caption = '피아노와 한글 타자를 연습하는 모습을 그려 봅니다.';
  shots[2].parts = ['숫자 퍼즐에서는 한 줄의 숫자를 왼쪽으로 모읍니다.', '같은 숫자가 합쳐진 결과를 입력과 비교합니다.'];
  shots[3].caption = '드론축구 경기에서 기체마다 ID를 붙여 추적합니다.';
  shots[3].parts = ['가상의 경기 장면으로 기체별 경로를 검토합니다.'];
  shots[4].caption = '조종 스틱으로 기체의 방향을 바꿔 봅니다.';
  shots[4].parts = ['실제 기체 없이 드론축구를 연습하는 모의 장면입니다.'];
  shots[5].parts = ['다섯 클립의 프레임 수와 용량은 이번 출력에서 기록했습니다.'];
  return shots;
}
