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
import { makeWoodTexture } from './textures.ts'
import { buildLampShade } from './Props.ts'
import { STREET_FOG } from './Street.ts'
import { buildShop, ROOM, WINDOWS, WIN_Y0, WIN_Y1, type Shop } from './Shop.ts'
import { RenderQuality, type Quality } from './Quality.ts'
import { mergeStatic } from './mergeStatic.ts'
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
  private shop: Shop | null = null
  private quality: RenderQuality
  /** Shadow maps are redrawn only when something that casts has moved. */
  private shadowsDirty = true
  private shadowClock = 0
  private lineKey = ''
  private envMap: THREE.Texture

  constructor(host: HTMLElement) {
    this.host = host
    this.scene.background = new THREE.Color(STREET_FOG.color)
    // Fog only reaches the street: it starts well beyond the far wall.
    this.scene.fog = new THREE.Fog(STREET_FOG.color, STREET_FOG.near, STREET_FOG.far)

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.01, 160)
    // Multisampling is a big share of the fill cost. High-density screens
    // (devicePixelRatio ≥ 1.5) hide the jaggies anyway, so they go without.
    const aaParam = new URLSearchParams(location.search).get('aa')
    const antialias = aaParam ? aaParam !== '0' : (window.devicePixelRatio || 1) < 1.5
    this.renderer = new THREE.WebGLRenderer({ antialias, powerPreference: 'high-performance' })
    this.quality = new RenderQuality(this.renderer)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    host.appendChild(this.renderer.domElement)

    // Reflections only on metal (see useEnvOnMetal): a scene-wide environment
    // map costs every pixel and adds a sheen that follows the viewer.
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()

    this.rig = new CameraRig(this.camera, this.renderer.domElement, {
      minX: -2.3,
      maxX: 3.95,
      minZ: 0.62,
      maxZ: 2.7,
    })

    this.buildRoom()
    // Desk furniture and props are static: gather what they add and merge it.
    const before = new Set(this.scene.children)
    this.buildDesk()
    this.buildProps()
    const deskStatic = new THREE.Group()
    deskStatic.name = 'desk-static'
    for (const o of [...this.scene.children]) {
      if (before.has(o) || (o as THREE.Light).isLight || o === this.outboxStack || o.children.includes(this.outboxStack)) continue
      deskStatic.attach(o)
    }
    for (const t of this.workTargets) t.userData.dynamic = true
    this.scene.add(deskStatic)
    this.prepareStatic(deskStatic)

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

  /**
   * Static geometry: decide who receives shadows, give metals reflections,
   * then merge by material.
   *
   * Only low surfaces receive shadows: the sun patches land on the floor and
   * the desk lamp's pool on the desk. Walls, ceiling and anything high up
   * skip the shadow lookups, which are the most expensive part of a pixel.
   */
  private prepareStatic(root: THREE.Object3D, transparent = false): void {
    root.updateMatrixWorld(true)
    const box = new THREE.Box3()
    root.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      box.setFromObject(m)
      m.receiveShadow = box.min.y < 1.1 && box.max.y < 2.0
    })
    this.useEnvOnMetal(root)
    mergeStatic(root, { transparent })
  }

  private useEnvOnMetal(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mats = (o as THREE.Mesh).material
      if (!mats) return
      for (const m of Array.isArray(mats) ? mats : [mats]) {
        const sm = m as THREE.MeshStandardMaterial
        if (sm.isMeshStandardMaterial && sm.metalness >= 0.5 && !sm.envMap) {
          sm.envMap = this.envMap
          sm.envMapIntensity = 0.6
          sm.needsUpdate = true
        }
      }
    })
  }

  private buildRoom(): void {
    this.scene.add(new THREE.HemisphereLight(0xfff3e2, 0x6b5440, 1.15))

    // Afternoon sun from the street side. Only the front wall casts its
    // shadow, so it falls through the windows as bright patches on the floor
    // (dappled by the street trees outside).
    const sun = new THREE.DirectionalLight(0xffe6c4, 3.2)
    sun.position.set(-1.4, 4.6, 9.5)
    sun.target.position.set(0.4, 0, 1.6)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.left = -6
    sun.shadow.camera.right = 6
    sun.shadow.camera.top = 5
    sun.shadow.camera.bottom = -5
    sun.shadow.camera.near = 0.5
    sun.shadow.camera.far = 20
    sun.shadow.bias = -0.0003
    sun.shadow.normalBias = 0.025
    sun.shadow.radius = 3
    this.scene.add(sun)
    this.scene.add(sun.target)

    // One warm ceiling fill between the two panels. Every light is paid for
    // on every pixel, so the room makes do with this, the sun and the lamp.
    const fill = new THREE.PointLight(0xffe2bd, 4.2, 9, 1.2)
    fill.position.set(0.6, 2.35, 1.15)
    this.scene.add(fill)

    this.shop = buildShop()
    this.scene.add(this.shop.root)
    this.prepareStatic(this.shop.root)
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
    // Bell shade with its open end aimed at the mat.
    const aim = MAT_POS.clone().sub(headPos).normalize()
    const shade = buildLampShade(0xff6b4a)
    shade.position.copy(headPos)
    shade.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), aim)
    this.scene.add(shade)

    const spot = new THREE.SpotLight(0xffe2b8, 2.4, 2.5, Math.PI / 6, 0.6, 1.2)
    spot.position.copy(headPos).addScaledVector(aim, 0.06)
    spot.target.position.copy(MAT_POS)
    spot.castShadow = true
    spot.shadow.mapSize.set(1024, 1024)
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
    // The organiser's lids all lie flat on one tray, so they merge too.
    this.prepareStatic(this.organizer, true)
    this.shadowsDirty = true
  }

  setShippedCount(n: number): void {
    const shown = Math.min(8, n)
    if (shown === this.outboxCount) return
    this.outboxCount = shown
    this.shadowsDirty = true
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
    this.useEnvOnMetal(this.boardView.root)
    this.shadowsDirty = true
    const { w, h } = this.boardView.footprint()
    this.rig.setBenchTarget(
      new THREE.Vector3(BOARD_REST.x, BOARD_REST.y + 0.004, BOARD_REST.z),
      w / 2,
      h / 2,
    )
  }

  syncLine(levels: LineLevels, prod: ProductionState, status: string): void {
    // Called every frame: only a change of equipment needs fresh shadows.
    const key = JSON.stringify(levels)
    if (key !== this.lineKey) {
      this.lineKey = key
      this.shadowsDirty = true
    }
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

  /** 2 = sharp, 1 = native pixels, 0 = reduced resolution. Locks the level. */
  setQuality(q: Quality): void {
    this.quality.set(q)
    this.resize()
  }

  /** Is the screen centre (crosshair) over the desk? */
  crosshairOnDesk(): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect()
    return this.hitWorkArea(rect.left + rect.width / 2, rect.top + rect.height / 2)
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
    this.shop?.update(dt)
    this.rig.update(dt)
    this.boardView.update(dt)
    this.line.update(dt)
    this.updateBoardAnim(dt)
    if (this.quality.sample(dt)) this.resize()
    // Moving casters (the shipping board, the assembly line) refresh the
    // shadows a few times a second; otherwise they're drawn once and kept.
    this.shadowClock += dt
    const moving = this.anim.kind === 'ship' || this.line.animating
    if (this.shadowsDirty || (moving && this.shadowClock > 0.12)) {
      this.renderer.shadowMap.needsUpdate = true
      this.shadowsDirty = false
      this.shadowClock = 0
    }
    this.cullStreet()
    this.renderer.render(this.scene, this.camera)
  }

  private street: THREE.Object3D | null = null
  private readonly frustum = new THREE.Frustum()
  private readonly viewProj = new THREE.Matrix4()
  private readonly windowBoxes = WINDOWS.map(([a, b]) => new THREE.Box3(new THREE.Vector3(a, WIN_Y0, ROOM.z1 - 0.3), new THREE.Vector3(b, WIN_Y1, ROOM.z1 + 0.3)))

  /** The street is only seen through the windows: skip it when neither is in view. */
  private cullStreet(): void {
    this.street ??= this.shop?.root.getObjectByName('street') ?? null
    if (!this.street) return
    this.camera.updateMatrixWorld()
    this.viewProj.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.viewProj)
    this.street.visible = this.windowBoxes.some((b) => this.frustum.intersectsBox(b))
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
