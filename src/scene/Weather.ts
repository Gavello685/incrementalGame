import * as THREE from 'three'
import { ROOM, SASH_Z, WINDOWS, windowPanes } from './Shop.ts'
import { STREET_FOG } from './Street.ts'

export type WeatherKind = 'sunny' | 'rainy'

export interface WeatherLights {
  hemi: THREE.HemisphereLight
  sun: THREE.DirectionalLight
  fill: THREE.PointLight
  lamp: THREE.SpotLight
}

interface Look {
  background: THREE.Color
  fogNear: number
  fogFar: number
  street: THREE.Color
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemi: number
  sunColor: THREE.Color
  sun: number
  fill: number
  lamp: number
  exposure: number
}

const SUNNY: Look = {
  background: new THREE.Color(STREET_FOG.color),
  fogNear: STREET_FOG.near,
  fogFar: STREET_FOG.far,
  street: new THREE.Color(0xffffff),
  hemiSky: new THREE.Color(0xfff3e2),
  hemiGround: new THREE.Color(0x6b5440),
  hemi: 1.15,
  sunColor: new THREE.Color(0xffe6c4),
  sun: 3.2,
  fill: 4.2,
  lamp: 2.4,
  exposure: 1.0,
}

const RAINY: Look = {
  background: new THREE.Color(0x9ea7ae),
  fogNear: 4,
  fogFar: 34,
  street: new THREE.Color(0.5, 0.54, 0.6),
  hemiSky: new THREE.Color(0xdde6ee),
  hemiGround: new THREE.Color(0x4d4741),
  hemi: 0.95,
  sunColor: new THREE.Color(0xcad6e4),
  sun: 0.45,
  fill: 4.9,
  lamp: 2.8,
  exposure: 0.97,
}

const SKY_RAIN_HORIZON = new THREE.Color(0xc2c9cf)
const SKY_RAIN_ZENITH = new THREE.Color(0x8e98a1)

/**
 * Sunny or rainy outside. Rain greys the sky and the street, thickens the
 * fog, takes the sun patches off the floor and lets the lamps carry the
 * room; streaks fall past the windows and drops run down the glass.
 * Changes blend over a couple of seconds.
 */
export class Weather {
  kind: WeatherKind = 'sunny'
  /** 0 = sunny, 1 = rainy; eased toward the target. */
  private w = 0
  private target = 0
  private scene: THREE.Scene
  private renderer: THREE.WebGLRenderer
  private lights: WeatherLights
  private streetMats: THREE.MeshBasicMaterial[] = []
  private sky: THREE.Mesh | null = null
  private skySunny: Float32Array | null = null
  private skyRainy: Float32Array | null = null
  private rain: THREE.LineSegments
  private rainMat: THREE.ShaderMaterial
  private glassMat: THREE.ShaderMaterial
  private glass: THREE.Mesh[] = []
  private time = 0
  private look: Look = { ...SUNNY, background: SUNNY.background.clone(), street: SUNNY.street.clone(), hemiSky: SUNNY.hemiSky.clone(), hemiGround: SUNNY.hemiGround.clone(), sunColor: SUNNY.sunColor.clone() }

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, lights: WeatherLights, street: THREE.Object3D | null) {
    this.scene = scene
    this.renderer = renderer
    this.lights = lights
    if (street) {
      const seen = new Set<THREE.Material>()
      street.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined
        if (!m || seen.has(m)) return
        seen.add(m)
        if (o.name === 'sky') return
        const bm = m as THREE.MeshBasicMaterial
        if (bm.isMeshBasicMaterial) this.streetMats.push(bm)
      })
      const sky = street.getObjectByName('sky') as THREE.Mesh | undefined
      if (sky) {
        this.sky = sky
        const col = sky.geometry.attributes.color as THREE.BufferAttribute
        this.skySunny = Float32Array.from(col.array as Float32Array)
        const pos = sky.geometry.attributes.position
        const r = new Float32Array(col.array.length)
        const c = new THREE.Color()
        const radius = sky.geometry.boundingSphere?.radius ?? 140
        for (let i = 0; i < pos.count; i++) {
          const t = Math.max(0, pos.getY(i) / radius)
          c.copy(SKY_RAIN_HORIZON).lerp(SKY_RAIN_ZENITH, Math.pow(t, 0.7))
          r.set([c.r, c.g, c.b], i * 3)
        }
        this.skyRainy = r
      }
    }

    this.rainMat = rainMaterial()
    this.rain = buildRain(this.rainMat)
    // Belongs to the street, so it is skipped whenever the street is.
    ;(street ?? scene).add(this.rain)

    this.glassMat = glassMaterial()
    // One quad per pane, just outside the sash, so the frame and bars stand
    // in front of the water the way they would on a real window.
    const z = ROOM.z1 + SASH_Z + 0.037
    for (const [wa, wb] of WINDOWS) {
      const m = new THREE.Mesh(paneGeometry(windowPanes(wa, wb), z), this.glassMat)
      m.userData.dynamic = true
      m.userData.noAO = true
      m.renderOrder = 2
      m.visible = false
      scene.add(m)
      this.glass.push(m)
    }
    this.apply()
  }

  set(kind: WeatherKind, immediate = false): void {
    this.kind = kind
    this.target = kind === 'rainy' ? 1 : 0
    if (immediate) {
      this.w = this.target
      this.apply()
    }
  }

  /** Whether a change is still blending (the caller may redraw shadows). */
  get changing(): boolean {
    return Math.abs(this.w - this.target) > 1e-3
  }

  update(dt: number): void {
    this.time += dt
    if (this.changing) {
      const step = dt / 2.2
      this.w = this.w < this.target ? Math.min(this.target, this.w + step) : Math.max(this.target, this.w - step)
      this.apply()
    }
    if (this.w > 0.001) {
      this.rainMat.uniforms.uTime.value = this.time
      this.glassMat.uniforms.uTime.value = this.time
    }
  }

  private apply(): void {
    const k = this.w * this.w * (3 - 2 * this.w)
    const L = this.look
    L.background.copy(SUNNY.background).lerp(RAINY.background, k)
    L.street.copy(SUNNY.street).lerp(RAINY.street, k)
    L.hemiSky.copy(SUNNY.hemiSky).lerp(RAINY.hemiSky, k)
    L.hemiGround.copy(SUNNY.hemiGround).lerp(RAINY.hemiGround, k)
    L.sunColor.copy(SUNNY.sunColor).lerp(RAINY.sunColor, k)
    const lerp = (a: number, b: number) => a + (b - a) * k

    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(L.background)
    const fog = this.scene.fog as THREE.Fog | null
    if (fog) {
      fog.color.copy(L.background)
      fog.near = lerp(SUNNY.fogNear, RAINY.fogNear)
      fog.far = lerp(SUNNY.fogFar, RAINY.fogFar)
    }
    for (const m of this.streetMats) m.color.copy(L.street)
    if (this.sky && this.skySunny && this.skyRainy) {
      const col = this.sky.geometry.attributes.color as THREE.BufferAttribute
      const arr = col.array as Float32Array
      for (let i = 0; i < arr.length; i++) arr[i] = this.skySunny[i] + (this.skyRainy[i] - this.skySunny[i]) * k
      col.needsUpdate = true
    }
    const { hemi, sun, fill, lamp } = this.lights
    hemi.color.copy(L.hemiSky)
    hemi.groundColor.copy(L.hemiGround)
    hemi.intensity = lerp(SUNNY.hemi, RAINY.hemi)
    sun.color.copy(L.sunColor)
    sun.intensity = lerp(SUNNY.sun, RAINY.sun)
    fill.intensity = lerp(SUNNY.fill, RAINY.fill)
    lamp.intensity = lerp(SUNNY.lamp, RAINY.lamp)
    this.renderer.toneMappingExposure = lerp(SUNNY.exposure, RAINY.exposure)

    this.rain.visible = k > 0.01
    this.rainMat.uniforms.uAmount.value = k
    for (const g of this.glass) g.visible = k > 0.01
    this.glassMat.uniforms.uAmount.value = k
  }
}

// ── Rain streaks outside ───────────────────────────────────────

const RAIN_COUNT = 2600
const RAIN_BOX = { x0: -16, x1: 16, y0: -0.3, y1: 7.5, z0: ROOM.z1 + 0.35, z1: ROOM.z1 + 15 }

function buildRain(mat: THREE.ShaderMaterial): THREE.LineSegments {
  const pos = new Float32Array(RAIN_COUNT * 2 * 3)
  const end = new Float32Array(RAIN_COUNT * 2)
  const seed = new Float32Array(RAIN_COUNT * 2)
  for (let i = 0; i < RAIN_COUNT; i++) {
    // More drops close to the window, where they're big enough to see.
    const zt = Math.pow(Math.random(), 1.6)
    const x = RAIN_BOX.x0 + Math.random() * (RAIN_BOX.x1 - RAIN_BOX.x0)
    const y = RAIN_BOX.y0 + Math.random() * (RAIN_BOX.y1 - RAIN_BOX.y0)
    const z = RAIN_BOX.z0 + zt * (RAIN_BOX.z1 - RAIN_BOX.z0)
    const s = Math.random()
    for (let j = 0; j < 2; j++) {
      pos.set([x, y, z], (i * 2 + j) * 3)
      end[i * 2 + j] = j
      seed[i * 2 + j] = s
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1))
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3.5, (RAIN_BOX.z0 + RAIN_BOX.z1) / 2), 22)
  const lines = new THREE.LineSegments(g, mat)
  lines.name = 'rain'
  lines.frustumCulled = true
  lines.userData.noAO = true
  return lines
}

function rainMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uAmount: { value: 0 },
      uY0: { value: RAIN_BOX.y0 },
      uH: { value: RAIN_BOX.y1 - RAIN_BOX.y0 },
    },
    vertexShader: /* glsl */ `
      attribute float aEnd;
      attribute float aSeed;
      uniform float uTime;
      uniform float uY0;
      uniform float uH;
      varying float vFade;
      void main() {
        vec3 p = position;
        float speed = 7.5 + aSeed * 3.0;
        float y = uY0 + mod(p.y - uY0 - uTime * speed, uH);
        // Streak length follows speed; a light wind slants the fall.
        float len = 0.65 + aSeed * 0.35;
        p.y = y + aEnd * len;
        p.x += aEnd * len * 0.12 + sin(uTime * 0.4 + aSeed * 6.0) * 0.05;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vFade = (1.0 - aEnd * 0.6) * smoothstep(30.0, 3.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAmount;
      varying float vFade;
      void main() {
        gl_FragColor = vec4(0.8, 0.85, 0.9, 0.28 * vFade * uAmount);
      }
    `,
  })
}

// ── Drops on the window glass ─────────────────────────────────

/** Pane quads; each corner carries its pane's local position in metres and a seed. */
function paneGeometry(panes: Array<[number, number, number, number]>, z: number): THREE.BufferGeometry {
  const pos: number[] = []
  const local: number[] = []
  const pane: number[] = []
  const index: number[] = []
  panes.forEach(([x0, y0, x1, y1], i) => {
    const w = x1 - x0
    const h = y1 - y0
    const base = pos.length / 3
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      pos.push(x0 + u * w, y0 + v * h, z)
      local.push(u * w, v * h)
      pane.push(w, h, i * 7.31 + x0 * 3.7)
    }
    // Wound to face the room.
    index.push(base, base + 2, base + 1, base, base + 3, base + 2)
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aLocal', new THREE.Float32BufferAttribute(local, 2))
  g.setAttribute('aPane', new THREE.Float32BufferAttribute(pane, 3))
  g.setIndex(index)
  return g
}

function glassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uAmount: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec2 aLocal;
      attribute vec3 aPane;
      varying vec2 vL;
      varying vec3 vPane;
      void main() {
        vL = aLocal;
        vPane = aPane;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uAmount;
      varying vec2 vL;
      varying vec3 vPane;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

      // Beads clinging to the glass, appearing and fading on their own clocks.
      // Returns body (x) and highlight (y).
      vec2 beads(vec2 p, float scale, float seed) {
        vec2 g = p * scale;
        vec2 id = floor(g) + seed;
        vec2 f = fract(g) - 0.5;
        float h = hash(id);
        vec2 o = (vec2(hash(id + 1.7), hash(id + 4.3)) - 0.5) * 0.5;
        float life = fract(uTime * (0.04 + h * 0.06) + h * 7.0);
        float r = (0.07 + 0.07 * hash(id + 9.1)) * smoothstep(0.0, 0.15, life) * smoothstep(1.0, 0.8, life);
        vec2 q = (f - o) * vec2(1.0, 0.85);
        float body = smoothstep(r, r * 0.7, length(q)) * step(0.5, h);
        float hl = smoothstep(r * 0.4, 0.0, length(q - vec2(-0.3, 0.35) * r)) * body;
        return vec2(body, hl);
      }

      // Runners: now and then a drop lets go at the top of a lane, slides to
      // the bottom of its pane and leaves a wet trail that dries behind it.
      vec2 runners(vec2 p, vec2 size, float seed) {
        const float LANE = 0.07;
        float lanes = max(1.0, floor(size.x / LANE));
        float li = clamp(floor(p.x / size.x * lanes), 0.0, lanes - 1.0);
        float cx = (li + 0.5) / lanes * size.x;
        float h = hash(vec2(li, seed));
        float period = 5.0 + h * 7.0;
        float t = uTime / period + h * 13.0;
        float k = floor(t);
        float u = fract(t);
        vec2 kid = vec2(li + k * 17.0, seed);
        float on = step(0.45, hash(kid));
        // Wander a little across the lane, and slide faster as it goes.
        float x0 = cx + (hash(kid + 3.1) - 0.5) * LANE * 0.5;
        float wob = sin(p.y * 38.0 + hash(kid + 5.2) * 6.3) * 0.003;
        float start = size.y * (0.75 + 0.25 * hash(kid + 7.7));
        float yDrop = start - (start + 0.03) * smoothstep(0.0, 0.7, u) * smoothstep(0.0, 0.7, u);
        vec2 q = vec2(p.x - x0 - wob, p.y - yDrop);
        float drop = smoothstep(1.0, 0.7, length(q / vec2(0.007, 0.0095)));
        float hl = smoothstep(0.0035, 0.0, length(q - vec2(-0.002, 0.003))) * drop;
        float inTrail = step(yDrop, p.y) * step(p.y, start);
        float trail = smoothstep(0.0028, 0.0008, abs(q.x)) * inTrail * (1.0 - u) * 0.6;
        return vec2(max(drop, trail) * on, hl * on);
      }

      void main() {
        vec2 a = beads(vL, 30.0, vPane.z);
        vec2 b = beads(vL + 3.1, 19.0, vPane.z + 2.0);
        vec2 c = runners(vL, vPane.xy, vPane.z);
        float body = clamp(a.x + b.x + c.x, 0.0, 1.0);
        float hl = clamp(a.y + b.y + c.y, 0.0, 1.0);
        // Water bends the darker street below into each drop; a speck of sky
        // light sits at the top. The pane itself carries a faint grey film.
        vec3 col = mix(vec3(0.32, 0.36, 0.4), vec3(0.95, 0.97, 1.0), hl);
        float alpha = (0.05 + body * 0.32 + hl * 0.5) * uAmount;
        gl_FragColor = vec4(mix(vec3(0.8, 0.84, 0.88), col, clamp(body + hl, 0.0, 1.0)), alpha);
      }
    `,
  })
}
