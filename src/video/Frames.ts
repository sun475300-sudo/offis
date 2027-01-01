import { sources, type Recording } from './Recording';
import { drawStrategy, drawRadar } from './Strategy';
import { drawTraining } from './Training';
import { drawFlight } from './Flight';
import { drawDrone } from './Drone';
import { drawReplay } from './PixelReplay';
import { drawTaskReplay, type TaskReplay } from './TaskReplay';
import { drawTitle } from './Titles';
import { drawLesson } from './LabIntro';
import { drawControls } from './Controls';
import { captionAt, scenes, WIDTH, HEIGHT, type ClipRecord, type Shot } from './Storyboard';

const artworks = [drawStrategy, drawRadar, drawTraining, drawFlight, drawDrone, drawReplay];
const font = '"Pretendard", "Noto Sans CJK KR", "Malgun Gothic", sans-serif';

/** Only this clean canvas goes into the encoder. Never capture a browser tab. */
export function paint(c: CanvasRenderingContext2D, index: number, t: number, shot: Shot, clips: readonly ClipRecord[], recording?: Recording, presentation = false, replay?: TaskReplay) {
  if (index >= 6) {
    c.save();
    drawTitle(c, index === 7, t);
    c.restore();
    return;
  }
  const lesson = presentation && index === 2 && (!recording || recording.kind === 'module') && t < 1/3;
  const [, title, , , accent] = scenes[index];
  c.save();
  c.fillStyle = '#091222';
  c.fillRect(0, 0, WIDTH, HEIGHT);
  if (lesson) drawLesson(c, t*3);
  else if (recording && index < 5) {
    const v = recording.media;
    const vw = 'videoWidth' in v ? v.videoWidth : v.naturalWidth;
    const vh = 'videoHeight' in v ? v.videoHeight : v.naturalHeight;
    const scale = Math.min(WIDTH / vw, (recording.limitToSafeArea ? 456 : HEIGHT) / vh);
    const w = vw * scale, h = vh * scale;
    c.drawImage(v, (WIDTH-w)/2, ((recording.limitToSafeArea ? 630 : HEIGHT)-h)/2, w, h);
  } else {
    if (presentation && index === 2) drawPractice(c, (t - 1/3) * 1.5);
    else if (index === 5 && replay) drawTaskReplay(c,t,replay);
    else artworks[index](c,t,clips);
    if (presentation && index === 4 && t < .25) drawControls(c, t * 4);
  }
  c.restore();

  c.save();
  const veil = c.createLinearGradient(0, 0, 0, HEIGHT);
  for (const [stop, color] of [[0,'#081323bd'],[.16,'#08132300'],[.68,'#07111e00'],
    [.78,'#081321ab'],[.87,'#071321f5'],[1,'#071321']] as const) veil.addColorStop(stop, color);
  c.fillStyle = veil;
  c.fillRect(0, 0, WIDTH, HEIGHT);
  c.textBaseline = 'middle';
  c.fillStyle = accent;
  for (let i = 0; i < 3; i++) c.fillRect(51 + i*10, 37 + (2-i)*4, 6, 16 + i*4);
  c.fillStyle = '#fff';
  c.font = 'bold 21px sans-serif';
  c.fillText('Offis', 91, 50);
  c.fillStyle = '#e1ebf5';
  c.font = '16px monospace';
  c.fillText(' /  PORTFOLIO    0' + (index + 1) + '  /  06', 148, 50);
  const disclosure = lesson ? '피아노 · 타자 연습 모의 화면' : index !== 5 ? (recording?.credit?.(t) ?? sources[recording?.kind ?? 'mock']) : replay ? '업무 기록 재현 · 시간 압축' : clips.length === 5
    ? '실제 출력 기록  ·  직원 동작은 연출' : '미리보기  ·  예시 기록';
  c.font = 'bold 18px ' + font;
  const width = c.measureText(disclosure).width + 60;
  c.fillStyle = '#091932ee';
  c.beginPath();
  c.roundRect(1232 - width, 29, width, 42, 21);
  c.fill();
  c.fillStyle = accent;
  c.beginPath();
  c.arc(1254 - width, 50, 5, 0, Math.PI*2);
  c.fill();
  c.fillStyle = '#fff';
  c.fillText(disclosure, 1270 - width, 49);

  // Preserve legibility even when paused on the very first frame.
  const enter = (1 - Math.min(1, t*9)) ** 3;
  c.translate(0, enter * 12);
  c.fillStyle = accent;
  c.fillRect(52, 572, 6, 89);
  c.fillStyle = '#fff';
  c.font = 'bold 48px ' + font;
  c.fillText(title, 82, 588, 1108);
  c.fillStyle = '#dae6f6';
  c.font = '26px ' + font;
  c.fillText(index === 5 && replay ? '기록 기반 재현 · 실제 촬영 및 독립 검증 아님' : captionAt(shot, t), 83, 647, 1136);
  c.restore();
  c.fillStyle = '#27364a';
  c.fillRect(0, 714, WIDTH, 6);
  c.fillStyle = accent;
  c.fillRect(0, 714, Math.round(t * WIDTH), 6);
}


// Illustrative rows for the offline preset. There is no player, model or live score.
function drawPractice(c: CanvasRenderingContext2D, t: number) {
  c.fillStyle = '#101832';
  c.fillRect(0, 0, WIDTH, HEIGHT);
  const rows = [[2, 2, 0, 4], [4, 0, 4, 8], [0, 2, 0, 2]];
  const outputs = [[4, 4, 0, 0], [8, 8, 0, 0], [4, 0, 0, 0]];
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = 'bold 23px ' + font;
  c.fillStyle = '#93e6db';
  c.fillText('입력 예시', 320, 132);
  c.fillText('결과 예시', 960, 132);
  for (let i=0; i<3; i++) {
    const y = 230+i*110;
    const phase = Math.min(1, Math.max(0,(t - i*.14) * 4));
    c.fillStyle = '#b6aaff';
    c.fillRect(575,y-2,130*phase,4);
    for (const side of [0,1]) {
      const values = side === 0 ? rows[i] : outputs[i];
      for (let j=0; j<4; j++) {
        const x = 158 + j*108 + side*640;
        c.fillStyle = '#253554';
        c.beginPath(); c.roundRect(x-46,y-46,92,92,14); c.fill();
        if (!values[j] || (side && phase < 1)) continue;
        c.fillStyle = '#bcf5e4'; c.font = 'bold 40px monospace';
        c.fillText(String(values[j]), x, y);
      }
    }
  }
}
