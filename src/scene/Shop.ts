import * as THREE from 'three'
import { makeFloorTexture, makePegboardTexture, makeWoodTexture } from './textures.ts'

/**
 * The enclosed workshop around the desk: four walls, a ceiling with light
 * panels, windows onto a painted street, a door, shelving, posters (that
 * double as cheat sheets), a packing table, a clock and a plant.
 *
 * Room extents (m): x −3.3…4.3, z −0.95…3.6, ceiling 2.9.
 */
export const ROOM = { x0: -3.3, x1: 4.3, z0: -0.95, z1: 3.6, h: 2.9 }

export interface Shop {
  root: THREE.Group
  /** Per-frame: clock hands follow the real time. */
  update(): void
}

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function plasterTexture(): THREE.CanvasTexture {
  const t = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#e9e2d6'
    ctx.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 1800; i++) {
      const v = 220 + Math.floor(Math.random() * 20)
      ctx.fillStyle = `rgba(${v},${v - 6},${v - 16},0.35)`
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2)
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(4, 2)
  return t
}

function exteriorTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 512, (ctx) => {
    const sky = ctx.createLinearGradient(0, 0, 0, 340)
    sky.addColorStop(0, '#8fc3f0')
    sky.addColorStop(1, '#e7f1fb')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, 1024, 512)
    // Clouds
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    for (const [x, y, r] of [[150, 90, 40], [200, 80, 52], [250, 95, 36], [700, 60, 34], [745, 52, 44], [790, 66, 30]]) {
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    // Buildings across the street
    const cols = ['#c9826b', '#d9b48f', '#9fb4c7', '#b98a7a', '#e0cfa8', '#a3a8b8']
    let x = -20
    let i = 0
    while (x < 1024) {
      const w = 120 + ((i * 53) % 90)
      const h = 170 + ((i * 71) % 120)
      ctx.fillStyle = cols[i % cols.length]
      ctx.fillRect(x, 360 - h, w, h + 20)
      ctx.fillStyle = 'rgba(60,80,110,0.55)'
      for (let wy = 360 - h + 20; wy < 330; wy += 42) {
        for (let wx = x + 14; wx < x + w - 24; wx += 34) ctx.fillRect(wx, wy, 18, 24)
      }
      x += w + 6
      i++
    }
    // Trees and pavement
    ctx.fillStyle = '#8d8f94'
    ctx.fillRect(0, 380, 1024, 132)
    ctx.fillStyle = '#b9bbbf'
    ctx.fillRect(0, 372, 1024, 14)
    ctx.fillStyle = '#4f8a4b'
    for (const tx of [90, 410, 760]) {
      ctx.fillStyle = '#6b4a2f'
      ctx.fillRect(tx - 6, 300, 12, 80)
      ctx.fillStyle = '#4f8a4b'
      ctx.beginPath()
      ctx.arc(tx, 290, 46, 0, Math.PI * 2)
      ctx.fill()
    }
  })
}

function resistorChartTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 720, (ctx) => {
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

function ohmsLawTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 720, (ctx) => {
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

function shopSignTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 256, (ctx) => {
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

function clockFaceTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (ctx) => {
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

export function buildShop(): Shop {
  const root = new THREE.Group()
  root.name = 'shop'
  const { x0, x1, z0, z1, h } = ROOM
  const W = x1 - x0
  const D = z1 - z0
  const cx = (x0 + x1) / 2
  const cz = (z0 + z1) / 2
  const T = 0.12

  const add = <T extends THREE.Object3D>(o: T, castShadow = false): T => {
    o.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        c.castShadow = castShadow
        c.receiveShadow = true
      }
    })
    root.add(o)
    return o
  }
  const box = (w: number, hh: number, d: number, mat: THREE.Material, x: number, y: number, z: number, cast = false) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat)
    m.position.set(x, y, z)
    return add(m, cast)
  }

  // Floor
  const floorTex = makeFloorTexture()
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.set(cx, 0, cz)
  add(floor)

  // Ceiling with beams and light panels
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0xf2eee8, roughness: 0.95 })
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilMat)
  ceiling.rotation.x = Math.PI / 2
  ceiling.position.set(cx, h, cz)
  add(ceiling)
  const beamMat = new THREE.MeshStandardMaterial({ map: makeWoodTexture(), color: 0xb08a68, roughness: 0.7 })
  for (let x = x0 + 1; x < x1; x += 1.6) box(0.14, 0.18, D, beamMat, x, h - 0.09, cz)
  const panelMat = new THREE.MeshBasicMaterial({ color: 0xfff8ea, toneMapped: false })
  const panelFrame = new THREE.MeshStandardMaterial({ color: 0xc9cfd6, roughness: 0.4, metalness: 0.5 })
  for (const [px, pz] of [[0, 0.4], [2.1, 0.2], [-2, 1.4], [0.4, 2.4], [2.6, 2.4]]) {
    box(1.0, 0.03, 0.32, panelFrame, px, h - 0.2, pz)
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.26), panelMat)
    p.rotation.x = Math.PI / 2
    p.position.set(px, h - 0.216, pz)
    add(p)
    for (const s of [-1, 1]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.18, 6), panelFrame)
      rod.position.set(px + s * 0.4, h - 0.1, pz)
      add(rod)
    }
  }

  // Walls (thick boxes so nothing peeks through at the corners)
  const plaster = new THREE.MeshStandardMaterial({ map: plasterTexture(), roughness: 0.95 })
  const wainscot = new THREE.MeshStandardMaterial({ color: 0x46607a, roughness: 0.8 })
  const trim = new THREE.MeshStandardMaterial({ color: 0xf7f3ec, roughness: 0.6 })
  const skirt = new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.7 })

  // Back wall with the pegboard behind the desk.
  box(W + 2 * T, h, T, plaster, cx, h / 2, z0 - T / 2)
  const peg = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 1.1),
    new THREE.MeshStandardMaterial({ map: makePegboardTexture(), roughness: 0.92 }),
  )
  peg.position.set(0, 1.45, z0 + 0.005)
  add(peg)
  box(2.46, 0.03, 0.02, trim, 0, 2.015, z0 + 0.01)
  box(2.46, 0.03, 0.02, trim, 0, 0.885, z0 + 0.01)

  // Left wall with the door.
  const doorZ = 2.5
  const doorW = 0.95
  const doorH = 2.1
  const leftSeg = (za: number, zb: number) =>
    box(T, h, zb - za, plaster, x0 - T / 2, h / 2, (za + zb) / 2)
  leftSeg(z0 - T, doorZ - doorW / 2)
  leftSeg(doorZ + doorW / 2, z1 + T)
  box(T, h - doorH, doorW, plaster, x0 - T / 2, doorH + (h - doorH) / 2, doorZ)
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x2a9d8f, roughness: 0.55 })
  box(0.05, doorH - 0.02, doorW - 0.06, doorMat, x0 + 0.01, doorH / 2, doorZ, true)
  const panel = new THREE.MeshStandardMaterial({ color: 0x24867a, roughness: 0.6 })
  for (const py of [0.55, 1.45]) box(0.012, 0.7, doorW - 0.3, panel, x0 + 0.04, py, doorZ)
  const knob = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xd4a94a, metalness: 1, roughness: 0.3 }),
  )
  knob.position.set(x0 + 0.07, 1.0, doorZ + doorW / 2 - 0.12)
  add(knob)
  box(0.04, 0.06, doorW + 0.1, trim, x0 + 0.02, doorH + 0.03, doorZ)
  for (const s of [-1, 1]) box(0.04, doorH, 0.05, trim, x0 + 0.02, doorH / 2, doorZ + s * (doorW / 2 + 0.025))

  // Right wall: solid, posters.
  box(T, h, D + 2 * T, plaster, x1 + T / 2, h / 2, cz)

  // Front wall with two big windows onto the street.
  const winY0 = 0.95
  const winY1 = 2.3
  const wins: Array<[number, number]> = [[-2.2, -0.6], [0.6, 2.4]]
  let cursor = x0 - T
  for (const [wa, wb] of wins) {
    box(wa - cursor, h, T, plaster, (cursor + wa) / 2, h / 2, z1 + T / 2)
    box(wb - wa, winY0, T, plaster, (wa + wb) / 2, winY0 / 2, z1 + T / 2)
    box(wb - wa, h - winY1, T, plaster, (wa + wb) / 2, winY1 + (h - winY1) / 2, z1 + T / 2)
    cursor = wb
  }
  box(x1 + T - cursor, h, T, plaster, (cursor + x1 + T) / 2, h / 2, z1 + T / 2)
  const outside = new THREE.MeshBasicMaterial({ map: exteriorTexture() })
  for (const [wa, wb] of wins) {
    const wx = (wa + wb) / 2
    const ww = wb - wa
    const view = new THREE.Mesh(new THREE.PlaneGeometry(ww + 1.4, (winY1 - winY0) + 0.9), outside)
    view.rotation.y = Math.PI
    view.position.set(wx, (winY0 + winY1) / 2, z1 + 0.9)
    add(view)
    // Frame, mullions and sill
    box(ww, 0.05, 0.16, trim, wx, winY0 - 0.025, z1 - 0.02)
    box(ww, 0.05, 0.1, trim, wx, winY1 + 0.025, z1)
    for (const s of [-1, 1]) box(0.05, winY1 - winY0, 0.1, trim, wx + s * (ww / 2 - 0.025), (winY0 + winY1) / 2, z1)
    box(0.035, winY1 - winY0, 0.05, trim, wx, (winY0 + winY1) / 2, z1 + 0.02)
    box(ww, 0.035, 0.05, trim, wx, (winY0 + winY1) / 2 + 0.15, z1 + 0.02)
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(ww, winY1 - winY0),
      new THREE.MeshPhysicalMaterial({ color: 0xdfefff, transparent: true, opacity: 0.12, roughness: 0.05 }),
    )
    glass.rotation.y = Math.PI
    glass.position.set(wx, (winY0 + winY1) / 2, z1 + 0.03)
    add(glass)
  }

  // Wainscot band and skirting round the room.
  const runs: Array<[number, number, number, number, number]> = [
    // length, x, z, rotY, offset sign
    [W, cx, z0 + 0.012, 0, 1],
    [W, cx, z1 - 0.012, 0, -1],
    [D, x0 + 0.012, cz, Math.PI / 2, 1],
    [D, x1 - 0.012, cz, Math.PI / 2, -1],
  ]
  for (const [len, x, z, ry] of runs) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.024), skirt)
    s.position.set(x, 0.05, z)
    s.rotation.y = ry
    add(s)
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.03, 0.03), trim)
    rail.position.set(x, 0.9, z)
    rail.rotation.y = ry
    add(rail)
    const band = new THREE.Mesh(new THREE.BoxGeometry(len, 0.78, 0.01), wainscot)
    band.position.set(x, 0.49, z)
    band.rotation.y = ry
    add(band)
  }

  // Shop sign above the pegboard.
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshBasicMaterial({ map: shopSignTexture() }))
  sign.position.set(0, 2.35, z0 + 0.01)
  add(sign)

  // Posters (cheat sheets) on the back wall beside the pegboard.
  const poster = (tex: THREE.Texture, x: number, y: number, z: number, ry: number) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.7), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }))
    p.position.set(x, y, z)
    p.rotation.y = ry
    add(p)
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.74, 0.015), new THREE.MeshStandardMaterial({ color: 0x2b3038 }))
    f.position.copy(p.position)
    f.rotation.y = ry
    f.translateZ(-0.009)
    add(f)
  }
  poster(resistorChartTexture(), -1.65, 1.5, z0 + 0.02, 0)
  poster(ohmsLawTexture(), 1.55, 1.5, z0 + 0.02, 0)

  // Tall shelving unit on the left wall with stock boxes.
  const wood = new THREE.MeshStandardMaterial({ map: makeWoodTexture(), roughness: 0.6 })
  const metal = new THREE.MeshStandardMaterial({ color: 0x3b4250, roughness: 0.5, metalness: 0.5 })
  const shelfX = x0 + 0.25
  const shelfZ = 0.6
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) box(0.03, 2.0, 0.03, metal, shelfX + t * 0.18, 1.0, shelfZ + s * 0.55, true)
  }
  const boxColors = [0xc9a27a, 0xb8916a, 0xd4b48c, 0x5b8def, 0xff6b4a, 0x2a9d8f]
  for (let i = 0; i < 5; i++) {
    const y = 0.12 + i * 0.44
    box(0.4, 0.025, 1.14, wood, shelfX, y, shelfZ, true)
    if (i === 4) continue
    for (let k = 0; k < 3; k++) {
      const c = boxColors[(i * 3 + k) % boxColors.length]
      const bw = 0.28
      const bh = 0.22 + ((i + k) % 3) * 0.04
      box(0.3, bh, bw, new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }), shelfX, y + 0.013 + bh / 2, shelfZ - 0.36 + k * 0.36, true)
    }
  }

  // Packing table by the front window with boxes and tape.
  const tX = 2.9
  const tZ = 3.22
  box(1.3, 0.04, 0.6, wood, tX, 0.86, tZ, true)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.04, 0.84, 0.04, metal, tX + sx * 0.6, 0.42, tZ + sz * 0.26, true)
  const cardboard = new THREE.MeshStandardMaterial({ color: 0xc19a6b, roughness: 0.9 })
  box(0.34, 0.24, 0.26, cardboard, tX - 0.35, 0.88 + 0.12, tZ, true)
  box(0.26, 0.16, 0.2, cardboard, tX + 0.05, 0.88 + 0.08, tZ - 0.06, true)
  box(0.3, 0.2, 0.24, cardboard, 4.05, 0.1, 3.3, true)
  box(0.3, 0.2, 0.24, cardboard, 4.0, 0.3, 3.32, true)
  const tape = new THREE.Mesh(
    new THREE.TorusGeometry(0.045, 0.018, 10, 24),
    new THREE.MeshStandardMaterial({ color: 0xd9c48a, roughness: 0.4 }),
  )
  tape.rotation.x = Math.PI / 2
  tape.position.set(tX + 0.4, 0.9, tZ + 0.05)
  add(tape, true)

  // Plant in the corner.
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.12, 0.32, 24),
    new THREE.MeshStandardMaterial({ color: 0xc8643c, roughness: 0.8 }),
  )
  pot.position.set(x0 + 0.35, 0.16, z1 - 0.35)
  add(pot, true)
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f8a46, roughness: 0.7, side: THREE.DoubleSide })
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8).scale(0.45, 1.6, 0.15), leafMat)
    leaf.position.set(x0 + 0.35 + Math.cos(a) * 0.08, 0.5 + (i % 3) * 0.08, z1 - 0.35 + Math.sin(a) * 0.08)
    leaf.rotation.set(Math.cos(a) * 0.5, -a, Math.sin(a) * 0.5)
    add(leaf, true)
  }

  // Wall clock over the door side (real time).
  const clock = new THREE.Group()
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.2, 40), new THREE.MeshStandardMaterial({ map: clockFaceTexture(), roughness: 0.5 }))
  clock.add(face)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.015, 10, 40), metal)
  clock.add(rim)
  const handMat = new THREE.MeshStandardMaterial({ color: 0x243447 })
  const hand = (len: number, w: number) => {
    const pivot = new THREE.Group()
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.006), handMat)
    m.position.y = len / 2 - 0.02
    pivot.add(m)
    pivot.position.z = 0.006
    clock.add(pivot)
    return pivot
  }
  const hourHand = hand(0.11, 0.014)
  const minuteHand = hand(0.16, 0.009)
  clock.position.set(x1 - 0.01, 2.1, 1.2)
  clock.rotation.y = -Math.PI / 2
  add(clock)

  // Notice board on the right wall.
  const cork = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.6, 0.9), new THREE.MeshStandardMaterial({ color: 0xb98a5a, roughness: 0.95 }))
  cork.position.set(x1 - 0.015, 1.5, 2.4)
  add(cork)
  const notes = [0xffe98a, 0xa8e6cf, 0xffb3a7, 0xbfd7ff]
  notes.forEach((c, i) => {
    const n = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }))
    n.position.set(x1 - 0.027, 1.35 + (i % 2) * 0.24, 2.1 + i * 0.18)
    n.rotation.y = -Math.PI / 2
    n.rotation.z = (i - 1.5) * 0.08
    add(n)
  })

  return {
    root,
    update() {
      const d = new Date()
      const m = d.getMinutes() + d.getSeconds() / 60
      const hr = (d.getHours() % 12) + m / 60
      minuteHand.rotation.z = -(m / 60) * Math.PI * 2
      hourHand.rotation.z = -(hr / 12) * Math.PI * 2
    },
  }
}
