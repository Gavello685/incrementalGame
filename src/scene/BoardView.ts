import * as THREE from 'three'
import { COMPONENT_CATALOG, type ComponentId } from '../game/Components.ts'
import {
  cellKey,
  footprintCells,
  type BoardState,
  type GridPos,
} from '../game/Board.ts'
import { segmentKey, type CircuitReport } from '../game/Circuit.ts'
import {
  applyPartState,
  cachedGeo,
  cachedMat,
  createGhostMesh,
  createPartMesh,
  setGhostValid,
  textSprite,
  tickPart,
} from './PartMeshes.ts'
import { makePcbTexture } from './textures.ts'
import {
  BOARD_MARGIN,
  BOARD_THICK,
  CELL,
  PAD_HEIGHT,
  PAD_HOLE,
  PAD_RADIUS,
  TRACE_HEIGHT,
  TRACE_WIDTH,
} from './Scale.ts'

export type HoverStyle = 'wire' | 'erase' | 'place' | 'locked' | null

const MAX_DOTS = 600
const DOT_SPACING = 0.009
const DOT_SPEED = 0.022

interface FlowLine {
  pts: THREE.Vector3[]
  cum: number[]
  jump: boolean[]
  length: number
  /** Relative current (0..1): sets dot speed. */
  rate: number
  phase: number
}

export class BoardView {
  readonly root = new THREE.Group()
  /** Everything on the board surface sits under this (y = board top). */
  private surface = new THREE.Group()
  private slab: THREE.Mesh | null = null
  private pcbTexture: THREE.Texture | null = null
  private pads = new Map<string, THREE.Mesh>()
  private parts = new Map<string, THREE.Group>()
  private traceMeshes = new Map<string, THREE.Mesh>()
  private markers = new Map<string, THREE.Sprite>()
  private holes: THREE.Object3D[] = []
  private holesKey = ''
  private locks = new Map<string, THREE.Object3D>()
  private ghosts = new Map<ComponentId, THREE.Group>()
  private activeGhost: THREE.Group | null = null
  private hoverRing: THREE.Mesh
  private hoverBox: THREE.Mesh
  private dots: THREE.InstancedMesh
  private flows: FlowLine[] = []
  private clock = 0
  private hitPlane: THREE.Mesh
  width = 8
  height = 6
  private brand = ''

  constructor() {
    this.root.add(this.surface)
    this.surface.position.y = BOARD_THICK

    this.hoverRing = new THREE.Mesh(
      new THREE.RingGeometry(PAD_RADIUS * 1.25, PAD_RADIUS * 1.7, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.95, depthWrite: false }),
    )
    this.hoverRing.position.y = PAD_HEIGHT + 0.0004
    this.hoverRing.visible = false
    this.hoverRing.renderOrder = 3
    this.surface.add(this.hoverRing)

    this.hoverBox = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff4d4d, transparent: true, opacity: 0.28, depthWrite: false }),
    )
    this.hoverBox.position.y = 0.012
    this.hoverBox.visible = false
    this.hoverBox.renderOrder = 4
    this.surface.add(this.hoverBox)

    this.dots = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.00085, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xfff0a0, toneMapped: false }),
      MAX_DOTS,
    )
    this.dots.count = 0
    this.dots.frustumCulled = false
    this.dots.renderOrder = 5
    this.surface.add(this.dots)

    // Invisible plane used for picking cells.
    this.hitPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ visible: false }),
    )
    this.hitPlane.position.y = PAD_HEIGHT
    this.surface.add(this.hitPlane)
  }

  footprint(): { w: number; h: number } {
    return {
      w: (this.width - 1) * CELL + 2 * BOARD_MARGIN + 2 * PAD_RADIUS,
      h: (this.height - 1) * CELL + 2 * BOARD_MARGIN + 2 * PAD_RADIUS,
    }
  }

  /** The business name printed in the board's silkscreen. */
  setBrand(name: string): void {
    if (name === this.brand) return
    this.brand = name
    if (!this.slab) return
    this.pcbTexture?.dispose()
    this.pcbTexture = makePcbTexture(this.width, this.height, CELL, BOARD_MARGIN + PAD_RADIUS, name)
    const top = (this.slab.material as THREE.MeshStandardMaterial[])[2]
    top.map = this.pcbTexture
    top.needsUpdate = true
  }

  /** Rebuild the bare board for a new size. */
  setSize(width: number, height: number): void {
    if (this.slab && width === this.width && height === this.height) return
    this.width = width
    this.height = height
    for (const p of this.parts.values()) p.removeFromParent()
    this.parts.clear()
    for (const t of this.traceMeshes.values()) t.removeFromParent()
    this.traceMeshes.clear()
    for (const m of this.markers.values()) m.removeFromParent()
    this.markers.clear()
    for (const p of this.pads.values()) p.removeFromParent()
    this.pads.clear()

    const { w, h } = this.footprint()
    if (this.slab) {
      this.slab.geometry.dispose()
      this.slab.removeFromParent()
    }
    this.pcbTexture?.dispose()
    this.pcbTexture = makePcbTexture(width, height, CELL, BOARD_MARGIN + PAD_RADIUS, this.brand)
    const edge = cachedMat('pcb-edge', () => new THREE.MeshStandardMaterial({ color: 0xd7c98f, roughness: 0.7 }))
    const top = new THREE.MeshStandardMaterial({ map: this.pcbTexture, roughness: 0.42, metalness: 0.05 })
    const bottom = cachedMat('pcb-bottom', () => new THREE.MeshStandardMaterial({ color: 0x0f5a35, roughness: 0.6 }))
    const oldTop = (this.slab?.material as THREE.Material[] | undefined)?.[2]
    oldTop?.dispose()
    this.slab = new THREE.Mesh(new THREE.BoxGeometry(w, BOARD_THICK, h), [edge, edge, top, bottom, edge, edge])
    this.slab.position.y = BOARD_THICK / 2
    this.slab.castShadow = true
    this.slab.receiveShadow = true
    this.root.add(this.slab)

    this.hitPlane.scale.set(w, 1, h)

    const padGeo = cachedGeo('pad', () => {
      const shape = new THREE.Shape()
      shape.absarc(0, 0, PAD_RADIUS, 0, Math.PI * 2, false)
      const hole = new THREE.Path()
      hole.absarc(0, 0, PAD_HOLE, 0, Math.PI * 2, true)
      shape.holes.push(hole)
      return new THREE.ExtrudeGeometry(shape, {
        depth: PAD_HEIGHT,
        bevelEnabled: true,
        bevelSize: 0.0002,
        bevelThickness: 0.0001,
        bevelSegments: 1,
        curveSegments: 20,
      }).rotateX(-Math.PI / 2)
    })
    const holeGeo = cachedGeo('pad-hole', () => new THREE.CircleGeometry(PAD_HOLE, 12).rotateX(-Math.PI / 2))
    const holeMat = cachedMat('pad-hole', () => new THREE.MeshBasicMaterial({ color: 0x0b0d10 }))
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = this.cellToLocal({ x, y })
        const pad = new THREE.Mesh(padGeo, padMaterial('idle'))
        pad.position.set(p.x, 0, p.z)
        pad.receiveShadow = true
        const hole = new THREE.Mesh(holeGeo, holeMat)
        hole.position.y = 0.00002
        pad.add(hole)
        this.surface.add(pad)
        this.pads.set(cellKey({ x, y }), pad)
      }
    }
  }

  cellToLocal(cell: { x: number; y: number }): THREE.Vector3 {
    const ox = -((this.width - 1) * CELL) / 2
    const oz = -((this.height - 1) * CELL) / 2
    return new THREE.Vector3(ox + cell.x * CELL, 0, oz + cell.y * CELL)
  }

  /** Nearest cell to a ray hit, or null if the ray misses the board. */
  pickCell(raycaster: THREE.Raycaster): GridPos | null {
    const hit = raycaster.intersectObject(this.hitPlane, false)[0]
    if (!hit) return null
    const local = this.surface.worldToLocal(hit.point.clone())
    const ox = -((this.width - 1) * CELL) / 2
    const oz = -((this.height - 1) * CELL) / 2
    const x = Math.round((local.x - ox) / CELL)
    const y = Math.round((local.z - oz) / CELL)
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return null
    return { x, y }
  }

  cellToWorld(cell: GridPos): THREE.Vector3 {
    const v = this.cellToLocal(cell)
    v.y = PAD_HEIGHT
    return this.surface.localToWorld(v)
  }

  /** The invisible plane over the pads (for shared raycasts). */
  get hitTarget(): THREE.Object3D {
    return this.hitPlane
  }

  /** World anchor above a placed part (for readout tags). */
  partAnchor(uid: string): THREE.Vector3 | null {
    const g = this.parts.get(uid)
    if (!g) return null
    const box = new THREE.Box3().setFromObject(g)
    return new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + 0.004, (box.min.z + box.max.z) / 2)
  }

  hitTest(raycaster: THREE.Raycaster): boolean {
    return raycaster.intersectObject(this.hitPlane, false).length > 0
  }

  private placePartMesh(g: THREE.Object3D, type: ComponentId, origin: GridPos, rotation: number): void {
    const cells = footprintCells(type, origin, rotation)
    let cx = 0
    let cy = 0
    for (const c of cells) {
      cx += c.x
      cy += c.y
    }
    const centre = this.cellToLocal({ x: cx / cells.length, y: cy / cells.length })
    g.position.set(centre.x, 0, centre.z)
    g.userData.baseY = 0
    g.rotation.y = (-rotation * Math.PI) / 2
    // Keep +/− badges reading upright whichever way the part is turned.
    for (const child of g.children) {
      if (child.userData.upright) child.rotation.y = (rotation * Math.PI) / 2
    }
  }

  sync(board: BoardState, circuit: CircuitReport): void {
    this.setSize(board.width, board.height)

    // Parts
    const live = new Set(board.components.map((c) => c.uid))
    for (const [uid, g] of this.parts) {
      if (!live.has(uid)) {
        g.removeFromParent()
        this.parts.delete(uid)
      }
    }
    for (const c of board.components) {
      let g = this.parts.get(c.uid)
      if (!g) {
        g = createPartMesh(c.type)
        g.userData.spawn = 0
        g.scale.setScalar(0.01)
        this.surface.add(g)
        this.parts.set(c.uid, g)
      }
      this.placePartMesh(g, c.type, c.origin, c.rotation)
      const r = circuit.parts.get(c.uid)
      const blink = r?.mcuDriven ? (r.pins.some((p) => p.endsWith(':1')) ? 1 : 0) : undefined
      applyPartState(g, {
        working: !!r?.working,
        fault: r?.severity === 'bad',
        brightness: COMPONENT_CATALOG[c.type].family === 'led' ? (r?.brightness ?? 0) : undefined,
        blink,
      })
    }

    // Customer-fitted parts get a dashed brass outline.
    const lockedNow = new Set<string>()
    for (const c of board.components) {
      if (!c.locked) continue
      lockedNow.add(c.uid)
      let o = this.locks.get(c.uid)
      if (!o) {
        o = lockOutline(footprintCells(c.type, c.origin, c.rotation).map((p) => this.cellToLocal(p)))
        this.surface.add(o)
        this.locks.set(c.uid, o)
      }
    }
    for (const [uid, o] of this.locks) {
      if (!lockedNow.has(uid)) {
        o.removeFromParent()
        this.locks.delete(uid)
      }
    }

    // Mounting holes (keep-out cells): the pad is drilled out.
    const holesKey = board.keepOut.join(';')
    if (holesKey !== this.holesKey) {
      this.holesKey = holesKey
      for (const h of this.holes) h.removeFromParent()
      this.holes = []
      for (const k of board.keepOut) {
        const [x, y] = k.split(',').map(Number)
        const p = this.cellToLocal({ x, y })
        const hole = mountingHole()
        hole.position.set(p.x, 0, p.z)
        this.surface.add(hole)
        this.holes.push(hole)
      }
    }

    // Traces
    const want = new Set<string>()
    for (const t of board.traces) {
      const key = segmentKey(t.a, t.b)
      want.add(key)
      let m = this.traceMeshes.get(key)
      if (!m) {
        m = new THREE.Mesh(
          cachedGeo('trace', () => new THREE.BoxGeometry(CELL, TRACE_HEIGHT, TRACE_WIDTH)),
          traceMaterial(false),
        )
        const a = this.cellToLocal(t.a)
        const b = this.cellToLocal(t.b)
        m.position.set((a.x + b.x) / 2, TRACE_HEIGHT / 2 + 0.00003, (a.z + b.z) / 2)
        m.rotation.y = a.z !== b.z ? Math.PI / 2 : 0
        m.receiveShadow = true
        this.surface.add(m)
        this.traceMeshes.set(key, m)
      }
      m.material = traceMaterial(circuit.liveSegments.has(key))
    }
    for (const [key, m] of this.traceMeshes) {
      if (!want.has(key)) {
        m.removeFromParent()
        this.traceMeshes.delete(key)
      }
    }

    // Pads
    const keepOut = new Set(board.keepOut)
    for (const [key, pad] of this.pads) {
      pad.visible = !keepOut.has(key)
      pad.material = padMaterial(circuit.liveCells.has(key) ? 'live' : 'idle')
    }

    // Fault markers
    const wantMarkers = new Set<string>()
    for (const c of board.components) {
      const r = circuit.parts.get(c.uid)
      if (!r || (r.severity !== 'bad' && r.severity !== 'warn')) continue
      const symbol = r.severity === 'bad' ? '!' : '?'
      const markerKey = `${c.uid}:${symbol}`
      wantMarkers.add(markerKey)
      let s = this.markers.get(markerKey)
      if (!s) {
        s = r.severity === 'bad' ? textSprite('!', '#ffffff', '#e5484d') : textSprite('?', '#3b2a00', '#ffc53d')
        s.scale.setScalar(0.0065)
        this.surface.add(s)
        this.markers.set(markerKey, s)
      }
      const g = this.parts.get(c.uid)!
      s.position.set(g.position.x, 0.02, g.position.z)
      s.userData.baseY = 0.02
    }
    for (const [key, s] of this.markers) {
      if (!wantMarkers.has(key)) {
        s.removeFromParent()
        this.markers.delete(key)
      }
    }

    // Current flow polylines
    this.flows = circuit.flows.map((f) => {
      const pts = f.cells.map((c) => {
        const v = this.cellToLocal(c)
        v.y = TRACE_HEIGHT + 0.0009
        return v
      })
      const cum = [0]
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]))
      const old = this.flows.find((o) => o.pts.length === pts.length && o.pts[0].equals(pts[0]))
      return {
        pts,
        cum,
        jump: f.jumps,
        length: cum[cum.length - 1],
        rate: Math.max(0.15, Math.min(1, f.rate)),
        phase: old?.phase ?? 0,
      }
    })
  }

  setGhost(type: ComponentId | null, cell: GridPos | null, rotation: number, valid: boolean): void {
    if (this.activeGhost) this.activeGhost.visible = false
    if (!type || !cell) {
      this.activeGhost = null
      return
    }
    let g = this.ghosts.get(type)
    if (!g) {
      g = createGhostMesh(type)
      for (const pin of COMPONENT_CATALOG[type].pins) {
        if (!pin.name) continue
        const label = textSprite(pin.name, '#ffffff', 'rgba(24,30,40,0.85)')
        label.scale.setScalar(0.0055)
        // Pin offsets relative to the footprint centre (the mesh origin).
        const cells = footprintCells(type, { x: 0, y: 0 }, 0)
        const cx = cells.reduce((a, c) => a + c.x, 0) / cells.length
        const cy = cells.reduce((a, c) => a + c.y, 0) / cells.length
        label.position.set((pin.dx - cx) * CELL, 0.011, (pin.dy - cy) * CELL)
        g.add(label)
      }
      this.surface.add(g)
      this.ghosts.set(type, g)
    }
    this.placePartMesh(g, type, cell, rotation)
    g.position.y = 0.0015
    setGhostValid(g, valid)
    g.visible = true
    this.activeGhost = g
  }

  setHover(cell: GridPos | null, style: HoverStyle, eraseCells: GridPos[] | null = null): void {
    this.hoverRing.visible = false
    this.hoverBox.visible = false
    if (!cell || !style) return
    if ((style === 'erase' || style === 'locked') && eraseCells && eraseCells.length) {
      const bm = this.hoverBox.material as THREE.MeshBasicMaterial
      bm.color.set(style === 'locked' ? 0xffc53d : 0xff4d4d)
      const xs = eraseCells.map((c) => c.x)
      const ys = eraseCells.map((c) => c.y)
      const a = this.cellToLocal({ x: Math.min(...xs), y: Math.min(...ys) })
      const b = this.cellToLocal({ x: Math.max(...xs), y: Math.max(...ys) })
      this.hoverBox.position.set((a.x + b.x) / 2, 0.012, (a.z + b.z) / 2)
      this.hoverBox.scale.set(b.x - a.x + CELL * 0.9, 1, b.z - a.z + CELL * 0.9)
      this.hoverBox.visible = true
      return
    }
    const p = this.cellToLocal(cell)
    this.hoverRing.position.set(p.x, PAD_HEIGHT + 0.0004, p.z)
    const m = this.hoverRing.material as THREE.MeshBasicMaterial
    m.color.set(style === 'erase' ? 0xff4d4d : style === 'wire' ? 0xffb347 : 0x7fe0a8)
    this.hoverRing.visible = true
  }

  update(dt: number): void {
    this.clock += dt
    for (const g of this.parts.values()) tickPart(g, dt, this.clock)
    for (const s of this.markers.values()) {
      s.position.y = (s.userData.baseY ?? 0.02) + Math.sin(this.clock * 3) * 0.0015
    }
    this.hoverRing.scale.setScalar(1 + Math.sin(this.clock * 6) * 0.06)

    // Current dots: speed follows the current in each path.
    const tmp = new THREE.Matrix4()
    const pos = new THREE.Vector3()
    let n = 0
    for (const f of this.flows) {
      if (f.length <= 0) continue
      f.phase = (f.phase + dt * DOT_SPEED * (0.35 + 0.9 * f.rate)) % DOT_SPACING
      for (let d = f.phase; d < f.length && n < MAX_DOTS; d += DOT_SPACING) {
        let i = 1
        while (i < f.cum.length - 1 && f.cum[i] < d) i++
        const segLen = f.cum[i] - f.cum[i - 1]
        const t = segLen > 0 ? (d - f.cum[i - 1]) / segLen : 0
        pos.lerpVectors(f.pts[i - 1], f.pts[i], t)
        if (f.jump[i - 1]) pos.y += Math.sin(t * Math.PI) * 0.007
        tmp.makeTranslation(pos.x, pos.y, pos.z)
        this.dots.setMatrixAt(n++, tmp)
      }
    }
    this.dots.count = n
    this.dots.instanceMatrix.needsUpdate = true
  }
}

function traceMaterial(live: boolean): THREE.Material {
  return live
    ? cachedMat('trace-live', () =>
        new THREE.MeshStandardMaterial({
          color: 0xf0c070,
          metalness: 0.9,
          roughness: 0.22,
          emissive: 0xb86a10,
          emissiveIntensity: 0.55,
        }),
      )
    : cachedMat('trace', () =>
        new THREE.MeshStandardMaterial({ color: 0xd0954a, metalness: 0.95, roughness: 0.28 }),
      )
}

function padMaterial(state: 'idle' | 'live'): THREE.Material {
  return state === 'live'
    ? cachedMat('pad-live', () =>
        new THREE.MeshStandardMaterial({
          color: 0xf3cf86,
          metalness: 0.9,
          roughness: 0.2,
          emissive: 0x9a5a08,
          emissiveIntensity: 0.45,
        }),
      )
    : cachedMat('pad', () =>
        new THREE.MeshStandardMaterial({ color: 0xd8a45e, metalness: 0.95, roughness: 0.25 }),
      )
}

function mountingHole(): THREE.Object3D {
  const g = new THREE.Group()
  const ring = new THREE.Mesh(
    cachedGeo('mhole-ring', () => new THREE.RingGeometry(PAD_RADIUS * 1.1, PAD_RADIUS * 1.9, 32).rotateX(-Math.PI / 2)),
    cachedMat('mhole-ring', () => new THREE.MeshStandardMaterial({ color: 0xc9cfd6, metalness: 1, roughness: 0.3 })),
  )
  ring.position.y = 0.0002
  g.add(ring)
  const hole = new THREE.Mesh(
    cachedGeo('mhole', () => new THREE.CircleGeometry(PAD_RADIUS * 1.12, 28).rotateX(-Math.PI / 2)),
    cachedMat('mhole', () => new THREE.MeshBasicMaterial({ color: 0x07080a })),
  )
  hole.position.y = 0.00025
  g.add(hole)
  const cross = new THREE.Mesh(
    cachedGeo('mhole-x', () => new THREE.RingGeometry(PAD_RADIUS * 2.2, PAD_RADIUS * 2.45, 32).rotateX(-Math.PI / 2)),
    cachedMat('mhole-x', () => new THREE.MeshBasicMaterial({ color: 0xf1f3e8, transparent: true, opacity: 0.7 })),
  )
  cross.position.y = 0.0001
  g.add(cross)
  return g
}

/** Brass outline around a customer-fitted part. */
function lockOutline(cells: THREE.Vector3[]): THREE.Object3D {
  const xs = cells.map((c) => c.x)
  const zs = cells.map((c) => c.z)
  const pad = CELL * 0.45
  const x0 = Math.min(...xs) - pad
  const x1 = Math.max(...xs) + pad
  const z0 = Math.min(...zs) - pad
  const z1 = Math.max(...zs) + pad
  const pts = [
    new THREE.Vector3(x0, 0.0006, z0),
    new THREE.Vector3(x1, 0.0006, z0),
    new THREE.Vector3(x1, 0.0006, z1),
    new THREE.Vector3(x0, 0.0006, z1),
    new THREE.Vector3(x0, 0.0006, z0),
  ]
  const geo = new THREE.BufferGeometry().setFromPoints(pts)
  const line = new THREE.Line(
    geo,
    cachedMat('lock-line', () => new THREE.LineDashedMaterial({ color: 0xffc53d, dashSize: 0.003, gapSize: 0.002 })),
  )
  line.computeLineDistances()
  return line
}
