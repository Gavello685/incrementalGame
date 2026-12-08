import * as THREE from 'three'
import type { ComponentId } from '../game/Components.ts'

/** World-space pin pitch should match CELL in WorkbenchScene (0.62). */
export const PIN_PITCH = 0.62

const leadMat = () =>
  new THREE.MeshStandardMaterial({
    color: 0xd8dde4,
    metalness: 0.95,
    roughness: 0.22,
  })

/**
 * Through-hole lead: body sits above y=0 (board top), tip goes into the pad hole.
 * No horizontal stubs that clip neighboring parts.
 */
function addLead(group: THREE.Group, x: number, z: number, above = 0.08): void {
  const intoBoard = 0.1
  const total = above + intoBoard
  const lead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, total, 10),
    leadMat(),
  )
  lead.position.set(x, above - total / 2, z)
  lead.castShadow = true
  group.add(lead)
}

function makeBandedResistor(): THREE.Group {
  const g = new THREE.Group()
  // Body spans between two pins one cell apart; sits clear above the board
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.08, 0.28, 6, 14),
    new THREE.MeshStandardMaterial({
      color: 0xf0d9a8,
      roughness: 0.5,
      metalness: 0.04,
    }),
  )
  body.rotation.z = Math.PI / 2
  body.position.set(0, 0.14, 0)
  body.castShadow = true
  g.add(body)

  const bands = [
    { color: 0x1f1f1f, x: -0.08 },
    { color: 0xc45c26, x: -0.01 },
    { color: 0xf2d14b, x: 0.06 },
    { color: 0xd4a05a, x: 0.12 },
  ]
  for (const b of bands) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.035, 14),
      new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.55 }),
    )
    band.rotation.z = Math.PI / 2
    band.position.set(b.x, 0.14, 0)
    g.add(band)
  }

  // Axial wires bend down to pads at ±PIN_PITCH/2
  const half = PIN_PITCH / 2
  for (const x of [-half, half]) {
    const horiz = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, Math.abs(x) - 0.12, 8),
      leadMat(),
    )
    horiz.rotation.z = Math.PI / 2
    horiz.position.set(x > 0 ? (x + 0.12) / 2 : (x - 0.12) / 2, 0.14, 0)
    g.add(horiz)
    addLead(g, x, 0, 0.14)
  }
  return g
}

function makeCoinCell(): THREE.Group {
  const g = new THREE.Group()
  const silver = new THREE.MeshPhysicalMaterial({
    color: 0xf4f7fb,
    metalness: 1,
    roughness: 0.16,
    clearcoat: 0.6,
    clearcoatRoughness: 0.18,
  })
  // Flat coin cell in a holder — diameter fits inside 2-pad span without overhang chaos
  const can = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.08, 36),
    silver,
  )
  can.position.y = 0.1
  can.castShadow = true
  g.add(can)

  const face = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.015, 36),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.95,
      roughness: 0.12,
      clearcoat: 0.7,
    }),
  )
  face.position.y = 0.145
  g.add(face)

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.22, 0.015, 8, 36),
    new THREE.MeshStandardMaterial({
      color: 0xe0b15c,
      metalness: 0.95,
      roughness: 0.22,
    }),
  )
  rim.rotation.x = Math.PI / 2
  rim.position.y = 0.1
  g.add(rim)

  const plus = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.015, 0.028),
    new THREE.MeshStandardMaterial({ color: 0x5b6b7c, roughness: 0.4 }),
  )
  plus.position.y = 0.155
  g.add(plus)
  const plusV = plus.clone()
  plusV.rotation.y = Math.PI / 2
  g.add(plusV)

  // Holder clips / leads at pin spacing
  const half = PIN_PITCH / 2
  addLead(g, -half, 0, 0.06)
  addLead(g, half, 0, 0.06)
  return g
}

function makeLed(): THREE.Group {
  const g = new THREE.Group()
  const epoxy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.115, 0.16, 20),
    new THREE.MeshPhysicalMaterial({
      color: 0xff3b3b,
      roughness: 0.12,
      metalness: 0,
      transmission: 0.4,
      thickness: 0.45,
      transparent: true,
      opacity: 0.92,
      emissive: 0xff1e1e,
      emissiveIntensity: 0.25,
    }),
  )
  epoxy.position.y = 0.2
  epoxy.castShadow = true
  g.add(epoxy)

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshPhysicalMaterial({
      color: 0xff6a6a,
      roughness: 0.05,
      transmission: 0.6,
      thickness: 0.5,
      transparent: true,
      opacity: 0.88,
      emissive: 0xff2a2a,
      emissiveIntensity: 0.35,
    }),
  )
  dome.position.y = 0.28
  g.add(dome)

  const flange = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.13, 0.035, 20),
    new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.35 }),
  )
  flange.position.y = 0.1
  g.add(flange)

  // Tall footprints are rotated 90° in the scene, so leads along local X land on pin cells.
  const half = PIN_PITCH / 2
  addLead(g, -half, 0, 0.1)
  addLead(g, half, 0, 0.1)
  return g
}

function makeCapacitor(): THREE.Group {
  const g = new THREE.Group()
  const can = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.32, 20),
    new THREE.MeshStandardMaterial({
      color: 0x2f7fad,
      roughness: 0.35,
      metalness: 0.18,
    }),
  )
  can.position.y = 0.24
  can.castShadow = true
  g.add(can)

  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.112, 0.112, 0.07, 20),
    new THREE.MeshStandardMaterial({ color: 0xf7f9fc, roughness: 0.3 }),
  )
  sleeve.position.y = 0.38
  g.add(sleeve)

  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 0.24, 0.008),
    new THREE.MeshStandardMaterial({ color: 0xf7f9fc }),
  )
  stripe.position.set(0.112, 0.22, 0)
  g.add(stripe)

  const half = PIN_PITCH / 2
  addLead(g, -half, 0, 0.08)
  addLead(g, half, 0, 0.08)
  return g
}

function makeSwitch(): THREE.Group {
  const g = new THREE.Group()
  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.12, 0.28),
    new THREE.MeshStandardMaterial({
      color: 0x2a3140,
      roughness: 0.5,
      metalness: 0.12,
    }),
  )
  housing.position.y = 0.1
  housing.castShadow = true
  g.add(housing)

  const actuator = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.07, 0.08, 16),
    new THREE.MeshStandardMaterial({
      color: 0xff5a45,
      roughness: 0.3,
      metalness: 0.05,
    }),
  )
  actuator.position.y = 0.2
  g.add(actuator)

  const half = PIN_PITCH / 2
  addLead(g, -half, 0, 0.08)
  addLead(g, half, 0, 0.08)
  return g
}

function makeBuzzer(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.2, 0.14, 24),
    new THREE.MeshStandardMaterial({
      color: 0x222833,
      roughness: 0.45,
      metalness: 0.22,
    }),
  )
  body.position.y = 0.12
  body.castShadow = true
  g.add(body)

  const grille = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 0.02, 24),
    new THREE.MeshStandardMaterial({ color: 0x3c4558, roughness: 0.35 }),
  )
  grille.position.y = 0.2
  g.add(grille)

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.03, 8),
      new THREE.MeshStandardMaterial({ color: 0x0c1018 }),
    )
    hole.position.set(Math.cos(a) * 0.08, 0.215, Math.sin(a) * 0.08)
    g.add(hole)
  }

  const half = PIN_PITCH / 2
  addLead(g, -half, 0, 0.08)
  addLead(g, half, 0, 0.08)
  return g
}

function makeMcu(): THREE.Group {
  const g = new THREE.Group()
  const packageBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.1, 0.48),
    new THREE.MeshStandardMaterial({
      color: 0x171c24,
      roughness: 0.4,
      metalness: 0.18,
    }),
  )
  packageBody.position.y = 0.1
  packageBody.castShadow = true
  g.add(packageBody)

  const dimple = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0x080a0e }),
  )
  dimple.position.set(-0.14, 0.16, -0.14)
  g.add(dimple)

  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.28, 0.12),
    new THREE.MeshStandardMaterial({
      color: 0x7dffa8,
      roughness: 0.55,
      metalness: 0.05,
    }),
  )
  label.rotation.x = -Math.PI / 2
  label.position.y = 0.152
  g.add(label)

  const half = PIN_PITCH / 2
  const pins = [
    [-half, -half],
    [half, -half],
    [-half, half],
    [half, half],
  ] as const
  for (const [x, z] of pins) addLead(g, x, z, 0.08)
  return g
}

export function createPartMesh(type: ComponentId): THREE.Object3D {
  let mesh: THREE.Group
  switch (type) {
    case 'battery':
      mesh = makeCoinCell()
      break
    case 'resistor':
      mesh = makeBandedResistor()
      break
    case 'led':
      mesh = makeLed()
      break
    case 'capacitor':
      mesh = makeCapacitor()
      break
    case 'switch':
      mesh = makeSwitch()
      break
    case 'buzzer':
      mesh = makeBuzzer()
      break
    case 'microcontroller':
      mesh = makeMcu()
      break
    default:
      mesh = new THREE.Group()
      mesh.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(0.25, 0.12, 0.25),
          new THREE.MeshStandardMaterial({ color: 0x8899aa }),
        ),
      )
  }
  mesh.userData = { kind: 'part', type }
  mesh.scale.setScalar(0.9)
  mesh.userData.spawnAnim = 1
  return mesh
}

/** Compact version for organizer bins (no long leads). */
export function createBinPartMesh(type: ComponentId): THREE.Object3D {
  const mesh = createPartMesh(type)
  mesh.scale.setScalar(0.55)
  mesh.userData.spawnAnim = 0
  // Lift so loose parts sit in the bin instead of sinking
  mesh.position.y = 0.02
  mesh.traverse((child) => {
    if (child instanceof THREE.Mesh && child.geometry.type === 'CylinderGeometry') {
      // keep as-is; leads are short enough at this scale
    }
  })
  return mesh
}

export function tickPartSpawn(mesh: THREE.Object3D, dt: number): void {
  if (!mesh.userData.spawnAnim) return
  mesh.userData.spawnAnim = Math.max(0, mesh.userData.spawnAnim - dt * 5)
  const t = 1 - mesh.userData.spawnAnim
  const bounce = 1 + Math.sin(t * Math.PI) * 0.06 * (1 - t)
  mesh.scale.setScalar(0.9 + 0.1 * Math.min(1, t * 1.3) * bounce)
  if (mesh.userData.spawnAnim <= 0) mesh.scale.setScalar(1)
}
