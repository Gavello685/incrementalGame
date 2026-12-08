import * as THREE from 'three'
import type { ComponentId } from '../game/Components.ts'

const leadMat = () =>
  new THREE.MeshStandardMaterial({
    color: 0xd5dae0,
    metalness: 0.95,
    roughness: 0.22,
  })

function addLead(
  group: THREE.Group,
  x: number,
  z: number,
  height = 0.22,
): void {
  const lead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, height, 10),
    leadMat(),
  )
  lead.position.set(x, height / 2 - 0.01, z)
  lead.castShadow = true
  group.add(lead)
}

function makeBandedResistor(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.13, 0.48, 8, 16),
    new THREE.MeshStandardMaterial({
      color: 0xf0d9a8,
      roughness: 0.5,
      metalness: 0.04,
    }),
  )
  body.rotation.z = Math.PI / 2
  body.position.y = 0.16
  body.castShadow = true
  g.add(body)

  const bands = [
    { color: 0x1f1f1f, x: -0.16 },
    { color: 0xc45c26, x: -0.04 },
    { color: 0xf2d14b, x: 0.08 },
    { color: 0xd4a05a, x: 0.18 },
  ]
  for (const b of bands) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.138, 0.138, 0.055, 16),
      new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.55 }),
    )
    band.rotation.z = Math.PI / 2
    band.position.set(b.x, 0.16, 0)
    g.add(band)
  }

  for (const x of [-0.42, 0.42]) {
    const wire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.28, 8),
      leadMat(),
    )
    wire.rotation.z = Math.PI / 2
    wire.position.set(x, 0.16, 0)
    g.add(wire)
  }
  addLead(g, -0.55, 0, 0.16)
  addLead(g, 0.55, 0, 0.16)
  return g
}

function makeCoinCell(): THREE.Group {
  const g = new THREE.Group()
  const silver = new THREE.MeshPhysicalMaterial({
    color: 0xf3f6fa,
    metalness: 1,
    roughness: 0.18,
    clearcoat: 0.55,
    clearcoatRoughness: 0.2,
  })
  const can = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 0.13, 40),
    silver,
  )
  can.position.y = 0.12
  can.castShadow = true
  g.add(can)

  const face = new THREE.Mesh(
    new THREE.CylinderGeometry(0.31, 0.31, 0.02, 40),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.95,
      roughness: 0.12,
      clearcoat: 0.7,
    }),
  )
  face.position.y = 0.19
  g.add(face)

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.022, 10, 40),
    new THREE.MeshStandardMaterial({
      color: 0xe0b15c,
      metalness: 0.95,
      roughness: 0.22,
    }),
  )
  rim.rotation.x = Math.PI / 2
  rim.position.y = 0.12
  g.add(rim)

  const plus = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.02, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x5b6b7c, roughness: 0.4 }),
  )
  plus.position.y = 0.205
  g.add(plus)
  const plusV = plus.clone()
  plusV.rotation.y = Math.PI / 2
  g.add(plusV)

  addLead(g, -0.26, 0.2, 0.14)
  addLead(g, 0.26, 0.2, 0.14)
  return g
}

function makeLed(): THREE.Group {
  const g = new THREE.Group()
  const epoxy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.2, 0.22, 24),
    new THREE.MeshPhysicalMaterial({
      color: 0xff3b3b,
      roughness: 0.12,
      metalness: 0.0,
      transmission: 0.45,
      thickness: 0.55,
      transparent: true,
      opacity: 0.92,
      emissive: 0xff1e1e,
      emissiveIntensity: 0.28,
    }),
  )
  epoxy.position.y = 0.28
  epoxy.castShadow = true
  g.add(epoxy)

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.17, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshPhysicalMaterial({
      color: 0xff6a6a,
      roughness: 0.05,
      transmission: 0.65,
      thickness: 0.6,
      transparent: true,
      opacity: 0.88,
      emissive: 0xff2a2a,
      emissiveIntensity: 0.4,
    }),
  )
  dome.position.y = 0.39
  g.add(dome)

  const flange = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.05, 24),
    new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.35 }),
  )
  flange.position.y = 0.14
  g.add(flange)

  addLead(g, -0.07, 0.06, 0.24)
  addLead(g, 0.07, -0.06, 0.16)
  return g
}

function makeCapacitor(): THREE.Group {
  const g = new THREE.Group()
  const can = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.5, 24),
    new THREE.MeshStandardMaterial({
      color: 0x2f7fad,
      roughness: 0.35,
      metalness: 0.18,
    }),
  )
  can.position.y = 0.34
  can.castShadow = true
  g.add(can)

  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.182, 0.182, 0.1, 24),
    new THREE.MeshStandardMaterial({ color: 0xf7f9fc, roughness: 0.3 }),
  )
  sleeve.position.y = 0.54
  g.add(sleeve)

  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.025, 0.36, 0.01),
    new THREE.MeshStandardMaterial({ color: 0xf7f9fc }),
  )
  stripe.position.set(0.181, 0.3, 0)
  g.add(stripe)

  addLead(g, -0.07, 0, 0.16)
  addLead(g, 0.07, 0, 0.16)
  return g
}

function makeSwitch(): THREE.Group {
  const g = new THREE.Group()
  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.2, 0.36),
    new THREE.MeshStandardMaterial({
      color: 0x2a3140,
      roughness: 0.5,
      metalness: 0.12,
    }),
  )
  housing.position.y = 0.14
  housing.castShadow = true
  g.add(housing)

  const actuator = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.1, 0.12, 18),
    new THREE.MeshStandardMaterial({
      color: 0xff5a45,
      roughness: 0.3,
      metalness: 0.05,
    }),
  )
  actuator.position.y = 0.28
  g.add(actuator)

  addLead(g, -0.18, 0.12, 0.14)
  addLead(g, 0.18, 0.12, 0.14)
  return g
}

function makeBuzzer(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.22, 28),
    new THREE.MeshStandardMaterial({
      color: 0x222833,
      roughness: 0.45,
      metalness: 0.22,
    }),
  )
  body.position.y = 0.16
  body.castShadow = true
  g.add(body)

  const grille = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.26, 0.03, 28),
    new THREE.MeshStandardMaterial({ color: 0x3c4558, roughness: 0.35 }),
  )
  grille.position.y = 0.28
  g.add(grille)

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.04, 8),
      new THREE.MeshStandardMaterial({ color: 0x0c1018 }),
    )
    hole.position.set(Math.cos(a) * 0.12, 0.3, Math.sin(a) * 0.12)
    g.add(hole)
  }

  addLead(g, -0.16, 0.18, 0.14)
  addLead(g, 0.16, 0.18, 0.14)
  return g
}

function makeMcu(): THREE.Group {
  const g = new THREE.Group()
  const packageBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.14, 0.62),
    new THREE.MeshStandardMaterial({
      color: 0x171c24,
      roughness: 0.4,
      metalness: 0.18,
    }),
  )
  packageBody.position.y = 0.14
  packageBody.castShadow = true
  g.add(packageBody)

  const dimple = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0x080a0e }),
  )
  dimple.position.set(-0.2, 0.22, -0.2)
  g.add(dimple)

  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.16),
    new THREE.MeshStandardMaterial({
      color: 0x7dffa8,
      roughness: 0.55,
      metalness: 0.05,
    }),
  )
  label.rotation.x = -Math.PI / 2
  label.position.y = 0.212
  g.add(label)

  for (let i = 0; i < 4; i++) {
    const pin = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.05, 0.14),
      leadMat(),
    )
    const side = i < 2 ? -1 : 1
    const along = i % 2 === 0 ? -0.16 : 0.16
    pin.position.set(along, 0.06, side * 0.36)
    g.add(pin)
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
          new THREE.BoxGeometry(0.3, 0.15, 0.3),
          new THREE.MeshStandardMaterial({ color: 0x8899aa }),
        ),
      )
  }
  mesh.userData = { kind: 'part', type }
  mesh.scale.setScalar(0.82)
  mesh.userData.spawnAnim = 1
  return mesh
}

export function tickPartSpawn(mesh: THREE.Object3D, dt: number): void {
  if (!mesh.userData.spawnAnim) return
  mesh.userData.spawnAnim = Math.max(0, mesh.userData.spawnAnim - dt * 5)
  const t = 1 - mesh.userData.spawnAnim
  const bounce = 1 + Math.sin(t * Math.PI) * 0.08 * (1 - t)
  mesh.scale.setScalar(0.82 + 0.18 * Math.min(1, t * 1.25) * bounce)
  if (mesh.userData.spawnAnim <= 0) mesh.scale.setScalar(1)
}
