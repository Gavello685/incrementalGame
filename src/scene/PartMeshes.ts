import * as THREE from 'three'
import { footprintCells } from '../game/Board.ts'
import { COMPONENT_CATALOG, type ComponentId } from '../game/Components.ts'
import { CELL, PAD_HEIGHT, PAD_RADIUS } from './Scale.ts'

/**
 * Procedural part models. All geometry and materials are cached and shared
 * between instances, so placing / removing parts never leaks GPU memory.
 *
 * Local frame: origin at the centre of the part's footprint (rotation 0), so
 * a plain 2-pin part has pin 0 at (−CELL/2, 0, 0) and pin 1 at (+CELL/2, 0, 0).
 * Pin (dx, dy) maps to x = dx·CELL, z = dy·CELL. y = 0 is the board surface.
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

// ── Footprint frame ────────────────────────────────────────────

/** Pin positions in the part's local frame (origin = footprint centre). */
function localPins(type: ComponentId): Array<{ x: number; z: number }> {
  const def = COMPONENT_CATALOG[type]
  const cells = footprintCells(type, { x: 0, y: 0 }, 0)
  let cx = 0
  let cy = 0
  for (const c of cells) {
    cx += c.x
    cy += c.y
  }
  cx /= cells.length
  cy /= cells.length
  return def.pins.map((p) => ({ x: (p.dx - cx) * CELL, z: (p.dy - cy) * CELL }))
}

// ── Polarity marks ─────────────────────────────────────────────

/** Red ring = this pin faces +. Dark ring = this pin faces −. */
function addPolarityRings(g: THREE.Group, type: ComponentId): void {
  const def = COMPONENT_CATALOG[type]
  const pins = localPins(type)
  def.pins.forEach((pin, i) => {
    if (!pin.plus && !pin.minus) return
    const ring = new THREE.Mesh(
      cachedGeo('pol-ring', () =>
        new THREE.RingGeometry(PAD_RADIUS * 1.12, PAD_RADIUS * 1.62, 32).rotateX(-Math.PI / 2),
      ),
      pin.plus
        ? cachedMat('pol-plus', () => new THREE.MeshBasicMaterial({ color: 0xff2d2d, toneMapped: false }))
        : cachedMat('pol-minus', () => new THREE.MeshBasicMaterial({ color: 0x1a1d22 })),
    )
    ring.position.set(pins[i].x, PAD_HEIGHT + 0.00012, pins[i].z)
    ring.userData.keepMat = true
    g.add(ring)
  })
}

function badgeTex(glyph: '+' | '−'): THREE.Texture {
  return cachedTex(`badge-${glyph}`, () =>
    canvasTex(128, 128, (ctx) => {
      ctx.fillStyle = glyph === '+' ? '#e8262b' : '#20242b'
      ctx.beginPath()
      ctx.arc(64, 64, 60, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 6
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      // Draw the glyph as bars so it is crisp and centred at any size.
      ctx.fillRect(30, 55, 68, 18)
      if (glyph === '+') ctx.fillRect(55, 30, 18, 68)
    }),
  )
}

/**
 * Flat "+" / "−" badge printed on a body. It is counter-rotated by the board
 * view (userData.upright) so the minus never reads as a "|".
 */
function addBadge(g: THREE.Group, glyph: '+' | '−', x: number, y: number, z: number, size: number): void {
  const b = new THREE.Mesh(
    cachedGeo('badge', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
    cachedMat(`badge-${glyph}`, () =>
      new THREE.MeshBasicMaterial({ map: badgeTex(glyph), transparent: true, toneMapped: false }),
    ),
  )
  b.scale.set(size, 1, size)
  const pivot = new THREE.Group()
  pivot.position.set(x, y, z)
  pivot.userData.upright = true
  pivot.add(b)
  b.userData.keepMat = true
  g.add(pivot)
}

// ── Text textures ─────────────────────────────────────────────

function coinTopTex(): THREE.Texture {
  return cachedTex('coin-top2', () =>
    canvasTex(256, 256, (ctx) => {
      const g = ctx.createRadialGradient(110, 100, 10, 128, 128, 128)
      g.addColorStop(0, '#ffffff')
      g.addColorStop(1, '#b8c0c9')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, 256, 256)
      // Big + : the whole top face of a coin cell is the + terminal.
      ctx.fillStyle = '#d42a2a'
      ctx.fillRect(92, 116, 72, 24)
      ctx.fillRect(116, 92, 24, 72)
      ctx.fillStyle = '#5b6470'
      ctx.textAlign = 'center'
      ctx.font = 'bold 30px sans-serif'
      ctx.fillText('CR2032', 128, 66)
      ctx.fillText('3V', 128, 210)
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
      ctx.fillStyle = '#ff8a8a'
      ctx.fillText('V+', 70, 62)
      ctx.fillStyle = '#ffffff'
      ctx.fillText('G−', 186, 62)
      ctx.fillText('0', 70, 214)
      ctx.fillText('1', 186, 214)
    }),
  )
}

function nineVoltTex(): THREE.Texture {
  return cachedTex('9v-top', () =>
    canvasTex(128, 256, (ctx) => {
      // u across the battery (x), v along it; v = 0 is the far end (−z).
      ctx.fillStyle = '#16181c'
      ctx.fillRect(0, 0, 128, 256)
      ctx.fillStyle = '#e8a91d'
      ctx.fillRect(0, 150, 128, 106)
      ctx.fillStyle = '#ffffff'
      ctx.textAlign = 'center'
      ctx.font = 'bold 46px sans-serif'
      ctx.save()
      ctx.translate(64, 80)
      ctx.rotate(-Math.PI / 2)
      ctx.fillText('9V', 0, 16)
      ctx.restore()
      ctx.fillStyle = '#16181c'
      ctx.font = 'bold 20px sans-serif'
      ctx.fillText('ALKALINE', 64, 210)
    }),
  )
}

function aaaWrapTex(): THREE.Texture {
  return cachedTex('aaa-wrap2', () =>
    canvasTex(256, 64, (ctx) => {
      ctx.fillStyle = '#2b6fd6'
      ctx.fillRect(0, 0, 256, 64)
      ctx.fillStyle = '#e9eef5'
      ctx.fillRect(0, 26, 256, 12)
      // The wrap is seen from outside the cylinder, so mirror the text.
      ctx.translate(256, 0)
      ctx.scale(-1, 1)
      ctx.fillStyle = '#ffffff'
      ctx.font = 'bold 22px sans-serif'
      ctx.fillText('AAA 1.5V', 20, 22)
    }),
  )
}

// ── Models ─────────────────────────────────────────────────────

const BAND_COLORS = [
  0x1a1a1a, 0x6b3a1e, 0xc0392b, 0xe67e22, 0xf1c40f, 0x27ae60, 0x2e86de, 0x8e44ad, 0x7f8c8d, 0xf4f4f4,
]

/** Colour code: two digits, a multiplier, and a gold tolerance band. */
function resistorBands(ohms: number): number[] {
  const exp = Math.floor(Math.log10(ohms)) - 1
  const sig = Math.round(ohms / Math.pow(10, exp))
  return [BAND_COLORS[Math.floor(sig / 10)], BAND_COLORS[sig % 10], BAND_COLORS[Math.max(0, exp)], 0xd4a94a]
}

function makeResistor(type: ComponentId): THREE.Group {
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

  const e = COMPONENT_CATALOG[type].e
  const ohms = e.kind === 'resistor' ? e.ohms : 220
  const layout: Array<[number, number]> = [
    [-half + mm(1.4), mm(1.64)],
    [-mm(1.0), mm(1.36)],
    [mm(0.5), mm(1.36)],
    [half - mm(1.4), mm(1.64)],
  ]
  resistorBands(ohms).forEach((color, i) => {
    const [x, r] = layout[i]
    const band = mesh(
      cachedGeo(`res-band-${i}`, () => new THREE.CylinderGeometry(r, r, mm(0.75), 20).rotateZ(Math.PI / 2)),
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

function ledColor(type: ComponentId): number {
  const e = COMPONENT_CATALOG[type].e
  return e.kind === 'led' ? e.color : 0xff3b2f
}

function ledOffMat(color: number): THREE.Material {
  return cachedMat(`led-off-${color}`, () => {
    const c = new THREE.Color(color)
    return new THREE.MeshPhysicalMaterial({
      color: c,
      roughness: 0.12,
      clearcoat: 1,
      transparent: true,
      opacity: color === 0xf2f6ff ? 0.6 : 0.82,
      emissive: c.clone().multiplyScalar(0.12),
      emissiveIntensity: 0.4,
    })
  })
}

function ledOnMat(color: number, level: number): THREE.Material {
  return cachedMat(`led-on-${color}-${level}`, () => {
    const c = new THREE.Color(color)
    return new THREE.MeshPhysicalMaterial({
      color: c.clone().lerp(new THREE.Color(0xffffff), 0.3),
      roughness: 0.1,
      clearcoat: 1,
      transparent: true,
      opacity: 0.9,
      emissive: c,
      emissiveIntensity: [0.9, 1.8, 2.8][level],
      toneMapped: false,
    })
  })
}

function makeLed(type: ComponentId): THREE.Group {
  const g = new THREE.Group()
  const color = ledColor(type)
  g.userData.ledColor = color
  const standoff = mm(3.5)
  const r = mm(2.8)
  const bodyH = mm(6)
  const off = ledOffMat(color)

  const flange = mesh(cachedGeo('led-flange', () => new THREE.CylinderGeometry(mm(3.25), mm(3.25), mm(1), 24)), off)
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
    off,
  )
  body.position.y = standoff + mm(1)
  body.userData.ledBody = true
  g.add(body)

  // Anvil (cathode, larger) and post (anode), visible through the epoxy.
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

  const glow = new THREE.Sprite(
    cachedMat(`led-glow-${color}`, () =>
      new THREE.SpriteMaterial({
        map: glowTexture(),
        color,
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
  glow.userData.glowBase = raw(24)
  g.add(glow)

  const pool = new THREE.Mesh(
    cachedGeo('led-pool', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
    cachedMat(`led-pool-${color}`, () =>
      new THREE.MeshBasicMaterial({
        map: glowTexture(),
        color,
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
  pool.userData.glowBase = raw(36)
  g.add(pool)
  return g
}

function makeCoinCell(type: ComponentId): THREE.Group {
  const g = new THREE.Group()
  const [pPlus, pMinus] = localPins(type)
  // Holder sits behind the pins (toward −z), pins poke out of its front edge.
  const cz = -raw(2.5)
  const R = raw(10.5)
  const holder = mesh(
    cachedGeo('bat-holder2', () => {
      const shape = new THREE.Shape()
      shape.absarc(0, 0, R, 0, Math.PI * 2, false)
      const hole = new THREE.Path()
      hole.absarc(0, 0, R - raw(0.9), 0, Math.PI * 2, true)
      shape.holes.push(hole)
      return new THREE.ExtrudeGeometry(shape, { depth: raw(3.4), bevelEnabled: false, curveSegments: 40 }).rotateX(
        -Math.PI / 2,
      )
    }),
    M.blackPlastic(),
  )
  holder.position.set(0, raw(0.2), cz)
  g.add(holder)

  const floor = mesh(
    cachedGeo('bat-floor2', () => new THREE.CylinderGeometry(R - raw(0.4), R - raw(0.4), raw(0.8), 40)),
    M.blackPlastic(),
  )
  floor.position.set(0, raw(0.6), cz)
  g.add(floor)

  const coinSide = cachedMat('coin-side', () =>
    new THREE.MeshStandardMaterial({ color: 0xdfe4ea, metalness: 1, roughness: 0.2 }),
  )
  const coinTop = cachedMat('coin-top2', () =>
    new THREE.MeshStandardMaterial({ map: coinTopTex(), metalness: 0.6, roughness: 0.3 }),
  )
  const coin = mesh(
    cachedGeo('bat-coin2', () => new THREE.CylinderGeometry(raw(9.6), raw(9.6), raw(2.6), 48)),
    [coinSide, coinTop, coinSide],
  )
  coin.position.set(0, raw(2.3), cz)
  g.add(coin)

  // + spring clip from the + pin arching onto the coin's top face.
  const clip = mesh(
    cachedGeo('bat-clip2', () => {
      const path = new THREE.CurvePath<THREE.Vector3>()
      const a = new THREE.Vector3(pPlus.x, raw(0.6), pPlus.z)
      const b = new THREE.Vector3(pPlus.x * 0.6, raw(4.4), pPlus.z - raw(5))
      const c = new THREE.Vector3(-raw(1), raw(3.9), cz)
      path.add(new THREE.QuadraticBezierCurve3(a, new THREE.Vector3(pPlus.x, raw(4.4), pPlus.z), b))
      path.add(new THREE.LineCurve3(b, c))
      return new THREE.TubeGeometry(path, 16, raw(0.9), 6, false)
    }),
    M.steel(),
  )
  g.add(clip)
  // − tab tucked under the holder.
  const tab = mesh(cachedGeo('bat-tab', () => new THREE.BoxGeometry(raw(2.4), raw(0.5), raw(6))), M.steel(), false)
  tab.position.set(pMinus.x, raw(0.5), pMinus.z - raw(2.5))
  g.add(tab)

  for (const p of [pPlus, pMinus]) {
    const pin = mesh(cachedGeo('bat-pin', () => new THREE.CylinderGeometry(raw(0.5), raw(0.5), raw(2.2), 8)), M.steel(), false)
    pin.position.set(p.x, raw(0.1), p.z)
    g.add(pin)
    addJoint(g, p.x, p.z)
  }
  // Moulded polarity marks on the holder rim, next to each pin.
  addBadge(g, '+', pPlus.x * 1.05, raw(3.7), pPlus.z - raw(6.5), raw(6))
  addBadge(g, '−', pMinus.x * 1.05, raw(3.7), pMinus.z - raw(6.5), raw(6))
  return g
}

/** A flexible lead wire from a body down into a pad. */
function wireGeo(key: string, from: THREE.Vector3, to: { x: number; z: number }): THREE.TubeGeometry {
  return cachedGeo(`wire-${key}`, () => {
    const end = new THREE.Vector3(to.x, -INTO_BOARD, to.z)
    const top = new THREE.Vector3(to.x, raw(3), to.z)
    const curve = new THREE.CubicBezierCurve3(
      from,
      new THREE.Vector3(from.x, from.y, (from.z + to.z) / 2 + raw(4)),
      new THREE.Vector3(to.x, raw(9), to.z),
      top,
    )
    const path = new THREE.CurvePath<THREE.Vector3>()
    path.add(curve)
    path.add(new THREE.LineCurve3(top, end))
    return new THREE.TubeGeometry(path, 28, raw(0.75), 8, false)
  })
}

const wireMat = (plus: boolean) =>
  cachedMat(plus ? 'wire-red' : 'wire-black', () =>
    new THREE.MeshStandardMaterial({ color: plus ? 0xd8262b : 0x16181c, roughness: 0.5 }),
  )

function makeNineVolt(type: ComponentId): THREE.Group {
  const g = new THREE.Group()
  const [pPlus, pMinus] = localPins(type)
  const L = raw(48.5)
  const W = raw(26.5)
  const T = raw(17.5)
  const front = pPlus.z - raw(9)
  const cz = front - L / 2
  const side = cachedMat('9v-side', () => new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.45, metalness: 0.2 }))
  const top = cachedMat('9v-top', () => new THREE.MeshStandardMaterial({ map: nineVoltTex(), roughness: 0.4, metalness: 0.2 }))
  const body = mesh(cachedGeo('9v-body', () => new THREE.BoxGeometry(W, T, L)), [side, side, top, side, side, side])
  body.position.set(0, T / 2 + raw(0.3), cz)
  g.add(body)

  // Snap clip on the front end.
  const clip = mesh(
    cachedGeo('9v-clip', () => new THREE.BoxGeometry(W * 0.9, raw(7), raw(4))),
    cachedMat('9v-clip', () => new THREE.MeshStandardMaterial({ color: 0x24272d, roughness: 0.7 })),
  )
  clip.position.set(0, T - raw(4), front + raw(2))
  g.add(clip)

  const exitY = T - raw(4)
  g.add(mesh(wireGeo('9v+', new THREE.Vector3(pPlus.x * 0.7, exitY, front + raw(4)), pPlus), wireMat(true), false))
  g.add(mesh(wireGeo('9v-', new THREE.Vector3(pMinus.x * 0.7, exitY, front + raw(4)), pMinus), wireMat(false), false))
  addJoint(g, pPlus.x, pPlus.z)
  addJoint(g, pMinus.x, pMinus.z)
  addBadge(g, '+', -W / 4, T + raw(0.35), front - raw(7), raw(8))
  addBadge(g, '−', W / 4, T + raw(0.35), front - raw(7), raw(8))
  return g
}

function makeAaaPack(type: ComponentId): THREE.Group {
  const g = new THREE.Group()
  const [pPlus, pMinus] = localPins(type)
  const W = 2 * CELL + raw(12)
  const L = raw(48)
  const front = pPlus.z - raw(9)
  const cz = front - L / 2
  const wall = raw(1.6)
  const Ht = raw(12)

  const box = new THREE.Group()
  box.position.set(0, 0, cz)
  const plastic = M.blackPlastic()
  const floor = mesh(cachedGeo('aaa-floor', () => new THREE.BoxGeometry(W, wall, L)), plastic)
  floor.position.y = wall / 2 + raw(0.3)
  box.add(floor)
  for (const s of [-1, 1]) {
    const sideWall = mesh(cachedGeo('aaa-side', () => new THREE.BoxGeometry(wall, Ht, L)), plastic)
    sideWall.position.set(s * (W / 2 - wall / 2), Ht / 2 + raw(0.3), 0)
    box.add(sideWall)
    const endWall = mesh(cachedGeo('aaa-end', () => new THREE.BoxGeometry(W, Ht, wall)), plastic)
    endWall.position.set(0, Ht / 2 + raw(0.3), s * (L / 2 - wall / 2))
    box.add(endWall)
  }
  const wrap = cachedMat('aaa-wrap', () => new THREE.MeshStandardMaterial({ map: aaaWrapTex(), roughness: 0.4, metalness: 0.3 }))
  const cap = cachedMat('aaa-cap', () => new THREE.MeshStandardMaterial({ color: 0xc9cfd6, metalness: 1, roughness: 0.25 }))
  const cellGeo = cachedGeo('aaa-cell', () => new THREE.CylinderGeometry(raw(5.2), raw(5.2), L - 2 * wall - raw(1), 24).rotateX(Math.PI / 2))
  const nubGeo = cachedGeo('aaa-nub', () => new THREE.CylinderGeometry(raw(1.6), raw(1.6), raw(1), 12).rotateX(Math.PI / 2))
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * raw(11.2)
    const c = mesh(cellGeo, [wrap, cap, cap])
    c.position.set(x, wall + raw(5.4), 0)
    box.add(c)
    // Alternate directions, like a real series holder.
    const nub = mesh(nubGeo, cap, false)
    nub.position.set(x, wall + raw(5.4), (i % 2 === 0 ? 1 : -1) * (L / 2 - wall - raw(0.8)))
    box.add(nub)
  }
  g.add(box)

  const exitY = raw(8)
  g.add(mesh(wireGeo('aaa+', new THREE.Vector3(pPlus.x * 0.8, exitY, front + raw(1)), pPlus), wireMat(true), false))
  g.add(mesh(wireGeo('aaa-', new THREE.Vector3(pMinus.x * 0.8, exitY, front + raw(1)), pMinus), wireMat(false), false))
  addJoint(g, pPlus.x, pPlus.z)
  addJoint(g, pMinus.x, pMinus.z)
  addBadge(g, '+', pPlus.x * 0.8, Ht + raw(0.45), front - raw(2.5), raw(7))
  addBadge(g, '−', pMinus.x * 0.8, Ht + raw(0.45), front - raw(2.5), raw(7))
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

function makeCeramic(): THREE.Group {
  const g = new THREE.Group()
  const standoff = mm(2.2)
  const disc = mesh(
    cachedGeo('cer-disc', () => new THREE.SphereGeometry(mm(2.6), 20, 12).scale(1, 1, 0.42)),
    cachedMat('cer-disc', () => new THREE.MeshStandardMaterial({ color: 0xd9822b, roughness: 0.55 })),
  )
  disc.position.y = standoff + mm(2.4)
  g.add(disc)
  for (const s of [-1, 1]) {
    g.add(mesh(radialLeadGeo(`cer-${s}`, s * H, 0, s * mm(1.2), 0, standoff + mm(0.6)), M.lead(), false))
    addJoint(g, s * H, 0)
  }
  return g
}

function makeJumper(type: ComponentId): THREE.Group {
  const g = new THREE.Group()
  const [a, b] = localPins(type)
  const hop = raw(5)
  const sleeve = mesh(
    cachedGeo('jumper-sleeve', () => {
      const curve = new THREE.CubicBezierCurve3(
        new THREE.Vector3(a.x, raw(2), 0),
        new THREE.Vector3(a.x, hop * 1.5, 0),
        new THREE.Vector3(b.x, hop * 1.5, 0),
        new THREE.Vector3(b.x, raw(2), 0),
      )
      return new THREE.TubeGeometry(curve, 30, raw(1.1), 10, false)
    }),
    cachedMat('jumper-sleeve', () => new THREE.MeshStandardMaterial({ color: 0x2f9e5a, roughness: 0.5 })),
  )
  g.add(sleeve)
  for (const p of [a, b]) {
    const leg = mesh(
      cachedGeo('jumper-leg', () => new THREE.CylinderGeometry(LEAD_R, LEAD_R, raw(2) + INTO_BOARD, 6)),
      M.lead(),
      false,
    )
    leg.position.set(p.x, (raw(2) - INTO_BOARD) / 2, p.z)
    g.add(leg)
    addJoint(g, p.x, p.z)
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
  const edge = cachedMat('mcu-edge', () => new THREE.MeshStandardMaterial({ color: 0x3d2479, roughness: 0.5 }))
  const carrier = mesh(
    cachedGeo('mcu-carrier', () => new THREE.BoxGeometry(CELL + mm(6), mm(1.2), CELL + mm(6))),
    [edge, edge, cachedMat('mcu-board', () => new THREE.MeshStandardMaterial({ map: mcuBoardTex(), roughness: 0.45 })), edge, edge, edge],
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
  const def = COMPONENT_CATALOG[type]
  let g: THREE.Group
  switch (def.family) {
    case 'battery':
      g = type === 'bat_9v' ? makeNineVolt(type) : type === 'bat_aaa3' ? makeAaaPack(type) : makeCoinCell(type)
      break
    case 'resistor':
      g = makeResistor(type)
      break
    case 'led':
      g = makeLed(type)
      break
    case 'capacitor':
      g = type === 'cap_cer' ? makeCeramic() : makeCapacitor()
      break
    case 'switch':
      g = makeSwitch()
      break
    case 'buzzer':
      g = makeBuzzer()
      break
    case 'mcu':
      g = makeMcu()
      break
    case 'jumper':
      g = makeJumper(type)
      break
  }
  addPolarityRings(g, type)
  g.userData.kind = 'part'
  g.userData.type = type
  g.userData.family = def.family
  return g
}

export interface PartVisualState {
  working: boolean
  fault: boolean
  /** LED brightness 0..1 (0 = dark). */
  brightness?: number
  /** Blink phase (0 or 1) when driven by an MCU pin; undefined = steady. */
  blink?: number
}

function setLit(g: THREE.Object3D, lit: boolean): void {
  if (g.userData.litNow === lit) return
  g.userData.litNow = lit
  const color = g.userData.ledColor as number | undefined
  const level = g.userData.level as number
  g.traverse((o) => {
    if (o.userData.glow) o.visible = lit
    if (o.userData.ledBody && o instanceof THREE.Mesh && color !== undefined) {
      o.material = lit ? ledOnMat(color, level) : ledOffMat(color)
    }
    if (o.userData.statusLed && o instanceof THREE.Mesh) {
      o.material = lit
        ? cachedMat('mcu-status-on', () => new THREE.MeshBasicMaterial({ color: 0x6dff9e, toneMapped: false }))
        : cachedMat('mcu-status-off', () => new THREE.MeshStandardMaterial())
    }
  })
}

/** Show a part's live state (LED brightness, blinking, status lights). */
export function applyPartState(g: THREE.Object3D, st: PartVisualState): void {
  const b = st.brightness ?? (st.working ? 1 : 0)
  const level = b <= 0 ? 0 : b < 0.3 ? 0 : b < 0.7 ? 1 : 2
  const on = g.userData.family === 'led' ? b > 0 : st.working
  const changed = g.userData.level !== level || g.userData.on !== on
  g.userData.working = st.working
  g.userData.on = on
  g.userData.level = level
  g.userData.blink = st.blink
  if (changed) g.userData.litNow = undefined
  g.traverse((o) => {
    if (o.userData.glowBase) o.scale.setScalar(o.userData.glowBase * (0.45 + 0.75 * b))
  })
  if (st.blink === undefined) setLit(g, on)
}

/** Per-frame flourishes: buzzer hum, MCU blinking, spawn pop. */
export function tickPart(g: THREE.Object3D, dt: number, clock: number): void {
  const spawn = g.userData.spawn as number | undefined
  if (spawn !== undefined && spawn < 1) {
    const t = Math.min(1, spawn + dt * 5)
    g.userData.spawn = t
    const back = 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2)
    g.scale.setScalar(Math.max(0.01, back))
    g.position.y = (g.userData.baseY ?? 0) + (1 - t) * 0.008
  }
  const blink = g.userData.blink as number | undefined
  const on = !!g.userData.on
  let active = on
  if (blink !== undefined) {
    active = on && Math.floor(clock * 2.4 + blink) % 2 === 0
    setLit(g, active)
  }
  if (g.userData.family === 'mcu' && on) {
    // Heartbeat on the status LED.
    setLit(g, Math.floor(clock * 2.4) % 2 === 0)
  }
  if (g.userData.family === 'buzzer') {
    g.traverse((o) => {
      if (o.userData.vibrate) o.position.x = active ? Math.sin(clock * 90) * 0.00012 : 0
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
      if (!o.userData.keepMat) o.material = ghostMaterial(true)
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
    if (o instanceof THREE.Mesh && !o.userData.keepMat) o.material = m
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
