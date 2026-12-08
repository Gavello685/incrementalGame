import * as THREE from 'three'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { makePegboardTexture, makeWoodTexture } from './textures.ts'
import {
  blindTexture,
  boxLabelTexture,
  clockFaceTexture,
  ohmsLawTexture,
  plankTexture,
  plasterTexture,
  resistorChartTexture,
  rugTexture,
  shopSignTexture,
  streetBackdropTexture,
  streetGroundTexture,
  streetTreesTexture,
  whiteboardTexture,
} from './shopTextures.ts'

/**
 * The workshop around the desk: plank floor and rug, plaster walls with a
 * wainscot, two deep-set windows onto a painted street (with parallax
 * layers, roller blinds and radiators), a door, shelving, a reading nook,
 * a desk chair, a pegboard of tools, posters, a whiteboard and a clock.
 *
 * Room extents (m): x −3.3…4.3, z −0.95…3.6, ceiling 2.9. The front wall
 * (with the windows) is the only wall that casts sun shadows, so daylight
 * falls through the windows onto the floor.
 */
export const ROOM = { x0: -3.3, x1: 4.3, z0: -0.95, z1: 3.6, h: 2.9 }

/** Window openings in the front wall: [x from, x to]. */
export const WINDOWS: Array<[number, number]> = [[-2.3, -0.6], [0.55, 2.35]]
export const WIN_Y0 = 0.9
export const WIN_Y1 = 2.35

export interface Shop {
  root: THREE.Group
  /** Per-frame: clock hands follow the real time, blinds sway a touch. */
  update(dt: number): void
}

type Mat = THREE.Material

const std = (color: number, roughness = 0.7, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })

export function buildShop(): Shop {
  RectAreaLightUniformsLib.init()
  const root = new THREE.Group()
  root.name = 'shop'
  const { x0, x1, z0, z1, h } = ROOM
  const W = x1 - x0
  const D = z1 - z0
  const cx = (x0 + x1) / 2
  const cz = (z0 + z1) / 2
  const T = 0.14

  /** Add to the room; furniture casts shadows, architecture only receives. */
  const add = <O extends THREE.Object3D>(o: O, cast = false, parent: THREE.Object3D = root): O => {
    o.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        c.castShadow = cast
        c.receiveShadow = true
      }
    })
    parent.add(o)
    return o
  }
  const box = (
    w: number,
    hh: number,
    d: number,
    mat: Mat | Mat[],
    x: number,
    y: number,
    z: number,
    cast = false,
    parent: THREE.Object3D = root,
  ) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat)
    m.position.set(x, y, z)
    return add(m, cast, parent)
  }
  const cyl = (rt: number, rb: number, hh: number, mat: Mat, x: number, y: number, z: number, cast = true, seg = 20, parent: THREE.Object3D = root) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, hh, seg), mat)
    m.position.set(x, y, z)
    return add(m, cast, parent)
  }

  // ── Materials ────────────────────────────────────────────────
  const plaster = plasterTexture()
  /** Plaster sized to the piece it covers, so the grain keeps one scale. */
  const wallMat = (width: number, height = h) => {
    const t = plaster.clone()
    t.needsUpdate = true
    t.repeat.set(width / 2.2, height / 2.2)
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 })
  }
  const trim = std(0xf6f1e7, 0.5)
  const wainscot = std(0x3f5a6e, 0.75)
  const skirtMat = std(0x7a5b40, 0.6)
  const wood = new THREE.MeshStandardMaterial({ map: makeWoodTexture(), roughness: 0.55 })
  const darkMetal = std(0x2f343c, 0.45, 0.6)
  const steel = std(0xc9cfd6, 0.3, 1)
  const brass = std(0xd4a94a, 0.3, 1)

  // ── Floor, rug, ceiling ──────────────────────────────────────
  const planks = plankTexture()
  planks.repeat.set(W / 1.2, D / 1.2)
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ map: planks, roughness: 0.48, envMapIntensity: 0.7 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.set(cx, 0, cz)
  add(floor)

  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(2.5, 0.008, 1.8),
    [std(0x2a4f53, 0.95), std(0x2a4f53, 0.95), new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 0.95 }), std(0x2a4f53), std(0x2a4f53), std(0x2a4f53)],
  )
  rug.position.set(0.05, 0.004, 0.55)
  add(rug)

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), std(0xf3efe8, 0.95))
  ceiling.rotation.x = Math.PI / 2
  ceiling.position.set(cx, h, cz)
  add(ceiling, true)
  // A roof slab above the ceiling so no sunlight leaks in over the walls.
  box(W + 1, 0.1, D + 1, std(0x333333), cx, h + 0.08, cz, true)
  const beamMat = new THREE.MeshStandardMaterial({ map: makeWoodTexture(), color: 0xa98262, roughness: 0.7 })
  for (let x = x0 + 1.1; x < x1; x += 1.7) box(0.14, 0.2, D, beamMat, x, h - 0.1, cz)

  // Hanging light panels: the glow is boosted above 1 so it blooms.
  const panelGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.65, 1.4) })
  for (const [px, pz] of [[-0.3, 0.45], [2.1, 0.2], [-1.9, 2.0], [1.4, 2.3]]) {
    box(1.04, 0.04, 0.34, darkMetal, px, h - 0.42, pz, true)
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.28), panelGlow)
    p.rotation.x = Math.PI / 2
    p.position.set(px, h - 0.442, pz)
    add(p)
    for (const s of [-1, 1]) cyl(0.003, 0.003, 0.4, darkMetal, px + s * 0.42, h - 0.2, pz, false, 6)
  }

  // ── Walls ────────────────────────────────────────────────────
  // Back wall
  box(W + 2 * T, h, T, wallMat(W), cx, h / 2, z0 - T / 2, true)
  // Left wall
  box(T, h, D + 2 * T, wallMat(D), x0 - T / 2, h / 2, cz, true)
  // Right wall with a door opening
  const doorZ = 2.3
  const doorW = 0.95
  const doorH = 2.12
  box(T, h, doorZ - doorW / 2 - (z0 - T), wallMat(2.8), x1 + T / 2, h / 2, (z0 - T + doorZ - doorW / 2) / 2)
  box(T, h, z1 + T - (doorZ + doorW / 2), wallMat(0.9), x1 + T / 2, h / 2, (doorZ + doorW / 2 + z1 + T) / 2)
  box(T, h - doorH, doorW, wallMat(doorW, h - doorH), x1 + T / 2, doorH + (h - doorH) / 2, doorZ)

  // Front wall with window openings: these pieces cast the sun's shadow.
  let cursor = x0 - T
  for (const [wa, wb] of WINDOWS) {
    box(wa - cursor, h, T, wallMat(wa - cursor), (cursor + wa) / 2, h / 2, z1 + T / 2, true)
    box(wb - wa, WIN_Y0, T, wallMat(wb - wa, WIN_Y0), (wa + wb) / 2, WIN_Y0 / 2, z1 + T / 2, true)
    box(wb - wa, h - WIN_Y1, T, wallMat(wb - wa, h - WIN_Y1), (wa + wb) / 2, WIN_Y1 + (h - WIN_Y1) / 2, z1 + T / 2, true)
    cursor = wb
  }
  box(x1 + T - cursor, h, T, wallMat(x1 + T - cursor), (cursor + x1 + T) / 2, h / 2, z1 + T / 2, true)

  // Wainscot, chair rail and skirting around the room.
  const runs: Array<[number, number, number, number]> = [
    [W, cx, z0, 0],
    [D, x0, cz, Math.PI / 2],
    [D, x1, cz, Math.PI / 2],
  ]
  for (const [len, x, z, ry] of runs) {
    const inward = ry === 0 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(x === x0 ? 1 : -1, 0, 0)
    const place = (o: THREE.Mesh, depth: number, y: number) => {
      o.position.set(x, y, z).addScaledVector(inward, depth / 2)
      o.rotation.y = ry
      add(o)
    }
    place(new THREE.Mesh(new THREE.BoxGeometry(len, 0.86, 0.012), wainscot), 0.012, 0.43)
    place(new THREE.Mesh(new THREE.BoxGeometry(len, 0.04, 0.035), trim), 0.035, 0.88)
    place(new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.03), skirtMat), 0.03, 0.06)
  }
  // Front wall: wainscot only between the windows (below the sills).
  {
    let c0 = x0
    const segs: Array<[number, number]> = []
    for (const [wa, wb] of WINDOWS) {
      segs.push([c0, wa])
      segs.push([wa, wb])
      c0 = wb
    }
    segs.push([c0, x1])
    for (const [a, b] of segs) {
      const len = b - a
      const mx = (a + b) / 2
      box(len, 0.86, 0.012, wainscot, mx, 0.43, z1 - 0.006)
      box(len, 0.04, 0.035, trim, mx, 0.88, z1 - 0.0175)
      box(len, 0.12, 0.03, skirtMat, mx, 0.06, z1 - 0.015)
    }
  }

  buildWindows(add, box, cyl, trim, wood, darkMetal)
  buildStreet(add)
  buildDoor(add, box, trim, brass, x1, doorZ, doorW, doorH)

  // ── Back wall: sign, pegboard of tools, posters, notice board ──
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshStandardMaterial({ map: shopSignTexture(), roughness: 0.6 }))
  sign.position.set(0, 2.42, z0 + 0.016)
  add(sign)
  box(1.26, 0.36, 0.02, darkMetal, 0, 2.42, z0 + 0.0)

  const peg = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 1.1, 0.012),
    new THREE.MeshStandardMaterial({ map: makePegboardTexture(), roughness: 0.9 }),
  )
  peg.position.set(0, 1.5, z0 + 0.03)
  add(peg)
  for (const [w, hh, x, y] of [[2.36, 0.04, 0, 2.07], [2.36, 0.04, 0, 0.93], [0.04, 1.18, -1.17, 1.5], [0.04, 1.18, 1.17, 1.5]]) {
    box(w, hh, 0.04, wood, x, y, z0 + 0.03)
  }
  buildPegboardTools(add, box, cyl, z0 + 0.045, darkMetal, steel)

  const poster = (tex: THREE.Texture, x: number, y: number) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.7), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }))
    p.position.set(x, y, z0 + 0.022)
    add(p)
    box(0.54, 0.74, 0.02, std(0x2b3038, 0.5), x, y, z0 + 0.01)
  }
  poster(resistorChartTexture(), -1.75, 1.55)
  poster(ohmsLawTexture(), 1.7, 1.55)

  const cork = box(0.9, 0.6, 0.02, std(0xb98a5a, 0.95), 3.35, 1.6, z0 + 0.01)
  cork.name = 'notice-board'
  const notes = [0xffe98a, 0xa8e6cf, 0xffb3a7, 0xbfd7ff, 0xffe98a]
  notes.forEach((c, i) => {
    const n = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), std(c, 0.9))
    n.position.set(3.03 + i * 0.15, 1.5 + (i % 2) * 0.2, z0 + 0.022)
    n.rotation.z = (i - 2) * 0.08
    add(n)
    cyl(0.008, 0.008, 0.01, std(0xe5484d, 0.4), n.position.x, n.position.y + 0.055, z0 + 0.028, false, 10).rotation.x = Math.PI / 2
  })

  // ── Left wall: shelving with stock, reading nook ─────────────
  buildShelving(add, box, wood, darkMetal, x0 + 0.24, 0.55)
  const nookLight = buildReadingNook(add, box, cyl, wood, darkMetal, x0)
  root.add(nookLight)

  // ── Right wall: whiteboard, clock ────────────────────────────
  const wb = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.8), new THREE.MeshStandardMaterial({ map: whiteboardTexture(), roughness: 0.25, envMapIntensity: 0.6 }))
  wb.position.set(x1 - 0.026, 1.45, 0.55)
  wb.rotation.y = -Math.PI / 2
  add(wb)
  box(0.02, 0.84, 1.34, std(0xb8bec6, 0.3, 0.8), x1 - 0.01, 1.45, 0.55)
  box(0.05, 0.02, 1.0, std(0xb8bec6, 0.3, 0.8), x1 - 0.03, 1.04, 0.55)
  for (const [c, dz] of [[0x1d4ed8, -0.2], [0xdc2626, -0.1], [0x111827, 0.05]] as const) {
    const m = cyl(0.007, 0.007, 0.11, std(c, 0.5), x1 - 0.04, 1.06, 0.55 + dz, true, 10)
    m.rotation.x = Math.PI / 2
  }

  const clock = new THREE.Group()
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.19, 40), new THREE.MeshStandardMaterial({ map: clockFaceTexture(), roughness: 0.5 }))
  clock.add(face)
  clock.add(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.016, 10, 40), darkMetal))
  const handMat = std(0x243447)
  const hand = (len: number, w: number) => {
    const pivot = new THREE.Group()
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.004), handMat)
    m.position.y = len / 2 - 0.02
    pivot.add(m)
    pivot.position.z = 0.008
    clock.add(pivot)
    return pivot
  }
  const hourHand = hand(0.1, 0.014)
  const minuteHand = hand(0.15, 0.009)
  const secondHand = hand(0.16, 0.003)
  ;(secondHand.children[0] as THREE.Mesh).material = std(0xe5484d)
  clock.position.set(x1 - 0.02, 2.25, 0.55)
  clock.rotation.y = -Math.PI / 2
  add(clock)

  // ── Packing table by the right window ────────────────────────
  const tX = 3.4
  const tZ = 3.05
  box(1.3, 0.04, 0.62, wood, tX, 0.86, tZ, true)
  box(1.22, 0.02, 0.54, wood, tX, 0.25, tZ, true)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.04, 0.84, 0.04, darkMetal, tX + sx * 0.6, 0.42, tZ + sz * 0.26, true)
  const cardboard = std(0xc19a6b, 0.9)
  const tapeStripe = std(0xd9c48a, 0.5)
  const parcel = (w: number, hh: number, d: number, x: number, y: number, z: number, ry = 0) => {
    const g = new THREE.Group()
    box(w, hh, d, cardboard, 0, hh / 2, 0, true, g)
    box(w + 0.002, 0.002, 0.05, tapeStripe, 0, hh + 0.001, 0, false, g)
    g.position.set(x, y, z)
    g.rotation.y = ry
    root.add(g)
  }
  parcel(0.34, 0.22, 0.26, tX - 0.35, 0.88, tZ, 0.1)
  parcel(0.24, 0.15, 0.2, tX + 0.08, 0.88, tZ - 0.08, -0.2)
  parcel(0.3, 0.2, 0.24, tX - 0.2, 0.26, tZ)
  parcel(0.26, 0.18, 0.22, tX + 0.25, 0.26, tZ + 0.02, 0.3)
  const tape = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.018, 10, 24), std(0xd9c48a, 0.4))
  tape.rotation.x = Math.PI / 2
  tape.position.set(tX + 0.42, 0.9, tZ + 0.08)
  add(tape, true)

  // ── Desk chair ────────────────────────────────────────────────
  const chair = buildChair(add, box, cyl, darkMetal)
  chair.position.set(0.1, 0, 0.82)
  chair.rotation.y = 0.18
  root.add(chair)

  // ── Window light: soft daylight panels at each opening ───────
  for (const [wa, wb2] of WINDOWS) {
    // Kept clear of the sill so the board doesn't flare white.
    const y0 = WIN_Y0 + 0.15
    const rect = new THREE.RectAreaLight(0xe4eeff, 1.5, wb2 - wa, WIN_Y1 - y0)
    rect.position.set((wa + wb2) / 2, (y0 + WIN_Y1) / 2, z1 - 0.05)
    rect.lookAt((wa + wb2) / 2, (y0 + WIN_Y1) / 2, z1 - 5)
    root.add(rect)
  }

  return {
    root,
    update() {
      const d = new Date()
      const s = d.getSeconds() + d.getMilliseconds() / 1000
      const m = d.getMinutes() + s / 60
      const hr = (d.getHours() % 12) + m / 60
      secondHand.rotation.z = -(Math.floor(s) / 60) * Math.PI * 2
      minuteHand.rotation.z = -(m / 60) * Math.PI * 2
      hourHand.rotation.z = -(hr / 12) * Math.PI * 2
    },
  }
}

type AddFn = <O extends THREE.Object3D>(o: O, cast?: boolean, parent?: THREE.Object3D) => O
type BoxFn = (
  w: number,
  h: number,
  d: number,
  mat: Mat | Mat[],
  x: number,
  y: number,
  z: number,
  cast?: boolean,
  parent?: THREE.Object3D,
) => THREE.Mesh
type CylFn = (
  rt: number,
  rb: number,
  h: number,
  mat: Mat,
  x: number,
  y: number,
  z: number,
  cast?: boolean,
  seg?: number,
  parent?: THREE.Object3D,
) => THREE.Mesh

function buildWindows(add: AddFn, box: BoxFn, cyl: CylFn, trim: Mat, wood: Mat, darkMetal: Mat): void {
  const { z1 } = ROOM
  const T = 0.14
  const wh = WIN_Y1 - WIN_Y0
  const ym = (WIN_Y0 + WIN_Y1) / 2
  const frame = std(0xf8f5ee, 0.45)
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.04,
    metalness: 0,
    transparent: true,
    opacity: 0.1,
    envMapIntensity: 1.2,
    depthWrite: false,
  })
  glassMat.userData.noAO = true
  const blindMat = new THREE.MeshStandardMaterial({
    map: blindTexture(),
    roughness: 0.9,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.96,
  })
  const radiatorMat = std(0xf2f0ea, 0.4, 0.2)

  WINDOWS.forEach(([wa, wb], wi) => {
    const ww = wb - wa
    const xm = (wa + wb) / 2

    // Reveals: the opening's sides, head and stone sill inside the wall.
    box(0.02, wh, T, trim, wa + 0.01, ym, z1 + T / 2)
    box(0.02, wh, T, trim, wb - 0.01, ym, z1 + T / 2)
    box(ww, 0.02, T, trim, xm, WIN_Y1 - 0.01, z1 + T / 2)
    // Interior sill board
    box(ww + 0.16, 0.035, 0.2, std(0xe4ddcf, 0.7), xm, WIN_Y0 - 0.0175, z1 - 0.03, true)
    box(ww + 0.06, 0.05, 0.02, trim, xm, WIN_Y0 - 0.06, z1 - 0.005)
    // Casing on the room side
    const cw = 0.075
    box(cw, wh + cw, 0.025, trim, wa - cw / 2, ym + cw / 2, z1 - 0.012, true)
    box(cw, wh + cw, 0.025, trim, wb + cw / 2, ym + cw / 2, z1 - 0.012, true)
    box(ww + 2 * cw + 0.03, cw + 0.02, 0.03, trim, xm, WIN_Y1 + cw / 2 + 0.01, z1 - 0.015, true)

    // Sash: frame and glazing bars set in the middle of the wall.
    const sz = z1 + T * 0.55
    const f = 0.05
    box(ww - 0.04, f, 0.06, frame, xm, WIN_Y0 + f / 2, sz, true)
    box(ww - 0.04, f, 0.06, frame, xm, WIN_Y1 - f / 2, sz, true)
    box(f, wh, 0.06, frame, wa + 0.02 + f / 2, ym, sz, true)
    box(f, wh, 0.06, frame, wb - 0.02 - f / 2, ym, sz, true)
    // Meeting rail (two sashes) and glazing bars: 3 × 2 panes per sash.
    box(ww - 0.04, 0.045, 0.07, frame, xm, ym + 0.08, sz, true)
    const bar = 0.022
    for (let i = 1; i < 3; i++) {
      const x = wa + 0.02 + f + ((ww - 0.04 - 2 * f) * i) / 3
      box(bar, wh - 2 * f, 0.04, frame, x, ym, sz, true)
    }
    for (const y of [WIN_Y0 + (ym + 0.08 - WIN_Y0) / 2, ym + 0.08 + (WIN_Y1 - ym - 0.08) / 2]) {
      box(ww - 0.04 - 2 * f, bar, 0.04, frame, xm, y, sz, true)
    }
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(ww - 0.06, wh - 0.04), glassMat)
    glass.position.set(xm, ym, sz)
    glass.rotation.y = Math.PI
    glass.userData.noAO = true
    add(glass)
    // Brass latch on the meeting rail
    box(0.06, 0.012, 0.03, std(0xd4a94a, 0.3, 1), xm, ym + 0.11, sz - 0.04)

    // Roller blind, about a third of the way down.
    const drop = wh * (wi === 0 ? 0.34 : 0.22)
    const tube = cyl(0.022, 0.022, ww + 0.1, darkMetal, xm, WIN_Y1 + 0.11, z1 - 0.06, true, 16)
    tube.rotation.z = Math.PI / 2
    for (const s of [-1, 1]) box(0.02, 0.07, 0.06, darkMetal, xm + s * (ww / 2 + 0.06), WIN_Y1 + 0.11, z1 - 0.04)
    const fabric = new THREE.Mesh(new THREE.PlaneGeometry(ww + 0.04, drop + 0.1), blindMat)
    fabric.position.set(xm, WIN_Y1 + 0.11 - (drop + 0.1) / 2, z1 - 0.083)
    add(fabric, true)
    box(ww + 0.04, 0.02, 0.02, wood, xm, WIN_Y1 + 0.06 - drop, z1 - 0.083, true)
    const cord = cyl(0.0025, 0.0025, 0.42, std(0xe9e3d6, 0.8), wb - 0.08, WIN_Y1 + 0.06 - drop - 0.21, z1 - 0.09, false, 6)
    cord.name = 'blind-cord'
    cyl(0.012, 0.012, 0.03, wood, wb - 0.08, WIN_Y1 + 0.06 - drop - 0.43, z1 - 0.09, false, 10)

    // Radiator under the window.
    const rg = new THREE.Group()
    const cols = Math.floor((ww - 0.3) / 0.06)
    for (let i = 0; i < cols; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.52, 0.09), radiatorMat)
      c.position.set(-((cols - 1) * 0.06) / 2 + i * 0.06, 0.4, 0)
      rg.add(c)
    }
    for (const y of [0.17, 0.63]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, cols * 0.06, 10), radiatorMat)
      rail.rotation.z = Math.PI / 2
      rail.position.y = y
      rg.add(rail)
    }
    for (const s of [-1, 1]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.06), radiatorMat)
      foot.position.set(s * ((cols * 0.06) / 2 - 0.04), 0.08, 0)
      rg.add(foot)
    }
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.05, 12), std(0xe8e2d6, 0.4))
    valve.position.set((cols * 0.06) / 2 + 0.03, 0.2, 0)
    rg.add(valve)
    rg.position.set(xm, 0, z1 - 0.12)
    add(rg, true)
  })

  // A little succulent and a jar on the left sill, a stack of books on the right.
  const [l0, l1] = WINDOWS[0]
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.07, 18), std(0xd9774b, 0.8))
  pot.position.set(l0 + (l1 - l0) * 0.28, WIN_Y0 + 0.035, z1 - 0.04)
  add(pot, true)
  const succ = std(0x6aa36f, 0.6)
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8).scale(0.6, 1.4, 0.6), succ)
    leaf.position.set(pot.position.x + Math.cos(a) * 0.02, WIN_Y0 + 0.09, z1 - 0.04 + Math.sin(a) * 0.02)
    leaf.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6)
    add(leaf, true)
  }
  const jar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 0.1, 18),
    new THREE.MeshPhysicalMaterial({ color: 0xdfeee8, roughness: 0.1, transparent: true, opacity: 0.45 }),
  )
  jar.position.set(l0 + (l1 - l0) * 0.72, WIN_Y0 + 0.05, z1 - 0.04)
  jar.userData.noAO = true
  add(jar)
  const [r0, r1] = WINDOWS[1]
  const bookCols = [0x3d5a80, 0xe07a5f, 0xf2c14e, 0x2a9d8f]
  bookCols.forEach((c, i) => {
    box(0.2 - i * 0.012, 0.03, 0.15, std(c, 0.7), r0 + (r1 - r0) * 0.78, WIN_Y0 + 0.015 + i * 0.03, z1 - 0.04, true).rotation.y = (i - 1.5) * 0.08
  })
}

function buildStreet(add: AddFn): void {
  const { z1 } = ROOM
  const lvl = -0.15
  const out = (tex: THREE.Texture, opts: THREE.MeshBasicMaterialParameters = {}) => {
    const m = new THREE.MeshBasicMaterial({ map: tex, ...opts })
    m.color.setScalar(1.12)
    return m
  }
  const groundTex = streetGroundTexture()
  groundTex.flipY = false
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(24, 9.2), out(groundTex))
  ground.rotation.x = -Math.PI / 2
  ground.position.set(0.5, lvl, z1 + 0.14 + 4.6)
  add(ground)

  const facade = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), out(streetBackdropTexture()))
  facade.rotation.y = Math.PI
  facade.position.set(0.5, lvl + 6, z1 + 9.34)
  facade.scale.set(1.25, 1, 1)
  add(facade)

  // Trees and a lamp post on the near pavement.
  const trees = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 10),
    out(streetTreesTexture(), { transparent: true, alphaTest: 0.5, side: THREE.DoubleSide }),
  )
  trees.rotation.y = Math.PI
  trees.position.set(0.5, lvl + 5, z1 + 1.7)
  trees.userData.noAO = true
  add(trees)
}

function buildDoor(add: AddFn, box: BoxFn, trim: Mat, brass: Mat, x1: number, z: number, w: number, hh: number): void {
  const doorMat = std(0x2a8c80, 0.5)
  const panelMat = std(0x247a70, 0.55)
  const leaf = new THREE.Group()
  box(0.045, hh - 0.01, w - 0.04, doorMat, 0, hh / 2, 0, true, leaf)
  for (const [py, ph] of [[0.55, 0.7], [1.5, 0.75]]) box(0.012, ph, w - 0.3, panelMat, -0.026, py, 0, false, leaf)
  const glassPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.36, 0.5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.35, 1.4) }),
  )
  glassPanel.position.set(-0.033, 1.6, 0)
  glassPanel.rotation.y = -Math.PI / 2
  leaf.add(glassPanel)
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), brass)
  knob.position.set(-0.05, 1.0, -w / 2 + 0.12)
  leaf.add(knob)
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.16, 0.045), brass)
  plate.position.set(-0.026, 1.0, -w / 2 + 0.12)
  leaf.add(plate)
  leaf.position.set(x1 - 0.03, 0, z)
  add(leaf, true)
  // Frame
  box(0.04, 0.07, w + 0.16, trim, x1 - 0.02, hh + 0.035, z)
  for (const s of [-1, 1]) box(0.04, hh, 0.07, trim, x1 - 0.02, hh / 2, z + s * (w / 2 + 0.035))
  // Door mat
  const mat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.012, 0.85), std(0x6b4f3a, 0.95))
  mat.position.set(x1 - 0.4, 0.006, z)
  add(mat)
  // "Open" sign hanging on the door
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.1, 0.24), std(0xe5484d, 0.5))
  sign.position.set(x1 - 0.06, 1.42, z)
  add(sign, true)
}

function buildPegboardTools(add: AddFn, box: BoxFn, cyl: CylFn, z: number, darkMetal: Mat, steel: Mat): void {
  const hook = (x: number, y: number) => {
    const m = cyl(0.003, 0.003, 0.04, steel, x, y, z + 0.02, false, 6)
    m.rotation.x = Math.PI / 2
  }
  // Screwdrivers
  const handleCols = [0xe5484d, 0xf2c14e, 0x2a9d8f, 0x3d5a80, 0xe07a5f]
  handleCols.forEach((c, i) => {
    const x = -0.95 + i * 0.07
    hook(x, 1.85)
    cyl(0.013, 0.011, 0.1, std(c, 0.3), x, 1.8, z + 0.035)
    cyl(0.0035, 0.0035, 0.12 - i * 0.01, steel, x, 1.69 - i * 0.005, z + 0.035, true, 8)
  })
  // Pliers (two crossed handles + jaws)
  const pliers = (x: number, color: number, spread: number) => {
    const g = new THREE.Group()
    for (const s of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.13, 0.012), std(color, 0.4))
      handle.position.set(s * 0.018, -0.07, 0)
      handle.rotation.z = s * spread
      g.add(handle)
      const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.06, 0.01), steel)
      jaw.position.set(s * 0.004, 0.03, 0)
      jaw.rotation.z = -s * 0.08
      g.add(jaw)
    }
    const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.016, 12), steel)
    pivot.rotation.x = Math.PI / 2
    g.add(pivot)
    g.position.set(x, 1.62, z + 0.03)
    hook(x, 1.68)
    add(g, true)
  }
  pliers(-0.52, 0xe5484d, 0.18)
  pliers(-0.4, 0x3d5a80, 0.12)
  // Wire spools on a dowel
  const dowel = cyl(0.006, 0.006, 0.5, wood(), 0.1, 1.82, z + 0.06, false, 8)
  dowel.rotation.z = Math.PI / 2
  for (const dx of [-0.25, 0.25]) box(0.012, 0.04, 0.06, darkMetal, 0.1 + dx, 1.82, z + 0.03)
  ;[0xe5484d, 0x1d1f24, 0xf2c14e, 0x2f7bff, 0x35a96a].forEach((c, i) => {
    const x = -0.09 + i * 0.095
    const spool = cyl(0.035, 0.035, 0.05, std(c, 0.45), x, 1.82, z + 0.06, true, 20)
    spool.rotation.z = Math.PI / 2
    for (const s of [-1, 1]) {
      const flange = cyl(0.045, 0.045, 0.006, std(0x2b3038, 0.5), x + s * 0.028, 1.82, z + 0.06, true, 20)
      flange.rotation.z = Math.PI / 2
    }
    // A loose tail of wire
    const tail = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(x, 1.79, z + 0.09),
          new THREE.Vector3(x + 0.01, 1.72, z + 0.08),
          new THREE.Vector3(x - 0.01, 1.66 - i * 0.01, z + 0.07),
        ]),
        12,
        0.0025,
        6,
      ),
      std(c, 0.45),
    )
    add(tail)
  })
  // Multimeter
  const mm = new THREE.Group()
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.16, 0.035), std(0xf2c14e, 0.5))
  mm.add(body)
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.065, 0.035), new THREE.MeshBasicMaterial({ color: 0xbfd8a8 }))
  screen.position.set(0, 0.045, 0.0181)
  mm.add(screen)
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.01, 20), std(0x2b3038, 0.5))
  dial.rotation.x = Math.PI / 2
  dial.position.set(0, -0.02, 0.02)
  mm.add(dial)
  mm.position.set(0.62, 1.55, z + 0.03)
  mm.rotation.z = 0.05
  add(mm, true)
  hook(0.62, 1.65)
  // Probe leads
  for (const [c, dx] of [[0xe5484d, -0.015], [0x1d1f24, 0.015]] as const) {
    const lead = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.62 + dx, 1.47, z + 0.04),
          new THREE.Vector3(0.66 + dx * 3, 1.3, z + 0.05),
          new THREE.Vector3(0.74 + dx, 1.25, z + 0.04),
          new THREE.Vector3(0.78 + dx, 1.4, z + 0.035),
        ]),
        20,
        0.003,
        6,
      ),
      std(c, 0.5),
    )
    add(lead)
  }
  // Scissors
  const sc = new THREE.Group()
  for (const s of [-1, 1]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.005, 8, 16), std(0x2a9d8f, 0.4))
    ring.position.set(s * 0.02, -0.05, 0)
    sc.add(ring)
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.09, 0.003), steel)
    blade.position.set(s * 0.004, 0.02, 0)
    blade.rotation.z = s * 0.12
    sc.add(blade)
  }
  sc.position.set(0.9, 1.68, z + 0.025)
  add(sc, true)
  hook(0.9, 1.76)
  // Small shelf of part jars along the bottom of the pegboard
  box(1.1, 0.02, 0.1, wood(), -0.45, 1.1, z + 0.05, true)
  ;[0xe5484d, 0xf2c14e, 0x2f7bff, 0x35a96a, 0xd8c093, 0xe07a5f, 0x9aa1ad].forEach((c, i) => {
    const jx = -0.92 + i * 0.15
    const jar = cyl(0.03, 0.03, 0.08, new THREE.MeshPhysicalMaterial({ color: 0xf4f8fb, roughness: 0.08, transparent: true, opacity: 0.35 }), jx, 1.15, z + 0.05, false, 16)
    jar.userData.noAO = true
    cyl(0.026, 0.026, 0.045, std(c, 0.6), jx, 1.135, z + 0.05, false, 12)
    cyl(0.032, 0.032, 0.012, std(0x2b3038, 0.4), jx, 1.196, z + 0.05, true, 16)
  })
  // Hand-written "parts" label strip
  box(1.0, 0.02, 0.004, std(0xfbf7ee, 0.8), -0.45, 1.085, z + 0.1)
}

let woodMat: THREE.MeshStandardMaterial | null = null
function wood(): THREE.MeshStandardMaterial {
  return (woodMat ??= new THREE.MeshStandardMaterial({ map: makeWoodTexture(), roughness: 0.55 }))
}

function buildShelving(add: AddFn, box: BoxFn, wood: Mat, metal: Mat, x: number, z: number): void {
  for (const s of [-1, 1]) for (const t of [-1, 1]) box(0.03, 2.1, 0.03, metal, x + t * 0.19, 1.05, z + s * 0.58, true)
  const boxColors = [0xc9a27a, 0xb8916a, 0xd4b48c]
  const labels = ['220Ω', 'LEDs', 'AAA', 'CAPS', '9V', 'MCU', 'WIRE', 'SW', 'BZ']
  let li = 0
  for (let i = 0; i < 5; i++) {
    const y = 0.14 + i * 0.46
    box(0.42, 0.025, 1.2, wood, x, y, z, true)
    if (i === 4) {
      // Top shelf: a trailing plant and a radio.
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.065, 0.12, 18), std(0xf6f1e7, 0.6))
      pot.position.set(x, y + 0.07, z - 0.35)
      add(pot, true)
      const leaf = std(0x4f9a55, 0.6)
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2
        const vine = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6).scale(1, 0.5, 1), leaf)
        const drop = (k % 4) * 0.08
        vine.position.set(x + Math.cos(a) * 0.09 + 0.02, y + 0.1 - drop, z - 0.35 + Math.sin(a) * 0.09)
        add(vine, true)
      }
      box(0.2, 0.12, 0.3, std(0xe07a5f, 0.5), x, y + 0.075, z + 0.3, true)
      continue
    }
    for (let k = 0; k < 3; k++) {
      const c = boxColors[(i + k) % boxColors.length]
      const bh = 0.2 + ((i + k) % 3) * 0.04
      const bz = z - 0.38 + k * 0.38
      box(0.32, bh, 0.3, std(c, 0.9), x, y + 0.013 + bh / 2, bz, true)
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(0.16, 0.08),
        new THREE.MeshStandardMaterial({ map: boxLabelTexture(labels[li++ % labels.length]), roughness: 0.8 }),
      )
      label.position.set(x + 0.161, y + 0.013 + bh / 2, bz)
      label.rotation.y = Math.PI / 2
      add(label)
    }
  }
}

function buildReadingNook(add: AddFn, box: BoxFn, cyl: CylFn, wood: Mat, metal: Mat, x0: number): THREE.PointLight {
  const fabric = std(0xd99a3e, 0.9)
  const fabricDark = std(0xc4852f, 0.9)
  const chair = new THREE.Group()
  box(0.78, 0.2, 0.78, fabricDark, 0, 0.3, 0, true, chair)
  box(0.62, 0.12, 0.66, fabric, 0.04, 0.46, 0, true, chair)
  box(0.16, 0.7, 0.8, fabricDark, -0.33, 0.55, 0, true, chair)
  box(0.12, 0.5, 0.62, fabric, -0.22, 0.72, 0, true, chair)
  for (const s of [-1, 1]) {
    box(0.74, 0.26, 0.13, fabricDark, 0.02, 0.5, s * 0.33, true, chair)
  }
  for (const [lx, lz] of [[-0.32, -0.32], [-0.32, 0.32], [0.32, -0.32], [0.32, 0.32]]) {
    box(0.04, 0.2, 0.04, wood, lx, 0.1, lz, true, chair)
  }
  // Throw cushion
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.32), std(0x2a9d8f, 0.9))
  cushion.position.set(-0.17, 0.66, 0.12)
  cushion.rotation.set(0.2, 0, -0.25)
  chair.add(cushion)
  chair.position.set(x0 + 0.55, 0, 1.9)
  chair.rotation.y = -0.25
  add(chair, true)

  // Side table with a book and a mug
  cyl(0.22, 0.22, 0.03, wood, x0 + 0.42, 0.55, 2.7)
  cyl(0.025, 0.025, 0.54, metal, x0 + 0.42, 0.27, 2.7)
  cyl(0.16, 0.16, 0.02, metal, x0 + 0.42, 0.01, 2.7)
  box(0.18, 0.03, 0.24, std(0x3d5a80, 0.7), x0 + 0.38, 0.58, 2.66, true).rotation.y = 0.4
  const mug = cyl(0.035, 0.03, 0.08, std(0xfff6ec, 0.35), x0 + 0.5, 0.605, 2.78)
  mug.name = 'nook-mug'

  // Floor lamp
  cyl(0.14, 0.15, 0.03, metal, x0 + 0.3, 0.015, 1.25)
  cyl(0.012, 0.012, 1.55, metal, x0 + 0.3, 0.8, 1.25)
  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.2, 0.24, 28, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xf6e7c8, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffc777, emissiveIntensity: 0.55 }),
  )
  shade.position.set(x0 + 0.3, 1.6, 1.25)
  add(shade, true)
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.7, 1.2) }))
  bulb.position.set(x0 + 0.3, 1.55, 1.25)
  add(bulb)
  const light = new THREE.PointLight(0xffc98a, 1.4, 3.2, 2)
  light.position.set(x0 + 0.3, 1.5, 1.25)
  return light
}

function buildChair(add: AddFn, box: BoxFn, cyl: CylFn, metal: Mat): THREE.Group {
  const g = new THREE.Group()
  const seatMat = std(0x30363f, 0.8)
  const accent = std(0xff6b4a, 0.6)
  // Star base with casters
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.045), metal)
    leg.position.set(Math.cos(a) * 0.15, 0.07, Math.sin(a) * 0.15)
    leg.rotation.y = -a
    g.add(leg)
    const wheel = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 8), std(0x15181c, 0.5))
    wheel.position.set(Math.cos(a) * 0.29, 0.03, Math.sin(a) * 0.29)
    g.add(wheel)
  }
  cyl(0.025, 0.025, 0.32, metal, 0, 0.25, 0, true, 12, g)
  cyl(0.04, 0.04, 0.1, std(0x15181c, 0.5), 0, 0.12, 0, true, 12, g)
  // Seat
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.23, 0.08, 32).scale(1, 1, 0.95), seatMat)
  seat.position.y = 0.46
  g.add(seat)
  const piping = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.008, 6, 40), accent)
  piping.rotation.x = Math.PI / 2
  piping.position.y = 0.5
  g.add(piping)
  // Back (faces the desk: the chair's front is −z)
  box(0.04, 0.32, 0.04, metal, 0, 0.62, 0.22, true, g)
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.06), seatMat)
  back.position.set(0, 0.86, 0.25)
  back.rotation.x = -0.12
  g.add(back)
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.062), accent)
  stripe.position.set(0, 0.97, 0.236)
  stripe.rotation.x = -0.12
  g.add(stripe)
  // Armrests
  for (const s of [-1, 1]) {
    box(0.025, 0.18, 0.025, metal, s * 0.24, 0.57, 0.05, true, g)
    box(0.05, 0.025, 0.22, std(0x15181c, 0.6), s * 0.24, 0.67, 0.02, true, g)
  }
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true
      o.receiveShadow = true
    }
  })
  void add
  return g
}
