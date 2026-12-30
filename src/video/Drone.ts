type Pen = CanvasRenderingContext2D
type Vec = [number, number, number]
const tau = Math.PI * 2
const mint = '#67f9da'
const coral = '#ff874e'
const cream = '#fff9dc'

function oval(c: Pen, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient) {
  c.fillStyle = fill
  c.beginPath()
  c.ellipse(x, y, rx, ry, 0, 0, tau)
  c.fill()
}

function line(c: Pen, ax: number, ay: number, bx: number, by: number, width: number, color: string) {
  c.strokeStyle = color
  c.lineWidth = width
  c.beginPath()
  c.moveTo(ax, ay)
  c.lineTo(bx, by)
  c.stroke()
}

function glow(c: Pen, x: number, y: number, radius: number, rgb: string) {
  const light = c.createRadialGradient(x, y, 0, x, y, radius)
  light.addColorStop(0, rgb + '7a')
  light.addColorStop(1, rgb + '00')
  oval(c, x, y, radius, radius, light)
}

function court(c: Pen, t: number) {
  const sky = c.createLinearGradient(0, 0, 0, 720)
  sky.addColorStop(0, '#061021')
  sky.addColorStop(.5, '#184364')
  sky.addColorStop(.61, '#0c293d')
  sky.addColorStop(.62, '#315371')
  sky.addColorStop(1, '#09142b')
  c.fillStyle = sky
  c.fillRect(0, 0, 1280, 720)
  c.save()
  c.translate(-90 * t, 0)
  // Net, roof trusses and pools of floodlight on the back wall.
  for (let x = -20; x < 1410; x += 18) line(c, x, 152, x, 422, 1, '#61bfd51a')
  for (let y = 152; y < 420; y += 18) line(c, 0, y, 1400, y, 1, '#61bfd51a')
  for (let x = -160; x < 1500; x += 240) {
    line(c, x, 0, x, 440, 13, '#0b1e34')
    line(c, x, 100, x + 120, 152, 8, '#0b1e34')
    line(c, x + 120, 152, x + 240, 100, 8, '#0b1e34')
    line(c, x, 152, x + 240, 152, 9, '#081928')
    line(c, x, 152, x + 240, 152, 1, '#78a8bd99')
    glow(c, x + 120, 144, 146, '#69c7eb')
    const beam = c.createLinearGradient(0, 144, 0, 410)
    beam.addColorStop(0, '#c3feff31')
    beam.addColorStop(1, '#70cfff00')
    c.fillStyle = beam
    c.beginPath()
    c.moveTo(x + 73, 145)
    c.lineTo(x + 167, 145)
    c.lineTo(x + 300, 410)
    c.lineTo(x - 60, 410)
    c.fill()
    for (let i = 0; i < 7; i++) {
      c.fillStyle = '#d4ffff'
      c.fillRect(x + 75 + i * 13, 139, 10, 6)
    }
    line(c, x + 5, 416, x + 236, 416, 4, x > 640 ? coral : mint)
    line(c, x + 5, 425, x + 236, 425, 1, '#92fbff85')
    line(c, x, 444, 640 + 2 * (x - 640), 720, 2, '#a2c8d72b')
  }
  for (const y of [468, 511, 585, 705]) line(c, 0, y, 1400, y, 1, '#a2c8d755')
  c.lineWidth = 3
  c.strokeStyle = '#bbffff55'
  c.beginPath()
  c.ellipse(625, 539, 230, 54, 0, 0, tau)
  c.stroke()
  line(c, 84, 483, 1280, 483, 2, '#bbffff66')
  c.restore()
  for (let i = 0; i < 64; i++) {
    oval(c, (i * 593 + t * 218) % 1280, 278 + 156 * Math.sin(i * 14 + t), 1, 1, '#fffbd453')
  }
}

function hoop(c: Pen, x: number, y: number) {
  c.save()
  c.translate(x, y)
  line(c, 0, -350, 0, -116, 15, '#051324')
  line(c, 5, -350, 5, -116, 2, '#b6c7c9')
  glow(c, 0, 0, 208, '#f8772b')
  c.scale(.76, 1)
  for (let i = 0; i < 5; i++) {
    c.strokeStyle = ['#031121', '#475067', '#151c30', coral, cream][i]
    c.lineWidth = [29, 26, 20, 13, 4][i]
    c.beginPath()
    c.arc(i < 2 ? 9 : 0, 0, 119, 0, tau)
    c.stroke()
  }
  for (let i = 0; i < 12; i++) {
    c.rotate(tau / 12)
    line(c, 104, 0, 135, 0, 12, '#122034')
    line(c, 108, 0, 131, 0, 3, '#ffc287')
  }
  c.restore()
}

// Truncate the edges of an icosahedron to form a lightweight soccer cage.
function makeCage() {
  const phi = (1 + Math.sqrt(5)) / 2
  const vertices: Vec[] = []
  for (const x of [-1, 1]) {
    for (const y of [-phi, phi]) vertices.push([0, x, y], [x, y, 0], [y, 0, x])
  }
  const points: Vec[] = []
  const edges: [number, number][] = []
  for (const a of vertices) {
    for (const b of vertices) {
      if (Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) - 2) > .01) continue
      const p: Vec = [2 * a[0] + b[0], 2 * a[1] + b[1], 2 * a[2] + b[2]]
      points.forEach(([x, y, z], i) => {
        if (Math.hypot(p[0] - x, p[1] - y, p[2] - z) < 2.01) edges.push([i, points.length])
      })
      points.push(p)
    }
  }
  return { points, edges }
}
const cage = makeCage()

function body(c: Pen, t: number, color: string) {
  for (const depth of [-1, 1]) {
    for (const side of [-1, 1]) {
      const x = side * (depth > 0 ? 52 : 31)
      const y = depth * 14
      line(c, 0, 16, x, y + 7, 11, '#020b17')
      line(c, 0, 12, x, y + 4, 3, '#557e95')
      line(c, x, y + 9, x, y - 5, 14, '#102740')
      line(c, x, y + 9, x, y - 4, 5, color)
      oval(c, x, y - 7, 29, 8, '#c0fafc50')
      c.save()
      c.translate(x, y - 7)
      c.scale(1, .29)
      c.rotate(t * 187 * side * depth)
      oval(c, 0, 0, 29, 5, '#e7fcffce')
      c.restore()
      oval(c, x, y - 7, 6, 3, '#051626')
    }
  }
  oval(c, 0, 11, 36, 22, '#031324')
  oval(c, 0, 0, 34, 14, color)
  oval(c, 7, 6, 25, 12, '#0b2a42')
  oval(c, 15, 5, 10, 10, '#05111e')
  oval(c, 16, 5, 6, 6, '#467396')
  oval(c, 18, 3, 2, 2, cream)
  line(c, -15, 23, 17, 23, 3, color)
}

function drone(c: Pen, x: number, y: number, r: number, t: number, tilt: number, color: string) {
  oval(c, x, 455 + r * .67, r * 1.28, r * .16, '#020f2366')
  oval(c, x, 455 + r * .67, r * .8, r * .085, '#020f2359')
  c.save()
  c.translate(x, y)
  c.scale(r / 100, r / 100)
  c.rotate(tilt)
  glow(c, 0, 0, 145, color)
  oval(c, 0, 0, 99, 99, '#0a1d324f')
  const a = t * 4.8
  const b = .17 + Math.sin(7 * t) * .22
  const points = cage.points.map(([px, py, pz]) => {
    const z = pz * Math.cos(a) - px * Math.sin(a)
    const x = px * Math.cos(a) + pz * Math.sin(a)
    return [x * 20, (py * Math.cos(b) - z * Math.sin(b)) * 20, z * Math.cos(b) + py * Math.sin(b)]
  })
  // Draw back ribs, propulsion unit and front ribs in depth order.
  for (const front of [false, true]) {
    if (front) body(c, t, color)
    c.beginPath()
    for (const [i, j] of cage.edges) {
      const [ax, ay, az] = points[i]
      const [bx, by, bz] = points[j]
      if (front !== (az + bz > 0)) continue
      c.moveTo(ax, ay)
      c.lineTo(bx, by)
    }
    c.lineWidth = front ? 5 : 4
    c.strokeStyle = front ? '#061728' : '#15374c'
    c.stroke()
    c.lineWidth = front ? 2.2 : 1.1
    c.strokeStyle = front ? color : '#6596a2'
    c.stroke()
    for (const [px, py, pz] of points) {
      if (front === (pz > 0)) oval(c, px, py, 2.8, 2.8, front ? cream : '#527886')
    }
  }
  c.restore()
}

export function drawDrone(c: Pen, t: number): void {
  c.save()
  c.lineCap = 'round'
  court(c, t)
  const goal = 1084 - 80 * t
  hoop(c, goal, 285)
  drone(c, 730 + 56 * Math.sin(t * 6), 190 + 26 * Math.sin(t * 7), 43, t + .5, Math.cos(t * 6) * .18, coral)
  drone(c, 1190 - 45 * t, 398 + 21 * Math.cos(t * 13), 50, t + .3, -.09, coral)
  drone(c, 386 - 248 * t, 442 - 27 * Math.sin(t * 9), 55, t + .8, -.17, mint)
  const x = 211 + 625 * t + 164 * Math.sin(t * tau)
  const y = 266 - 64 * Math.sin(t * tau) + 81 * Math.sin(Math.PI * t) + 17 * t
  const radius = 116 + 16 * Math.sin(t * tau) - 43 * t
  drone(c, x, y, radius, t, .26 * Math.cos(t * tau) + .08, mint)
  c.restore()
}
