import * as THREE from 'three'

/** Canvas-painted textures for the shop interior and the street outside. */

function paint(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Deterministic noise so the room looks the same every load. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/**
 * Plaster: soft mottling and fine grit. Everything that crosses an edge is
 * drawn again on the far side, so the tile wraps without a seam.
 */
export function plasterTexture(): THREE.CanvasTexture {
  const r = rng(7)
  const S = 1024
  const t = paint(S, S, (ctx) => {
    ctx.fillStyle = '#ece5d8'
    ctx.fillRect(0, 0, S, S)
    const wrapped = (x: number, y: number, reach: number, draw: () => void) => {
      for (const dx of [-S, 0, S]) {
        for (const dy of [-S, 0, S]) {
          const px = x + dx
          const py = y + dy
          if (px + reach < 0 || px - reach > S || py + reach < 0 || py - reach > S) continue
          ctx.save()
          ctx.translate(px, py)
          draw()
          ctx.restore()
        }
      }
    }
    for (let i = 0; i < 700; i++) {
      const rad = 40 + r() * 130
      const a = 0.018 + r() * 0.026
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rad)
      g.addColorStop(0, r() > 0.5 ? `rgba(255,252,245,${a})` : `rgba(190,175,150,${a})`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      wrapped(r() * S, r() * S, rad, () => {
        ctx.fillStyle = g
        ctx.fillRect(-rad, -rad, rad * 2, rad * 2)
      })
    }
    for (let i = 0; i < 20000; i++) {
      const v = 200 + Math.floor(r() * 40)
      ctx.fillStyle = `rgba(${v},${v - 8},${v - 20},0.18)`
      ctx.fillRect(r() * S, r() * S, 1.5, 1.5)
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/**
 * Honey-oak planks running front to back. The texture tiles seamlessly:
 * planks that run off the bottom edge carry on from the top, and every
 * plank's grain is drawn twice so both halves match.
 */
export function plankTexture(): THREE.CanvasTexture {
  const r = rng(42)
  const W = 2048
  const cols = 16
  const pw = W / cols
  interface Plank {
    y: number
    len: number
    hue: number
    light: number
    sat: number
    grain: Array<{ gx: number; a: number; w: number; dark: number; amp: number; freq: number; ph: number }>
    knot: { kx: number; ky: number } | null
  }
  const t = paint(W, W, (ctx) => {
    for (let c = 0; c < cols; c++) {
      const x = c * pw
      // Lengths that add up to exactly one tile, starting at a random offset.
      const lens: number[] = []
      let total = 0
      while (total < W * 0.82) {
        const l = 420 + r() * 560
        lens.push(l)
        total += l
      }
      const k = W / total
      let y = r() * W
      const planks: Plank[] = lens.map((l) => {
        const len = l * k
        const p: Plank = {
          y,
          len,
          hue: 27 + r() * 7,
          light: 40 + r() * 10,
          sat: 30 + r() * 12,
          grain: Array.from({ length: 22 }, () => ({
            gx: r() * pw,
            a: 0.1 + r() * 0.16,
            w: 0.6 + r() * 1.6,
            dark: 18 + r() * 10,
            amp: 2 + r() * 6,
            freq: (Math.PI * 2 * (1 + Math.floor(r() * 3))) / len,
            ph: r() * 6,
          })),
          knot: r() < 0.25 ? { kx: 20 + r() * (pw - 40), ky: 40 + r() * (len - 80) } : null,
        }
        y += len
        return p
      })
      for (const p of planks) {
        for (const off of [0, -W, W]) {
          const py = p.y + off
          if (py > W || py + p.len < 0) continue
          drawPlank(ctx, x, py, pw, p)
        }
      }
      // Long seam between planks (one per column, so it wraps sideways too).
      ctx.fillStyle = 'rgba(55,32,14,0.55)'
      ctx.fillRect(x, 0, 2, W)
      ctx.fillStyle = 'rgba(255,240,210,0.1)'
      ctx.fillRect(x + 2, 0, 1, W)
    }
  })
  function drawPlank(ctx: CanvasRenderingContext2D, x: number, y: number, pw: number, p: Plank): void {
    const g = ctx.createLinearGradient(x, 0, x + pw, 0)
    g.addColorStop(0, `hsl(${p.hue},${p.sat}%,${p.light - 3}%)`)
    g.addColorStop(0.5, `hsl(${p.hue},${p.sat}%,${p.light + 2}%)`)
    g.addColorStop(1, `hsl(${p.hue},${p.sat}%,${p.light - 4}%)`)
    ctx.fillStyle = g
    ctx.fillRect(x, y, pw, p.len)
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, pw, p.len)
    ctx.clip()
    for (const gr of p.grain) {
      ctx.strokeStyle = `hsla(${p.hue - 6},${p.sat + 10}%,${p.light - gr.dark}%,${gr.a})`
      ctx.lineWidth = gr.w
      ctx.beginPath()
      ctx.moveTo(x + gr.gx + Math.sin(gr.ph) * gr.amp, y)
      for (let yy = 0; yy <= p.len; yy += 12) ctx.lineTo(x + gr.gx + Math.sin(yy * gr.freq + gr.ph) * gr.amp, y + yy)
      ctx.stroke()
    }
    if (p.knot) {
      const kx = x + p.knot.kx
      const ky = y + p.knot.ky
      const kg = ctx.createRadialGradient(kx, ky, 0, kx, ky, 9)
      kg.addColorStop(0, 'rgba(70,40,15,0.75)')
      kg.addColorStop(1, 'rgba(70,40,15,0)')
      ctx.fillStyle = kg
      ctx.beginPath()
      ctx.ellipse(kx, ky, 7, 12, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
    // End joint
    ctx.fillStyle = 'rgba(60,35,15,0.5)'
    ctx.fillRect(x, y + p.len - 2, pw, 2)
  }
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

export function rugTexture(): THREE.CanvasTexture {
  const r = rng(3)
  return paint(1024, 768, (ctx) => {
    ctx.fillStyle = '#2f5d62'
    ctx.fillRect(0, 0, 1024, 768)
    const band = (inset: number, w: number, color: string) => {
      ctx.strokeStyle = color
      ctx.lineWidth = w
      ctx.strokeRect(inset, inset, 1024 - 2 * inset, 768 - 2 * inset)
    }
    band(26, 28, '#efe2c6')
    band(58, 10, '#e07a5f')
    band(84, 6, '#efe2c6')
    // Diamond lattice in the field
    ctx.strokeStyle = 'rgba(239,226,198,0.16)'
    ctx.lineWidth = 3
    ctx.save()
    ctx.beginPath()
    ctx.rect(100, 100, 824, 568)
    ctx.clip()
    for (let i = -10; i < 20; i++) {
      ctx.beginPath()
      ctx.moveTo(100 + i * 80, 100)
      ctx.lineTo(100 + i * 80 + 568, 668)
      ctx.moveTo(100 + i * 80, 668)
      ctx.lineTo(100 + i * 80 + 568, 100)
      ctx.stroke()
    }
    ctx.restore()
    // Medallion
    ctx.fillStyle = '#e07a5f'
    ctx.beginPath()
    ctx.moveTo(512, 250)
    ctx.lineTo(650, 384)
    ctx.lineTo(512, 518)
    ctx.lineTo(374, 384)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#f2c14e'
    ctx.beginPath()
    ctx.moveTo(512, 315)
    ctx.lineTo(580, 384)
    ctx.lineTo(512, 453)
    ctx.lineTo(444, 384)
    ctx.closePath()
    ctx.fill()
    // Wool texture
    for (let i = 0; i < 14000; i++) {
      ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)'
      ctx.fillRect(r() * 1024, r() * 768, 2, 2)
    }
  })
}

export function blindTexture(): THREE.CanvasTexture {
  const r = rng(9)
  return paint(256, 256, (ctx) => {
    ctx.fillStyle = '#f1e6d0'
    ctx.fillRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += 2) {
      ctx.fillStyle = `rgba(150,120,80,${0.03 + r() * 0.04})`
      ctx.fillRect(0, y, 256, 1)
    }
    for (let x = 0; x < 256; x += 3) {
      ctx.fillStyle = `rgba(255,255,255,${0.03 + r() * 0.05})`
      ctx.fillRect(x, 0, 1, 256)
    }
  })
}

export function whiteboardTexture(): THREE.CanvasTexture {
  return paint(1024, 640, (ctx) => {
    ctx.fillStyle = '#fbfcfd'
    ctx.fillRect(0, 0, 1024, 640)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const marker = (color: string, w = 6) => {
      ctx.strokeStyle = color
      ctx.fillStyle = color
      ctx.lineWidth = w
    }
    ctx.font = 'bold 46px "Comic Sans MS", "Segoe Print", cursive'
    marker('#1d4ed8')
    ctx.fillText('TODAY', 60, 90)
    ctx.font = '34px "Comic Sans MS", "Segoe Print", cursive'
    ctx.fillText('☐ restock 220Ω', 60, 150)
    ctx.fillText('☑ coffee', 60, 200)
    ctx.fillText('☐ ship ship ship', 60, 250)
    marker('#dc2626')
    ctx.fillText('V = I × R  !!', 60, 340)
    // Circuit sketch: battery, resistor zigzag, LED
    marker('#111827', 5)
    const ox = 560
    const oy = 140
    ctx.beginPath()
    ctx.moveTo(ox, oy + 160)
    ctx.lineTo(ox, oy)
    ctx.lineTo(ox + 90, oy)
    for (let i = 0; i < 6; i++) ctx.lineTo(ox + 100 + i * 16, oy + (i % 2 ? -18 : 18))
    ctx.lineTo(ox + 200, oy)
    ctx.lineTo(ox + 330, oy)
    ctx.lineTo(ox + 330, oy + 60)
    ctx.stroke()
    // LED triangle
    ctx.beginPath()
    ctx.moveTo(ox + 300, oy + 60)
    ctx.lineTo(ox + 360, oy + 60)
    ctx.lineTo(ox + 330, oy + 110)
    ctx.closePath()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(ox + 300, oy + 112)
    ctx.lineTo(ox + 360, oy + 112)
    ctx.moveTo(ox + 330, oy + 112)
    ctx.lineTo(ox + 330, oy + 160)
    ctx.lineTo(ox, oy + 160)
    ctx.stroke()
    marker('#dc2626', 4)
    for (const d of [0, 18]) {
      ctx.beginPath()
      ctx.moveTo(ox + 372, oy + 70 + d)
      ctx.lineTo(ox + 402, oy + 50 + d)
      ctx.stroke()
    }
    // Battery symbol
    marker('#111827', 5)
    ctx.clearRect(ox - 30, oy + 62, 60, 30)
    ctx.fillStyle = '#fbfcfd'
    ctx.fillRect(ox - 30, oy + 62, 60, 30)
    ctx.beginPath()
    ctx.moveTo(ox - 28, oy + 66)
    ctx.lineTo(ox + 28, oy + 66)
    ctx.moveTo(ox - 14, oy + 88)
    ctx.lineTo(ox + 14, oy + 88)
    ctx.stroke()
    ctx.font = 'bold 30px sans-serif'
    marker('#dc2626')
    ctx.fillText('+', ox + 36, oy + 76)
    marker('#16a34a')
    ctx.font = '30px "Comic Sans MS", "Segoe Print", cursive'
    ctx.fillText('~10 mA :)', ox + 120, oy + 230)
    // Faint ghosting from old notes
    // Faint ghosts of old notes that never quite wiped off.
    ctx.strokeStyle = 'rgba(110,120,140,0.07)'
    ctx.lineWidth = 5
    const g = rng(21)
    for (const [gx, gy, len] of [[120, 470, 260], [140, 520, 200], [600, 460, 300], [640, 540, 180]]) {
      ctx.beginPath()
      ctx.moveTo(gx, gy)
      for (let x = 0; x <= len; x += 14) ctx.lineTo(gx + x, gy + Math.sin(x * 0.21 + g() * 6) * 9 + (g() - 0.5) * 4)
      ctx.stroke()
    }
  })
}

export function shopSignTexture(name = ''): THREE.CanvasTexture {
  return paint(1024, 256, (ctx) => {
    ctx.fillStyle = '#243447'
    ctx.fillRect(0, 0, 1024, 256)
    ctx.strokeStyle = '#ffb347'
    ctx.lineWidth = 10
    ctx.strokeRect(14, 14, 996, 228)
    ctx.fillStyle = '#ffb347'
    ctx.textAlign = 'center'
    const title = name || 'Your Name Here'
    let size = 110
    ctx.font = `bold ${size}px serif`
    while (size > 40 && ctx.measureText(title).width > 940) {
      size -= 4
      ctx.font = `bold ${size}px serif`
    }
    ctx.fillText(title, 512, 150)
    ctx.font = '36px sans-serif'
    ctx.fillStyle = '#e9e2d6'
    ctx.fillText('custom circuits · est. today', 512, 212)
  })
}

export function clockFaceTexture(): THREE.CanvasTexture {
  return paint(256, 256, (ctx) => {
    ctx.fillStyle = '#fbf7ee'
    ctx.beginPath()
    ctx.arc(128, 128, 124, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#243447'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 30px sans-serif'
    for (let i = 1; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 2
      ctx.fillText(String(i), 128 + Math.sin(a) * 96, 128 - Math.cos(a) * 96)
    }
  })
}

export function resistorChartTexture(): THREE.CanvasTexture {
  return paint(512, 720, (ctx) => {
    ctx.fillStyle = '#fbf7ee'
    ctx.fillRect(0, 0, 512, 720)
    ctx.fillStyle = '#243447'
    ctx.font = 'bold 40px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('RESISTOR CODES', 256, 64)
    const rows: Array<[string, string, string]> = [
      ['#1a1a1a', 'Black', '0'],
      ['#6b3a1e', 'Brown', '1'],
      ['#c0392b', 'Red', '2'],
      ['#e67e22', 'Orange', '3'],
      ['#f1c40f', 'Yellow', '4'],
      ['#27ae60', 'Green', '5'],
      ['#2e86de', 'Blue', '6'],
      ['#8e44ad', 'Violet', '7'],
      ['#7f8c8d', 'Grey', '8'],
      ['#f4f4f4', 'White', '9'],
    ]
    ctx.textAlign = 'left'
    rows.forEach(([c, name, d], i) => {
      const y = 100 + i * 46
      ctx.fillStyle = c
      ctx.fillRect(40, y, 90, 34)
      ctx.strokeStyle = '#243447'
      ctx.lineWidth = 2
      ctx.strokeRect(40, y, 90, 34)
      ctx.fillStyle = '#243447'
      ctx.font = 'bold 28px sans-serif'
      ctx.fillText(`${d}  ${name}`, 150, y + 27)
    })
    ctx.font = '24px sans-serif'
    ctx.fillText('digit · digit · × 10ⁿ · gold', 40, 600)
    ctx.font = 'bold 26px sans-serif'
    ctx.fillText('red-red-brown = 22×10 = 220Ω', 40, 646)
    ctx.fillText('brown-black-red = 10×100 = 1kΩ', 40, 688)
  })
}

export function ohmsLawTexture(): THREE.CanvasTexture {
  return paint(512, 720, (ctx) => {
    ctx.fillStyle = '#fff2d6'
    ctx.fillRect(0, 0, 512, 720)
    ctx.fillStyle = '#e8573a'
    ctx.beginPath()
    ctx.moveTo(256, 60)
    ctx.lineTo(440, 330)
    ctx.lineTo(72, 330)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = '#fff2d6'
    ctx.lineWidth = 8
    ctx.beginPath()
    ctx.moveTo(140, 230)
    ctx.lineTo(372, 230)
    ctx.moveTo(256, 230)
    ctx.lineTo(256, 330)
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.font = 'bold 72px sans-serif'
    ctx.fillText('V', 256, 200)
    ctx.fillText('I', 200, 305)
    ctx.fillText('R', 320, 305)
    ctx.fillStyle = '#243447'
    ctx.font = 'bold 34px sans-serif'
    ctx.fillText('OHM’S LAW', 256, 395)
    ctx.font = '26px sans-serif'
    ctx.textAlign = 'left'
    const lines = [
      'LED current ≈',
      '  (battery V − LED V) ÷ R',
      '',
      'Red 1.8V · Yellow 2.0V',
      'Green 2.1V · Blue 2.9V',
      'White 3.0V',
      '',
      '2 mA glows · 30 mA burns',
    ]
    lines.forEach((l, i) => ctx.fillText(l, 48, 450 + i * 34))
  })
}

/** Little product labels for the stock boxes on the shelves. */

// ── Street ──────────────────────────────────────────────────────

/** Brick, one tile = 0.9 m square (4 bricks × 12 courses). Mostly neutral: tinted per building. */
export function brickTexture(): THREE.CanvasTexture {
  const r = rng(21)
  const S = 512
  const t = paint(S, S, (ctx) => {
    ctx.fillStyle = '#d9d2c6'
    ctx.fillRect(0, 0, S, S)
    const rows = 12
    const cols = 4
    const bh = S / rows
    const bw = S / cols
    for (let y = 0; y < rows; y++) {
      const off = (y % 2) * bw * 0.5
      for (let x = -1; x < cols; x++) {
        const l = 52 + r() * 22
        ctx.fillStyle = `hsl(${12 + r() * 10},${30 + r() * 18}%,${l}%)`
        ctx.fillRect(x * bw + off + 3, y * bh + 3, bw - 6, bh - 6)
        for (let k = 0; k < 18; k++) {
          ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)'
          ctx.fillRect(x * bw + off + 3 + r() * (bw - 10), y * bh + 3 + r() * (bh - 10), 3 + r() * 6, 2 + r() * 3)
        }
      }
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Render with subtle blotches, one tile = 2 m. */
export function stuccoTexture(): THREE.CanvasTexture {
  const r = rng(23)
  const t = paint(256, 256, (ctx) => {
    ctx.fillStyle = '#e9e4da'
    ctx.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 120; i++) {
      const x = r() * 256
      const y = r() * 256
      const rad = 10 + r() * 30
      for (const [dx, dy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
        const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad)
        const a = 0.03 + r() * 0.03
        g.addColorStop(0, r() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(120,100,80,${a})`)
        g.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = g
        ctx.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2)
      }
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Paving slabs, one tile = 2.4 m (4 × 4 slabs). */
export function pavingTexture(): THREE.CanvasTexture {
  const r = rng(31)
  const S = 512
  const t = paint(S, S, (ctx) => {
    ctx.fillStyle = '#8f8b84'
    ctx.fillRect(0, 0, S, S)
    const n = 4
    const s = S / n
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const l = 70 + r() * 8
        ctx.fillStyle = `hsl(${35 + r() * 10},${6 + r() * 5}%,${l}%)`
        ctx.fillRect(x * s + 2, y * s + 2, s - 4, s - 4)
        for (let k = 0; k < 60; k++) {
          ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)'
          ctx.fillRect(x * s + 2 + r() * (s - 6), y * s + 2 + r() * (s - 6), 2, 2)
        }
      }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Asphalt, one tile = 4 m. */
export function asphaltTexture(): THREE.CanvasTexture {
  const r = rng(37)
  const S = 512
  const t = paint(S, S, (ctx) => {
    ctx.fillStyle = '#5d6064'
    ctx.fillRect(0, 0, S, S)
    for (let i = 0; i < 9000; i++) {
      const v = 70 + Math.floor(r() * 50)
      ctx.fillStyle = `rgba(${v},${v},${v + 3},0.35)`
      ctx.fillRect(r() * S, r() * S, 1.5, 1.5)
    }
    for (let i = 0; i < 16; i++) {
      const x = r() * S
      const y = r() * S
      const rad = 30 + r() * 60
      for (const [dx, dy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
        const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad)
        g.addColorStop(0, 'rgba(40,42,46,0.12)')
        g.addColorStop(1, 'rgba(40,42,46,0)')
        ctx.fillStyle = g
        ctx.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2)
      }
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/**
 * Upper-floor window panes: four variants side by side (u 0–¼, ¼–½, …):
 * plain reflection, net curtains, a half-drawn blind, curtains to the sides.
 */
export function windowGlassTexture(): THREE.CanvasTexture {
  const r = rng(41)
  const W = 128
  const H = 256
  return paint(W * 4, H, (ctx) => {
    for (let v = 0; v < 4; v++) {
      const x = v * W
      const g = ctx.createLinearGradient(0, 0, 0, H)
      g.addColorStop(0, '#a9bfd2')
      g.addColorStop(0.35, '#6b7f92')
      g.addColorStop(1, '#2d3742')
      ctx.fillStyle = g
      ctx.fillRect(x, 0, W, H)
      if (v === 1) {
        ctx.fillStyle = 'rgba(240,236,226,0.72)'
        ctx.fillRect(x, H * 0.45, W, H * 0.55)
        for (let k = 0; k < W; k += 6) {
          ctx.fillStyle = 'rgba(255,255,255,0.18)'
          ctx.fillRect(x + k, H * 0.45, 2, H * 0.55)
        }
      } else if (v === 2) {
        ctx.fillStyle = '#e8dcc2'
        ctx.fillRect(x, 0, W, H * 0.4)
        ctx.fillStyle = 'rgba(0,0,0,0.12)'
        ctx.fillRect(x, H * 0.4 - 4, W, 4)
      } else if (v === 3) {
        const c = ['#c4675a', '#5e7fa6', '#d8b45f'][Math.floor(r() * 3)]
        ctx.fillStyle = c
        ctx.fillRect(x, 0, W * 0.22, H)
        ctx.fillRect(x + W * 0.78, 0, W * 0.22, H)
        ctx.fillStyle = 'rgba(0,0,0,0.15)'
        for (const fx of [0.05, 0.13, 0.83, 0.92]) ctx.fillRect(x + W * fx, 0, 3, H)
      }
      // Diagonal sky glint across every variant.
      ctx.save()
      ctx.beginPath()
      ctx.rect(x, 0, W, H)
      ctx.clip()
      ctx.fillStyle = 'rgba(255,255,255,0.16)'
      ctx.beginPath()
      ctx.moveTo(x + W * 0.15, 0)
      ctx.lineTo(x + W * 0.55, 0)
      ctx.lineTo(x + W * 0.05, H * 0.75)
      ctx.lineTo(x - W * 0.35, H * 0.75)
      ctx.fill()
      ctx.restore()
    }
  })
}

/**
 * A shop window: a warm interior and a glint on the glass. `kind`:
 * 0 shelves of stock, 1 bakery counter, 2 florist, 3 café.
 */
export function shopGlassTexture(kind: number): THREE.CanvasTexture {
  const r = rng(100 + kind)
  const W = 512
  const H = 256
  return paint(W, H, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, H)
    const warm = kind === 2 ? ['#3f463a', '#5e6a52', '#323a2e'] : ['#4a3f36', '#6b5847', '#3a312b']
    g.addColorStop(0, warm[0])
    g.addColorStop(0.5, warm[1])
    g.addColorStop(1, warm[2])
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    // Ceiling lights inside
    for (let x = 40; x < W; x += 110) {
      const lg = ctx.createRadialGradient(x, 10, 0, x, 10, 70)
      lg.addColorStop(0, 'rgba(255,226,170,0.6)')
      lg.addColorStop(1, 'rgba(255,226,170,0)')
      ctx.fillStyle = lg
      ctx.fillRect(x - 70, 0, 140, 90)
    }
    const palette = ['#e07a5f', '#f2c14e', '#81b29a', '#3d5a80', '#f4f1de', '#c97b84', '#9c6644']
    if (kind === 0) {
      for (const sy of [0.36, 0.56, 0.76]) {
        ctx.fillStyle = 'rgba(30,22,16,0.7)'
        ctx.fillRect(0, H * sy, W, 5)
        let x = 6
        while (x < W - 10) {
          const w = 8 + r() * 22
          const h = 14 + r() * 30
          ctx.fillStyle = palette[Math.floor(r() * palette.length)]
          ctx.globalAlpha = 0.75
          ctx.fillRect(x, H * sy - h, w, h)
          ctx.globalAlpha = 1
          x += w + 2 + r() * 10
        }
      }
      ctx.fillStyle = 'rgba(40,30,22,0.85)'
      ctx.fillRect(W * 0.2, H * 0.86, W * 0.6, H * 0.14)
    } else if (kind === 1) {
      // Bread on tiered shelves, a glass counter of cakes.
      for (const sy of [0.3, 0.48]) {
        ctx.fillStyle = 'rgba(60,40,24,0.8)'
        ctx.fillRect(0, H * sy, W, 6)
        for (let x = 14; x < W - 20; x += 26 + r() * 10) {
          ctx.fillStyle = ['#c98a4b', '#b5733a', '#dca563', '#a8652f'][Math.floor(r() * 4)]
          ctx.beginPath()
          ctx.ellipse(x, H * sy - 9, 12 + r() * 4, 8 + r() * 3, 0, Math.PI, 0)
          ctx.fill()
        }
      }
      ctx.fillStyle = 'rgba(235,225,205,0.85)'
      ctx.fillRect(0, H * 0.66, W, H * 0.34)
      ctx.fillStyle = 'rgba(200,215,225,0.35)'
      ctx.fillRect(0, H * 0.6, W, H * 0.08)
      for (let x = 20; x < W - 20; x += 40) {
        ctx.fillStyle = ['#f4d6d0', '#e9b44c', '#f7efe2', '#c97b84'][Math.floor(r() * 4)]
        ctx.fillRect(x, H * 0.7, 28, 16)
        ctx.fillStyle = 'rgba(255,255,255,0.6)'
        ctx.fillRect(x, H * 0.7, 28, 4)
      }
    } else if (kind === 2) {
      // Buckets of flowers and leafy plants.
      for (let i = 0; i < 26; i++) {
        const x = r() * W
        const y = H * (0.45 + r() * 0.4)
        const rad = 16 + r() * 26
        ctx.fillStyle = ['#4f7f45', '#3f6b3a', '#6e9a52'][Math.floor(r() * 3)]
        ctx.beginPath()
        ctx.arc(x, y, rad, 0, Math.PI * 2)
        ctx.fill()
        for (let k = 0; k < 6; k++) {
          ctx.fillStyle = ['#f2c14e', '#e5484d', '#f4f1ea', '#c97b84', '#b48ad6'][Math.floor(r() * 5)]
          ctx.beginPath()
          ctx.arc(x + (r() - 0.5) * rad * 1.4, y + (r() - 0.6) * rad, 3 + r() * 4, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      for (let x = 30; x < W; x += 90) {
        ctx.fillStyle = 'rgba(150,160,170,0.9)'
        ctx.fillRect(x, H * 0.82, 44, H * 0.18)
      }
    } else {
      // Café: pendant lamps, a counter at the back, tables and chairs.
      ctx.fillStyle = 'rgba(40,28,20,0.7)'
      ctx.fillRect(0, H * 0.52, W, H * 0.2)
      for (let x = 60; x < W; x += 140) {
        ctx.fillStyle = 'rgba(20,16,12,0.8)'
        ctx.fillRect(x, 0, 2, 50)
        ctx.fillStyle = '#e9b44c'
        ctx.beginPath()
        ctx.moveTo(x - 16, 64)
        ctx.lineTo(x + 18, 64)
        ctx.lineTo(x + 1, 46)
        ctx.fill()
        const lg = ctx.createRadialGradient(x, 70, 0, x, 70, 40)
        lg.addColorStop(0, 'rgba(255,220,150,0.7)')
        lg.addColorStop(1, 'rgba(255,220,150,0)')
        ctx.fillStyle = lg
        ctx.fillRect(x - 40, 60, 80, 60)
      }
      for (let x = 50; x < W; x += 130) {
        ctx.fillStyle = 'rgba(30,22,16,0.85)'
        ctx.fillRect(x - 30, H * 0.74, 60, 6)
        ctx.fillRect(x - 2, H * 0.74, 4, H * 0.22)
        ctx.fillStyle = '#f4f1ea'
        ctx.fillRect(x - 8, H * 0.7, 9, 10)
        for (const s of [-1, 1]) {
          ctx.fillStyle = 'rgba(30,22,16,0.8)'
          ctx.fillRect(x + s * 44 - 10, H * 0.8, 20, 4)
          ctx.fillRect(x + s * 44 + s * 8, H * 0.66, 3, H * 0.3)
        }
      }
    }
  // Reflection
    const rg = ctx.createLinearGradient(0, 0, 0, H)
    rg.addColorStop(0, 'rgba(190,210,228,0.35)')
    rg.addColorStop(0.4, 'rgba(190,210,228,0.08)')
    rg.addColorStop(1, 'rgba(190,210,228,0.02)')
    ctx.fillStyle = rg
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(255,255,255,0.12)'
    for (const sx of [0.1, 0.55]) {
      ctx.beginPath()
      ctx.moveTo(W * sx, 0)
      ctx.lineTo(W * (sx + 0.12), 0)
      ctx.lineTo(W * (sx - 0.05), H)
      ctx.lineTo(W * (sx - 0.17), H)
      ctx.fill()
    }
  })
}

/** Awning canvas: alternating stripes, one tile = one stripe pair across. */
export function awningTexture(a: string, b: string): THREE.CanvasTexture {
  const t = paint(64, 64, (ctx) => {
    ctx.fillStyle = a
    ctx.fillRect(0, 0, 64, 64)
    ctx.fillStyle = b
    ctx.fillRect(32, 0, 32, 64)
    const g = ctx.createLinearGradient(0, 0, 0, 64)
    g.addColorStop(0, 'rgba(0,0,0,0.12)')
    g.addColorStop(1, 'rgba(255,255,255,0.05)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 64, 64)
  })
  t.wrapS = THREE.RepeatWrapping
  return t
}

/** Painted fascia board with a shop name. */
export function shopNameTexture(name: string, bg: string, fg: string): THREE.CanvasTexture {
  return paint(1024, 160, (ctx) => {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, 1024, 160)
    ctx.strokeStyle = fg
    ctx.globalAlpha = 0.5
    ctx.lineWidth = 4
    ctx.strokeRect(14, 14, 996, 132)
    ctx.globalAlpha = 1
    ctx.fillStyle = fg
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 84px Georgia, "Times New Roman", serif'
    ctx.fillText(name, 512, 84)
  })
}

/** Two-sided "OPEN" sign that hangs inside the shop door. */
export function openSignTexture(): THREE.CanvasTexture {
  return paint(256, 112, (ctx) => {
    ctx.fillStyle = '#e5484d'
    ctx.beginPath()
    ctx.roundRect(0, 0, 256, 112, 18)
    ctx.fill()
    ctx.strokeStyle = '#fff3e6'
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.roundRect(10, 10, 236, 92, 12)
    ctx.stroke()
    ctx.fillStyle = '#fff3e6'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 60px sans-serif'
    ctx.fillText('OPEN', 128, 60)
  })
}

/** Multimeter LCD reading. */
export function lcdTexture(): THREE.CanvasTexture {
  return paint(256, 128, (ctx) => {
    ctx.fillStyle = '#b8cba0'
    ctx.fillRect(0, 0, 256, 128)
    ctx.fillStyle = '#1f2a1c'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 76px "Courier New", monospace'
    ctx.fillText('3.02', 220, 66)
    ctx.font = 'bold 22px sans-serif'
    ctx.fillText('V DC', 236, 112)
  })
}

/** The soldering station's readout: tip temperature in orange on black. */
export function solderLcdTexture(): THREE.CanvasTexture {
  return paint(256, 128, (ctx) => {
    ctx.fillStyle = '#120d0b'
    ctx.fillRect(0, 0, 256, 128)
    ctx.fillStyle = '#ff7a2e'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 80px "Courier New", monospace'
    ctx.fillText('350', 196, 68)
    ctx.font = 'bold 34px sans-serif'
    ctx.fillText('°C', 248, 52)
  })
}
