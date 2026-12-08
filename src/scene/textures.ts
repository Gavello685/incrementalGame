import * as THREE from 'three'

export function makeWoodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 1024
  const ctx = c.getContext('2d')!

  const grad = ctx.createLinearGradient(0, 0, 1024, 0)
  grad.addColorStop(0, '#c9a574')
  grad.addColorStop(0.5, '#ddb888')
  grad.addColorStop(1, '#c09460')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 1024, 1024)

  for (let i = 0; i < 70; i++) {
    const y = (i / 70) * 1024
    ctx.strokeStyle = `rgba(96, 58, 24, ${0.06 + (i % 5) * 0.025})`
    ctx.lineWidth = 1.5 + (i % 5)
    ctx.beginPath()
    ctx.moveTo(0, y)
    for (let x = 0; x <= 1024; x += 12) {
      ctx.lineTo(x, y + Math.sin(x * 0.035 + i * 0.6) * 5 + Math.sin(x * 0.01) * 8)
    }
    ctx.stroke()
  }

  // Knots
  for (const [kx, ky, r] of [
    [220, 300, 28],
    [780, 640, 22],
    [480, 820, 18],
  ] as const) {
    const g = ctx.createRadialGradient(kx, ky, 2, kx, ky, r)
    g.addColorStop(0, 'rgba(120, 72, 30, 0.35)')
    g.addColorStop(1, 'rgba(120, 72, 30, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(kx, ky, r, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(2.2, 1.6)
  tex.anisotropy = 8
  return tex
}

export function makePcbTexture(width: number, height: number): THREE.CanvasTexture {
  const px = 96
  const c = document.createElement('canvas')
  c.width = width * px
  c.height = height * px
  const ctx = c.getContext('2d')!

  ctx.fillStyle = '#178a52'
  ctx.fillRect(0, 0, c.width, c.height)

  // Fiberglass flecks
  for (let i = 0; i < 2200; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.03)'
    ctx.fillRect(Math.random() * c.width, Math.random() * c.height, 2, 2)
  }

  // Copper pour hint around edges
  ctx.strokeStyle = 'rgba(196, 140, 60, 0.18)'
  ctx.lineWidth = 10
  ctx.strokeRect(12, 12, c.width - 24, c.height - 24)

  ctx.strokeStyle = 'rgba(236, 245, 232, 0.28)'
  ctx.lineWidth = 1.5
  for (let x = 0; x <= width; x++) {
    ctx.beginPath()
    ctx.moveTo(x * px + 0.5, 18)
    ctx.lineTo(x * px + 0.5, c.height - 18)
    ctx.stroke()
  }
  for (let y = 0; y <= height; y++) {
    ctx.beginPath()
    ctx.moveTo(18, y * px + 0.5)
    ctx.lineTo(c.width - 18, y * px + 0.5)
    ctx.stroke()
  }

  ctx.fillStyle = 'rgba(245, 250, 240, 0.75)'
  ctx.font = 'bold 22px Georgia, serif'
  ctx.fillText('BLINKY BENCH', 24, 34)
  ctx.font = '14px sans-serif'
  ctx.fillText('PROTO  ·  handmade boards', 24, c.height - 20)

  // Cute silk doodle
  ctx.beginPath()
  ctx.arc(c.width - 48, 36, 10, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255, 230, 120, 0.55)'
  ctx.fill()

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

export function makePegboardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#e7d3b0'
  ctx.fillRect(0, 0, 512, 512)
  ctx.fillStyle = 'rgba(80, 55, 30, 0.32)'
  for (let y = 24; y < 512; y += 32) {
    for (let x = 24; x < 512; x += 32) {
      ctx.beginPath()
      ctx.arc(x, y, 3.6, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(4, 2.5)
  return tex
}
