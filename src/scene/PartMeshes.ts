import * as THREE from 'three'
import type { ComponentId } from '../game/Components.ts'
import { CELL, PAD_HEIGHT } from './Scale.ts'

/**
 * Procedural part models. All geometry and materials are cached and shared
 * between instances, so placing / removing parts never leaks GPU memory.
 *
 * Local frame: pin 0 at (−CELL/2, 0, 0), pin 1 at (+CELL/2, 0, 0); for the
 * 4-pin MCU pins sit at (±CELL/2, 0, ±CELL/2). y = 0 is the board surface.
 */

const H = CELL / 2
/** Part bodies are drawn ~1.45× real size so they read at bench distance. */
const BODY_SCALE = 1.45
const mm = (v: number) => (v / 1000) * BODY_SCALE
const raw = (v: number) => v / 1000

const geoCache = new Map<string, THREE.BufferGeometry>()
const matCache = new Map<string, THREE.Material>()
const texCache = new Map<string, THREE.Texture>()

export function cachedGeo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geoCache.get(key)
  if (!g) {
    g = make()
    geoCache.set(key, g)
  }
  return g as T
}

export function cachedMat<T extends THREE.Material>(key: string, make: () => T): T {
  let m = matCache.get(key)
  if (!m) {
    m = make()
    matCache.set(key, m)
  }
  return m as T
}

export function cachedTex(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = texCache.get(key)
  if (!t) {
    t = make()
    texCache.set(key, t)
  }
  return t
}

function canvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

// ── Shared materials ───────────────────────────────────────────

const M = {
  lead: () =>
    cachedMat('lead', () => new THREE.MeshStandardMaterial({ color: 0xd9dee4, metalness: 1, roughness: 0.28 })),
  solder: () =>
    cachedMat('solder', () => new THREE.MeshStandardMaterial({ color: 0xe8ecef, metalness: 1, roughness: 0.18 })),
  blackPlastic: () =>
    cachedMat('blackPlastic', () => new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.55 })),
  steel: () =>
    cachedMat('steel', () => new THREE.MeshStandardMaterial({ color: 0xc9cfd6, metalness: 1, roughness: 0.22 })),
  gold: () =>
    cachedMat('gold', () => new THREE.MeshStandardMaterial({ color: 0xe0b45a, metalness: 1, roughness: 0.3 })),
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat)
  m.castShadow = shadow
  m.receiveShadow = true
  return m
}

// ── Leads & joints ─────────────────────────────────────────────

const LEAD_R = mm(0.4)
const INTO_BOARD = mm(1.4)

/** Radial-part lead: from a pad up and over to a body exit point. */
function radialLeadGeo(key: string, pinX: number, pinZ: number, exitX: number, exitZ: number, exitY: number) {
  return cachedGeo(`lead-r-${key}`, () => {
    const path = new THREE.CurvePath<THREE.Vector3>()
    const up = Math.min(mm(1.6), exitY * 0.4)
    path.add(new THREE.LineCurve3(new THREE.Vector3(pinX, -INTO_BOARD, pinZ), new THREE.Vector3(pinX, up, pinZ)))
    path.add(
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(pinX, up, pinZ),
        new THREE.Vector3(pinX, exitY, pinZ),
        new THREE.Vector3(exitX, exitY, exitZ),
      ),
    )
    return new THREE.TubeGeometry(path, 20, LEAD_R, 6, false)
  })
}

/** Axial-part lead: horizontal out of the body end, bent down into the pad. */
function axialLeadGeo(key: string, bodyEnd: number, pinX: number, y: number) {
  return cachedGeo(`lead-a-${key}`, () => {
    const s = Math.sign(pinX)
    const r = Math.min(mm(1.4), (Math.abs(pinX) - Math.abs(bodyEnd)) * 0.8)
    const path = new THREE.CurvePath<THREE.Vector3>()
    path.add(new THREE.LineCurve3(new THREE.Vector3(bodyEnd, y, 0), new THREE.Vector3(pinX - s * r, y, 0)))
    path.add(
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(pinX - s * r, y, 0),
        new THREE.Vector3(pinX, y, 0),
        new THREE.Vector3(pinX, y - r, 0),
      ),
    )
    path.add(new THREE.LineCurve3(new THREE.Vector3(pinX, y - r, 0), new THREE.Vector3(pinX, -INTO_BOARD, 0)))
    return new THREE.TubeGeometry(path, 24, LEAD_R, 6, false)
  })
}

function addJoint(g: THREE.Group, x: number, z: number): void {
  const geo = cachedGeo('joint', () => {
    const pts: THREE.Vector2[] = []
    for (let i = 0; i <= 8; i++) {
      const t = i / 8
      // Concave fillet from the pad up the lead.
      pts.push(new THREE.Vector2(LEAD_R + (mm(2.1) - LEAD_R) * Math.pow(1 - t, 2.2), t * mm(1.5)))
    }
    pts.push(new THREE.Vector2(0, mm(1.5)))
    pts.unshift(new THREE.Vector2(0, 0))
    return new THREE.LatheGeometry(pts, 14)
  })
  const j = mesh(geo, M.solder(), false)
  j.position.set(x, PAD_HEIGHT, z)
  j.userData.joint = true
  g.add(j)
}

// ── Text textures ─────────────────────────────────────────────

function coinTopTex(): THREE.Texture {
  return cachedTex('coin-top', () =>
    canvasTex(256, 256, (ctx) => {
      const g = ctx.createRadialGradient(110, 100, 10, 128, 128, 128)
      g.addColorStop(0, '#ffffff')
      g.addColorStop(1, '#b8c0c9')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, 256, 256)
      ctx.fillStyle = '#5b6470'
      ctx.textAlign = 'center'
      ctx.font = 'bold 44px sans-serif'
      ctx.fillText('CR2032', 128, 118)
      ctx.font = 'bold 34px sans-serif'
      ctx.fillText('3V', 128, 162)
      ctx.font = 'bold 64px sans-serif'
      ctx.fillText('+', 64, 140)
    }),
  )
}

function capSideTex(): THREE.Texture {
  return cachedTex('cap-side', () =>
    canvasTex(512, 128, (ctx) => {
      ctx.fillStyle = '#1d3f86'
      ctx.fillRect(0, 0, 512, 128)
      // Cathode stripe centred at u = 0.25 (local +x, the − pin side).
      ctx.fillStyle = '#c9d6ea'
      ctx.fillRect(128 - 34, 0, 68, 128)
      ctx.fillStyle = '#1d3f86'
      for (let y = 18; y < 128; y += 30) ctx.fillRect(128 - 14, y, 28, 8)
      ctx.fillStyle = '#c9d6ea'
      ctx.font = 'bold 26px sans-serif'
      ctx.fillText('100µF', 300, 60)
      ctx.font = '20px sans-serif'
      ctx.fillText('16V', 320, 90)
    }),
  )
}

function capTopTex(): THREE.Texture {
  return cachedTex('cap-top', () =>
    canvasTex(128, 128, (ctx) => {
      ctx.fillStyle = '#c4ccd4'
      ctx.fillRect(0, 0, 128, 128)
      ctx.strokeStyle = '#7d8793'
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.moveTo(64, 10)
      ctx.lineTo(64, 118)
      ctx.moveTo(10, 64)
      ctx.lineTo(118, 64)
      ctx.stroke()
    }),
  )
}

function buzzerTopTex(): THREE.Texture {
  return cachedTex('buzzer-top', () =>
    canvasTex(256, 256, (ctx) => {
      ctx.fillStyle = '#20242c'
      ctx.fillRect(0, 0, 256, 256)
      ctx.fillStyle = '#f2efe6'
      ctx.beginPath()
      ctx.arc(128, 128, 92, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#20242c'
      ctx.beginPath()
      ctx.arc(128, 128, 18, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#3a3f48'
      ctx.textAlign = 'center'
      ctx.font = 'bold 22px sans-serif'
      ctx.fillText('REMOVE SEAL', 128, 80)
      ctx.fillText('AFTER WASH', 128, 192)
      ctx.fillStyle = '#e74c3c'
      ctx.font = 'bold 46px sans-serif'
      ctx.fillText('+', 52, 142)
    }),
  )
}

function mcuChipTex(): THREE.Texture {
  return cachedTex('mcu-chip', () =>
    canvasTex(128, 128, (ctx) => {
      ctx.fillStyle = '#16181d'
      ctx.fillRect(0, 0, 128, 128)
      ctx.fillStyle = '#6c7280'
      ctx.beginPath()
      ctx.arc(20, 20, 7, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#9aa1ad'
      ctx.textAlign = 'center'
      ctx.font = 'bold 34px sans-serif'
      ctx.fillText('µC', 64, 72)
      ctx.font = '14px sans-serif'
      ctx.fillText('BB-8T', 64, 98)
    }),
  )
}

function mcuBoardTex(): THREE.Texture {
  return cachedTex('mcu-board', () =>
    canvasTex(256, 256, (ctx) => {
      ctx.fillStyle = '#4b2f93'
      ctx.fillRect(0, 0, 256, 256)
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'
      ctx.lineWidth = 3
      ctx.strokeRect(8, 8, 240, 240)
      ctx.fillStyle = '#ffffff'
      ctx.font = 'bold 30px sans-serif'
      ctx.textAlign = 'center'
      // Pin order: V (−x,−z) G (+x,−z) 0 (−x,+z) 1 (+x,+z); texture v is flipped.
      ctx.fillText('V', 70, 62)
      ctx.fillText('G', 186, 62)
      ctx.fillText('0', 70, 214)
      ctx.fillText('1', 186, 214)
    }),
  )
}

// ── Models ─────────────────────────────────────────────────────

function makeResistor(): THREE.Group {
  const g = new THREE.Group()
  const y = mm(2.4)
  const half = mm(4.2)
  const body = mesh(
    cachedGeo('res-body', () => {
      const pts: THREE.Vector2[] = []
      const prof = [
        [0, -half], [mm(1.1), -half], [mm(1.55), -half + mm(0.4)], [mm(1.6), -half + mm(1.4)],
        [mm(1.32), -half + mm(2.2)], [mm(1.3), 0], [mm(1.32), half - mm(2.2)],
        [mm(1.6), half - mm(1.4)], [mm(1.55), half - mm(0.4)], [mm(1.1), half], [0, half],
      ]
      for (const [r, yy] of prof) pts.push(new THREE.Vector2(r, yy))
      return new THREE.LatheGeometry(pts, 20).rotateZ(Math.PI / 2)
    }),
    cachedMat('res-body', () => new THREE.MeshStandardMaterial({ color: 0xd8c093, roughness: 0.55 })),
  )
  body.position.y = y
  g.add(body)

  const bands: Array<[number, number, number]> = [
    [0x6b3a1e, -half + mm(1.4), mm(1.64)],
    [0x1a1a1a, -mm(1.2), mm(1.36)],
    [0xc0392b, mm(0.4), mm(1.36)],
    [0xd4a94a, half - mm(1.4), mm(1.64)],
  ]
  bands.forEach(([color, x, r], i) => {
    const band = mesh(
      cachedGeo(`res-band-${i}`, () => new THREE.CylinderGeometry(r, r, mm(0.65), 20).rotateZ(Math.PI / 2)),
      cachedMat(`res-band-${color}`, () =>
        new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: color === 0xd4a94a ? 0.7 : 0 }),
      ),
      false,
    )
    band.position.set(x, y, 0)
    g.add(band)
  })

  for (const s of [-1, 1]) {
    g.add(mesh(axialLeadGeo(`res-${s}`, s * half, s * H, y), M.lead(), false))
    addJoint(g, s * H, 0)
  }
  return g
}

function makeLed(): THREE.Group {
  const g = new THREE.Group()
  const standoff = mm(3.5)
  const r = mm(2.8)
  const bodyH = mm(6)

  const flange = mesh(
    cachedGeo('led-flange', () => new THREE.CylinderGeometry(mm(3.25), mm(3.25), mm(1), 24)),
    cachedMat('led-off', () =>
      new THREE.MeshPhysicalMaterial({
        color: 0xff3b2f,
        roughness: 0.12,
        clearcoat: 1,
        transparent: true,
        opacity: 0.82,
        emissive: 0x400800,
        emissiveIntensity: 0.4,
      }),
    ),
  )
  flange.position.y = standoff + mm(0.5)
  flange.userData.ledBody = true
  g.add(flange)

  const body = mesh(
    cachedGeo('led-body', () => {
      const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0), new THREE.Vector2(r, 0), new THREE.Vector2(r, bodyH)]
      for (let i = 1; i <= 10; i++) {
        const a = (i / 10) * (Math.PI / 2)
        pts.push(new THREE.Vector2(Math.cos(a) * r, bodyH + Math.sin(a) * r))
      }
      return new THREE.LatheGeometry(pts, 24)
    }),
    flange.material,
  )
  body.position.y = standoff + mm(1)
  body.userData.ledBody = true
  g.add(body)

  // Anvil and post, visible through the epoxy.
  const inner = cachedMat('led-inner', () => new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.8, roughness: 0.4 }))
  const anvil = mesh(cachedGeo('led-anvil', () => new THREE.BoxGeometry(mm(1.6), mm(3.2), mm(0.5))), inner, false)
  anvil.position.set(mm(0.9), standoff + mm(2.6), 0)
  g.add(anvil)
  const post = mesh(cachedGeo('led-post', () => new THREE.BoxGeometry(mm(0.6), mm(4), mm(0.5))), inner, false)
  post.position.set(-mm(0.9), standoff + mm(3), 0)
  g.add(post)

  for (const s of [-1, 1]) {
    g.add(mesh(radialLeadGeo(`led-${s}`, s * H, 0, s * mm(1.27), 0, standoff), M.lead(), false))
    addJoint(g, s * H, 0)
  }

  // Additive glow halo, shown when lit.
  const glow = new THREE.Sprite(
    cachedMat('led-glow', () =>
      new THREE.SpriteMaterial({
        map: glowTexture(),
        color: 0xff5a3c,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  )
  glow.scale.setScalar(raw(24))
  glow.position.y = standoff + mm(6)
  glow.visible = false
  glow.userData.glow = true
  g.add(glow)

  const pool = new THREE.Mesh(
    cachedGeo('led-pool', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
    cachedMat('led-pool', () =>
      new THREE.MeshBasicMaterial({
        map: glowTexture(),
        color: 0xff4a2a,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  )
  pool.scale.setScalar(raw(36))
  pool.position.y = mm(0.6)
  pool.visible = false
  pool.userData.glow = true
  g.add(pool)
  return g
}

function makeCoinCell(): THREE.Group {
  const g = new THREE.Group()
  const holder = mesh(
    cachedGeo('bat-holder', () => {
      const shape = new THREE.Shape()
      shape.absarc(0, 0, raw(7.8), 0, Math.PI * 2, false)
      const hole = new THREE.Path()
      hole.absarc(0, 0, raw(7.1), 0, Math.PI * 2, true)
      shape.holes.push(hole)
      return new THREE.ExtrudeGeometry(shape, { depth: raw(3.2), bevelEnabled: false, curveSegments: 32 }).rotateX(
        -Math.PI / 2,
      )
    }),
    M.blackPlastic(),
  )
  holder.position.y = raw(0.2)
  g.add(holder)

  const floor = mesh(
    cachedGeo('bat-floor', () => new THREE.CylinderGeometry(raw(7.4), raw(7.4), raw(0.8), 32)),
    M.blackPlastic(),
  )
  floor.position.y = raw(0.6)
  g.add(floor)

  const coinSide = cachedMat('coin-side', () =>
    new THREE.MeshStandardMaterial({ color: 0xdfe4ea, metalness: 1, roughness: 0.2 }),
  )
  const coinTop = cachedMat('coin-top', () =>
    new THREE.MeshStandardMaterial({ map: coinTopTex(), metalness: 0.85, roughness: 0.25 }),
  )
  const coin = mesh(
    cachedGeo('bat-coin', () => new THREE.CylinderGeometry(raw(6.9), raw(6.9), raw(2.6), 40)),
    [coinSide, coinTop, coinSide],
  )
  coin.position.y = raw(2.3)
  g.add(coin)

  // Spring clip over the top, toward the + pin.
  const clip = mesh(cachedGeo('bat-clip', () => new THREE.BoxGeometry(raw(8), raw(0.4), raw(4))), M.steel())
  clip.position.set(-raw(4.5), raw(3.8), 0)
  g.add(clip)

  for (const s of [-1, 1]) {
    g.add(mesh(radialLeadGeo(`bat-${s}`, s * H, 0, s * raw(7.6), 0, raw(1.2)), M.steel(), false))
    addJoint(g, s * H, 0)
  }
  return g
}

function makeCapacitor(): THREE.Group {
  const g = new THREE.Group()
  const standoff = mm(1.2)
  const r = mm(3)
  const h = mm(9)
  const can = mesh(
    cachedGeo('cap-can', () => new THREE.CylinderGeometry(r, r, h, 32)),
    [
      cachedMat('cap-side', () => new THREE.MeshStandardMaterial({ map: capSideTex(), roughness: 0.35 })),
      cachedMat('cap-top', () => new THREE.MeshStandardMaterial({ map: capTopTex(), metalness: 0.8, roughness: 0.3 })),
      M.blackPlastic(),
    ],
  )
  can.position.y = standoff + h / 2
  g.add(can)
  for (const s of [-1, 1]) {
    g.add(mesh(radialLeadGeo(`cap-${s}`, s * H, 0, s * mm(1.25), 0, standoff), M.lead(), false))
    addJoint(g, s * H, 0)
  }
  return g
}

function makeSwitch(): THREE.Group {
  const g = new THREE.Group()
  const body = mesh(cachedGeo('sw-body', () => new THREE.BoxGeometry(mm(9), mm(3.4), mm(9))), M.blackPlastic())
  body.position.y = mm(0.4) + mm(1.7)
  g.add(body)
  const plate = mesh(cachedGeo('sw-plate', () => new THREE.BoxGeometry(mm(9.2), mm(0.4), mm(9.2))), M.steel())
  plate.position.y = mm(3.9)
  g.add(plate)
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const dot = mesh(cachedGeo('sw-dot', () => new THREE.CylinderGeometry(mm(0.6), mm(0.6), mm(0.2), 10)), M.blackPlastic(), false)
    dot.position.set(x * mm(3.3), mm(4.15), z * mm(3.3))
    g.add(dot)
  }
  const button = mesh(
    cachedGeo('sw-button', () => new THREE.CylinderGeometry(mm(2.6), mm(2.8), mm(2.2), 24)),
    cachedMat('sw-button', () => new THREE.MeshStandardMaterial({ color: 0xd64033, roughness: 0.4 })),
  )
  button.position.y = mm(5.2)
  button.userData.button = true
  g.add(button)
  for (const s of [-1, 1]) {
    g.add(mesh(radialLeadGeo(`sw-${s}`, s * H, 0, s * mm(4.2), 0, mm(1)), M.steel(), false))
    addJoint(g, s * H, 0)
  }
  return g
}

function makeBuzzer(): THREE.Group {
  const g = new THREE.Group()
  const h = mm(8)
  const body = mesh(
    cachedGeo('bz-body', () => new THREE.CylinderGeometry(mm(5.1), mm(5.1), h, 40)),
    [
      cachedMat('bz-side', () => new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.6 })),
      cachedMat('bz-top', () => new THREE.MeshStandardMaterial({ map: buzzerTopTex(), roughness: 0.6 })),
      M.blackPlastic(),
    ],
  )
  body.position.y = mm(0.6) + h / 2
  body.userData.vibrate = true
  g.add(body)
  for (const s of [-1, 1]) {
    g.add(mesh(radialLeadGeo(`bz-${s}`, s * H, 0, s * mm(3.4), 0, mm(0.8)), M.lead(), false))
    addJoint(g, s * H, 0)
  }
  return g
}

function makeMcu(): THREE.Group {
  const g = new THREE.Group()
  const carrierY = mm(4.2)
  const carrier = mesh(
    cachedGeo('mcu-carrier', () => new THREE.BoxGeometry(CELL + mm(6), mm(1.2), CELL + mm(6))),
    [
      cachedMat('mcu-edge', () => new THREE.MeshStandardMaterial({ color: 0x3d2479, roughness: 0.5 })),
      cachedMat('mcu-edge', () => new THREE.MeshStandardMaterial({ color: 0x3d2479, roughness: 0.5 })),
      cachedMat('mcu-board', () => new THREE.MeshStandardMaterial({ map: mcuBoardTex(), roughness: 0.45 })),
      cachedMat('mcu-edge', () => new THREE.MeshStandardMaterial({ color: 0x3d2479, roughness: 0.5 })),
      cachedMat('mcu-edge', () => new THREE.MeshStandardMaterial({ color: 0x3d2479, roughness: 0.5 })),
      cachedMat('mcu-edge', () => new THREE.MeshStandardMaterial({ color: 0x3d2479, roughness: 0.5 })),
    ],
  )
  carrier.position.y = carrierY
  g.add(carrier)

  const chipMat = [
    M.blackPlastic(),
    M.blackPlastic(),
    cachedMat('mcu-chip', () => new THREE.MeshStandardMaterial({ map: mcuChipTex(), roughness: 0.5 })),
    M.blackPlastic(),
    M.blackPlastic(),
    M.blackPlastic(),
  ]
  const chip = mesh(cachedGeo('mcu-chip', () => new THREE.BoxGeometry(mm(9), mm(1.4), mm(9))), chipMat)
  chip.position.y = carrierY + mm(1.3)
  g.add(chip)

  const legGeo = cachedGeo('mcu-leg', () => new THREE.BoxGeometry(mm(1.4), mm(0.35), mm(0.5)))
  for (let i = 0; i < 6; i++) {
    const t = -mm(3.4) + i * mm(1.36)
    for (const s of [-1, 1]) {
      const a = mesh(legGeo, M.steel(), false)
      a.position.set(s * mm(5), carrierY + mm(0.75), t)
      g.add(a)
      const b = mesh(legGeo, M.steel(), false)
      b.rotation.y = Math.PI / 2
      b.position.set(t, carrierY + mm(0.75), s * mm(5))
      g.add(b)
    }
  }

  const status = mesh(
    cachedGeo('mcu-status', () => new THREE.BoxGeometry(mm(1.6), mm(0.6), mm(0.9))),
    cachedMat('mcu-status-off', () => new THREE.MeshStandardMaterial({ color: 0x1f5137, roughness: 0.4 })),
    false,
  )
  status.position.set(0, carrierY + mm(0.9), mm(6.2))
  status.userData.statusLed = true
  g.add(status)

  // Header posts at each pin.
  const spacer = cachedGeo('mcu-spacer', () => new THREE.BoxGeometry(mm(2.6), mm(2.6), mm(2.6)))
  const pinGeo = cachedGeo('mcu-pin', () => new THREE.CylinderGeometry(mm(0.45), mm(0.45), carrierY + mm(2.2) + INTO_BOARD, 8))
  for (const [x, z] of [[-H, -H], [H, -H], [-H, H], [H, H]]) {
    const sp = mesh(spacer, M.blackPlastic())
    sp.position.set(x, mm(1.5), z)
    g.add(sp)
    const pin = mesh(pinGeo, M.gold(), false)
    pin.position.set(x, (carrierY + mm(2.2) - INTO_BOARD) / 2, z)
    g.add(pin)
    addJoint(g, x, z)
  }
  return g
}

export function createPartMesh(type: ComponentId): THREE.Group {
  let g: THREE.Group
  switch (type) {
    case 'battery':
      g = makeCoinCell()
      break
    case 'resistor':
      g = makeResistor()
      break
    case 'led':
      g = makeLed()
      break
    case 'capacitor':
      g = makeCapacitor()
      break
    case 'switch':
      g = makeSwitch()
      break
    case 'buzzer':
      g = makeBuzzer()
      break
    case 'microcontroller':
      g = makeMcu()
      break
  }
  g.userData.kind = 'part'
  g.userData.type = type
  return g
}

export interface PartVisualState {
  working: boolean
  fault: boolean
}

/** Swap shared materials / toggle helpers to show a part's live state. */
export function applyPartState(g: THREE.Object3D, st: PartVisualState): void {
  g.userData.working = st.working
  g.traverse((o) => {
    if (o.userData.glow) o.visible = st.working
    if (o.userData.ledBody && o instanceof THREE.Mesh) {
      o.material = st.working
        ? cachedMat('led-on', () =>
            new THREE.MeshPhysicalMaterial({
              color: 0xff6a4a,
              roughness: 0.1,
              clearcoat: 1,
              transparent: true,
              opacity: 0.9,
              emissive: 0xff2a10,
              emissiveIntensity: 2.6,
              toneMapped: false,
            }),
          )
        : cachedMat('led-off', () => new THREE.MeshStandardMaterial())
    }
    if (o.userData.statusLed && o instanceof THREE.Mesh) {
      o.material = st.working
        ? cachedMat('mcu-status-on', () =>
            new THREE.MeshBasicMaterial({ color: 0x6dff9e, toneMapped: false }),
          )
        : cachedMat('mcu-status-off', () => new THREE.MeshStandardMaterial())
    }
  })
}

/** Per-frame flourishes: buzzer hum, LED flicker-in, spawn pop. */
export function tickPart(g: THREE.Object3D, dt: number, clock: number): void {
  const spawn = g.userData.spawn as number | undefined
  if (spawn !== undefined && spawn < 1) {
    const t = Math.min(1, spawn + dt * 5)
    g.userData.spawn = t
    const back = 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2)
    g.scale.setScalar(Math.max(0.01, back))
    g.position.y = (g.userData.baseY ?? 0) + (1 - t) * 0.008
  }
  if (g.userData.type === 'buzzer') {
    const on = !!g.userData.working
    g.traverse((o) => {
      if (o.userData.vibrate) {
        o.position.x = on ? Math.sin(clock * 90) * 0.00012 : 0
      }
    })
  }
}

/** Translucent ghost for placement previews (one cached per type + validity). */
export function createGhostMesh(type: ComponentId): THREE.Group {
  const g = createPartMesh(type)
  const remove: THREE.Object3D[] = []
  g.traverse((o) => {
    if (o.userData.glow || o.userData.joint) remove.push(o)
    if (o instanceof THREE.Mesh) {
      o.castShadow = false
      o.receiveShadow = false
      o.material = ghostMaterial(true)
    }
  })
  for (const o of remove) o.removeFromParent()
  return g
}

export function ghostMaterial(valid: boolean): THREE.Material {
  return cachedMat(valid ? 'ghost-ok' : 'ghost-bad', () =>
    new THREE.MeshStandardMaterial({
      color: valid ? 0x7fe0a8 : 0xff6b6b,
      emissive: valid ? 0x1d6b45 : 0x7a1a1a,
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      roughness: 0.4,
    }),
  )
}

export function setGhostValid(g: THREE.Object3D, valid: boolean): void {
  const m = ghostMaterial(valid)
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.material = m
  })
}

export function glowTexture(): THREE.Texture {
  return cachedTex('glow', () =>
    canvasTex(128, 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
      g.addColorStop(0, 'rgba(255,255,255,1)')
      g.addColorStop(0.25, 'rgba(255,255,255,0.55)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, 128, 128)
    }),
  )
}

/** Small text label sprite (cached texture per text+colour). */
export function textSprite(text: string, color = '#ffffff', bg = 'rgba(20,24,32,0.78)'): THREE.Sprite {
  const mat = cachedMat(`label-${text}-${color}-${bg}`, () => {
    const tex = canvasTex(128, 128, (ctx) => {
      ctx.fillStyle = bg
      ctx.beginPath()
      ctx.arc(64, 64, 56, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = color
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = `bold ${text.length > 1 ? 58 : 76}px sans-serif`
      ctx.fillText(text, 64, 68)
    })
    return new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })
  })
  const s = new THREE.Sprite(mat)
  s.renderOrder = 10
  return s
}

/** Bin display parts for the desk organizer. */
export function createBinPartMesh(type: ComponentId): THREE.Object3D {
  const g = createPartMesh(type)
  g.traverse((o) => {
    if (o.userData.joint) o.visible = false
  })
  return g
}
