import * as THREE from 'three'
import { ALL_COMPONENTS, COMPONENT_CATALOG, type ComponentId } from '../game/Components.ts'
import { cachedGeo, cachedMat, cachedTex, createBinPartMesh } from './PartMeshes.ts'

function labelMaterial(text: string): THREE.Material {
  return cachedMat(`bin-label-${text}`, () => {
    const tex = cachedTex(`bin-label-${text}`, () => {
      const c = document.createElement('canvas')
      c.width = 128
      c.height = 48
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#fff8ee'
      ctx.fillRect(0, 0, 128, 48)
      ctx.fillStyle = '#243447'
      ctx.font = 'bold 24px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(text, 64, 33)
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace
      return t
    })
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 })
  })
}

/** Clear parts organizer, one bin per part variant; locked bins have a frosted lid. */
export function createOrganizer(unlocked: ComponentId[]): THREE.Group {
  const root = new THREE.Group()
  root.name = 'organizer'

  const cols = 5
  const rows = Math.ceil(ALL_COMPONENTS.length / cols)
  const binW = 0.048
  const gap = 0.006
  const trayW = cols * (binW + gap) + gap
  const trayD = rows * (binW + gap) + gap
  const tray = new THREE.Mesh(
    cachedGeo(`org-tray-${cols}x${rows}`, () => new THREE.BoxGeometry(trayW, 0.018, trayD)),
    cachedMat('org-tray', () =>
      new THREE.MeshPhysicalMaterial({ color: 0xdfe7ef, roughness: 0.3, transparent: true, opacity: 0.92 }),
    ),
  )
  tray.position.y = 0.009
  tray.castShadow = true
  tray.receiveShadow = true
  root.add(tray)

  const startX = -((cols - 1) * (binW + gap)) / 2
  const startZ = -((rows - 1) * (binW + gap)) / 2
  const wellOpen = cachedMat('org-well', () => new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.55 }))
  const wellLocked = cachedMat('org-well-locked', () => new THREE.MeshStandardMaterial({ color: 0xcfd6df, roughness: 0.6 }))
  const lidMat = cachedMat('org-lid', () =>
    new THREE.MeshStandardMaterial({ color: 0x9aa7b5, transparent: true, opacity: 0.6, roughness: 0.3 }),
  )

  ALL_COMPONENTS.forEach((id, i) => {
    const col = i % cols
    const row = Math.floor(i / cols)
    const x = startX + col * (binW + gap)
    const z = startZ + row * (binW + gap)
    const open = unlocked.includes(id)
    const def = COMPONENT_CATALOG[id]

    const well = new THREE.Mesh(cachedGeo('org-bin2', () => new THREE.BoxGeometry(binW, 0.02, binW)), open ? wellOpen : wellLocked)
    well.position.set(x, 0.019, z)
    well.castShadow = true
    root.add(well)

    const label = new THREE.Mesh(cachedGeo('org-label2', () => new THREE.PlaneGeometry(0.04, 0.013)), labelMaterial(def.short))
    label.position.set(x, 0.03, z + binW / 2 - 0.003)
    label.rotation.x = -0.4
    root.add(label)

    if (!open) {
      const lid = new THREE.Mesh(cachedGeo('org-lid2', () => new THREE.BoxGeometry(binW * 0.94, 0.003, binW * 0.94)), lidMat)
      lid.position.set(x, 0.03, z)
      root.add(lid)
      return
    }

    const big = def.family === 'battery' || def.family === 'mcu'
    const count = big ? 1 : def.family === 'resistor' || def.family === 'led' ? 3 : 2
    const scale = id === 'bat_aaa3' || id === 'bat_9v' ? 0.55 : big ? 0.8 : 0.9
    for (let n = 0; n < count; n++) {
      const part = createBinPartMesh(id)
      part.scale.setScalar(scale)
      part.position.set(x + (n - (count - 1) / 2) * 0.012, 0.029, z + (n % 2) * 0.01 - 0.005)
      part.rotation.y = big ? 0.2 : n * 0.6 + i * 0.3
      root.add(part)
    }
  })

  return root
}
