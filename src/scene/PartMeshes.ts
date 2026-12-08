import * as THREE from 'three'
import type { ComponentId } from '../game/Components.ts'

/** World-space pin pitch — must match CELL in WorkbenchScene. */
export const PIN_PITCH = 0.2

const leadMat = () =>
  new THREE.MeshStandardMaterial({
    color: 0xd8dde4,
    metalness: 0.95,
    roughness: 0.22,
  })

/** Through-hole lead: body above y=0, tip into the pad hole. */
function addLead(group: THREE.Group, x: number, z: number, above = 0.04): void {
  const intoBoard = 0.04
  const total = above + intoBoard
  const lead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, total, 8),
    leadMat(),
  )
  lead.position.set(x, above - total / 2, z)
  lead.castShadow = true
  group.add(lead)
}

function makeBandedResistor(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.028, 0.09, 5, 12),
    new THREE.MeshStandardMaterial({
      color: 0xf0d9a8,
      roughness: 0.5,
      metalness: 0.04,
    }),
  )
  body.rotation.z = Math.PI / 2
  body.position.set(0, 0.05, 0)
  body.castShadow = true
  g.add(body)

  const bands = [
    { color: 0x1f1f1f, x: -0.028 },
    { color: 0xc45c26, x: -0.005 },
    { color: 0xf2d14b, x: 0.018 },
    { color: 0xd4a05a, x: 0.038 },
  ]
  for (const b of bands) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.012, 12),
      new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.55 }),
    )
    band.rotation.z = Math.PI / 2
    band.position.set(b.x, 0.05, 0)
    g.add(band)
  }

  const half = PIN_PITCH / 2
  for (const x of [-half, half]) {
    const span = Math.abs(x) - 0.04
    if (span > 0.01) {
      const horiz = new THREE.Mesh(
        new THREE.CylinderGeometry(0.006, 0.006, span, 6),
        leadMat(),
      )
      horiz.rotation.z = Math.PI / 2
      horiz.position.set(x > 0 ? (x + 0.04) / 2 : (x - 0.04) / 2, 0.05, 0)
      g.add(horiz)
    }
    addLead(g, x, 0, 0.05)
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
  const can = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.075, 0.03, 28),
    silver,
  )
  can.position.y = 0.04
  can.castShadow = true
  g.add(can)

  const face = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 0.008, 28),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.95,
      roughness: 0.12,
      clearcoat: 0.7,
    }),
  )
  face.position.y = 0.056
  g.add(face)

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.075, 0.006, 8, 28),
    new THREE.MeshStandardMaterial({
      color: 0xe0b15c,
      metalness: 0.95,
      roughness: 0.22,
    }),
  )
  rim.rotation.x = Math.PI / 2
  rim.position.y = 0.04
  g.add(rim)

  const plus = new THREE.Mesh(
    new THREE.BoxGeometry(0.035, 0.006, 0.01),
    new THREE.MeshStandardMaterial({ color: 0x5b6b7c, roughness: 0.4 }),
  )
  plus.position.y = 0.062
  g.add(plus)
  const plusV = plus.clone()
  plusV.rotation.y = Math.PI / 2
  g.add(plusV)

  const half = PIN_PITCH / 2
  addLead(g, -half, 0, 0.025)
  addLead(g, half, 0, 0.025)
  return g
}

function makeLed(): THREE.Group {
  const g = new THREE.Group()
  const epoxy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.04, 0.055, 16),
    new THREE.MeshPhysicalMaterial({
      color: 0xff3b3b,
      roughness: 0.12,
      metalness: 0,
      transmission: 0.4,
      thickness: 0.3,
      transparent: true,
      opacity: 0.92,
      emissive: 0xff1e1e,
      emissiveIntensity: 0.25,
    }),
  )
  epoxy.position.y = 0.07
  epoxy.castShadow = true
  g.add(epoxy)

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshPhysicalMaterial({
      color: 0xff6a6a,
      roughness: 0.05,
      transmission: 0.55,
      thickness: 0.35,
      transparent: true,
      opacity: 0.88,
      emissive: 0xff2a2a,
      emissiveIntensity: 0.35,
    }),
  )
  dome.position.y = 0.095
  g.add(dome)

  const flange = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.012, 16),
    new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.35 }),
  )
  flange.position.y = 0.035
  g.add(flange)

  const half = PIN_PITCH / 2
  addLead(g, -half, 0, 0.035)
  addLead(g, half, 0, 0.035)
  return g
}

function makeCapacitor(): THREE.Group {
  const g = new THREE.Group()
  const can = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.038, 0.11, 16),
    new THREE.MeshStandardMaterial({
      color: 0x2f7fad,
      roughness: 0.35,
      metalness: 0.18,
    }),
  )
  can.position.y = 0.08
  can.castShadow = true
  g.add(can)

  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.039, 0.039, 0.025, 16),
    new THREE.MeshStandardMaterial({ color: 0xf7f9fc, roughness: 0.3 }),
  )
  sleeve.position.y = 0.13
  g.add(sleeve)

  const half = PIN_PITCH / 2
  addLead(g, -half, 0, 0.03)
  addLead(g, half, 0, 0.03)
  return g
}

function makeSwitch(): THREE.Group {
  const g = new THREE.Group()
  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.04, 0.09),
    new THREE.MeshStandardMaterial({
      color: 0x2a3140,
      roughness: 0.5,
      metalness: 0.12,
    }),
  )
  housing.position.y = 0.035
  housing.castShadow = true
  g.add(housing)

  const actuator = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.024, 0.028, 12),
    new THREE.MeshStandardMaterial({
      color: 0xff5a45,
      roughness: 0.3,
      metalness: 0.05,
    }),
  )
  actuator.position.y = 0.07
  g.add(actuator)

  const half = PIN_PITCH / 2
  addLead(g, -half, 0, 0.03)
  addLead(g, half, 0, 0.03)
  return g
}

function makeBuzzer(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 0.05, 20),
    new THREE.MeshStandardMaterial({
      color: 0x222833,
      roughness: 0.45,
      metalness: 0.22,
    }),
  )
  body.position.y = 0.04
  body.castShadow = true
  g.add(body)

  const grille = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.055, 0.008, 20),
    new THREE.MeshStandardMaterial({ color: 0x3c4558, roughness: 0.35 }),
  )
  grille.position.y = 0.068
  g.add(grille)

  const half = PIN_PITCH / 2
  addLead(g, -half, 0, 0.03)
  addLead(g, half, 0, 0.03)
  return g
}

function makeMcu(): THREE.Group {
  const g = new THREE.Group()
  const packageBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.035, 0.16),
    new THREE.MeshStandardMaterial({
      color: 0x171c24,
      roughness: 0.4,
      metalness: 0.18,
    }),
  )
  packageBody.position.y = 0.035
  packageBody.castShadow = true
  g.add(packageBody)

  const dimple = new THREE.Mesh(
    new THREE.SphereGeometry(0.012, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0x080a0e }),
  )
  dimple.position.set(-0.05, 0.055, -0.05)
  g.add(dimple)

  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.09, 0.04),
    new THREE.MeshStandardMaterial({
      color: 0x7dffa8,
      roughness: 0.55,
      metalness: 0.05,
    }),
  )
  label.rotation.x = -Math.PI / 2
  label.position.y = 0.054
  g.add(label)

  const half = PIN_PITCH / 2
  for (const [x, z] of [
    [-half, -half],
    [half, -half],
    [-half, half],
    [half, half],
  ] as const) {
    addLead(g, x, z, 0.03)
  }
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
          new THREE.BoxGeometry(0.08, 0.04, 0.08),
          new THREE.MeshStandardMaterial({ color: 0x8899aa }),
        ),
      )
  }
  mesh.userData = { kind: 'part', type }
  mesh.scale.setScalar(0.95)
  mesh.userData.spawnAnim = 1
  return mesh
}

/** Larger loose parts for organizer bins. */
export function createBinPartMesh(type: ComponentId): THREE.Object3D {
  const mesh = createPartMesh(type)
  mesh.scale.setScalar(1.35)
  mesh.userData.spawnAnim = 0
  mesh.position.y = 0.02
  return mesh
}

export function tickPartSpawn(mesh: THREE.Object3D, dt: number): void {
  if (!mesh.userData.spawnAnim) return
  mesh.userData.spawnAnim = Math.max(0, mesh.userData.spawnAnim - dt * 5)
  const t = 1 - mesh.userData.spawnAnim
  const bounce = 1 + Math.sin(t * Math.PI) * 0.05 * (1 - t)
  mesh.scale.setScalar(0.95 + 0.05 * Math.min(1, t * 1.3) * bounce)
  if (mesh.userData.spawnAnim <= 0) mesh.scale.setScalar(1)
}
