type Context = CanvasRenderingContext2D;

const projects = [
  ['SC2 게임 AI', '#69f7cc'], ['민간 ATC', '#77ceff'], ['AI Training Lab', '#bba2ff'],
  ['SKY LOG Class40', '#ffda85'], ['드론축구 시뮬레이터', '#ff986f'], ['Offis', '#ffafe1'],
];
const sans = '"Pretendard", "Noto Sans CJK KR", "Malgun Gothic", sans-serif';
const tau = 2 * Math.PI;

function glow(c: Context, x: number, y: number, color: string, rx: number, ry: number) {
  c.save();
  c.translate(x, y);
  c.scale(rx, ry);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + '00');
  c.fillStyle = g;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

function disc(c: Context, x: number, y: number, r: number, color: string) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fillStyle = color;
  c.fill();
}

function ring(c: Context, x: number, y: number, rx: number, ry: number) {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, tau);
  c.stroke();
}

function field(c: Context, time: number) {
  c.fillStyle = '#040b18';
  c.fillRect(0, 0, 1280, 720);
  glow(c, 640, 280, '#17465c90', 850, 530);
  glow(c, 520 + 105 * Math.sin(time), -60, '#1eaca959', 640, 355);
  // A shallow orbit of moving lights across the six project marks.
  const tilt = 12 * Math.sin(time * .7);
  for (let i = 0; i < 9; i++) {
    const y = 392 + i * 14;
    const depth = 125 - 11 * i;
    c.beginPath();
    c.moveTo(0, y + tilt);
    c.quadraticCurveTo(640, y + depth * 2, 1280, y - tilt);
    c.lineWidth = i === 3 ? 1.6 : 1;
    c.strokeStyle = i === 3 ? '#83eae452' : '#65e6ff19';
    c.stroke();
    const u = (time * .08 + i * .381) % 1;
    const x = u * 1280;
    const py = y + (1 - u*2) * tilt + 4 * depth * u * (1-u);
    glow(c, x, py, '#5effda66', 42, 6);
    disc(c, x, py, 2.2, '#bafff5');
  }
  for (let i = 1; i < 200; i++) {
    const x = (i * 541.57 + time * (i % 6 + 1)) % 1280;
    const y = i * i * 17.38 % 720;
    c.globalAlpha = .08 + .22 * (1 + Math.sin(i + time));
    disc(c, x, y, i % 7 ? .8 : 1.5, '#befaf1');
  }
  c.globalAlpha = 1;
}

// Compact line drawings in local coordinates, centered in a 112px tile.
function icon(c: Context, index: number, time: number, accent: string) {
  const white = '#efffff';
  c.lineWidth = 3;
  c.strokeStyle = accent;
  c.fillStyle = accent;
  const wave = Math.sin(time * 2);
  if (index === 0) {
    c.stroke(new Path2D('M-28 23H-14L14 -20H27 M1 0L19 24H29'));
    for (const [x, y] of [[-29, 23], [29, -20], [29, 24]]) {
      c.fillRect(x-5, y-5, 10, 10);
    }
    c.translate(wave * 7, -wave * 10);
    c.fillStyle = white;
    c.fill(new Path2D('M-12 10L5 -16L10 14L0 7Z'));
    c.strokeStyle = '#95fffaaa';
    c.lineWidth = 2;
    c.stroke(new Path2D('M-33 -12V-29H-17'));
  } else if (index === 1) {
    c.lineWidth = 2;
    for (const r of [18, 34]) ring(c, 0, 0, r, r);
    c.rotate(time * 2);
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, 34, -1.25, 0);
    c.fillStyle = accent + '5e';
    c.fill();
    c.lineWidth = 3;
    c.stroke(new Path2D('M0 0H34'));
    c.rotate(-time * 2);
    disc(c, -16, 12, 4, white);
    c.translate(9 + wave * 3, -11 - wave * 3);
    c.fillStyle = white;
    c.fill(new Path2D('M-11 6L-3 -3L-11 -12L-6 -13L2 -8L10 -15Q16 -16 14 -11L6 -3L11 7L9 10L1 2L-8 9L-7 14L-14 8Z'));
  } else if (index === 2) {
    c.lineWidth = 2;
    c.strokeStyle = accent + 'b8';
    for (const side of [-29, 29]) for (const y of [-17, 17]) {
      for (const b of [-28, 0, 28]) {
        c.beginPath();
        c.moveTo(side, y);
        c.lineTo(0, b);
        c.stroke();
      }
      disc(c, side, y, 6, accent);
    }
    for (const y of [-28, 0, 28]) disc(c, 0, y, y ? 6 : 8 + wave * 2, white);
  } else if (index === 3) {
    c.stroke(new Path2D('M-34 -17V-30H-20M34 -17V-30H20M-34 17V30H-20M34 17V30H20'));
    c.translate(4 * wave, 2 * Math.cos(time * 3));
    ring(c, 0, 0, 18, 18);
    ring(c, 0, 0, 8, 18);
    c.strokeStyle = white;
    c.stroke(new Path2D('M-17 0H17M-10 -6H-3M3 -6H10'));
    c.fillStyle = white;
    c.fillRect(-4, -4, 8, 9);
    c.fillStyle = accent + '99';
    c.fillRect(-26, 17 * wave, 52, 2);
  } else if (index === 4) {
    c.lineWidth = 5;
    ring(c, 20, -5, 13, 25);
    c.lineWidth = 3;
    c.stroke(new Path2D('M20 20V32M12 32H28'));
    c.translate(-13 + wave * 5, 5 - wave * 3);
    c.strokeStyle = white;
    ring(c, 0, 0, 18, 18);
    ring(c, 0, 0, 9, 18);
    c.stroke(new Path2D('M-18 0H18M-23 -9H-29M-23 9H-29'));
    c.fillRect(-8, -4, 16, 8);
  } else {
    for (let i = 0; i < 3; i++) {
      const h = 38 + 12*i;
      const x = -28 + i*21;
      c.fillStyle = i === 2 ? white : accent;
      c.fillRect(x, 30 - h, 15, h);
      for (let k = 0; k < 3 + i; k++) {
        c.fillStyle = Math.cos(time*2+i+k) > .6 ? '#ffffff' : '#39163291';
        c.fillRect(x + 4, 20 - 10*k, 7, 4);
      }
    }
  }
}

function tile(c: Context, index: number, t: number, time: number) {
  const [label, color] = projects[index];
  const pulse = Math.exp(-(((t * 7 - index - 1) * 1.45) ** 2));
  c.save();
  c.translate(140 + index * 200, 492);
  c.fillStyle = '#edf7ff';
  c.font = 'bold 21px ' + sans;
  c.fillText(label, 0, 96, 194);
  c.translate(0, -8 * pulse + 2 * Math.sin(time * 2 + index));
  glow(c, 0, 5, color + '30', 108, 100);
  if (pulse > .01) {
    c.globalAlpha = pulse;
    glow(c, 0, 1, color + '52', 126, 126);
    c.globalAlpha = 1;
  }
  c.beginPath();
  c.roundRect(-56, -56, 112, 112, 25);
  const face = c.createLinearGradient(-32, -56, 32, 56);
  face.addColorStop(0, '#213c50');
  face.addColorStop(.55, '#0d1c30');
  face.addColorStop(1, '#0a1424');
  c.fillStyle = face;
  c.fill();
  const edge = c.createLinearGradient(-48, -56, 48, 56);
  edge.addColorStop(0, color);
  edge.addColorStop(.5, color + '38');
  edge.addColorStop(1, color + 'a8');
  c.lineWidth = 1.8 + pulse;
  c.strokeStyle = edge;
  c.stroke();
  c.clip();
  glow(c, -20, -68, color + '40', 98, 97);
  icon(c, index, time, color);
  c.restore();
}

export function drawTitle(c: Context, end: boolean, t: number): void {
  const time = t * (end ? 6 : 4);
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  field(c, time);
  const rise = 12 * (1 - Math.min(1, t*3)) ** 3;
  c.save();
  c.translate(640, rise);
  c.fillStyle = '#75ffe0';
  for (let i = 0; i < 3; i++) c.fillRect(-20 + 15*i, 85 - 8*i, 10, 24 + 8*i);
  for (const side of [-1, 1]) {
    const trim = c.createLinearGradient(42*side, 0, 262*side, 0);
    trim.addColorStop(0, '#70ffda8a');
    trim.addColorStop(1, '#70ffda00');
    c.fillStyle = trim;
    c.fillRect(42*side, 89, 220*side, 1.5);
  }
  if (end) {
    c.font = 'bold 25px sans-serif';
    c.fillStyle = '#86f5dc';
    c.fillText('BUILT BY OFFIS', 0, 160);
    c.font = 'bold 86px ' + sans;
    c.fillStyle = '#fcffff';
    c.fillText('장선우', 0, 241);
    c.font = 'bold 32px monospace';
    c.fillStyle = '#c8f9f1';
    c.fillText('github.com/sun475300-sudo', 0, 338);
  } else {
    c.font = 'bold 112px Arial, sans-serif';
    const left = c.measureText('BUILT BY ').width;
    const width = left + c.measureText('OFFIS').width;
    c.textAlign = 'left';
    c.fillStyle = '#f8fcff';
    c.fillText('BUILT BY ', -width/2, 218);
    const light = c.createLinearGradient(0, 161, 0, 263);
    light.addColorStop(0, '#ccfff4');
    light.addColorStop(.55, '#6affd9');
    light.addColorStop(1, '#3ad1bf');
    c.fillStyle = light;
    c.fillText('OFFIS', left - width/2, 218);
    c.textAlign = 'center';
    c.fillStyle = '#def1ff';
    c.font = 'bold 44px ' + sans;
    c.fillText('장선우', 0, 328);
  }
  c.restore();
  for (let i = 0; i < projects.length; i++) tile(c, i, t, time);
  c.restore();
}
