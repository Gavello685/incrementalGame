import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { ComponentId } from '../game/Components.ts'
import type { BoardState, GridPos } from '../game/Board.ts'
import type { CircuitReport } from '../game/Circuit.ts'
import type { ProductionState } from '../game/Production.ts'
import { BoardView, type HoverStyle } from './BoardView.ts'
import { CameraRig, type CameraMode, type ScreenInsets } from './CameraRig.ts'
import { createOrganizer } from './Organizer.ts'
import { ProductionLineView, type LineLevels } from './ProductionLineView.ts'
import { cachedGeo, cachedMat } from './PartMeshes.ts'
import { makeFloorTexture, makePegboardTexture, makeWoodTexture } from './textures.ts'
import { BOARD_THICK, DESK_DEPTH, DESK_HEIGHT, DESK_WIDTH } from './Scale.ts'

const DESK_TOP = DESK_HEIGHT
const DESK_SLAB = 0.04
const MAT_POS = new THREE.Vector3(0, DESK_TOP + 0.003, 0.04)
const BOARD_REST = new THREE.Vector3(MAT_POS.x, DESK_TOP + 0.0045, MAT_POS.z)
const STACK_POS = new THREE.Vector3(0.44, DESK_TOP, -0.2)
const OUTBOX_POS = new THREE.Vector3(0.44, DESK_TOP, 0.16)
const LINE_POS = new THREE.Vector3(2.05, 0.86, -0.3)

type BoardAnim =
  | { kind: 'idle' }
  | { kind: 'ship'; t: number; midpoint: (() => void) | null }

export class WorkbenchScene {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  readonly rig: CameraRig
  readonly boardView = new BoardView()
  readonly line = new ProductionLineView()

  private boardRoot = new THREE.Group()
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private workTargets: THREE.Object3D[] = []
  private organizer: THREE.Group | null = null
  private organizerKey = ''
  private outboxStack = new THREE.Group()
  private outboxCount = -1
  private anim: BoardAnim = { kind: 'idle' }
  private clock = 0
  private host: HTMLElement

  constructor(host: HTMLElement) {
    this.host = host
    this.scene.background = new THREE.Color(0xe4e9ef)
    this.scene.fog = new THREE.Fog(0xe4e9ef, 7, 16)

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.01, 40)
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.95
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    host.appendChild(this.renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.55
    pmrem.dispose()

    this.rig = new CameraRig(this.camera, this.renderer.domElement, {
      minX: -2.4,
      maxX: 3.2,
      minZ: 0.62,
      maxZ: 2.8,
    })

    this.buildRoom()
    this.buildDesk()
    this.buildProps()

    this.boardRoot.add(this.boardView.root)
    this.boardRoot.position.copy(BOARD_REST)
    this.scene.add(this.boardRoot)

    this.line.root.position.copy(LINE_POS)
    this.scene.add(this.line.root)

    this.resize()
    window.addEventListener('resize', () => this.resize())
    new ResizeObserver(() => this.resize()).observe(host)
  }

  // ── World building ────────────────────────────────────────────

  private buildRoom(): void {
    this.scene.add(new THREE.HemisphereLight(0xf4f7ff, 0xb08a60, 0.9))

    const sun = new THREE.DirectionalLight(0xfff0d8, 1.5)
    sun.position.set(-2.2, 4.5, 2.6)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.left = -3
    sun.shadow.camera.right = 4
    sun.shadow.camera.top = 2.5
    sun.shadow.camera.bottom = -2
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 12
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.02
    this.scene.add(sun)

    const fill = new THREE.DirectionalLight(0xbcd6ff, 0.4)
    fill.position.set(3, 3, 1)
    this.scene.add(fill)

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshStandardMaterial({ map: makeFloorTexture(), roughness: 0.9 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.x = 0.5
    floor.receiveShadow = true
    this.scene.add(floor)

    const wallMat = new THREE.MeshStandardMaterial({ map: makePegboardTexture(), roughness: 0.92 })
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 3.2), wallMat)
    wall.position.set(0.5, 1.6, -0.95)
    wall.receiveShadow = true
    this.scene.add(wall)

    const paint = new THREE.MeshStandardMaterial({ color: 0xe9e2d6, roughness: 0.95 })
    const left = new THREE.Mesh(new THREE.PlaneGeometry(5, 3.2), paint)
    left.rotation.y = Math.PI / 2
    left.position.set(-3.3, 1.6, 1.5)
    this.scene.add(left)
    const right = new THREE.Mesh(new THREE.PlaneGeometry(5, 3.2), paint)
    right.rotation.y = -Math.PI / 2
    right.position.set(4.3, 1.6, 1.5)
    this.scene.add(right)

    const skirting = new THREE.Mesh(
      new THREE.BoxGeometry(7.6, 0.1, 0.02),
      new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.7 }),
    )
    skirting.position.set(0.5, 0.05, -0.94)
    this.scene.add(skirting)

    // Window with a soft glow
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.95, 0.05),
      new THREE.MeshStandardMaterial({ color: 0xf7f3ec, roughness: 0.6 }),
    )
    frame.position.set(-1.6, 1.75, -0.93)
    this.scene.add(frame)
    const pane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.08, 0.83),
      new THREE.MeshBasicMaterial({ color: 0xdff0ff }),
    )
    pane.position.set(-1.6, 1.75, -0.9)
    this.scene.add(pane)
    for (const [w, h, x, y] of [[0.03, 0.83, -1.6, 1.75], [1.08, 0.03, -1.6, 1.75]] as const) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02), frame.material)
      bar.position.set(x, y, -0.89)
      this.scene.add(bar)
    }

    // Wall shelf with storage bins
    const shelf = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.025, 0.2),
      new THREE.MeshStandardMaterial({ map: makeWoodTexture(), roughness: 0.6 }),
    )
    shelf.position.set(0.15, 1.42, -0.84)
    shelf.castShadow = true
    this.scene.add(shelf)
    const binColors = [0xff6b4a, 0xffd56b, 0x2a9d8f, 0x5b8def]
    binColors.forEach((c, i) => {
      const bin = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.12, 0.16),
        new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }),
      )
      bin.position.set(-0.27 + i * 0.24, 1.495, -0.83)
      bin.castShadow = true
      this.scene.add(bin)
    })
  }

  private buildDesk(): void {
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(DESK_WIDTH, DESK_SLAB, DESK_DEPTH),
      new THREE.MeshStandardMaterial({ map: makeWoodTexture(), roughness: 0.55, metalness: 0.02 }),
    )
    top.position.set(0, DESK_TOP - DESK_SLAB / 2, 0)
    top.receiveShadow = true
    top.castShadow = true
    this.scene.add(top)
    this.workTargets.push(top)

    const legMat = new THREE.MeshStandardMaterial({ color: 0x3b4250, roughness: 0.5, metalness: 0.4 })
    const legH = DESK_TOP - DESK_SLAB
    for (const x of [-DESK_WIDTH / 2 + 0.06, DESK_WIDTH / 2 - 0.06]) {
      for (const z of [-DESK_DEPTH / 2 + 0.06, DESK_DEPTH / 2 - 0.06]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, legH, 0.045), legMat)
        leg.position.set(x, legH / 2, z)
        leg.castShadow = true
        this.scene.add(leg)
      }
    }
    const brace = new THREE.Mesh(new THREE.BoxGeometry(DESK_WIDTH - 0.12, 0.05, 0.03), legMat)
    brace.position.set(0, 0.2, -DESK_DEPTH / 2 + 0.06)
    this.scene.add(brace)

    // Anti-static work mat
    const mat = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.003, 0.25),
      new THREE.MeshStandardMaterial({ color: 0x2c5b8c, roughness: 0.9 }),
    )
    mat.position.copy(MAT_POS).setY(DESK_TOP + 0.0015)
    mat.receiveShadow = true
    this.scene.add(mat)
    this.workTargets.push(mat)
    const grid = new THREE.Mesh(
      new THREE.PlaneGeometry(0.3, 0.23),
      new THREE.MeshStandardMaterial({ color: 0x356aa0, roughness: 0.95, transparent: true, opacity: 0.5 }),
    )
    grid.rotation.x = -Math.PI / 2
    grid.position.copy(MAT_POS).setY(DESK_TOP + 0.0031)
    this.scene.add(grid)
  }

  private buildProps(): void {
    // Blank board stack
    const blankMat = new THREE.MeshStandardMaterial({ color: 0x16804d, roughness: 0.5 })
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.15, BOARD_THICK, 0.12), blankMat)
      b.position.set(STACK_POS.x, STACK_POS.y + 0.001 + i * 0.0025, STACK_POS.z)
      b.rotation.y = 0.06 * Math.sin(i * 2.3)
      b.castShadow = true
      b.receiveShadow = true
      this.scene.add(b)
    }

    // Outbox tray
    const trayMat = new THREE.MeshStandardMaterial({ color: 0xff8a65, roughness: 0.5 })
    const tray = new THREE.Group()
    const floor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.004, 0.16), trayMat)
    tray.add(floor)
    for (const [x, z, w, d] of [[0, -0.08, 0.2, 0.006], [0, 0.08, 0.2, 0.006], [-0.1, 0, 0.006, 0.16], [0.1, 0, 0.006, 0.16]]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, d), trayMat)
      wall.position.set(x, 0.015, z)
      wall.castShadow = true
      tray.add(wall)
    }
    tray.position.copy(OUTBOX_POS).setY(DESK_TOP + 0.002)
    tray.rotation.y = -0.12
    this.scene.add(tray)
    this.outboxStack.position.copy(tray.position)
    this.outboxStack.rotation.y = -0.12
    this.scene.add(this.outboxStack)

    this.buildLamp()
    this.buildSolderStation(0.18, -0.25)
    this.addMug(-0.52, 0.2)

    const note = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.001, 0.07),
      new THREE.MeshStandardMaterial({ color: 0xffe98a, roughness: 0.85 }),
    )
    note.position.set(-0.3, DESK_TOP + 0.001, 0.26)
    note.rotation.y = 0.3
    this.scene.add(note)
  }

  private buildLamp(): void {
    const metal = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.4, metalness: 0.6 })
    const accent = new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.4 })
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.02, 24), metal)
    base.position.set(0.56, DESK_TOP + 0.01, -0.26)
    base.castShadow = true
    this.scene.add(base)
    const pivot = new THREE.Vector3(0.56, DESK_TOP + 0.02, -0.26)
    const elbow = new THREE.Vector3(0.48, DESK_TOP + 0.4, -0.3)
    const headPos = new THREE.Vector3(0.22, DESK_TOP + 0.5, -0.06)
    const arm = (a: THREE.Vector3, b: THREE.Vector3) => {
      const len = a.distanceTo(b)
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 10), accent)
      m.position.copy(a).add(b).multiplyScalar(0.5)
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
      m.castShadow = true
      this.scene.add(m)
      const joint = new THREE.Mesh(new THREE.SphereGeometry(0.014, 14, 10), metal)
      joint.position.copy(b)
      this.scene.add(joint)
    }
    arm(pivot, elbow)
    arm(elbow, headPos)
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.065, 0.09, 28, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.4, side: THREE.DoubleSide }),
    )
    shade.position.copy(headPos)
    shade.lookAt(MAT_POS)
    shade.rotateX(Math.PI / 2)
    this.scene.add(shade)
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff4d6, toneMapped: false }),
    )
    bulb.position.copy(headPos).lerp(MAT_POS, 0.03)
    this.scene.add(bulb)

    const spot = new THREE.SpotLight(0xffe2b8, 2.4, 2.5, Math.PI / 6, 0.6, 1.2)
    spot.position.copy(headPos).lerp(MAT_POS, 0.08)
    spot.target.position.copy(MAT_POS)
    spot.castShadow = true
    spot.shadow.mapSize.set(2048, 2048)
    spot.shadow.camera.near = 0.1
    spot.shadow.camera.far = 1.5
    spot.shadow.bias = -0.00015
    spot.shadow.normalBias = 0.001
    this.scene.add(spot)
    this.scene.add(spot.target)
  }

  private buildSolderStation(x: number, z: number): void {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.07, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x3b4250, roughness: 0.5 }),
    )
    body.position.set(x, DESK_TOP + 0.035, z)
    body.castShadow = true
    this.scene.add(body)
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.05, 0.022),
      new THREE.MeshBasicMaterial({ color: 0xff5a36, toneMapped: false }),
    )
    face.position.set(x - 0.02, DESK_TOP + 0.045, z + 0.0505)
    this.scene.add(face)
    const knob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.012, 18),
      new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.4 }),
    )
    knob.rotation.x = Math.PI / 2
    knob.position.set(x + 0.03, DESK_TOP + 0.035, z + 0.056)
    this.scene.add(knob)
    // Iron holder spiral + iron
    const coil = new THREE.Mesh(
      new THREE.TorusKnotGeometry(0.014, 0.002, 64, 6, 1, 8),
      new THREE.MeshStandardMaterial({ color: 0xc9cfd6, metalness: 1, roughness: 0.3 }),
    )
    coil.position.set(x + 0.12, DESK_TOP + 0.04, z)
    coil.rotation.z = 0.7
    this.scene.add(coil)
    const iron = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.006, 0.17, 12),
      new THREE.MeshStandardMaterial({ color: 0x2d3440, roughness: 0.5 }),
    )
    iron.position.set(x + 0.13, DESK_TOP + 0.06, z)
    iron.rotation.z = 0.9
    iron.castShadow = true
    this.scene.add(iron)
    // Solder spool
    const spool = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.025, 24),
      new THREE.MeshStandardMaterial({ color: 0xbfc6ce, metalness: 0.9, roughness: 0.3 }),
    )
    spool.rotation.z = Math.PI / 2
    spool.position.set(x - 0.1, DESK_TOP + 0.025, z + 0.02)
    spool.castShadow = true
    this.scene.add(spool)
  }

  private addMug(x: number, z: number): void {
    const g = new THREE.Group()
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.037, 0.032, 0.09, 24),
      new THREE.MeshStandardMaterial({ color: 0xfff6ec, roughness: 0.35 }),
    )
    cup.position.y = 0.045
    cup.castShadow = true
    g.add(cup)
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0375, 0.0375, 0.02, 24),
      new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.4 }),
    )
    band.position.y = 0.045
    g.add(band)
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.022, 0.006, 10, 20, Math.PI),
      cup.material,
    )
    handle.rotation.z = -Math.PI / 2
    handle.position.set(0.037, 0.045, 0)
    g.add(handle)
    const drink = new THREE.Mesh(
      new THREE.CircleGeometry(0.033, 20),
      new THREE.MeshStandardMaterial({ color: 0x5b3620, roughness: 0.2 }),
    )
    drink.rotation.x = -Math.PI / 2
    drink.position.y = 0.082
    g.add(drink)
    g.position.set(x, DESK_TOP, z)
    this.scene.add(g)
  }

  // ── State sync ───────────────────────────────────────────────

  setUnlockedParts(parts: ComponentId[]): void {
    const key = parts.join(',')
    if (key === this.organizerKey) return
    this.organizerKey = key
    this.organizer?.removeFromParent()
    this.organizer = createOrganizer(parts)
    this.organizer.position.set(-0.42, DESK_TOP, -0.17)
    this.organizer.rotation.y = 0.06
    this.scene.add(this.organizer)
  }

  setShippedCount(n: number): void {
    const shown = Math.min(8, n)
    if (shown === this.outboxCount) return
    this.outboxCount = shown
    this.outboxStack.clear()
    const geo = cachedGeo('outbox-board', () => new THREE.BoxGeometry(0.15, BOARD_THICK * 2, 0.12))
    const mat = cachedMat('outbox-board', () => new THREE.MeshStandardMaterial({ color: 0x1a8a55, roughness: 0.5 }))
    for (let i = 0; i < shown; i++) {
      const b = new THREE.Mesh(geo, mat)
      b.position.y = 0.006 + i * 0.004
      b.rotation.y = 0.08 * Math.sin(i * 1.7)
      b.castShadow = true
      this.outboxStack.add(b)
    }
  }

  syncBoard(board: BoardState, circuit: CircuitReport): void {
    this.boardView.sync(board, circuit)
    const { w, h } = this.boardView.footprint()
    this.rig.setBenchTarget(
      new THREE.Vector3(BOARD_REST.x, BOARD_REST.y + 0.004, BOARD_REST.z),
      w / 2,
      h / 2,
    )
  }

  syncLine(levels: LineLevels, prod: ProductionState, status: string): void {
    this.line.setLevels(levels)
    this.line.sync(prod, status)
  }

  setCameraMode(mode: CameraMode): void {
    this.rig.setMode(mode)
  }

  setInsets(insets: ScreenInsets): void {
    this.rig.setInsets(insets)
  }

  isBenchReady(): boolean {
    return this.rig.mode === 'bench' && this.anim.kind === 'idle'
  }

  /** Slide the finished board into the outbox, then bring in a fresh blank. */
  playShip(midpoint: () => void): void {
    if (this.anim.kind === 'ship' && this.anim.midpoint) this.anim.midpoint()
    this.anim = { kind: 'ship', t: 0, midpoint }
  }

  // ── Picking ──────────────────────────────────────────────────

  private setRay(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
  }

  pickCell(clientX: number, clientY: number): GridPos | null {
    if (!this.isBenchReady()) return null
    this.setRay(clientX, clientY)
    return this.boardView.pickCell(this.raycaster)
  }

  /** Screen position of a pad (used by automated tests). */
  cellToScreen(cell: GridPos): { x: number; y: number } {
    const v = this.boardView.cellToWorld(cell).project(this.camera)
    const rect = this.renderer.domElement.getBoundingClientRect()
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height }
  }

  hitWorkArea(clientX: number, clientY: number): boolean {
    this.setRay(clientX, clientY)
    if (this.boardView.hitTest(this.raycaster)) return true
    const hit = this.raycaster.intersectObjects(this.workTargets, false)[0]
    return !!hit && hit.distance < 2.2
  }

  setGhost(type: ComponentId | null, cell: GridPos | null, rotation: number, valid: boolean): void {
    this.boardView.setGhost(type, cell, rotation, valid)
  }

  setHover(cell: GridPos | null, style: HoverStyle, eraseCells: GridPos[] | null = null): void {
    this.boardView.setHover(cell, style, eraseCells)
  }

  // ── Frame ────────────────────────────────────────────────────

  resize(): void {
    const w = this.host.clientWidth || window.innerWidth
    const h = this.host.clientHeight || window.innerHeight
    this.camera.aspect = w / h
    this.rig.setViewport(w, h)
    this.renderer.setSize(w, h, false)
  }

  render(dt: number): void {
    this.clock += dt
    this.rig.update(dt)
    this.boardView.update(dt)
    this.line.update(dt)
    this.updateBoardAnim(dt)
    this.renderer.render(this.scene, this.camera)
  }

  private updateBoardAnim(dt: number): void {
    if (this.anim.kind !== 'ship') return
    const a = this.anim
    a.t += dt / 1.3
    if (a.t < 0.5) {
      // Lift and slide into the outbox.
      const t = a.t / 0.5
      const e = t * t * (3 - 2 * t)
      this.boardRoot.position.lerpVectors(BOARD_REST, OUTBOX_POS.clone().setY(DESK_TOP + 0.03), e)
      this.boardRoot.position.y += Math.sin(e * Math.PI) * 0.06
      this.boardRoot.rotation.y = -0.12 * e
    } else {
      if (a.midpoint) {
        a.midpoint()
        a.midpoint = null
      }
      // Fresh blank slides in from the stack.
      const t = Math.min(1, (a.t - 0.5) / 0.5)
      const e = 1 - Math.pow(1 - t, 3)
      this.boardRoot.position.lerpVectors(STACK_POS.clone().setY(DESK_TOP + 0.02), BOARD_REST, e)
      this.boardRoot.position.y += Math.sin(e * Math.PI) * 0.04
      this.boardRoot.rotation.y = 0.1 * (1 - e)
      if (t >= 1) {
        this.boardRoot.position.copy(BOARD_REST)
        this.boardRoot.rotation.y = 0
        this.anim = { kind: 'idle' }
      }
    }
  }
}
