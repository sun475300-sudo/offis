type Pen = CanvasRenderingContext2D
const tau = Math.PI * 2
const font = '"Pretendard", "Noto Sans CJK KR", "Malgun Gothic", sans-serif'

function label(c: Pen, text: string, x: number, y: number, size: number, color: string) {
  c.font = 'bold ' + size + 'px ' + font
  c.fillStyle = color
  c.fillText(text, x, y)
}

function disc(c: Pen, x: number, y: number, r: number, color: string | CanvasGradient) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, r, 0, tau)
  c.fill()
}

function axis(c: Pen, color: string, w: number, x: number, y: number, a: number, b: number) {
  c.strokeStyle = color
  c.lineWidth = w
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(a, b)
  c.stroke()
}

function stick(c: Pen, t: number, left: boolean) {
  c.save()
  c.translate(left ? 463 : 817, 322)
  const accent = left ? '#6ff2cf' : '#ffb679'
  label(c, left ? '왼쪽 스틱' : '오른쪽 스틱', 0, -109, 22, '#e8f4ff')
  disc(c, 0, 3, 88, '#050f1e')
  disc(c, 0, 0, 84, '#284059')
  disc(c, 0, 0, 82, '#0a1727')
  for (let i = 0; i < 40; i++) {
    const a = i * tau / 40
    const r = i % 5 ? 75 : 70
    axis(c, i % 5 ? '#45667a' : accent, 2, r * Math.cos(a), r * Math.sin(a), 78 * Math.cos(a), 78 * Math.sin(a))
  }
  for (const b of [-1, 1]) {
    axis(c, '#628297', 1.5, 0, 0, 61 * b, 0)
    axis(c, '#628297', 1.5, 0, 0, 0, 61 * b)
    for (const s of [-1, 1]) {
      axis(c, '#8fb5ce', 2, 61 * b, 0, 56 * b, 4 * s)
      axis(c, '#8fb5ce', 2, 0, 61 * b, 4 * s, 56 * b)
    }
  }
  // A scripted example, independent of hardware or browser input.
  const swing = 44 * Math.sin(t * tau) * Math.sin(Math.PI * t)
  const cross = 37 * Math.sin(t * tau * 2) * Math.sin(Math.PI * t)
  const x = left ? cross : -swing
  const y = left ? -swing : -cross
  const glow = c.createRadialGradient(x, y, 2, x, y, 55)
  glow.addColorStop(0, accent + 'a0')
  glow.addColorStop(1, accent + '00')
  disc(c, x, y, 55, glow)
  axis(c, accent, 4, x, 0, x, y)
  axis(c, accent, 4, 0, 0, x, 0)
  disc(c, x, y + 3, 22, '#041124')
  disc(c, x, y, 21, accent)
  disc(c, x, y, 18, '#193447')
  disc(c, x, y, 13, '#294b5e')
  disc(c, x, y, 5, accent)
  label(c, left ? '고도 · 회전' : '전후 · 좌우 이동', 0, 113, 19, accent)
  c.restore()
}

export function drawControls(c: Pen, t: number): void {
  c.save()
  c.lineCap = 'round'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.beginPath()
  c.roundRect(292, 102, 696, 412, 24)
  c.fillStyle = '#081627f7'
  c.fill()
  c.lineWidth = 1.5
  c.strokeStyle = '#547389'
  c.stroke()
  label(c, '조종기 입력 확인', 640, 146, 28, '#f5fbff')
  c.fillStyle = '#1c4349'
  c.beginPath()
  c.roundRect(844, 130, 110, 34, 17)
  c.fill()
  label(c, '모의 설정', 899, 146, 17, '#84f5d6')
  axis(c, '#2c435a', 1, 324, 184, 956, 184)
  axis(c, '#2c435a', 1, 640, 220, 640, 437)
  stick(c, t, true)
  stick(c, t, false)
  label(c, '두 스틱을 움직여 입력 방향을 확인하세요.', 640, 481, 18, '#c5d7e4')
  c.restore()
}
