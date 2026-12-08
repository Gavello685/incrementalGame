import * as THREE from 'three'
import { COMPONENT_CATALOG, familyOf, type ComponentId, type Family } from '../game/Components.ts'
import { cachedGeo, cachedMat, createBinPartMesh } from './PartMeshes.ts'
import { mergeStatic } from './mergeStatic.ts'
import { BOARD_MARGIN, BOARD_THICK, CELL, PAD_RADIUS } from './Scale.ts'

/**
 * The tiered parts rack behind the board: one labelled bin per licensed part.
 * Labels show the stock count; a bin's contents thin out as it empties.
 * Origin: front-centre of the lowest tier, on the desk.
 */

const BIN_W = 0.038
const BIN_D = 0.038
const STEP = 0.016
const PER_ROW = 8
const WALL = 0.003

const FAMILY_TINT: Record<Family, number> = {
  battery: 0xd9dee4,
  resistor: 0xe8dcc0,
  led: 0xeef0f2,
  capacitor: 0xdbe4ea,
  switch: 0xe9d6d2,
  buzzer: 0xd6d9de,
  mcu: 0xddd6ea,
  jumper: 0xe4e4e4,
}

interface Bin {
  id: ComponentId
  group: THREE.Group
  hit: THREE.Mesh
  labelCanvas: HTMLCanvasElement
  labelTex: THREE.CanvasTexture
  labelKey: string
  centre: THREE.Vector3
}

export class PartBins {
  readonly root = new THREE.Group()
  private bins = new Map<ComponentId, Bin>()
  private layoutKey = ''
  private contentsKey = ''
  private contents = new THREE.Group()
  private highlight: THREE.Mesh
  private hitMat = new THREE.MeshBasicMaterial({ visible: false })
  /** Footprint on the desk (local to root), for camera framing. */
  readonly extent = new THREE.Box3()

  constructor() {
    this.root.name = 'part-bins'
    this.contents.userData.dynamic = true
    this.highlight = new THREE.Mesh(
      new THREE.BoxGeometry(BIN_W + 0.003, 0.024, BIN_D + 0.003),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.28, depthWrite: false }),
    )
    this.highlight.visible = false
    this.highlight.renderOrder = 5
  }

  setParts(parts: ComponentId[]): boolean {
    const key = parts.join(',')
    if (key === this.layoutKey) return false
    this.layoutKey = key
    this.contentsKey = ''
    for (const b of this.bins.values()) b.labelTex.dispose()
    this.bins.clear()
    this.root.clear()

    const rack = new THREE.Group()
    const cols = Math.min(PER_ROW, parts.length)
    const rows = Math.ceil(parts.length / PER_ROW)
    const rowW = cols * BIN_W
    const wood = cachedMat('rack-wood', () => new THREE.MeshStandardMaterial({ color: 0x9a6a3f, roughness: 0.6 }))
    // Stepped base: each tier sits on a riser.
    for (let r = 0; r < rows; r++) {
      const h = 0.004 + r * STEP
      const riser = new THREE.Mesh(new THREE.BoxGeometry(rowW + 0.012, h, BIN_D), wood)
      riser.position.set(0, h / 2, -BIN_D / 2 - r * BIN_D)
      riser.castShadow = true
      riser.receiveShadow = true
      rack.add(riser)
    }
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.004 + rows * STEP + 0.012, rows * BIN_D), wood)
    for (const s of [-1, 1]) {
      const m = side.clone()
      m.position.set(s * (rowW / 2 + 0.009), (0.004 + rows * STEP + 0.012) / 2, -(rows * BIN_D) / 2)
      m.castShadow = true
      rack.add(m)
    }

    parts.forEach((id, i) => {
      const r = Math.floor(i / PER_ROW)
      const c = i % PER_ROW
      const inRow = Math.min(PER_ROW, parts.length - r * PER_ROW)
      const x = (c - (inRow - 1) / 2) * BIN_W
      const y = 0.004 + r * STEP
      const z = -BIN_D / 2 - r * BIN_D
      const g = new THREE.Group()
      g.position.set(x, y, z)
      const tint = FAMILY_TINT[familyOf(id)]
      const plastic = cachedMat(`bin-${tint}`, () => new THREE.MeshStandardMaterial({ color: tint, roughness: 0.45 }))
      const floor = new THREE.Mesh(cachedGeo('bin-floor', () => new THREE.BoxGeometry(BIN_W - 0.002, 0.002, BIN_D - 0.002)), plastic)
      floor.position.y = 0.001
      g.add(floor)
      const back = new THREE.Mesh(cachedGeo('bin-back', () => new THREE.BoxGeometry(BIN_W - 0.002, 0.022, WALL)), plastic)
      back.position.set(0, 0.011, -BIN_D / 2 + WALL / 2 + 0.001)
      g.add(back)
      const sideGeo = cachedGeo('bin-side', () => new THREE.BoxGeometry(WALL, 0.022, BIN_D - 0.002))
      for (const s of [-1, 1]) {
        const m = new THREE.Mesh(sideGeo, plastic)
        m.position.set(s * (BIN_W / 2 - WALL / 2 - 0.001), 0.011, 0)
        g.add(m)
      }
      const lip = new THREE.Mesh(cachedGeo('bin-lip', () => new THREE.BoxGeometry(BIN_W - 0.002, 0.012, WALL)), plastic)
      lip.position.set(0, 0.006, BIN_D / 2 - WALL / 2 - 0.001)
      g.add(lip)
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true
          o.receiveShadow = true
        }
      })
      rack.add(g)

      // Label card leaning on the front lip (kept out of the merge: it repaints).
      const lc = document.createElement('canvas')
      lc.width = 256
      lc.height = 144
      const tex = new THREE.CanvasTexture(lc)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      const label = new THREE.Mesh(
        cachedGeo('bin-label4', () => new THREE.PlaneGeometry(BIN_W - 0.003, 0.0215)),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }),
      )
      label.position.set(x, y + 0.0145, z + BIN_D / 2 + 0.0015)
      label.rotation.x = -0.55
      label.userData.dynamic = true
      label.userData.bin = id
      this.root.add(label)

      const hit = new THREE.Mesh(cachedGeo('bin-hit2', () => new THREE.BoxGeometry(BIN_W, 0.036, BIN_D + 0.01)), this.hitMat)
      hit.position.set(x, y + 0.02, z + 0.004)
      hit.userData.dynamic = true
      hit.userData.bin = id
      this.root.add(hit)

      this.bins.set(id, {
        id,
        group: g,
        hit,
        labelCanvas: lc,
        labelTex: tex,
        labelKey: '',
        centre: new THREE.Vector3(x, y + 0.01, z),
      })
    })
    this.root.add(rack)
    mergeStatic(rack)
    this.root.add(this.contents)
    this.root.add(this.highlight)
    this.extent.set(
      new THREE.Vector3(-rowW / 2 - 0.012, 0, -rows * BIN_D - 0.005),
      new THREE.Vector3(rowW / 2 + 0.012, rows * STEP + 0.03, 0.01),
    )
    return true
  }

  /** Repaint labels and refill the bins to match the stock. */
  setStock(stock: (id: ComponentId) => number, due: (id: ComponentId) => number, held: ComponentId | null): void {
    const fill: string[] = []
    for (const b of this.bins.values()) {
      const n = stock(b.id)
      const d = due(b.id)
      const key = `${n}|${d}|${held === b.id}`
      if (key !== b.labelKey) {
        b.labelKey = key
        paintLabel(b.labelCanvas, b.id, n, d)
        b.labelTex.needsUpdate = true
      }
      fill.push(`${b.id}:${Math.min(3, n)}`)
    }
    const key = fill.join(',')
    if (key === this.contentsKey) return
    this.contentsKey = key
    this.contents.clear()
    const inner = new THREE.Group()
    for (const b of this.bins.values()) {
      const shown = Math.min(3, stock(b.id))
      const def = COMPONENT_CATALOG[b.id]
      const big = def.family === 'battery' || def.family === 'mcu' || def.family === 'buzzer'
      const count = big ? Math.min(1, shown) : shown
      const scale = b.id === 'bat_aaa3' || b.id === 'bat_9v' ? 0.32 : big ? 0.52 : 0.62
      for (let k = 0; k < count; k++) {
        const part = createBinPartMesh(b.id)
        part.scale.setScalar(scale)
        part.position.set(b.centre.x + (k - (count - 1) / 2) * 0.01, b.centre.y - 0.004 + k * 0.002, b.centre.z + (k % 2) * 0.007 - 0.005)
        part.rotation.y = big ? 0.15 : 0.5 + k * 0.7
        inner.add(part)
      }
    }
    this.contents.add(inner)
    inner.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true
    })
    mergeStatic(inner)
  }

  pickables(): THREE.Object3D[] {
    return [...this.bins.values()].map((b) => b.hit)
  }

  setHover(id: ComponentId | null): void {
    const b = id ? this.bins.get(id) : undefined
    this.highlight.visible = !!b
    if (b) this.highlight.position.copy(b.centre).setY(b.centre.y + 0.004)
  }

  /** World position of a bin (parts fly from / to here). */
  binWorld(id: ComponentId): THREE.Vector3 | null {
    const b = this.bins.get(id)
    return b ? this.root.localToWorld(b.centre.clone()) : null
  }
}

function paintLabel(c: HTMLCanvasElement, id: ComponentId, stock: number, due: number): void {
  const ctx = c.getContext('2d')!
  const def = COMPONENT_CATALOG[id]
  ctx.fillStyle = '#fffaf0'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.fillStyle = def.swatch
  ctx.fillRect(0, 0, c.width, 16)
  ctx.fillStyle = '#243447'
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  let size = 56
  ctx.font = `bold ${size}px "Helvetica Neue", Arial, sans-serif`
  while (ctx.measureText(def.variant).width > 150 && size > 28) ctx.font = `bold ${(size -= 2)}px "Helvetica Neue", Arial, sans-serif`
  ctx.fillText(def.variant, 12, 76)
  ctx.font = '24px "Helvetica Neue", Arial, sans-serif'
  ctx.fillStyle = '#5b6778'
  ctx.fillText(def.family === 'resistor' ? 'resistor' : def.family === 'led' ? 'LED' : def.short, 12, 112)
  ctx.textAlign = 'right'
  if (stock === 0) {
    ctx.fillStyle = '#c2410c'
    ctx.font = 'bold 40px "Helvetica Neue", Arial, sans-serif'
    ctx.fillText('EMPTY', c.width - 10, 130)
  } else {
    ctx.fillStyle = '#243447'
    ctx.font = 'bold 50px "Courier New", monospace'
    ctx.fillText(`×${stock}`, c.width - 10, 132)
  }
  if (due) {
    ctx.fillStyle = '#2f7d4f'
    ctx.font = 'bold 24px "Helvetica Neue", Arial, sans-serif'
    ctx.fillText(`+${due} due`, c.width - 10, 60)
  }
}

// ── Blank boards ───────────────────────────────────────────────

/** Physical size of a blank, matching BoardView. */
export function blankFootprint(w: number, h: number): { w: number; d: number } {
  const m = BOARD_MARGIN + PAD_RADIUS
  return { w: (w - 1) * CELL + 2 * m, d: (h - 1) * CELL + 2 * m }
}

/** A short stack of blank protoboards with a price tag. */
export function buildBlankStack(w: number, h: number, price: string): THREE.Group {
  const g = new THREE.Group()
  const { w: bw, d: bd } = blankFootprint(w, h)
  const mat = cachedMat('blank-stack', () => new THREE.MeshStandardMaterial({ color: 0x16804d, roughness: 0.5 }))
  const edge = cachedMat('blank-edge', () => new THREE.MeshStandardMaterial({ color: 0xd7c98f, roughness: 0.7 }))
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, BOARD_THICK, bd), [edge, edge, mat, mat, edge, edge])
    b.position.y = BOARD_THICK / 2 + i * (BOARD_THICK + 0.0004)
    b.rotation.y = 0.05 * Math.sin(i * 2.3)
    b.castShadow = true
    b.receiveShadow = true
    g.add(b)
  }
  const c = document.createElement('canvas')
  c.width = 192
  c.height = 96
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fffaf0'
  ctx.fillRect(0, 0, 192, 96)
  ctx.fillStyle = '#243447'
  ctx.font = 'bold 44px "Helvetica Neue", Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(`${w}×${h}`, 96, 46)
  ctx.font = 'bold 30px "Courier New", monospace'
  ctx.fillStyle = '#2f7d4f'
  ctx.fillText(price, 96, 84)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.018).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }))
  tag.position.set(0, 4 * (BOARD_THICK + 0.0004) + 0.0004, bd / 2 - 0.008)
  tag.rotation.y = -0.08
  g.add(tag)
  const hit = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.014, bd), new THREE.MeshBasicMaterial({ visible: false }))
  hit.position.y = 0.006
  hit.userData.blank = { w, h }
  g.add(hit)
  g.userData.hit = hit
  g.userData.dynamic = true
  return g
}

// ── Craft knife ───────────────────────────────────────────────

export function buildKnife(): THREE.Group {
  const g = new THREE.Group()
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0045, 0.0045, 0.1, 12).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x2a6f9e, roughness: 0.4, metalness: 0.3 }),
  )
  handle.castShadow = true
  g.add(handle)
  const collet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.004, 0.0035, 0.016, 12).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xc9cfd6, roughness: 0.25, metalness: 1 }),
  )
  collet.position.x = 0.058
  g.add(collet)
  const blade = new THREE.Mesh(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0.066, 0.0005, -0.003),
      new THREE.Vector3(0.086, 0.0005, 0.003),
      new THREE.Vector3(0.066, 0.0005, 0.003),
    ]),
    new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.15, metalness: 1, side: THREE.DoubleSide }),
  )
  blade.geometry.computeVertexNormals()
  g.add(blade)
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.025), new THREE.MeshBasicMaterial({ visible: false }))
  hit.position.x = 0.03
  hit.userData.knife = true
  g.add(hit)
  g.userData.hit = hit
  g.userData.dynamic = true
  return g
}
