import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { lcdTexture, openSignTexture, solderLcdTexture } from './shopTextures.ts'

/**
 * Detailed props for the shop: the desk chair, the tools on the pegboard,
 * a trailing pothos, a succulent, the door's OPEN sign and the desk lamp's
 * shade. Each builder returns a group with its origin documented; meshes
 * cast and receive shadows unless noted.
 */

const std = (color: number, roughness = 0.6, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })

const chrome = std(0xc9d0d7, 0.3, 1)
const steel = std(0xb9c0c8, 0.32, 1)
const blackPlastic = std(0x1c1f24, 0.55)

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  parent.add(m)
  return m
}

function shadows(g: THREE.Object3D, cast = true): void {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = cast
      o.receiveShadow = true
    }
  })
}

const rbox = (w: number, h: number, d: number, r: number, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) * 0.999)

/** Bend a geometry around the y axis: z shifts by −k·x² (edges come forward). */
function bend(g: THREE.BufferGeometry, k: number): THREE.BufferGeometry {
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - k * p.getX(i) * p.getX(i))
  g.computeVertexNormals()
  return g
}

function tube(points: THREE.Vector3[], radius: number, mat: THREE.Material, parent: THREE.Object3D, segs = 24, radial = 8): THREE.Mesh {
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segs, radius, radial)
  return mesh(g, mat, parent)
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

// ── Desk chair ───────────────────────────────────────────────────

/** Task chair; origin on the floor under the gas lift, front facing −z. */
export function buildDeskChair(): THREE.Group {
  const g = new THREE.Group()
  g.name = 'desk-chair'
  const fabric = std(0x6d7a8a, 0.92)
  const shell = std(0x464d57, 0.5)
  const accent = std(0xff6b4a, 0.55)

  // Five-star base: tapered legs from a hub, twin-wheel casters.
  mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.06, 20), shell, g, 0, 0.11, 0)
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 10
    const arm = new THREE.Group()
    arm.rotation.y = a
    g.add(arm)
    const legGeo = rbox(0.29, 0.034, 0.048, 0.014)
    // Taper toward the tip and drop it slightly.
    const p = legGeo.attributes.position
    for (let k = 0; k < p.count; k++) {
      const t = (p.getX(k) + 0.145) / 0.29
      p.setY(k, p.getY(k) * (1 - 0.3 * t) - 0.035 * t)
      p.setZ(k, p.getZ(k) * (1 - 0.35 * t))
    }
    legGeo.computeVertexNormals()
    mesh(legGeo, shell, arm, 0.17, 0.115, 0)
    mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.03, 10), chrome, arm, 0.3, 0.075, 0)
    const caster = new THREE.Group()
    caster.position.set(0.3, 0, 0)
    caster.rotation.y = 0.6 + i
    arm.add(caster)
    mesh(rbox(0.04, 0.025, 0.03, 0.008), blackPlastic, caster, -0.012, 0.062, 0)
    for (const s of [-1, 1]) {
      const wheel = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.016, 20), blackPlastic, caster, -0.018, 0.03, s * 0.011)
      wheel.rotation.x = Math.PI / 2
    }
  }
  // Gas lift: sleeve and chrome piston.
  mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.2, 20), shell, g, 0, 0.22, 0)
  mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 16), chrome, g, 0, 0.38, 0)
  // Tilt mechanism and lever.
  mesh(rbox(0.2, 0.045, 0.24, 0.015), std(0x2b2f36, 0.45, 0.4), g, 0, 0.475, 0.02)
  const lever = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.14, 8), chrome, g, 0.16, 0.47, -0.03)
  lever.rotation.z = Math.PI / 2 - 0.15
  mesh(new THREE.SphereGeometry(0.014, 12, 10).scale(1.6, 1, 1), blackPlastic, g, 0.235, 0.46, -0.03)

  // Seat: a plastic pan and a domed cushion with a waterfall front.
  mesh(rbox(0.5, 0.035, 0.48, 0.015), shell, g, 0, 0.51, 0.01)
  const cushion = rbox(0.48, 0.08, 0.46, 0.038, 5)
  const cp = cushion.attributes.position
  for (let k = 0; k < cp.count; k++) {
    const x = cp.getX(k) / 0.24
    const z = cp.getZ(k) / 0.23
    if (cp.getY(k) > 0) cp.setY(k, cp.getY(k) + 0.014 * Math.max(0, 1 - x * x) * Math.max(0, 1 - z * z))
    // Front edge rolls down.
    if (z < -0.85) cp.setY(k, cp.getY(k) - 0.012 * (-0.85 - z) * 6)
  }
  cushion.computeVertexNormals()
  mesh(cushion, fabric, g, 0, 0.565, 0.01)
  // Seams around the cushion.
  const seam = mesh(new THREE.TorusGeometry(1, 0.0035, 6, 48), std(0x2c323a, 0.9), g, 0, 0.585, 0.01)
  seam.scale.set(0.232, 0.222, 1)
  seam.rotation.x = Math.PI / 2

  // Back: a curved spine from under the seat to a bent, upholstered back.
  tube([v(0, 0.48, 0.1), v(0, 0.49, 0.25), v(0, 0.56, 0.31), v(0, 0.69, 0.33)], 0.02, shell, g, 20, 10)
  const back = new THREE.Group()
  back.position.set(0, 0.88, 0.3)
  back.rotation.x = 0.12
  g.add(back)
  // Mounting plate where the spine meets the back, so its end is never seen.
  mesh(rbox(0.11, 0.15, 0.035, 0.01), shell, back, 0, -0.19, 0.05)
  const pad = bend(rbox(0.44, 0.46, 0.055, 0.026, 5), 0.5)
  mesh(pad, fabric, back, 0, 0, 0)
  const backShell = bend(rbox(0.46, 0.48, 0.03, 0.014, 4), 0.5)
  mesh(backShell, shell, back, 0, 0, 0.03)
  const stripe = bend(rbox(0.4, 0.022, 0.006, 0.003, 2), 0.5)
  mesh(stripe, accent, back, 0, 0.17, 0.047)
  // Lumbar ridge.
  const lumbar = bend(rbox(0.38, 0.06, 0.02, 0.01, 3), 0.5)
  mesh(lumbar, fabric, back, 0, -0.1, -0.03)

  // Armrests: bracket under the seat, upright, padded top.
  for (const s of [-1, 1]) {
    mesh(rbox(0.09, 0.022, 0.05, 0.008), shell, g, s * 0.215, 0.49, 0.05)
    mesh(rbox(0.032, 0.2, 0.05, 0.012), shell, g, s * 0.265, 0.585, 0.05)
    mesh(rbox(0.072, 0.03, 0.25, 0.014), blackPlastic, g, s * 0.265, 0.7, 0.03)
  }
  shadows(g)
  return g
}

// ── Pegboard tools ───────────────────────────────────────────────

/** Tools hung on the pegboard. `z` is the board's front face; x/y are world. */
export function buildPegboardTools(z: number): THREE.Group {
  const g = new THREE.Group()
  g.name = 'pegboard-tools'

  /** An L-shaped peg hook sticking out of the board. */
  const hook = (x: number, y: number, len = 0.04) => {
    tube([v(x, y, z), v(x, y - 0.004, z + len * 0.6), v(x, y + 0.003, z + len), v(x, y + 0.012, z + len + 0.004)], 0.0022, chrome, g, 10, 6)
  }

  // Screwdrivers standing in a metal rack.
  const rackX = -0.81
  const rackY = 1.75
  mesh(rbox(0.4, 0.012, 0.06, 0.004), std(0x5b6470, 0.4, 0.7), g, rackX, rackY, z + 0.03)
  for (const s of [-1, 1]) mesh(rbox(0.012, 0.05, 0.012, 0.003), std(0x5b6470, 0.4, 0.7), g, rackX + s * 0.18, rackY - 0.02, z + 0.006)
  const handleCols = [0xe5484d, 0xf2c14e, 0x2a9d8f, 0x3d5a80, 0xe07a5f]
  const profile = [
    [0.0, 0.0],
    [0.0062, 0.0],
    [0.0075, 0.008],
    [0.0105, 0.014],
    [0.0128, 0.03],
    [0.0124, 0.06],
    [0.0132, 0.078],
    [0.0118, 0.092],
    [0.0075, 0.1],
    [0.0, 0.102],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const handleGeo = new THREE.LatheGeometry(profile, 24)
  handleCols.forEach((c, i) => {
    const x = rackX - 0.14 + i * 0.07
    const sd = new THREE.Group()
    sd.position.set(x, rackY + 0.006, z + 0.03)
    g.add(sd)
    mesh(handleGeo, std(c, 0.28, 0, { transparent: false }), sd)
    // Rubber grip band and end cap.
    mesh(new THREE.CylinderGeometry(0.0134, 0.0134, 0.026, 24), std(0x22262b, 0.8), sd, 0, 0.045, 0)
    mesh(new THREE.CylinderGeometry(0.009, 0.0075, 0.008, 16), std(0x22262b, 0.6), sd, 0, 0.0005, 0)
    const len = 0.1 + (i % 3) * 0.025
    mesh(new THREE.CylinderGeometry(0.0032, 0.0032, len, 10), chrome, sd, 0, -len / 2, 0)
    if (i % 2 === 0) {
      // Flat blade
      const tip = mesh(new THREE.BoxGeometry(0.0075, 0.014, 0.0016), chrome, sd, 0, -len - 0.006, 0)
      tip.scale.set(1, 1, 1)
    } else {
      mesh(new THREE.ConeGeometry(0.0035, 0.012, 4), chrome, sd, 0, -len - 0.005, 0).rotation.x = Math.PI
    }
  })

  // Pliers: two crossing halves with dipped grips.
  const pliers = (x: number, y: number, color: number, spread: number, nose: boolean) => {
    const p = new THREE.Group()
    p.position.set(x, y, z + 0.034)
    g.add(p)
    const grip = std(color, 0.45)
    for (const s of [-1, 1]) {
      const half = new THREE.Group()
      half.position.z = s * 0.0035
      p.add(half)
      // Jaw: a tapered bevelled blade above the pivot.
      const jaw = new THREE.Shape()
      const tipW = nose ? 0.0018 : 0.004
      jaw.moveTo(-0.008, -0.012)
      jaw.lineTo(0.008, -0.012)
      jaw.lineTo(0.0035 + tipW / 2, nose ? 0.07 : 0.05)
      jaw.lineTo(-0.0005, nose ? 0.072 : 0.052)
      jaw.closePath()
      const jg = new THREE.ExtrudeGeometry(jaw, { depth: 0.004, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 2 })
      jg.translate(0, 0, -0.002)
      const jm = mesh(jg, steel, half)
      jm.scale.x = s
      jm.rotation.z = s * 0.03
      // Handle: steel root then a dipped grip, curving out.
      const pts = [v(0, -0.006, 0), v(-s * 0.008, -0.04, 0), v(-s * (0.012 + spread), -0.09, 0), v(-s * (0.014 + spread * 1.4), -0.15, 0)]
      tube(pts.slice(0, 3), 0.0045, steel, half, 12, 8)
      const curve = new THREE.CatmullRomCurve3(pts)
      const gripPts = curve.getPoints(16).filter((q) => q.y < -0.035)
      tube(gripPts, 0.0068, grip, half, 20, 10)
      mesh(new THREE.SphereGeometry(0.0068, 10, 8), grip, half).position.copy(gripPts[gripPts.length - 1])
    }
    const rivet = mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.014, 16), chrome, p)
    rivet.rotation.x = Math.PI / 2
    hook(x, y + 0.01)
  }
  pliers(-0.52, 1.62, 0xe5484d, 0.01, false)
  pliers(-0.4, 1.62, 0x3d5a80, 0.006, true)

  // Wire spools on a dowel.
  const dowelMat = std(0xc8a27a, 0.6)
  const dowel = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.52, 10), dowelMat, g, 0.1, 1.82, z + 0.06)
  dowel.rotation.z = Math.PI / 2
  for (const dx of [-0.25, 0.25]) mesh(rbox(0.014, 0.05, 0.06, 0.004), std(0x2f343c, 0.45, 0.6), g, 0.1 + dx, 1.82, z + 0.03)
  const spoolProfile = [
    [0.008, -0.03],
    [0.045, -0.03],
    [0.046, -0.027],
    [0.045, -0.024],
    [0.019, -0.024],
    [0.019, 0.024],
    [0.045, 0.024],
    [0.046, 0.027],
    [0.045, 0.03],
    [0.008, 0.03],
  ].map(([a, b]) => new THREE.Vector2(a, b))
  const spoolGeo = new THREE.LatheGeometry(spoolProfile, 28)
  ;[0xe5484d, 0x1d1f24, 0xf2c14e, 0x2f7bff, 0x35a96a].forEach((c, i) => {
    const x = -0.09 + i * 0.095
    const sp = new THREE.Group()
    sp.position.set(x, 1.82, z + 0.06)
    sp.rotation.z = Math.PI / 2
    g.add(sp)
    mesh(spoolGeo, std(0x2b3038, 0.5), sp)
    mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.047, 28), std(c, 0.4), sp)
    // Fine winding lines.
    for (let k = -2; k <= 2; k++) mesh(new THREE.TorusGeometry(0.036, 0.0009, 4, 32), std(c, 0.6, 0, { color: new THREE.Color(c).multiplyScalar(0.7) }), sp, 0, k * 0.009, 0).rotation.x = Math.PI / 2
    tube([v(x, 1.79, z + 0.093), v(x + 0.01, 1.73, z + 0.085), v(x - 0.008, 1.68 - i * 0.01, z + 0.075), v(x - 0.002, 1.655 - i * 0.012, z + 0.074)], 0.0022, std(c, 0.45), g, 20, 6)
  })

  // Multimeter in a yellow holster, with leads and probes.
  const mm = new THREE.Group()
  mm.position.set(0.62, 1.53, z + 0.027)
  mm.rotation.z = 0.04
  g.add(mm)
  mesh(rbox(0.092, 0.17, 0.042, 0.016, 4), std(0xf2c14e, 0.62), mm)
  mesh(rbox(0.074, 0.15, 0.01, 0.006, 3), std(0x2b2f36, 0.45), mm, 0, 0, 0.019)
  mesh(rbox(0.064, 0.038, 0.004, 0.003, 2), std(0x15181c, 0.3), mm, 0, 0.046, 0.0245)
  mesh(new THREE.PlaneGeometry(0.056, 0.03), new THREE.MeshStandardMaterial({ map: lcdTexture(), roughness: 0.35 }), mm, 0, 0.046, 0.0268)
  for (let k = 0; k < 4; k++) mesh(rbox(0.012, 0.007, 0.004, 0.002, 2), std([0x3d5a80, 0xf4f1ea, 0xf4f1ea, 0xe5484d][k], 0.5), mm, -0.022 + k * 0.0147, 0.017, 0.025)
  const dialRing = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.003, 32), std(0x3a3f46, 0.5), mm, 0, -0.022, 0.025)
  dialRing.rotation.x = Math.PI / 2
  const dial = mesh(new THREE.CylinderGeometry(0.019, 0.02, 0.01, 24), std(0x15181c, 0.5), mm, 0, -0.022, 0.029)
  dial.rotation.x = Math.PI / 2
  mesh(rbox(0.005, 0.03, 0.006, 0.002, 2), std(0xf4f1ea, 0.5), mm, 0, -0.022, 0.034).rotation.z = 0.7
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI * 0.8 + (k / 9) * Math.PI * 1.6
    mesh(new THREE.BoxGeometry(0.0012, 0.004, 0.001), std(0xf4f1ea, 0.5), mm, Math.sin(a) * 0.03, -0.022 + Math.cos(a) * 0.03, 0.0247).rotation.z = -a
  }
  const jacks: Array<[number, number]> = [
    [-0.022, 0x15181c],
    [0.0, 0x15181c],
    [0.022, 0xd2353a],
  ]
  for (const [jx, jc] of jacks) {
    const j = mesh(new THREE.TorusGeometry(0.0055, 0.002, 8, 16), std(jc, 0.4), mm, jx, -0.062, 0.025)
    j.rotation.set(0, 0, 0)
  }
  hook(0.62, 1.64)
  // Leads: from the jacks, looping down, probes clipped beside the meter.
  const leadFrom = (jx: number) => mm.localToWorld(new THREE.Vector3(jx, -0.062, 0.03))
  mm.updateMatrixWorld(true)
  g.updateMatrixWorld(true)
  for (const [jx, c, px] of [[0.0, 0x1d1f24, 0.705], [0.022, 0xd2353a, 0.725]] as const) {
    const a = leadFrom(jx)
    const pts = [a, v(a.x, a.y - 0.05, a.z + 0.012), v(a.x + 0.02, a.y - 0.17, a.z + 0.02), v(px - 0.01, 1.3, z + 0.03), v(px, 1.36, z + 0.026)]
    tube(pts, 0.0028, std(c, 0.5), g, 30, 6)
    // Probe: plug end at the top, finger guard, body and needle.
    const probe = new THREE.Group()
    probe.position.set(px, 1.36, z + 0.026)
    g.add(probe)
    mesh(new THREE.CylinderGeometry(0.0058, 0.0048, 0.075, 14), std(c, 0.45), probe, 0, 0.04, 0)
    mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.004, 16), std(c, 0.45), probe, 0, 0.08, 0)
    mesh(new THREE.CylinderGeometry(0.0012, 0.0016, 0.03, 8), chrome, probe, 0, 0.097, 0)
  }
  hook(0.715, 1.47, 0.03)

  // Scissors: bevelled loop handles and blades.
  const sc = new THREE.Group()
  sc.position.set(0.9, 1.66, z + 0.03)
  sc.rotation.z = 0.08
  g.add(sc)
  const loopMat = std(0x2a9d8f, 0.4)
  for (const s of [-1, 1]) {
    const half = new THREE.Group()
    half.rotation.z = s * 0.06
    half.position.z = s * 0.0025
    sc.add(half)
    const ring = new THREE.Shape()
    ring.absellipse(0, 0, 0.021, 0.015, 0, Math.PI * 2, false, 0)
    const hole = new THREE.Path()
    hole.absellipse(0, 0, 0.014, 0.009, 0, Math.PI * 2, true, 0)
    ring.holes.push(hole)
    const rg = new THREE.ExtrudeGeometry(ring, { depth: 0.004, bevelEnabled: true, bevelSize: 0.0018, bevelThickness: 0.0018, bevelSegments: 3, curveSegments: 24 })
    rg.translate(0, 0, -0.002)
    const rm = mesh(rg, loopMat, half, s * 0.018, -0.052, 0)
    rm.rotation.z = s * 0.5
    mesh(rbox(0.008, 0.03, 0.004, 0.0015, 2), loopMat, half, s * 0.008, -0.026, 0).rotation.z = s * 0.3
    const blade = new THREE.Shape()
    blade.moveTo(-0.004, -0.012)
    blade.lineTo(0.004, -0.012)
    blade.lineTo(0.0015, 0.085)
    blade.lineTo(-0.001, 0.08)
    blade.closePath()
    const bg = new THREE.ExtrudeGeometry(blade, { depth: 0.0015, bevelEnabled: true, bevelSize: 0.0008, bevelThickness: 0.0006, bevelSegments: 1 })
    const bm = mesh(bg, chrome, half, 0, 0, 0)
    bm.scale.x = s
  }
  mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.01, 12), chrome, sc).rotation.x = Math.PI / 2
  hook(0.9, 1.69)

  // Shelf of part jars along the bottom of the board.
  const shelfWood = std(0xc8a27a, 0.6)
  mesh(rbox(1.1, 0.02, 0.1, 0.004), shelfWood, g, -0.45, 1.1, z + 0.05)
  mesh(rbox(1.1, 0.03, 0.008, 0.003), shelfWood, g, -0.45, 1.115, z + 0.098)
  for (const s of [-1, 1]) mesh(rbox(0.015, 0.06, 0.09, 0.003), shelfWood, g, -0.45 + s * 0.5, 1.07, z + 0.045)
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xf4f8fb, roughness: 0.06, transparent: true, opacity: 0.32 })
  const jarGeo = new THREE.LatheGeometry(
    [
      [0.0, 0.0],
      [0.028, 0.0],
      [0.031, 0.006],
      [0.031, 0.07],
      [0.026, 0.078],
      [0.026, 0.085],
    ].map(([a, b]) => new THREE.Vector2(a, b)),
    24,
  )
  const lid = std(0x2b3038, 0.4)
  JAR_CONTENTS.forEach((kind, i) => {
    const jx = -0.92 + i * 0.15
    const jar = mesh(jarGeo, glass, g, jx, 1.11, z + 0.05)
    jar.userData.noAO = true
    jar.renderOrder = 2
    const pile = buildPartPile(kind, 26 + (i % 3) * 4, 0.021, 0.04, 100 + i)
    pile.position.set(jx, 1.116, z + 0.05)
    g.add(pile)
    mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.014, 24), lid, g, jx, 1.202, z + 0.05)
  })
  shadows(g)
  for (const o of g.children) if ((o as THREE.Mesh).material === glass) o.castShadow = false
  g.traverse((o) => {
    if (o.userData.pile) o.traverse((c) => (c.castShadow = false))
  })
  return g
}

// ── Jars of parts ────────────────────────────────────────────────

export type PartKind = 'led-red' | 'led-yellow' | 'led-blue' | 'led-green' | 'resistor' | 'electrolytic' | 'ceramic'
const JAR_CONTENTS: PartKind[] = ['led-red', 'led-yellow', 'led-blue', 'led-green', 'resistor', 'electrolytic', 'ceramic']

function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

const leadMat = std(0xc9ced4, 0.3, 1)
let partGeos: Record<string, THREE.BufferGeometry> | null = null
/** Geometry for one part of each kind, split by material, built once (parts are a touch over life size). */
function partGeometry(): Record<string, THREE.BufferGeometry> {
  if (partGeos) return partGeos
  const leg = (x: number, len: number) => new THREE.CylinderGeometry(0.00045, 0.00045, len, 3).translate(x, -len / 2, 0)
  const ledBody = mergeGeometries([
    new THREE.CylinderGeometry(0.0034, 0.0034, 0.0012, 10).translate(0, 0.0006, 0),
    new THREE.CylinderGeometry(0.0029, 0.0029, 0.0048, 10).translate(0, 0.0036, 0),
    new THREE.SphereGeometry(0.0029, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.006, 0),
  ].map((x) => (x.index ? x.toNonIndexed() : x)))!
  const ledLegs = mergeGeometries([leg(-0.0012, 0.02), leg(0.0012, 0.017)])!
  const resBody = mergeGeometries([
    new THREE.CapsuleGeometry(0.0019, 0.0055, 2, 8).rotateZ(Math.PI / 2),
  ])!
  const resBands = mergeGeometries([-0.0022, -0.0008, 0.0006, 0.0024].map((x) => new THREE.CylinderGeometry(0.00205, 0.00205, 0.0007, 8).rotateZ(Math.PI / 2).translate(x, 0, 0)))!
  const resLegs = new THREE.CylinderGeometry(0.00045, 0.00045, 0.03, 3).rotateZ(Math.PI / 2)
  const capBody = new THREE.CylinderGeometry(0.0034, 0.0034, 0.009, 12).translate(0, 0.0045, 0)
  const capTop = new THREE.CylinderGeometry(0.0031, 0.0031, 0.0004, 12).translate(0, 0.0091, 0)
  const capLegs = mergeGeometries([leg(-0.0012, 0.012), leg(0.0012, 0.01)])!
  const ceramicBody = new THREE.SphereGeometry(0.0028, 10, 6).scale(1, 1.05, 0.45).translate(0, 0.0028, 0)
  partGeos = { ledBody, ledLegs, resBody, resBands, resLegs, capBody, capTop, capLegs, ceramicBody }
  return partGeos
}

/**
 * A loose heap of one kind of part, piled inside a jar of `radius` up to
 * `height`. Origin on the jar floor.
 */
function buildPartPile(kind: PartKind, count: number, radius: number, height: number, seed: number): THREE.Group {
  const r = seeded(seed)
  const geo = partGeometry()
  const g = new THREE.Group()
  g.userData.pile = true
  const ledColor: Record<string, number> = { 'led-red': 0xe0302a, 'led-yellow': 0xf2c330, 'led-blue': 0x3d7bff, 'led-green': 0x2fb35e }
  const bodyMats: Record<string, THREE.Material> = {}
  const body = (c: number, rough = 0.3) => (bodyMats[c] ??= std(c, rough))
  for (let i = 0; i < count; i++) {
    const part = new THREE.Group()
    if (kind.startsWith('led')) {
      part.add(new THREE.Mesh(geo.ledBody, body(ledColor[kind], 0.22)))
      part.add(new THREE.Mesh(geo.ledLegs, leadMat))
    } else if (kind === 'resistor') {
      part.add(new THREE.Mesh(geo.resBody, body(r() < 0.75 ? 0xd9c08e : 0x6f9fc9, 0.55)))
      part.add(new THREE.Mesh(geo.resBands, body(0x7a2a1d, 0.6)))
      part.add(new THREE.Mesh(geo.resLegs, leadMat))
    } else if (kind === 'electrolytic') {
      part.add(new THREE.Mesh(geo.capBody, body(r() < 0.7 ? 0x1f3f8a : 0x1c1f24, 0.4)))
      part.add(new THREE.Mesh(geo.capTop, leadMat))
      part.add(new THREE.Mesh(geo.capLegs, leadMat))
    } else {
      part.add(new THREE.Mesh(geo.ceramicBody, body(0xd9902a, 0.45)))
      part.add(new THREE.Mesh(geo.capLegs, leadMat))
    }
    // Pile: more parts low down, a rounded heap on top.
    const t = i / count
    const a = r() * Math.PI * 2
    const rad = Math.sqrt(r()) * radius * (1 - 0.35 * t)
    const y = 0.003 + height * Math.pow(t, 0.8) * (1 - 0.5 * (rad / radius) ** 2)
    part.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad)
    part.rotation.set(r() * Math.PI * 2, r() * Math.PI * 2, r() * Math.PI * 2)
    g.add(part)
  }
  return g
}

/**
 * A drift of one kind of part across the floor of a parts bin, deeper at the
 * back (−x). `len` runs along x, `width` along z. Origin on the bin floor.
 */
export function buildPartHeap(kind: PartKind, count: number, len: number, width: number, height: number, seed: number): THREE.Group {
  const g = buildPartPile(kind, count, 1, 1, seed)
  const r = seeded(seed + 101)
  for (const part of g.children) {
    const u = r()
    const x = (u * u - 0.5) * len
    const depth = height * (0.25 + 0.75 * (1 - u)) * r()
    part.position.set(x, 0.003 + depth, (r() - 0.5) * width)
    part.scale.setScalar(1.4)
  }
  return g
}

// ── Plants ───────────────────────────────────────────────────────

function heartLeaf(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(0, 0.1)
  s.bezierCurveTo(0.22, -0.08, 0.62, 0.22, 0.42, 0.6)
  s.bezierCurveTo(0.3, 0.8, 0.12, 0.92, 0, 1)
  s.bezierCurveTo(-0.12, 0.92, -0.3, 0.8, -0.42, 0.6)
  s.bezierCurveTo(-0.62, 0.22, -0.22, -0.08, 0, 0.1)
  const g = new THREE.ShapeGeometry(s, 10)
  // Fold along the midrib and curl the tip back a little.
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    p.setZ(i, Math.abs(x) * 0.35 - y * y * 0.18)
  }
  g.computeVertexNormals()
  return g
}

/**
 * Trailing pothos in a white pot. Origin at the pot's base; vines spill
 * towards +x and hang down over an edge `edge` metres away.
 */
export function buildPothos(edge: number, hang = 0.55, seed = 5): THREE.Group {
  let s = seed
  const r = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
  const g = new THREE.Group()
  g.name = 'pothos'
  const potGeo = new THREE.LatheGeometry(
    [
      [0.0, 0.0],
      [0.055, 0.0],
      [0.06, 0.004],
      [0.07, 0.1],
      [0.078, 0.104],
      [0.078, 0.118],
      [0.072, 0.12],
      [0.068, 0.11],
    ].map(([a, b]) => new THREE.Vector2(a, b)),
    32,
  )
  mesh(potGeo, std(0xf3eee4, 0.35), g)
  mesh(new THREE.CylinderGeometry(0.067, 0.067, 0.006, 24), std(0x3b2a1e, 0.95), g, 0, 0.104, 0)

  const leafGeo = heartLeaf()
  const leafMats = [std(0x3f8f4a, 0.55, 0, { side: THREE.DoubleSide }), std(0x5aa356, 0.5, 0, { side: THREE.DoubleSide }), std(0x6fae4f, 0.5, 0, { side: THREE.DoubleSide })]
  const stemMat = std(0x587a3a, 0.7)
  const out = new THREE.Vector3(1, 0, 0)

  const placeLeaf = (at: THREE.Vector3, dir: THREE.Vector3, size: number) => {
    const y = dir.clone().normalize()
    const zAxis = out.clone().addScaledVector(y, -out.dot(y)).normalize()
    if (zAxis.lengthSq() < 0.01) zAxis.set(0, 0, 1)
    const x = new THREE.Vector3().crossVectors(y, zAxis).normalize()
    const leaf = new THREE.Mesh(leafGeo, leafMats[Math.floor(r() * leafMats.length)])
    leaf.matrixAutoUpdate = false
    leaf.matrix.makeBasis(x, y, zAxis).scale(new THREE.Vector3(size, size, size)).setPosition(at)
    g.add(leaf)
  }

  // A crown of leaves on short stems around the soil.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r() * 0.4
    const base = v(Math.cos(a) * 0.025, 0.105, Math.sin(a) * 0.025)
    const tip = v(Math.cos(a) * 0.07, 0.17 + r() * 0.05, Math.sin(a) * 0.07)
    tube([base, base.clone().lerp(tip, 0.5).add(v(0, 0.02, 0)), tip], 0.0022, stemMat, g, 8, 5)
    placeLeaf(tip, v(Math.cos(a), 0.9, Math.sin(a)), 0.05 + r() * 0.015)
  }
  // Vines that spill over the shelf edge and hang.
  for (let i = 0; i < 7; i++) {
    const a = -1.2 + (i / 6) * 2.4 + (r() - 0.5) * 0.3
    const len = hang * (0.45 + r() * 0.65)
    const side = Math.sin(a) * (0.08 + r() * 0.18)
    const pts = [
      v(Math.cos(a) * 0.03, 0.105, Math.sin(a) * 0.03),
      v(Math.cos(a) * 0.075, 0.15, Math.sin(a) * 0.075),
      v(edge * 0.6, 0.03, side * 0.7),
      v(edge + 0.012, 0.0, side),
      v(edge + 0.03, -len * 0.4, side + (r() - 0.5) * 0.05),
      v(edge + 0.02 + (r() - 0.5) * 0.03, -len * 0.75, side + (r() - 0.5) * 0.06),
      v(edge + 0.03, -len, side + (r() - 0.5) * 0.06),
    ]
    const curve = new THREE.CatmullRomCurve3(pts)
    mesh(new THREE.TubeGeometry(curve, 60, 0.002, 5), stemMat, g)
    const total = curve.getLength()
    let t = 0.09 / total
    let k = 0
    while (t < 1) {
      const p = curve.getPointAt(t)
      const tan = curve.getTangentAt(t)
      const sideV = new THREE.Vector3().crossVectors(tan, out).normalize().multiplyScalar(k % 2 ? 1 : -1)
      const dir = sideV.multiplyScalar(0.9).addScaledVector(tan, 0.6).add(v(0, 0.15, 0))
      const size = 0.05 * (1 - t * 0.45) * (0.85 + r() * 0.3)
      placeLeaf(p.clone().addScaledVector(sideV.normalize(), 0.006), dir, size)
      t += (0.045 + r() * 0.02) / total
      k++
    }
  }
  shadows(g)
  return g
}

/** Echeveria rosette in a terracotta pot; origin at the pot's base. */
export function buildSucculent(): THREE.Group {
  const g = new THREE.Group()
  g.name = 'succulent'
  const pot = new THREE.LatheGeometry(
    [
      [0, 0],
      [0.038, 0],
      [0.048, 0.055],
      [0.054, 0.058],
      [0.054, 0.072],
      [0.048, 0.072],
      [0.046, 0.064],
    ].map(([a, b]) => new THREE.Vector2(a, b)),
    28,
  )
  mesh(pot, std(0xc8693f, 0.85), g)
  mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.004, 20), std(0x4a3426, 0.95), g, 0, 0.064, 0)
  // A thick, pointed, spoon-shaped leaf along +z.
  const leaf = new THREE.SphereGeometry(1, 14, 10)
  const p = leaf.attributes.position
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i)
    const t = (z + 1) / 2
    const w = 0.012 * (0.55 + 0.75 * Math.sin(Math.PI * Math.min(1, t * 1.15)))
    const taper = t > 0.85 ? 1 - (t - 0.85) * 4.5 : 1
    p.setXYZ(i, p.getX(i) * w * Math.max(0.15, taper), p.getY(i) * 0.0055 * Math.max(0.25, taper) + t * t * 0.004, (z + 1) * 0.016)
  }
  leaf.computeVertexNormals()
  const rings = [
    { n: 5, tilt: 0.35, scale: 0.7, col: 0x9cc6b2 },
    { n: 8, tilt: 0.75, scale: 0.95, col: 0x8bb9a3 },
    { n: 11, tilt: 1.15, scale: 1.15, col: 0x7aa892 },
  ]
  let k = 0
  for (const ring of rings) {
    const mat = std(ring.col, 0.55, 0, { emissive: 0x3a1a20, emissiveIntensity: 0.05 })
    for (let i = 0; i < ring.n; i++) {
      const a = (i / ring.n) * Math.PI * 2 + k * 0.4
      const m = new THREE.Mesh(leaf, mat)
      m.position.set(0, 0.066, 0)
      m.rotation.set(0, a, 0, 'YXZ')
      m.rotateX(-(Math.PI / 2 - ring.tilt))
      m.scale.setScalar(ring.scale)
      g.add(m)
    }
    k++
  }
  // Pink blush on the tips: tiny caps where the outer leaves end.
  shadows(g)
  return g
}

// ── Door sign ────────────────────────────────────────────────────

/** "OPEN" sign on a cord from a suction cup; origin at the cup, sign faces +x. */
export function buildOpenSign(): THREE.Group {
  const g = new THREE.Group()
  g.name = 'open-sign'
  const sign = new THREE.Mesh(new RoundedBoxGeometry(0.004, 0.1, 0.22, 2, 0.0019), [
    std(0xe5484d, 0.5),
    std(0xe5484d, 0.5),
    std(0xe5484d, 0.5),
    std(0xe5484d, 0.5),
    std(0xe5484d, 0.5),
    std(0xe5484d, 0.5),
  ])
  sign.position.set(0, -0.16, 0)
  g.add(sign)
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.1), new THREE.MeshStandardMaterial({ map: openSignTexture(), roughness: 0.5, transparent: true }))
  face.position.set(0.0025, -0.16, 0)
  face.rotation.y = Math.PI / 2
  g.add(face)
  const cord = std(0xe9e3d6, 0.8)
  for (const s of [-1, 1]) {
    const a = v(0, -0.004, 0)
    const b = v(0, -0.112, s * 0.09)
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, a.distanceTo(b), 5), cord)
    c.position.copy(a).add(b).multiplyScalar(0.5)
    c.quaternion.setFromUnitVectors(v(0, 1, 0), b.clone().sub(a).normalize())
    g.add(c)
  }
  const cup = new THREE.Mesh(new THREE.SphereGeometry(0.012, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0xe8eef2, roughness: 0.2, transparent: true, opacity: 0.6 }))
  // The cup sits on the glass, which is 13 mm behind the sign (−x).
  cup.rotation.z = -Math.PI / 2
  cup.position.x = -0.013
  cup.userData.noAO = true
  g.add(cup)
  mesh(new THREE.SphereGeometry(0.004, 8, 6), std(0xd4a94a, 0.3, 1), g, -0.002, -0.002, 0)
  shadows(g)
  return g
}

// ── Desk lamp shade ──────────────────────────────────────────────

/**
 * An enamelled bell shade, open end along −y, with an off-white inside and
 * a bulb. Origin at the neck (the joint end).
 */
export function buildLampShade(color: number): THREE.Group {
  const g = new THREE.Group()
  g.name = 'lamp-shade'
  const profile = [
    [0.0, 0.012],
    [0.016, 0.01],
    [0.02, 0.0],
    [0.024, -0.014],
    [0.034, -0.034],
    [0.052, -0.064],
    [0.066, -0.09],
    [0.07, -0.1],
  ].map(([a, b]) => new THREE.Vector2(a, b))
  // With the profile running top to bottom, the lathe's front faces point
  // into the bell: the back faces are the outside.
  const geo = new THREE.LatheGeometry(profile, 40)
  const outer = mesh(geo, std(color, 0.35, 0.1, { side: THREE.BackSide }), g)
  outer.castShadow = true
  const inner = mesh(geo, std(0xfaf4e6, 0.6, 0, { side: THREE.FrontSide, emissive: 0xffe6b8, emissiveIntensity: 0.35 }), g)
  inner.castShadow = false
  const rim = mesh(new THREE.TorusGeometry(0.07, 0.0028, 8, 48), std(color, 0.35, 0.1), g, 0, -0.1, 0)
  rim.rotation.x = Math.PI / 2
  // Bulb socket and bulb.
  mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 16), std(0x2b2f36, 0.5), g, 0, -0.018, 0)
  const bulb = mesh(new THREE.SphereGeometry(0.022, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.95, 1.5) }), g, 0, -0.05, 0)
  bulb.scale.set(1, 1.15, 1)
  bulb.name = 'lamp-bulb'
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.receiveShadow = true
  })
  return g
}

// ── Whiteboard marker ────────────────────────────────────────────

/** A dry-wipe marker lying along z: barrel, coloured cap with a clip, end plug. Origin at its middle. */
export function buildMarker(color: number): THREE.Group {
  const g = new THREE.Group()
  const ink = std(color, 0.45)
  const barrel = std(0xeeeeea, 0.4)
  const along = (geo: THREE.BufferGeometry) => geo.rotateX(Math.PI / 2)
  // Barrel with a printed colour band.
  mesh(along(new THREE.CylinderGeometry(0.0085, 0.0085, 0.085, 16)), barrel, g, 0, 0, -0.008)
  mesh(along(new THREE.CylinderGeometry(0.0087, 0.0087, 0.03, 16)), ink, g, 0, 0, -0.01)
  // End plug.
  mesh(along(new THREE.CylinderGeometry(0.0075, 0.0082, 0.008, 16)), ink, g, 0, 0, -0.0545)
  // Cap: wider, rounded end, with a clip along the top.
  mesh(along(new THREE.CylinderGeometry(0.0095, 0.0095, 0.04, 16)), ink, g, 0, 0, 0.053)
  mesh(new THREE.SphereGeometry(0.0095, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), ink, g, 0, 0, 0.073)
  mesh(rbox(0.004, 0.004, 0.034, 0.0015), ink, g, 0, 0.0105, 0.05)
  return g
}

// ── Soldering station ────────────────────────────────────────────

/**
 * Soldering station: a control unit with a temperature readout and dial,
 * the iron resting in a spring holder, and a tray with a damp sponge.
 * Origin on the desk at the unit's centre; the front faces +z. The holder
 * sits to the unit's right (+x).
 */
export function buildSolderStation(): THREE.Group {
  const g = new THREE.Group()
  g.name = 'solder-station'
  const case_ = std(0x2f6fb5, 0.45)
  const dark = std(0x1d2128, 0.5)
  const W = 0.1
  const H = 0.07
  const D = 0.11
  mesh(rbox(W, H, D, 0.008), case_, g, 0, H / 2, 0)
  mesh(rbox(W - 0.008, H - 0.008, 0.004, 0.002), dark, g, 0, H / 2, D / 2)
  // Readout and dial on the front panel.
  mesh(new THREE.PlaneGeometry(0.05, 0.025), new THREE.MeshBasicMaterial({ map: solderLcdTexture(), toneMapped: false }), g, -0.012, H * 0.62, D / 2 + 0.0025)
  const dial = mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.012, 20).rotateX(Math.PI / 2), std(0xe8e2d6, 0.4), g, 0.026, H * 0.36, D / 2 + 0.008)
  dial.rotation.z = 0.6
  mesh(new THREE.BoxGeometry(0.0025, 0.009, 0.002), std(0xd0392b, 0.5), dial, 0, 0.005, 0.0062)
  // Power rocker and the iron's socket.
  mesh(rbox(0.012, 0.016, 0.006, 0.002), std(0xd0392b, 0.5), g, -0.03, H * 0.3, D / 2 + 0.004)
  mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 16).rotateX(Math.PI / 2), chrome, g, -0.008, H * 0.3, D / 2 + 0.005)
  // Rubber feet.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.004, 10), dark, g, sx * (W / 2 - 0.012), 0.002, sz * (D / 2 - 0.012))

  // Holder: weighted base, a sponge tray, and a coiled spring tilted toward the user.
  const holder = new THREE.Group()
  holder.position.set(W / 2 + 0.055, 0, 0)
  g.add(holder)
  mesh(rbox(0.075, 0.014, 0.12, 0.005), dark, holder, 0, 0.007, 0)
  mesh(rbox(0.06, 0.012, 0.05, 0.004), std(0x3a3f47, 0.4, 0.4), holder, 0, 0.018, -0.03)
  mesh(rbox(0.05, 0.008, 0.04, 0.004), std(0xf2c94c, 0.95), holder, 0, 0.026, -0.03)
  const tilt = 0.75
  const axis = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt))
  const foot = new THREE.Vector3(0, 0.03, 0.005)
  // A post holds the spring up off the base.
  mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 8), chrome, holder, 0, 0.022, 0.005)
  const helix: THREE.Vector3[] = []
  const turns = 7
  const len = 0.075
  const side = new THREE.Vector3(1, 0, 0)
  const up = new THREE.Vector3().crossVectors(axis, side).negate()
  for (let i = 0; i <= turns * 16; i++) {
    const t = i / (turns * 16)
    const a = t * turns * Math.PI * 2
    const r = 0.012 + t * 0.006
    helix.push(
      foot.clone().addScaledVector(axis, t * len).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r),
    )
  }
  mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix), turns * 24, 0.0014, 6), chrome, holder, 0, 0, 0)

  // The iron sits in the spring, handle out of the top.
  const iron = new THREE.Group()
  iron.position.copy(foot).addScaledVector(axis, 0.01)
  iron.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis)
  holder.add(iron)
  mesh(new THREE.CylinderGeometry(0.0022, 0.0035, 0.05, 10), steel, iron, 0, 0.025, 0)
  mesh(new THREE.ConeGeometry(0.0022, 0.012, 10).rotateX(Math.PI), steel, iron, 0, -0.006, 0)
  mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 12), dark, iron, 0, 0.056, 0)
  mesh(new THREE.CylinderGeometry(0.009, 0.0075, 0.085, 16), std(0x2a2e36, 0.6), iron, 0, 0.104, 0)
  for (let k = 0; k < 4; k++) mesh(new THREE.TorusGeometry(0.0088, 0.0012, 6, 16).rotateX(Math.PI / 2), blackPlastic, iron, 0, 0.075 + k * 0.008, 0)
  mesh(new THREE.CylinderGeometry(0.004, 0.0075, 0.018, 12), blackPlastic, iron, 0, 0.155, 0)

  // Cable from the socket round to the end of the handle.
  const handleEnd = iron.position.clone().addScaledVector(axis, 0.164).add(holder.position)
  tube(
    [
      v(-0.008, H * 0.3, D / 2 + 0.008),
      v(-0.01, 0.006, D / 2 + 0.05),
      v(0.05, 0.004, D / 2 + 0.09),
      v(handleEnd.x + 0.01, 0.03, handleEnd.z + 0.03),
      handleEnd,
    ],
    0.0022,
    blackPlastic,
    g,
    48,
    6,
  )
  shadows(g)
  return g
}

/** A reel of solder wire standing on its flange, a loose end trailing off. Origin on the desk. */
export function buildSolderReel(): THREE.Group {
  const g = new THREE.Group()
  const flange = std(0x2a3a8f, 0.5)
  const R = 0.03
  mesh(new THREE.CylinderGeometry(R, R, 0.004, 24), flange, g, 0, 0.002, 0)
  mesh(new THREE.CylinderGeometry(R, R, 0.004, 24), flange, g, 0, 0.038, 0)
  // Wound wire: a ridged lathe so it reads as coils, not a plain can.
  const pts: THREE.Vector2[] = []
  for (let i = 0; i <= 32; i++) {
    const y = 0.004 + (i / 32) * 0.032
    pts.push(new THREE.Vector2(0.023 + Math.abs(Math.sin(i * Math.PI * 0.5)) * 0.0012, y))
  }
  mesh(new THREE.LatheGeometry(pts, 28), std(0xc5ccd3, 0.3, 1), g, 0, 0, 0)
  mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.042, 12), std(0x111318, 0.5), g, 0, 0.021, 0)
  // Label on the top flange.
  mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.0012, 20), std(0xf2e9d0, 0.6), g, 0, 0.0406, 0)
  tube([v(R * 0.75, 0.024, R * 0.6), v(0.04, 0.01, 0.04), v(0.07, 0.0012, 0.05), v(0.1, 0.0012, 0.035)], 0.0009, std(0xc5ccd3, 0.3, 1), g, 24, 5)
  shadows(g)
  return g
}
