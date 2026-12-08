import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { ComponentId } from '../game/Components.ts'
import type { BoardState, GridPos } from '../game/Board.ts'
import type { CircuitReport } from '../game/Circuit.ts'
import type { ProductionState } from '../game/Production.ts'
import { BoardView, type HoverStyle } from './BoardView.ts'
import { CameraRig, type CameraMode, type ScreenInsets } from './CameraRig.ts'
import { ProductionLineView, type LineLevels } from './ProductionLineView.ts'
import { createPartMesh } from './PartMeshes.ts'
import { PartBins, buildBlankStack, buildKnife } from './PartBins.ts'
import { PackingStation } from './PackingStation.ts'
import { Paper } from './Paper.ts'
import { makeWoodTexture } from './textures.ts'
import { buildLampShade } from './Props.ts'
import { STREET_FOG } from './Street.ts'
import { Weather, type WeatherKind, type WeatherLights } from './Weather.ts'
import { buildShop, ROOM, WINDOWS, WIN_Y0, WIN_Y1, type Shop } from './Shop.ts'
import { RenderQuality, type Quality } from './Quality.ts'
import { mergeStatic } from './mergeStatic.ts'
import { DESK_DEPTH, DESK_HEIGHT, DESK_WIDTH } from './Scale.ts'

const DESK_TOP = DESK_HEIGHT
const DESK_SLAB = 0.04
const MAT_POS = new THREE.Vector3(0, DESK_TOP + 0.003, 0.04)
const BOARD_REST = new THREE.Vector3(MAT_POS.x, DESK_TOP + 0.0045, MAT_POS.z)
const LINE_POS = new THREE.Vector3(2.05, 0.86, -0.3)
/** Front edge of the parts rack, just behind the mat. */
const BINS_POS = new THREE.Vector3(0, DESK_TOP, -0.058)
const KNIFE_POS = new THREE.Vector3(0.07, DESK_TOP + 0.0045, 0.165)
/** Where each blank size rests on the desk (left of the mat). */
const BLANK_SPOTS: Record<string, [number, number, number]> = {
  '5x4': [-0.17, -0.005, 0.04],
  '6x4': [-0.185, 0.1, -0.03],
  '8x6': [-0.3, -0.03, 0.05],
  '10x8': [-0.33, 0.13, -0.04],
}
/** Note slots to the right of the mat. */
export const NOTE_SLOTS: Array<[number, number, number]> = [
  [0.172, 0.045, -0.035],
  [0.3, 0.03, 0.07],
  [0.25, 0.19, 0.13],
]
const CLIPBOARD_POS = new THREE.Vector3(1.12, 1.02, 0.46)

/** What is under the pointer. */
export type Interact =
  | { kind: 'board'; cell: GridPos | null }
  | { kind: 'bin'; part: ComponentId }
  | { kind: 'paper'; paper: Paper; spot: string | null }
  | { kind: 'blank'; w: number; h: number }
  | { kind: 'knife' }
  | { kind: 'pack' }
  | { kind: 'desk' }

export interface InteractHit {
  it: Interact
  point: THREE.Vector3
  distance: number
}

export class WorkbenchScene {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  readonly rig: CameraRig
  readonly boardView = new BoardView()
  readonly line = new ProductionLineView()

  readonly bins = new PartBins()
  readonly packing = new PackingStation()
  readonly papers = new Set<Paper>()
  readonly clipboard: Paper
  private boardRoot = new THREE.Group()
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private workTargets: THREE.Object3D[] = []
  private blankStacks = new Map<string, THREE.Group>()
  private blankKey = ''
  private knife: THREE.Group
  private held: { type: ComponentId; mesh: THREE.Group } | null = null
  private heldTarget: THREE.Vector3 | null = null
  private inspected: Paper | null = null
  private carrying = false
  private boardDrop = 0
  private clock = 0
  private host: HTMLElement
  private shop: Shop | null = null
  private quality: RenderQuality
  /** Shadow maps are redrawn only when something that casts has moved. */
  private shadowsDirty = true
  private shadowClock = 0
  private lineKey = ''
  private lights: WeatherLights | null = null
  private weather: Weather
  private envMap: THREE.Texture

  constructor(host: HTMLElement, opts: { antialias?: boolean | null } = {}) {
    this.host = host
    this.scene.background = new THREE.Color(STREET_FOG.color)
    // Fog only reaches the street: it starts well beyond the far wall.
    this.scene.fog = new THREE.Fog(STREET_FOG.color, STREET_FOG.near, STREET_FOG.far)

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.01, 160)
    // Multisampling is a big share of the fill cost. High-density screens
    // (devicePixelRatio ≥ 1.5) hide the jaggies anyway, so they go without.
    const aaParam = new URLSearchParams(location.search).get('aa')
    const antialias = aaParam ? aaParam !== '0' : (opts.antialias ?? (window.devicePixelRatio || 1) < 1.5)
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
      if (before.has(o) || (o as THREE.Light).isLight) continue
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

    // Interactive bench pieces (not merged: they change or move).
    this.bins.root.position.copy(BINS_POS)
    this.scene.add(this.bins.root)
    this.knife = buildKnife()
    this.knife.position.copy(KNIFE_POS)
    this.knife.rotation.y = 0.35
    this.scene.add(this.knife)
    this.scene.add(this.packing.root)
    this.useEnvOnMetal(this.knife)

    // The assembly line's clipboard on a lectern by the line.
    const stand = new THREE.Group()
    const metal = new THREE.MeshStandardMaterial({ color: 0x3b4250, roughness: 0.5, metalness: 0.4 })
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, CLIPBOARD_POS.y - 0.06, 12), metal)
    post.position.set(CLIPBOARD_POS.x, (CLIPBOARD_POS.y - 0.06) / 2, CLIPBOARD_POS.z - 0.04)
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.02, 24), metal)
    foot.position.set(CLIPBOARD_POS.x, 0.01, CLIPBOARD_POS.z - 0.04)
    stand.add(post, foot)
    stand.traverse((o) => (o.castShadow = true))
    this.scene.add(stand)
    this.clipboard = new Paper('clipboard', 0.17, 0.23, { px: 620, backing: { color: 0x8a5a33, pad: 0.012, thick: 0.006 } })
    this.clipboard.setHome(CLIPBOARD_POS, new THREE.Quaternion().setFromEuler(new THREE.Euler(0.8, 0, 0)), true)
    this.addPaper(this.clipboard)

    // Carried boards ride along with the camera.
    this.scene.add(this.camera)

    this.weather = new Weather(this.scene, this.renderer, this.lights!, this.shop?.root.getObjectByName('street') ?? null)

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
    const hemi = new THREE.HemisphereLight(0xfff3e2, 0x6b5440, 1.15)
    this.scene.add(hemi)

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
    this.lights = { hemi, sun, fill, lamp: null as unknown as THREE.SpotLight }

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
      new THREE.BoxGeometry(0.22, 0.003, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x2c5b8c, roughness: 0.9 }),
    )
    mat.position.copy(MAT_POS).setY(DESK_TOP + 0.0015)
    mat.receiveShadow = true
    this.scene.add(mat)
    this.workTargets.push(mat)
    const grid = new THREE.Mesh(
      new THREE.PlaneGeometry(0.206, 0.166),
      new THREE.MeshStandardMaterial({ color: 0x356aa0, roughness: 0.95, transparent: true, opacity: 0.5 }),
    )
    grid.rotation.x = -Math.PI / 2
    grid.position.copy(MAT_POS).setY(DESK_TOP + 0.0031)
    this.scene.add(grid)
  }

  private buildProps(): void {
    this.buildLamp()
    this.buildSolderStation(0.37, -0.27)
    this.addMug(0.56, 0.2)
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
    if (this.lights) this.lights.lamp = spot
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

  /** Parts rack: one bin per licensed part, labelled with its stock. */
  setBins(parts: ComponentId[], stock: (id: ComponentId) => number, due: (id: ComponentId) => number, held: ComponentId | null): void {
    if (this.bins.setParts(parts)) {
      this.useEnvOnMetal(this.bins.root)
      this.updateFraming()
    }
    this.bins.setStock(stock, due, held)
    this.shadowsDirty = true
  }

  /** Stacks of blank boards, one per size on offer. */
  setBlanks(sizes: Array<{ w: number; h: number; price: string }>, current: { w: number; h: number } | null): void {
    const key = JSON.stringify(sizes)
    if (key !== this.blankKey) {
      this.blankKey = key
      for (const g of this.blankStacks.values()) g.removeFromParent()
      this.blankStacks.clear()
      for (const s of sizes) {
        const id = `${s.w}x${s.h}`
        const spot = BLANK_SPOTS[id]
        if (!spot) continue
        const g = buildBlankStack(s.w, s.h, s.price)
        g.position.set(spot[0], DESK_TOP, spot[1])
        g.rotation.y = spot[2]
        this.scene.add(g)
        this.blankStacks.set(id, g)
      }
      this.shadowsDirty = true
    }
    for (const [id, g] of this.blankStacks) {
      // The size in use has one fewer on its stack.
      const inUse = current && id === `${current.w}x${current.h}`
      g.children[3].visible = !inUse
    }
  }

  setShippedCount(n: number): void {
    this.packing.setPile(n)
  }

  setBusinessName(name: string): void {
    this.shop?.setName(name)
    this.boardView.setBrand(name)
  }

  addPaper(p: Paper): void {
    this.papers.add(p)
    this.scene.add(p.root)
  }

  removePaper(p: Paper): void {
    this.papers.delete(p)
    if (this.inspected === p) this.inspected = null
    p.dispose()
  }

  /** Lift a paper up to the camera to read it (null puts it down). */
  inspect(p: Paper | null): void {
    this.inspected = p
  }

  get inspecting(): Paper | null {
    return this.inspected
  }

  syncBoard(board: BoardState, circuit: CircuitReport): void {
    this.boardView.sync(board, circuit)
    this.useEnvOnMetal(this.boardView.root)
    this.shadowsDirty = true
    this.updateFraming()
  }

  /** Bench view frames the board, the parts rack and the note beside it. */
  private updateFraming(): void {
    const { w, h } = this.boardView.footprint()
    const ext = this.bins.extent
    // Tight around the board and the front row of bins; the rest of the
    // desk (notes, blanks, catalogue) sits at the edges of the view.
    const x0 = Math.min(-0.165, BOARD_REST.x - w / 2 - 0.05)
    const x1 = Math.max(0.235, BOARD_REST.x + w / 2 + 0.06)
    const z0 = Math.min(BOARD_REST.z - h / 2, BINS_POS.z - 0.04)
    const z1 = BOARD_REST.z + Math.max(h / 2, 0.075)
    void ext
    this.rig.setBenchTarget(new THREE.Vector3((x0 + x1) / 2, DESK_TOP + 0.01, (z0 + z1) / 2), (x1 - x0) / 2, (z1 - z0) / 2)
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
    return this.rig.mode === 'bench' && !this.carrying
  }

  // ── Carrying & packing ───────────────────────────────────────

  /** Pick the board up off the mat (it follows the camera) or set it back. */
  carryBoard(on: boolean): void {
    if (on === this.carrying) return
    this.carrying = on
    this.setBoardShadows(!on)
    if (on) {
      this.camera.add(this.boardRoot)
      this.boardRoot.position.set(0.11, -0.12, -0.3)
      this.boardRoot.rotation.set(0.95, -0.25, 0.08)
    } else {
      this.restoreBoard()
    }
    this.shadowsDirty = true
  }

  private restoreBoard(): void {
    this.scene.add(this.boardRoot)
    this.boardRoot.position.copy(BOARD_REST)
    this.boardRoot.rotation.set(0, 0, 0)
    this.boardRoot.visible = true
    this.boardRoot.traverse((o) => (o.visible = o.visible || o === this.boardRoot))
  }

  private setBoardShadows(on: boolean): void {
    this.boardRoot.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        if (o.userData.castBase === undefined) o.userData.castBase = o.castShadow
        o.castShadow = on && o.userData.castBase
      }
    })
  }

  /** Drop the carried board into the box; `done` fires as the parcel is stowed. */
  packBoard(info: { from: string; to: string; title: string }, done: () => void): void {
    if (!this.carrying || this.packing.busy) return
    this.packing.pack(this.boardRoot, info, () => {
      this.carrying = false
      this.restoreBoard()
      this.setBoardShadows(true)
      // The fresh blank drops onto the mat.
      this.boardDrop = 1
      done()
    })
  }

  get isCarrying(): boolean {
    return this.carrying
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
    return this.worldToScreen(this.boardView.cellToWorld(cell))
  }

  worldToScreen(p: THREE.Vector3): { x: number; y: number; behind: boolean } {
    const v = p.clone().project(this.camera)
    const rect = this.renderer.domElement.getBoundingClientRect()
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height, behind: v.z > 1 }
  }

  private pickables(): THREE.Object3D[] {
    const list: THREE.Object3D[] = [...this.bins.pickables(), this.packing.hit]
    if (!this.carrying) list.push(this.boardView.hitTarget)
    for (const p of this.papers) {
      list.push(p.mesh)
      if (p.root.children[1]) list.push(p.root.children[1])
    }
    for (const g of this.blankStacks.values()) list.push(g.userData.hit)
    if (this.knife.visible) list.push(this.knife.userData.hit)
    list.push(...this.workTargets)
    return list
  }

  /** The nearest interactive thing under a screen point. */
  interactAt(clientX: number, clientY: number, maxDist = Infinity): InteractHit | null {
    this.setRay(clientX, clientY)
    for (const hit of this.raycaster.intersectObjects(this.pickables(), false)) {
      if (hit.distance > maxDist) return null
      const o = hit.object
      const ud = o.userData
      let it: Interact | null = null
      if (ud.bin) it = { kind: 'bin', part: ud.bin }
      else if (ud.paper) {
        const paper = ud.paper as Paper
        if (paper === this.inspected) continue
        it = { kind: 'paper', paper, spot: o === paper.mesh ? paper.hotspotAt(hit.uv) : null }
      } else if (ud.blank) it = { kind: 'blank', w: ud.blank.w, h: ud.blank.h }
      else if (ud.knife) it = { kind: 'knife' }
      else if (ud.pack) it = { kind: 'pack' }
      else if (o === this.boardView.hitTarget) it = { kind: 'board', cell: this.boardView.pickCell(this.raycaster) }
      else if (this.workTargets.includes(o)) it = { kind: 'desk' }
      if (it) return { it, point: hit.point, distance: hit.distance }
    }
    return null
  }

  /** Hotspot on the paper being read, or 'miss' when the pointer is off it. */
  readingAt(clientX: number, clientY: number): string | null | 'miss' {
    const p = this.inspected
    if (!p) return 'miss'
    this.setRay(clientX, clientY)
    const hit = this.raycaster.intersectObject(p.mesh, false)[0]
    if (!hit) return 'miss'
    return p.hotspotAt(hit.uv)
  }

  /** Where a ray meets the desk top (for dragging notes, floating parts). */
  deskPoint(clientX: number, clientY: number, lift = 0): THREE.Vector3 | null {
    this.setRay(clientX, clientY)
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(DESK_TOP + lift))
    const out = new THREE.Vector3()
    if (!this.raycaster.ray.intersectPlane(plane, out)) return null
    out.x = THREE.MathUtils.clamp(out.x, -DESK_WIDTH / 2 + 0.04, DESK_WIDTH / 2 - 0.04)
    out.z = THREE.MathUtils.clamp(out.z, -DESK_DEPTH / 2 + 0.04, DESK_DEPTH / 2 - 0.04)
    return out
  }

  hitWorkArea(clientX: number, clientY: number): boolean {
    this.setRay(clientX, clientY)
    if (this.boardView.hitTest(this.raycaster)) return true
    const hit = this.raycaster.intersectObjects(this.workTargets, false)[0]
    return !!hit && hit.distance < 2.2
  }

  /** What the walk-mode crosshair is on: the desk, the packing box or the clipboard. */
  crosshairTarget(): 'desk' | 'pack' | 'clipboard' | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    const h = this.interactAt(x, y, 2.4)
    if (!h) return null
    if (h.it.kind === 'pack') return 'pack'
    if (h.it.kind === 'paper' && h.it.paper === this.clipboard) return 'clipboard'
    if (h.it.kind === 'paper' || h.it.kind === 'desk' || h.it.kind === 'board' || h.it.kind === 'bin' || h.it.kind === 'blank' || h.it.kind === 'knife') return 'desk'
    return null
  }

  setKnifeInHand(on: boolean): void {
    this.knife.visible = !on
    this.shadowsDirty = true
  }

  setBinHover(id: ComponentId | null): void {
    this.bins.setHover(id)
  }

  /** A part held in the hand floats over the desk under the pointer. */
  setHeld(type: ComponentId | null, rotation = 0): void {
    if (this.held?.type !== type) {
      this.held?.mesh.removeFromParent()
      this.held = null
      if (type) {
        const mesh = createPartMesh(type)
        mesh.traverse((o) => (o.castShadow = false))
        this.scene.add(mesh)
        this.held = { type, mesh }
        this.heldTarget = null
      }
    }
    if (this.held) this.held.mesh.rotation.y = (-rotation * Math.PI) / 2
  }

  moveHeld(point: THREE.Vector3 | null): void {
    if (!this.held) return
    this.held.mesh.visible = !!point
    if (!point) return
    if (!this.heldTarget) this.held.mesh.position.copy(point)
    this.heldTarget = point.clone()
  }

  /** 3 = ultra, 2 = sharp, 1 = native pixels, 0 = reduced resolution. Locks the level. */
  setQuality(q: Quality): void {
    this.quality.set(q)
    this.resize()
  }

  /** Sunny or rainy outside; blends over a couple of seconds unless immediate. */
  setWeather(kind: WeatherKind, immediate = false): void {
    this.weather.set(kind, immediate)
  }

  /** Start sharp and step down on slow frames. */
  setAutoQuality(): void {
    this.quality.set(2, false)
    this.resize()
  }

  get qualityLevel(): Quality {
    return this.quality.level
  }

  /** Shadows on or off; materials recompile for the change. */
  setShadows(on: boolean): void {
    if (this.renderer.shadowMap.enabled === on) return
    this.renderer.shadowMap.enabled = on
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
      if (!m) return
      for (const mat of Array.isArray(m) ? m : [m]) mat.needsUpdate = true
    })
    this.shadowsDirty = true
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
    this.packing.update(dt)
    this.weather.update(dt)
    this.updatePapers(dt)
    this.updateHeld(dt)
    this.updateBoardDrop(dt)
    if (this.quality.sample(dt)) this.resize()
    // Moving casters (the packing box, the assembly line) refresh the
    // shadows a few times a second; otherwise they're drawn once and kept.
    this.shadowClock += dt
    const moving = this.packing.animating || this.boardDrop > 0 || this.line.animating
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

  /** Papers ease towards their resting pose, or up to the camera when read. */
  private updatePapers(dt: number): void {
    const k = 1 - Math.exp(-14 * dt)
    const pos = new THREE.Vector3()
    const quat = new THREE.Quaternion()
    for (const p of this.papers) {
      const reading = p === this.inspected
      p.lift += ((reading ? 1 : 0) - p.lift) * k
      if (reading) {
        this.readingPose(p, pos, quat)
      } else {
        pos.copy(p.home.pos)
        quat.copy(p.home.quat)
      }
      p.root.position.lerp(pos, reading ? Math.min(1, k * 1.2) : k)
      p.root.quaternion.slerp(quat, k)
      p.setReading(p.lift > 0.15 && reading)
    }
  }

  private readingPose(p: Paper, pos: THREE.Vector3, quat: THREE.Quaternion): void {
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    const d = Math.max(p.heightM / (2 * tan * 0.84), p.widthM / (2 * tan * this.camera.aspect * 0.8))
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion)
    pos.copy(this.camera.position).addScaledVector(fwd, d)
    quat.copy(this.camera.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2))
  }

  private updateHeld(dt: number): void {
    if (!this.held || !this.heldTarget) return
    const k = 1 - Math.exp(-24 * dt)
    this.held.mesh.position.lerp(this.heldTarget, k)
    this.held.mesh.position.y = this.heldTarget.y + Math.sin(this.clock * 4) * 0.002
  }

  /** A fresh blank lands on the mat after a board ships. */
  private updateBoardDrop(dt: number): void {
    if (this.boardDrop <= 0 || this.carrying) return
    this.boardDrop = Math.max(0, this.boardDrop - dt / 0.5)
    const e = this.boardDrop * this.boardDrop
    this.boardRoot.position.copy(BOARD_REST)
    this.boardRoot.position.y += e * 0.12
    this.boardRoot.rotation.y = e * 0.3
  }
}
