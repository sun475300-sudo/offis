type Pen = CanvasRenderingContext2D;
type Point = [number, number];
const tau = Math.PI * 2;
const mint = '#74f5cf', amber = '#ffa564', paper = '#fff6df';
const smooth = (v: number) => {
  const x = Math.max(0, Math.min(1, v));
  return x * x * (3 - 2 * x);
};

function line(c: Pen, points: Point[], color: string, width = 1) {
  c.beginPath();
  for (const [x, y] of points) c.lineTo(x, y);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

function ring(c: Pen, x: number, y: number, r: number, color: string, width = 1) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

function background(c: Pen, t: number) {
  const g = c.createRadialGradient(585 + 80 * t, 306, 15, 640, 305, 690);
  g.addColorStop(0, '#14373c');
  g.addColorStop(.7, '#0b1d2c');
  g.addColorStop(1, '#060f1b');
  c.fillStyle = g;
  c.fillRect(0, 0, 1280, 720);
  c.lineJoin = 'round';
  c.font = 'bold 13px monospace';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (let x = 16; x < 1280; x += 40) {
    for (let y = 16; y < 720; y += 40) {
      c.fillStyle = '#c6e8de35';
      c.fillRect(x, y, 1.4, 1.4);
    }
  }
}

function fadeEdges(c: Pen) {
  const fade = c.createLinearGradient(0, 0, 0, 720);
  fade.addColorStop(0, '#060f1b');
  fade.addColorStop(.18, '#060f1b00');
  fade.addColorStop(.7, '#060f1b00');
  fade.addColorStop(.91, '#060f1bde');
  fade.addColorStop(1, '#060f1b');
  c.fillStyle = fade;
  c.fillRect(0, 0, 1280, 720);
}

// A small relief model. Each character is one column of cut stone.
const terrain = [
  '001230001110023100',
  '023100000000001200',
  '012000001000000010',
  '010000013320000020',
  '000000133431000000',
  '000000012210000010',
  '021000000000000230',
  '013200000000001210',
  '001120001220011100',
];

function field(c: Pen, t: number) {
  const tile = new Path2D("M0 -28L31 -14L31 14L0 28L-31 14L-31 -14Z");
  for (let row = 0; row < terrain.length; row++) {
    for (let col = 0; col < terrain[row].length; col++) {
      const level = Number(terrain[row][col]);
      const x = 88 + col * 64 + row % 2 * 32, y = 143 + row * 44;
      const lift = level * (10 + 4 * smooth(t * 5));
      c.save();
      c.translate(x, y - lift);
      c.globalAlpha = Math.min(1, .3 + Math.min(col, 17 - col) * .28);
      if (level) {
        c.fillStyle = '#0b2431';
        c.fillRect(-31, 0, 62, lift + 14);
        c.fillStyle = '#0a1d29';
        c.beginPath();
        c.moveTo(0, 28); c.lineTo(31, 14); c.lineTo(31, lift + 14); c.lineTo(0, lift + 28);
        c.fill();
        for (let j = 1; j <= level; j++) {
          line(c, [[-31,14 + j*12], [0,28 + j*12], [31,14 + j*12]], '#46738080');
        }
      }
      c.fillStyle = ['#15313d', '#235160', '#356e72', '#488b86', '#6aa499'][level];
      if (!level && (3 * row + col) % 4 === 0) c.fillStyle = '#183b45';
      c.fill(tile);
      c.strokeStyle = level ? '#9ad6c174' : '#50858243';
      c.lineWidth = 1;
      c.stroke(tile);
      if (level >= 2) {
        line(c, [[-24,-12], [0,-23], [24,-12]], '#bcf4d975', 1.5);
        for (let k = -1; k <= 1; k++) line(c, [[k*6-5,3], [k*6+4,-2]], '#112c3966', 2);
      } else {
        c.fillStyle = '#9cc8bf52'; c.fillRect(-1.5, -1.5, 3, 3);
      }
      c.restore();
    }
  }
}

function trace(c: Pen, route: Point[], progress: number, color: string, width: number) {
  const distance = progress * (route.length - 1);
  const index = Math.min(route.length - 2, Math.floor(distance));
  const [x, y] = route[index], [u, v] = route[index + 1];
  const point: Point = [x + (u - x) * (distance - index), y + (v - y) * (distance - index)];
  line(c, [...route.slice(0, index + 1), point], color, width);
  let angle = Math.atan2(v-y, u-x);
  // Ease the marker's heading across a waypoint, including in the short cut.
  const corner = Math.round(distance);
  if (corner > 0 && corner < route.length - 1 && Math.abs(distance - corner) < .14) {
    const [px,py] = route[corner-1], [cx,cy] = route[corner], [nx,ny] = route[corner+1];
    const prior = Math.atan2(cy-py, cx-px);
    angle = prior + (Math.atan2(ny-cy, nx-cx) - prior) * smooth((distance-corner+.14)/.28);
  }
  return { point, angle };
}

export function drawStrategy(c: Pen, t: number): void {
  c.save();
  background(c, t);
  const zoom = 1 + t * .05;
  c.translate(654 - t * 35, 319);
  c.scale(zoom, zoom);
  c.translate(-640, -319);
  field(c, t);
  const start: Point = [216,319], fork: Point = [472,319], end: Point = [1048,319];
  const route: Point[] = [start,[344,319],fork,[568,187],[760,187],[952,187],end];
  const option: Point[] = [fork,[568,451],[760,451],[952,451],end];
  // Reveal the observation area before tracing the two alternatives.
  const radius = 120 + 885 * smooth(t / .37);
  const fog = c.createRadialGradient(...start, radius - 95, ...start, radius + 60);
  fog.addColorStop(0, '#09152400');
  fog.addColorStop(.6, '#11253950');
  fog.addColorStop(1, '#07121ed5');
  c.fillStyle = fog;
  c.fillRect(-100, -100, 1500, 930);
  c.save();
  c.translate(...start);
  c.globalAlpha = 1 - smooth((t - .32) * 4);
  ring(c, 0, 0, radius, '#85f5d489', 2);
  c.setLineDash([2,7]);
  ring(c, 0, 0, radius - 12, mint, 3);
  c.restore();

  const travel = smooth((t - .37) / .56);
  c.save();
  c.globalAlpha = 1 - .63 * smooth((t - .45) / .12);
  c.setLineDash([10,8]);
  c.lineDashOffset = -t * 80;
  trace(c, option, smooth((t-.22)/.24), amber, 3);
  c.restore();
  trace(c, route, smooth((t - .09) / .37), '#98ffdc96', 3);
  const pulse = t * 4 % 1;
  c.save();
  c.globalAlpha = 1 - pulse;
  ring(c, ...start, 32 + pulse*47, mint, 2);
  c.restore();
  for (const [x,y] of [start, fork, end]) {
    ring(c, x, y, 19, '#091b2b', 8);
    ring(c, x, y, 20, x === end[0] ? amber : mint, 2);
    ring(c, x, y, 5, paper, 3);
  }
  c.save();
  c.translate(...end);
  c.rotate(t * tau / 3);
  for (let j=0;j<4;j++) {
    line(c, [[-27,-16],[-27,-27],[-16,-27]], amber, 3);
    c.rotate(tau/4);
  }
  c.restore();
  c.shadowColor = mint;
  c.shadowBlur = 13;
  const unit = trace(c, route, travel, mint, 5);
  c.shadowBlur = 0;
  c.save();
  c.translate(...unit.point);
  c.rotate(unit.angle);
  c.scale(1 + travel*.18, 1 + travel*.18);
  c.shadowColor = '#050d19';
  c.shadowBlur = 8;
  c.shadowOffsetY = 5;
  c.fillStyle = paper;
  c.fill(new Path2D('M32 0L-22 -19L-13 0L-22 19Z'));
  c.shadowBlur = c.shadowOffsetY = 0;
  c.fillStyle = mint;
  c.fill(new Path2D('M32 0H-13L-22 19Z'));
  c.fillStyle = '#143948';
  c.fill(new Path2D('M9 0L-9 -6V6Z'));
  c.restore();
  for (const [y, text, color] of [[154,'A  /  01',mint], [486,'B  /  02',amber]] as const) {
    c.globalAlpha = smooth((t-.18)/.17);
    c.fillStyle = '#071b29';
    c.fillRect(711, y - 12, 92, 24);
    c.fillStyle = color;
    c.fillText(text, 757, y);
  }
  c.restore();
  c.save();
  fadeEdges(c);
  c.restore();
}

// Interpolated civilian markers on two fictional transit lines.
function aircraft(c: Pen, t: number, slope: number, color: string, call: string) {
  const x = 208 + 865 * t;
  const y = 310 + slope * (x - 640);
  const side = slope > 0 ? 1 : -1;
  const point = (u: number): Point => [u, 310 + slope * (u - 640)];
  c.save();
  c.setLineDash([4, 10]);
  line(c, [point(120), point(1160)], color + '86', 1.5);
  c.restore();
  const tail = Math.max(x-260, 95);
  line(c, [point(tail), [x,y]], color + 'ab', 2);
  for (let i=1;i<=7 && x-32*i > tail;i++) {
    c.globalAlpha = 1 - i / 9;
    ring(c, ...point(x-32*i), 2.5, color, 3);
  }
  c.globalAlpha = 1;
  c.save();
  c.translate(x, y);
  c.rotate(Math.atan(slope));
  c.fillStyle = color;
  c.shadowColor = color;
  c.shadowBlur = 11;
  c.fill(new Path2D('M26 0Q24 -4 17 -4H8L-5 -24H-10L-3 -4L-17 -3L-23 -10H-26L-23 0L-26 10H-23L-17 3L-3 4L-10 24H-5L8 4H17Q24 4 26 0'));
  c.restore();
  const dy = side * 43;
  const dx = -side * 65;
  line(c, [[x,y+dy*.4],[x+dx*.35,y+dy],[x+dx, y+dy]], color, 1.5);
  c.fillStyle = '#091d2b';
  c.fillRect(x+dx-36, y+dy-13, 72, 26);
  c.fillStyle = color;
  c.fillText(call, x+dx, y+dy);
}

export function drawRadar(c: Pen, t: number): void {
  c.save();
  background(c, t);
  for (let i = 0; i <= 18; i++) {
    const x = 64 * i + 64;
    line(c, [[x,65],[x,560]], '#609f9935');
  }
  for (let i=0;i<9;i++) line(c, [[45,86+i*56],[1235,86+i*56]], '#609f9935');
  // Offset contour strokes suggest islands without copying real geography.
  for (let j=0;j<2;j++) {
    c.save();
    c.translate(j ? 1190 : 115, j ? 180 : 442);
    c.rotate(j*3 + .32);
    const coast = new Path2D('M-155 -210Q-55 -133 -30 -168C46 -217 170 -164 137 -112S73 -46 133 -32Q210 -15 214 53Q228 121 170 104T135 142Q142 215 -40 247L-195 268Z');
    c.fillStyle = '#397a731e'; c.fill(coast);
    for (let k=0;k<13;k++) {
      c.strokeStyle = k === 0 ? '#79b5aa80' : '#79b5aa32';
      c.stroke(coast);
      c.scale(.935, .923);
    }
    c.restore();
  }
  c.save();
  c.translate(640,310);
  c.fillStyle = '#071f29bd';
  c.beginPath(); c.arc(0,0,214,0,tau); c.fill();
  for (let i=1;i<=4;i++) ring(c,0,0,i*52,'#85c9ba61',1.35);
  ring(c,0,0,217,'#7ac7b692',1.5);
  for (let i=0;i<120;i++) {
    c.rotate(tau/120);
    if (!(i % 10)) line(c, [[0,0],[0,-208]], '#80c7c144');
    line(c, [[0,-217],[0,-(i%5 ? 221 : 229)]], i%5 ? '#61978b' : '#addfcf', i%5 ? 1 : 2);
  }
  for (const [label,x,y] of [['N',0,-194],['S',0,194],['E',194,0],['W',-194,0]] as const) {
    c.fillStyle = paper; c.fillText(label,x,y);
  }
  c.save();
  c.rotate(tau*(t*2.25-.15));
  const scan = c.createConicGradient(0,0,0);
  scan.addColorStop(0, '#74f5cf00'); scan.addColorStop(.78,'#74f5cf00'); scan.addColorStop(1,'#74f5cf70');
  c.fillStyle = scan;
  c.beginPath(); c.arc(0,0,208,0,tau); c.fill();
  c.shadowColor = mint; c.shadowBlur = 12;
  line(c, [[0,0],[208,0]], mint, 2.5);
  c.restore();
  ring(c,0,0,7,paper,2);
  ring(c,0,0,2,mint,3);
  c.restore();
  aircraft(c, .015 + .89*t, .35, mint, 'SIM-A');
  aircraft(c, .1 + .87*t, -.37, amber, 'SIM-B');
  c.restore();
  c.save();
  fadeEdges(c);
  c.restore();
}
