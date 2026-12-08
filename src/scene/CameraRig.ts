import * as THREE from 'three'

export type CameraMode = 'walk' | 'bench'

export interface WalkBounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export interface ScreenInsets {
  left: number
  right: number
  top: number
  bottom: number
}

const WALK_FOV = 60
const BENCH_FOV = 34
const TRANSITION_TIME = 0.75

/**
 * Two camera modes that blend smoothly into each other:
 * - walk:  first-person stroll around the shop (click locks the mouse to look,
 *          WASD to move, Esc frees it; RMB drag still works as a fallback)
 * - bench: seated at the desk, framing the protoboard in the free screen area
 *          between HUD panels (RMB drag orbits a little, wheel zooms)
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera
  mode: CameraMode = 'walk'

  // Walk state
  private walkPos = new THREE.Vector3(0.05, 1.5, 1.2)
  private walkYaw = 0
  private walkPitch = -0.62
  private velocity = new THREE.Vector3()
  private bounds: WalkBounds
  private keys = new Set<string>()

  // Bench state
  private benchTarget = new THREE.Vector3()
  private benchHalfW = 0.07
  private benchHalfD = 0.055
  private benchYaw = 0
  private benchPitch = 0.95
  private benchZoom = 1
  private insets: ScreenInsets = { left: 0, right: 0, top: 0, bottom: 0 }

  // Blend
  private blendT = 1
  private fromPos = new THREE.Vector3()
  private fromQuat = new THREE.Quaternion()
  private fromFov = WALK_FOV
  private fromOffset = 0

  private dragging = false
  private pointerLocked = false
  private dom: HTMLElement
  private viewport = { w: 1, h: 1 }

  /** Called when the player starts walking while seated (to leave the bench). */
  onWalkAway: (() => void) | null = null
  /** While set, keys don't move the camera (typing on a form, reading). */
  blockKeys = false
  /** Return true to use the wheel for something else (turning a held part). */
  onWheelOverride: ((e: WheelEvent) => boolean) | null = null

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement, bounds: WalkBounds) {
    this.camera = camera
    this.dom = dom
    this.bounds = bounds
    this.applyPose(this.walkPose())

    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', () => this.keys.clear())
    dom.addEventListener('contextmenu', (e) => e.preventDefault())
    dom.addEventListener('pointerdown', this.onPointerDown)
    window.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('pointermove', this.onPointerMove)
    dom.addEventListener('wheel', this.onWheel, { passive: false })
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.dom
      this.onLockChange?.(this.pointerLocked)
    })
  }

  /** Fires when the mouse is captured or released. */
  onLockChange: ((locked: boolean) => void) | null = null

  isLocked(): boolean {
    return this.pointerLocked
  }

  /** Capture the mouse for mouselook (walk mode only). */
  lockPointer(): void {
    if (this.mode !== 'walk' || this.pointerLocked) return
    try {
      // Some embeds refuse pointer lock; RMB drag still works there.
      Promise.resolve(this.dom.requestPointerLock()).catch(() => {})
    } catch {
      /* ignore */
    }
  }

  unlockPointer(): void {
    if (this.pointerLocked) document.exitPointerLock()
  }

  setViewport(w: number, h: number): void {
    this.viewport = { w, h }
  }

  setInsets(insets: ScreenInsets): void {
    this.insets = insets
  }

  /** Frame a board of the given half-width (x) and half-depth (z) around target. */
  setBenchTarget(target: THREE.Vector3, halfW: number, halfD: number): void {
    this.benchTarget.copy(target)
    this.benchHalfW = halfW
    this.benchHalfD = halfD
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return
    this.fromPos.copy(this.camera.position)
    this.fromQuat.copy(this.camera.quaternion)
    this.fromFov = this.camera.fov
    this.fromOffset = this.mode === 'bench' ? 1 : 0
    this.blendT = 0
    this.mode = mode
    this.velocity.set(0, 0, 0)
    if (mode === 'bench') {
      this.benchYaw = 0
      this.benchPitch = 0.95
      this.benchZoom = 1
      if (this.pointerLocked) document.exitPointerLock()
    }
  }

  resetView(): void {
    if (this.mode === 'bench') {
      this.benchYaw = 0
      this.benchPitch = 0.95
      this.benchZoom = 1
    } else {
      this.walkPos.set(0.05, 1.5, 1.2)
      this.walkYaw = 0
      this.walkPitch = -0.62
    }
  }

  /** Place the walking camera directly (used by tests / debug hooks). */
  setWalkPose(x: number, z: number, yaw: number, pitch: number): void {
    this.walkPos.set(x, this.walkPos.y, z)
    this.walkYaw = yaw
    this.walkPitch = pitch
  }

  /** Whether the user is currently dragging the view (suppresses clicks). */
  isLooking(): boolean {
    return this.dragging || this.pointerLocked
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (isTyping(e) || this.blockKeys) {
      this.keys.clear()
      return
    }
    this.keys.add(e.code)
    if (e.code === 'KeyH' || e.code === 'Home') this.resetView()
    if (e.code === 'KeyV' && this.mode === 'walk') {
      if (this.pointerLocked) this.unlockPointer()
      else this.lockPointer()
    }
    if (this.mode === 'bench' && isMoveKey(e.code)) this.onWalkAway?.()
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code)
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button === 2) {
      this.dragging = true
      try {
        this.dom.setPointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
  }

  private onPointerUp = (e: PointerEvent): void => {
    if (e.button === 2) {
      this.dragging = false
      try {
        this.dom.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.dragging && !this.pointerLocked) return
    const dx = e.movementX || 0
    const dy = e.movementY || 0
    if (this.mode === 'walk') {
      this.walkYaw -= dx * 0.0022
      this.walkPitch = THREE.MathUtils.clamp(this.walkPitch - dy * 0.0022, -1.45, 1.2)
    } else {
      this.benchYaw = THREE.MathUtils.clamp(this.benchYaw - dx * 0.004, -0.9, 0.9)
      this.benchPitch = THREE.MathUtils.clamp(this.benchPitch + dy * 0.004, 0.55, 1.45)
    }
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault()
    if (this.onWheelOverride?.(e)) return
    if (this.mode === 'bench') {
      this.benchZoom = THREE.MathUtils.clamp(this.benchZoom * Math.exp(e.deltaY * 0.0012), 0.45, 1.8)
    }
  }

  private walkPose(): { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number } {
    return {
      pos: this.walkPos.clone(),
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(this.walkPitch, this.walkYaw, 0, 'YXZ')),
      fov: WALK_FOV,
    }
  }

  private benchPose(): { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number } {
    const { w, h } = this.viewport
    const availW = Math.max(120, w - this.insets.left - this.insets.right)
    const availH = Math.max(120, h - this.insets.top - this.insets.bottom)
    const tanV = Math.tan(THREE.MathUtils.degToRad(BENCH_FOV / 2))
    const fill = 0.96
    const p = this.benchPitch
    // Apparent extents when looking down at pitch p (yaw ignored: it is small
    // and the user is steering it anyway). The near edge of the board sits
    // closer to the camera, so pad the vertical extent a little for perspective.
    const extW = Math.abs(Math.cos(this.benchYaw)) * this.benchHalfW + Math.abs(Math.sin(this.benchYaw)) * this.benchHalfD
    const extD = (Math.abs(Math.cos(this.benchYaw)) * this.benchHalfD + Math.abs(Math.sin(this.benchYaw)) * this.benchHalfW) * Math.sin(p) * 1.12 + 0.01
    const aspect = w / h
    const dV = (extD * h) / (tanV * fill * availH)
    const dH = (extW * w) / (tanV * aspect * fill * availW)
    const d = Math.max(dV, dH) * this.benchZoom
    const offset = new THREE.Vector3(
      Math.sin(this.benchYaw) * Math.cos(p),
      Math.sin(p),
      Math.cos(this.benchYaw) * Math.cos(p),
    ).multiplyScalar(d)
    const pos = this.benchTarget.clone().add(offset)
    const m = new THREE.Matrix4().lookAt(pos, this.benchTarget, new THREE.Vector3(0, 1, 0))
    return { pos, quat: new THREE.Quaternion().setFromRotationMatrix(m), fov: BENCH_FOV }
  }

  private applyPose(pose: { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number }, offsetAmount = 0): void {
    this.camera.position.copy(pose.pos)
    this.camera.quaternion.copy(pose.quat)
    this.camera.fov = pose.fov
    const { w, h } = this.viewport
    if (offsetAmount > 0.001) {
      const ox = (-(this.insets.left - this.insets.right) / 2) * offsetAmount
      const oy = ((this.insets.bottom - this.insets.top) / 2) * offsetAmount
      this.camera.setViewOffset(w, h, ox, oy, w, h)
    } else {
      this.camera.clearViewOffset()
    }
    this.camera.updateProjectionMatrix()
  }

  update(dt: number): void {
    if (this.mode === 'walk') this.updateWalk(dt)

    const target = this.mode === 'walk' ? this.walkPose() : this.benchPose()
    const targetOffset = this.mode === 'bench' ? 1 : 0
    if (this.blendT < 1) {
      this.blendT = Math.min(1, this.blendT + dt / TRANSITION_TIME)
      const t = easeInOut(this.blendT)
      const pos = this.fromPos.clone().lerp(target.pos, t)
      // Arc a little upward so leaning in/out doesn't clip the desk.
      pos.y += Math.sin(t * Math.PI) * 0.08
      const quat = this.fromQuat.clone().slerp(target.quat, t)
      const fov = THREE.MathUtils.lerp(this.fromFov, target.fov, t)
      this.applyPose({ pos, quat, fov }, THREE.MathUtils.lerp(this.fromOffset, targetOffset, t))
    } else {
      this.applyPose(target, targetOffset)
    }
  }

  private updateWalk(dt: number): void {
    const forward = new THREE.Vector3(-Math.sin(this.walkYaw), 0, -Math.cos(this.walkYaw))
    const right = new THREE.Vector3(Math.cos(this.walkYaw), 0, -Math.sin(this.walkYaw))
    const wish = new THREE.Vector3()
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) wish.add(forward)
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) wish.sub(forward)
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) wish.add(right)
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) wish.sub(right)
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1.8 : 1
    if (wish.lengthSq() > 0) {
      wish.normalize().multiplyScalar(1.4 * sprint)
      this.velocity.lerp(wish, 1 - Math.exp(-12 * dt))
    } else {
      this.velocity.multiplyScalar(Math.exp(-10 * dt))
    }
    this.walkPos.addScaledVector(this.velocity, dt)
    this.walkPos.x = THREE.MathUtils.clamp(this.walkPos.x, this.bounds.minX, this.bounds.maxX)
    this.walkPos.z = THREE.MathUtils.clamp(this.walkPos.z, this.bounds.minZ, this.bounds.maxZ)
  }

  /** Where the player is looking in walk mode (for "look at the desk" prompts). */
  walkForward(): THREE.Vector3 {
    return new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion)
  }
}

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function isMoveKey(code: string): boolean {
  return ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)
}

export function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
}
