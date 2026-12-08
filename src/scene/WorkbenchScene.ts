import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { COMPONENT_CATALOG, type ComponentId } from '../game/Components.ts'
import {
  cellKey,
  type BoardState,
  type GridPos,
} from '../game/Board.ts'
import type { FabStage } from '../game/Automation.ts'
import { createPartMesh, tickPartSpawn } from './PartMeshes.ts'
import {
  makePegboardTexture,
  makePcbTexture,
  makeWoodTexture,
} from './textures.ts'
import { createOrganizer } from './Organizer.ts'
import { FpsControls } from './FpsControls.ts'
import {
  BOARD_MARGIN,
  BOARD_THICK,
  CELL,
  DESK_DEPTH,
  DESK_HEIGHT,
  DESK_WIDTH,
  PAD_HEIGHT,
  PAD_HIT_RADIUS,
  PAD_HOLE,
  PAD_RADIUS,
  TRACE_HEIGHT,
  TRACE_WIDTH,
} from './Scale.ts'

export { CELL }

/** Top surface of the desk (desk mesh sits below this). */
const DESK_SURFACE = DESK_HEIGHT
const DESK_TOP_THICK = 0.04

export interface ScenePick {
  kind: 'pad'
  cell: GridPos
}

export class WorkbenchScene {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly boardRoot: THREE.Group
  readonly fabRoot: THREE.Group
  readonly fps: FpsControls

  private padMeshes = new Map<string, THREE.Mesh>()
  private padHits: THREE.Mesh[] = []
  private partMeshes = new Map<string, THREE.Object3D>()
  private traceMeshes: THREE.Object3D[] = []
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private boardWidth = 8
  private boardHeight = 6
  private shipPulse = 0
  private fabParts: THREE.Mesh[] = []
  private fabProgressBar!: THREE.Mesh
  private clock = 0
  private organizer: THREE.Group | null = null
  private workMat!: THREE.Mesh
  private boardPresent = false
  private boardAnim = 0
  private boardTarget = 0
  private shelfBoard!: THREE.Group
  private unlockedParts: ComponentId[] = []
  private matPos = new THREE.Vector3(0.05, DESK_SURFACE + 0.002, 0.02)

  constructor(container: HTMLElement) {
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0xb9cce0)
    this.scene.fog = new THREE.Fog(0xb9cce0, 12, 28)

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.02, 50)

    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    container.appendChild(this.renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()

    // Standing overview of a normal desk
    this.fps = new FpsControls(
      this.camera,
      this.renderer.domElement,
      new THREE.Vector3(0.05, 1.52, 1.35),
      { minX: -1.5, maxX: 1.5, minZ: 0.9, maxZ: 2.6 },
    )
    this.fps.setHomePose(new THREE.Vector3(0.05, 1.52, 1.35), 0, -0.78)
    // Lean in: stay clearly above the desk, look down at the ~12cm board
    this.fps.setFocusPose(new THREE.Vector3(0.05, 1.4, 1.08), 0, -0.88)
    this.scene.add(this.fps.object)

    this.boardRoot = new THREE.Group()
    this.boardRoot.visible = false
    this.fabRoot = new THREE.Group()
    this.scene.add(this.boardRoot)
    this.scene.add(this.fabRoot)

    this.buildEnvironment()
    this.buildShelfStack()
    this.buildFabStrip()
    this.resize()
    window.addEventListener('resize', () => this.resize())
  }

  private buildEnvironment(): void {
    this.scene.add(new THREE.HemisphereLight(0xf2f7ff, 0xb8895a, 0.75))

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.4)
    sun.position.set(-2.5, 5, 2)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.near = 0.5
    sun.shadow.camera.far = 16
    sun.shadow.camera.left = -3
    sun.shadow.camera.right = 3
    sun.shadow.camera.top = 3
    sun.shadow.camera.bottom = -3
    sun.shadow.bias = -0.0002
    this.scene.add(sun)

    const fill = new THREE.DirectionalLight(0xb9d7ff, 0.45)
    fill.position.set(2.5, 3, -1)
    this.scene.add(fill)

    const lamp = new THREE.SpotLight(0xffd2a0, 1.1, 8, Math.PI / 7, 0.45, 1)
    lamp.position.set(0.55, 2.2, 0.7)
    lamp.target.position.set(0.05, DESK_SURFACE, 0.02)
    lamp.castShadow = true
    this.scene.add(lamp)
    this.scene.add(lamp.target)

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(10, 48),
      new THREE.MeshStandardMaterial({ color: 0xd5dee8, roughness: 0.95 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    this.scene.add(floor)

    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 3.2),
      new THREE.MeshStandardMaterial({
        map: makePegboardTexture(),
        color: 0xffffff,
        roughness: 0.92,
      }),
    )
    wall.position.set(0, 1.7, -0.95)
    this.scene.add(wall)

    const windowPane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.9),
      new THREE.MeshBasicMaterial({ color: 0xe4f1ff }),
    )
    windowPane.position.set(-1.1, 1.85, -0.93)
    this.scene.add(windowPane)

    const tableMat = new THREE.MeshStandardMaterial({
      map: makeWoodTexture(),
      color: 0xffffff,
      roughness: 0.6,
      metalness: 0.03,
    })
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(DESK_WIDTH, DESK_TOP_THICK, DESK_DEPTH),
      tableMat,
    )
    // Center the slab so its TOP face sits at DESK_SURFACE
    top.position.set(0, DESK_SURFACE - DESK_TOP_THICK / 2, 0)
    top.receiveShadow = true
    top.castShadow = true
    this.scene.add(top)

    const legH = DESK_SURFACE - DESK_TOP_THICK
    for (const x of [-DESK_WIDTH / 2 + 0.06, DESK_WIDTH / 2 - 0.06]) {
      for (const z of [-DESK_DEPTH / 2 + 0.06, DESK_DEPTH / 2 - 0.06]) {
        const leg = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, legH, 0.05),
          new THREE.MeshStandardMaterial({ color: 0x8a6538, roughness: 0.7 }),
        )
        leg.position.set(x, legH / 2, z)
        leg.castShadow = true
        this.scene.add(leg)
      }
    }

    // Small green ESD-style mat under the protoboard (~22×18cm)
    this.workMat = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.005, 0.18),
      new THREE.MeshStandardMaterial({
        color: 0x1f6b4a,
        roughness: 0.75,
        metalness: 0.04,
      }),
    )
    this.workMat.position.set(this.matPos.x, DESK_SURFACE + 0.0025, this.matPos.z)
    this.workMat.receiveShadow = true
    this.scene.add(this.workMat)

    const matInset = new THREE.Mesh(
      new THREE.PlaneGeometry(0.2, 0.16),
      new THREE.MeshStandardMaterial({ color: 0x18563b, roughness: 0.85 }),
    )
    matInset.rotation.x = -Math.PI / 2
    matInset.position.set(this.matPos.x, DESK_SURFACE + 0.0052, this.matPos.z)
    this.scene.add(matInset)

    this.addMug(-0.48, DESK_SURFACE, 0.22)

    const note = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.001, 0.07),
      new THREE.MeshStandardMaterial({ color: 0xffe98a, roughness: 0.85 }),
    )
    note.position.set(0.42, DESK_SURFACE + 0.001, 0.24)
    note.rotation.y = -0.25
    this.scene.add(note)
  }

  private addMug(x: number, y: number, z: number): void {
    const g = new THREE.Group()
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.037, 0.032, 0.09, 20),
      new THREE.MeshStandardMaterial({ color: 0xfff6ec, roughness: 0.35 }),
    )
    cup.position.y = 0.045
    cup.castShadow = true
    g.add(cup)
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 0.02, 20),
      new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.4 }),
    )
    band.position.y = 0.045
    g.add(band)
    const drink = new THREE.Mesh(
      new THREE.CircleGeometry(0.028, 18),
      new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.95 }),
    )
    drink.rotation.x = -Math.PI / 2
    drink.position.y = 0.088
    g.add(drink)
    g.position.set(x, y, z)
    this.scene.add(g)
  }

  private boardFootprint(): { w: number; h: number } {
    return {
      w: (this.boardWidth - 1) * CELL + 2 * BOARD_MARGIN + 2 * PAD_RADIUS,
      h: (this.boardHeight - 1) * CELL + 2 * BOARD_MARGIN + 2 * PAD_RADIUS,
    }
  }

  private buildShelfStack(): void {
    this.shelfBoard = new THREE.Group()
    // Match active board footprint so the stack doesn't look like a different object
    const { w, h } = {
      w: 7 * CELL + 2 * BOARD_MARGIN + 2 * PAD_RADIUS,
      h: 5 * CELL + 2 * BOARD_MARGIN + 2 * PAD_RADIUS,
    }
    const stackX = 0.42
    const stackZ = -0.18
    for (let i = 0; i < 3; i++) {
      const blank = new THREE.Mesh(
        new THREE.BoxGeometry(w, BOARD_THICK, h),
        new THREE.MeshStandardMaterial({
          color: 0x1a8a55,
          roughness: 0.55,
          metalness: 0.08,
        }),
      )
      blank.position.set(
        stackX,
        DESK_SURFACE + BOARD_THICK / 2 + 0.001 + i * 0.003,
        stackZ,
      )
      blank.rotation.y = 0.08 + i * 0.02
      blank.castShadow = true
      this.shelfBoard.add(blank)
    }
    this.scene.add(this.shelfBoard)
  }

  setUnlockedParts(parts: ComponentId[]): void {
    this.unlockedParts = [...parts]
    if (this.organizer) this.scene.remove(this.organizer)
    this.organizer = createOrganizer(this.unlockedParts)
    this.organizer.position.set(-0.38, DESK_SURFACE, -0.15)
    this.organizer.rotation.y = 0.06
    this.scene.add(this.organizer)
  }

  isBoardPresent(): boolean {
    return this.boardTarget === 1
  }

  pullTestBoard(): void {
    if (this.boardTarget === 1) return
    this.boardPresent = true
    this.boardTarget = 1
    this.boardRoot.visible = true
    this.fps.useFocusPose(true)
    if (this.boardAnim < 0.05) {
      this.boardRoot.position.set(0.42, DESK_SURFACE + 0.02, -0.18)
      this.boardRoot.rotation.y = 0.2
    }
  }

  stowTestBoard(): void {
    this.boardTarget = 0
    this.fps.useFocusPose(false)
  }

  initBoardGrid(width: number, height: number): void {
    this.boardWidth = width
    this.boardHeight = height

    while (this.boardRoot.children.length) {
      this.boardRoot.remove(this.boardRoot.children[0])
    }
    this.padMeshes.clear()
    this.padHits = []
    this.partMeshes.clear()
    this.traceMeshes = []

    const { w: bw, h: bh } = this.boardFootprint()
    const map = makePcbTexture(width, height)

    // Thin FR4 slab
    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(bw, BOARD_THICK, bh),
      new THREE.MeshStandardMaterial({
        map,
        color: 0xffffff,
        roughness: 0.48,
        metalness: 0.06,
      }),
    )
    pcb.position.set(0, BOARD_THICK / 2, 0)
    pcb.receiveShadow = true
    pcb.castShadow = true
    this.boardRoot.add(pcb)

    // Slight edge bevel cue
    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(bw + 0.0004, BOARD_THICK * 0.6, bh + 0.0004),
      new THREE.MeshStandardMaterial({
        color: 0x0d5e3a,
        roughness: 0.5,
        metalness: 0.1,
      }),
    )
    edge.position.y = BOARD_THICK * 0.3
    this.boardRoot.add(edge)

    const padGeo = new THREE.CylinderGeometry(PAD_RADIUS, PAD_RADIUS, PAD_HEIGHT, 16)
    const holeGeo = new THREE.CylinderGeometry(PAD_HOLE, PAD_HOLE, PAD_HEIGHT * 1.4, 10)
    const hitGeo = new THREE.SphereGeometry(PAD_HIT_RADIUS, 8, 8)
    const hitMat = new THREE.MeshBasicMaterial({
      visible: false,
      transparent: true,
      opacity: 0,
    })

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const wp = this.cellToLocal({ x, y })
        const pad = new THREE.Mesh(
          padGeo,
          new THREE.MeshStandardMaterial({
            color: 0xd4a05a,
            metalness: 0.92,
            roughness: 0.22,
          }),
        )
        pad.position.set(wp.x, BOARD_THICK + PAD_HEIGHT / 2, wp.z)
        pad.userData = { kind: 'pad', cell: { x, y } }
        this.boardRoot.add(pad)
        this.padMeshes.set(cellKey({ x, y }), pad)

        const hole = new THREE.Mesh(
          holeGeo,
          new THREE.MeshStandardMaterial({ color: 0x1a1f24, roughness: 1 }),
        )
        hole.position.set(wp.x, BOARD_THICK + PAD_HEIGHT / 2, wp.z)
        this.boardRoot.add(hole)

        const hit = new THREE.Mesh(hitGeo, hitMat)
        hit.position.set(wp.x, BOARD_THICK + 0.001, wp.z)
        hit.userData = { kind: 'pad', cell: { x, y } }
        this.boardRoot.add(hit)
        this.padHits.push(hit)
      }
    }

    this.boardRoot.position.set(this.matPos.x, DESK_SURFACE + 0.006, this.matPos.z)
    this.boardRoot.rotation.set(0, 0, 0)
    this.boardRoot.visible = this.boardPresent
  }

  private cellToLocal(cell: GridPos): { x: number; y: number; z: number } {
    const ox = -((this.boardWidth - 1) * CELL) / 2
    const oz = -((this.boardHeight - 1) * CELL) / 2
    return {
      x: ox + cell.x * CELL,
      y: BOARD_THICK,
      z: oz + cell.y * CELL,
    }
  }

  syncBoard(
    board: BoardState,
    poweredNets: Set<string>,
    circuitHappy = false,
  ): void {
    const live = new Set(board.components.map((c) => c.uid))
    for (const [uid, mesh] of this.partMeshes) {
      if (!live.has(uid)) {
        this.boardRoot.remove(mesh)
        this.partMeshes.delete(uid)
      }
    }
    for (const c of board.components) {
      if (this.partMeshes.has(c.uid)) continue
      const mesh = createPartMesh(c.type)
      const def = COMPONENT_CATALOG[c.type]
      const cx = c.origin.x + (def.footprintW - 1) / 2
      const cy = c.origin.y + (def.footprintH - 1) / 2
      const wp = this.cellToLocal({ x: cx, y: cy })
      mesh.position.set(wp.x, BOARD_THICK, wp.z)
      mesh.rotation.y = def.footprintW >= def.footprintH ? 0 : Math.PI / 2
      this.boardRoot.add(mesh)
      this.partMeshes.set(c.uid, mesh)
    }

    for (const t of this.traceMeshes) this.boardRoot.remove(t)
    this.traceMeshes = []
    for (const t of board.traces) {
      const a = this.cellToLocal(t.a)
      const b = this.cellToLocal(t.b)
      const len = Math.hypot(a.x - b.x, a.z - b.z)
      // Thin copper ribbon sitting almost flush on the solder mask
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(TRACE_WIDTH, TRACE_HEIGHT, Math.max(len - PAD_RADIUS * 0.4, TRACE_WIDTH)),
        new THREE.MeshStandardMaterial({
          color: circuitHappy ? 0xe0b15c : 0xc9853c,
          metalness: 0.95,
          roughness: 0.2,
          emissive: circuitHappy ? 0x8a5a10 : 0x000000,
          emissiveIntensity: circuitHappy ? 0.12 : 0,
        }),
      )
      mesh.position.set(
        (a.x + b.x) / 2,
        BOARD_THICK + TRACE_HEIGHT / 2 + 0.00005,
        (a.z + b.z) / 2,
      )
      mesh.rotation.y = Math.atan2(b.x - a.x, b.z - a.z)
      this.boardRoot.add(mesh)
      this.traceMeshes.push(mesh)
    }

    for (const [key, pad] of this.padMeshes) {
      const mat = pad.material as THREE.MeshStandardMaterial
      if (poweredNets.has(key)) {
        mat.emissive = new THREE.Color(0x3ecf8e)
        mat.emissiveIntensity = 0.25
        mat.color = new THREE.Color(0xe8c889)
      } else {
        mat.emissive = new THREE.Color(0x000000)
        mat.emissiveIntensity = 0
        mat.color = new THREE.Color(0xd4a05a)
      }
    }
  }

  highlightPad(cell: GridPos | null): void {
    for (const [key, pad] of this.padMeshes) {
      const on = !!(cell && key === cellKey(cell))
      pad.scale.setScalar(on ? 1.35 : 1)
      const mat = pad.material as THREE.MeshStandardMaterial
      if (on) {
        mat.emissive = new THREE.Color(0xff6b4a)
        mat.emissiveIntensity = 0.35
      }
    }
  }

  playShipPulse(): void {
    this.shipPulse = 1
    this.stowTestBoard()
  }

  private buildFabStrip(): void {
    this.fabRoot.position.set(0.85, DESK_SURFACE - 0.35, -0.15)
    this.fabRoot.scale.setScalar(0.22)

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 0.18, 4.8),
      new THREE.MeshStandardMaterial({ color: 0xf7efe3, roughness: 0.7 }),
    )
    base.position.y = 0.05
    this.fabRoot.add(base)

    const colors = [0xffb4a2, 0xffd6a5, 0xcaffbf, 0x9bf6ff, 0xbdb2ff]
    const stages = ['Feed', 'Place', 'Solder', 'QA', 'Ship']
    stages.forEach((label, i) => {
      const cell = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 0.26, 0.58),
        new THREE.MeshStandardMaterial({ color: colors[i], roughness: 0.5 }),
      )
      cell.position.set(0, 0.26, -1.6 + i * 0.85)
      this.fabRoot.add(cell)
      const canvas = document.createElement('canvas')
      canvas.width = 256
      canvas.height = 64
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#243447'
      ctx.font = 'bold 30px Nunito, sans-serif'
      ctx.fillText(label, 20, 42)
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: new THREE.CanvasTexture(canvas),
          transparent: true,
        }),
      )
      sprite.scale.set(1.1, 0.28, 1)
      sprite.position.set(0, 0.52, -1.6 + i * 0.85)
      this.fabRoot.add(sprite)
    })

    this.fabProgressBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.07, 0.1),
      new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.4 }),
    )
    this.fabProgressBar.position.set(0, 0.48, 2.1)
    this.fabRoot.add(this.fabProgressBar)

    const token = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.07, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x1f8f5a, roughness: 0.45 }),
    )
    token.position.set(0, 0.42, -1.6)
    this.fabRoot.add(token)
    this.fabParts.push(token)
    this.setFabVisible(false)
  }

  setFabVisible(visible: boolean): void {
    this.fabRoot.visible = visible
  }

  syncFab(stage: FabStage, progress: number, owned: boolean): void {
    this.setFabVisible(owned)
    if (!owned) return
    const stageIndex: Record<FabStage, number> = {
      idle: 0,
      feed: 0,
      place: 1,
      solder: 2,
      qa: 3,
      ship: 4,
    }
    const z = -1.6 + stageIndex[stage] * 0.85
    const token = this.fabParts[0]
    if (token) {
      token.position.z = THREE.MathUtils.lerp(token.position.z, z, 0.12)
      token.position.y = 0.42 + Math.sin(this.clock * 4) * 0.015
    }
    this.fabProgressBar.scale.x = Math.max(0.05, progress)
  }

  pick(clientX: number, clientY: number): ScenePick | null {
    if (!this.boardPresent || this.boardAnim < 0.85) return null
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    // Prefer invisible hit helpers (larger than copper), fall back to pads
    const hits = this.raycaster.intersectObjects(
      [...this.padHits, ...this.padMeshes.values()],
      false,
    )
    if (!hits.length) return null
    const cell = hits[0].object.userData.cell as GridPos
    return { kind: 'pad', cell: { ...cell } }
  }

  resize(): void {
    const parent = this.renderer.domElement.parentElement
    const w = parent?.clientWidth || window.innerWidth
    const h = parent?.clientHeight || window.innerHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h, false)
  }

  render(dt: number): void {
    this.clock += dt
    this.fps.update(dt)

    this.boardAnim = THREE.MathUtils.damp(this.boardAnim, this.boardTarget, 7, dt)
    if (this.boardTarget === 1 || this.boardAnim > 0.01) {
      this.boardRoot.visible = true
      const t = this.boardAnim
      this.boardRoot.position.set(
        THREE.MathUtils.lerp(0.42, this.matPos.x, t),
        DESK_SURFACE + 0.006 + Math.sin(t * Math.PI) * 0.02,
        THREE.MathUtils.lerp(-0.18, this.matPos.z, t),
      )
      this.boardRoot.rotation.y = THREE.MathUtils.lerp(0.15, 0, t)
      this.boardRoot.rotation.z = Math.sin(t * Math.PI) * 0.04
    }
    if (this.boardTarget === 0 && this.boardAnim < 0.02) {
      this.boardPresent = false
      this.boardRoot.visible = false
    }

    for (const mesh of this.partMeshes.values()) tickPartSpawn(mesh, dt)
    if (this.shipPulse > 0) this.shipPulse = Math.max(0, this.shipPulse - dt * 1.6)

    const topBlank = this.shelfBoard.children[2] as THREE.Mesh | undefined
    if (topBlank) topBlank.visible = this.boardAnim < 0.45

    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    this.fps.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
