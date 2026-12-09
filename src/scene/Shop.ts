import * as THREE from 'three'
import { makePegboardTexture, makeWoodTexture } from './textures.ts'
import {
  blindTexture,
  clockFaceTexture,
  ohmsLawTexture,
  plankTexture,
  plasterTexture,
  resistorChartTexture,
  rugTexture,
  shopSignTexture,
  whiteboardTexture,
} from './shopTextures.ts'
import { buildDeskChair, buildMarker, buildOpenSign, buildPegboardTools, buildPothos, buildSucculent } from './Props.ts'
import { buildStreet } from './Street.ts'
import { buildArmchair, buildBookStack, buildLowBookcase, buildRadiator, buildShelving } from './Furniture.ts'

/**
 * The workshop around the desk: plank floor and rug, plaster walls with a
 * wainscot, two deep-set windows (roller blinds, a radiator, a bookcase) onto a 3D
 * street (Street.ts), a door, shelving with a trailing plant, a reading
 * nook, a desk chair and a pegboard of tools (Props.ts), posters, a
 * whiteboard and a clock.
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

/** Wall thickness, and the sash's depth into it. */
const WALL_T = 0.14
export const SASH_Z = 0.14 * 0.55
const SASH_F = 0.05
const BAR = 0.022
const MEETING_Y = (WIN_Y0 + WIN_Y1) / 2 + 0.08
const MEETING_H = 0.045

/**
 * The glass panes of one window, as [x0, y0, x1, y1]: three columns by two
 * rows in each of the two sashes. The rain on the glass is clipped to these.
 */
export function windowPanes(wa: number, wb: number): Array<[number, number, number, number]> {
  const x0 = wa + 0.02 + SASH_F
  const x1 = wb - 0.02 - SASH_F
  const bx = [1, 2].map((i) => x0 + ((x1 - x0) * i) / 3)
  const cols: Array<[number, number]> = [[x0, bx[0] - BAR / 2], [bx[0] + BAR / 2, bx[1] - BAR / 2], [bx[1] + BAR / 2, x1]]
  const lo = WIN_Y0 + (MEETING_Y - WIN_Y0) / 2
  const hi = MEETING_Y + (WIN_Y1 - MEETING_Y) / 2
  const rows: Array<[number, number]> = [
    [WIN_Y0 + SASH_F, lo - BAR / 2],
    [lo + BAR / 2, MEETING_Y - MEETING_H / 2],
    [MEETING_Y + MEETING_H / 2, hi - BAR / 2],
    [hi + BAR / 2, WIN_Y1 - SASH_F],
  ]
  return rows.flatMap(([y0, y1]) => cols.map(([a, b]): [number, number, number, number] => [a, y0, b, y1]))
}

export interface Shop {
  root: THREE.Group
  /** Repaint the sign over the bench with the business name. */
  setName(name: string): void
  /** Per-frame: clock hands follow the real time, blinds sway a touch. */
  update(dt: number): void
}

type Mat = THREE.Material

const std = (color: number, roughness = 0.7, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })

export function buildShop(): Shop {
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
    const geo = new THREE.BoxGeometry(w, hh, d)
    if (mat === plasterMat) worldUVs(geo, x, y, z, PLASTER_TILE)
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    return add(m, cast, parent)
  }
  const cyl = (rt: number, rb: number, hh: number, mat: Mat, x: number, y: number, z: number, cast = true, seg = 20, parent: THREE.Object3D = root) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, hh, seg), mat)
    m.position.set(x, y, z)
    return add(m, cast, parent)
  }

  // ── Materials ────────────────────────────────────────────────
  // One plaster material for every wall. Each piece takes its texture
  // coordinates from where it sits in the room, so neighbouring pieces
  // carry on from one another without a seam.
  const plasterMat = new THREE.MeshStandardMaterial({ map: plasterTexture(), roughness: 0.95 })
  const PLASTER_TILE = 3.4
  const trim = std(0xf6f1e7, 0.5)
  const wainscot = std(0x3f5a6e, 0.75)
  const skirtMat = std(0x7a5b40, 0.6)
  const wood = new THREE.MeshStandardMaterial({ map: makeWoodTexture(), roughness: 0.55 })
  const darkMetal = std(0x2f343c, 0.45, 0.6)
  const brass = std(0xd4a94a, 0.3, 1)

  // ── Floor, rug, ceiling ──────────────────────────────────────
  const planks = plankTexture()
  planks.repeat.set(W / 2.4, D / 2.4)
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ map: planks, roughness: 0.66, envMapIntensity: 0.5 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.set(cx, 0, cz)
  add(floor)

  const rug = new THREE.Mesh(
    // Stops short of the assembly line's floor tape on the right.
    new THREE.BoxGeometry(2.2, 0.008, 1.8),
    [std(0x2a4f53, 0.95), std(0x2a4f53, 0.95), new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 0.95 }), std(0x2a4f53), std(0x2a4f53), std(0x2a4f53)],
  )
  rug.position.set(0, 0.004, 0.55)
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
  box(W + 2 * T, h, T, plasterMat, cx, h / 2, z0 - T / 2, true)
  // Left wall
  box(T, h, D + 2 * T, plasterMat, x0 - T / 2, h / 2, cz, true)
  // Right wall with a door opening
  const doorZ = 2.3
  const doorW = 0.95
  const doorH = 2.12
  box(T, h, doorZ - doorW / 2 - (z0 - T), plasterMat, x1 + T / 2, h / 2, (z0 - T + doorZ - doorW / 2) / 2)
  box(T, h, z1 + T - (doorZ + doorW / 2), plasterMat, x1 + T / 2, h / 2, (doorZ + doorW / 2 + z1 + T) / 2)
  box(T, h - doorH, doorW, plasterMat, x1 + T / 2, doorH + (h - doorH) / 2, doorZ)

  // Front wall with window openings: these pieces cast the sun's shadow.
  let cursor = x0 - T
  for (const [wa, wb] of WINDOWS) {
    box(wa - cursor, h, T, plasterMat, (cursor + wa) / 2, h / 2, z1 + T / 2, true)
    box(wb - wa, WIN_Y0 - 0.01, T, plasterMat, (wa + wb) / 2, (WIN_Y0 - 0.01) / 2, z1 + T / 2, true)
    box(wb - wa, h - WIN_Y1, T, plasterMat, (wa + wb) / 2, WIN_Y1 + (h - WIN_Y1) / 2, z1 + T / 2, true)
    cursor = wb
  }
  box(x1 + T - cursor, h, T, plasterMat, (cursor + x1 + T) / 2, h / 2, z1 + T / 2, true)

  // Wainscot, chair rail and skirting around the room.
  // The right wall's run stops at the door casing on either side.
  const doorGap = doorW / 2 + 0.065
  const runs: Array<[number, number, number, number]> = [
    [W, cx, z0, 0],
    [D, x0, cz, Math.PI / 2],
    [doorZ - doorGap - z0, x1, (z0 + doorZ - doorGap) / 2, Math.PI / 2],
    [z1 - doorZ - doorGap, x1, (doorZ + doorGap + z1) / 2, Math.PI / 2],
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
      // Under a window the sill and its apron take the chair rail's place.
      if (!WINDOWS.some(([wa, wb]) => wa === a && wb === b)) box(len, 0.04, 0.035, trim, mx, 0.88, z1 - 0.0175)
      box(len, 0.12, 0.03, skirtMat, mx, 0.06, z1 - 0.015)
    }
  }

  buildWindows(add, box, cyl, trim, wood, darkMetal)
  root.add(buildStreet(z1 + T))
  buildDoor(add, box, trim, brass, x1, doorZ, doorW, doorH)

  // ── Back wall: sign, pegboard of tools, posters, notice board ──
  const signMat = new THREE.MeshStandardMaterial({ map: shopSignTexture(), roughness: 0.6 })
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), signMat)
  sign.position.set(0, 2.42, z0 + 0.016)
  sign.userData.dynamic = true
  add(sign)
  let signName = ''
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
  root.add(buildPegboardTools(z0 + 0.036))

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
  const shelving = buildShelving(1.2, 0.42)
  // Far enough out that the back bracing clears the chair rail.
  shelving.group.position.set(x0 + 0.265, 0, 0.55)
  add(shelving.group, true)
  const pothos = buildPothos(0.21, 0.6)
  pothos.position.set(x0 + 0.265, shelving.topY, 0.2)
  add(pothos, true)
  buildReadingNook(add, cyl, wood, darkMetal, x0)

  // ── Right wall: whiteboard, clock ────────────────────────────
  const wb = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.8), new THREE.MeshStandardMaterial({ map: whiteboardTexture(), roughness: 0.25, envMapIntensity: 0.6 }))
  wb.position.set(x1 - 0.026, 1.45, 0.55)
  wb.rotation.y = -Math.PI / 2
  add(wb)
  box(0.02, 0.84, 1.34, std(0xb8bec6, 0.3, 0.8), x1 - 0.01, 1.45, 0.55)
  box(0.05, 0.02, 1.0, std(0xb8bec6, 0.3, 0.8), x1 - 0.03, 1.04, 0.55)
  // Markers lying in the tray, and an eraser.
  for (const [c, dz, turn] of [[0x1d4ed8, -0.26, 0.04], [0xdc2626, -0.11, -0.06], [0x111827, 0.06, 0.02]] as const) {
    const m = buildMarker(c)
    m.position.set(x1 - 0.032, 1.05 + 0.0085, 0.55 + dz)
    m.rotation.y = turn
    add(m)
  }
  {
    const eraser = new THREE.Group()
    box(0.035, 0.022, 0.1, std(0x2b2f36, 0.6), 0, 0.011, 0, false, eraser)
    box(0.033, 0.008, 0.098, std(0xd8d8d0, 0.95), 0, 0.004, 0, false, eraser)
    eraser.position.set(x1 - 0.032, 1.05, 0.55 + 0.3)
    eraser.rotation.y = 0.05
    add(eraser)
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
  clock.userData.dynamic = true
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
  // Spare flat-packs on the lower shelf; the tabletop is the packing
  // station (PackingStation.ts).
  parcel(0.3, 0.2, 0.24, tX - 0.2, 0.26, tZ)
  parcel(0.26, 0.18, 0.22, tX + 0.25, 0.26, tZ + 0.02, 0.3)

  // ── Desk chair ────────────────────────────────────────────────
  const chair = buildDeskChair()
  chair.position.set(0.1, 0, 0.82)
  chair.rotation.y = 0.18
  root.add(chair)

  return {
    root,
    setName(name: string) {
      if (name === signName) return
      signName = name
      signMat.map?.dispose()
      signMat.map = shopSignTexture(name)
      signMat.needsUpdate = true
    },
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
  const T = WALL_T
  const wh = WIN_Y1 - WIN_Y0
  const ym = (WIN_Y0 + WIN_Y1) / 2
  const frame = std(0xf8f5ee, 0.45)
  // A faint unlit tint: lit glass costs a full lighting pass over the whole window.
  const glassMat = new THREE.MeshBasicMaterial({
    color: 0xeef4f8,
    transparent: true,
    opacity: 0.07,
    depthWrite: false,
  })
  glassMat.userData.noAO = true
  const blindMat = new THREE.MeshStandardMaterial({
    map: blindTexture(),
    roughness: 0.9,
    side: THREE.DoubleSide,
  })

  WINDOWS.forEach(([wa, wb], wi) => {
    const ww = wb - wa
    const xm = (wa + wb) / 2

    // Reveals: the opening's sides, head and stone sill inside the wall.
    box(0.02, wh, T, trim, wa + 0.01, ym, z1 + T / 2)
    box(0.02, wh, T, trim, wb - 0.01, ym, z1 + T / 2)
    box(ww, 0.02, T, trim, xm, WIN_Y1 - 0.01, z1 + T / 2)
    // Interior sill board, up to the sash, and the apron under it.
    const sillTop = WIN_Y0 + 0.006
    const sillMat = std(0xe4ddcf, 0.7)
    box(ww + 0.16, 0.04, 0.18 + T * 0.35, sillMat, xm, sillTop - 0.02, z1 + (T * 0.35 - 0.18) / 2, true)
    box(ww + 0.06, 0.06, 0.02, trim, xm, sillTop - 0.07, z1 - 0.01)
    // Stone sill outside, past the sash.
    box(ww, 0.04, T * 0.35 + 0.07, std(0xb9b2a6, 0.85), xm, WIN_Y0 - 0.016, z1 + T * 0.65 + 0.035, true)
    // Casing on the room side
    const cw = 0.075
    box(cw, wh + cw, 0.025, trim, wa - cw / 2, ym + cw / 2, z1 - 0.012, true)
    box(cw, wh + cw, 0.025, trim, wb + cw / 2, ym + cw / 2, z1 - 0.012, true)
    box(ww + 2 * cw + 0.03, cw + 0.02, 0.03, trim, xm, WIN_Y1 + cw / 2 + 0.01, z1 - 0.015, true)

    // Sash: frame and glazing bars set in the middle of the wall.
    const sz = z1 + SASH_Z
    const f = SASH_F
    // The bottom rail runs down into the sills so they meet without a seam.
    box(ww - 0.04, f + 0.02, 0.06, frame, xm, WIN_Y0 + f / 2 - 0.01, sz, true)
    box(ww - 0.04, f, 0.06, frame, xm, WIN_Y1 - f / 2, sz, true)
    box(f, wh, 0.06, frame, wa + 0.02 + f / 2, ym, sz, true)
    box(f, wh, 0.06, frame, wb - 0.02 - f / 2, ym, sz, true)
    // Meeting rail (two sashes) and glazing bars: 3 × 2 panes per sash.
    box(ww - 0.04, MEETING_H, 0.07, frame, xm, MEETING_Y, sz, true)
    const bar = BAR
    for (let i = 1; i < 3; i++) {
      const x = wa + 0.02 + f + ((ww - 0.04 - 2 * f) * i) / 3
      box(bar, wh - 2 * f, 0.04, frame, x, ym, sz, true)
    }
    for (const y of [WIN_Y0 + (MEETING_Y - WIN_Y0) / 2, MEETING_Y + (WIN_Y1 - MEETING_Y) / 2]) {
      box(ww - 0.04 - 2 * f, bar, 0.04, frame, xm, y, sz, true)
    }
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(ww - 0.06, wh - 0.04), glassMat)
    glass.position.set(xm, ym, sz)
    glass.rotation.y = Math.PI
    glass.userData.noAO = true
    add(glass)
    // Brass latch on the meeting rail
    box(0.06, 0.012, 0.03, std(0xd4a94a, 0.3, 1), xm, MEETING_Y + MEETING_H / 2 + 0.006, sz - 0.02)

    // Roller blind, about a third of the way down.
    const drop = wh * (wi === 0 ? 0.34 : 0.22)
    const tube = cyl(0.022, 0.022, ww + 0.1, darkMetal, xm, WIN_Y1 + 0.11, z1 - 0.06, true, 16)
    tube.rotation.z = Math.PI / 2
    for (const s of [-1, 1]) box(0.02, 0.07, 0.06, darkMetal, xm + s * (ww / 2 + 0.06), WIN_Y1 + 0.11, z1 - 0.04)
    // The fabric hangs off the front of the tube and ends in a wooden bar.
    const top = WIN_Y1 + 0.11
    const hem = WIN_Y1 + 0.03 - drop
    const fz = z1 - 0.083
    const fabric = new THREE.Mesh(new THREE.PlaneGeometry(ww + 0.04, top - hem), blindMat)
    fabric.position.set(xm, (top + hem) / 2, fz)
    add(fabric, true)
    const hemBar = cyl(0.011, 0.011, ww + 0.06, wood, xm, hem - 0.006, fz, true, 12)
    hemBar.rotation.z = Math.PI / 2
    const cord = cyl(0.0025, 0.0025, 0.3, std(0xe9e3d6, 0.8), xm, hem - 0.017 - 0.15, fz, false, 6)
    cord.name = 'blind-cord'
    cyl(0.012, 0.009, 0.035, wood, xm, hem - 0.017 - 0.3 - 0.016, fz, false, 10)

    // One radiator, under the right window; a low bookcase under the left.
    if (wi === 1) {
      const rad = buildRadiator(Math.min(1.25, ww - 0.4))
      rad.position.set(xm, 0, z1 - 0.1)
      add(rad, true)
    } else {
      const shelf = buildLowBookcase(ww - 0.1, 0.72, 0.3)
      shelf.position.set(xm, 0, z1 - 0.17)
      add(shelf, true)
    }
  })

  // A little succulent and a bud vase on the left sill, a stack of books on the right.
  const sill = WIN_Y0 + 0.006
  const [l0, l1] = WINDOWS[0]
  const succulent = buildSucculent()
  succulent.position.set(l0 + (l1 - l0) * 0.28, sill, z1 - 0.05)
  add(succulent, true)
  const vase = buildBudVase()
  vase.position.set(l0 + (l1 - l0) * 0.72, sill, z1 - 0.05)
  add(vase)
  const [r0, r1] = WINDOWS[1]
  const sillBooks = buildBookStack(4, 3)
  sillBooks.rotation.y = Math.PI - 0.1
  sillBooks.position.set(r0 + (r1 - r0) * 0.8, sill, z1 - 0.07)
  add(sillBooks, true)
}

/** A green glass bottle with a couple of daisies in it. */
function buildBudVase(): THREE.Group {
  const g = new THREE.Group()
  const profile = [
    [0, 0], [0.03, 0], [0.034, 0.006], [0.034, 0.06], [0.026, 0.085], [0.012, 0.1], [0.011, 0.135], [0.014, 0.14], [0.01, 0.142],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const bottle = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 24),
    new THREE.MeshStandardMaterial({ color: 0x4f8f6a, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.72 }),
  )
  bottle.userData.noAO = true
  g.add(bottle)
  // Water line, so it reads as glass with something in it.
  const water = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.05, 20), new THREE.MeshStandardMaterial({ color: 0x3f7a58, roughness: 0.1, transparent: true, opacity: 0.5 }))
  water.position.y = 0.03
  water.userData.noAO = true
  g.add(water)
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x4d7a2e, roughness: 0.7 })
  const petalMat = new THREE.MeshStandardMaterial({ color: 0xfaf6ec, roughness: 0.6 })
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xf0b429, roughness: 0.6 })
  for (const [lean, turn, len] of [[0.18, 0.4, 0.16], [-0.22, -0.9, 0.13]]) {
    const stem = new THREE.Group()
    stem.position.y = 0.1
    stem.rotation.set(lean, turn, 0)
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0022, len, 5), stemMat)
    s.position.y = len / 2
    stem.add(s)
    const head = new THREE.Group()
    head.position.y = len
    head.rotation.x = -0.5
    for (let i = 0; i < 10; i++) {
      const petal = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 4), petalMat)
      petal.scale.set(0.45, 0.18, 1.3)
      const a = (i / 10) * Math.PI * 2
      petal.position.set(Math.sin(a) * 0.011, 0, Math.cos(a) * 0.011)
      petal.rotation.y = a
      head.add(petal)
    }
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 10, 6), eyeMat)
    eye.scale.y = 0.6
    head.add(eye)
    stem.add(head)
    g.add(stem)
  }
  return g
}

function buildDoor(add: AddFn, box: BoxFn, trim: Mat, brass: Mat, x1: number, z: number, w: number, hh: number): void {
  const doorMat = std(0x2a8c80, 0.5)
  const panelMat = std(0x247a70, 0.55)
  // Jambs line the opening, and the leaf fills it with only a hairline round it.
  const J = 0.015
  const WALL = 0.14
  for (const s of [-1, 1]) box(WALL, hh, J, trim, x1 + WALL / 2, hh / 2, z + s * (w / 2 - J / 2))
  box(WALL, J, w, trim, x1 + WALL / 2, hh - J / 2, z)
  const lw = w - 2 * J - 0.004
  const lh = hh - J - 0.003
  const leaf = new THREE.Group()
  box(0.045, lh, lw, doorMat, 0, lh / 2, 0, true, leaf)
  for (const [py, ph] of [[0.55, 0.7], [1.5, 0.75]]) box(0.012, ph, w - 0.3, panelMat, -0.026, py, 0, false, leaf)
  const glassPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.36, 0.5),
    // Frosted daylight: bright, but below the bloom threshold.
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.92, 0.95, 1.0) }),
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
  leaf.position.set(x1 + 0.03, 0, z)
  add(leaf, true)
  // Frame
  // Casing on the room side, lapping over the jambs.
  box(0.025, 0.08, w + 0.13, trim, x1 - 0.0125, hh - J + 0.04, z)
  for (const s of [-1, 1]) box(0.025, hh - J, 0.08, trim, x1 - 0.0125, (hh - J) / 2, z + s * (w / 2 - J + 0.04))
  // Door mat
  const mat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.012, 0.85), std(0x6b4f3a, 0.95))
  mat.position.set(x1 - 0.4, 0.006, z)
  add(mat)
  // "Open" sign hung from a suction cup on the door glass, facing the room.
  const sign = buildOpenSign()
  sign.position.set(x1 - 0.016, 1.8, z)
  sign.rotation.y = Math.PI
  add(sign, true)
}


function buildReadingNook(add: AddFn, cyl: CylFn, wood: Mat, metal: Mat, x0: number): void {
  const chair = buildArmchair()
  chair.position.set(x0 + 0.55, 0, 2.0)
  chair.rotation.y = -0.25
  add(chair, true)

  // Side table with a book and a mug
  const tz = 2.85
  cyl(0.22, 0.22, 0.03, wood, x0 + 0.42, 0.55, tz)
  cyl(0.025, 0.025, 0.54, metal, x0 + 0.42, 0.27, tz)
  cyl(0.16, 0.16, 0.02, metal, x0 + 0.42, 0.01, tz)
  const tableBooks = buildBookStack(2, 9)
  tableBooks.rotation.y = 0.4 - Math.PI / 2
  tableBooks.position.set(x0 + 0.36, 0.565, tz - 0.04)
  add(tableBooks, true)
  const mug = cyl(0.035, 0.03, 0.08, std(0xfff6ec, 0.35), x0 + 0.5, 0.605, tz + 0.08)
  mug.name = 'nook-mug'

  // Floor lamp, tucked between the shelving and the chair.
  const lx = x0 + 0.22
  const lz = 1.37
  cyl(0.11, 0.12, 0.03, metal, lx, 0.015, lz)
  cyl(0.012, 0.012, 1.55, metal, lx, 0.8, lz)
  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.165, 0.22, 28, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xf6e7c8, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffc777, emissiveIntensity: 0.55 }),
  )
  shade.position.set(lx, 1.6, lz)
  add(shade, true)
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.7, 1.2) }))
  bulb.position.set(lx, 1.55, lz)
  add(bulb)
}

/**
 * Texture coordinates from world position (for an unrotated box placed at
 * x, y, z): walls facing along x use (z, y), along z use (x, y), floors and
 * ceilings (x, z). One texture tile covers `tile` metres.
 */
function worldUVs(geo: THREE.BufferGeometry, x: number, y: number, z: number, tile: number): void {
  const p = geo.attributes.position
  const n = geo.attributes.normal
  const uv = geo.attributes.uv
  for (let i = 0; i < p.count; i++) {
    const wx = p.getX(i) + x
    const wy = p.getY(i) + y
    const wz = p.getZ(i) + z
    const ax = Math.abs(n.getX(i))
    const az = Math.abs(n.getZ(i))
    const [u, v] = ax > 0.5 ? [wz, wy] : az > 0.5 ? [wx, wy] : [wx, wz]
    uv.setXY(i, u / tile, v / tile)
  }
  uv.needsUpdate = true
}
