import * as THREE from 'three'

/**
 * A sheet of paper in the world: an order note, the supplier catalogue, a
 * form. Its face is a canvas, repainted when its content changes, and it can
 * be lifted up to the camera to read. Clickable areas ("hotspots") are
 * rectangles in canvas pixels, hit through the raycast's UV.
 */

export interface Hotspot {
  id: string
  x: number
  y: number
  w: number
  h: number
}

export interface PaintContext {
  w: number
  h: number
  hover: string | null
  /** Register a clickable rectangle (canvas pixels). */
  spot: (id: string, x: number, y: number, w: number, h: number) => void
}

export type Painter = (ctx: CanvasRenderingContext2D, p: PaintContext) => void

export interface PaperOptions {
  /** Canvas width in pixels; height follows the paper's aspect. */
  px?: number
  /** Card or board behind the sheet (clipboard, catalogue cover). */
  backing?: { color: number; pad: number; thick: number }
}

export class Paper {
  readonly root = new THREE.Group()
  readonly mesh: THREE.Mesh
  readonly canvas: HTMLCanvasElement
  readonly texture: THREE.CanvasTexture
  hotspots: Hotspot[] = []
  hover: string | null = null
  /** Resting pose (world). The paper eases back here when let go. */
  readonly home = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }
  /** 0 = on its home, 1 = held up to the camera. */
  lift = 0
  /** Can be slid around the desk. */
  draggable = false
  private ctx: CanvasRenderingContext2D
  private painter: Painter | null = null
  private paintKey = ''
  private deskMat: THREE.MeshStandardMaterial
  private readMat: THREE.MeshBasicMaterial
  private backing: THREE.Mesh | null = null
  readonly id: string
  readonly widthM: number
  readonly heightM: number

  constructor(id: string, widthM: number, heightM: number, opts: PaperOptions = {}) {
    this.id = id
    this.widthM = widthM
    this.heightM = heightM
    const pxW = opts.px ?? 600
    this.canvas = document.createElement('canvas')
    this.canvas.width = pxW
    this.canvas.height = Math.round((pxW * heightM) / widthM)
    this.ctx = this.canvas.getContext('2d')!
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.texture.anisotropy = 8

    this.deskMat = new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.92 })
    // Read up close it's lit evenly and drawn over everything in the way.
    this.readMat = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false, depthTest: false, transparent: true })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthM, heightM).rotateX(-Math.PI / 2), this.deskMat)
    this.mesh.position.y = 0.0007
    this.mesh.receiveShadow = true
    this.mesh.userData.paper = this
    this.root.add(this.mesh)

    if (opts.backing) {
      const b = opts.backing
      this.backing = new THREE.Mesh(
        new THREE.BoxGeometry(widthM + b.pad * 2, b.thick, heightM + b.pad * 2),
        new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.7 }),
      )
      this.backing.position.y = -b.thick / 2 + 0.0004
      this.backing.castShadow = true
      this.backing.receiveShadow = true
      this.backing.userData.paper = this
      this.root.add(this.backing)
    }
  }

  /** Repaint when `key` (or the hovered hotspot) changes. */
  paint(key: string, painter: Painter): void {
    this.painter = painter
    const full = `${key}|${this.hover}`
    if (full === this.paintKey) return
    this.paintKey = full
    this.redraw()
  }

  private redraw(): void {
    if (!this.painter) return
    const { width: w, height: h } = this.canvas
    const spots: Hotspot[] = []
    this.ctx.save()
    this.painter(this.ctx, {
      w,
      h,
      hover: this.hover,
      spot: (id, x, y, sw, sh) => spots.push({ id, x, y, w: sw, h: sh }),
    })
    this.ctx.restore()
    this.hotspots = spots
    this.texture.needsUpdate = true
  }

  setHover(id: string | null): void {
    if (id === this.hover) return
    this.hover = id
    const key = this.paintKey.slice(0, this.paintKey.lastIndexOf('|'))
    this.paintKey = ''
    if (this.painter) this.paint(key, this.painter)
  }

  /** Hotspot under a UV from a raycast on the face. */
  hotspotAt(uv: THREE.Vector2 | undefined): string | null {
    if (!uv) return null
    const x = uv.x * this.canvas.width
    const y = (1 - uv.y) * this.canvas.height
    for (let i = this.hotspots.length - 1; i >= 0; i--) {
      const s = this.hotspots[i]
      if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) return s.id
    }
    return null
  }

  setReading(on: boolean): void {
    this.mesh.material = on ? this.readMat : this.deskMat
    this.mesh.renderOrder = on ? 1000 : 0
    if (this.backing) {
      const m = this.backing.material as THREE.MeshStandardMaterial
      m.depthTest = !on
      this.backing.renderOrder = on ? 999 : 0
    }
  }

  setHome(pos: THREE.Vector3, quat: THREE.Quaternion, snap = false): void {
    this.home.pos.copy(pos)
    this.home.quat.copy(quat)
    if (snap) {
      this.root.position.copy(pos)
      this.root.quaternion.copy(quat)
    }
  }

  dispose(): void {
    this.root.removeFromParent()
    this.texture.dispose()
    this.deskMat.dispose()
    this.readMat.dispose()
    this.mesh.geometry.dispose()
    this.backing?.geometry.dispose()
  }
}

// ── Drawing helpers shared by every paper ─────────────────────

export const INK = '#243447'
export const INK_SOFT = '#5b6778'
export const RED_INK = '#c2410c'
export const GREEN_INK = '#2f7d4f'
export const ACCENT = '#e8743b'

export const HAND = '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive'
export const TYPE = '"Courier New", Courier, monospace'
export const SERIF = 'Georgia, "Times New Roman", serif'
export const SANS = '"Helvetica Neue", Arial, sans-serif'

/** Paper ground with a faint grain and optional ruled lines. */
export function paperGround(ctx: CanvasRenderingContext2D, w: number, h: number, color = '#fbf6ea', ruled = 0): void {
  ctx.fillStyle = color
  ctx.fillRect(0, 0, w, h)
  let s = 7
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = r() > 0.5 ? 'rgba(0,0,0,0.025)' : 'rgba(255,255,255,0.05)'
    ctx.fillRect(r() * w, r() * h, 2, 2)
  }
  if (ruled > 0) {
    ctx.strokeStyle = 'rgba(80,120,170,0.18)'
    ctx.lineWidth = 1.5
    for (let y = ruled * 2; y < h - 10; y += ruled) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }
  }
}

export function text(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  font: string,
  color = INK,
  align: CanvasTextAlign = 'left',
): number {
  ctx.font = font
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(s, x, y)
  return ctx.measureText(s).width
}

/** Word-wrapped text; returns the y below the last line. */
export function wrap(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  maxW: number,
  lineH: number,
  font: string,
  color = INK,
): number {
  ctx.font = font
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  let line = ''
  for (const word of s.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > maxW && line) {
      ctx.fillText(line, x, y)
      y += lineH
      line = word
    } else {
      line = next
    }
  }
  if (line) {
    ctx.fillText(line, x, y)
    y += lineH
  }
  return y
}

/** An inked, stamp-like button. */
export function stampButton(
  ctx: CanvasRenderingContext2D,
  p: PaintContext,
  id: string,
  label: string,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { color?: string; disabled?: boolean; filled?: boolean; font?: string } = {},
): void {
  const color = opts.disabled ? 'rgba(36,52,71,0.3)' : (opts.color ?? INK)
  const hover = !opts.disabled && p.hover === id
  ctx.save()
  ctx.lineWidth = 3
  ctx.strokeStyle = color
  ctx.fillStyle = opts.filled || hover ? color : 'rgba(0,0,0,0)'
  roundRect(ctx, x, y, w, h, 8)
  if (opts.filled || hover) ctx.fill()
  ctx.stroke()
  ctx.fillStyle = opts.filled || hover ? '#fbf6ea' : color
  ctx.font = opts.font ?? `bold ${Math.round(h * 0.46)}px ${SANS}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, x + w / 2, y + h / 2 + 1)
  ctx.restore()
  if (!opts.disabled) p.spot(id, x, y, w, h)
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Hand-drawn tick box. */
export function tickBox(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, ticked: boolean): void {
  ctx.save()
  ctx.strokeStyle = INK
  ctx.lineWidth = 2
  ctx.strokeRect(x, y, size, size)
  if (ticked) {
    ctx.strokeStyle = GREEN_INK
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(x + size * 0.15, y + size * 0.55)
    ctx.lineTo(x + size * 0.42, y + size * 0.85)
    ctx.lineTo(x + size * 1.05, y - size * 0.1)
    ctx.stroke()
  }
  ctx.restore()
}
