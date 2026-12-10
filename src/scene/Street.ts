import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  asphaltTexture,
  awningTexture,
  brickTexture,
  pavingTexture,
  shopGlassTexture,
  shopNameTexture,
  stuccoTexture,
  windowGlassTexture,
} from './shopTextures.ts'

/**
 * The street outside the shop windows, built in 3D: pavements and kerbs,
 * a road with a zebra crossing, and a terrace opposite: mostly houses
 * (arched front doors with fanlights, steps, bay or sash windows, railings)
 * with a café, a bakery and a florist among them, plus trees, lamp posts
 * and a few parked cars.
 *
 * Everything outside is unlit (MeshBasicMaterial) with simple daylight
 * baked into vertex colours. The room's sun shines in from behind these
 * facades, so real lighting would leave them in shade; baking keeps them
 * bright and costs a handful of draw calls. Distance fog (see STREET_FOG)
 * hides where the street ends.
 */

export const STREET_FOG = { color: 0xdfe7ee, near: 14, far: 68 }
const SKY_HORIZON = 0xe4ecf2
const SKY_ZENITH = 0x86afd8

const LIGHT = new THREE.Vector3(0.38, 0.78, -0.5).normalize()
const EXPOSE = 1.08
const X_MIN = -78
const X_MAX = 78

interface Part {
  mat: THREE.Material
  /** World-space UV tile size (m), or null to keep the geometry's own UVs. */
  tile: number | null
}

/**
 * Collects geometry by material, bakes lighting, then merges each material
 * into one mesh per stretch of street (CHUNK m), so the stretches out of
 * view are culled instead of drawn.
 */
const CHUNK = 14
/** Beyond this |x| buildings drop their fine detail (railings, panels, flowers). */
const FAR_X = 26
class Batch {
  private parts = new Map<string, Part>()
  private chunks = new Map<string, THREE.BufferGeometry[]>()
  private box = new THREE.Box3()

  define(key: string, map: THREE.Texture | null, tile: number | null, side: THREE.Side = THREE.FrontSide): void {
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, map, side })
    this.parts.set(key, { mat, tile })
  }

  has(key: string): boolean {
    return this.parts.has(key)
  }

  add(key: string, geom: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4, shade = 1): void {
    const part = this.parts.get(key)
    if (!part) throw new Error(`street: no material ${key}`)
    const g = geom.index ? geom.toNonIndexed() : geom.clone()
    geom.dispose()
    if (m) g.applyMatrix4(m)
    if (!g.attributes.normal) g.computeVertexNormals()
    if (part.tile) worldUV(g, part.tile)
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2))
    bake(g, new THREE.Color(color), shade)
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name)
    }
    g.morphAttributes = {}
    g.clearGroups()
    this.box.setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute)
    const chunk = Math.floor(((this.box.min.x + this.box.max.x) / 2 - X_MIN) / CHUNK)
    const ck = `${key}#${chunk}`
    let list = this.chunks.get(ck)
    if (!list) this.chunks.set(ck, (list = []))
    list.push(g)
  }

  build(): THREE.Group {
    const out = new THREE.Group()
    for (const [ck, geoms] of this.chunks) {
      const key = ck.split('#')[0]
      const p = this.parts.get(key)!
      const merged = mergeGeometries(geoms)
      if (!merged) throw new Error(`street: could not merge ${key}`)
      for (const g of geoms) g.dispose()
      merged.computeBoundingSphere()
      const mesh = new THREE.Mesh(merged, p.mat)
      mesh.name = `street-${ck}`
      mesh.userData.noAO = true
      mesh.matrixAutoUpdate = false
      out.add(mesh)
    }
    return out
  }
}

/** Box-projected UVs in metres, so textures keep one scale across pieces. */
function worldUV(g: THREE.BufferGeometry, tile: number): void {
  const pos = g.attributes.position
  const nor = g.attributes.normal
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i))
    const ny = Math.abs(nor.getY(i))
    const nz = Math.abs(nor.getZ(i))
    let u: number
    let v: number
    if (ny >= nx && ny >= nz) {
      u = pos.getX(i)
      v = pos.getZ(i)
    } else if (nx >= nz) {
      u = pos.getZ(i)
      v = pos.getY(i)
    } else {
      u = pos.getX(i)
      v = pos.getY(i)
    }
    uv[i * 2] = u / tile
    uv[i * 2 + 1] = v / tile
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

/** Daylight from over the shop's roof, a sky term, and a little darkening at the ground. */
function bake(g: THREE.BufferGeometry, color: THREE.Color, shade: number): void {
  const pos = g.attributes.position
  const nor = g.attributes.normal
  const col = new Float32Array(pos.count * 3)
  const n = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nor, i)
    const sun = Math.max(0, n.dot(LIGHT))
    const sky = 0.5 + 0.5 * n.y
    const y = pos.getY(i)
    const ground = 0.8 + 0.2 * THREE.MathUtils.smoothstep(y, -0.2, 0.7)
    const s = (0.34 + 0.62 * sun + 0.2 * sky) * ground * shade * EXPOSE
    col[i * 3] = color.r * s
    col[i * 3 + 1] = color.g * s
    col[i * 3 + 2] = color.b * s
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
}

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

const at = (x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(1, 1, 1),
  )

const boxG = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)

// ── Layout (z grows away from the shop) ────────────────────────
const PAVE_Y = -0.05
const ROAD_Y = -0.2

export function buildStreet(zWall: number): THREE.Group {
  const r = rng(77)
  const b = new Batch()
  b.define('plain', null, null)
  b.define('paving', pavingTexture(), 2.4)
  b.define('asphalt', asphaltTexture(), 4)
  b.define('brick', brickTexture(), 0.9)
  b.define('stucco', stuccoTexture(), 2)
  b.define('glass', windowGlassTexture(), null)
  for (let i = 0; i < 4; i++) b.define(`shop${i}`, shopGlassTexture(i), null)
  const awnings: Array<[string, string]> = [
    ['#2a9d8f', '#f4efe4'],
    ['#e07a5f', '#f4efe4'],
    ['#3d5a80', '#f4efe4'],
    ['#7a9e5a', '#f1e7cf'],
  ]
  // Seen from below through the shop windows, so both sides are drawn.
  awnings.forEach(([c1, c2], i) => b.define(`awning${i}`, awningTexture(c1, c2), null, THREE.DoubleSide))

  const L = X_MAX - X_MIN
  const xm = (X_MIN + X_MAX) / 2
  const nearKerb = zWall + 2.6
  const roadZ0 = nearKerb + 0.16
  const roadZ1 = roadZ0 + 6
  const farKerb = roadZ1 + 0.16
  const front = farKerb + 2.7

  // ── Ground ──────────────────────────────────────────────────
  b.add('paving', boxG(L, 0.3, nearKerb - zWall + 0.4), 0xffffff, at(xm, PAVE_Y - 0.15, (zWall - 0.4 + nearKerb) / 2))
  b.add('paving', boxG(L, 0.3, front - farKerb + 0.5), 0xffffff, at(xm, PAVE_Y - 0.15, (farKerb + front + 0.5) / 2))
  for (const kz of [nearKerb + 0.08, roadZ1 + 0.08]) {
    b.add('plain', boxG(L, 0.2, 0.16), 0xb9b5ad, at(xm, PAVE_Y - 0.1, kz))
  }
  b.add('asphalt', boxG(L, 0.3, roadZ1 - roadZ0), 0xffffff, at(xm, ROAD_Y - 0.15, (roadZ0 + roadZ1) / 2))
  const roadMid = (roadZ0 + roadZ1) / 2
  const paint = 0xe9e6dc
  for (let x = X_MIN; x < X_MAX; x += 6) {
    if (Math.abs(x + 7.5) < 3) continue
    b.add('plain', boxG(3, 0.01, 0.12), paint, at(x, ROAD_Y + 0.002, roadMid))
  }
  // Edge lines and a zebra crossing.
  for (const ez of [roadZ0 + 0.3, roadZ1 - 0.3]) b.add('plain', boxG(L, 0.01, 0.1), 0xd9c56a, at(xm, ROAD_Y + 0.002, ez))
  for (let i = 0; i < 6; i++) b.add('plain', boxG(3.2, 0.012, 0.5), paint, at(-7.5, ROAD_Y + 0.004, roadZ0 + 0.35 + i * 1.0))

  // ── The terrace across the road ────────────────────────────
  const stuccoCols = [0xefdcc0, 0xcfe0e4, 0xeccbb9, 0xd9e5c9, 0xf2e3b4, 0xdccbdc, 0xf3efe6]
  const brickTints = [0xffffff, 0xf1e2da, 0xd7b9ad]
  const trimCols = [0xf4f1ea, 0xf4f1ea, 0x2f3d36, 0x26313f]
  const accents = [0x2f5d62, 0x7a2e2e, 0x243447, 0x2e4a3a, 0x5b3a5e, 0x1f2328, 0x9a6a2a, 0x8a4b3c]
  const doorCols = [0x2f5d62, 0x7a2e2e, 0x243447, 0x2e4a3a, 0xd9a22a, 0x5b3a5e, 0x1f2328, 0x3f7f8c, 0xb8563c]
  // The few shops, by a point on the street each one covers.
  const shops: Array<[number, string]> = [[0.3, 'Café'], [17, 'Bakery'], [-15, 'Florist']]
  const signGroup = new THREE.Group()
  let cafeX = 0
  let x = X_MIN
  let bi = 0
  let lastAccent = -1
  let lastDoor = -1
  while (x < X_MAX) {
    let w = 4.8 + Math.floor(r() * 4) * 0.45
    const shop = shops.find(([sx]) => sx >= x && sx < x + 6.4)
    if (shop) {
      w = 6.4
      if (shop[1] === 'Café') cafeX = x + w / 2
    }
    building(b, signGroup, r, x, w, front, {
      storeys: 2 + Math.floor(r() * 2.2),
      brick: r() < 0.45,
      color: stuccoCols[Math.floor(r() * stuccoCols.length)],
      brickTint: brickTints[Math.floor(r() * brickTints.length)],
      trim: trimCols[Math.floor(r() * trimCols.length)],
      accent: (lastAccent = pickOther(accents, lastAccent, r)),
      door: (lastDoor = pickOther(doorCols, lastDoor, r)),
      bay: r() < 0.55,
      house: !shop,
      name: shop?.[1] ?? '',
      awning: shop ? Math.floor(r() * awnings.length) : -1,
      shop: shop ? (SHOP_KIND[shop[1]] ?? 0) : 0,
      seed: bi,
    })
    x += w
    bi++
  }

  // ── Street furniture ───────────────────────────────────────
  for (const [tx, tz, s] of [
    [-5.4, zWall + 1.7, 1.0],
    [6.6, zWall + 1.7, 1.1],
    [-17, zWall + 1.7, 1.05],
    [18, zWall + 1.7, 0.95],
    [-11.5, farKerb + 0.6, 1.1],
    [2.4, farKerb + 0.6, 1.0],
    [13.5, farKerb + 0.6, 1.15],
    [-25, farKerb + 0.6, 1.0],
    [25, farKerb + 0.6, 1.05],
  ] as const) {
    tree(b, r, tx, tz, s)
  }
  for (const [lx, lz, dir] of [
    [-9.5, nearKerb - 0.35, 1],
    [10.5, nearKerb - 0.35, 1],
    [-30, nearKerb - 0.35, 1],
    [30, nearKerb - 0.35, 1],
    [-2.5, farKerb + 0.35, -1],
    [19, farKerb + 0.35, -1],
    [-21, farKerb + 0.35, -1],
  ] as const) {
    lampPost(b, lx, lz, dir)
  }
  for (const bx of [-4.2, -3.4, 4.6, 5.4]) {
    b.add('plain', new THREE.CylinderGeometry(0.07, 0.08, 0.85, 12), 0x2f3d36, at(bx, PAVE_Y + 0.42, farKerb + 0.3))
    b.add('plain', new THREE.CylinderGeometry(0.085, 0.085, 0.06, 12), 0xc9a24a, at(bx, PAVE_Y + 0.72, farKerb + 0.3))
  }
  // Café tables are out of scope; a bench and planters outside will do.
  bench(b, cafeX + 1.4, front - 0.9)
  bin(b, 9.3, farKerb + 0.45)
  bin(b, 12.6, nearKerb - 0.4)
  for (const px of [-2.6, -1.6]) planter(b, r, cafeX + px, front - 0.5)

  car(b, -4.0, roadZ1 - 1.15, 0x9fc4c9, 0)
  car(b, 8.6, roadZ1 - 1.15, 0xd8553f, Math.PI)
  car(b, -15.5, roadZ1 - 1.15, 0xf0e6cf, 0)
  car(b, 21, roadZ0 + 1.15, 0x34495e, Math.PI)

  const g = b.build()
  g.add(signGroup)
  g.add(sky())
  g.name = 'street'
  // Already merged per material and stretch; keep mergeStatic away from it.
  g.userData.dynamic = true
  return g
}

/** Which window display each kind of shop gets (see shopGlassTexture). */
const SHOP_KIND: Record<string, number> = { Bakery: 1, Deli: 1, Florist: 2, Café: 3, 'Tea Room': 3 }

/** A random entry that differs from the previous one, so neighbours don't match. */
function pickOther(list: number[], prev: number, r: () => number): number {
  let c = list[Math.floor(r() * list.length)]
  while (c === prev) c = list[Math.floor(r() * list.length)]
  return c
}

interface Style {
  storeys: number
  brick: boolean
  color: number
  brickTint: number
  trim: number
  accent: number
  name: string
  awning: number
  shop: number
  seed: number
  /** A house rather than a shop: door with fanlight and steps, bay or sash windows. */
  house: boolean
  door: number
  bay: boolean
}

const GROUND_H = 3.7
const UPPER_H = 3.1
const FACADE_D = 0.32

function building(b: Batch, signs: THREE.Group, r: () => number, x0: number, w: number, front: number, st: Style): void {
  const H = GROUND_H + (st.storeys - 1) * UPPER_H + 0.7
  const wallKey = st.brick ? 'brick' : 'stucco'
  const wallCol = st.brick ? st.brickTint : st.color
  const trim = st.brick ? 0xeae4d8 : st.trim === 0xf4f1ea ? 0xfbf8f2 : st.trim
  // World x of a facade-local x (the facade is built facing −z).
  const X = (lx: number) => x0 + lx

  // Facade slab with a notch for the shopfront and real holes for windows.
  const shopL = 0.5
  const shopR = w - 0.5
  const shopTop = 2.9
  const base = -0.15
  const outline = new THREE.Shape()
  outline.moveTo(0, base)
  if (!st.house) {
    outline.lineTo(shopL, base)
    outline.lineTo(shopL, shopTop)
    outline.lineTo(shopR, shopTop)
    outline.lineTo(shopR, base)
  }
  outline.lineTo(w, base)
  outline.lineTo(w, H)
  outline.lineTo(0, H)
  outline.closePath()

  const n = Math.max(2, Math.floor(w / 1.85))
  const ww = 0.92
  const windows: Array<{ cx: number; y0: number; h: number }> = []
  // The slab is turned to face the street, which mirrors it: a hole cut at
  // slab x lands at facade x = w − x.
  const addWindow = (cx: number, y0: number, h: number) => {
    windows.push({ cx, y0, h })
    cx = w - cx
    const hole = new THREE.Path()
    hole.moveTo(cx - ww / 2, y0)
    hole.lineTo(cx - ww / 2, y0 + h)
    hole.lineTo(cx + ww / 2, y0 + h)
    hole.lineTo(cx + ww / 2, y0)
    hole.closePath()
    outline.holes.push(hole)
  }
  // A house's ground floor: the door to one side, a bay or sash windows beside it.
  const doorLeftH = st.seed % 2 === 0
  const doorCx = doorLeftH ? 1.0 : w - 1.0
  const regionL = doorLeftH ? 1.85 : 0.35
  const regionR = doorLeftH ? w - 0.35 : w - 1.85
  const regionC = (regionL + regionR) / 2
  if (st.house) {
    const hx = w - doorCx
    const hole = new THREE.Path()
    hole.moveTo(hx - 0.55, 0.4)
    hole.lineTo(hx + 0.55, 0.4)
    hole.lineTo(hx + 0.55, 2.45)
    hole.absarc(hx, 2.45, 0.55, 0, Math.PI, false)
    hole.lineTo(hx - 0.55, 0.4)
    outline.holes.push(hole)
    if (!st.bay) {
      const k = regionR - regionL >= 2.6 ? 2 : 1
      for (let i = 0; i < k; i++) addWindow(regionL + ((regionR - regionL) * (i + 0.5)) / k, 1.0, 1.75)
    }
  }
  for (let f = 1; f < st.storeys; f++) {
    const top = f === st.storeys - 1
    const h = top ? 1.4 : 1.62
    const y0 = GROUND_H + (f - 1) * UPPER_H + 0.78
    for (let i = 0; i < n; i++) addWindow((w * (i + 0.5)) / n, y0, h)
  }
  const slab = new THREE.ExtrudeGeometry(outline, { depth: FACADE_D, bevelEnabled: false })
  // Extruded along +z from 0 with its front cap at z = depth. Turned to face
  // the shop (−z), that cap lands on the building line (holes were cut mirrored).
  slab.translate(0, 0, -FACADE_D)
  b.add(wallKey, slab, wallCol, at(x0 + w, 0, front, Math.PI))
  // Mass behind the facade (its sides show where the roofline steps).
  b.add(wallKey, boxG(w, H - base, 9), wallCol, at(x0 + w / 2, (H + base) / 2, front + FACADE_D + 4.5), 0.92)

  // ── Upper windows ──
  const hood = r() < 0.5
  windows.forEach((win, i) => {
    const cx = X(win.cx)
    const zg = front + FACADE_D - 0.08
    const glass = new THREE.PlaneGeometry(ww, win.h)
    const variant = (st.seed * 3 + i * 7 + Math.floor(win.y0)) % 4
    const uv = glass.attributes.uv
    for (let k = 0; k < uv.count; k++) uv.setX(k, (variant + uv.getX(k)) / 4)
    glass.rotateY(Math.PI)
    b.add('glass', glass, 0xffffff, at(cx, win.y0 + win.h / 2, zg), 1.25)
    // Sash frame: outer frame, meeting rail, glazing bars.
    const fz = zg - 0.04
    const fd = 0.06
    const frame = st.brick ? 0xf6f2ea : trim
    b.add('plain', boxG(ww, 0.06, fd), frame, at(cx, win.y0 + 0.03, fz))
    b.add('plain', boxG(ww, 0.06, fd), frame, at(cx, win.y0 + win.h - 0.03, fz))
    b.add('plain', boxG(0.06, win.h, fd), frame, at(cx - ww / 2 + 0.03, win.y0 + win.h / 2, fz))
    b.add('plain', boxG(0.06, win.h, fd), frame, at(cx + ww / 2 - 0.03, win.y0 + win.h / 2, fz))
    b.add('plain', boxG(ww, 0.05, fd + 0.02), frame, at(cx, win.y0 + win.h * 0.52, fz - 0.01))
    b.add('plain', boxG(0.03, win.h, 0.03), frame, at(cx, win.y0 + win.h / 2, fz))
    // Sill and head.
    b.add('plain', boxG(ww + 0.18, 0.07, 0.2), st.brick ? 0xe6dfd1 : trim, at(cx, win.y0 - 0.035, front - 0.04))
    if (st.brick) {
      b.add('plain', boxG(ww + 0.12, 0.16, 0.05), 0xe6dfd1, at(cx, win.y0 + win.h + 0.08, front - 0.02))
    } else if (hood) {
      b.add('plain', boxG(ww + 0.3, 0.07, 0.16), trim, at(cx, win.y0 + win.h + 0.2, front - 0.06))
      b.add('plain', boxG(ww + 0.18, 0.14, 0.06), trim, at(cx, win.y0 + win.h + 0.1, front - 0.03))
    } else {
      // Architrave all round.
      for (const s of [-1, 1]) b.add('plain', boxG(0.1, win.h + 0.1, 0.04), trim, at(cx + s * (ww / 2 + 0.05), win.y0 + win.h / 2 + 0.05, front - 0.02))
      b.add('plain', boxG(ww + 0.3, 0.1, 0.04), trim, at(cx, win.y0 + win.h + 0.05, front - 0.02))
    }
    // The odd window box with flowers.
    if ((i + st.seed) % 5 === 0 && Math.abs(cx) < FAR_X) {
      b.add('plain', boxG(ww, 0.16, 0.18), 0x7a5a40, at(cx, win.y0 + 0.08, front - 0.14))
      for (let k = 0; k < 7; k++) {
        const fl = new THREE.IcosahedronGeometry(0.07 + r() * 0.03, 0)
        const c = [0xe5484d, 0xf2c14e, 0xf4f1ea, 0xc97b84, 0x5b8c4a, 0x5b8c4a][Math.floor(r() * 6)]
        b.add('plain', fl, c, at(cx - ww / 2 + 0.08 + (k / 6) * (ww - 0.16), win.y0 + 0.2 + r() * 0.06, front - 0.14 + (r() - 0.5) * 0.08))
      }
    }
  })

  // ── Mouldings ──
  b.add('plain', boxG(w, 0.12, 0.08), trim, at(X(w / 2), GROUND_H + 0.06, front - 0.04))
  b.add('plain', boxG(w + 0.02, 0.2, 0.3), trim, at(X(w / 2), H - 0.72, front - 0.15))
  b.add('plain', boxG(w + 0.02, 0.08, 0.2), trim, at(X(w / 2), H - 0.84, front - 0.1))
  b.add('plain', boxG(w, 0.07, FACADE_D + 0.12), trim, at(X(w / 2), H + 0.035, front + FACADE_D / 2 - 0.06))
  // Downpipe at the party wall.
  b.add('plain', new THREE.CylinderGeometry(0.045, 0.045, H - GROUND_H - 0.6, 8), 0x2b3038, at(X(0.12), (GROUND_H + H - 0.6) / 2, front - 0.07))

  if (st.house) {
    houseFront(b, X, w, front, st, trim, wallKey, wallCol, doorCx, regionC, Math.min(2.7, regionR - regionL - 0.1))
    return
  }

  // ── Shopfront ──
  const accent = st.accent
  const sw = shopR - shopL
  const zs = front + FACADE_D - 0.08
  const doorLeft = st.seed % 2 === 0
  const doorW = 1.0
  const doorX0 = doorLeft ? shopL + 0.08 : shopR - 0.08 - doorW
  const winX0 = doorLeft ? doorX0 + doorW + 0.06 : shopL + 0.08
  const winX1 = doorLeft ? shopR - 0.08 : doorX0 - 0.06
  const winW = winX1 - winX0
  // Lining of the opening.
  b.add('plain', boxG(0.08, shopTop, FACADE_D), accent, at(X(shopL + 0.04), shopTop / 2, front + FACADE_D / 2))
  b.add('plain', boxG(0.08, shopTop, FACADE_D), accent, at(X(shopR - 0.04), shopTop / 2, front + FACADE_D / 2))
  b.add('plain', boxG(sw, 0.08, FACADE_D), accent, at(X((shopL + shopR) / 2), shopTop - 0.04, front + FACADE_D / 2), 0.8)
  // Stall riser, display glass, transom lights.
  b.add('plain', boxG(winW, 0.56, 0.12), accent, at(X(winX0 + winW / 2), 0.22, zs - 0.04))
  b.add('plain', boxG(winW + 0.04, 0.05, 0.2), accent, at(X(winX0 + winW / 2), 0.52, zs - 0.06))
  const sg = new THREE.PlaneGeometry(winW, 1.85)
  sg.rotateY(Math.PI)
  b.add(`shop${st.shop}`, sg, 0xffffff, at(X(winX0 + winW / 2), 0.5 + 0.925, zs), 1.3)
  const transom = new THREE.PlaneGeometry(sw - 0.16, 0.42)
  const tuv = transom.attributes.uv
  for (let k = 0; k < tuv.count; k++) tuv.setX(k, tuv.getX(k) / 4)
  transom.rotateY(Math.PI)
  b.add('glass', transom, 0xffffff, at(X((shopL + shopR) / 2), 2.62, zs), 1.2)
  b.add('plain', boxG(sw - 0.1, 0.07, 0.1), accent, at(X((shopL + shopR) / 2), 2.38, zs - 0.03))
  const mullions = Math.max(1, Math.round(winW / 1.3))
  for (let i = 0; i <= mullions; i++) {
    const mx = winX0 + (winW * i) / mullions
    b.add('plain', boxG(0.06, 1.88, 0.08), accent, at(X(mx), 1.44, zs - 0.03))
  }
  // Door, set back, with a glazed upper half.
  const dz = zs + 0.05
  b.add('plain', boxG(doorW, 2.38, 0.05), accent, at(X(doorX0 + doorW / 2), 1.13, dz), 0.9)
  const dg = new THREE.PlaneGeometry(doorW - 0.26, 1.0)
  const duv = dg.attributes.uv
  for (let k = 0; k < duv.count; k++) duv.setX(k, duv.getX(k) / 4)
  dg.rotateY(Math.PI)
  b.add('glass', dg, 0xd8dde2, at(X(doorX0 + doorW / 2), 1.65, dz - 0.03), 1.1)
  b.add('plain', boxG(doorW - 0.3, 0.6, 0.02), accent, at(X(doorX0 + doorW / 2), 0.55, dz - 0.03), 1.15)
  b.add('plain', new THREE.SphereGeometry(0.035, 10, 8), 0xd4a94a, at(X(doorLeft ? doorX0 + doorW - 0.12 : doorX0 + 0.12), 1.05, dz - 0.06), 1.3)
  b.add('plain', boxG(doorW, 0.06, 0.3), 0xa9a49b, at(X(doorX0 + doorW / 2), -0.03, zs - 0.12))
  // Pilasters with capitals, fascia board and cornice.
  for (const px of [0.25, w - 0.25]) {
    b.add('plain', boxG(0.4, shopTop + 0.05, 0.1), accent, at(X(px), (shopTop + 0.05) / 2, front - 0.05))
    b.add('plain', boxG(0.5, 0.3, 0.2), accent, at(X(px), shopTop + 0.2, front - 0.1))
  }
  b.add('plain', boxG(w - 0.9, 0.56, 0.12), accent, at(X(w / 2), shopTop + 0.3, front - 0.06))
  b.add('plain', boxG(w - 0.1, 0.1, 0.26), accent, at(X(w / 2), shopTop + 0.63, front - 0.13))
  b.add('plain', boxG(w - 0.1, 0.06, 0.2), trim === 0x2f3d36 || trim === 0x26313f ? 0xf4f1ea : trim, at(X(w / 2), shopTop + 0.69, front - 0.1))
  const fg = st.accent === 0x1f2328 ? '#e9c46a' : '#f6efe0'
  const bg = `#${new THREE.Color(accent).getHexString()}`
  const signTex = shopNameTexture(st.name, bg, fg)
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(Math.min(w - 1.2, 4.4), 0.44),
    new THREE.MeshBasicMaterial({ map: signTex, color: new THREE.Color(0.95, 0.95, 0.95) }),
  )
  sign.position.set(X(w / 2), shopTop + 0.3, front - 0.125)
  sign.rotation.y = Math.PI
  sign.userData.noAO = true
  signs.add(sign)

  // Awning under the fascia.
  if (st.awning >= 0) {
    const aw = sw - 0.1
    const reach = 1.45
    const drop = 0.55
    const slope = Math.hypot(reach, drop)
    const canvas = new THREE.PlaneGeometry(aw, slope, 1, 1)
    const auv = canvas.attributes.uv
    for (let k = 0; k < auv.count; k++) auv.setX(k, (auv.getX(k) * aw) / 0.72)
    canvas.rotateX(-Math.PI / 2 + Math.atan2(drop, reach))
    canvas.rotateY(Math.PI)
    const ay = shopTop + 0.02 - drop / 2
    const az = front - 0.02 - reach / 2
    b.add(`awning${st.awning}`, canvas, 0xffffff, at(X((shopL + shopR) / 2), ay, az), 1.08)
    const flap = new THREE.PlaneGeometry(aw, 0.22)
    const fuv = flap.attributes.uv
    for (let k = 0; k < fuv.count; k++) fuv.setX(k, (fuv.getX(k) * aw) / 0.72)
    flap.rotateY(Math.PI)
    b.add(`awning${st.awning}`, flap, 0xffffff, at(X((shopL + shopR) / 2), shopTop + 0.02 - drop - 0.11, front - 0.02 - reach), 0.95)
    b.add('plain', boxG(aw, 0.04, 0.04), 0x2b3038, at(X((shopL + shopR) / 2), shopTop + 0.02 - drop, front - 0.02 - reach))
    for (const s of [-1, 1]) {
      const arm = boxG(0.025, 0.025, slope)
      arm.rotateX(Math.atan2(drop, reach))
      b.add('plain', arm, 0x2b3038, at(X((shopL + shopR) / 2 + s * (aw / 2 - 0.05)), ay - 0.03, az))
    }
  }
}

/**
 * The ground floor of a house: an arched doorway with a panelled door and
 * fanlight up three stone steps, a canted bay window (or the sash windows
 * already cut in the facade), and a low wall with railings and a gate.
 */
function houseFront(
  b: Batch,
  X: (lx: number) => number,
  w: number,
  front: number,
  st: Style,
  trim: number,
  wallKey: string,
  wallCol: number,
  doorCx: number,
  bayCx: number,
  bayW: number,
): void {
  const zs = front + FACADE_D - 0.08
  const dx = X(doorCx)
  const stone = 0xd8d2c6
  // Far down the street, in the fog, the small stuff isn't worth its triangles.
  const far = Math.abs(X(w / 2)) > FAR_X
  // Threshold, door with raised panels, letter plate and knob.
  b.add('plain', boxG(1.1, 0.05, FACADE_D), stone, at(dx, 0.4, front + FACADE_D / 2))
  b.add('plain', boxG(1.04, 2.0, 0.06), st.door, at(dx, 1.42, zs), 0.95)
  if (!far) {
    for (const [py, ph] of [[0.85, 0.62], [1.85, 0.72]] as const) {
      for (const s of [-1, 1]) b.add('plain', boxG(0.34, ph, 0.03), st.door, at(dx + s * 0.22, py, zs - 0.04), 1.12)
    }
  }
  b.add('plain', boxG(0.26, 0.06, 0.03), 0xd4a94a, at(dx, 1.32, zs - 0.045), 1.3)
  b.add('plain', new THREE.SphereGeometry(0.04, 10, 8), 0xd4a94a, at(dx, 1.62, zs - 0.06), 1.3)
  // Fanlight: transom bar, half-round glass, radiating glazing bars.
  b.add('plain', boxG(1.1, 0.08, 0.1), trim, at(dx, 2.45, zs - 0.01))
  const fan = new THREE.CircleGeometry(0.55, 18, 0, Math.PI)
  const fuv = fan.attributes.uv
  for (let k = 0; k < fuv.count; k++) fuv.setX(k, fuv.getX(k) / 4)
  fan.rotateY(Math.PI)
  b.add('glass', fan, 0xe6e2d8, at(dx, 2.49, zs + 0.02), 1.15)
  for (let i = 1; i < (far ? 0 : 6); i++) {
    const bar = boxG(0.025, 0.54, 0.03).translate(0, 0.27, 0)
    b.add('plain', bar, trim, at(dx, 2.49, zs - 0.01, 0, 0, (i / 6) * Math.PI - Math.PI / 2))
  }
  // Doorcase: pilasters, an arched moulding and a keystone.
  for (const s of [-1, 1]) b.add('plain', boxG(0.16, 2.1, 0.07), trim, at(dx + s * 0.66, 1.45, front - 0.035))
  b.add('plain', new THREE.TorusGeometry(0.63, 0.06, 4, 18, Math.PI), trim, at(dx, 2.45, front - 0.02))
  b.add('plain', boxG(0.18, 0.24, 0.1), trim, at(dx, 3.07, front - 0.05))
  // Steps
  for (let k = 0; k < 3; k++) {
    const top = 0.4 - 0.15 * k
    b.add('plain', boxG(1.4, top - PAVE_Y, 0.3 * (k + 1)), stone, at(dx, (top + PAVE_Y) / 2, front - 0.15 * (k + 1)), 1 - k * 0.03)
  }

  // Canted bay window
  if (st.bay) {
    const bw = bayW
    const depth = 0.6
    const fw = bw - 2 * depth
    const cx = X(bayCx)
    const plan = (grow: number) => {
      const sh = new THREE.Shape()
      sh.moveTo(-bw / 2 - grow, 0)
      sh.lineTo(bw / 2 + grow, 0)
      sh.lineTo(fw / 2 + grow * 0.6, depth + grow)
      sh.lineTo(-fw / 2 - grow * 0.6, depth + grow)
      sh.closePath()
      return sh
    }
    const prism = (grow: number, h: number) => new THREE.ExtrudeGeometry(plan(grow), { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2)
    b.add(wallKey, prism(0, 1.05), wallCol, at(cx, PAVE_Y, front))
    b.add('plain', prism(0.04, 0.06), trim, at(cx, 1.0, front))
    b.add('plain', prism(0.08, 0.16), trim, at(cx, 2.6, front))
    b.add('plain', prism(-0.02, 0.14), 0x5d646b, at(cx, 2.76, front), 0.9)
    const side = Math.hypot(depth, depth)
    const faces: Array<[number, number, number, number]> = [
      [cx, front - depth, fw, 0],
      [cx - (bw + fw) / 4, front - depth / 2, side, Math.PI / 4],
      [cx + (bw + fw) / 4, front - depth / 2, side, -Math.PI / 4],
    ]
    faces.forEach(([fx, fz, fwid, ry], i) => {
      const m = at(fx, 0, fz, ry)
      const part = (g: THREE.BufferGeometry, c: number, key: string, lx: number, ly: number, lz: number, shade = 1) =>
        b.add(key, g, c, m.clone().multiply(at(lx, ly, lz)), shade)
      const glass = new THREE.PlaneGeometry(fwid - 0.06, 1.56)
      const v = (st.seed + i * 3) % 4
      const uv = glass.attributes.uv
      for (let k = 0; k < uv.count; k++) uv.setX(k, (v + uv.getX(k)) / 4)
      glass.rotateY(Math.PI)
      part(glass, 0xffffff, 'glass', 0, 1.82, 0.02, 1.25)
      const frame = st.brick ? 0xf6f2ea : trim
      part(boxG(fwid, 0.06, 0.06), frame, 'plain', 0, 1.09, 0)
      part(boxG(fwid, 0.06, 0.06), frame, 'plain', 0, 2.57, 0)
      part(boxG(fwid, 0.05, 0.07), frame, 'plain', 0, 1.9, -0.005)
      part(boxG(0.03, 1.5, 0.04), frame, 'plain', 0, 1.82, 0)
      for (const s of [-1, 1]) part(boxG(0.07, 1.56, 0.07), frame, 'plain', s * (fwid / 2 - 0.02), 1.82, 0)
    })
  }

  // Low wall with railings and a gate gap at the steps.
  const rz = front - 1.15
  const iron = 0x1f2328
  const gap0 = doorCx - 0.75
  const gap1 = doorCx + 0.75
  for (const [a, c] of [[0, gap0], [gap1, w]] as const) {
    const len = c - a
    if (len < 0.1) continue
    const mx = X((a + c) / 2)
    b.add(wallKey, boxG(len, 0.36, 0.24), wallCol, at(mx, PAVE_Y + 0.18, rz), 0.95)
    b.add('plain', boxG(len, 0.06, 0.3), stone, at(mx, PAVE_Y + 0.39, rz))
    if (far) continue
    b.add('plain', boxG(len, 0.035, 0.035), iron, at(mx, PAVE_Y + 1.08, rz))
    const bars = Math.floor(len / 0.13)
    for (let i = 0; i <= bars; i++) {
      const bx = X(a + 0.03 + ((len - 0.06) * i) / bars)
      b.add('plain', boxG(0.022, 0.72, 0.022), iron, at(bx, PAVE_Y + 0.78, rz))
      b.add('plain', new THREE.ConeGeometry(0.022, 0.07, 4), iron, at(bx, PAVE_Y + 1.15, rz))
    }
  }
  for (const px of [gap0, gap1]) {
    b.add(wallKey, boxG(0.34, 0.95, 0.34), wallCol, at(X(px), PAVE_Y + 0.475, rz), 0.95)
    b.add('plain', boxG(0.42, 0.08, 0.42), stone, at(X(px), PAVE_Y + 0.99, rz))
    if (!far) b.add('plain', new THREE.SphereGeometry(0.11, 8, 5), stone, at(X(px), PAVE_Y + 1.13, rz))
  }
}

function tree(b: Batch, r: () => number, x: number, z: number, s: number): void {
  const trunk = 0x6e5a48
  b.add('plain', new THREE.CylinderGeometry(0.1 * s, 0.16 * s, 2.9 * s, 10), trunk, at(x, PAVE_Y + 1.45 * s, z))
  // A grate around the trunk.
  b.add('plain', boxG(1.1, 0.03, 1.1), 0x3a3d40, at(x, PAVE_Y + 0.005, z))
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + r()
    const len = 1.1 * s
    const br = new THREE.CylinderGeometry(0.035 * s, 0.06 * s, len, 6)
    br.translate(0, len / 2, 0)
    b.add('plain', br, trunk, at(x, PAVE_Y + 2.5 * s, z, a, 0, 0.75))
  }
  const lumps = 9
  for (let i = 0; i < lumps; i++) {
    const a = (i / lumps) * Math.PI * 2 + r() * 0.6
    const rad = i === 0 ? 1.25 * s : (0.7 + r() * 0.45) * s
    const d = i === 0 ? 0 : (0.75 + r() * 0.5) * s
    const y = PAVE_Y + (i === 0 ? 4.3 : 3.6 + r() * 1.3) * s
    const g = new THREE.IcosahedronGeometry(rad, 1)
    const pos = g.attributes.position
    const seed = r() * 10
    for (let k = 0; k < pos.count; k++) {
      const px = pos.getX(k)
      const py = pos.getY(k)
      const pz = pos.getZ(k)
      const f = 1 + 0.13 * Math.sin(px * 5.1 + seed) * Math.cos(pz * 4.3 + seed * 1.7) + 0.08 * Math.sin(py * 6.7 + seed * 0.5)
      pos.setXYZ(k, px * f, py * f * 0.85, pz * f)
    }
    g.computeVertexNormals()
    const green = new THREE.Color().setHSL((88 + r() * 30) / 360, 0.38 + r() * 0.1, 0.33 + r() * 0.08)
    b.add('plain', g, green, at(x + Math.cos(a) * d, y, z + Math.sin(a) * d * 0.8), 1.0)
  }
}

function lampPost(b: Batch, x: number, z: number, dir: number): void {
  const iron = 0x2c3a33
  b.add('plain', new THREE.CylinderGeometry(0.15, 0.18, 0.5, 12), iron, at(x, PAVE_Y + 0.25, z))
  b.add('plain', new THREE.CylinderGeometry(0.05, 0.075, 4.6, 10), iron, at(x, PAVE_Y + 2.7, z))
  b.add('plain', new THREE.TorusGeometry(0.09, 0.02, 6, 16), iron, at(x, PAVE_Y + 0.6, z, 0, Math.PI / 2))
  const arm = boxG(0.05, 0.05, 0.75)
  b.add('plain', arm, iron, at(x, PAVE_Y + 4.9, z + dir * 0.35))
  const hz = z + dir * 0.7
  b.add('plain', new THREE.CylinderGeometry(0.05, 0.24, 0.2, 12), iron, at(x, PAVE_Y + 4.86, hz))
  b.add('plain', new THREE.CylinderGeometry(0.16, 0.12, 0.2, 12), 0xfff2d2, at(x, PAVE_Y + 4.68, hz), 1.3)
  b.add('plain', new THREE.SphereGeometry(0.05, 8, 6), iron, at(x, PAVE_Y + 5.0, hz))
}

function bench(b: Batch, x: number, z: number): void {
  const wood = 0x9c6b45
  const iron = 0x2c3a33
  for (let i = 0; i < 3; i++) b.add('plain', boxG(1.7, 0.04, 0.12), wood, at(x, PAVE_Y + 0.45, z - 0.16 + i * 0.15))
  for (let i = 0; i < 2; i++) b.add('plain', boxG(1.7, 0.1, 0.035), wood, at(x, PAVE_Y + 0.62 + i * 0.14, z + 0.2, 0, -0.15))
  for (const s of [-1, 1]) {
    b.add('plain', boxG(0.05, 0.45, 0.42), iron, at(x + s * 0.75, PAVE_Y + 0.225, z))
    b.add('plain', boxG(0.05, 0.4, 0.05), iron, at(x + s * 0.75, PAVE_Y + 0.65, z + 0.2))
  }
}

function bin(b: Batch, x: number, z: number): void {
  b.add('plain', new THREE.CylinderGeometry(0.24, 0.21, 0.82, 16), 0x2c3a33, at(x, PAVE_Y + 0.41, z))
  b.add('plain', new THREE.CylinderGeometry(0.26, 0.26, 0.06, 16), 0xc9a24a, at(x, PAVE_Y + 0.84, z))
}

function planter(b: Batch, r: () => number, x: number, z: number): void {
  b.add('plain', boxG(0.8, 0.5, 0.5), 0x8a8379, at(x, PAVE_Y + 0.25, z))
  for (let i = 0; i < 4; i++) {
    const g = new THREE.IcosahedronGeometry(0.24 + r() * 0.08, 1)
    b.add('plain', g, new THREE.Color().setHSL((100 + r() * 20) / 360, 0.4, 0.33), at(x - 0.25 + i * 0.17, PAVE_Y + 0.62 + r() * 0.1, z + (r() - 0.5) * 0.15))
  }
}

function car(b: Batch, x: number, z: number, color: number, ry: number): void {
  const m = at(x, ROAD_Y, z, ry)
  const part = (g: THREE.BufferGeometry, c: THREE.ColorRepresentation, lx: number, ly: number, lz: number, shade = 1, rx = 0) =>
    b.add('plain', g, c, m.clone().multiply(at(lx, ly, lz, 0, rx)), shade)
  // Body
  part(new RoundedBoxGeometry(3.9, 0.62, 1.72, 3, 0.18), color, 0, 0.56, 0)
  // Glasshouse: a bevelled trapezoid, dark glass, with a body-coloured roof.
  const side = new THREE.Shape()
  side.moveTo(-1.15, 0)
  side.lineTo(1.0, 0)
  side.lineTo(0.5, 0.5)
  side.lineTo(-0.85, 0.5)
  side.closePath()
  const cabin = new THREE.ExtrudeGeometry(side, { depth: 1.42, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2 })
  cabin.translate(0, 0, -0.71)
  part(cabin, 0x2f3842, -0.1, 0.84, 0, 1.2)
  part(new RoundedBoxGeometry(1.42, 0.07, 1.5, 2, 0.03), color, -0.27, 1.37, 0)
  // Door pillar: black trim standing proud of the glass so the two never fight.
  for (const s of [-1, 1]) {
    part(boxG(0.07, 0.5, 0.06), 0x1b1e22, -0.1, 1.09, s * 0.75)
  }
  // Bumpers, lights, wheels.
  part(new RoundedBoxGeometry(0.16, 0.2, 1.7, 2, 0.06), 0x2b2f33, 1.92, 0.38, 0)
  part(new RoundedBoxGeometry(0.16, 0.2, 1.7, 2, 0.06), 0x2b2f33, -1.92, 0.38, 0)
  for (const s of [-1, 1]) {
    part(boxG(0.06, 0.1, 0.3), 0xfff3d0, 1.96, 0.62, s * 0.6, 1.4)
    part(boxG(0.06, 0.1, 0.28), 0xd2353a, -1.96, 0.62, s * 0.6, 1.2)
    for (const wx of [-1.25, 1.25]) {
      const wheel = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 20)
      wheel.rotateX(Math.PI / 2)
      part(wheel, 0x1e2124, wx, 0.32, s * 0.76)
      const hub = new THREE.CylinderGeometry(0.17, 0.17, 0.25, 16)
      hub.rotateX(Math.PI / 2)
      part(hub, 0xb9bec4, wx, 0.32, s * 0.76, 1.1)
    }
    // Wing mirror on a short stalk at the front corner of the side window.
    part(boxG(0.06, 0.03, 0.1), 0x1b1e22, 0.74, 0.9, s * 0.89)
    part(new RoundedBoxGeometry(0.07, 0.09, 0.13, 2, 0.025), color, 0.74, 0.93, s * 0.98)
    // Door shut lines and handles on the flat of the flank.
    for (const dx of [0.88, -0.1, -1.05]) part(boxG(0.012, 0.24, 0.004), 0x23272c, dx, 0.56, s * 0.861)
    for (const hx of [0.62, -0.38]) part(boxG(0.14, 0.025, 0.012), 0xc9ced4, hx, 0.66, s * 0.864, 1.1)
  }
}

/** Gradient sky dome, unfogged. */
function sky(): THREE.Mesh {
  const g = new THREE.SphereGeometry(140, 32, 16)
  const pos = g.attributes.position
  const col = new Float32Array(pos.count * 3)
  const h = new THREE.Color(SKY_HORIZON)
  const zc = new THREE.Color(SKY_ZENITH)
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, pos.getY(i) / 140)
    c.copy(h).lerp(zc, Math.pow(t, 0.55))
    col.set([c.r, c.g, c.b], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  // Opaque and the farthest thing in the scene, so it is drawn last and the
  // depth test skips every pixel a building already covers.
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }))
  m.userData.noAO = true
  m.name = 'sky'
  return m
}
