import * as THREE from 'three'

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!]
}

function finish(c: HTMLCanvasElement, repeat?: [number, number]): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.repeat.set(repeat[0], repeat[1])
  }
  return tex
}

/** Deterministic noise so textures look the same every load. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function makeWoodTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 1024)
  const rand = rng(7)
  // Everything here repeats across the tile edges so the desk shows no seam.
  ctx.fillStyle = '#cda270'
  ctx.fillRect(0, 0, 1024, 1024)
  const tau = Math.PI * 2
  for (let x = 0; x < 1024; x += 4) {
    const t = Math.sin((x / 1024) * tau * 2 + 0.7) * 0.6 + Math.sin((x / 1024) * tau * 3 + 2.1) * 0.4
    ctx.fillStyle = t > 0 ? `rgba(240, 205, 160, ${t * 0.09})` : `rgba(120, 76, 36, ${-t * 0.09})`
    ctx.fillRect(x, 0, 4, 1024)
  }

  // Plank seams
  ctx.fillStyle = 'rgba(80, 48, 20, 0.25)'
  for (const y of [0, 341, 682]) ctx.fillRect(0, y, 1024, 3)

  for (let i = 0; i < 90; i++) {
    const y = rand() * 1024
    ctx.strokeStyle = `rgba(96, 58, 24, ${0.04 + rand() * 0.08})`
    ctx.lineWidth = 0.8 + rand() * 3
    ctx.beginPath()
    ctx.moveTo(0, y)
    const f = (tau * (1 + Math.floor(rand() * 5))) / 1024
    const a = 2 + rand() * 6
    for (let x = 0; x <= 1024; x += 8) {
      ctx.lineTo(x, y + Math.sin(x * f + i) * a)
    }
    ctx.stroke()
  }
  for (let i = 0; i < 3; i++) {
    const kx = rand() * 1024
    const ky = rand() * 1024
    const r = 10 + rand() * 18
    const g = ctx.createRadialGradient(kx, ky, 1, kx, ky, r)
    g.addColorStop(0, 'rgba(110, 66, 28, 0.45)')
    g.addColorStop(1, 'rgba(110, 66, 28, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(kx, ky, r * 1.8, r, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  return finish(c, [1.6, 1.2])
}

/**
 * Solder-mask top for the protoboard. `cell` and `margin` are in meters and
 * map the canvas onto the full board outline.
 */
export function makePcbTexture(
  width: number,
  height: number,
  cell: number,
  margin: number,
  brand = '',
): THREE.CanvasTexture {
  const ppm = 96 / cell
  const wM = (width - 1) * cell + 2 * margin
  const hM = (height - 1) * cell + 2 * margin
  const [c, ctx] = canvas(Math.round(wM * ppm), Math.round(hM * ppm))
  const rand = rng(width * 31 + height)
  const px = (m: number) => m * ppm
  const cx = (x: number) => px(margin + x * cell)
  const cy = (y: number) => px(margin + y * cell)

  ctx.fillStyle = '#16804d'
  ctx.fillRect(0, 0, c.width, c.height)
  const sheen = ctx.createLinearGradient(0, 0, c.width, c.height)
  sheen.addColorStop(0, 'rgba(255,255,255,0.05)')
  sheen.addColorStop(1, 'rgba(0,0,0,0.08)')
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, c.width, c.height)
  for (let i = 0; i < 3000; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.035)'
    ctx.fillRect(rand() * c.width, rand() * c.height, 2, 2)
  }

  // Silkscreen: soft square around each pad and row/column labels.
  ctx.strokeStyle = 'rgba(235, 245, 230, 0.14)'
  ctx.lineWidth = 2
  const half = px(cell) * 0.42
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      ctx.strokeRect(cx(x) - half, cy(y) - half, half * 2, half * 2)
    }
  }
  ctx.fillStyle = 'rgba(240, 248, 236, 0.82)'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `bold ${Math.round(px(cell) * 0.26)}px sans-serif`
  for (let x = 0; x < width; x++) {
    ctx.fillText(String.fromCharCode(65 + x), cx(x), px(margin) * 0.42)
  }
  for (let y = 0; y < height; y++) {
    ctx.fillText(String(y + 1), px(margin) * 0.42, cy(y))
  }
  ctx.textAlign = 'right'
  ctx.font = `bold ${Math.round(px(cell) * 0.22)}px Georgia, serif`
  const label = `${(brand || 'Unnamed workshop').toUpperCase()} · ${width}×${height}`
  let size = Math.round(px(cell) * 0.22)
  ctx.font = `bold ${size}px Georgia, serif`
  // Shrink long names to fit along the bottom margin.
  const room = c.width - px(margin) * 1.6
  while (size > 8 && ctx.measureText(label).width > room) {
    size -= 1
    ctx.font = `bold ${size}px Georgia, serif`
  }
  ctx.fillText(label, c.width - px(margin) * 0.5, c.height - px(margin) * 0.42)

  // Board outline in silk.
  ctx.strokeStyle = 'rgba(240, 248, 236, 0.4)'
  ctx.lineWidth = 3
  ctx.strokeRect(px(margin) * 0.72, px(margin) * 0.72, c.width - px(margin) * 1.44, c.height - px(margin) * 1.44)

  return finish(c)
}

export function makePegboardTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 512)
  ctx.fillStyle = '#e8d6b6'
  ctx.fillRect(0, 0, 512, 512)
  for (let y = 16; y < 512; y += 32) {
    for (let x = 16; x < 512; x += 32) {
      ctx.fillStyle = 'rgba(60, 40, 20, 0.38)'
      ctx.beginPath()
      ctx.arc(x, y, 3.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)'
      ctx.beginPath()
      ctx.arc(x + 0.8, y + 1.6, 3.8, 0, Math.PI)
      ctx.fill()
    }
  }
  return finish(c, [5, 2.6])
}

export function makeFloorTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 1024)
  const rand = rng(99)
  ctx.fillStyle = '#cfc6b8'
  ctx.fillRect(0, 0, 1024, 1024)
  // Large tiles with soft variation.
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const l = 74 + rand() * 6
      ctx.fillStyle = `hsl(35, 14%, ${l}%)`
      ctx.fillRect(x * 256 + 2, y * 256 + 2, 252, 252)
    }
  }
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.05)'
    ctx.fillRect(rand() * 1024, rand() * 1024, 2, 2)
  }
  return finish(c, [8, 8])
}

export function makeBeltTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 64)
  ctx.fillStyle = '#2a2e35'
  ctx.fillRect(0, 0, 256, 64)
  ctx.fillStyle = '#353a42'
  for (let x = 0; x < 256; x += 32) ctx.fillRect(x, 0, 12, 64)
  return finish(c, [8, 1])
}

export function makeSignTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 160)
  ctx.fillStyle = '#243447'
  ctx.beginPath()
  ctx.roundRect(0, 0, 512, 160, 28)
  ctx.fill()
  ctx.fillStyle = '#ffd56b'
  ctx.font = 'bold 54px Georgia, serif'
  ctx.textAlign = 'center'
  ctx.fillText(title, 256, 72)
  ctx.fillStyle = '#dce6f2'
  ctx.font = '600 30px sans-serif'
  ctx.fillText(subtitle, 256, 124)
  return finish(c)
}
