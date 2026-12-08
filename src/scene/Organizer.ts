import * as THREE from 'three'
import {
  COMPONENT_CATALOG,
  type ComponentId,
} from '../game/Components.ts'
import { createBinPartMesh } from './PartMeshes.ts'

const BIN_ORDER: ComponentId[] = [
  'battery',
  'resistor',
  'led',
  'capacitor',
  'switch',
  'buzzer',
  'microcontroller',
]

function labelTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 48
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff8ee'
  ctx.fillRect(0, 0, 128, 48)
  ctx.fillStyle = '#243447'
  ctx.font = 'bold 22px Nunito, sans-serif'
  ctx.fillText(text, 10, 32)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** ~28×16cm parts organizer for the desk. */
export function createOrganizer(unlocked: ComponentId[]): THREE.Group {
  const root = new THREE.Group()
  root.name = 'organizer'

  const tray = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.018, 0.16),
    new THREE.MeshPhysicalMaterial({
      color: 0xdfe7ef,
      roughness: 0.3,
      metalness: 0.05,
      transparent: true,
      opacity: 0.92,
      transmission: 0.12,
    }),
  )
  tray.position.y = 0.009
  tray.castShadow = true
  tray.receiveShadow = true
  root.add(tray)

  const cols = 4
  const binW = 0.06
  const binD = 0.06
  const gap = 0.008
  const startX = -((cols - 1) * (binW + gap)) / 2
  const rowZ = [0.032, -0.032]

  BIN_ORDER.forEach((id, i) => {
    const col = i % cols
    const row = Math.floor(i / cols)
    if (row > 1) return
    const x = startX + col * (binW + gap)
    const z = rowZ[row]

    const well = new THREE.Mesh(
      new THREE.BoxGeometry(binW, 0.022, binD),
      new THREE.MeshStandardMaterial({
        color: unlocked.includes(id) ? 0xf4f7fb : 0xd5dbe3,
        roughness: 0.55,
      }),
    )
    well.position.set(x, 0.02, z)
    well.castShadow = true
    root.add(well)

    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.05, 0.016),
      new THREE.MeshStandardMaterial({
        map: labelTexture(COMPONENT_CATALOG[id].short),
        roughness: 0.7,
      }),
    )
    label.position.set(x, 0.032, z + binD / 2 - 0.004)
    label.rotation.x = -0.4
    root.add(label)

    if (!unlocked.includes(id)) {
      const lid = new THREE.Mesh(
        new THREE.BoxGeometry(binW * 0.92, 0.003, binD * 0.92),
        new THREE.MeshStandardMaterial({
          color: 0x9aa7b5,
          transparent: true,
          opacity: 0.5,
        }),
      )
      lid.position.set(x, 0.032, z)
      root.add(lid)
      return
    }

    const count = id === 'resistor' || id === 'led' ? 3 : 2
    for (let n = 0; n < count; n++) {
      const part = createBinPartMesh(id)
      part.position.set(
        x + (n - (count - 1) / 2) * 0.014,
        0.028,
        z + (n % 2) * 0.01 - 0.005,
      )
      part.rotation.y = n * 0.5 + i * 0.15
      part.rotation.z = 0.2
      root.add(part)
    }
  })

  return root
}
