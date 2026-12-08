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

export function plasterTexture(): THREE.CanvasTexture {
  const r = rng(7)
  const t = paint(512, 512, (ctx) => {
    ctx.fillStyle = '#ece5d8'
    ctx.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 260; i++) {
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 30 + r() * 50)
      const a = 0.025 + r() * 0.03
      g.addColorStop(0, r() > 0.5 ? `rgba(255,252,245,${a})` : `rgba(190,175,150,${a})`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.save()
      ctx.translate(r() * 512, r() * 512)
      ctx.fillStyle = g
      ctx.fillRect(-80, -80, 160, 160)
      ctx.restore()
    }
    for (let i = 0; i < 5000; i++) {
      const v = 200 + Math.floor(r() * 40)
      ctx.fillStyle = `rgba(${v},${v - 8},${v - 20},0.18)`
      ctx.fillRect(r() * 512, r() * 512, 1.5, 1.5)
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Honey-oak planks running front to back. */
export function plankTexture(): THREE.CanvasTexture {
  const r = rng(42)
  const W = 1024
  const cols = 8
  const pw = W / cols
  const t = paint(W, W, (ctx) => {
    for (let c = 0; c < cols; c++) {
      let y = -r() * 600
      while (y < W) {
        const len = 380 + r() * 520
        const hue = 27 + r() * 7
        const light = 40 + r() * 11
        const sat = 30 + r() * 12
        const x = c * pw
        const g = ctx.createLinearGradient(x, 0, x + pw, 0)
        g.addColorStop(0, `hsl(${hue},${sat}%,${light - 3}%)`)
        g.addColorStop(0.5, `hsl(${hue},${sat}%,${light + 2}%)`)
        g.addColorStop(1, `hsl(${hue},${sat}%,${light - 4}%)`)
        ctx.fillStyle = g
        ctx.fillRect(x, y, pw, len)
        // Grain
        ctx.save()
        ctx.beginPath()
        ctx.rect(x, y, pw, len)
        ctx.clip()
        for (let k = 0; k < 22; k++) {
          const gx = x + r() * pw
          ctx.strokeStyle = `hsla(${hue - 6},${sat + 10}%,${light - 18 - r() * 10}%,${0.12 + r() * 0.18})`
          ctx.lineWidth = 0.6 + r() * 1.6
          ctx.beginPath()
          ctx.moveTo(gx, y)
          const amp = 2 + r() * 6
          const freq = 0.004 + r() * 0.01
          const ph = r() * 6
          for (let yy = y; yy <= y + len; yy += 12) ctx.lineTo(gx + Math.sin(yy * freq + ph) * amp, yy)
          ctx.stroke()
        }
        if (r() < 0.25) {
          const kx = x + 20 + r() * (pw - 40)
          const ky = y + 40 + r() * (len - 80)
          const kg = ctx.createRadialGradient(kx, ky, 0, kx, ky, 9)
          kg.addColorStop(0, 'rgba(70,40,15,0.75)')
          kg.addColorStop(1, 'rgba(70,40,15,0)')
          ctx.fillStyle = kg
          ctx.beginPath()
          ctx.ellipse(kx, ky, 7, 12, 0, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
        // End seam
        ctx.fillStyle = 'rgba(60,35,15,0.55)'
        ctx.fillRect(x, y + len - 2, pw, 2)
        y += len
      }
      // Long seam between planks
      ctx.fillStyle = 'rgba(55,32,14,0.6)'
      ctx.fillRect(c * pw, 0, 2, W)
      ctx.fillStyle = 'rgba(255,240,210,0.12)'
      ctx.fillRect(c * pw + 2, 0, 1, W)
    }
  })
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

/** The facade across the street and the sky, 24 m × 12 m; bottom edge = street level. */
export function streetBackdropTexture(): THREE.CanvasTexture {
  const r = rng(11)
  const W = 2048
  const H = 1024
  const px = W / 24 // pixels per metre
  return paint(W, H, (ctx) => {
    const sky = ctx.createLinearGradient(0, 0, 0, H)
    sky.addColorStop(0, '#6ea6dc')
    sky.addColorStop(0.55, '#bcd8ee')
    sky.addColorStop(1, '#f5e6cf')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, W, H)
    // Soft clouds
    for (let i = 0; i < 9; i++) {
      const cx = r() * W
      const cy = 60 + r() * 260
      for (let k = 0; k < 7; k++) {
        const g = ctx.createRadialGradient(cx + k * 40 - 120, cy + Math.sin(k) * 14, 0, cx + k * 40 - 120, cy + Math.sin(k) * 14, 70 + r() * 40)
        g.addColorStop(0, 'rgba(255,255,255,0.55)')
        g.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.fillStyle = g
        ctx.fillRect(cx - 300, cy - 150, 600, 300)
      }
    }
    // Hazy distant skyline
    ctx.fillStyle = 'rgba(150,170,195,0.55)'
    let x = 0
    while (x < W) {
      const w = 60 + r() * 140
      const h = 340 + r() * 260
      ctx.fillRect(x, H - h, w, h)
      x += w + r() * 20
    }
    // Buildings across the street
    const palette = ['#c7735a', '#d9a77c', '#9eb3c2', '#b5826d', '#e3cfa3', '#8fa58b', '#d98f6a']
    const ground = H
    x = -40
    let i = 0
    while (x < W) {
      const wM = 4 + r() * 3.5
      const hM = 5.2 + r() * 3.6
      const bw = wM * px
      const bh = hM * px
      const top = ground - bh
      const base = palette[i % palette.length]
      ctx.fillStyle = base
      ctx.fillRect(x, top, bw, bh)
      // Brick / render texture
      const brick = i % 2 === 0
      if (brick) {
        ctx.fillStyle = 'rgba(0,0,0,0.07)'
        for (let by = top; by < ground; by += 6) {
          ctx.fillRect(x, by, bw, 1)
          const off = ((by - top) / 6) % 2 === 0 ? 0 : 7
          for (let bx = x + off; bx < x + bw; bx += 14) ctx.fillRect(bx, by, 1, 6)
        }
      }
      // Side shading for depth
      const sg = ctx.createLinearGradient(x, 0, x + bw, 0)
      sg.addColorStop(0, 'rgba(0,0,0,0.12)')
      sg.addColorStop(0.15, 'rgba(0,0,0,0)')
      sg.addColorStop(0.9, 'rgba(255,255,255,0)')
      sg.addColorStop(1, 'rgba(255,255,255,0.08)')
      ctx.fillStyle = sg
      ctx.fillRect(x, top, bw, bh)
      // Cornice
      ctx.fillStyle = 'rgba(255,255,255,0.55)'
      ctx.fillRect(x - 4, top, bw + 8, 10)
      ctx.fillStyle = 'rgba(0,0,0,0.18)'
      ctx.fillRect(x - 4, top + 10, bw + 8, 4)
      if (r() < 0.5) {
        ctx.fillStyle = 'rgba(90,70,60,0.9)'
        ctx.fillRect(x + bw * (0.2 + r() * 0.5), top - 30, 18, 30)
      }
      // Upper windows
      const shopH = 3.4 * px
      const nCols = Math.max(2, Math.round(wM / 1.5))
      const colW = bw / nCols
      for (let fy = top + 0.9 * px; fy < ground - shopH - 1.3 * px; fy += 2.8 * px) {
        for (let c = 0; c < nCols; c++) {
          const wx = x + c * colW + colW * 0.25
          const ww = colW * 0.5
          const wh = 1.55 * px
          const glass = ctx.createLinearGradient(wx, fy, wx + ww, fy + wh)
          glass.addColorStop(0, '#3d5468')
          glass.addColorStop(0.45, '#7f9db5')
          glass.addColorStop(0.55, '#4c6479')
          glass.addColorStop(1, '#2d3f50')
          ctx.fillStyle = glass
          ctx.fillRect(wx, fy, ww, wh)
          if (r() < 0.35) {
            ctx.fillStyle = r() < 0.5 ? 'rgba(240,225,190,0.85)' : 'rgba(210,120,100,0.8)'
            ctx.fillRect(wx, fy, ww * 0.3, wh)
          }
          ctx.strokeStyle = 'rgba(250,246,238,0.85)'
          ctx.lineWidth = 3
          ctx.strokeRect(wx, fy, ww, wh)
          ctx.beginPath()
          ctx.moveTo(wx + ww / 2, fy)
          ctx.lineTo(wx + ww / 2, fy + wh)
          ctx.stroke()
          ctx.fillStyle = 'rgba(250,246,238,0.95)'
          ctx.fillRect(wx - 4, fy + wh, ww + 8, 6)
          if (r() < 0.3) {
            ctx.fillStyle = '#4f8a4b'
            for (let k = 0; k < 4; k++) {
              ctx.beginPath()
              ctx.arc(wx + 6 + k * (ww / 4), fy + wh - 2, 7, 0, Math.PI * 2)
              ctx.fill()
            }
          }
        }
      }
      // Shopfront
      const sy = ground - shopH
      ctx.fillStyle = 'rgba(40,40,45,0.9)'
      ctx.fillRect(x + 8, sy + 0.9 * px, bw - 16, shopH - 0.9 * px)
      const sw = ctx.createLinearGradient(x, sy, x + bw, ground)
      sw.addColorStop(0, '#5f7d92')
      sw.addColorStop(0.5, '#a9c2d3')
      sw.addColorStop(1, '#4a6476')
      ctx.fillStyle = sw
      ctx.fillRect(x + 18, sy + 1.2 * px, bw * 0.62, shopH - 1.5 * px)
      ctx.fillStyle = '#6b4a33'
      ctx.fillRect(x + bw * 0.7, sy + 1.2 * px, bw * 0.2, shopH - 1.2 * px)
      // Awning
      const aw = ['#e07a5f', '#2a9d8f', '#f2c14e', '#3d5a80'][i % 4]
      const stripes = Math.round(bw / 22)
      for (let s = 0; s < stripes; s++) {
        ctx.fillStyle = s % 2 ? '#fbf3e4' : aw
        ctx.beginPath()
        ctx.moveTo(x + (s * bw) / stripes, sy + 0.5 * px)
        ctx.lineTo(x + ((s + 1) * bw) / stripes, sy + 0.5 * px)
        ctx.lineTo(x + ((s + 1) * bw) / stripes + 6, sy + 1.25 * px)
        ctx.lineTo(x + (s * bw) / stripes + 6, sy + 1.25 * px)
        ctx.closePath()
        ctx.fill()
      }
      ctx.fillStyle = 'rgba(0,0,0,0.2)'
      ctx.fillRect(x, sy + 1.25 * px, bw, 8)
      x += bw
      i++
    }
    // Far pavement strip at the base
    ctx.fillStyle = '#b8b4ac'
    ctx.fillRect(0, ground - 0.35 * px, W, 0.35 * px)
  })
}

/** Ground outside: near pavement, kerb, road, far pavement. 24 m wide × 9 m deep. */
export function streetGroundTexture(): THREE.CanvasTexture {
  const r = rng(5)
  return paint(1024, 512, (ctx) => {
    const m = 512 / 9 // px per metre (depth); v = 0 is the far side
    const rows: Array<[number, number, string]> = [
      [0, 1.8, '#c4bfb5'], // far pavement
      [1.8, 2.0, '#8e8b85'], // far kerb
      [2.0, 6.8, '#55585c'], // road
      [6.8, 7.0, '#9a968f'], // near kerb
      [7.0, 9, '#cdc8bd'], // near pavement
    ]
    for (const [a, b, c] of rows) {
      ctx.fillStyle = c
      ctx.fillRect(0, a * m, 1024, (b - a) * m)
    }
    // Paving joints
    ctx.fillStyle = 'rgba(0,0,0,0.12)'
    for (const [a, b] of [[0, 1.8], [7.0, 9]]) {
      for (let y = a * m; y < b * m; y += 0.6 * m) ctx.fillRect(0, y, 1024, 1.5)
      for (let xx = 0; xx < 1024; xx += 0.6 * (1024 / 24)) ctx.fillRect(xx, a * m, 1.5, (b - a) * m)
    }
    // Lane markings
    ctx.fillStyle = '#f2efe6'
    for (let xx = 0; xx < 1024; xx += 60) ctx.fillRect(xx, 4.35 * m, 32, 5)
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)'
      ctx.fillRect(r() * 1024, r() * 512, 2, 2)
    }
  })
}

/** Street trees and a lamp post on a transparent layer (24 m × 10 m). */
export function streetTreesTexture(): THREE.CanvasTexture {
  const r = rng(21)
  const W = 2048
  const H = 860
  const px = W / 24
  return paint(W, H, (ctx) => {
    ctx.clearRect(0, 0, W, H)
    const tree = (cx: number) => {
      const base = H
      ctx.fillStyle = '#5b4030'
      ctx.beginPath()
      ctx.moveTo(cx - 10, base)
      ctx.lineTo(cx - 6, base - 2.6 * px)
      ctx.lineTo(cx + 6, base - 2.6 * px)
      ctx.lineTo(cx + 10, base)
      ctx.fill()
      const cy = base - 3.9 * px
      for (let k = 0; k < 70; k++) {
        const a = r() * Math.PI * 2
        const d = Math.sqrt(r()) * 1.6 * px
        const bx = cx + Math.cos(a) * d * 1.15
        const by = cy + Math.sin(a) * d * 0.9
        const rad = 0.35 * px + r() * 0.45 * px
        const light = 30 + r() * 22 - (Math.sin(a) * d) / px * 4
        ctx.fillStyle = `hsl(${100 + r() * 25}, ${35 + r() * 15}%, ${light}%)`
        ctx.beginPath()
        ctx.arc(bx, by, rad, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    for (const cx of [2.5, 9.5, 16.5, 22.5]) tree(cx * px + (r() - 0.5) * 30)
    // Lamp post
    const lx = 13 * px
    ctx.fillStyle = '#2b3038'
    ctx.fillRect(lx - 5, H - 4.4 * px, 10, 4.4 * px)
    ctx.fillRect(lx - 12, H - 0.4 * px, 24, 0.4 * px)
    ctx.beginPath()
    ctx.moveTo(lx - 28, H - 4.4 * px)
    ctx.lineTo(lx + 28, H - 4.4 * px)
    ctx.lineTo(lx + 16, H - 4.9 * px)
    ctx.lineTo(lx - 16, H - 4.9 * px)
    ctx.fill()
    ctx.fillStyle = '#fff3d0'
    ctx.fillRect(lx - 20, H - 4.42 * px, 40, 6)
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
    ctx.fillStyle = 'rgba(120,130,150,0.06)'
    ctx.fillRect(420, 420, 420, 90)
  })
}

export function shopSignTexture(): THREE.CanvasTexture {
  return paint(1024, 256, (ctx) => {
    ctx.fillStyle = '#243447'
    ctx.fillRect(0, 0, 1024, 256)
    ctx.strokeStyle = '#ffb347'
    ctx.lineWidth = 10
    ctx.strokeRect(14, 14, 996, 228)
    ctx.fillStyle = '#ffb347'
    ctx.textAlign = 'center'
    ctx.font = 'bold 110px serif'
    ctx.fillText('Blinky Bench', 512, 150)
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
export function boxLabelTexture(text: string): THREE.CanvasTexture {
  return paint(256, 128, (ctx) => {
    ctx.fillStyle = '#fbf7ee'
    ctx.fillRect(0, 0, 256, 128)
    ctx.strokeStyle = '#243447'
    ctx.lineWidth = 4
    ctx.strokeRect(6, 6, 244, 116)
    ctx.fillStyle = '#243447'
    ctx.textAlign = 'center'
    ctx.font = 'bold 42px sans-serif'
    ctx.fillText(text, 128, 80)
  })
}
