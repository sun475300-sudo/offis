// A private Playwright page. Each invocation commits ONE clip, so interruption
// does not discard all work. No access to the chat, API, cookies or user tabs.
import { encoderFor } from './Encoder';
import { mp4 } from './Mp4';
import { promoShots } from './Promo';
import { localRecording, type Recording } from './Recording';
import { bookends, cinema, cut, standard, validateShots, type ClipRecord } from './Storyboard';

function storyboard(live: boolean, full: boolean) {
  const shots = promoShots();
  if (live) {
    shots[0].parts = ['가상 좌표를 따라 이동 모듈이 그린 경로입니다.', '게임을 실행하지 않고 이동 함수만 시험했습니다.'];
    shots[1].parts = ['민간 배송 데모에서 도심 위를 지나는 기체를 살펴봅니다.'];
    shots[2].parts = ['한글 타자도 학습 전에 화면 구성을 바꿔 봅니다.', '2048은 모델 없이 무작위로 움직입니다.', '보드 수를 바꿔 같은 실험을 살펴봅니다.'];
    shots[3].parts = ['가상 영상에서 검토할 순간에 메모를 남깁니다.', '시험 좌표와 함께 영상을 다시 재생합니다.'];
    shots[4].caption = '가상 조종 입력에 따른 물리 모듈의 반응입니다.';
    shots[4].parts = ['이전 훈련장 녹화에서 이륙과 비행을 확인합니다.', '기체가 움직이는 동안 카메라로 골대를 따라갑니다.'];
  }
  if (!full) {
    const short = ['가상 좌표로 이동 경로를 시험합니다.', '서울 도심을 무대로 한 민간 배송 데모입니다.',
      '모델 없이 무작위로 움직이는 2048입니다.', '가상 영상에서 기체 열 대의 움직임을 따라갑니다.',
      live ? '물리 모듈의 반응과 훈련장 비행을 살펴봅니다.' : '가상 훈련장에서 기체를 조종합니다.',
      '이번 작업에서 완성한 다섯 클립입니다.'];
    shots.forEach((shot, i) => { shot.caption = short[i]; delete shot.parts; });
  }
  return [...cut(validateShots(shots), !full), ...full ? bookends : []];
}

async function receipt(file: File, index: number, frames: number): Promise<ClipRecord> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.muted = true;
    const ready = new Promise<void>((resolve,reject) => {
      video.onseeked = () => resolve();
      video.onerror = () => reject(new Error('클립 포스터를 읽을 수 없습니다.'));
      video.onloadedmetadata = () => { video.currentTime = video.duration * .67; };
    });
    video.src = url;
    await ready;
    const poster = document.createElement('canvas');
    poster.width = 188;
    poster.height = 90;
    const k = video.videoWidth / 1280;
    poster.getContext('2d')!.drawImage(video, 0, 82*k, video.videoWidth, 455*k, 0,0,188,90);
    return { index, frames, bytes: file.size, poster };
  } finally { URL.revokeObjectURL(url); }
}

async function render({index, full, live}: {index: number; full: boolean; live: boolean}) {
  const files = Array.from(document.querySelector<HTMLInputElement>('#source')!.files!);
  const shots = storyboard(live, full);
  const profile = full ? cinema : standard;
  if (!shots[index] || files.length !== (index < 5 ? 1 : index === 5 ? 5 : 0)) throw Error('소재 누락');
  const records = index === 5 ? await Promise.all(files.map((file,i) =>
    receipt(file, i, shots[i].seconds * profile.fps))) : [];
  const media = new Map<number, Recording>();
  if (index < 5) {
    const input = await localRecording(files[0]);
    if (input.kind !== 'recording') throw Error('동영상 필요');
    input.start = full ? 0 : [3, 4, 8.5, 7, live ? 3 : 6][index];
    input.limitToSafeArea = live && (index === 2 || index === 3);
    input.kind = index === 0 ? 'module' : index === 1 ? 'demo' : 'recording';
    const credits = ['이동 모듈 · 가상 입력', '민간 데모 · 서울 배송', '실행 화면 · 모델 미사용',
      '뷰어 실행 · 가상 자료', '이전 게임 녹화'];
    input.credit = t => {
      if (live && index === 4) return t < (full ? 1/3 : .4) ? '물리 모듈 · 가상 입력' : credits[4];
      return (live ? '' : '이전 녹화 · ') + (index === 4 ? '훈련장' : credits[index]);
    };
    media.set(index, input);
  }
  try {
    const encode = encoderFor(media, shots.map(shot => shot.seconds), full);
    const track = await encode(shots[index], index, records, new AbortController().signal, () => {});
    if (track.samples.length !== shots[index].seconds * profile.fps) throw Error('프레임 누락');
    const a = document.createElement('a');
    a.download = 'clip.mp4';
    a.href = URL.createObjectURL(mp4(track, profile));
    a.click();
  } finally { media.get(index)?.release(); }
}
Object.assign(window, { render });
