import { presentationShots, validateShots } from './Storyboard';
import type { Recording } from './Recording';

export const isPromo = (request: string) => /^\/홍보영상(?:\s|$)/u.test(request.trim());
export type Notice = (state: 'waiting' | 'running' | 'completed' | 'cancelled' | 'failed' | 'closed',
  detail: string, video?: Blob) => void;

// This explicit chat action chooses a fixed local template. No chat text becomes a caption.
export function promoShots() {
  const lines = [
    ['두 무리는 어떻게 서로 다른 길을 찾을까요?', '가상 좌표를 따라 이동 모듈이 그린 경로입니다.', '공개 보고서에서는 시험 항목을 골라 볼 수 있습니다.'],
    ['하늘에서 본 서울, 배송 경로가 입체로 펼쳐집니다.', '민간 배송 데모를 5배속으로 실행해 시간을 압축했습니다.'],
    ['건반에서 시작하는 실험, 보기 수를 직접 정합니다.', '한글 타자도 학습 전에 화면 구성을 바꿔 봅니다.', '2048은 모델 없이 무작위로 움직이는 예시입니다.'],
    ['한 화면에서 기체 열 대의 움직임을 따라갑니다.', '가상 영상과 시험 좌표를 한 프레임씩 살펴봅니다.', '검토할 순간에 메모를 남기고 다시 재생합니다.'],
    ['훈련장에서 직접 조종해 골대까지 접근합니다.', '이륙부터 비행까지, 가상 컴퓨터 녹화 시간을 압축했습니다.'],
    ['다섯 프로젝트가 한 편의 영상으로 이어집니다.', '방금 출력한 다섯 클립의 제작 기록을 따라가 보세요.', '기록은 이번 작업에서, 직원의 움직임은 픽셀 연출로 담았습니다.'],
  ];
  return validateShots(presentationShots().map((s,i)=>({...s,caption:lines[i][0],parts:lines[i].slice(1)})));
}

type Media = ReadonlyMap<number, Pick<Recording,'kind'>>;

export function promoCount(sources: Media) {
  return [0,1,2,3,4].filter(i => ['module','demo','recording'].includes(sources.get(i)?.kind ?? '')).length;
}

export const promoReady = (sources: Media) => promoCount(sources) === 5;
