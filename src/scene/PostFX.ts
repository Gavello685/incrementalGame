import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'

/**
 * Ambient occlusion keeps glass, sprites, glows and anything tagged
 * userData.noAO out of its depth/normal pre-pass.
 */
const baseAO = GTAOPass.prototype as unknown as { _overrideVisibility(): void; _restoreVisibility(): void }

class RoomAOPass extends GTAOPass {
  private hidden: THREE.Object3D[] = []

  _overrideVisibility(): void {
    baseAO._overrideVisibility.call(this)
    this.scene.traverse((o) => {
      if (!o.visible) return
      const m = (o as THREE.Mesh).material as THREE.Material | undefined
      const skip =
        o.userData.noAO ||
        (o as THREE.Sprite).isSprite ||
        (m && !Array.isArray(m) && (m.transparent || m.userData?.noAO))
      if (skip) {
        o.visible = false
        this.hidden.push(o)
      }
    })
  }

  _restoreVisibility(): void {
    baseAO._restoreVisibility.call(this)
    for (const o of this.hidden) o.visible = true
    this.hidden.length = 0
  }
}

/** Gentle vignette and a touch of warmth in the shadows. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    vignette: { value: 0.28 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float vignette;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      float v = smoothstep(0.85, 0.2, length(d * vec2(1.0, 0.82)));
      c.rgb *= mix(1.0 - vignette, 1.0, v);
      float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb += vec3(0.012, 0.006, -0.008) * (1.0 - smoothstep(0.0, 0.6, lum));
      gl_FragColor = c;
    }`,
}

export type Quality = 0 | 1 | 2

/**
 * Post-processing chain: render → ambient occlusion (walking only) →
 * bloom → grade → output (tone mapping + sRGB).
 *
 * Quality 2 = AO + bloom, 1 = bloom only, 0 = plain render. It steps down
 * on its own if frames get slow, and never steps back up.
 */
export class PostFX {
  private composer: EffectComposer
  private ao: RoomAOPass
  private bloom: UnrealBloomPass
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.Camera
  quality: Quality = 2
  private locked = false
  private slowFor = 0
  private avg = 1 / 60
  private warmup = 0

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer
    this.scene = scene
    this.camera = camera
    const size = renderer.getDrawingBufferSize(new THREE.Vector2())
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 })
    this.composer = new EffectComposer(renderer, target)
    this.composer.addPass(new RenderPass(scene, camera))
    this.ao = new RoomAOPass(scene, camera, size.x, size.y)
    this.ao.blendIntensity = 0.85
    this.ao.updateGtaoMaterial({ radius: 0.32, distanceExponent: 1.6, thickness: 1.2, scale: 1.1, samples: 12 })
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 })
    this.composer.addPass(this.ao)
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.3, 0.4, 1.2)
    this.composer.addPass(this.bloom)
    this.composer.addPass(new ShaderPass(GradeShader))
    this.composer.addPass(new OutputPass())
  }

  setSize(w: number, h: number): void {
    this.composer.setPixelRatio(this.renderer.getPixelRatio())
    this.composer.setSize(w, h)
  }

  /** Force a quality level (and stop adapting), e.g. for screenshots. */
  setQuality(q: Quality, lock = true): void {
    this.quality = q
    this.locked = lock
  }

  render(dt: number, walking: boolean): void {
    this.adapt(dt)
    if (this.quality === 0) {
      this.renderer.render(this.scene, this.camera)
      return
    }
    // AO is tuned for room-scale geometry; at the bench it would only smudge the board.
    this.ao.enabled = this.quality === 2 && walking
    this.composer.render(dt)
  }

  private adapt(dt: number): void {
    if (this.locked || this.quality === 0) return
    // Ignore the first second (shader compiles, texture uploads).
    this.warmup += dt
    if (this.warmup < 1.5) return
    this.avg = this.avg * 0.92 + Math.min(dt, 0.2) * 0.08
    if (this.avg > 1 / 38) this.slowFor += dt
    else this.slowFor = Math.max(0, this.slowFor - dt * 0.5)
    if (this.slowFor > 2.5) {
      this.quality = (this.quality - 1) as Quality
      this.slowFor = 0
      this.avg = 1 / 60
      this.warmup = 0
    }
  }
}
