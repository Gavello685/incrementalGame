import * as THREE from 'three'
import {
  COMPONENT_CATALOG,
  type ComponentId,
} from '../game/Components.ts'
import {
  cellKey,
  type BoardState,
  type GridPos,
} from '../game/Board.ts'
import type { FabStage } from '../game/Automation.ts'

const CELL = 0.55
const BOARD_Y = 0.06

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
  private glowMeshes: THREE.Mesh[] = []
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private boardWidth = 8
  private boardHeight = 6
  private shipPulse = 0
  private fabParts: THREE.Mesh[] = []
  private fabProgressBar!: THREE.Mesh

  constructor(container: HTMLElement) {
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x1a1f24)
    this.scene.fog = new THREE.Fog(0x1a1f24, 12, 28)

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100)
    this.camera.position.set(0, 7.2, 7.4)
    this.camera.lookAt(0, 0, 0.4)

    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    container.appendChild(this.renderer.domElement)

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
    const ambient = new THREE.AmbientLight(0xb8c4d4, 0.45)
    this.scene.add(ambient)

    const lamp = new THREE.SpotLight(0xffe0b0, 2.4, 30, Math.PI / 5, 0.45, 1)
    lamp.position.set(-1.5, 8, 2)
    lamp.target.position.set(0, 0, 0)
    lamp.castShadow = true
    this.scene.add(lamp)
    this.scene.add(lamp.target)

    const fill = new THREE.DirectionalLight(0x8ecae6, 0.35)
    fill.position.set(4, 5, -3)
    this.scene.add(fill)

    // Workbench table
    const tableMat = new THREE.MeshStandardMaterial({
      color: 0x3e2f24,
      roughness: 0.85,
      metalness: 0.05,
    })
    const table = new THREE.Mesh(new THREE.BoxGeometry(10, 0.35, 7), tableMat)
    table.position.set(-0.5, -0.2, 0.3)
    table.receiveShadow = true
    this.scene.add(table)

    // Metal edge strip
    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(10.1, 0.08, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.7, roughness: 0.35 }),
    )
    edge.position.set(-0.5, 0.0, 3.7)
    this.scene.add(edge)

    // Soft vignette plane under table (atmosphere)
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(18, 48),
      new THREE.MeshStandardMaterial({ color: 0x12161a, roughness: 1 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.4
    this.scene.add(floor)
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

    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(bw + 0.35, 0.08, bh + 0.35),
      new THREE.MeshStandardMaterial({
        color: 0x1b5e3b,
        roughness: 0.55,
        metalness: 0.15,
      }),
    )
    pcb.position.set(0, BOARD_Y, 0)
    pcb.receiveShadow = true
    pcb.castShadow = true
    this.boardRoot.add(pcb)

    // Silkscreen border
    const silk = new THREE.Mesh(
      new THREE.PlaneGeometry(bw + 0.2, bh + 0.2),
      new THREE.MeshBasicMaterial({
        color: 0xdce7d8,
        transparent: true,
        opacity: 0.08,
      }),
    )
    silk.rotation.x = -Math.PI / 2
    silk.position.y = BOARD_Y + 0.042
    this.boardRoot.add(silk)

    const padGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.04, 16)
    const padMat = new THREE.MeshStandardMaterial({
      color: 0xc4a574,
      metalness: 0.85,
      roughness: 0.25,
    })

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pad = new THREE.Mesh(padGeo, padMat.clone())
        const wp = this.cellToWorld({ x, y })
        pad.position.set(wp.x, BOARD_Y + 0.05, wp.z)
        pad.userData = { kind: 'pad', cell: { x, y } }
        pad.castShadow = true
        this.boardRoot.add(pad)
        this.padMeshes.set(cellKey({ x, y }), pad)
      }
    }

    this.boardRoot.position.set(-0.8, 0, 0)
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
    traceHighlight = false,
  ): void {
    // Parts
    const live = new Set(board.components.map((c) => c.uid))
    for (const [uid, mesh] of this.partMeshes) {
      if (!live.has(uid)) {
        this.boardRoot.remove(mesh)
        this.partMeshes.delete(uid)
      }
    }
    for (const c of board.components) {
      if (this.partMeshes.has(c.uid)) continue
      const mesh = this.createPartMesh(c.type)
      const def = COMPONENT_CATALOG[c.type]
      const cx = c.origin.x + (def.footprintW - 1) / 2
      const cy = c.origin.y + (def.footprintH - 1) / 2
      const wp = this.cellToWorld({ x: cx, y: cy })
      mesh.position.set(wp.x, BOARD_Y + 0.12, wp.z)
      this.boardRoot.add(mesh)
      this.partMeshes.set(c.uid, mesh)
    }

    // Traces
    for (const t of this.traceMeshes) this.boardRoot.remove(t)
    this.traceMeshes = []
    for (const t of board.traces) {
      const a = this.cellToWorld(t.a)
      const b = this.cellToWorld(t.b)
      const mid = new THREE.Vector3((a.x + b.x) / 2, BOARD_Y + 0.07, (a.z + b.z) / 2)
      const len = Math.hypot(a.x - b.x, a.z - b.z)
      const geo = new THREE.BoxGeometry(0.14, 0.03, len + 0.02)
      const mat = new THREE.MeshStandardMaterial({
        color: traceHighlight ? 0xf0c14a : 0xb87333,
        metalness: 0.9,
        roughness: 0.2,
        emissive: traceHighlight ? 0x664400 : 0x000000,
        emissiveIntensity: traceHighlight ? 0.35 : 0,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.copy(mid)
      const angle = Math.atan2(b.x - a.x, b.z - a.z)
      mesh.rotation.y = angle
      this.boardRoot.add(mesh)
      this.traceMeshes.push(mesh)
    }

    // Pad glow for powered nets
    for (const glow of this.glowMeshes) this.boardRoot.remove(glow)
    this.glowMeshes = []
    for (const [key, pad] of this.padMeshes) {
      const mat = pad.material as THREE.MeshStandardMaterial
      if (poweredNets.has(key)) {
        mat.emissive = new THREE.Color(0x3ddc97)
        mat.emissiveIntensity = 0.55
        mat.color = new THREE.Color(0xe8d5a3)
      } else {
        mat.emissive = new THREE.Color(0x000000)
        mat.emissiveIntensity = 0
        mat.color = new THREE.Color(0xc4a574)
      }
    }
  }

  private createPartMesh(type: ComponentId): THREE.Object3D {
    const def = COMPONENT_CATALOG[type]
    const group = new THREE.Group()
    const bodyMat = new THREE.MeshStandardMaterial({
      color: def.color,
      roughness: 0.45,
      metalness: 0.2,
    })

    let body: THREE.Mesh
    switch (type) {
      case 'battery':
        body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.28, 0.12, 24),
          bodyMat,
        )
        body.rotation.x = Math.PI / 2
        break
      case 'resistor':
        body = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.42, 6, 10), bodyMat)
        body.rotation.z = Math.PI / 2
        break
      case 'led':
        body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), bodyMat)
        body.scale.y = 1.15
        {
          const dome = new THREE.Mesh(
            new THREE.SphereGeometry(0.18, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
            new THREE.MeshStandardMaterial({
              color: def.color,
              transparent: true,
              opacity: 0.7,
              emissive: def.color,
              emissiveIntensity: 0.3,
            }),
          )
          dome.position.y = 0.08
          group.add(dome)
        }
        break
      case 'capacitor':
        body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.16, 0.38, 16),
          bodyMat,
        )
        break
      case 'switch':
        body = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.28), bodyMat)
        {
          const btn = new THREE.Mesh(
            new THREE.CylinderGeometry(0.08, 0.08, 0.08, 12),
            new THREE.MeshStandardMaterial({ color: 0xef4444 }),
          )
          btn.position.y = 0.1
          group.add(btn)
        }
        break
      case 'buzzer':
        body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.26, 0.26, 0.16, 20),
          bodyMat,
        )
        break
      case 'microcontroller':
        body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.55), bodyMat)
        break
      default:
        body = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.15, 0.35), bodyMat)
    }

    body.castShadow = true
    group.add(body)
    group.userData = { kind: 'part', type }
    return group
  }

  highlightPad(cell: GridPos | null): void {
    for (const [key, pad] of this.padMeshes) {
      const scale = cell && key === cellKey(cell) ? 1.35 : 1
      pad.scale.setScalar(scale)
    }
  }

  playShipPulse(): void {
    this.shipPulse = 1
  }

  private buildFabStrip(): void {
    this.fabRoot.position.set(4.2, 0, 0)

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.2, 5.2),
      new THREE.MeshStandardMaterial({ color: 0x2a3038, metalness: 0.4, roughness: 0.5 }),
    )
    base.position.y = 0.05
    base.receiveShadow = true
    this.fabRoot.add(base)

    const stages = ['Feed', 'Place', 'Solder', 'QA', 'Ship']
    stages.forEach((label, i) => {
      const cell = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.35, 0.7),
        new THREE.MeshStandardMaterial({
          color: 0x3d4654,
          metalness: 0.3,
          roughness: 0.55,
        }),
      )
      cell.position.set(0, 0.35, -1.8 + i * 0.95)
      this.fabRoot.add(cell)

      const canvas = document.createElement('canvas')
      canvas.width = 256
      canvas.height = 64
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#9aa4b2'
      ctx.font = '28px sans-serif'
      ctx.fillText(label, 16, 42)
      const tex = new THREE.CanvasTexture(canvas)
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex, transparent: true }),
      )
      sprite.scale.set(1.4, 0.35, 1)
      sprite.position.set(0, 0.7, -1.8 + i * 0.95)
      this.fabRoot.add(sprite)
    })

    this.fabProgressBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.08, 0.12),
      new THREE.MeshStandardMaterial({
        color: 0x3ddc97,
        emissive: 0x1a7f4b,
        emissiveIntensity: 0.4,
      }),
    )
    this.fabProgressBar.position.set(0, 0.6, 2.4)
    this.fabRoot.add(this.fabProgressBar)

    // Conveyor token
    const token = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.08, 0.35),
      new THREE.MeshStandardMaterial({ color: 0x1b5e3b }),
    )
    token.position.set(0, 0.55, -1.8)
    this.fabRoot.add(token)
    this.fabParts.push(token)

    this.setFabVisible(false)
  }

  setFabVisible(visible: boolean): void {
    this.fabRoot.visible = visible
    if (visible) {
      this.camera.position.set(2.2, 8.2, 8.5)
      this.camera.lookAt(1.2, 0, 0)
    } else {
      this.camera.position.set(0, 7.2, 7.4)
      this.camera.lookAt(0, 0, 0.4)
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
    const idx = stageIndex[stage]
    const z = -1.8 + idx * 0.95
    const token = this.fabParts[0]
    if (token) {
      token.position.z = THREE.MathUtils.lerp(token.position.z, z, 0.15)
      token.position.y = 0.55 + Math.sin(performance.now() / 200) * 0.02
    }

    this.fabProgressBar.scale.x = Math.max(0.05, progress)
    const mat = this.fabProgressBar.material as THREE.MeshStandardMaterial
    mat.color.set(stage === 'ship' ? 0xf0c14a : 0x3ddc97)
  }

  pick(clientX: number, clientY: number): ScenePick | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)

    const pads = [...this.padMeshes.values()]
    const hits = this.raycaster.intersectObjects(pads, false)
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
    if (this.shipPulse > 0) {
      this.shipPulse = Math.max(0, this.shipPulse - dt * 1.8)
      const s = 1 + this.shipPulse * 0.08
      this.boardRoot.scale.setScalar(s)
      this.boardRoot.rotation.y = Math.sin(this.shipPulse * 8) * 0.04 * this.shipPulse
    } else {
      this.boardRoot.scale.setScalar(1)
      this.boardRoot.rotation.y = 0
    }
    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
