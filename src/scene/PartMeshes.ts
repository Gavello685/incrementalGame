import * as THREE from 'three'
import type { ComponentId } from '../game/Components.ts'
import { BOARD_THICK, CELL } from './Scale.ts'

const PIN = CELL

const leadMat = () =>
  new THREE.MeshStandardMaterial({
    color: 0xcfd5dc,
    metalness: 0.95,
    roughness: 0.25,
  })

/** Lead from body down through the pad hole into the board. */
function addLead(group: THREE.Group, x: number, z: number, above: number): void {
  const into = BOARD_THICK + 0.001
  const total = above + into
  const lead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.00035, 0.00035, total, 6),
    leadMat(),
  )
  lead.position.set(x, above - total / 2, z)
  group.add(lead)
}

function makeBandedResistor(): THREE.Group {
  // Axial 1/4W: ~6mm body, ~2.3mm dia
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.00115, 0.0042, 4, 10),
    new THREE.MeshStandardMaterial({
      color: 0xe8d2a4,
      roughness: 0.55,
      metalness: 0.02,
    }),
  )
  body.rotation.z = Math.PI / 2
  body.position.y = 0.0032
  body.castShadow = true
  g.add(body)

  const bands = [
    { color: 0x1a1a1a, x: -0.0014 },
    { color: 0xb45309, x: -0.0003 },
    { color: 0xeab308, x: 0.0007 },
    { color: 0xd4a05a, x: 0.0015 },
  ]
  for (const b of bands) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0012, 0.0012, 0.00045, 10),
      new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.55 }),
    )
    band.rotation.z = Math.PI / 2
    band.position.set(b.x, 0.0032, 0)
    g.add(band)
  }

  const half = PIN / 2
  for (const x of [-half, half]) {
    const wireLen = Math.max(0.001, Math.abs(x) - 0.0022)
    const horiz = new THREE.Mesh(
      new THREE.CylinderGeometry(0.00028, 0.00028, wireLen, 5),
      leadMat(),
    )
    horiz.rotation.z = Math.PI / 2
    horiz.position.set(x > 0 ? x - wireLen / 2 : x + wireLen / 2, 0.0032, 0)
    g.add(horiz)
    addLead(g, x, 0, 0.0032)
  }
  return g
}

function makeCoinCell(): THREE.Group {
  // CR2032 ≈ 20×3.2mm in a clip spanning two pads
  const g = new THREE.Group()
  const silver = new THREE.MeshPhysicalMaterial({
    color: 0xf2f5f8,
    metalness: 1,
    roughness: 0.18,
    clearcoat: 0.45,
  })
  const can = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 0.01, 0.0032, 28),
    silver,
  )
  can.position.y = 0.0045
  can.castShadow = true
  g.add(can)

  const face = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, 0.0004, 28),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.95,
      roughness: 0.14,
    }),
  )
  face.position.y = 0.0062
  g.add(face)

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.01, 0.00045, 6, 24),
    new THREE.MeshStandardMaterial({
      color: 0xd4a05a,
      metalness: 0.9,
      roughness: 0.25,
    }),
  )
  rim.rotation.x = Math.PI / 2
  rim.position.y = 0.0045
  g.add(rim)

  const plus = new THREE.Mesh(
    new THREE.BoxGeometry(0.004, 0.00035, 0.0009),
    new THREE.MeshStandardMaterial({ color: 0x4b5563 }),
  )
  plus.position.y = 0.0065
  g.add(plus)
  const plusV = plus.clone()
  plusV.rotation.y = Math.PI / 2
  g.add(plusV)

  // Tiny clip feet
  const half = PIN / 2
  for (const x of [-half, half]) {
    const foot = new THREE.Mesh(
      new THREE.BoxGeometry(0.002, 0.0015, 0.003),
      new THREE.MeshStandardMaterial({
        color: 0xb0b7c2,
        metalness: 0.85,
        roughness: 0.3,
      }),
    )
    foot.position.set(x, 0.0012, 0)
    g.add(foot)
    addLead(g, x, 0, 0.0015)
  }
  return g
}

function makeLed(): THREE.Group {
  // 5mm LED
  const g = new THREE.Group()
  const epoxy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0023, 0.0025, 0.0045, 14),
    new THREE.MeshPhysicalMaterial({
      color: 0xff3b3b,
      roughness: 0.1,
      transmission: 0.45,
      thickness: 0.2,
      transparent: true,
      opacity: 0.9,
      emissive: 0xff1e1e,
      emissiveIntensity: 0.22,
    }),
  )
  epoxy.position.y = 0.0055
  epoxy.castShadow = true
  g.add(epoxy)

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.0023, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshPhysicalMaterial({
      color: 0xff6a6a,
      roughness: 0.05,
      transmission: 0.55,
      transparent: true,
      opacity: 0.88,
      emissive: 0xff2a2a,
      emissiveIntensity: 0.3,
    }),
  )
  dome.position.y = 0.0077
  g.add(dome)

  const flange = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0028, 0.0028, 0.0007, 14),
    new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.4 }),
  )
  flange.position.y = 0.0028
  g.add(flange)

  const half = PIN / 2
  addLead(g, -half, 0, 0.0028)
  addLead(g, half, 0, 0.0028)
  return g
}

function makeCapacitor(): THREE.Group {
  const g = new THREE.Group()
  const can = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0028, 0.0028, 0.009, 14),
    new THREE.MeshStandardMaterial({
      color: 0x2f7fad,
      roughness: 0.35,
      metalness: 0.15,
    }),
  )
  can.position.y = 0.0065
  can.castShadow = true
  g.add(can)

  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.00285, 0.00285, 0.0018, 14),
    new THREE.MeshStandardMaterial({ color: 0xf7f9fc, roughness: 0.35 }),
  )
  sleeve.position.y = 0.011
  g.add(sleeve)

  const half = PIN / 2
  addLead(g, -half, 0, 0.002)
  addLead(g, half, 0, 0.002)
  return g
}

function makeSwitch(): THREE.Group {
  const g = new THREE.Group()
  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(0.006, 0.0025, 0.006),
    new THREE.MeshStandardMaterial({
      color: 0x2a3140,
      roughness: 0.5,
      metalness: 0.1,
    }),
  )
  housing.position.y = 0.0025
  housing.castShadow = true
  g.add(housing)

  const actuator = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0012, 0.0014, 0.0018, 10),
    new THREE.MeshStandardMaterial({ color: 0xff5a45, roughness: 0.35 }),
  )
  actuator.position.y = 0.0045
  g.add(actuator)

  const half = PIN / 2
  addLead(g, -half, 0, 0.002)
  addLead(g, half, 0, 0.002)
  return g
}

function makeBuzzer(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.006, 0.004, 18),
    new THREE.MeshStandardMaterial({
      color: 0x222833,
      roughness: 0.45,
      metalness: 0.2,
    }),
  )
  body.position.y = 0.0035
  body.castShadow = true
  g.add(body)

  const grille = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0045, 0.0045, 0.0004, 18),
    new THREE.MeshStandardMaterial({ color: 0x3c4558, roughness: 0.4 }),
  )
  grille.position.y = 0.0056
  g.add(grille)

  const half = PIN / 2
  addLead(g, -half, 0, 0.002)
  addLead(g, half, 0, 0.002)
  return g
}

function makeMcu(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.01, 0.0018, 0.01),
    new THREE.MeshStandardMaterial({
      color: 0x171c24,
      roughness: 0.4,
      metalness: 0.15,
    }),
  )
  body.position.y = 0.0022
  body.castShadow = true
  g.add(body)

  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.005, 0.0022),
    new THREE.MeshStandardMaterial({ color: 0x7dffa8, roughness: 0.55 }),
  )
  label.rotation.x = -Math.PI / 2
  label.position.y = 0.00315
  g.add(label)

  const half = PIN / 2
  for (const [x, z] of [
    [-half, -half],
    [half, -half],
    [-half, half],
    [half, half],
  ] as const) {
    addLead(g, x, z, 0.0018)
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
          new THREE.BoxGeometry(0.004, 0.002, 0.004),
          new THREE.MeshStandardMaterial({ color: 0x8899aa }),
        ),
      )
  }
  mesh.userData = { kind: 'part', type }
  mesh.scale.setScalar(0.25)
  mesh.userData.spawnAnim = 1
  return mesh
}

/** Bin display parts — slightly larger so they read in the tray. */
export function createBinPartMesh(type: ComponentId): THREE.Object3D {
  const mesh = createPartMesh(type)
  mesh.scale.setScalar(1.8)
  mesh.userData.spawnAnim = 0
  mesh.position.y = 0.004
  return mesh
}

export function tickPartSpawn(mesh: THREE.Object3D, dt: number): void {
  if (!mesh.userData.spawnAnim) return
  mesh.userData.spawnAnim = Math.max(0, mesh.userData.spawnAnim - dt * 6)
  const t = 1 - mesh.userData.spawnAnim
  mesh.scale.setScalar(Math.min(1, 0.2 + t * 1.1))
  if (mesh.userData.spawnAnim <= 0) mesh.scale.setScalar(1)
}
