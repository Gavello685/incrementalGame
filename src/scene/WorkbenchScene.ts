import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { COMPONENT_CATALOG } from '../game/Components.ts'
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

const CELL = 0.62
const BOARD_Y = 0.1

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
  private lookTarget = new THREE.Vector3(-0.35, 0.12, 0.1)
  private cameraBase = new THREE.Vector3(0.2, 5.5, 5.6)

  constructor(container: HTMLElement) {
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0xc4d8ec)
    this.scene.fog = new THREE.Fog(0xc4d8ec, 16, 34)

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80)
    this.camera.position.copy(this.cameraBase)
    this.camera.lookAt(this.lookTarget)

    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.02
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    container.appendChild(this.renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()

    this.boardRoot = new THREE.Group()
    this.fabRoot = new THREE.Group()
    this.scene.add(this.boardRoot)
    this.scene.add(this.fabRoot)

    this.buildEnvironment()
    this.buildFabStrip()
    this.resize()
    window.addEventListener('resize', () => this.resize())
  }

  private buildEnvironment(): void {
    this.scene.add(new THREE.HemisphereLight(0xf2f7ff, 0xb8895a, 0.8))

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.55)
    sun.position.set(-5, 9, 4)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 28
    sun.shadow.camera.left = -7
    sun.shadow.camera.right = 7
    sun.shadow.camera.top = 7
    sun.shadow.camera.bottom = -7
    sun.shadow.bias = -0.00025
    this.scene.add(sun)

    const fill = new THREE.DirectionalLight(0xb9d7ff, 0.55)
    fill.position.set(6, 5, -3)
    this.scene.add(fill)

    const lamp = new THREE.SpotLight(0xffd2a0, 1.35, 16, Math.PI / 7, 0.45, 1)
    lamp.position.set(2.2, 4.8, 2.8)
    lamp.target.position.set(-0.4, 0, 0)
    lamp.castShadow = true
    this.scene.add(lamp)
    this.scene.add(lamp.target)

    // Floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(20, 64),
      new THREE.MeshStandardMaterial({
        color: 0xdfe7ef,
        roughness: 0.95,
        metalness: 0,
      }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.55
    floor.receiveShadow = true
    this.scene.add(floor)

    // Pegboard wall — close enough to read behind the bench
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 8),
      new THREE.MeshStandardMaterial({
        map: makePegboardTexture(),
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0,
      }),
    )
    wall.position.set(0.5, 3.2, -4.2)
    this.scene.add(wall)

    // Window light card
    const windowPane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 2.8),
      new THREE.MeshBasicMaterial({ color: 0xe4f1ff }),
    )
    windowPane.position.set(-2.6, 3.6, -4.1)
    this.scene.add(windowPane)

    const frame = new THREE.Mesh(
      new THREE.PlaneGeometry(4.0, 3.2),
      new THREE.MeshStandardMaterial({ color: 0xfffaf3, roughness: 0.85 }),
    )
    frame.position.set(-2.6, 3.6, -4.15)
    this.scene.add(frame)

    // Warm wooden bench — hero surface
    const tableMat = new THREE.MeshStandardMaterial({
      map: makeWoodTexture(),
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0.03,
    })
    const table = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.34, 6.8), tableMat)
    table.position.set(0.1, -0.18, 0.25)
    table.receiveShadow = true
    table.castShadow = true
    this.scene.add(table)

    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 0.55, 0.18),
      new THREE.MeshStandardMaterial({
        color: 0xa67c4a,
        roughness: 0.7,
        metalness: 0.05,
      }),
    )
    apron.position.set(0.1, -0.45, 3.55)
    this.scene.add(apron)

    const lip = new THREE.Mesh(
      new THREE.BoxGeometry(10.55, 0.08, 0.14),
      new THREE.MeshStandardMaterial({
        color: 0x8d6238,
        roughness: 0.55,
        metalness: 0.08,
      }),
    )
    lip.position.set(0.1, 0.02, 3.55)
    this.scene.add(lip)

    this.addMug(-3.55, 0.22, 1.55)
    this.addHelpingHands(3.15, 0.05, -1.55)
    this.addStickyNote(3.2, 0.02, 1.35)
  }

  private addMug(x: number, y: number, z: number): void {
    const g = new THREE.Group()
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.22, 0.4, 24),
      new THREE.MeshStandardMaterial({ color: 0xfff6ec, roughness: 0.35 }),
    )
    cup.castShadow = true
    g.add(cup)
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.265, 0.265, 0.09, 24),
      new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.4 }),
    )
    band.position.y = 0.04
    g.add(band)
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.13, 0.03, 8, 16, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xfff6ec, roughness: 0.35 }),
    )
    handle.position.set(0.26, 0.0, 0)
    handle.rotation.y = Math.PI / 2
    g.add(handle)
    const drink = new THREE.Mesh(
      new THREE.CircleGeometry(0.2, 24),
      new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.95 }),
    )
    drink.rotation.x = -Math.PI / 2
    drink.position.y = 0.2
    g.add(drink)
    g.position.set(x, y, z)
    this.scene.add(g)
  }

  private addHelpingHands(x: number, y: number, z: number): void {
    const g = new THREE.Group()
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.22, 0.07, 16),
      new THREE.MeshStandardMaterial({
        color: 0x4a5568,
        metalness: 0.4,
        roughness: 0.4,
      }),
    )
    base.castShadow = true
    g.add(base)

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.45, 10),
      new THREE.MeshStandardMaterial({
        color: 0xb0b7c4,
        metalness: 0.85,
        roughness: 0.22,
      }),
    )
    stem.position.y = 0.26
    g.add(stem)

    const clip = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.07, 0.18),
      new THREE.MeshStandardMaterial({
        color: 0xe2b84a,
        metalness: 0.75,
        roughness: 0.28,
      }),
    )
    clip.position.set(0.16, 0.48, 0)
    g.add(clip)

    g.position.set(x, y, z)
    g.scale.setScalar(0.85)
    this.scene.add(g)
  }

  private addStickyNote(x: number, y: number, z: number): void {
    const note = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.02, 0.85),
      new THREE.MeshStandardMaterial({ color: 0xffe98a, roughness: 0.85 }),
    )
    note.position.set(x, y, z)
    note.rotation.y = -0.25
    note.castShadow = true
    this.scene.add(note)
  }

  initBoardGrid(width: number, height: number): void {
    this.boardWidth = width
    this.boardHeight = height

    while (this.boardRoot.children.length) {
      this.boardRoot.remove(this.boardRoot.children[0])
    }
    this.padMeshes.clear()

    const bw = width * CELL
    const bh = height * CELL
    const map = makePcbTexture(width, height)

    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(bw + 0.5, 0.1, bh + 0.5),
      new THREE.MeshStandardMaterial({
        map,
        color: 0xffffff,
        roughness: 0.5,
        metalness: 0.08,
      }),
    )
    pcb.position.set(0, BOARD_Y, 0)
    pcb.receiveShadow = true
    pcb.castShadow = true
    this.boardRoot.add(pcb)

    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(bw + 0.58, 0.045, bh + 0.58),
      new THREE.MeshStandardMaterial({
        color: 0x0d5e3a,
        roughness: 0.48,
        metalness: 0.12,
      }),
    )
    rim.position.set(0, BOARD_Y - 0.05, 0)
    this.boardRoot.add(rim)

    const padGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.04, 22)
    const holeGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.055, 12)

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
        const wp = this.cellToWorld({ x, y })
        pad.position.set(wp.x, BOARD_Y + 0.06, wp.z)
        pad.userData = { kind: 'pad', cell: { x, y } }
        pad.castShadow = true
        this.boardRoot.add(pad)

        const hole = new THREE.Mesh(
          holeGeo,
          new THREE.MeshStandardMaterial({ color: 0x1a1f24, roughness: 1 }),
        )
        hole.position.set(wp.x, BOARD_Y + 0.07, wp.z)
        this.boardRoot.add(hole)
        this.padMeshes.set(cellKey({ x, y }), pad)
      }
    }

    this.boardRoot.position.set(-0.45, 0, 0.05)
  }

  private cellToWorld(cell: GridPos): { x: number; y: number; z: number } {
    const ox = -((this.boardWidth - 1) * CELL) / 2
    const oz = -((this.boardHeight - 1) * CELL) / 2
    return {
      x: ox + cell.x * CELL,
      y: BOARD_Y,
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
      const wp = this.cellToWorld({ x: cx, y: cy })
      mesh.position.set(wp.x, BOARD_Y + 0.02, wp.z)
      mesh.rotation.y = def.footprintW >= def.footprintH ? 0 : Math.PI / 2
      this.boardRoot.add(mesh)
      this.partMeshes.set(c.uid, mesh)
    }

    for (const t of this.traceMeshes) this.boardRoot.remove(t)
    this.traceMeshes = []
    for (const t of board.traces) {
      const a = this.cellToWorld(t.a)
      const b = this.cellToWorld(t.b)
      const mid = new THREE.Vector3(
        (a.x + b.x) / 2,
        BOARD_Y + 0.085,
        (a.z + b.z) / 2,
      )
      const len = Math.hypot(a.x - b.x, a.z - b.z)
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.03, len + 0.05),
        new THREE.MeshStandardMaterial({
          color: 0xd4923a,
          metalness: 0.92,
          roughness: 0.16,
          emissive: circuitHappy ? 0xb8732a : 0x000000,
          emissiveIntensity: circuitHappy ? 0.22 : 0,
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
        mat.emissiveIntensity = 0.32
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
      pad.scale.setScalar(on ? 1.25 : 1)
      const mat = pad.material as THREE.MeshStandardMaterial
      if (on) {
        mat.emissive = new THREE.Color(0xff6b4a)
        mat.emissiveIntensity = 0.4
      }
    }
  }

  playShipPulse(): void {
    this.shipPulse = 1
  }

  private buildFabStrip(): void {
    this.fabRoot.position.set(4.2, 0, 0.1)

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 0.18, 4.8),
      new THREE.MeshStandardMaterial({
        color: 0xf7efe3,
        roughness: 0.7,
        metalness: 0.04,
      }),
    )
    base.position.y = 0.05
    base.receiveShadow = true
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
      cell.castShadow = true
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
      new THREE.MeshStandardMaterial({
        color: 0x1f8f5a,
        roughness: 0.45,
        metalness: 0.1,
      }),
    )
    token.position.set(0, 0.42, -1.6)
    token.castShadow = true
    this.fabRoot.add(token)
    this.fabParts.push(token)
    this.setFabVisible(false)
  }

  setFabVisible(visible: boolean): void {
    this.fabRoot.visible = visible
    if (visible) {
      this.cameraBase.set(1.8, 6.6, 7.2)
      this.lookTarget.set(1.0, 0.12, 0.05)
    } else {
      this.cameraBase.set(0.2, 5.5, 5.6)
      this.lookTarget.set(-0.35, 0.12, 0.1)
    }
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
    for (const mesh of this.partMeshes.values()) tickPartSpawn(mesh, dt)

    const bob = Math.sin(this.clock * 0.5) * 0.04
    const sway = Math.cos(this.clock * 0.32) * 0.06
    this.camera.position.set(
      this.cameraBase.x + sway,
      this.cameraBase.y + bob,
      this.cameraBase.z,
    )
    this.camera.lookAt(this.lookTarget)

    if (this.shipPulse > 0) {
      this.shipPulse = Math.max(0, this.shipPulse - dt * 1.6)
      this.boardRoot.scale.setScalar(1 + this.shipPulse * 0.08)
      this.boardRoot.position.y = this.shipPulse * 0.12
    } else {
      this.boardRoot.scale.setScalar(1)
      this.boardRoot.position.y = 0
    }

    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
