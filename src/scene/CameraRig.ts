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
 * - bench: seated at the desk, framing the protoboard. The view can slide
 *          around the desk (drag the desk, middle-drag, WASD/arrows), orbit
 *          (RMB drag) and zoom toward the cursor (wheel).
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
  /** Slide of the bench view across the desk, added to the framing target. */
  private benchPan = new THREE.Vector3()
  private panVel = new THREE.Vector3()
  /** Desk-top area the view centre may slide over. */
  private panArea = { minX: -0.62, maxX: 0.62, minZ: -0.32, maxZ: 0.36 }
  /** Grab-the-desk pan: the desk point held under the cursor. */
  private grab: { anchor: THREE.Vector3; pointerId: number; button: number } | null = null
  private raycaster = new THREE.Raycaster()
  private insets: ScreenInsets = { left: 0, right: 0, top: 0, bottom: 0 }

  // Blend
  private blendT = 1
  private fromPos = new THREE.Vector3()
  private fromQuat = new THREE.Quaternion()
  private fromFov = WALK_FOV
  /** Player settings. */
  walkFov = WALK_FOV
  sensitivity = 1
  invertY = false
  /** Fires on each footstep while walking. */
  onStep: (() => void) | null = null
  private stride = 0
  private fromOffset = 0

  private dragging = false
  private pointerLocked = false
  private dom: HTMLElement
  private viewport = { w: 1, h: 1 }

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
    // No browser autoscroll on middle-drag: it pans the desk instead.
    dom.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault()
    })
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

  /** Limit where the bench view can slide to (world x/z of the view centre). */
  setPanArea(area: { minX: number; maxX: number; minZ: number; maxZ: number }): void {
    this.panArea = area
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
      this.benchPan.set(0, 0, 0)
      this.panVel.set(0, 0, 0)
      this.grab = null
      if (this.pointerLocked) document.exitPointerLock()
    }
  }

  resetView(): void {
    if (this.mode === 'bench') {
      this.benchYaw = 0
      this.benchPitch = 0.95
      this.benchZoom = 1
      this.benchPan.set(0, 0, 0)
      this.panVel.set(0, 0, 0)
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
    return this.dragging || this.pointerLocked || this.grab !== null
  }

  /** Whether the bench view has been slid, turned or zoomed away from the default. */
  get benchMoved(): boolean {
    return this.benchPan.lengthSq() > 1e-6 || Math.abs(this.benchYaw) > 0.01 || Math.abs(this.benchZoom - 1) > 0.01 || Math.abs(this.benchPitch - 0.95) > 0.01
  }

  /**
   * Start sliding the bench view by holding the desk under the cursor (left
   * drag on empty desk, or middle drag anywhere). Returns false if the cursor
   * isn't over the desk plane.
   */
  beginGrabPan(clientX: number, clientY: number, pointerId: number, button = 0): boolean {
    if (this.mode !== 'bench' || this.blendT < 1) return false
    const anchor = this.deskHit(clientX, clientY)
    if (!anchor) return false
    this.grab = { anchor, pointerId, button }
    this.panVel.set(0, 0, 0)
    try {
      this.dom.setPointerCapture(pointerId)
    } catch {
      /* ignore */
    }
    return true
  }

  private dragGrabPan(clientX: number, clientY: number): void {
    if (!this.grab) return
    const hit = this.deskHit(clientX, clientY)
    if (!hit) return
    this.benchPan.x += this.grab.anchor.x - hit.x
    this.benchPan.z += this.grab.anchor.z - hit.z
    this.clampPan()
    this.applyPose(this.benchPose(), 1)
  }

  private endGrabPan(): void {
    if (!this.grab) return
    try {
      this.dom.releasePointerCapture(this.grab.pointerId)
    } catch {
      /* ignore */
    }
    this.grab = null
  }

  /** Where a screen point meets the desk-top plane, with the current camera. */
  private deskHit(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.dom.getBoundingClientRect()
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    this.camera.updateMatrixWorld()
    this.raycaster.setFromCamera(ndc, this.camera)
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.benchTarget.y)
    const out = new THREE.Vector3()
    const r = this.raycaster.ray
    // Only accept hits in front of the camera at a sensible range.
    if (!r.intersectPlane(plane, out) || out.distanceTo(r.origin) > 6) return null
    return out
  }

  private clampPan(): void {
    const a = this.panArea
    const t = this.benchTarget
    this.benchPan.x = THREE.MathUtils.clamp(this.benchPan.x, a.minX - t.x, a.maxX - t.x)
    this.benchPan.z = THREE.MathUtils.clamp(this.benchPan.z, a.minZ - t.z, a.maxZ - t.z)
    this.benchPan.y = 0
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
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code)
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button === 1 && this.mode === 'bench') {
      e.preventDefault()
      this.beginGrabPan(e.clientX, e.clientY, e.pointerId, 1)
      return
    }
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
    if (this.grab && e.button === this.grab.button) this.endGrabPan()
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
    if (this.grab) {
      this.dragGrabPan(e.clientX, e.clientY)
      return
    }
    if (!this.dragging && !this.pointerLocked) return
    const dx = e.movementX || 0
    const dy = e.movementY || 0
    if (this.mode === 'walk') {
      const k = 0.0022 * this.sensitivity
      this.walkYaw -= dx * k
      this.walkPitch = THREE.MathUtils.clamp(this.walkPitch - dy * k * (this.invertY ? -1 : 1), -1.45, 1.2)
    } else {
      const k = 0.004 * this.sensitivity
      this.benchYaw = THREE.MathUtils.clamp(this.benchYaw - dx * k, -0.9, 0.9)
      this.benchPitch = THREE.MathUtils.clamp(this.benchPitch + dy * k * (this.invertY ? -1 : 1), 0.55, 1.45)
    }
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault()
    if (this.onWheelOverride?.(e)) return
    if (this.mode === 'bench' && this.blendT >= 1) {
      // Zoom toward the point under the cursor, like a map.
      const before = this.deskHit(e.clientX, e.clientY)
      this.benchZoom = THREE.MathUtils.clamp(this.benchZoom * Math.exp(e.deltaY * 0.0012), 0.38, 3.2)
      this.applyPose(this.benchPose(), 1)
      const after = before ? this.deskHit(e.clientX, e.clientY) : null
      if (before && after) {
        this.benchPan.x += before.x - after.x
        this.benchPan.z += before.z - after.z
        this.clampPan()
        this.applyPose(this.benchPose(), 1)
      }
    }
  }

  private walkPose(): { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number } {
    return {
      pos: this.walkPos.clone(),
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(this.walkPitch, this.walkYaw, 0, 'YXZ')),
      fov: this.walkFov,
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
    const centre = this.benchTarget.clone().add(this.benchPan)
    const pos = centre.clone().add(offset)
    const m = new THREE.Matrix4().lookAt(pos, centre, new THREE.Vector3(0, 1, 0))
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
    else this.updateBenchPan(dt)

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
    this.stride += this.velocity.length() * dt
    if (this.stride > 0.68) {
      this.stride = 0
      this.onStep?.()
    }
    this.walkPos.x = THREE.MathUtils.clamp(this.walkPos.x, this.bounds.minX, this.bounds.maxX)
    this.walkPos.z = THREE.MathUtils.clamp(this.walkPos.z, this.bounds.minZ, this.bounds.maxZ)
  }

  /** WASD / arrows slide the bench view across the desk. */
  private updateBenchPan(dt: number): void {
    const wish = new THREE.Vector3()
    if (!this.grab) {
      const forward = new THREE.Vector3(-Math.sin(this.benchYaw), 0, -Math.cos(this.benchYaw))
      const right = new THREE.Vector3(Math.cos(this.benchYaw), 0, -Math.sin(this.benchYaw))
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) wish.add(forward)
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) wish.sub(forward)
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) wish.add(right)
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) wish.sub(right)
    }
    if (wish.lengthSq() > 0) {
      const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2 : 1
      // Speed scales with zoom so it feels the same close up and far out.
      wish.normalize().multiplyScalar(0.45 * this.benchZoom * fast)
      this.panVel.lerp(wish, 1 - Math.exp(-14 * dt))
    } else {
      this.panVel.multiplyScalar(Math.exp(-12 * dt))
      if (this.panVel.lengthSq() < 1e-8) return
    }
    this.benchPan.addScaledVector(this.panVel, dt)
    this.clampPan()
  }

  /** Where the player is looking in walk mode (for "look at the desk" prompts). */
  walkForward(): THREE.Vector3 {
    return new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion)
  }
}

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}



export function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
}
