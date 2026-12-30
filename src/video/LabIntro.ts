type Context = CanvasRenderingContext2D;

const mint = '#72f7da';
const gold = '#ffbd74';
const ink = '#0a142c';
const pixel = (n: number) => Math.round(n / 4) * 4;
const ease = (x: number) => {
  const k = Math.max(0, Math.min(1, x));
  return k * k * (3 - 2 * k);
};

function box(c: Context, color: string, x: number, y: number, w: number, h: number) {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}

// Cut corners on a four-pixel grid.
function plate(c: Context, color: string, x: number, y: number, w: number, h: number, r = 8) {
  box(c, color, x + r, y, w - 2*r, h);
  box(c, color, x, y + r, w, h - 2*r);
  box(c, color, x + r/2, y + r/2, w-r, h-r);
}

function stage(c: Context, time: number, swap: number) {
  box(c, '#070f23', -640, 0, 1280, 720);
  const light = c.createRadialGradient(0, 354, 10, 0, 354, 610);
  light.addColorStop(0, '#155665');
  light.addColorStop(.62, '#192950');
  light.addColorStop(1, '#0a132a');
  c.fillStyle = light;
  c.fillRect(-640, 0, 1280, 720);
  for (let x = -640; x <= 640; x += 40) box(c, '#92aadc0f', x, 0, 1, 720);
  for (let y = 0; y <= 720; y += 40) box(c, '#92aadc0f', -640, y, 1280, 1);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 22; i++) {
      const x = (300 + 16*i)*side;
      const height = 2 + Math.round(7 * (.5 + .5 * Math.sin(time*6 + i*.52)) * (1 - swap));
      for (let k = 0; k < height; k++) box(c, k > 6 ? '#ffbd7477' : '#87ecd344', x, 326 - 12*k, 8, 8);
    }
    c.globalAlpha = 1 - swap;
    for (let i = 0; i < 3; i++) {
      const x = side * (220 + i * 104);
      const y = 242 - i*42 + pixel(Math.sin(3*time+i*2+side)*14);
      const color = i === 1 ? gold : mint;
      plate(c, color, x-16, y, 28, 20, 8);
      box(c, color, x + 4, y - 40, 8, 48);
      box(c, color, x + 12, y - 36, 12, 8);
      box(c, color, x + 24, y - 32, 8, 12);
    }
    c.globalAlpha = swap;
    for (let j = 0; j < 3; j++) {
      const x = side * (224 + j*100);
      const y = 216 - j*34 + pixel(8*Math.cos(4*time+j));
      plate(c, '#304674', x-32, y-32, 64, 68);
      plate(c, '#122443', x-28, y-28, 56, 56);
      c.fillStyle = j === 1 ? gold : mint;
      c.font = 'bold 36px "Noto Sans CJK KR", "Malgun Gothic", sans-serif';
      c.fillText((side < 0 ? 'ㄴㅏㅇ' : 'ㅎㅏㅅ')[j], x, y-4);
    }
    c.globalAlpha = 1;
  }
}

function robot(c: Context, time: number, look: number) {
  plate(c, '#227d93', -96, 284, 192, 112, 24);
  plate(c, mint, -84, 284, 168, 96, 16);
  plate(c, '#133051', -40, 312, 80, 36);
  for (let i = 0; i < 5; i++) box(c, i === 4 ? gold : mint, -28+i*12, 320, 8, 12);
  c.save();
  c.translate(pixel(look * 8), pixel(5 * Math.sin(time*7)));
  box(c, '#82c5e1', -4, 108, 8, 40);
  plate(c, gold, -14, 96, 28, 24);
  box(c, '#ffedbc', -6, 100, 12, 8);
  for (const side of [-1, 1]) {
    plate(c, ink, side*124 - 20, 188, 40, 64);
    plate(c, '#8aa5ff', side*124 - 16, 196, 32, 48);
    box(c, '#cde5ff', side*124 - 4, 200, 8, 36);
  }
  plate(c, ink, -128, 132, 256, 176, 32);
  plate(c, '#2ca3b6', -120, 140, 240, 160, 24);
  plate(c, mint, -120, 140, 240, 148, 24);
  box(c, '#dafff5', -88, 144, 176, 8);
  plate(c, '#3087a6', -104, 164, 208, 112, 16);
  plate(c, ink, -100, 168, 200, 104, 16);
  box(c, '#192e4b', -84, 176, 168, 16);
  const blink = Math.abs(time - 1.91) < .07 || Math.abs(time - 3.62) < .06;
  for (const side of [-1, 1]) {
    const x = side*44 + pixel(look*12);
    plate(c, mint, x-12, blink ? 220 : 196, 24, blink ? 8 : 36, 4);
    if (!blink) box(c, '#fcffff', x-8, 200, 8, 8);
    box(c, '#ff9c90', side*68 - 12, 236, 24, 8);
  }
  box(c, '#d8fff9', -12, 244, 24, 4);
  for (const side of [-1, 1]) box(c, '#d8fff9', side*14 - 2, 236, 4, 8);
  c.restore();
}

function keyboard(c: Context, time: number, swap: number, step: number) {
  plate(c, '#060d20', -440, 336, 880, 180, 24);
  plate(c, '#36436c', -436, 336, 872, 168, 24);
  plate(c, '#8097c9', -436, 336, 872, 148, 24);
  plate(c, ink, -424, 344, 848, 132, 16);
  // The keybed flips into five large typing tiles.
  c.save();
  c.translate(0, 408);
  c.scale(1, Math.max(.015, Math.abs(1 - swap*2)));
  if (swap < .5) {
    for (let i = 0; i < 15; i++) {
      const x = (i-7)*56;
      const pressed = Math.abs(i-7) === 3 + Math.round(2 * Math.sin(5*time));
      const rise = pressed ? 12 : 0;
      plate(c, pressed ? '#1caaac' : '#a9c0e5', x-26, -56+rise, 52, 116-rise);
      plate(c, pressed ? mint : '#eff9ff', x-26, -56+rise, 52, 104-rise);
      if (pressed) box(c, '#ffffff', x-12, 32, 24, 8);
    }
    for (let i = 0; i < 14; i++) {
      if ([2,6].includes(i % 7)) continue;
      const x = (i-7)*56 + 12;
      plate(c, '#0c152b', x, -56, 32, 72);
      box(c, '#273557', x+4, -56, 24, 60);
      box(c, '#4e648d', x+4, -4, 24, 8);
    }
  } else {
    c.font = 'bold 58px "Noto Sans CJK KR", "Malgun Gothic", sans-serif';
    for (let j = 0; j < 5; j++) {
      const x = (j-2)*160;
      const dy = j === step ? 8 : 0;
      plate(c, '#455b8c', x-72, -52+dy, 144, 108-dy, 12);
      plate(c, j === step ? gold : j < step ? mint : '#e4edff', x-72, -52+dy, 144, 96, 12);
      c.fillStyle = '#0b2348';
      c.fillText('안녕하세요'[j], x, -3 + dy);
    }
  }
  c.restore();
  for (let i = 0; i < 3; i++) box(c, i ? '#7993c4' : mint, -20+16*i, 490, 8, 6);
}

export function drawLesson(c: Context, t: number): void {
  const time = t * 4;
  const swap = ease((time - 1.62) / .6);
  const beat = Math.max(0, (time-2.12) / .34);
  const step = Math.min(5, Math.floor(beat));
  const focus = Math.min(4, step + ease((beat - step -.52) / .48));
  c.save();
  c.translate(640, 0);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  stage(c, time, swap);
  robot(c, time, swap * (focus-2)/2 + (1-swap) * Math.sin(time*4));
  keyboard(c, time, swap, step);
  for (const side of [-1, 1]) {
    const play = side * (3 + Math.round(2*Math.sin(5*time))) * 56;
    const type = (side < 0 ? Math.min(focus, 2) : Math.max(3, focus)) * 160 - 320;
    const x = pixel(play + (type - play) * swap);
    const isTyping = step < 5 && (side < 0 ? step <= 2 : step > 2);
    const y = pixel(368 + 8*Math.sin(10*time) - 90*swap*(1-swap) -
      swap * (isTyping ? 36 - 10*Math.sin(Math.PI*(beat-step)) : 56));
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      const ax = pixel((1-u)*side*84 + u*x);
      const ay = pixel(320 + (y-320)*u - 22*Math.sin(Math.PI*u));
      plate(c, '#3184a0', ax - 16, ay - 12, 32, 28);
      plate(c, mint, ax - 12, ay - 12, 24, 16);
    }
    plate(c, ink, x - 36, y-24, 72, 52, 12);
    plate(c, '#ccfff8', x - 32, y-20, 64, 40, 12);
    for (const dx of [-12, 8]) box(c, '#6aa4c3', x+dx, y+4, 4, 16);
  }
  c.restore();
}
