type Pen = CanvasRenderingContext2D
const mint = '#60f4d5'
const amber = '#ffad70'
const ice = '#e6f8ff'
const faint = '#93b3cb'
const tau = 2 * Math.PI
const font = '"Pretendard", "Noto Sans CJK KR", "Malgun Gothic", sans-serif'

function box(c: Pen, x: number, y: number, w: number, h: number, r: number, fill: string, stroke = '') {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.strokeStyle = stroke
    c.lineWidth = 1.4
    c.stroke()
  }
}

function label(c: Pen, text: string, x: number, y: number, size: number, color: string, mono = false) {
  c.font = 'bold ' + size + 'px ' + (mono ? 'monospace' : font)
  c.fillStyle = color
  c.fillText(text, x, y)
}

function dot(c: Pen, x: number, y: number, r: number, color: string | CanvasGradient) {
  c.beginPath()
  c.arc(x, y, r, 0, tau)
  c.fillStyle = color
  c.fill()
}

function glow(c: Pen, x: number, y: number, radius: number, color: string) {
  const light = c.createRadialGradient(x, y, 0, x, y, radius)
  light.addColorStop(0, color)
  light.addColorStop(1, color.slice(0, 7) + '00')
  dot(c, x, y, radius, light)
}

function line(c: Pen, x: number, y: number, a: number, b: number, color: string, w = 1) {
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(a, b)
  c.strokeStyle = color
  c.lineWidth = w
  c.stroke()
}

// Coordinates belong to this fictional camera view only.
function position(t: number, primary: boolean) {
  return primary
    ? { x: 180 + 552 * t, y: 290 - 55 * Math.sin(tau * t * 1.24) + 21 * Math.cos(tau * t) }
    : { x: 362 - 194 * t, y: 386 + 10 * Math.cos(tau * t + .7) }
}

function arena(c: Pen, t: number) {
  box(c, 48, 98, 834, 430, 22, '#0a1d31', '#28526b')
  c.save()
  c.clip()
  const wall = c.createLinearGradient(0, 90, 0, 528)
  wall.addColorStop(0, '#091625')
  wall.addColorStop(.69, '#0c3a4e')
  wall.addColorStop(.71, '#134858')
  wall.addColorStop(1, '#081a2b')
  c.fillStyle = wall
  c.fillRect(48, 98, 834, 430)
  for (let x = 69; x < 890; x += 48) line(c, x, 98, x, 399, '#8fceff14')
  for (let y = 130; y < 400; y += 34) line(c, 48, y, 882, y, '#8fceff16')
  for (let x = -700; x < 1700; x += 90) line(c, 466 + (x - 466) * .38, 398, x, 530, '#59e4ef30')
  for (const y of [399, 412, 431, 458, 496]) line(c, 48, y, 882, y, '#5eece833', 1.3)
  line(c, 48, 398, 882, 398, '#87f4f896', 2)
  for (const x of [284, 566, 848]) {
    c.beginPath()
    c.moveTo(x - 48, 102)
    c.lineTo(x + 48, 102)
    c.lineTo(x + 155, 398)
    c.lineTo(x - 155, 398)
    const cone = c.createLinearGradient(x, 102, x, 398)
    cone.addColorStop(0, '#72d5fe24')
    cone.addColorStop(1, '#46fdff00')
    c.fillStyle = cone
    c.fill()
    glow(c, x, 99, 155, '#62cbe73b')
    line(c, x - 46, 104, x + 46, 104, '#b7f9ffb0', 4)
  }

  // Backlit goal seen obliquely, with a reflected rim on the court.
  glow(c, 812, 259, 114, '#f9985227')
  for (const [x, y, width, height, color, w] of [
    [813, 420, 29, 9, '#ffc9a32e', 6], [817, 255, 26, 78, '#642f28', 12],
    [810, 255, 26, 78, '#fd9356', 9], [808, 254, 26, 78, '#ffebca', 3],
  ] as const) {
    c.beginPath()
    c.ellipse(x, y, width, height, 0, 0, tau)
    c.strokeStyle = color
    c.lineWidth = w
    c.stroke()
  }
  line(c, 818, 99, 818, 175, '#b0d1dd90', 2)
  box(c, 71, 120, 117, 36, 18, '#183f47', '#4ad8bc91')
  dot(c, 89, 138, 4, mint)
  label(c, '모의 분석', 102, 137, 17, mint)
  label(c, '실내 드론축구', 201, 137, 18, ice)

  // Two synchronized tracks with no measurements, confidence values or scores.
  box(c, 71, 451, 788, 58, 12, '#081626e8', '#265269')
  for (const [i, color] of [mint, amber].entries()) {
    const y = 469 + i * 22
    label(c, i === 0 ? 'A1' : 'B2', 88, y, 15, color, true)
    line(c, 130, y, 836, y, '#294358', 6)
    line(c, 130, y, 130 + 706 * t, y, color, 5)
    for (const key of [.18, .49, .84]) dot(c, 130 + 706 * key, y, 5, color)
  }
  line(c, 130 + 706 * t, 460, 130 + 706 * t, 500, ice, 2)
  c.restore()
}

// Rotate cage ribs about the local vertical axis and split them at the
// silhouette so the rotor housing sits inside the sphere.
function ball(c: Pen, t: number, primary: boolean) {
  const { x, y } = position(t, primary)
  const r = primary ? 53 : 28
  const color = primary ? mint : amber
  const id = primary ? 'A1' : 'B2'
  for (let i = 0; i < 48; i++) {
    const p = t - (48 - i) * .008
    if (p < 0) continue
    const a = position(p, primary)
    const b = position(p + .008, primary)
    c.globalAlpha = (i + 1) / 48
    line(c, a.x, a.y, b.x, b.y, color, primary ? 3 : 2)
    if (i % 8 === 0) dot(c, a.x, a.y, primary ? 4 : 3, ice)
  }
  c.globalAlpha = 1
  c.beginPath()
  c.ellipse(x, 429, r * .95, r * .13, 0, 0, tau)
  c.fillStyle = '#030e1f81'
  c.fill()
  glow(c, x, y, r * 2.3, color + '40')
  dot(c, x, y, r, '#092334')
  c.save()
  c.translate(x, y)
  c.scale(r, r)
  c.rotate(.16 * Math.cos(t * tau))
  for (const front of [false, true]) {
    if (front) {
      for (const side of [-1, 1]) {
        line(c, 0, .08, side * .51, -.08, '#09111c', .18)
        line(c, 0, .08, side * .51, -.08, color, .06)
        c.beginPath()
        c.ellipse(side * .51, -.14, .31, .08, 0, 0, tau)
        c.fillStyle = '#d4fdffe6'
        c.fill()
        const blade = .3 * Math.cos(t * 180)
        line(c, side * .51 - blade, -.14, side * .51 + blade, -.14, '#2b5461', .055)
      }
      box(c, -.32, -.10, .64, .36, .16, color)
      dot(c, .05, .08, .13, '#0a2535')
      dot(c, .08, .05, .045, ice)
    }
    c.beginPath()
    for (let i = 0; i < 8; i++) {
      const a = i * tau / 8 + t * 4
      if ((Math.sin(a) > 0) !== front) continue
      for (let j = -4; j <= 4; j++) {
        const h = j * Math.PI / 8
        const u = Math.cos(a) * Math.cos(h)
        const v = Math.sin(h) * .98 + Math.sin(a) * Math.cos(h) * .18
        if (j === -4) c.moveTo(u, v)
        else c.lineTo(u, v)
      }
    }
    for (const h of [-.67, -.32, .42, .7]) {
      const w = Math.sqrt(1 - h * h)
      c.moveTo(w, h * .98)
      c.ellipse(0, h * .98, w, w * .18, 0, 0, front ? Math.PI : -Math.PI, !front)
    }
    c.strokeStyle = front ? color + 'cf' : '#38596a'
    c.lineWidth = front ? .034 : .024
    c.stroke()
  }
  c.beginPath()
  c.arc(0, 0, 1, 0, tau)
  c.strokeStyle = ice
  c.lineWidth = .032
  c.stroke()
  c.restore()

  const w = r + 12
  box(c, x - w, y - w, 2 * w, 2 * w, 4, color + '09', color + '65')
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    line(c, x + i * w, y + j * w, x + i * (w - 14), y + j * w, color, 3)
    line(c, x + i * w, y + j * w, x + i * w, y + j * (w - 14), color, 3)
  }
  const tagX = x - w - 50
  const tagY = primary ? y - w : y + 12
  box(c, tagX, tagY, 45, 23, 5, color)
  label(c, id, tagX + 12, tagY + 12, 16, '#091525', true)
}

function review(c: Pen, t: number) {
  box(c, 902, 98, 330, 430, 22, '#102138', '#365266')
  label(c, '장면 검토', 927, 138, 25, ice)
  box(c, 1112, 120, 94, 34, 17, '#173e47')
  label(c, '수동 확인', 1126, 136, 16, mint)
  line(c, 926, 175, 1208, 175, '#354a61')
  const items = ['이동 경로', '방향 전환', '링 접근']
  const active = t < .34 ? 0 : t < .69 ? 1 : 2
  for (const [i, name] of items.entries()) {
    const y = 195 + i * 104
    const selected = i === active
    box(c, 923, y, 288, 90, 13, selected ? '#15414d' : '#0b1a30', selected ? mint : '#243c55')
    box(c, 934, y + 10, 110, 70, 8, '#102c40')
    const mark = [.18, .49, .84][i]
    for (let k = 0; k < 21; k++) {
      const a = position(mark + (k - 10) * .013, true)
      const b = position(mark + (k - 9) * .013, true)
      line(c, 944 + k * 4.2, y + 44 + (a.y - 290) * .28,
        944 + (k + 1) * 4.2, y + 44 + (b.y - 290) * .28, '#67d2cc', 2)
    }
    if (i === 2) {
      c.beginPath()
      c.ellipse(1025, y + 39, 6, 20, 0, 0, tau)
      c.strokeStyle = amber
      c.lineWidth = 3
      c.stroke()
    }
    const point = y + 44 + (position(mark, true).y - 290) * .28
    box(c, 975, point - 11, 22, 22, 3, '#0a1e32', mint)
    dot(c, 986, point, 5, mint)
    label(c, '0' + (i + 1), 1060, y + 29, 15, selected ? mint : faint, true)
    label(c, name, 1060, y + 58, 21, selected ? ice : faint)
    if (selected) dot(c, 1188, y + 28, 5, mint)
  }
}

export function drawFlight(c: Pen, t: number): void {
  c.save()
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.textAlign = 'left'
  c.textBaseline = 'middle'
  c.fillStyle = '#081423'
  c.fillRect(0, 0, 1280, 720)
  glow(c, 361, 280, 570, '#0c576c7a')
  arena(c, t)
  ball(c, t, false)
  ball(c, t, true)
  review(c, t)
  c.restore()
}
