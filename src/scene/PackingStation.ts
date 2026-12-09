import * as THREE from 'three'
import { cachedMat } from './PartMeshes.ts'

/**
 * The packing table by the right-hand window. Bring a finished board here:
 * it drops into the open box, the flaps fold, tape runs across, the label
 * printer spits out a label and the parcel joins the outgoing pile.
 */

export const PACK_TABLE = new THREE.Vector3(3.4, 0.88, 3.05)

const W = 0.21
const D = 0.17
const H = 0.055
const OPEN = 2.0

const cardboard = () => cachedMat('pack-card', () => new THREE.MeshStandardMaterial({ color: 0xc19a6b, roughness: 0.9 }))
const cardInner = () => cachedMat('pack-card-in', () => new THREE.MeshStandardMaterial({ color: 0xa47e52, roughness: 0.95 }))
const tapeMat = () => cachedMat('pack-tape', () => new THREE.MeshStandardMaterial({ color: 0xd9c48a, roughness: 0.35, transparent: true, opacity: 0.85 }))

interface Flap {
  pivot: THREE.Group
  axis: 'x' | 'z'
  open: number
}

export type Phase = 'idle' | 'drop' | 'fold' | 'tape' | 'label' | 'stow' | 'reset'

export class PackingStation {
  readonly root = new THREE.Group()
  readonly hit: THREE.Mesh
  private box = new THREE.Group()
  private flaps: Flap[] = []
  private tape: THREE.Mesh
  private label: THREE.Mesh
  private labelCanvas = document.createElement('canvas')
  private labelTex: THREE.CanvasTexture
  private printer = new THREE.Group()
  private pile = new THREE.Group()
  private pileCount = -1
  private phase: Phase = 'idle'
  private t = 0
  private board: THREE.Object3D | null = null
  private boardFrom = new THREE.Vector3()
  private boardFromQuat = new THREE.Quaternion()
  private done: (() => void) | null = null
  private stowFrom = new THREE.Vector3()
  /** True while a parcel is being packed (input is held off). */
  busy = false

  constructor() {
    this.root.position.copy(PACK_TABLE)
    this.root.name = 'packing-station'

    this.buildBox()
    this.box.position.set(-0.12, 0, -0.04)
    this.root.add(this.box)

    this.tape = new THREE.Mesh(new THREE.BoxGeometry(W + 0.012, 0.0012, 0.05), tapeMat())
    this.tape.position.set(0, H + 0.002, 0)
    this.tape.visible = false
    this.box.add(this.tape)

    this.labelCanvas.width = 320
    this.labelCanvas.height = 200
    this.labelTex = new THREE.CanvasTexture(this.labelCanvas)
    this.labelTex.colorSpace = THREE.SRGBColorSpace
    this.labelTex.anisotropy = 8
    this.label = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.05).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: this.labelTex, roughness: 0.8 }))
    this.label.visible = false
    this.root.add(this.label)

    this.buildPrinter()
    this.printer.position.set(0.26, 0, -0.08)
    this.printer.rotation.y = -0.3
    this.root.add(this.printer)

    this.buildTapeGun()

    this.pile.position.set(0.42, 0, 0.12)
    this.root.add(this.pile)

    // The whole open box (and a margin) is the click target.
    this.hit = new THREE.Mesh(new THREE.BoxGeometry(W + 0.12, 0.2, D + 0.1), new THREE.MeshBasicMaterial({ visible: false }))
    this.hit.position.set(-0.12, 0.08, -0.04)
    this.hit.userData.pack = true
    this.root.add(this.hit)

    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o !== this.hit) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
  }

  private buildBox(): void {
    const card = cardboard()
    const inner = cardInner()
    const wall = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [card, card, inner, card, card, card])
      m.position.set(x, y, z)
      this.box.add(m)
    }
    wall(W, 0.003, D, 0, 0.0015, 0)
    wall(W, H, 0.003, 0, H / 2, D / 2)
    wall(W, H, 0.003, 0, H / 2, -D / 2)
    wall(0.003, H, D, W / 2, H / 2, 0)
    wall(0.003, H, D, -W / 2, H / 2, 0)

    const flap = (len: number, span: number, axis: 'x' | 'z', sign: number, px: number, pz: number) => {
      const pivot = new THREE.Group()
      pivot.position.set(px, H, pz)
      const geo = axis === 'x' ? new THREE.BoxGeometry(span, 0.002, len) : new THREE.BoxGeometry(len, 0.002, span)
      const m = new THREE.Mesh(geo, card)
      if (axis === 'x') m.position.z = (-sign * len) / 2
      else m.position.x = (-sign * len) / 2
      pivot.add(m)
      this.box.add(pivot)
      // Front/back flaps hinge about x; side flaps about z.
      const open = axis === 'x' ? sign * OPEN : -sign * OPEN
      this.flaps.push({ pivot, axis, open })
    }
    // End flaps span the box's depth; the long flaps meet in the middle.
    flap(D * 0.42, D - 0.006, 'z', -1, -W / 2, 0)
    flap(D * 0.42, D - 0.006, 'z', 1, W / 2, 0)
    flap(D / 2, W - 0.004, 'x', 1, 0, D / 2)
    flap(D / 2, W - 0.004, 'x', -1, 0, -D / 2)
    this.setFlaps(0)
  }

  private buildPrinter(): void {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.07, 0.13),
      new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.5 }),
    )
    body.position.y = 0.035
    this.printer.add(body)
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.012, 0.09),
      new THREE.MeshStandardMaterial({ color: 0x3b4250, roughness: 0.4 }),
    )
    top.position.set(0, 0.074, -0.015)
    this.printer.add(top)
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.004, 0.004), new THREE.MeshBasicMaterial({ color: 0x111111 }))
    slot.position.set(0, 0.05, 0.066)
    this.printer.add(slot)
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.003, 8, 6), new THREE.MeshBasicMaterial({ color: 0x55dd77, toneMapped: false }))
    led.position.set(0.04, 0.07, 0.064)
    this.printer.add(led)
  }

  /** A roll of brown packing tape standing on its edge, its loose end stuck to the table. */
  private buildTapeGun(): void {
    const g = new THREE.Group()
    const R = 0.05
    const r = 0.034
    const Wd = 0.048
    const tape = new THREE.MeshStandardMaterial({ color: 0xb98a4e, roughness: 0.28, metalness: 0.05, side: THREE.DoubleSide })
    const ring = (r0: number, r1: number, y0: number, y1: number) =>
      new THREE.LatheGeometry([[r0, y0], [r1, y0], [r1, y1], [r0, y1], [r0, y0]].map(([x, y]) => new THREE.Vector2(x, y)), 40)
        .translate(0, -(y0 + y1) / 2, 0)
        .rotateZ(Math.PI / 2)
        .translate(0, R, 0)
    g.add(new THREE.Mesh(ring(r, R, 0, Wd), tape))
    // Cardboard core, a touch proud of the tape on both faces.
    g.add(new THREE.Mesh(ring(r - 0.005, r, -0.001, Wd + 0.001), new THREE.MeshStandardMaterial({ color: 0xa27b4f, roughness: 0.9 })))
    // The loose end comes off the bottom of the roll and lies on the table.
    const tail = new THREE.Mesh(new THREE.PlaneGeometry(Wd, 0.06).rotateX(-Math.PI / 2), tape)
    tail.position.set(0, 0.0008, 0.03)
    g.add(tail)
    g.position.set(-0.42, 0, 0.1)
    g.rotation.y = 0.5
    this.root.add(g)
  }

  private setFlaps(closed: number, sideOnly = false): void {
    this.flaps.forEach((f, i) => {
      const k = sideOnly ? (i < 2 ? closed : 0) : closed
      const angle = f.open * (1 - k)
      f.pivot.rotation.set(0, 0, 0)
      if (f.axis === 'x') f.pivot.rotation.x = angle
      else f.pivot.rotation.z = angle
    })
  }

  /** Paint the shipping label (business name, customer, product). */
  private paintLabel(from: string, to: string, title: string): void {
    const c = this.labelCanvas
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#fffdf6'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.fillStyle = '#243447'
    ctx.font = 'bold 18px "Helvetica Neue", Arial, sans-serif'
    ctx.fillText('FROM', 14, 28)
    ctx.font = 'bold 26px Georgia, serif'
    ctx.fillText((from || 'An unnamed workshop').slice(0, 22), 14, 56)
    ctx.font = 'bold 18px "Helvetica Neue", Arial, sans-serif'
    ctx.fillText('TO', 14, 92)
    ctx.font = '26px Georgia, serif'
    ctx.fillText(to.slice(0, 22), 14, 120)
    ctx.font = 'italic 18px Georgia, serif'
    ctx.fillStyle = '#5b6778'
    ctx.fillText(title.slice(0, 28), 14, 146)
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = '#111'
      const w = (i * 7919) % 3 === 0 ? 4 : 2
      ctx.fillRect(14 + i * 6.4, 160, w, 30)
    }
    this.labelTex.needsUpdate = true
  }

  /** World point a carried board aims at (for the crosshair). */
  boxWorld(): THREE.Vector3 {
    return this.box.localToWorld(new THREE.Vector3(0, H, 0))
  }

  /**
   * Start packing. `board` is the carried board (its world pose is where the
   * drop starts); it is handed back hidden at the end via `done`.
   */
  pack(board: THREE.Object3D, info: { from: string; to: string; title: string }, done: () => void): void {
    if (this.busy) return
    this.busy = true
    this.phase = 'drop'
    this.t = 0
    this.onPhase?.('drop')
    this.board = board
    board.updateMatrixWorld(true)
    board.getWorldPosition(this.boardFrom)
    board.getWorldQuaternion(this.boardFromQuat)
    this.root.attach(board)
    this.boardFrom.copy(board.position)
    this.boardFromQuat.copy(board.quaternion)
    this.paintLabel(info.from, info.to, info.title)
    this.done = done
  }

  /** Parcels waiting for the courier (purely for show). */
  setPile(n: number): void {
    const shown = Math.min(6, n)
    if (shown === this.pileCount) return
    this.pileCount = shown
    this.pile.clear()
    for (let i = 0; i < shown; i++) {
      const p = closedParcel()
      const layer = Math.floor(i / 3)
      const k = i % 3
      p.position.set((k - 1) * 0.0 + (k === 1 ? 0.012 : 0), layer * (H + 0.004), (k - 1) * 0.0)
      p.position.x += k === 2 ? -0.01 : 0
      p.position.y = i * (H + 0.004)
      p.rotation.y = 0.12 * Math.sin(i * 2.1)
      this.pile.add(p)
    }
  }

  get animating(): boolean {
    return this.phase !== 'idle'
  }

  update(dt: number): void {
    if (this.phase === 'idle') return
    this.t += dt
    const ease = (x: number) => x * x * (3 - 2 * x)
    const boxTop = this.box.position.clone().setY(H * 0.25)
    switch (this.phase) {
      case 'drop': {
        const k = Math.min(1, this.t / 0.7)
        const e = ease(k)
        if (this.board) {
          this.board.position.lerpVectors(this.boardFrom, boxTop, e)
          this.board.position.y += Math.sin(e * Math.PI) * 0.08
          this.board.quaternion.slerpQuaternions(this.boardFromQuat, new THREE.Quaternion(), e)
        }
        if (k >= 1) this.next('fold')
        break
      }
      case 'fold': {
        const k = Math.min(1, this.t / 0.6)
        if (k < 0.5) this.setFlaps(ease(k * 2), true)
        else {
          this.setFlaps(1, true)
          this.flaps.slice(2).forEach((f) => (f.pivot.rotation.x = f.open * (1 - ease((k - 0.5) * 2))))
        }
        if (k >= 1) {
          if (this.board) this.board.visible = false
          this.next('tape')
        }
        break
      }
      case 'tape': {
        const k = Math.min(1, this.t / 0.45)
        this.tape.visible = true
        this.tape.scale.x = Math.max(0.01, ease(k))
        this.tape.position.x = (-W / 2) * (1 - ease(k))
        if (k >= 1) this.next('label')
        break
      }
      case 'label': {
        const k = Math.min(1, this.t / 0.6)
        const out = this.printer.localToWorld(new THREE.Vector3(0, 0.05, 0.09))
        this.root.worldToLocal(out)
        const lid = this.box.position.clone().add(new THREE.Vector3(0.045, H + 0.0035, 0.035))
        this.label.visible = true
        if (k < 0.4) {
          this.label.position.copy(out)
          this.label.position.z += k * 0.08
        } else {
          const e = ease((k - 0.4) / 0.6)
          this.label.position.lerpVectors(out.add(new THREE.Vector3(0, 0, 0.032)), lid, e)
          this.label.position.y += Math.sin(e * Math.PI) * 0.06
          this.label.rotation.y = -0.1 * e
        }
        if (k >= 1) {
          this.stowFrom.copy(this.box.position)
          this.next('stow')
        }
        break
      }
      case 'stow': {
        const k = Math.min(1, this.t / 0.6)
        const e = ease(k)
        const dest = this.pile.position.clone().setY(Math.min(6, this.pileCount + 1) * (H + 0.004) - (H + 0.004))
        this.box.position.lerpVectors(this.stowFrom, dest, e)
        this.box.position.y += Math.sin(e * Math.PI) * 0.1
        this.label.position.copy(this.box.position).add(new THREE.Vector3(0.045, H + 0.0035, 0.035))
        if (k >= 1) {
          const cb = this.done
          this.done = null
          cb?.()
          this.next('reset')
        }
        break
      }
      case 'reset': {
        // A fresh flat-pack pops open where the last box stood.
        const k = Math.min(1, this.t / 0.5)
        if (this.t < dt * 1.5) {
          this.box.position.set(-0.12, 0, -0.04)
          this.tape.visible = false
          this.label.visible = false
          this.label.rotation.y = 0
          this.setFlaps(1)
        }
        this.box.scale.setScalar(0.6 + 0.4 * ease(k))
        this.setFlaps(1 - ease(k))
        if (k >= 1) {
          this.box.scale.setScalar(1)
          this.setFlaps(0)
          this.phase = 'idle'
          this.busy = false
          this.board = null
        }
        break
      }
    }
  }

  private next(p: Phase): void {
    this.phase = p
    this.t = 0
    this.onPhase?.(p)
  }

  /** Fires as each packing step starts (for sound). */
  onPhase: ((p: Phase) => void) | null = null
}

function closedParcel(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), cardboard())
  body.position.y = H / 2
  body.castShadow = true
  body.receiveShadow = true
  g.add(body)
  const tape = new THREE.Mesh(new THREE.BoxGeometry(W + 0.002, 0.0012, 0.05), tapeMat())
  tape.position.y = H + 0.0006
  g.add(tape)
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.08, 0.05).rotateX(-Math.PI / 2),
    cachedMat('parcel-label', () => new THREE.MeshStandardMaterial({ color: 0xfffdf6, roughness: 0.8 })),
  )
  label.position.set(0.045, H + 0.0013, 0.035)
  g.add(label)
  return g
}
