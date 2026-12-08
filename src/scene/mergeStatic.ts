import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * Merge every static mesh under `root` that shares a look into one mesh, so
 * hundreds of little boxes become a few dozen draw calls.
 *
 * Meshes are grouped by an equivalent-material key (so two separately
 * created materials with the same settings still merge) and by their shadow
 * flags. Plain untextured materials are grouped without their colour, which
 * is baked into vertex colours instead: a shelf of books in ten colours
 * becomes one draw call, not ten. Left alone: anything under an object with `userData.dynamic`,
 * instanced or skinned meshes, multi-material meshes, invisible objects and
 * transparent materials (they need sorting per object) unless
 * `opts.transparent` says they lie flat enough not to care.
 *
 * Returns the number of meshes removed.
 */
export function mergeStatic(root: THREE.Object3D, opts: { transparent?: boolean } = {}): number {
  root.updateMatrixWorld(true)
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert()
  const groups = new Map<string, { mat: THREE.Material; cast: boolean; receive: boolean; tint: boolean; meshes: THREE.Mesh[] }>()

  const center = new THREE.Vector3()
  const visit = (o: THREE.Object3D) => {
    if (o.userData.dynamic || !o.visible) return
    const m = o as THREE.Mesh
    if (m.isMesh && mergeable(m, !!opts.transparent)) {
      const mat = m.material as THREE.Material
      const tint = tintable(mat)
      // Colour-merged groups also split by area of the room (CELL m), so a
      // merged mesh stays small enough to be culled when out of view.
      let cell = ''
      if (tint) {
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere()
        center.copy(m.geometry.boundingSphere!.center).applyMatrix4(m.matrixWorld)
        cell = `${Math.floor(center.x / CELL)},${Math.floor(center.z / CELL)}`
      }
      const key = `${tint ? tintKey(mat) : materialKey(mat)}|${cell}|${m.castShadow}|${m.receiveShadow}|${m.renderOrder}`
      let g = groups.get(key)
      if (!g) groups.set(key, (g = { mat, cast: m.castShadow, receive: m.receiveShadow, tint, meshes: [] }))
      g.meshes.push(m)
    }
    for (const c of o.children) visit(c)
  }
  visit(root)

  let removed = 0
  const tmp = new THREE.Matrix4()
  for (const g of groups.values()) {
    if (g.meshes.length < 2) continue
    const geoms = g.meshes.map((m) => {
      let geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()
      tmp.multiplyMatrices(toRoot, m.matrixWorld)
      geo.applyMatrix4(tmp)
      // A mirrored transform turns triangles inside out; swap their winding back.
      if (tmp.determinant() < 0) flipWinding(geo)
      if (g.tint) {
        // Material colours are linear, as vertex colours are read.
        const c = (m.material as THREE.MeshStandardMaterial).color
        const n = geo.attributes.position.count
        const col = new Float32Array(n * 3)
        for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3)
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
      }
      geo = keepAttributes(geo, g.tint || !!(g.mat as THREE.MeshBasicMaterial).vertexColors)
      return geo
    })
    const merged = mergeGeometries(geoms)
    for (const geo of geoms) geo.dispose()
    if (!merged) continue
    merged.computeBoundingSphere()
    let mat = g.mat
    if (g.tint) {
      const t = g.mat.clone() as THREE.MeshStandardMaterial
      t.color.setRGB(1, 1, 1)
      t.vertexColors = true
      t.roughness = Math.round(t.roughness * 20) / 20
      mat = t
    }
    const mesh = new THREE.Mesh(merged, mat)
    mesh.castShadow = g.cast
    mesh.receiveShadow = g.receive
    mesh.name = 'merged'
    mesh.matrixAutoUpdate = false
    root.add(mesh)
    for (const m of g.meshes) {
      m.removeFromParent()
      removed++
    }
  }
  // Drop groups emptied by the merge.
  const prune = (o: THREE.Object3D) => {
    for (const c of [...o.children]) prune(c)
    if (o !== root && !(o as THREE.Mesh).isMesh && o.type === 'Group' && o.children.length === 0 && !o.userData.dynamic) o.removeFromParent()
  }
  prune(root)
  return removed
}

const CELL = 2.5

function mergeable(m: THREE.Mesh, transparent: boolean): boolean {
  if ((m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return false
  if (Array.isArray(m.material)) return false
  const mat = m.material as THREE.Material
  if (mat.transparent && !transparent) return false
  const geo = m.geometry
  if ((mat as THREE.MeshBasicMaterial).vertexColors && !geo.attributes.color) return false
  return !!geo.attributes.position && !!geo.attributes.normal && Object.keys(geo.morphAttributes).length === 0
}

/** Untextured, opaque standard/basic materials: their colour can move into the vertices. */
function tintable(mat: THREE.Material): boolean {
  const m = mat as THREE.MeshStandardMaterial
  if (!(m.type === 'MeshStandardMaterial' || m.type === 'MeshBasicMaterial')) return false
  if (m.map || m.vertexColors || m.transparent || m.alphaTest > 0 || m.normalMap || m.roughnessMap || m.emissiveMap || m.alphaMap) return false
  return true
}

/** The material key without its colour, roughness rounded to 0.05. */
function tintKey(mat: THREE.Material): string {
  const m = mat as THREE.MeshStandardMaterial
  return [
    'tint',
    m.type,
    m.roughness !== undefined ? Math.round(m.roughness * 20) / 20 : '-',
    m.metalness ?? '-',
    m.emissive ? m.emissive.getHexString() : '-',
    m.emissiveIntensity ?? '-',
    m.envMapIntensity ?? '-',
    m.envMap?.uuid ?? '-',
    m.side,
    m.flatShading ?? '-',
    m.toneMapped,
    m.fog,
  ].join(',')
}

function materialKey(mat: THREE.Material): string {
  const m = mat as THREE.MeshStandardMaterial & THREE.MeshPhysicalMaterial & THREE.MeshBasicMaterial
  const hex = (c?: THREE.Color) => (c ? c.getHexString() : '-')
  return [
    m.type,
    hex(m.color),
    m.roughness ?? '-',
    m.metalness ?? '-',
    m.map?.uuid ?? '-',
    hex(m.emissive),
    m.emissiveIntensity ?? '-',
    m.envMapIntensity ?? '-',
    m.side,
    m.alphaTest,
    m.vertexColors,
    m.flatShading ?? '-',
    m.toneMapped,
    m.fog ?? '-',
    m.normalMap?.uuid ?? '-',
    m.clearcoat ?? '-',
  ].join(',')
}

function flipWinding(geo: THREE.BufferGeometry): void {
  for (const name of Object.keys(geo.attributes)) {
    const a = geo.attributes[name] as THREE.BufferAttribute
    const n = a.itemSize
    const arr = a.array as Float32Array
    for (let t = 0; t < a.count; t += 3) {
      for (let k = 0; k < n; k++) {
        const i1 = (t + 1) * n + k
        const i2 = (t + 2) * n + k
        const s = arr[i1]
        arr[i1] = arr[i2]
        arr[i2] = s
      }
    }
    a.needsUpdate = true
  }
}

/** Position, normal, uv (zeros if missing) and vertex colours if used; no groups. */
function keepAttributes(geo: THREE.BufferGeometry, colors: boolean): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry()
  if (colors) out.setAttribute('color', geo.attributes.color)
  out.setAttribute('position', geo.attributes.position)
  out.setAttribute('normal', geo.attributes.normal)
  out.setAttribute('uv', geo.attributes.uv ?? new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2))
  return out
}
