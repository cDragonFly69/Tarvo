import type { NativeChatThinkingStyle } from './native-chat-thinking-style'
const tau = Math.PI * 2
const clamp = (x: number) => Math.max(0, Math.min(1, x)),
  smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))

const rays = [-7, 15, 43, 64, 94, 120, 146, 177, 202, 236, 261, 300, 325]

function interpolate(a: number[], t: number) {
  const i = Math.floor(t)
  return a[i] + (a[i + 1] - a[i]) * (t - i)
}

// Keep the reference's 60 Hz keyframe coordinates fractional on high-refresh displays.
export function createThinkingPainter(
  c: CanvasRenderingContext2D,
  style: NativeChatThinkingStyle,
  chevron: boolean
) {
  function scope(x: number, y: number, fn: () => void, alpha = 1) {
    c.save()
    c.translate(x, y)
    c.globalAlpha *= clamp(alpha)
    fn()
    c.restore()
  }

  function ramp(g: CanvasGradient, colors: string[]) {
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v))
    return g
  }

  function star(r: number) {
    const g = ramp(c.createLinearGradient(-3, -r, 4, r), ['#87c7ff', '#3f7eee', '#1c45aa'])
    scope(0, 0, () => {
      c.scale(r, r)
      c.beginPath()
      c.moveTo(0, -1)
      for (let i = 0; i < 4; i++) {
        c.bezierCurveTo(0.16, -0.42, 0.42, -0.16, 1, 0)
        c.rotate(tau / 4)
      }
      c.fillStyle = g
      c.fill()
    })
  }

  function burst(x: number, y: number, r: number, inner: number, rotation = 0) {
    scope(x, y, () => {
      c.rotate(rotation)
      rays.forEach((a, i) =>
        scope(0, 0, () => {
          c.rotate((a * Math.PI) / 180)
          const k = r / 19,
            l = k * (17 + 1.2 * Math.sin(i * 4)),
            w = k * (1.78 + 0.36 * Math.cos(i * 2.7))
          const start = inner * l
          c.beginPath()
          c.moveTo(start, -w * 0.72)
          c.lineTo(l, -w)
          c.arc(l, 0, w, -tau / 4, tau / 4)
          c.lineTo(start, w * 0.72)
          c.arc(start, 0, w * 0.72, tau / 4, (3 * tau) / 4)
          c.fillStyle = '#c86c58'
          c.fill()
        })
      )
    })
  }

  function gemini(f: number) {
    scope(
      23,
      23,
      () => {
        const reset = f >= 284,
          age = f - (reset ? 284 : 30)
        const u = reset ? f - 290 : f - 30,
          cycle = Math.floor(u / 60),
          p = ((u + 60) % 60) / 5
        const big = reset ? cycle === 0 || cycle % 3 === 1 : cycle < 2
        const angle = big
          ? [270, 301, 369, 441, 521, 607, 688, 769, 863, 926, 956, 981, 990]
          : [270, 297, 327, 372, 418, 456, 498, 537, 566, 592, 609, 622, 630]
        const arc = big
          ? [48, 74, 132, 201, 260, 292, 300, 236, 149, 80, 65, 51, 48]
          : [48, 62, 81, 110, 128, 135, 132, 101, 79, 62, 48, 46, 48]
        const a = (interpolate(angle, p) * tau) / 360,
          h = (interpolate(arc, p) * tau) / 720
        const colors =
          big && p > 2.35 && p < 8.7
            ? ['#e45251', '#d94149', '#fcc738', '#f9dc2b', '#f5d924', '#e45251']
            : big || p < 2.4 || p > 8.6
              ? ['#468be5', '#3c70db']
              : cycle % 3 === 2
                ? ['#4987eb', '#23ad91', '#3bb783', '#4689eb']
                : ['#f3d639', '#ffda18', '#ffda18', '#51b886', '#4285ed']
        c.save()
        c.globalAlpha *= smooth(age / 6)
        c.strokeStyle = ramp(c.createConicGradient(-tau / 4, 0, 0), colors)
        c.lineWidth = 2.45
        c.beginPath()
        c.arc(0, 0, 19.2, a - h, a + h)
        c.stroke()
        c.restore()
        c.rotate(
          Math.sin(age * 0.35) * (1 - smooth(age / 15)) * 0.67 + Math.sin((u * tau) / 60) * 0.035
        )
        star(9.8 + 4.5 * (1 - smooth(age / 7)))
      },
      f >= 280 && f < 284 ? 0 : 1
    )
  }
  function circle(x: number, y: number, r: number, fill: string | null, stroke: string, w: number) {
    c.beginPath()
    c.arc(x, y, r, 0, tau)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    c.lineWidth = w
    c.strokeStyle = stroke
    c.stroke()
  }
  let outline = ''
  function orb(x: number, y: number, r: number, i: number, f: number) {
    scope(x, y, () => {
      circle(0, 0, r, '#a70062', outline, 2.6)
      c.clip()
      const phase = Math.floor(f / 4) * 0.31 + i * 2
      const colors = [
        ['#810780', '#c00d83', '#ff528d'],
        ['#960047', '#ef244b', '#ffa44d'],
        ['#a10000', '#e43807', '#ffe85c'],
        ['#6103a5', '#c6139b', '#fd3b6f']
      ][i]
      for (let j = -5; j < 5; j++) {
        for (let k = -5; k < 5; k++) {
          const n =
            Math.sin(k * 17 + j * 7 + phase) +
            Math.cos(Math.hypot(k, j) * 1.3 - phase) +
            0.55 * Math.cos(j + phase)
          c.fillStyle = colors[n < 0 ? 0 : n < 1.25 ? 1 : 2]
          c.fillRect((j * r) / 5, (k * r) / 5, r / 5 + 0.6, r / 5 + 0.6)
        }
      }
    })
    circle(x, y, r, null, outline, 2.3)
  }

  function grok(f: number, ink: string) {
    const a = smooth((f - 76) / 14),
      b = smooth((f - 115) / 13),
      d = smooth((f - 176) / 14)
    if (f < 83) {
      scope(
        82,
        455,
        () => {
          const colors = ['#c9135c', '#e7a431', '#7ca565', '#452977']
          for (let j = -2; j <= 2; j++) {
            for (let k = -2; k <= 2; k++) {
              const dist = Math.hypot(j, k)
              if (dist > 2.35 || (dist < 1.45 && f < 69)) {
                continue
              }
              c.fillStyle = colors[(j * 7 + k + 32 + Math.floor(f / 3)) % 4]
              c.fillRect(j * 4.1 - 2, k * 4.1 - 2, 4.2, 4.2)
            }
          }
        },
        smooth((f - 46) / 12) * (1 - smooth((f - 75) / 8))
      )
    }
    if (f < 60) {
      scope(
        80,
        455,
        () => {
          for (let i = 0; i < 8; i++) {
            const q = (i * tau) / 8
            c.fillStyle = ink
            c.globalAlpha =
              (1 - smooth((f - 44) / 13)) * (0.12 + (0.88 * ((i + 80 - Math.floor(f / 3)) % 8)) / 7)
            c.fillRect(Math.round(Math.cos(q)) * 8 - 2, Math.round(Math.sin(q)) * 8 - 2, 4, 4)
          }
        },
        1 - smooth((f - 44) / 13)
      )
    }
    if (f >= 75) {
      scope(
        0,
        0,
        () => {
          orb(84, 455, 12.8, 0, f)
          if (a) {
            orb(84 + 16 * a, 455, 12.8 * a, 1, f)
          }
          if (b) {
            orb(100 + 15 * b, 455, 12.8 * b, 2, f)
          }
          if (d) {
            orb(115 + 16 * d, 455, 12.8 * d, 3, f)
          }
        },
        smooth((f - 75) / 6)
      )
    }
    const x = 104 + 16 * a + 15 * b + 16 * d

    return x - 68
  }
  function claude(f: number) {
    if (f < 248) {
      const t = (f - 31 + 48) % 48,
        stage = t < 6 ? 6 : t < 11 ? 12 : t < 16 ? 18 : t < 27 ? 22 : t < 37 ? 18 : t < 44 ? 12 : 8

      burst(23, 23, stage, 0)
      return
    }
    if (f < 536) {
      burst(17, 23 + 8 * (1 - smooth((f - 249) / 12)), 13.1, 0, Math.sin(f * 0.05) * 0.2)
      return
    }
    const p = (f - 613 + 90) % 90,
      stage = p < 13 ? 0 : p < 19 ? 1 : p < 25 ? 2 : p < 78 ? 3 : p < 85 ? 2 : 1

    burst(23, 23, [22, 19, 18.7, 18.7][stage], [0, 0.28, 0.68, 1][stage], p * 0.002)
  }
  return (
    elapsed: number,
    label: string,
    ink: string,
    background: string,
    highlight: string,
    scale: number
  ) => {
    const f = 30 + elapsed * 0.06
    c.setTransform(scale, 0, 0, scale, 0, 0)
    const width = c.canvas.width / scale
    c.clearRect(0, 0, width, 46)
    c.lineJoin = c.lineCap = 'round'
    outline = background
    let x = 0
    let size = 20
    if (style === 'gemini') {
      gemini(f)
      x = 46.5
      size = 18
    } else if (style === 'grok') {
      scope(-68, -432, () => {
        x = grok(f, ink)
      })
    } else if (style === 'gpt') {
      size = 22
    } else {
      claude(f)
      x = f >= 248 && f < 536 ? 41 : 49
    }
    c.font = `${style === 'gpt' ? 420 : style === 'gemini' ? 440 : 350} ${
      size
    }px -apple-system,system-ui,Arial`
    const gpt = style === 'gpt'
    const content =
      style === 'grok' ? `${label} · ${Math.max(1, Math.round((f + 20) / 60))}s` : label
    const w = Math.min(
      c.measureText(content).width,
      Math.max(0, width - x - (gpt && chevron ? 18 : 0))
    )
    if (w <= 0) {
      return
    }
    c.fillStyle = ink
    if (gpt || (style !== 'gemini' && style !== 'grok' && f >= 248)) {
      const span = gpt ? 56 : 45,
        period = gpt ? 78 : 91
      const a = x - span + ((((gpt ? f - 35 : f) + period) % period) / period) * (w + span * 2)
      c.fillStyle = ramp(c.createLinearGradient(a - span, 0, a + span, 0), [ink, highlight, ink])
    }
    c.fillText(content, x, 23 + (gpt ? 8.4 : style === 'gemini' ? 6.3 : 7.7), w)
    if (gpt && chevron) {
      c.strokeStyle = ink
      c.lineWidth = 1.2
      c.beginPath()
      c.moveTo(w + 11.5, 18)
      c.lineTo(w + 16.5, 23)
      c.lineTo(w + 11.5, 28)
      c.stroke()
    }
  }
}
