import { getProfile } from '../agent/Directory';
import { agentPortrait } from '../ui/AgentPortrait';
import type { ClipRecord } from './Storyboard';

type Context = CanvasRenderingContext2D;

const staff = ['fe-1', 'pm-1', 'sunwoo', 'ds-1', 'qa-1'];
const stages = ['기획 · 콘티 구성', '디자인 · 색상 선택', '편집 · 클립 연결', '검수 · 자막 확인', '출력 · MP4 저장'];
const colors = ['#5df3d9', '#b8ec79', '#c6a0ff', '#74d5ff', '#ffad69'];
const ink = '#101328';
const white = '#fff4da';
const tau = Math.PI * 2;
const snap = (v: number) => 2 * Math.round(v / 2);

function box(c: Context, color: string, x: number, y: number, w: number, h: number) {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}

function glow(c: Context, color: string, x: number, y: number, radius: number) {
  const light = c.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, color);
  light.addColorStop(1, color.slice(0, 7) + '00');
  c.fillStyle = light;
  c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function line(c: Context, color: string, x: number, y: number, u: number, v: number) {
  const steps = Math.ceil(Math.max(Math.abs(x - u), Math.abs(y - v)) / 2);
  for (let i = 0; i <= steps; i++) {
    const s = i / (steps || 1);
    box(c, color, snap(x + (u - x) * s), snap(y + (v - y) * s), 2, 2);
  }
}

function ring(c: Context, color: string, x: number, y: number, rx: number, ry = rx) {
  for (let a = 0; a < tau; a += 1 / Math.max(rx, ry)) {
    box(c, color, snap(x + Math.cos(a) * rx), snap(y + Math.sin(a) * ry), 2, 2);
  }
}

function plant(c: Context, x: number, y: number, size: number) {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  box(c, '#16444c', -1, -24, 2, 18);
  for (const side of [-1, 1]) {
    c.scale(side, 1);
    for (let i = 0; i < 3; i++) {
      const top = -25 + 5 * i + side;
      const width = 4 + 2 * i;
      for (let j = 0; j < width; j++) {
        const y = top + Math.floor((width - j) / 2);
        box(c, '#247569', j, y, 1, 2);
        if (j > 0) box(c, '#42b186', j, y - 1, 1, 2);
      }
      box(c, '#8ce5a7', width - 2, top - 1, 2, 1);
    }
    c.scale(side, 1);
  }
  box(c, ink, -8, -9, 16, 10);
  box(c, '#ad574d', -7, -8, 14, 8);
  box(c, '#e88056', -6, -7, 9, 6);
  box(c, '#ffba7a', -8, -9, 16, 2);
  c.restore();
}

function studio(c: Context, time: number) {
  const sky = c.createLinearGradient(0, 0, 0, 720);
  for (const [y, color] of [
    [0, '#11152d'], [100, '#252a51'], [270, '#6c568c'], [386, '#f89779'],
    [390, '#3d355a'], [540, '#242039'], [720, '#101327'],
  ] as const) sky.addColorStop(y / 720, color);
  c.fillStyle = sky;
  c.fillRect(0, 0, 1280, 720);

  // Twilight skyline, office window mullions and reflected light on the floor.
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 28; j++) {
      const x = 48 * j - i * 22;
      const top = 304 + i * 48 - (j * 31 % 9) * 8;
      const shade = i ? '#30355a' : '#565482';
      box(c, shade, x, top, 46, 390 - top);
      box(c, shade, x + 8, top - 8, 24, 8);
      if (j % 4 === 0) {
        box(c, shade, x + 16, top - 28, 4, 24);
        if (Math.sin(time * 4 + j) > 0) box(c, '#ff847d', x + 16, top - 28, 4, 4);
      }
      for (let y = top + 6; y < 386; y += 12) {
        for (let k = 0; k < 3; k++) {
          if ((y + 3 * k + j) % 7 < 3) box(c, k ? '#ffcf8d91' : '#93ceec80', x + 6 + k * 12, y, 6, 6);
        }
      }
    }
  }
  for (let x = 100; x < 1280; x += 216) {
    box(c, '#242645', x - 8, 88, 16, 304);
    box(c, '#514e72', x - 8, 88, 4, 304);
  }
  box(c, '#ffc892', 0, 386, 1280, 4);
  box(c, ink, 0, 390, 1280, 16);
  box(c, '#66435a', 0, 406, 1280, 6);
  for (let y = 422; y < 720; y += 32) {
    box(c, '#0d10232e', 0, y, 1280, 3);
    for (let x = 0; x < 1390; x += 192) {
      box(c, '#0d10232e', x - (y % 64), y, 3, 32);
    }
  }
  for (const x of [48, 1232]) {
    box(c, ink, x - 3, 82, 6, 94);
    box(c, '#b47259', x - 12, 168, 24, 12);
    box(c, '#dd8e58', x - 22, 178, 44, 10);
    box(c, '#ffb760', x - 30, 188, 60, 8);
    box(c, white, x - 22, 196, 44, 6);
    glow(c, '#ffb45385', x, 207, 92);
    plant(c, x, 490, 5);
  }
}

// Five animated pixel thumbnails echo the preceding scenes. These are drawn
// from scratch, never captured from a user's screen or a live task.
function miniature(c: Context, index: number, time: number) {
  const color = colors[index];
  const phase = time / 3 % 1;
  c.save();
  c.beginPath();
  c.rect(0, 0, 188, 90);
  c.clip();
  box(c, ['#103b47', '#143733', '#30204f', '#0c344d', '#243354'][index], 0, 0, 188, 90);
  for (let i = 0; i < 188; i += 18) {
    box(c, '#d0fbff12', i, 0, 2, 90);
    box(c, '#d0fbff12', 0, i, 188, 2);
  }
  if (index === 0) {
    for (let i = 0; i < 12; i++) {
      box(c, '#245e60', i * 36 % 188, i * 52 % 90, 24, 12);
    }
    const route = [[16, 64], [42, 64], [64, 42], [104, 42], [126, 20], [164, 20]];
    line(c, '#fa886a', 104, 42, 130, 68);
    line(c, '#fa886a', 130, 68, 160, 68);
    box(c, '#fa886a', 156, 64, 10, 10);
    for (let i = 1; i < route.length; i++) {
      const [x, y] = route[i - 1];
      const [u, v] = route[i];
      line(c, color, x, y, u, v);
      box(c, color, u - 2, v - 2, 6, 6);
      const s = phase * (route.length - 1) - i + 1;
      if (s >= 0 && s < 1) {
        const a = snap(x + s * (u - x)), b = snap(y + s * (v - y));
        ring(c, color, a, b, 12);
        box(c, white, a - 4, b - 4, 10, 10);
      }
    }
  } else if (index === 1) {
    for (const r of [12, 26, 40]) ring(c, '#408570', 94, 44, r);
    for (let k = 0; k < 12; k++) {
      const a = phase * tau - k * 0.05;
      line(c, k ? '#549854' : color, 94, 44, 94 + 40 * Math.sin(a), 44 - 40 * Math.cos(a));
    }
    for (const side of [-1, 1]) {
      const x = snap(94 + side * (phase - 0.5) * 146), y = snap(44 + side * 16 + 8 * Math.sin(tau * phase));
      for (let k = 1; k <= 4; k++) box(c, color, x - side * 8 * k, y, 4, 2);
      box(c, white, x - 6, y - 2, 14, 4);
      box(c, white, x, y - 8, 4, 16);
      box(c, white, x - side * 6, y - 4, 2, 8);
    }
  } else if (index === 2) {
    for (let layer = 0; layer < 3; layer++) {
      const x = 34 + layer * 60;
      for (let j = 0; j < 3; j++) {
        const y = 20 + j * 24;
        if (layer < 2) {
          for (let k = 0; k < 3; k++) line(c, '#8767b8', x, y, x + 60, 20 + k * 24);
        }
        box(c, color, x - 6, y - 6, 14, 14);
        box(c, Math.floor(phase * 3) === layer ? white : '#654c94', x - 4, y - 4, 10, 10);
      }
    }
    glow(c, '#b985ffcc', 34 + phase * 120, 44, 36);
    box(c, white, snap(34 + phase * 120), 42, 6, 6);
  } else if (index === 3) {
    // A mock tracker follows a caged drone through the arena.
    box(c, '#217375', 0, 70, 188, 20);
    line(c, '#6ec7ce', 0, 80, 188, 80);
    for (const u of [14, 172]) {
      box(c, '#7996af', u, 52, 4, 24);
      for (const r of [9, 11]) ring(c, '#ffab60', u, 34, r, r+8);
    }
    const x = snap(84 - 44 * Math.cos(tau * phase));
    const y = snap(46 + 6 * Math.sin(2 * tau * phase));
    for (let k = 1; k < 8; k++) {
      const a = tau * phase - k * .11;
      box(c, '#67bad9', snap(84 - 44 * Math.cos(a)), snap(46 + 6 * Math.sin(a*2)), 4, 4);
    }
    ring(c, white, x, y, 12);
    ring(c, '#a9efff', x, y, 6, 12);
    box(c, color, x - 10, y - 2, 22, 6);
    box(c, ink, x - 2, y - 2, 6, 6);
    for (const dx of [-18, 18]) for (const dy of [-18, 18]) {
      box(c, '#80ffbf', x + dx, y + dy, dx < 0 ? 8 : -8, 2);
      box(c, '#80ffbf', x + dx, y + dy, 2, dy < 0 ? 8 : -8);
    }
    box(c, ink, x - 24, y - 40, 50, 20);
    c.font = 'bold 15px monospace';
    c.fillStyle = '#80ffbf';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('ID 04', x - 21, y - 29);
  } else {
    box(c, '#23566c', 0, 66, 188, 24);
    for (let x = 0; x < 188; x += 30) line(c, '#4c97a4', x, 66, x * 1.3 - 30, 90);
    line(c, '#a7e6e7', 0, 76, 188, 76);
    box(c, '#92b2cc', 154, 54, 4, 18);
    for (let rx = 12; rx <= 16; rx += 2) ring(c, color, 156, 36, rx, rx + 8);
    const x = snap(30 + 98 * phase), y = snap(44 + Math.sin(tau * phase) * 14);
    ring(c, white, x, y, 18);
    ring(c, white, x, y, 8, 18);
    ring(c, white, x, y, 18, 8);
    box(c, color, x - 12, y - 2, 26, 6);
    box(c, ink, x - 4, y - 4, 10, 10);
  }
  c.restore();
}

function frame(c: Context, index: number, time: number, active: boolean, record?: ClipRecord) {
  const accent = colors[index];
  if (active) glow(c, accent + '69', 0, 192, 136);
  box(c, ink, -104, 120, 208, 136);
  box(c, active ? accent : '#535373', -100, 120, 200, 136);
  box(c, '#12162a', -96, 124, 192, 128);
  c.save();
  c.translate(-94, 126);
  if (record?.poster) c.drawImage(record.poster, 0, 0, 188, 90);
  else miniature(c, index, time);
  if (!active) box(c, '#100f2944', 0, 0, 188, 90);
  c.restore();
  c.fillStyle = accent;
  c.font = 'bold 22px monospace';
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillText('0' + (index + 1), -84, 235);
  c.fillStyle = white;
  if (record) {
    c.font = 'bold 19px monospace';
    c.fillText(record.frames + 'F', -42, 235);
    c.fillStyle = '#c2cae1';
    c.font = '16px monospace';
    c.textAlign = 'right';
    const size = record.bytes < 1e6 ? Math.ceil(record.bytes / 1000) + 'kB' : (record.bytes / 1e6).toFixed(1) + 'MB';
    c.fillText(size, 84, 235);
  } else {
    c.textAlign = 'right';
    c.font = 'bold 19px sans-serif';
    c.fillText('예시', 82, 235);
  }
}

// Cache local Offis portrait geometry once. The first two SVG layers are the
// directory tile's background and decorations, omitted here to seat the staff.
const sprites = new Map<string, { color: string; path: Path2D }[]>();

function employee(c: Context, id: string, tick: number, active: boolean) {
  let sprite = sprites.get(id);
  if (!sprite) {
    const portrait = agentPortrait(getProfile(id)!);
    sprite = Array.from(portrait.querySelectorAll('path')).slice(2).map(layer => ({
      color: layer.getAttribute('fill')!,
      path: new Path2D(layer.getAttribute('d')!),
    }));
    sprites.set(id, sprite);
  }
  const bob = Math.sin(tick * (active ? 7 : 3)) > 0 ? 3 : 0;
  c.save();
  c.translate(-88, -104 + bob);
  c.scale(5, 5);
  for (const { color, path } of sprite) {
    c.fillStyle = color;
    c.fill(path);
  }
  c.restore();
}

function station(c: Context, index: number, time: number, active: boolean) {
  const color = colors[index];
  const tick = time + index * 1.3;
  const desk = 434 + (index % 2) * 14;
  c.save();
  c.translate(0, desk);
  box(c, '#12102785', -96, 72, 192, 12);
  box(c, '#12102785', -84, 84, 168, 6);
  box(c, ink, -84, 6, 168, 70);
  box(c, '#79424b', -78, 28, 156, 44);
  box(c, '#412d43', -72, 30, 94, 48);
  for (const y of [30, 52]) {
    box(c, '#b6654e', 28, y, 44, 16);
    box(c, '#ef975e', 28, y, 4, 16);
    box(c, '#ffc67a', 42, y + 4, 16, 4);
  }
  // Office chair, shoes, and a subtle screen wash.
  box(c, ink, -80, -72, 80, 66);
  box(c, '#484562', -74, -66, 68, 62);
  for (const x of [-64, -38]) {
    box(c, '#24203c', x, 30, 18, 34);
    box(c, '#191831', x, 56, 22, 12);
    box(c, '#a1a6ba', x, 66, 22, 4);
  }
  if (active) glow(c, color + '7c', -24, -60, 108);
  employee(c, staff[index], tick, active);
  box(c, ink, -100, -12, 200, 40);
  box(c, '#ab5751', -96, -8, 192, 30);
  box(c, '#ef995d', -96, -8, 192, 20);
  box(c, '#ffd18a', -96, 8, 192, 4);
  box(c, '#653949', -78, 14, 44, 4);
  box(c, '#653949', 58, 18, 24, 4);
  box(c, ink, -70, -4, 68, 12);
  for (let j = 0; j < 8; j++) box(c, '#a8adcb', -66 + j * 8, 0, 6, 4);
  for (const side of [-1, 1]) {
    const lift = side * Math.sin(tick * (active ? 18 : 8)) > 0 ? 4 : 0;
    box(c, '#d5805c', -46 + side * 18, -10 - lift, 18, 12);
    box(c, '#ffd3a1', -46 + side * 18, -10 - lift, 16, 8);
  }

  box(c, '#494460', 46, -30, 12, 30);
  box(c, '#25243e', 30, -2, 44, 6);
  box(c, ink, 4, -82, 96, 68);
  box(c, '#777897', 8, -78, 88, 60);
  box(c, '#18213e', 12, -74, 80, 50);
  box(c, color, 16, -70, 24, 4);
  for (let j = 0; j < 3; j++) {
    const y = -60 + j * 10;
    box(c, '#515b7b', 16, y, 6, 6);
    box(c, j === 1 ? '#ffa36d' : color, 26 + j * 6, y, 32, 6);
    box(c, '#8a89c5', 64 + j * 6, y, 10, 6);
  }
  box(c, white, 18 + snap(tick * (active ? 48 : 16) % 68), -64, 2, 36);
  box(c, active ? color : '#424360', 80, -22, 8, 4);
  glow(c, color + (active ? '59' : '22'), 54, -54, 68);
  c.restore();

  // This strip describes the staged office activity, separate from clip stats.
  box(c, ink, -99, 296, 198, 36);
  if (active) box(c, color, -97, 298, 194, 32);
  c.fillStyle = active ? ink : '#ebf0ff';
  c.font = 'bold 20px "Noto Sans CJK KR", "Malgun Gothic", sans-serif';
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.fillText(stages[index], 0, 312, 182);
  if (index < staff.length - 1) {
    line(c, white, 104, 308, 110, 314);
    line(c, white, 110, 314, 104, 320);
  }
}

export function drawReplay(c: Context, t: number, clips: readonly ClipRecord[]): void {
  const time = 15 * Math.max(0, Math.min(1, t));
  const current = Math.min(4, Math.floor(time / 3));
  c.save();
  c.imageSmoothingEnabled = false;
  studio(c, time);
  box(c, '#12132888', 80, 108, 1120, 188);
  box(c, ink, 80, 100, 1120, 176);
  for (let x = 88; x < 1192; x += 24) {
    for (const y of [106, 262]) box(c, '#8383a4', x, y, 14, 8);
  }
  for (let i = 0; i < staff.length; i++) {
    c.save();
    c.translate(208 + 216 * i, 0);
    const clip = clips.find(record => record.index === i);
    frame(c, i, time, current === i, clip);
    station(c, i, time, current === i);
    c.restore();
  }
  box(c, ink, 36, 296, 62, 36);
  c.font = 'bold 20px "Noto Sans CJK KR", "Malgun Gothic", sans-serif';
  c.fillStyle = white;
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.fillText('연출', 67, 312);
  const head = 100 + snap(1080 * time / 15);
  box(c, '#272942', 100, 278, 1080, 6);
  box(c, colors[current], 100, 278, head - 100, 6);
  box(c, white, head - 4, 274, 8, 14);
  box(c, white, head - 8, 288, 16, 6);
  c.restore();
}
