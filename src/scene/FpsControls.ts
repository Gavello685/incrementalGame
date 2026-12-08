import * as THREE from 'three'

export interface FpsBounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/**
 * Desktop-friendly FPS controls for a workshop room.
 * - Hold right mouse (or toggle look with V / pointer lock) to look
 * - WASD to walk, Shift to sprint
 * - Eye height is standing; designed so you can later walk away from the desk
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
  private readonly speed = 3.2
  private readonly sprintMul = 1.7
  private readonly sensitivity = 0.0022

  private dom: HTMLElement

  constructor(
    camera: THREE.PerspectiveCamera,
    dom: HTMLElement,
    start: THREE.Vector3,
    bounds: FpsBounds,
  ) {
    this.camera = camera
    this.dom = dom
    this.bounds = bounds

    this.yawObject.position.copy(start)
    this.yawObject.position.y = this.eyeHeight
    this.pitchObject.add(camera)
    this.yawObject.add(this.pitchObject)
    this.object = this.yawObject

    // Start looking down at the desk from a standing overview
    this.pitchObject.rotation.x = -0.62
    this.yawObject.rotation.y = 0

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
    this.yawObject.position.set(0.15, this.eyeHeight, 3.55)
    this.yawObject.rotation.y = 0
    this.pitchObject.rotation.x = -0.62
    this.velocity.set(0, 0, 0)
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
    const lim = Math.PI / 2 - 0.05
    this.pitchObject.rotation.x = Math.max(
      -lim,
      Math.min(lim, this.pitchObject.rotation.x),
    )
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
