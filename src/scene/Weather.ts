import * as THREE from 'three'
import { ROOM, WINDOWS, WIN_Y0, WIN_Y1 } from './Shop.ts'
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
    const z = ROOM.z1 + 0.14 * 0.55 - 0.006
    for (const [wa, wb] of WINDOWS) {
      const ww = wb - wa
      const wh = WIN_Y1 - WIN_Y0
      const m = new THREE.Mesh(new THREE.PlaneGeometry(ww - 0.06, wh - 0.04), this.glassMat)
      m.position.set((wa + wb) / 2, (WIN_Y0 + WIN_Y1) / 2, z)
      m.rotation.y = Math.PI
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

function glassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 }, uAmount: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vP = wp.xy;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uAmount;
      varying vec2 vP;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

      // Beads clinging to the glass, appearing and fading on their own clocks.
      // Returns body (x) and highlight (y).
      vec2 beads(vec2 p, float scale) {
        vec2 g = p * scale;
        vec2 id = floor(g);
        vec2 f = fract(g) - 0.5;
        float h = hash(id);
        vec2 o = (vec2(hash(id + 1.7), hash(id + 4.3)) - 0.5) * 0.6;
        float life = fract(uTime * (0.04 + h * 0.06) + h * 7.0);
        float r = (0.07 + 0.07 * hash(id + 9.1)) * smoothstep(0.0, 0.15, life) * smoothstep(1.0, 0.8, life);
        vec2 q = (f - o) * vec2(1.0, 0.85);
        float d = length(q);
        float body = smoothstep(r, r * 0.7, d) * step(0.5, h);
        float hl = smoothstep(r * 0.4, 0.0, length(q - vec2(-0.3, 0.35) * r)) * body;
        return vec2(body, hl);
      }

      // Runners: a drop sliding down its lane, leaving a thin wet trail.
      vec2 runners(vec2 p, float scale) {
        vec2 g = vec2(p.x * scale, p.y * scale * 0.25);
        vec2 id = vec2(floor(g.x), 0.0);
        float h = hash(id);
        float lane = fract(g.x) - 0.5 - (hash(id + 2.0) - 0.5) * 0.5;
        float fall = fract(-uTime * (0.06 + h * 0.1) + h * 9.0);
        float y = fract(g.y);
        float wob = lane + sin(g.y * 6.0 + h * 10.0) * 0.05;
        vec2 q = vec2(wob, (y - fall) * 3.0);
        float drop = smoothstep(0.12, 0.08, length(q));
        float hl = smoothstep(0.05, 0.0, length(q - vec2(-0.035, 0.04))) * drop;
        float trail = smoothstep(0.03, 0.0, abs(wob)) * step(fall, y) * smoothstep(0.5, 0.0, y - fall) * 0.45;
        float on = step(0.62, h);
        return vec2(max(drop, trail) * on, hl * on);
      }

      void main() {
        vec2 a = beads(vP, 30.0);
        vec2 b = beads(vP + 3.1, 19.0);
        vec2 c = runners(vP, 8.0);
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
