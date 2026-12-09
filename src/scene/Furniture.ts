import * as THREE from 'three'
import { buildPartHeap, type PartKind } from './Props.ts'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * Furniture for the shop: a cast-iron column radiator, a low bookcase of
 * real-looking books, a rolled-arm armchair, steel stock shelving with
 * cardboard boxes, parts bins and wire spools, and a little radio.
 *
 * Materials are shared through a small cache so that, once the shop is
 * merged (mergeStatic), each colour costs one draw call however many books
 * or boxes use it.
 */

const matCache = new Map<string, THREE.MeshStandardMaterial>()
function mat(color: number, roughness = 0.7, metalness = 0): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}|${metalness}`
  let m = matCache.get(key)
  if (!m) matCache.set(key, (m = new THREE.MeshStandardMaterial({ color, roughness, metalness })))
  return m
}

/** Small deterministic random generator, so the room looks the same every visit. */
export function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const rbox = (w: number, h: number, d: number, r: number, seg = 2) =>
  new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) * 0.999)

function put(geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo, m)
  o.position.set(x, y, z)
  parent.add(o)
  return o
}

function castAll(g: THREE.Object3D, cast = true): void {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = cast
      o.receiveShadow = true
    }
  })
}

// ── Labels ───────────────────────────────────────────────────────

/**
 * One canvas of printed stock labels; each label is a plane whose UVs pick
 * its cell, so every label in the room shares one material.
 */
const LABELS = ['220Ω', 'LEDs', 'AAA', 'CAPS', '9V', 'MCU', 'WIRE', 'SW', 'BZ', '1kΩ', 'PCB', 'SOLDER', 'FUSES', 'SPARES', 'JUMPERS', '47Ω', 'RED LED', 'BLU LED', 'GRN LED', 'YEL LED', '0.1µF', '100µF']
const LABEL_ROWS = Math.ceil(LABELS.length / 4)
let labelMat: THREE.MeshStandardMaterial | null = null
function labelMaterial(): THREE.MeshStandardMaterial {
  if (labelMat) return labelMat
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 64 * LABEL_ROWS
  const ctx = c.getContext('2d')!
  LABELS.forEach((text, i) => {
    const x = (i % 4) * 128
    const y = Math.floor(i / 4) * 64
    ctx.fillStyle = '#fbf7ee'
    ctx.fillRect(x, y, 128, 64)
    ctx.strokeStyle = '#243447'
    ctx.lineWidth = 3
    ctx.strokeRect(x + 5, y + 5, 118, 54)
    ctx.fillStyle = '#243447'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `bold ${text.length > 5 ? 20 : 26}px sans-serif`
    ctx.fillText(text, x + 64, y + 34)
  })
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  labelMat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 })
  return labelMat
}

/** A label plane facing +z, showing LABELS[i]. */
function label(i: number, w: number, h: number): THREE.Mesh {
  const g = new THREE.PlaneGeometry(w, h)
  const u0 = (i % 4) / 4
  const v1 = 1 - Math.floor(i / 4) / LABEL_ROWS
  const uv = g.attributes.uv
  for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * 0.25, v1 - (1 - uv.getY(k)) / LABEL_ROWS)
  return new THREE.Mesh(g, labelMaterial())
}

// ── Radiator ─────────────────────────────────────────────────────

/**
 * Cast-iron column radiator, painted cream: looped sections on top and
 * bottom headers, feet, a thermostatic valve and pipes into the floor.
 * Origin on the floor at the centre; front faces −z.
 */
export function buildRadiator(width: number): THREE.Group {
  const g = new THREE.Group()
  g.name = 'radiator'
  const paint = mat(0xefebe1, 0.38)
  const chrome = mat(0xd5dae0, 0.25, 1)
  const pitch = 0.062
  const n = Math.max(4, Math.floor(width / pitch))
  const yb = 0.17
  const yt = 0.7
  const rz = 0.024

  // One section: a tube around a stadium (two columns joined top and bottom).
  const path = new THREE.Path()
  path.moveTo(rz, yb)
  path.lineTo(rz, yt)
  path.absarc(0, yt, rz, 0, Math.PI, false)
  path.lineTo(-rz, yb)
  path.absarc(0, yb, rz, Math.PI, Math.PI * 2, false)
  const pts = path.getSpacedPoints(36).slice(0, -1).map((p) => new THREE.Vector3(0, p.y, p.x))
  const section = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 36, 0.0135, 6, true)
  const hub = new THREE.CylinderGeometry(0.021, 0.021, pitch, 12).rotateZ(Math.PI / 2)
  const parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < n; i++) {
    const x = -((n - 1) * pitch) / 2 + i * pitch
    parts.push(section.clone().translate(x, 0, 0))
    parts.push(hub.clone().translate(x, yt + 0.004, 0))
    parts.push(hub.clone().translate(x, yb - 0.004, 0))
  }
  const L = n * pitch
  // Feet under the end sections
  for (const s of [-1, 1]) parts.push(rbox(0.04, 0.16, 0.09, 0.012).translate(s * (L / 2 - pitch * 1.5), 0.08, 0))
  // End caps on the headers
  for (const s of [-1, 1]) for (const y of [yt + 0.004, yb - 0.004]) parts.push(new THREE.CylinderGeometry(0.023, 0.023, 0.008, 14).rotateZ(Math.PI / 2).translate(s * (L / 2 + 0.004), y, 0))
  put(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!, paint, g)

  // Thermostatic valve on the right, lockshield on the left, both piped down.
  const xr = L / 2 + 0.008
  put(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 10).rotateZ(Math.PI / 2), chrome, g, xr + 0.025, yb - 0.004, 0)
  put(new THREE.CylinderGeometry(0.014, 0.014, 0.06, 12), chrome, g, xr + 0.055, yb - 0.01, 0)
  const head = put(new THREE.CylinderGeometry(0.022, 0.022, 0.07, 18), mat(0xf7f6f2, 0.45), g, xr + 0.055, yb + 0.06, 0)
  head.name = 'trv'
  for (let k = 0; k < 4; k++) put(new THREE.TorusGeometry(0.0222, 0.0018, 4, 18).rotateX(Math.PI / 2), mat(0xe3e1da, 0.5), g, xr + 0.055, yb + 0.035 + k * 0.014, 0)
  put(new THREE.CylinderGeometry(0.008, 0.008, 0.02, 10), mat(0xf7f6f2, 0.45), g, xr + 0.055, yb + 0.1, 0)
  put(new THREE.CylinderGeometry(0.0075, 0.0075, yb - 0.04, 10), paint, g, xr + 0.055, (yb - 0.04) / 2, 0)
  put(new THREE.CylinderGeometry(0.017, 0.017, 0.006, 14), chrome, g, xr + 0.055, 0.003, 0)
  const xl = -L / 2 - 0.008
  put(new THREE.CylinderGeometry(0.009, 0.009, 0.04, 10).rotateZ(Math.PI / 2), chrome, g, xl - 0.02, yb - 0.004, 0)
  put(new THREE.CylinderGeometry(0.013, 0.013, 0.05, 12), chrome, g, xl - 0.045, yb - 0.01, 0)
  put(new THREE.CylinderGeometry(0.011, 0.011, 0.018, 12), mat(0xf7f6f2, 0.45), g, xl - 0.045, yb + 0.022, 0)
  put(new THREE.CylinderGeometry(0.0075, 0.0075, yb - 0.04, 10), paint, g, xl - 0.045, (yb - 0.04) / 2, 0)
  put(new THREE.CylinderGeometry(0.017, 0.017, 0.006, 14), chrome, g, xl - 0.045, 0.003, 0)
  // Bleed screw, top left
  put(new THREE.CylinderGeometry(0.005, 0.005, 0.012, 8).rotateZ(Math.PI / 2), chrome, g, -L / 2 - 0.01, yt + 0.004, 0)
  castAll(g)
  return g
}

// ── Books ────────────────────────────────────────────────────────

const COVER_COLORS = [0x2f4a6d, 0x7a2e2a, 0x2e5e4e, 0xc9a24a, 0x4b3a5e, 0xb8563c, 0x1f2b36, 0xd9cdb0, 0x6d7f45, 0x8c3b4f]

export interface BookSpec {
  t: number
  h: number
  d: number
  color: number
}

/**
 * A hardback standing upright: two cover boards, a cream page block set
 * back from the edges and a rounded spine with gilt bands. Origin at the
 * bottom centre; spine faces +z, thickness along x.
 */
export function buildBook({ t, h, d, color }: BookSpec, r: () => number): THREE.Group {
  const g = new THREE.Group()
  const cover = mat(color, 0.62)
  const c = 0.0022
  const over = 0.003
  // Pages: set back from the fore-edge (−z), top and bottom.
  put(new THREE.BoxGeometry(t - 2 * c, h - 2 * over, d - over - 0.008), mat(0xeee4ca, 0.9), g, 0, h / 2, (over - 0.008) / 2)
  for (const s of [-1, 1]) put(new THREE.BoxGeometry(c, h, d - 0.004), cover, g, s * (t / 2 - c / 2), h / 2, -0.002)
  const spine = new RoundedBoxGeometry(t + 0.001, h, 0.01, 2, Math.min(t / 2, 0.005) * 0.999)
  put(spine, cover, g, 0, h / 2, d / 2 - 0.005)
  const band = r() < 0.65 ? mat(0xc9a24a, 0.35, 0.8) : mat(0xefe4cc, 0.7)
  const bandGeo = new THREE.BoxGeometry(t * 0.82, 0.004, 0.002)
  put(bandGeo, band, g, 0, h * 0.86, d / 2 + 0.0002)
  put(bandGeo, band, g, 0, h * 0.14, d / 2 + 0.0002)
  // A title panel in a colour that contrasts with the cover.
  const light = color === 0xc9a24a || color === 0xd9cdb0
  if (r() < 0.6) put(new THREE.BoxGeometry(t * 0.7, h * 0.11, 0.002), mat(light ? 0x7a2e2a : 0xe6d9b8, 0.75), g, 0, h * 0.66, d / 2 + 0.0002)
  return g
}

export function randomBook(r: () => number, size = 1): BookSpec {
  return {
    t: (0.016 + r() * 0.032) * size,
    h: (0.18 + r() * 0.08) * size,
    d: (0.12 + r() * 0.05) * size,
    color: COVER_COLORS[Math.floor(r() * COVER_COLORS.length)],
  }
}

/**
 * Fill a shelf run of `length` (along x, starting at x=0) with upright books,
 * a leaning one at the end and now and then a little lying stack. Spines face
 * +z; the group's origin is the left end of the run, on the shelf surface,
 * at the front (spines flush with z=0). Never taller than `maxH`.
 */
export function buildBookRow(length: number, maxH: number, seed: number): THREE.Group {
  const r = rng(seed)
  const g = new THREE.Group()
  let x = 0
  let stacked = false
  while (x < length - 0.05) {
    if (!stacked && x > length * 0.35 && r() < 0.18) {
      // A lying stack of two or three.
      stacked = true
      let y = 0
      const k = 2 + Math.floor(r() * 2)
      let w = 0
      for (let i = 0; i < k; i++) {
        const b = randomBook(r)
        b.h = Math.min(b.h, length - x - 0.01)
        const book = buildBook(b, r)
        book.rotation.z = -Math.PI / 2
        book.rotation.y = (r() - 0.5) * 0.12
        // On its side: the book now runs from x along +x, spine still at +z.
        book.position.set(x + 0.005, y + b.t / 2, -b.d / 2)
        g.add(book)
        y += b.t
        w = Math.max(w, b.h)
      }
      x += w + 0.012
      continue
    }
    const b = randomBook(r)
    b.h = Math.min(b.h, maxH - 0.01)
    const remaining = length - x
    if (remaining < b.t + 0.02) break
    const book = buildBook(b, r)
    const lean = 0.18 + r() * 0.14
    if (x > 0 && remaining < 0.14 && remaining > b.h * 0.9 * Math.sin(lean) + b.t + 0.01 && r() < 0.75) {
      // Last book leans back onto its neighbour, pivoting on its bottom-left edge.
      const px = x + b.h * 0.9 * Math.sin(lean)
      book.rotation.z = lean
      book.position.set(px + (b.t / 2) * Math.cos(lean), (b.t / 2) * Math.sin(lean), -b.d / 2 + 0.002)
      g.add(book)
      break
    }
    book.position.set(x + b.t / 2, 0, -b.d / 2 + (r() - 0.5) * 0.012)
    book.rotation.y = (r() - 0.5) * 0.03
    g.add(book)
    x += b.t + 0.0015
  }
  return g
}

/** A lying stack of books. Origin bottom centre; spines face +z. */
export function buildBookStack(count: number, seed: number): THREE.Group {
  const r = rng(seed)
  const g = new THREE.Group()
  let y = 0
  for (let i = 0; i < count; i++) {
    const b = randomBook(r)
    const book = buildBook(b, r)
    book.rotation.z = -Math.PI / 2
    book.rotation.y = (r() - 0.5) * 0.25
    book.position.set(-b.h / 2 + (r() - 0.5) * 0.02, y + b.t / 2, 0)
    g.add(book)
    y += b.t
  }
  return g
}

/**
 * Low painted bookcase that sits under a window: two bays of books and a
 * short stack on top. Origin on the floor at the centre; front faces −z.
 */
export function buildLowBookcase(width: number, height: number, depth: number): THREE.Group {
  const g = new THREE.Group()
  g.name = 'bookcase'
  const paint = mat(0x3f5a6e, 0.62)
  const top = mat(0x8a5f3c, 0.5)
  const T = 0.02
  // Carcass
  put(rbox(width + 0.03, T + 0.006, depth + 0.02, 0.004), top, g, 0, height - (T + 0.006) / 2, -0.01)
  for (const s of [-1, 1]) put(new THREE.BoxGeometry(T, height - T, depth), paint, g, s * (width / 2 - T / 2), (height - T) / 2, 0)
  put(new THREE.BoxGeometry(width - 2 * T, height - T, 0.006), mat(0x31475a, 0.7), g, 0, (height - T) / 2, depth / 2 - 0.003)
  put(new THREE.BoxGeometry(width - 2 * T, 0.08, T), paint, g, 0, 0.04, -depth / 2 + T / 2 + 0.01)
  put(new THREE.BoxGeometry(width - 2 * T, T, depth), paint, g, 0, 0.08 + T / 2, 0)
  const mid = 0.08 + T + (height - T - 0.08 - T) / 2
  put(new THREE.BoxGeometry(width - 2 * T, T, depth), paint, g, 0, mid, 0)
  // Centre divider
  put(new THREE.BoxGeometry(T, height - 0.1 - 2 * T, depth - 0.01), paint, g, 0, 0.08 + T + (height - 0.1 - 2 * T) / 2, 0.005)

  const bayW = width / 2 - 1.5 * T - 0.01
  const shelves: Array<[number, number]> = [
    [0.08 + T, mid - T / 2 - 0.08 - T],
    [mid + T / 2, height - T - mid - T / 2],
  ]
  let seed = 11
  for (const [y0, hh] of shelves) {
    for (const s of [-1, 1]) {
      const row = buildBookRow(bayW, hh - 0.012, seed++)
      // The row's spines face +z; the bookcase's front is −z, so turn it round.
      row.rotation.y = Math.PI
      row.position.set(s < 0 ? -T / 2 - 0.006 : width / 2 - T - 0.006, y0, -depth / 2 + 0.006)
      g.add(row)
    }
  }
  const stack = buildBookStack(3, 7)
  stack.rotation.y = Math.PI + 0.2
  stack.position.set(width * 0.3, height, -0.02)
  g.add(stack)
  castAll(g)
  return g
}

// ── Armchair ─────────────────────────────────────────────────────

/** Rolled-arm armchair with tapered legs. Origin on the floor; front faces +x. */
export function buildArmchair(): THREE.Group {
  const g = new THREE.Group()
  g.name = 'armchair'
  const fabric = mat(0xc98a3a, 0.95)
  const fabricDark = mat(0xb27630, 0.95)
  const leg = mat(0x3b2618, 0.45)
  const W = 0.84
  // Plinth
  put(rbox(0.8, 0.2, W, 0.045, 3), fabricDark, g, 0, 0.27, 0)
  // Seat cushion, slightly domed
  const seat = rbox(0.62, 0.14, 0.58, 0.055, 3)
  const p = seat.attributes.position
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) + 0.018 * (1 - (p.getZ(i) / 0.29) ** 2) * (1 - (p.getX(i) / 0.31) ** 2))
  seat.computeVertexNormals()
  put(seat, fabric, g, 0.07, 0.43, 0)
  // Back: frame and a plump cushion, reclined.
  const back = put(rbox(0.17, 0.66, W, 0.07, 3), fabricDark, g, -0.33, 0.65, 0)
  back.rotation.z = 0.1
  const bc = put(rbox(0.15, 0.5, 0.58, 0.065, 3), fabric, g, -0.205, 0.7, 0)
  bc.rotation.z = 0.14
  // Rolled arms
  for (const s of [-1, 1]) {
    put(rbox(0.74, 0.32, 0.12, 0.04, 3), fabricDark, g, 0.02, 0.47, s * (W / 2 - 0.06))
    const roll = put(new THREE.CylinderGeometry(0.075, 0.075, 0.72, 22).rotateZ(Math.PI / 2), fabric, g, 0.04, 0.62, s * (W / 2 - 0.055))
    roll.scale.set(1, 1, 1.12)
    // Scroll face on the front of the arm, with piping round it
    put(new THREE.CylinderGeometry(0.07, 0.07, 0.01, 22).rotateZ(Math.PI / 2), fabricDark, g, 0.403, 0.62, s * (W / 2 - 0.055)).scale.set(1, 1, 1.12)
    put(new THREE.TorusGeometry(0.075, 0.007, 6, 26).rotateY(Math.PI / 2), fabricDark, g, 0.401, 0.62, s * (W / 2 - 0.055)).scale.set(1, 1, 1.12)
    put(rbox(0.014, 0.2, 0.12, 0.006), fabricDark, g, 0.395, 0.48, s * (W / 2 - 0.06))
  }
  // Turned, gently splayed legs, each with a brass cup at its foot.
  const legGeo = new THREE.LatheGeometry(
    [[0.0, 0], [0.012, 0], [0.012, 0.018], [0.0135, 0.022], [0.016, 0.09], [0.02, 0.15], [0.022, 0.16], [0.022, 0.172], [0, 0.172]].map(([r, y]) => new THREE.Vector2(r, y)),
    16,
  )
  const cupGeo = new THREE.CylinderGeometry(0.0135, 0.0135, 0.018, 16)
  const brass = mat(0xc9a24a, 0.3, 1)
  for (const [x, z] of [[-0.31, -0.34], [-0.31, 0.34], [0.31, -0.34], [0.31, 0.34]]) {
    const foot = new THREE.Group()
    foot.position.set(x, 0.172, z)
    foot.rotation.set(-Math.sign(z) * 0.06, 0, Math.sign(x) * 0.06)
    g.add(foot)
    put(legGeo, leg, foot, 0, -0.172, 0)
    put(cupGeo, brass, foot, 0, -0.172 + 0.009, 0)
  }
  // Throw cushion, squashed into the corner against the back and the arm.
  const cushion = rbox(0.11, 0.28, 0.28, 0.05, 3)
  const cp = cushion.attributes.position
  for (let i = 0; i < cp.count; i++) {
    const y = cp.getY(i)
    const z = cp.getZ(i)
    cp.setX(i, cp.getX(i) * (1 - 0.5 * ((y / 0.14) ** 2 + (z / 0.14) ** 2) * 0.5))
  }
  cushion.computeVertexNormals()
  const cu = put(cushion, mat(0x2a7d72, 0.95), g, -0.04, 0.665, 0.125)
  cu.rotation.set(0.05, 0.25, 0.22)
  castAll(g)
  return g
}

// ── Stock shelving ───────────────────────────────────────────────

/** Cardboard carton, taped shut with a label on the front (+x). Origin bottom centre. */
function carton(w: number, h: number, d: number, labelIdx: number, r: () => number): THREE.Group {
  const g = new THREE.Group()
  const cards = [0xc49a6c, 0xb98f62, 0xcfa978]
  const card = mat(cards[Math.floor(r() * cards.length)], 0.92)
  put(rbox(w, h, d, 0.006, 2), card, g, 0, h / 2, 0)
  // Flap seam and tape over it, running front to back across the top
  put(new THREE.BoxGeometry(w + 0.004, 0.002, 0.05), mat(0xd9c49a, 0.4), g, 0, h + 0.0005, 0)
  put(new THREE.BoxGeometry(0.002, 0.06, 0.05), mat(0xd9c49a, 0.4), g, w / 2 + 0.0005, h - 0.03, 0)
  const l = label(labelIdx, Math.min(0.15, d * 0.5), Math.min(0.075, d * 0.25))
  l.rotation.y = Math.PI / 2
  l.position.set(w / 2 + 0.001, h * 0.45, (r() - 0.5) * 0.03)
  g.add(l)
  return g
}

/** An open carton with its flaps up and anti-static bags inside. */
function openCarton(w: number, h: number, d: number): THREE.Group {
  const g = new THREE.Group()
  const card = mat(0xc49a6c, 0.92)
  const inner = mat(0xa98056, 0.95)
  const T = 0.004
  put(new THREE.BoxGeometry(w, T, d), inner, g, 0, T / 2, 0)
  for (const s of [-1, 1]) {
    put(new THREE.BoxGeometry(T, h, d), card, g, s * (w / 2 - T / 2), h / 2, 0)
    put(new THREE.BoxGeometry(w, h, T), card, g, 0, h / 2, s * (d / 2 - T / 2))
  }
  // Flaps, splayed outwards
  for (const s of [-1, 1]) {
    const f = put(new THREE.BoxGeometry(T, w * 0.48, d - 0.01), card, g, s * (w / 2 + 0.03), h + w * 0.2, 0)
    f.rotation.z = -s * 0.55
    const f2 = put(new THREE.BoxGeometry(w - 0.01, d * 0.42, T), card, g, 0, h + d * 0.18, s * (d / 2 + 0.025))
    f2.rotation.x = s * 0.6
  }
  // A loose stack of anti-static bags lying flat, well inside the walls.
  const silver = mat(0x9aa3ad, 0.35, 0.6)
  const zip = mat(0xd0566e, 0.5)
  const tag = mat(0xf3efe6, 0.8)
  const r = rng(5)
  const bw = w * 0.62
  const bd = d * 0.5
  for (let i = 0; i < 14; i++) {
    const bag = new THREE.Group()
    put(rbox(bw, 0.007, bd, 0.003), silver, bag, 0, 0.0035, 0)
    put(new THREE.BoxGeometry(bw - 0.01, 0.0012, 0.006), zip, bag, 0, 0.0074, -bd / 2 + 0.014)
    put(new THREE.BoxGeometry(bw * 0.35, 0.001, bd * 0.3), tag, bag, bw * 0.15, 0.0074, 0.01)
    bag.position.set((r() - 0.5) * 0.02, T + i * 0.0075, (r() - 0.5) * 0.02)
    bag.rotation.y = (r() - 0.5) * 0.3
    g.add(bag)
  }
  return g
}

/** A louvred plastic parts bin, open at the front (+x). Origin bottom centre. */
function partsBin(color: number, fill: PartKind, r: () => number, labelIdx: number): THREE.Group {
  const g = new THREE.Group()
  const plastic = mat(color, 0.45)
  const D = 0.28
  const W = 0.14
  const T = 0.004
  const side = new THREE.Shape()
  side.moveTo(-D / 2, 0)
  side.lineTo(D / 2, 0)
  side.lineTo(D / 2, 0.07)
  side.lineTo(D / 2 - 0.05, 0.08)
  side.lineTo(-D / 2, 0.13)
  side.lineTo(-D / 2, 0)
  const sideGeo = new THREE.ExtrudeGeometry(side, { depth: T, bevelEnabled: false })
  for (const s of [-1, 1]) put(sideGeo, plastic, g, 0, 0, s * (W / 2) - (s > 0 ? T : 0))
  put(new THREE.BoxGeometry(D, T, W), plastic, g, 0, T / 2, 0)
  put(new THREE.BoxGeometry(T, 0.13, W), plastic, g, -D / 2 + T / 2, 0.065, 0)
  put(new THREE.BoxGeometry(T, 0.07, W), plastic, g, D / 2 - T / 2, 0.035, 0)
  // Hanging lip on the front with a label window
  put(new THREE.BoxGeometry(0.02, 0.012, W), plastic, g, D / 2 + 0.006, 0.072, 0)
  const l = label(labelIdx, W * 0.6, 0.03)
  l.rotation.y = Math.PI / 2
  l.position.set(D / 2 + 0.0005, 0.04, 0)
  g.add(l)
  // Contents: a drift of real parts, deeper at the back.
  const heap = buildPartHeap(fill, 44, D - 0.06, W - 0.035, 0.03, Math.floor(r() * 1000))
  heap.position.set(-0.01, T, 0)
  g.add(heap)
  return g
}

/** Wire spool standing on its flange. Origin bottom centre. */
function spool(color: number): THREE.Group {
  const g = new THREE.Group()
  const flange = mat(0x22262c, 0.5)
  put(new THREE.CylinderGeometry(0.045, 0.045, 0.006, 20), flange, g, 0, 0.003, 0)
  put(new THREE.CylinderGeometry(0.045, 0.045, 0.006, 20), flange, g, 0, 0.069, 0)
  put(new THREE.CylinderGeometry(0.036, 0.036, 0.06, 20), mat(color, 0.4), g, 0, 0.036, 0)
  put(new THREE.CylinderGeometry(0.012, 0.012, 0.074, 10), mat(0x15181c, 0.5), g, 0, 0.037, 0)
  return g
}

/** Little valve-radio look: cream case, cloth grille, dial and carry handle. Front faces +x. */
export function buildRadio(): THREE.Group {
  const g = new THREE.Group()
  const shell = mat(0xc8553d, 0.4)
  const cream = mat(0xefe4cc, 0.55)
  const chrome = mat(0xd5dae0, 0.25, 1)
  put(rbox(0.13, 0.17, 0.3, 0.025, 3), shell, g, 0, 0.085, 0)
  put(rbox(0.01, 0.13, 0.26, 0.008), cream, g, 0.062, 0.085, 0)
  // Grille: cloth disc behind chrome bars
  put(new THREE.CylinderGeometry(0.05, 0.05, 0.006, 24).rotateZ(Math.PI / 2), mat(0x6a5440, 0.95), g, 0.068, 0.085, -0.055)
  put(new THREE.TorusGeometry(0.05, 0.004, 6, 28).rotateY(Math.PI / 2), chrome, g, 0.07, 0.085, -0.055)
  for (const dy of [-0.025, 0, 0.025]) put(new THREE.BoxGeometry(0.004, 0.004, Math.sqrt(0.05 ** 2 - dy ** 2) * 2), chrome, g, 0.072, 0.085 + dy, -0.055)
  // Dial window and needle
  put(new THREE.BoxGeometry(0.004, 0.045, 0.085), mat(0xf6e7b8, 0.4), g, 0.069, 0.11, 0.065)
  put(new THREE.BoxGeometry(0.004, 0.04, 0.0025), mat(0xb8321f, 0.5), g, 0.0715, 0.11, 0.05)
  // Knobs
  for (const dz of [0.04, 0.09]) put(new THREE.CylinderGeometry(0.014, 0.016, 0.014, 16).rotateZ(Math.PI / 2), mat(0x3b2618, 0.4), g, 0.075, 0.05, dz)
  // Handle
  put(new THREE.TorusGeometry(0.09, 0.006, 6, 24, Math.PI), chrome, g, 0, 0.17, 0).rotation.y = Math.PI / 2
  return g
}

/**
 * Steel stock shelving: angle uprights, braced back, boards with steel
 * front beams, cartons, parts bins, wire spools and binders. The top shelf
 * is left clear apart from a radio at its +z end; its height is returned as
 * `topY` so the caller can add a plant. Origin on the floor at the centre;
 * front faces +x; length along z.
 */
export function buildShelving(length = 1.2, depth = 0.42): { group: THREE.Group; topY: number } {
  const g = new THREE.Group()
  g.name = 'shelving'
  const steel = mat(0x3c4a48, 0.5, 0.45)
  const board = mat(0xb48a5c, 0.7)
  const r = rng(31)
  const levels = 5
  const H = 2.1
  // Angle uprights: an L of two flats at each corner
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (depth / 2 - 0.015)
      const z = sz * (length / 2 - 0.015)
      put(new THREE.BoxGeometry(0.032, H, 0.003), steel, g, x, H / 2, z + sz * 0.0145)
      put(new THREE.BoxGeometry(0.003, H, 0.032), steel, g, x + sx * 0.0145, H / 2, z)
    }
  }
  // Cross bracing on the back
  const diag = Math.hypot(length, H / 2)
  for (const [y, s] of [[H * 0.25, 1], [H * 0.25, -1], [H * 0.75, 1], [H * 0.75, -1]]) {
    const b = put(new THREE.BoxGeometry(0.002, diag, 0.018), steel, g, -depth / 2 + 0.002, y, 0)
    b.rotation.x = s * Math.atan2(length, H / 2)
  }
  let topY = 0
  for (let i = 0; i < levels; i++) {
    const y = 0.14 + i * 0.46
    topY = y + 0.0125
    put(new THREE.BoxGeometry(depth - 0.01, 0.022, length - 0.01), board, g, 0, y, 0)
    // Steel beams front and back under the board
    for (const sx of [-1, 1]) put(new THREE.BoxGeometry(0.004, 0.035, length), steel, g, sx * (depth / 2 - 0.004), y - 0.006, 0)
    const top = y + 0.011
    if (i === 4) {
      const radio = buildRadio()
      radio.position.set(0.02, top, length / 2 - 0.22)
      radio.rotation.y = -0.12
      g.add(radio)
      continue
    }
    if (i === 0) {
      const a = carton(0.34, 0.3, 0.42, 13, r)
      a.position.set(0, top, -0.34)
      g.add(a)
      const o = openCarton(0.32, 0.22, 0.36)
      o.position.set(0.0, top, 0.24)
      o.rotation.y = 0.05
      g.add(o)
    } else if (i === 1) {
      const fills: PartKind[] = ['led-red', 'led-blue', 'resistor', 'led-green', 'led-yellow', 'ceramic', 'electrolytic']
      const colors = [0x2f6fb5, 0x2f6fb5, 0xc8553d, 0x2f6fb5, 0xd9a22a, 0x2f6fb5, 0xc8553d]
      for (let k = 0; k < 7; k++) {
        // Each label names what is in its bin.
        const b = partsBin(colors[k], fills[k], r, [16, 17, 0, 18, 19, 20, 21][k])
        b.position.set(depth / 2 - 0.15, top, -length / 2 + 0.1 + k * 0.165)
        g.add(b)
      }
    } else if (i === 2) {
      const a = carton(0.32, 0.26, 0.34, 2, r)
      a.position.set(0, top, -0.38)
      g.add(a)
      const b = carton(0.3, 0.2, 0.3, 4, r)
      b.position.set(0.02, top, -0.03)
      b.rotation.y = 0.04
      g.add(b)
      // Ring binders / manuals
      const row = buildBookRow(0.3, 0.3, 77)
      row.rotation.y = Math.PI / 2
      row.position.set(depth / 2 - 0.02, top, length / 2 - 0.02)
      g.add(row)
    } else if (i === 3) {
      ;[0xc0392b, 0x1c1f24, 0x2f9e5a, 0xe8c547].forEach((c, k) => {
        const s = spool(c)
        s.position.set(0.1 - (k % 2) * 0.12, top, -0.48 + k * 0.1)
        g.add(s)
      })
      const a = carton(0.34, 0.24, 0.38, 5, r)
      a.position.set(0, top, 0.08)
      g.add(a)
      const b = carton(0.26, 0.16, 0.24, 11, r)
      b.position.set(0.03, top, 0.42)
      b.rotation.y = -0.06
      g.add(b)
    }
  }
  castAll(g)
  return { group: g, topY }
}
