import type * as THREE from 'three'

/**
 * Render quality: 3 = ultra (up to 2×), 2 = sharp (up to 1.25 pixels per CSS pixel), 1 = native pixels,
 * 0 = reduced resolution. It starts at 2 and steps down on its own when
 * frames run slow for a few seconds; a forced level stops the adapting.
 */
export type Quality = 0 | 1 | 2 | 3

/** 3 (ultra) is only ever chosen by hand: full density on retina screens. */
const PIXEL_RATIO: Record<Quality, number> = { 3: 2, 2: 1.25, 1: 1, 0: 0.75 }

export class RenderQuality {
  level: Quality = 2
  private locked = false
  private slowFor = 0
  private avg = 1 / 60
  private warmup = 0

  private renderer: THREE.WebGLRenderer

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer
    this.apply()
  }

  set(q: Quality, lock = true): void {
    this.level = q
    this.locked = lock
    this.apply()
  }

  /** Feed the frame time; returns true when the level changed (caller resizes). */
  sample(dt: number): boolean {
    if (this.locked || this.level === 0) return false
    this.warmup += dt
    if (this.warmup < 2) return false
    this.avg = this.avg * 0.9 + Math.min(dt, 0.2) * 0.1
    if (this.avg > 1 / 45) this.slowFor += dt
    else this.slowFor = Math.max(0, this.slowFor - dt)
    if (this.slowFor < 2) return false
    this.level = (this.level - 1) as Quality
    this.slowFor = 0
    this.warmup = 0
    this.avg = 1 / 60
    this.apply()
    return true
  }

  private apply(): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PIXEL_RATIO[this.level]))
  }
}
