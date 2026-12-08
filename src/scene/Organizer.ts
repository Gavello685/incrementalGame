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
  c.width = 256
  c.height = 64
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff8ee'
  ctx.fillRect(0, 0, 256, 64)
  ctx.fillStyle = '#243447'
  ctx.font = 'bold 28px Nunito, sans-serif'
  ctx.fillText(text, 16, 42)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Clear plastic-ish component organizer sitting on the desk.
 * Bins show loose parts so the table reads as a real workbench.
 */
export function createOrganizer(unlocked: ComponentId[]): THREE.Group {
  const root = new THREE.Group()
  root.name = 'organizer'

  const tray = new THREE.Mesh(
    new THREE.BoxGeometry(2.55, 0.12, 1.15),
    new THREE.MeshPhysicalMaterial({
      color: 0xdfe7ef,
      roughness: 0.25,
      metalness: 0.05,
      transmission: 0.15,
      thickness: 0.2,
      transparent: true,
      opacity: 0.92,
    }),
  )
  tray.position.y = 0.06
  tray.castShadow = true
  tray.receiveShadow = true
  root.add(tray)

  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.04, 1.2),
    new THREE.MeshStandardMaterial({
      color: 0xb7c2ce,
      roughness: 0.4,
      metalness: 0.1,
    }),
  )
  rim.position.y = 0.13
  root.add(rim)

  const cols = 4
  const binW = 0.55
  const binD = 0.45
  const gap = 0.08
  const startX = -((cols - 1) * (binW + gap)) / 2
  const rowZ = [0.22, -0.22]

  BIN_ORDER.forEach((id, i) => {
    const col = i % cols
    const row = Math.floor(i / cols)
    if (row > 1) return
    const x = startX + col * (binW + gap)
    const z = rowZ[row]

    const well = new THREE.Mesh(
      new THREE.BoxGeometry(binW, 0.16, binD),
      new THREE.MeshStandardMaterial({
        color: unlocked.includes(id) ? 0xf4f7fb : 0xd5dbe3,
        roughness: 0.55,
        metalness: 0.05,
      }),
    )
    well.position.set(x, 0.14, z)
    well.castShadow = true
    well.receiveShadow = true
    root.add(well)

    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.48, 0.12),
      new THREE.MeshStandardMaterial({
        map: labelTexture(COMPONENT_CATALOG[id].short),
        roughness: 0.7,
      }),
    )
    label.position.set(x, 0.23, z + binD / 2 - 0.02)
    label.rotation.x = -0.35
    root.add(label)

    if (!unlocked.includes(id)) {
      // Empty locked bin — faint lid
      const lid = new THREE.Mesh(
        new THREE.BoxGeometry(binW * 0.92, 0.02, binD * 0.92),
        new THREE.MeshStandardMaterial({
          color: 0x9aa7b5,
          transparent: true,
          opacity: 0.45,
          roughness: 0.4,
        }),
      )
      lid.position.set(x, 0.23, z)
      root.add(lid)
      return
    }

    const count = id === 'resistor' || id === 'led' ? 3 : 2
    for (let n = 0; n < count; n++) {
      const part = createBinPartMesh(id)
      const ox = (n - (count - 1) / 2) * 0.12
      const oz = (n % 2) * 0.08 - 0.04
      part.position.set(x + ox, 0.2, z + oz)
      part.rotation.y = n * 0.4 + i * 0.2
      part.rotation.x = 0.15
      root.add(part)
    }
  })

  return root
}
