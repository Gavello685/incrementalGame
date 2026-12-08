import * as THREE from 'three'

export interface FpsBounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/**
 * Desktop-friendly FPS controls for a workshop room.
 * - Hold right mouse (or V for pointer lock) to look
 * - WASD to walk, Shift to sprint, H to reset
 * - Optional lean-in focus pose when a test board is on the mat
 */
export class FpsControls {
  readonly object: THREE.Object3D
  readonly camera: THREE.PerspectiveCamera

  private pitchObject = new THREE.Object3D()
  private yawObject = new THREE.Object3D()
  private keys = new Set<string>()
  private lookActive = false
  private pointerLocked = false
  private enabled = true
  private bounds: FpsBounds
  private eyeHeight = 1.55
  private velocity = new THREE.Vector3()
  private readonly speed = 1.4
  private readonly sprintMul = 1.8
  private readonly sensitivity = 0.0022
  private dom: HTMLElement

  private homePos = new THREE.Vector3()
  private homeYaw = 0
  private homePitch = -0.72
  private focusPos = new THREE.Vector3()
  private focusYaw = 0
  private focusPitch = -1.15
  private preferFocus = false
  private userMoved = false

  constructor(
    camera: THREE.PerspectiveCamera,
    dom: HTMLElement,
    start: THREE.Vector3,
    bounds: FpsBounds,
  ) {
    this.camera = camera
    this.dom = dom
    this.bounds = bounds

    this.homePos.copy(start)
    this.focusPos.copy(start)

    this.yawObject.position.copy(start)
    this.yawObject.position.y = this.eyeHeight
    this.pitchObject.add(camera)
    this.yawObject.add(this.pitchObject)
    this.object = this.yawObject

    this.pitchObject.rotation.x = this.homePitch
    this.yawObject.rotation.y = this.homeYaw

    camera.position.set(0, 0, 0)
    camera.rotation.set(0, 0, 0)

    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    dom.addEventListener('contextmenu', (e) => e.preventDefault())
    dom.addEventListener('pointerdown', this.onPointerDown)
    window.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('pointermove', this.onPointerMove)
    document.addEventListener('pointerlockchange', this.onLockChange)
  }

  setHomePose(pos: THREE.Vector3, yaw: number, pitch: number): void {
    this.homePos.copy(pos)
    this.homeYaw = yaw
    this.homePitch = pitch
    this.resetView()
  }

  setFocusPose(pos: THREE.Vector3, yaw: number, pitch: number): void {
    this.focusPos.copy(pos)
    this.focusYaw = yaw
    this.focusPitch = pitch
  }

  useFocusPose(on: boolean): void {
    this.preferFocus = on
    this.userMoved = false
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return
    this.keys.add(e.code)
    if (e.code === 'KeyV') this.togglePointerLock()
    if (e.code === 'KeyH' || e.code === 'Home') this.resetView()
    if (e.code === 'Escape' && this.pointerLocked) {
      document.exitPointerLock()
    }
  }

  resetView(): void {
    const pos = this.preferFocus ? this.focusPos : this.homePos
    const yaw = this.preferFocus ? this.focusYaw : this.homeYaw
    const pitch = this.preferFocus ? this.focusPitch : this.homePitch
    this.yawObject.position.copy(pos)
    this.yawObject.position.y = pos.y
    this.eyeHeight = pos.y
    this.yawObject.rotation.y = yaw
    this.pitchObject.rotation.x = pitch
    this.velocity.set(0, 0, 0)
    this.userMoved = false
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code)
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return
    if (e.button === 2) {
      this.lookActive = true
      this.dom.setPointerCapture(e.pointerId)
    }
  }

  private onPointerUp = (e: PointerEvent): void => {
    if (e.button === 2) {
      this.lookActive = false
      try {
        this.dom.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return
    const looking = this.lookActive || this.pointerLocked
    if (!looking) return
    const dx = e.movementX || 0
    const dy = e.movementY || 0
    this.yawObject.rotation.y -= dx * this.sensitivity
    this.pitchObject.rotation.x -= dy * this.sensitivity
    const lim = Math.PI / 2 - 0.02
    this.pitchObject.rotation.x = Math.max(
      -lim,
      Math.min(lim, this.pitchObject.rotation.x),
    )
    this.userMoved = true
  }

  private onLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.dom
  }

  togglePointerLock(): void {
    if (this.pointerLocked) document.exitPointerLock()
    else void this.dom.requestPointerLock()
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    if (!on) {
      this.keys.clear()
      this.lookActive = false
    }
  }

  getWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return this.yawObject.getWorldPosition(out)
  }

  update(dt: number): void {
    if (!this.enabled) return

    // Soft auto lean-in / lean-out only while the player hasn't taken over
    if (!this.userMoved) {
      const target = this.preferFocus ? this.focusPos : this.homePos
      const yaw = this.preferFocus ? this.focusYaw : this.homeYaw
      const pitch = this.preferFocus ? this.focusPitch : this.homePitch
      this.yawObject.position.lerp(target, 1 - Math.exp(-4 * dt))
      this.eyeHeight = Math.max(1.05, this.yawObject.position.y)
      this.yawObject.position.y = this.eyeHeight
      this.yawObject.rotation.y = THREE.MathUtils.damp(
        this.yawObject.rotation.y,
        yaw,
        5,
        dt,
      )
      this.pitchObject.rotation.x = THREE.MathUtils.damp(
        this.pitchObject.rotation.x,
        pitch,
        5,
        dt,
      )
    }

    const forward = new THREE.Vector3()
    const right = new THREE.Vector3()
    this.yawObject.getWorldDirection(forward)
    forward.y = 0
    forward.normalize()
    right.crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize()

    const wish = new THREE.Vector3()
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) wish.add(forward)
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) wish.sub(forward)
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) wish.add(right)
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) wish.sub(right)

    if (wish.lengthSq() > 0) this.userMoved = true

    const sprint =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
        ? this.sprintMul
        : 1

    if (wish.lengthSq() > 0) {
      wish.normalize().multiplyScalar(this.speed * sprint)
      this.velocity.lerp(wish, 1 - Math.exp(-12 * dt))
    } else {
      this.velocity.multiplyScalar(Math.exp(-10 * dt))
    }

    this.yawObject.position.x += this.velocity.x * dt
    this.yawObject.position.z += this.velocity.z * dt
    // Keep current eye height (lean-in uses a lower head position)
    this.yawObject.position.y = this.eyeHeight

    this.yawObject.position.x = THREE.MathUtils.clamp(
      this.yawObject.position.x,
      this.bounds.minX,
      this.bounds.maxX,
    )
    this.yawObject.position.z = THREE.MathUtils.clamp(
      this.yawObject.position.z,
      this.bounds.minZ,
      this.bounds.maxZ,
    )
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('pointerup', this.onPointerUp)
    window.removeEventListener('pointermove', this.onPointerMove)
    document.removeEventListener('pointerlockchange', this.onLockChange)
  }
}
