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

/** Cell pitch in meters — sized so an 8×6 board fits the desk mat. */
export const CELL = 0.2
/** Desk surface Y in room space */
const DESK_TOP = 0.78
const BOARD_THICK = 0.035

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
  private boardAnim = 0 // 0 stowed, 1 present
  private boardTarget = 0
  private shelfBoard!: THREE.Group
  private unlockedParts: ComponentId[] = []

  constructor(container: HTMLElement) {
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0xb9cce0)
    this.scene.fog = new THREE.Fog(0xb9cce0, 18, 40)

    this.camera = new THREE.PerspectiveCamera(65, 1, 0.08, 80)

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

    this.fps = new FpsControls(
      this.camera,
      this.renderer.domElement,
      new THREE.Vector3(0.15, 1.62, 3.55),
      { minX: -3.2, maxX: 3.2, minZ: 1.4, maxZ: 5.8 },
    )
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

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.45)
    sun.position.set(-4, 7, 3)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 28
    sun.shadow.camera.left = -8
    sun.shadow.camera.right = 8
    sun.shadow.camera.top = 8
    sun.shadow.camera.bottom = -8
    sun.shadow.bias = -0.00025
    this.scene.add(sun)

    const fill = new THREE.DirectionalLight(0xb9d7ff, 0.5)
    fill.position.set(5, 4, -2)
    this.scene.add(fill)

    const lamp = new THREE.SpotLight(0xffd2a0, 1.2, 14, Math.PI / 7, 0.45, 1)
    lamp.position.set(1.6, 3.4, 1.8)
    lamp.target.position.set(0, DESK_TOP, 0)
    lamp.castShadow = true
    this.scene.add(lamp)
    this.scene.add(lamp.target)

    // Floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(16, 64),
      new THREE.MeshStandardMaterial({
        color: 0xd5dee8,
        roughness: 0.95,
        metalness: 0,
      }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    this.scene.add(floor)

    // Pegboard wall
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 6),
      new THREE.MeshStandardMaterial({
        map: makePegboardTexture(),
        color: 0xffffff,
        roughness: 0.92,
      }),
    )
    wall.position.set(0, 2.6, -2.4)
    this.scene.add(wall)

    const windowPane = new THREE.Mesh(
      new THREE.PlaneGeometry(2.8, 2.2),
      new THREE.MeshBasicMaterial({ color: 0xe4f1ff }),
    )
    windowPane.position.set(-2.4, 2.8, -2.35)
    this.scene.add(windowPane)

    // Desk
    const tableMat = new THREE.MeshStandardMaterial({
      map: makeWoodTexture(),
      color: 0xffffff,
      roughness: 0.6,
      metalness: 0.03,
    })
    const top = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.08, 2.4), tableMat)
    top.position.set(0, DESK_TOP, 0.05)
    top.receiveShadow = true
    top.castShadow = true
    this.scene.add(top)

    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(4.5, 0.55, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x9a7345, roughness: 0.7 }),
    )
    apron.position.set(0, DESK_TOP - 0.3, 1.2)
    this.scene.add(apron)

    for (const x of [-2.0, 2.0]) {
      const leg = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, DESK_TOP - 0.04, 0.12),
        new THREE.MeshStandardMaterial({ color: 0x8a6538, roughness: 0.7 }),
      )
      leg.position.set(x, (DESK_TOP - 0.04) / 2, 0.95)
      leg.castShadow = true
      this.scene.add(leg)
      const legB = leg.clone()
      legB.position.z = -0.85
      this.scene.add(legB)
    }

    // Empty work mat — where the test board lands
    this.workMat = new THREE.Mesh(
      new THREE.BoxGeometry(2.05, 0.02, 1.6),
      new THREE.MeshStandardMaterial({
        color: 0x2f6b4f,
        roughness: 0.8,
        metalness: 0.05,
      }),
    )
    this.workMat.position.set(0.15, DESK_TOP + 0.012, 0.05)
    this.workMat.receiveShadow = true
    this.scene.add(this.workMat)

    const matInset = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 1.45),
      new THREE.MeshStandardMaterial({
        color: 0x245a42,
        roughness: 0.9,
      }),
    )
    matInset.rotation.x = -Math.PI / 2
    matInset.position.set(0.15, DESK_TOP + 0.024, 0.05)
    this.scene.add(matInset)

    const matLabel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.7, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x9ef0c4, roughness: 0.7 }),
    )
    matLabel.rotation.x = -Math.PI / 2
    matLabel.position.set(0.15, DESK_TOP + 0.026, 0.65)
    this.scene.add(matLabel)

    // Mug
    this.addMug(-1.7, DESK_TOP + 0.01, 0.7)

    // Sticky note
    const note = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 0.01, 0.35),
      new THREE.MeshStandardMaterial({ color: 0xffe98a, roughness: 0.85 }),
    )
    note.position.set(1.55, DESK_TOP + 0.015, 0.75)
    note.rotation.y = -0.2
    this.scene.add(note)
  }

  private addMug(x: number, y: number, z: number): void {
    const g = new THREE.Group()
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.1, 0.22, 20),
      new THREE.MeshStandardMaterial({ color: 0xfff6ec, roughness: 0.35 }),
    )
    cup.position.y = 0.11
    cup.castShadow = true
    g.add(cup)
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.122, 0.122, 0.05, 20),
      new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.4 }),
    )
    band.position.y = 0.11
    g.add(band)
    const drink = new THREE.Mesh(
      new THREE.CircleGeometry(0.09, 20),
      new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.95 }),
    )
    drink.rotation.x = -Math.PI / 2
    drink.position.y = 0.21
    g.add(drink)
    g.position.set(x, y, z)
    this.scene.add(g)
  }

  private buildShelfStack(): void {
    // Stack of blank test boards waiting on the right side of the desk
    this.shelfBoard = new THREE.Group()
    const stackX = 1.55
    const stackZ = -0.35
    for (let i = 0; i < 3; i++) {
      const blank = new THREE.Mesh(
        new THREE.BoxGeometry(1.55, 0.05, 1.15),
        new THREE.MeshStandardMaterial({
          color: 0x1a8a55,
          roughness: 0.55,
          metalness: 0.08,
        }),
      )
      blank.position.set(stackX, DESK_TOP + 0.04 + i * 0.06, stackZ)
      blank.rotation.y = 0.12 + i * 0.03
      blank.castShadow = true
      this.shelfBoard.add(blank)
    }
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.55, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xfff4d6, roughness: 0.7 }),
    )
    tag.rotation.x = -Math.PI / 2
    tag.position.set(stackX, DESK_TOP + 0.22, stackZ + 0.35)
    this.shelfBoard.add(tag)
    this.scene.add(this.shelfBoard)
  }

  setUnlockedParts(parts: ComponentId[]): void {
    this.unlockedParts = [...parts]
    if (this.organizer) this.scene.remove(this.organizer)
    this.organizer = createOrganizer(this.unlockedParts)
    this.organizer.position.set(-1.35, DESK_TOP, -0.35)
    this.organizer.rotation.y = 0.08
    this.scene.add(this.organizer)
  }

  /** UI-facing: whether a board is supposed to be on the mat. */
  isBoardPresent(): boolean {
    return this.boardTarget === 1
  }

  /** Slide a blank test board onto the work mat. */
  pullTestBoard(): void {
    if (this.boardPresent && this.boardTarget === 1) return
    this.boardPresent = true
    this.boardTarget = 1
    this.boardRoot.visible = true
    // Start off to the side
    if (this.boardAnim < 0.05) {
      this.boardRoot.position.set(1.7, DESK_TOP + 0.02, -0.2)
      this.boardRoot.rotation.y = 0.35
    }
  }

  /** Stow / ship the board off the mat. */
  stowTestBoard(): void {
    this.boardTarget = 0
  }

  initBoardGrid(width: number, height: number): void {
    this.boardWidth = width
    this.boardHeight = height

    while (this.boardRoot.children.length) {
      this.boardRoot.remove(this.boardRoot.children[0])
    }
    this.padMeshes.clear()
    this.partMeshes.clear()
    this.traceMeshes = []

    const bw = width * CELL
    const bh = height * CELL
    const map = makePcbTexture(width, height)

    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(bw + 0.28, BOARD_THICK, bh + 0.28),
      new THREE.MeshStandardMaterial({
        map,
        color: 0xffffff,
        roughness: 0.5,
        metalness: 0.08,
      }),
    )
    pcb.position.set(0, BOARD_THICK / 2, 0)
    pcb.receiveShadow = true
    pcb.castShadow = true
    this.boardRoot.add(pcb)

    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(bw + 0.34, 0.03, bh + 0.34),
      new THREE.MeshStandardMaterial({
        color: 0x0d5e3a,
        roughness: 0.48,
        metalness: 0.12,
      }),
    )
    rim.position.set(0, 0.01, 0)
    this.boardRoot.add(rim)

    const padGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.012, 16)
    const holeGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.016, 8)

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pad = new THREE.Mesh(
          padGeo,
          new THREE.MeshStandardMaterial({
            color: 0xe0ad5f,
            metalness: 0.92,
            roughness: 0.18,
          }),
        )
        const wp = this.cellToLocal({ x, y })
        pad.position.set(wp.x, BOARD_THICK + 0.005, wp.z)
        pad.userData = { kind: 'pad', cell: { x, y } }
        pad.castShadow = true
        this.boardRoot.add(pad)

        const hole = new THREE.Mesh(
          holeGeo,
          new THREE.MeshStandardMaterial({ color: 0x1a1f24, roughness: 1 }),
        )
        hole.position.set(wp.x, BOARD_THICK + 0.006, wp.z)
        this.boardRoot.add(hole)
        this.padMeshes.set(cellKey({ x, y }), pad)
      }
    }

    // Resting pose on mat when present
    this.boardRoot.position.set(0.15, DESK_TOP + 0.02, 0.05)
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
    if (!this.boardPresent && this.boardTarget < 1) {
      // Keep meshes cleared visually when stowed
    }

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
      // Seat on board top — leads extend into holes (negative local y relative to surface)
      mesh.position.set(wp.x, BOARD_THICK + 0.002, wp.z)
      mesh.rotation.y = def.footprintW >= def.footprintH ? 0 : Math.PI / 2
      this.boardRoot.add(mesh)
      this.partMeshes.set(c.uid, mesh)
    }

    for (const t of this.traceMeshes) this.boardRoot.remove(t)
    this.traceMeshes = []
    for (const t of board.traces) {
      const a = this.cellToLocal(t.a)
      const b = this.cellToLocal(t.b)
      const mid = new THREE.Vector3(
        (a.x + b.x) / 2,
        BOARD_THICK + 0.01,
        (a.z + b.z) / 2,
      )
      const len = Math.hypot(a.x - b.x, a.z - b.z)
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.008, len + 0.015),
        new THREE.MeshStandardMaterial({
          color: 0xd4923a,
          metalness: 0.92,
          roughness: 0.16,
          emissive: circuitHappy ? 0xb8732a : 0x000000,
          emissiveIntensity: circuitHappy ? 0.2 : 0,
        }),
      )
      mesh.position.copy(mid)
      mesh.rotation.y = Math.atan2(b.x - a.x, b.z - a.z)
      mesh.castShadow = true
      this.boardRoot.add(mesh)
      this.traceMeshes.push(mesh)
    }

    for (const [key, pad] of this.padMeshes) {
      const mat = pad.material as THREE.MeshStandardMaterial
      if (poweredNets.has(key)) {
        mat.emissive = new THREE.Color(0x3ecf8e)
        mat.emissiveIntensity = 0.3
        mat.color = new THREE.Color(0xf2d29a)
      } else {
        mat.emissive = new THREE.Color(0x000000)
        mat.emissiveIntensity = 0
        mat.color = new THREE.Color(0xe0ad5f)
      }
    }
  }

  highlightPad(cell: GridPos | null): void {
    for (const [key, pad] of this.padMeshes) {
      const on = !!(cell && key === cellKey(cell))
      pad.scale.setScalar(on ? 1.22 : 1)
      const mat = pad.material as THREE.MeshStandardMaterial
      if (on) {
        mat.emissive = new THREE.Color(0xff6b4a)
        mat.emissiveIntensity = 0.4
      }
    }
  }

  playShipPulse(): void {
    this.shipPulse = 1
    this.stowTestBoard()
  }

  private buildFabStrip(): void {
    this.fabRoot.position.set(2.6, DESK_TOP - 0.7, -0.2)
    this.fabRoot.scale.setScalar(0.55)

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 0.18, 4.8),
      new THREE.MeshStandardMaterial({
        color: 0xf7efe3,
        roughness: 0.7,
        metalness: 0.04,
      }),
    )
    base.position.y = 0.05
    this.fabRoot.add(base)

    const colors = [0xffb4a2, 0xffd6a5, 0xcaffbf, 0x9bf6ff, 0xbdb2ff]
    const stages = ['Feed', 'Place', 'Solder', 'QA', 'Ship']
    stages.forEach((label, i) => {
      const cell = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 0.26, 0.58),
        new THREE.MeshStandardMaterial({
          color: colors[i],
          roughness: 0.5,
          metalness: 0.05,
        }),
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
      const tex = new THREE.CanvasTexture(canvas)
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, transparent: true }),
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
    const hits = this.raycaster.intersectObjects(
      [...this.padMeshes.values()],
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

    // Animate board pull / stow
    this.boardAnim = THREE.MathUtils.damp(
      this.boardAnim,
      this.boardTarget,
      6,
      dt,
    )
    if (this.boardTarget === 1 || this.boardAnim > 0.01) {
      this.boardRoot.visible = true
      const t = this.boardAnim
      // Slide from shelf stack onto mat
      this.boardRoot.position.set(
        THREE.MathUtils.lerp(1.55, 0.15, t),
        DESK_TOP + 0.02 + Math.sin(t * Math.PI) * 0.12,
        THREE.MathUtils.lerp(-0.35, 0.05, t),
      )
      this.boardRoot.rotation.y = THREE.MathUtils.lerp(0.25, 0, t)
      this.boardRoot.rotation.z = Math.sin(t * Math.PI) * 0.08
    }
    if (this.boardTarget === 0 && this.boardAnim < 0.02) {
      this.boardPresent = false
      this.boardRoot.visible = false
    }

    for (const mesh of this.partMeshes.values()) tickPartSpawn(mesh, dt)

    if (this.shipPulse > 0) {
      this.shipPulse = Math.max(0, this.shipPulse - dt * 1.6)
    }

    // Dim shelf top board while one is in use
    this.shelfBoard.visible = true
    const topBlank = this.shelfBoard.children[2] as THREE.Mesh | undefined
    if (topBlank) topBlank.visible = this.boardAnim < 0.5

    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    this.fps.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
