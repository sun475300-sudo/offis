type Pen = CanvasRenderingContext2D;
const mint = '#76f2d1', amber = '#ffa46a', paper = '#fff3dc';
const tau = Math.PI * 2;

function circle(c: Pen, x: number, y: number, r: number, fill: string) {
  c.beginPath(); c.arc(x, y, r, 0, tau);
  c.fillStyle = fill; c.fill();
}

function box(c: Pen, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) {
  c.beginPath(); c.roundRect(x, y, w, h, r);
  c.fillStyle = fill; c.fill();
}

function sample(c: Pen, t: number) {
  c.save();
  c.translate(191, 295 + Math.sin(t * tau * 2) * 4);
  const spread = .3 + .7 * Math.cos(t * tau);
  for (let i=2;i>=0;i--) {
    c.save();
    c.translate(-i * 11, -i * 2);
    c.rotate(-.13 * i * spread);
    c.shadowColor = '#07101cc9'; c.shadowBlur = 12; c.shadowOffsetY = 8;
    box(c,-63,-80,126,160,11,[paper,'#cf744f','#64cdb6'][i]);
    c.restore();
  }
  // The input picture is made entirely from paths.
  box(c,-53,-69,106,103,6,'#1e4452');
  c.save(); c.clip();
  const beam = (t*3%1) * 110;
  circle(c,19,-40,18,amber);
  c.fillStyle = '#4ab59e';
  c.fill(new Path2D('M-60 2L-24 -33L20 9L54 -12V47H-60Z'));
  c.fillStyle = '#286767';
  c.fill(new Path2D('M-60 37L-18 2L7 18L36 -14L60 20V44H-60Z'));
  c.fillStyle = '#133540'; c.fill(new Path2D('M-60 8L-13 27L26 13L60 30V44H-60Z'));
  c.shadowColor = mint; c.shadowBlur = 10;
  c.fillStyle = mint; c.fillRect(-53, beam-73,106,2);
  c.restore();
  for (let i=0; i<14; i++) {
    c.fillStyle = '#203c42'; c.fillRect(-50+i*5,49, i%3 ? 2 : 4, 16);
  }
  circle(c,41,57,6,'#ce693e');
  c.restore();
}

function review(c: Pen, t: number) {
  c.save();
  c.translate(1084,295);
  box(c,-65,-81,130,162,12,'#0b1b29');
  box(c,-65,-88,130,162,12,paper);
  box(c,-45,-65,44,8,4,'#c65f37');
  for (let i=0;i<4;i++) {
    box(c,-45,-39+i*23,10,10,2,'#357362');
    box(c,-26,-37+i*23,i%2 ? 54 : 72,6,3,'#73928c');
  }
  const inspect = Math.exp(-((t-.72)**2)*84);
  c.translate(27 - inspect * 35, 19 + Math.cos(t*tau*2)*9);
  c.rotate(-.66);
  c.shadowColor = '#0c213b80'; c.shadowBlur = 10; c.shadowOffsetY = 6;
  box(c,-8,37,16,62,7,amber);
  circle(c,0,0,44,'#1d3841');
  c.shadowBlur = c.shadowOffsetY = 0;
  circle(c,0,0,37,'#8de5d5');
  circle(c,0,0,34,'#174e55');
  c.rotate(.66);
  for (let i=0;i<4;i++) {
    for (let j=0;j<4;j++) {
      const h = .55+.45*Math.cos(i+j*2-t*tau*4);
      circle(c,i*11-16.5, j*11-16.5,2.4 + h*1.7,h>.7 ? amber : mint);
    }
  }
  c.restore();
}

function nodeY(row: number, count: number) {
  return 295 + (row - (count-1)/2) * 53;
}

function layer(c: Pen, x: number, count: number, n: number, progress: number) {
  const h = count*53 + 18;
  c.save(); c.translate(x,295);
  c.transform(1,.32,0,1,0,0);
  const surface = c.createLinearGradient(-35, -h/2, 35, h/2);
  surface.addColorStop(0,'#578a8c77');
  surface.addColorStop(.48,'#133645ec');
  surface.addColorStop(1,'#2d697898');
  box(c,-32,-h/2,64,h,9,surface);
  c.strokeStyle = '#90ebd879'; c.lineWidth = 1.3; c.stroke();
  box(c,-27,-h/2+6,10,2,1,mint);
  c.restore();
  c.fillStyle = '#b9dad7'; c.fillText('L · 0'+n,x,295-h/2-24);
  for (let i=0;i<count;i++) {
    const y = nodeY(i,count);
    const glow = Math.exp(-((progress-n-i*.023)**2)*5);
    const color = n === 3 ? amber : mint;
    circle(c,x,y,15,'#091e2a');
    c.strokeStyle = '#59808a'; c.lineWidth = 1.25; c.stroke();
    c.shadowColor = color;
    c.shadowBlur = glow*20;
    circle(c,x,y,6+glow*5,glow>.25 ? color : '#65ada6');
    c.shadowBlur = 0;
    circle(c,x-2,y-2,2,paper);
  }
}

export function drawTraining(c: Pen, t: number): void {
  c.save();
  const backdrop = c.createRadialGradient(610,290,30,640,300,665);
  backdrop.addColorStop(0,'#153b49'); backdrop.addColorStop(1,'#070f1f');
  c.fillStyle = backdrop; c.fillRect(0,0,1280,720);
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 14px monospace';
  c.fillStyle = '#a1c9ca3b';
  for (let i=0; i<40; i++) for (let j=0; j<17; j++) c.fillRect(i*32+16,j*27+96,1.4,1.4);

  // Each bundle is a cubic curve. Use the same equation for the travelling samples.
  const columns = [253,410,635,860,1019], sizes = [1,4,6,4,1];
  const progress = (t-.04)*6.2;
  for (let n=0;n<4;n++) {
    const a = columns[n], b = columns[n+1], mid = (a+b)/2;
    for (let i=0;i<sizes[n];i++) {
      const y0 = nodeY(i, sizes[n]);
      for (let j=0;j<sizes[n+1];j++) {
        const y1 = nodeY(j, sizes[n+1]);
        const color = n<2 ? mint : amber;
        const p = progress-n-(i+j)*.026;
        c.beginPath();
        c.moveTo(a,y0);
        c.bezierCurveTo(mid,y0,mid,y1,b,y1);
        c.lineWidth = 1.25;
        c.strokeStyle = color + (p>0 && p<1.15 ? '75' : '37');
        c.stroke();
        if (p<=0 || p>=1) continue;
        const x = a+(b-a)*p*(1.5-p*(1.5-p));
        const y = y0+(y1-y0)*p*p*(3-2*p);
        circle(c,x,y,7,color+'23');
        circle(c,x,y,3.5,color);
      }
    }
  }

  for (let n=1;n<=3;n++) layer(c, columns[n], sizes[n], n, progress);
  const loop = new Path2D('M1084 386V462Q1084 507 1039 507H236Q191 507 191 462V389');
  c.setLineDash([4,7]);
  c.lineDashOffset = -t*55;
  c.strokeStyle = '#ffb87985'; c.lineWidth = 1.7;
  c.stroke(loop);
  if (t>.76) {
    const length = (t-.76)/.24*1100;
    c.lineDashOffset = 0;
    c.setLineDash([length,1200]);
    c.strokeStyle = amber;
    c.lineWidth = 3; c.shadowColor = amber; c.shadowBlur = 10;
    c.stroke(loop);
    c.shadowBlur = 0;
  }
  c.setLineDash([]);
  c.fillStyle = amber;
  c.fill(new Path2D('M191 382L183 401H199Z M749 507L763 500V514Z M511 507L525 500V514Z'));
  box(c,557,491,156,32,16,'#142835');
  c.fillStyle = '#ffb582'; c.fillText('NEXT  /  PASS',635,507);
  sample(c,t); review(c,t);
  c.fillStyle = paper;
  c.fillText('S A M P L E',180,167);
  c.fillText('R E V I E W',1084,167);
  c.restore();
}
