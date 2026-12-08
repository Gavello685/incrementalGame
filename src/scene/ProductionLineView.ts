import * as THREE from 'three'
import { STAGES, type ProductionState } from '../game/Production.ts'
import { cachedGeo, cachedMat, glowTexture } from './PartMeshes.ts'
import { makeBeltTexture, makeSignTexture } from './textures.ts'

/**
 * The assembly line along the right side of the workshop. Stations upgrade
 * visually as machines are bought, and boards travel along the belt to
 * mirror the simulated pipeline.
 */

const LINE_Y = 0.86
const STATION_X = [-0.64, -0.32, 0, 0.32, 0.64]
const BOARD_W = 0.09
const BOARD_D = 0.07

export interface LineLevels {
  line: number
  pickPlace: number
  solderFloat: number
  qaJig: number
  conveyor: number
}

function std(key: string, params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  return cachedMat(`line-${key}`, () => new THREE.MeshStandardMaterial(params))
}

function box(w: number, h: number, d: number, mat: THREE.Material, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(cachedGeo(`box-${w}-${h}-${d}`, () => new THREE.BoxGeometry(w, h, d)), mat)
  m.castShadow = shadow
  m.receiveShadow = true
  return m
}

function cyl(r: number, h: number, mat: THREE.Material, seg = 20): THREE.Mesh {
  const m = new THREE.Mesh(cachedGeo(`cyl-${r}-${h}-${seg}`, () => new THREE.CylinderGeometry(r, r, h, seg)), mat)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

const MAT = {
  frame: () => std('frame', { color: 0xb9c2cc, metalness: 0.85, roughness: 0.35 }),
  dark: () => std('dark', { color: 0x2b3038, roughness: 0.6 }),
  panel: () => std('panel', { color: 0xf2efe8, roughness: 0.55 }),
  accent: () => std('accent', { color: 0xff6b4a, roughness: 0.45 }),
  teal: () => std('teal', { color: 0x2a9d8f, roughness: 0.45 }),
  glass: () =>
    cachedMat('line-glass', () =>
      new THREE.MeshPhysicalMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.22, roughness: 0.05, depthWrite: false }),
    ),
  pcb: () => std('pcb', { color: 0x16804d, roughness: 0.5 }),
  cardboard: () => std('cardboard', { color: 0xc89b62, roughness: 0.85 }),
  molten: () =>
    cachedMat('line-molten', () =>
      new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 1, roughness: 0.12, emissive: 0xff7a1a, emissiveIntensity: 0.35 }),
    ),
}

export class ProductionLineView {
  readonly root = new THREE.Group()
  private built = new THREE.Group()
  private placeholder = new THREE.Group()
  private stations: THREE.Group[] = []
  private belt!: THREE.Mesh
  private beltTex!: THREE.Texture
  private head: THREE.Object3D | null = null
  private press: THREE.Object3D | null = null
  private qaLamp: THREE.Mesh | null = null
  private units = new Map<number, THREE.Group>()
  private levelsKey = ''
  private clock = 0
  private running = false
  private stageBusy: boolean[] = STAGES.map(() => false)
  private signMat: THREE.MeshBasicMaterial | null = null
  /** GPU resources created per rebuild (not shared through the caches). */
  private owned: { dispose(): void }[] = []
  private signText = ''

  constructor() {
    this.root.add(this.built)
    this.root.add(this.placeholder)
    this.buildPlaceholder()
  }

  private buildPlaceholder(): void {
    // Floor tape marking where the line will go.
    const tape = std('tape', { color: 0xf2c94c, roughness: 0.8 })
    const w = 1.7
    const d = 0.7
    for (const [x, z, sw, sd] of [
      [0, -d / 2, w, 0.04],
      [0, d / 2, w, 0.04],
      [-w / 2, 0, 0.04, d],
      [w / 2, 0, 0.04, d],
    ]) {
      const t = box(sw, 0.002, sd, tape, false)
      t.position.set(x, 0.001 - LINE_Y, z)
      this.placeholder.add(t)
    }
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.16),
      new THREE.MeshBasicMaterial({ map: makeSignTexture('Assembly line', 'Sold in the Sparks & Sons catalogue'), transparent: true }),
    )
    sign.position.set(0, 0.6, -0.32)
    this.placeholder.add(sign)
  }

  /** Rebuild station models when owned machine levels change. */
  setLevels(l: LineLevels): void {
    const key = JSON.stringify(l)
    if (key === this.levelsKey) return
    this.levelsKey = key
    this.placeholder.visible = l.line === 0
    this.built.visible = l.line > 0
    this.built.clear()
    for (const r of this.owned) r.dispose()
    this.owned = []
    this.signMat?.map?.dispose()
    this.signMat = null
    this.stations = []
    this.head = null
    this.press = null
    this.qaLamp = null
    for (const u of this.units.values()) u.removeFromParent()
    this.units.clear()
    if (l.line === 0) return
    this.buildConveyor()
    this.stations.push(this.buildFeed())
    this.stations.push(l.pickPlace > 0 ? this.buildPickPlace(l.pickPlace) : this.buildHandStation('place'))
    this.stations.push(l.solderFloat > 0 ? this.buildSolderFloat(l.solderFloat) : this.buildHandStation('solder'))
    this.stations.push(l.qaJig > 0 ? this.buildTestJig(l.qaJig) : this.buildMeterStation())
    this.stations.push(this.buildPack())
    this.stations.forEach((s, i) => {
      s.position.x = STATION_X[i]
      this.built.add(s)
    })

    const signTex = makeSignTexture('Assembly line', 'Idle')
    this.signMat = new THREE.MeshBasicMaterial({ map: signTex, transparent: true })
    this.signText = 'Idle'
    const sign = new THREE.Mesh(this.own(new THREE.PlaneGeometry(0.5, 0.16)), this.own(this.signMat))
    sign.position.set(0, 0.62, -0.3)
    this.built.add(sign)
  }

  private own<T extends { dispose(): void }>(r: T): T {
    this.owned.push(r)
    return r
  }

  private buildConveyor(): void {
    const g = new THREE.Group()
    const len = 1.62
    for (const z of [-0.15, 0.15]) {
      const rail = box(len, 0.05, 0.025, MAT.frame())
      rail.position.set(0, -0.01, z)
      g.add(rail)
    }
    this.beltTex = this.own(makeBeltTexture())
    this.belt = new THREE.Mesh(
      this.own(new THREE.BoxGeometry(len - 0.04, 0.012, 0.27)),
      this.own(new THREE.MeshStandardMaterial({ map: this.beltTex, roughness: 0.8 })),
    )
    this.belt.position.y = -0.006
    this.belt.receiveShadow = true
    g.add(this.belt)
    for (const x of [-len / 2 + 0.02, len / 2 - 0.02]) {
      const roller = cyl(0.018, 0.29, MAT.frame())
      roller.rotation.x = Math.PI / 2
      roller.position.set(x, -0.012, 0)
      g.add(roller)
    }
    const legH = LINE_Y - 0.04
    for (const x of [-0.72, 0, 0.72]) {
      for (const z of [-0.14, 0.14]) {
        const leg = box(0.035, legH, 0.035, MAT.frame())
        leg.position.set(x, -0.035 - legH / 2, z)
        g.add(leg)
      }
    }
    const shelf = box(1.5, 0.02, 0.26, MAT.dark())
    shelf.position.y = -LINE_Y + 0.18
    g.add(shelf)
    this.built.add(g)
  }

  private buildFeed(): THREE.Group {
    const g = new THREE.Group()
    const rack = box(0.12, 0.2, 0.12, MAT.dark())
    rack.position.set(0, 0.11, -0.2)
    g.add(rack)
    for (let i = 0; i < 6; i++) {
      const b = box(BOARD_W, 0.006, BOARD_D, MAT.pcb(), false)
      b.position.set(0, 0.03 + i * 0.022, -0.2)
      g.add(b)
    }
    return g
  }

  private buildHandStation(kind: 'place' | 'solder'): THREE.Group {
    const g = new THREE.Group()
    const mat = box(0.2, 0.004, 0.14, std('esd', { color: 0x3a6ea5, roughness: 0.8 }), false)
    mat.position.set(0, -0.01, -0.24)
    g.add(mat)
    if (kind === 'place') {
      // Magnifier lamp
      const base = cyl(0.03, 0.012, MAT.panel())
      base.position.set(0.05, 0, -0.26)
      g.add(base)
      const arm = box(0.012, 0.22, 0.012, MAT.panel())
      arm.position.set(0.05, 0.11, -0.26)
      g.add(arm)
      const ring = new THREE.Mesh(
        cachedGeo('mag-ring', () => new THREE.TorusGeometry(0.05, 0.008, 10, 28)),
        MAT.panel(),
      )
      ring.rotation.x = -Math.PI / 2.6
      ring.position.set(0.02, 0.2, -0.16)
      g.add(ring)
      const lens = new THREE.Mesh(cachedGeo('mag-lens', () => new THREE.CircleGeometry(0.048, 24)), MAT.glass())
      lens.rotation.copy(ring.rotation)
      lens.position.copy(ring.position)
      g.add(lens)
      this.head = ring
    } else {
      const station = box(0.1, 0.06, 0.08, std('iron-stn', { color: 0x3b4250, roughness: 0.5 }))
      station.position.set(0.06, 0.02, -0.25)
      g.add(station)
      const iron = cyl(0.006, 0.16, MAT.accent(), 10)
      iron.rotation.z = Math.PI / 3
      iron.position.set(-0.03, 0.06, -0.24)
      g.add(iron)
      this.head = iron
    }
    return g
  }

  private buildPickPlace(level: number): THREE.Group {
    const g = new THREE.Group()
    const w = 0.28
    const h = 0.26
    const d = 0.34
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const post = box(0.018, h, 0.018, MAT.frame())
      post.position.set((x * w) / 2, h / 2, (z * d) / 2)
      g.add(post)
    }
    const roof = box(w + 0.02, 0.02, d + 0.02, MAT.panel())
    roof.position.y = h
    g.add(roof)
    const back = box(w, h, 0.01, MAT.panel())
    back.position.set(0, h / 2, -d / 2)
    g.add(back)
    for (const s of [-1, 1]) {
      const pane = box(0.004, h - 0.02, d - 0.02, MAT.glass(), false)
      pane.position.set((s * w) / 2, h / 2, 0)
      g.add(pane)
    }
    const gantry = box(w - 0.02, 0.025, 0.03, MAT.accent())
    gantry.position.set(0, h - 0.05, 0)
    g.add(gantry)
    const head = new THREE.Group()
    const carriage = box(0.04, 0.05, 0.045, MAT.dark())
    head.add(carriage)
    const nozzle = cyl(0.004, 0.05, MAT.frame(), 8)
    nozzle.position.y = -0.045
    head.add(nozzle)
    head.position.set(0, h - 0.07, 0)
    gantry.userData.isGantry = true
    g.add(head)
    this.head = head
    this.addLevelLights(g, level, w / 2 - 0.02, h + 0.015)
    return g
  }

  private buildSolderFloat(level: number): THREE.Group {
    const g = new THREE.Group()
    const tank = box(0.24, 0.1, 0.22, std('tank', { color: 0x59606b, metalness: 0.7, roughness: 0.4 }))
    tank.position.set(0, -0.06, 0)
    g.add(tank)
    const surface = new THREE.Mesh(cachedGeo('molten', () => new THREE.PlaneGeometry(0.2, 0.18).rotateX(-Math.PI / 2)), MAT.molten())
    surface.position.y = -0.008
    g.add(surface)
    const hood = box(0.26, 0.03, 0.26, MAT.panel())
    hood.position.set(0, 0.2, 0)
    g.add(hood)
    for (const s of [-1, 1]) {
      const post = box(0.018, 0.2, 0.018, MAT.frame())
      post.position.set(s * 0.12, 0.1, -0.12)
      g.add(post)
    }
    const heat = new THREE.Sprite(
      cachedMat('line-heat', () =>
        new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff8a3a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
      ),
    )
    heat.scale.set(0.26, 0.1, 1)
    heat.position.y = 0.02
    g.add(heat)
    this.addLevelLights(g, level, 0.1, 0.22)
    return g
  }

  private buildMeterStation(): THREE.Group {
    const g = new THREE.Group()
    const meter = box(0.07, 0.11, 0.03, std('meter', { color: 0xf2c230, roughness: 0.5 }))
    meter.position.set(0.04, 0.05, -0.22)
    meter.rotation.x = -0.4
    g.add(meter)
    const screen = box(0.05, 0.03, 0.004, std('lcd', { color: 0x9fb89a, roughness: 0.3 }), false)
    screen.position.set(0.04, 0.075, -0.205)
    screen.rotation.x = -0.4
    g.add(screen)
    this.qaLamp = this.addLamp(g, -0.06, 0.05, -0.22)
    return g
  }

  private buildTestJig(level: number): THREE.Group {
    const g = new THREE.Group()
    const base = box(0.18, 0.03, 0.16, MAT.teal())
    base.position.y = 0.015 - 0.01
    g.add(base)
    for (const s of [-1, 1]) {
      const col = cyl(0.008, 0.2, MAT.frame(), 10)
      col.position.set(s * 0.08, 0.1, -0.06)
      g.add(col)
    }
    const press = box(0.16, 0.025, 0.14, MAT.panel())
    press.position.y = 0.16
    g.add(press)
    this.press = press
    this.qaLamp = this.addLamp(g, 0.07, 0.21, -0.06)
    this.addLevelLights(g, level, 0.08, 0.23)
    return g
  }

  private buildPack(): THREE.Group {
    const g = new THREE.Group()
    const crate = new THREE.Group()
    const bw = 0.22
    const bh = 0.14
    const floor = box(bw, 0.006, bw, MAT.cardboard())
    crate.add(floor)
    for (const [x, z, w, d] of [
      [0, -bw / 2, bw, 0.006],
      [0, bw / 2, bw, 0.006],
      [-bw / 2, 0, 0.006, bw],
      [bw / 2, 0, 0.006, bw],
    ]) {
      const wall = box(w, bh, d, MAT.cardboard())
      wall.position.set(x, bh / 2, z)
      crate.add(wall)
    }
    crate.position.set(0.18, -0.3, 0)
    g.add(crate)
    return g
  }

  private addLamp(g: THREE.Group, x: number, y: number, z: number): THREE.Mesh {
    const lamp = new THREE.Mesh(
      cachedGeo('qa-lamp', () => new THREE.SphereGeometry(0.012, 14, 10)),
      this.own(new THREE.MeshBasicMaterial({ color: 0x2f3a33, toneMapped: false })),
    )
    lamp.position.set(x, y, z)
    g.add(lamp)
    return lamp
  }

  private addLevelLights(g: THREE.Group, level: number, x: number, y: number): void {
    for (let i = 0; i < level; i++) {
      const dot = new THREE.Mesh(
        cachedGeo('lvl-dot', () => new THREE.SphereGeometry(0.006, 10, 8)),
        cachedMat('lvl-dot', () => new THREE.MeshBasicMaterial({ color: 0x7dffb0, toneMapped: false })),
      )
      dot.position.set(x - i * 0.018, y, 0.12)
      g.add(dot)
    }
  }

  private makeUnit(): THREE.Group {
    const g = new THREE.Group()
    const b = box(BOARD_W, 0.006, BOARD_D, MAT.pcb())
    g.add(b)
    const parts = new THREE.Group()
    const colors = [0xff4d4d, 0xd8c093, 0xdfe4ea, 0x22262e]
    for (let i = 0; i < 4; i++) {
      const p = box(0.016, 0.01, 0.012, std(`unit-part-${i}`, { color: colors[i], roughness: 0.5 }), false)
      p.position.set(-0.03 + i * 0.02, 0.008, (i % 2) * 0.02 - 0.01)
      parts.add(p)
    }
    parts.visible = false
    parts.userData.parts = true
    g.add(parts)
    g.userData.x = STATION_X[0]
    return g
  }

  sync(prod: ProductionState, status: string): void {
    if (!this.built.visible) return
    this.running = status === 'Running'
    const seen = new Set<number>()
    prod.stages.forEach((u, i) => {
      this.stageBusy[i] = !!u && u.t < u.need
      if (!u) return
      seen.add(u.id)
      let g = this.units.get(u.id)
      if (!g) {
        g = this.makeUnit()
        this.built.add(g)
        this.units.set(u.id, g)
      }
      g.userData.target = STATION_X[i]
      g.userData.stage = i
      g.userData.progress = u.need > 0 ? Math.min(1, u.t / u.need) : 1
      g.userData.defective = u.defective
    })
    for (const [id, g] of this.units) {
      if (!seen.has(id)) {
        g.removeFromParent()
        this.units.delete(id)
      }
    }
    if (this.signMat && status !== this.signText) {
      this.signText = status
      this.signMat.map?.dispose()
      this.signMat.map = makeSignTexture('Assembly line', status)
      this.signMat.needsUpdate = true
    }
  }

  /** Is anything on the line moving (so its shadows need refreshing)? */
  get animating(): boolean {
    return this.built.visible && (this.units.size > 0 || this.stageBusy.some(Boolean))
  }

  update(dt: number): void {
    if (!this.built.visible) return
    this.clock += dt
    if (this.beltTex && this.running) this.beltTex.offset.x -= dt * 0.6
    for (const g of this.units.values()) {
      const target = g.userData.target as number
      g.userData.x = THREE.MathUtils.damp(g.userData.x as number, target, 6, dt)
      g.position.set(g.userData.x, 0.006, 0)
      const stage = g.userData.stage as number
      const prog = g.userData.progress as number
      const populated = stage > 1 || (stage === 1 && prog > 0.5)
      g.children[1].visible = populated
    }
    if (this.head) {
      const busy = this.stageBusy[1]
      if (this.head.type === 'Group') {
        this.head.position.x = busy ? Math.sin(this.clock * 7) * 0.09 : 0
        this.head.position.z = busy ? Math.cos(this.clock * 5.3) * 0.08 : 0
      } else {
        this.head.rotation.y = busy ? Math.sin(this.clock * 4) * 0.2 : 0
      }
    }
    if (this.press) {
      const busy = this.stageBusy[3]
      this.press.position.y = busy ? 0.1 + (Math.sin(this.clock * 3) * 0.5 + 0.5) * 0.06 : 0.16
    }
    if (this.qaLamp) {
      const unit = [...this.units.values()].find((u) => u.userData.stage === 3)
      const m = this.qaLamp.material as THREE.MeshBasicMaterial
      if (!unit) m.color.set(0x2f3a33)
      else if ((unit.userData.progress as number) < 0.7) m.color.set(Math.sin(this.clock * 12) > 0 ? 0xffd34d : 0x5a4a10)
      else m.color.set(unit.userData.defective ? 0xff3b3b : 0x48ff8a)
    }
  }
}
