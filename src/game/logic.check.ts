/**
 * Pure-logic smoke test: `npm run check`.
 * Every order template has a reference layout here that must pass at par,
 * plus a set of broken circuits that must be rejected.
 */
import {
  addTrace,
  canPlace,
  createBoard,
  placeComponent,
  type BoardState,
} from './Board.ts'
import type { ComponentId } from './Components.ts'
import { analyzeCircuit } from './Circuit.ts'
import {
  billOfMaterials,
  createProgress,
  listPriceBom,
  purchaseUpgrade,
  starsFor,
  unlockedParts,
} from './Economy.ts'
import {
  availableTemplates,
  ORDER_TEMPLATES,
  TEMPLATE_BY_ID,
  validateOrder,
} from './Orders.ts'
import {
  createProductionState,
  makeBlueprint,
  tickProduction,
} from './Production.ts'

type P = [ComponentId, number, number, number]
type T = [[number, number], [number, number]]

function build(parts: P[], traces: T[]): BoardState {
  const b = createBoard(8, 6)
  for (const [type, x, y, rot] of parts) {
    if (!placeComponent(b, type, { x, y }, rot)) {
      throw new Error(`could not place ${type} at ${x},${y} r${rot}`)
    }
  }
  for (const [[ax, ay], [bx, by]] of traces) {
    if (!addTrace(b, { x: ax, y: ay }, { x: bx, y: by })) {
      throw new Error(`bad trace ${ax},${ay}-${bx},${by}`)
    }
  }
  return b
}

let failures = 0
function expect(cond: boolean, msg: string): void {
  if (!cond) {
    failures += 1
    console.error('FAIL:', msg)
  }
}

const NIGHTLIGHT: [P[], T[]] = [
  [['battery', 0, 0, 0], ['resistor', 0, 1, 1], ['led', 1, 2, 3]],
  [[[0, 0], [0, 1]], [[0, 2], [1, 2]], [[1, 1], [1, 0]]],
]

const SOLUTIONS: Record<string, [P[], T[]]> = {
  nightlight: NIGHTLIGHT,
  keychain: NIGHTLIGHT,
  twin_indicator: [
    [['battery', 0, 0, 0], ['resistor', 0, 1, 1], ['led', 0, 3, 0], ['led', 1, 2, 3]],
    [[[0, 0], [0, 1]], [[0, 2], [0, 3]], [[1, 3], [1, 2]], [[1, 1], [1, 0]]],
  ],
  filtered_supply: [
    [['battery', 2, 1, 0], ['resistor', 2, 2, 1], ['led', 3, 3, 3], ['capacitor', 2, 0, 0]],
    [
      [[2, 1], [2, 2]], [[2, 3], [3, 3]], [[3, 2], [3, 1]],
      [[2, 0], [2, 1]], [[3, 0], [3, 1]],
    ],
  ],
  push_to_glow: [
    [['battery', 0, 0, 0], ['switch', 0, 1, 1], ['resistor', 0, 3, 0], ['led', 1, 2, 3]],
    [[[0, 0], [0, 1]], [[0, 2], [0, 3]], [[1, 3], [1, 2]], [[1, 1], [1, 0]]],
  ],
  door_chime: [
    [['battery', 0, 0, 0], ['switch', 0, 1, 1], ['buzzer', 1, 2, 3]],
    [[[0, 0], [0, 1]], [[0, 2], [1, 2]], [[1, 1], [1, 0]]],
  ],
  night_alarm: [
    [['battery', 2, 1, 0], ['resistor', 2, 2, 1], ['led', 3, 3, 3], ['buzzer', 2, 0, 0]],
    [
      [[2, 1], [2, 2]], [[2, 3], [3, 3]], [[3, 2], [3, 1]],
      [[2, 0], [2, 1]], [[3, 0], [3, 1]],
    ],
  ],
  smart_badge: [
    [['battery', 1, 0, 0], ['microcontroller', 1, 1, 0], ['resistor', 2, 3, 0], ['led', 3, 2, 3]],
    [
      [[1, 0], [1, 1]], [[2, 0], [2, 1]], [[2, 2], [2, 3]],
      [[3, 3], [3, 2]], [[3, 1], [2, 1]],
    ],
  ],
  party_blinker: [
    [
      ['battery', 1, 0, 0], ['microcontroller', 1, 1, 0], ['resistor', 2, 3, 0],
      ['led', 3, 2, 3], ['led', 4, 2, 3],
    ],
    [
      [[1, 0], [1, 1]], [[2, 0], [2, 1]], [[2, 2], [2, 3]],
      [[3, 3], [3, 2]], [[3, 1], [2, 1]], [[3, 2], [4, 2]], [[3, 1], [4, 1]],
    ],
  ],
}

for (const t of ORDER_TEMPLATES) {
  const sol = SOLUTIONS[t.id]
  expect(!!sol, `no reference solution for ${t.id}`)
  if (!sol) continue
  const board = build(...sol)
  const v = validateOrder(board, t)
  expect(v.ok, `${t.id} reference fails: ${v.problem}`)
  const cost = listPriceBom(board)
  expect(Math.abs(cost - t.par) < 1e-6, `${t.id} par ${t.par} but reference costs ${cost}`)
  expect(starsFor(cost, t.par) === 3, `${t.id} reference not 3 stars`)
}

const nightlight = TEMPLATE_BY_ID.get('nightlight')!

// The old bug: a dangling trace to one LED pin used to count as "powered".
{
  const b = build(
    [['battery', 0, 0, 0], ['resistor', 3, 0, 0], ['led', 2, 2, 3]],
    [[[1, 0], [1, 1]], [[1, 1], [2, 1]], [[2, 1], [2, 2]]],
  )
  expect(!validateOrder(b, nightlight).ok, 'open circuit must not pass')
}
// LED with no resistor burns out.
{
  const b = build(
    [['battery', 0, 0, 0], ['led', 0, 1, 0]],
    [[[0, 0], [0, 1]], [[1, 1], [1, 0]]],
  )
  const c = analyzeCircuit(b)
  expect([...c.parts.values()].some((r) => r.overdriven), 'unprotected LED flagged')
  expect(!validateOrder(b, nightlight).ok, 'unprotected LED must not pass')
}
// Reversed LED stays dark and is diagnosed.
{
  const b = build(
    [['battery', 0, 0, 0], ['resistor', 0, 1, 1], ['led', 1, 2, 1]],
    [[[0, 0], [0, 1]], [[0, 2], [1, 2]], [[1, 3], [1, 2]]],
  )
  // LED at (1,2) r1: A(1,2) K(1,3) — K is not tied back, so instead build a clear reversal:
  const r = build(
    [['battery', 0, 0, 0], ['resistor', 0, 1, 1], ['led', 1, 1, 1]],
    [[[0, 0], [0, 1]], [[0, 2], [1, 2]], [[1, 1], [1, 0]]],
  )
  const led = [...analyzeCircuit(r).parts.values()].find((p) => p.type === 'led')!
  expect(!led.working && led.reversed, 'reversed LED diagnosed')
  expect(!validateOrder(b, nightlight).ok, 'dangling LED must not pass')
}
// Direct short.
{
  const b = build([['battery', 0, 0, 0]], [[[0, 0], [0, 1]], [[0, 1], [1, 1]], [[1, 1], [1, 0]]])
  expect(analyzeCircuit(b).hasShort, 'direct short detected')
}
// A switch alone across the battery is a short when pressed.
{
  const b = build(
    [['battery', 0, 0, 0], ['switch', 0, 1, 0]],
    [[[0, 0], [0, 1]], [[1, 1], [1, 0]]],
  )
  expect(analyzeCircuit(b).hasShort, 'switch short detected')
}
// Reversed capacitor fails the filtered order.
{
  const [parts, traces] = SOLUTIONS.filtered_supply
  const flipped = parts.map((p) => (p[0] === 'capacitor' ? (['capacitor', 3, 0, 2] as P) : p))
  const b = build(flipped, traces)
  expect(!validateOrder(b, TEMPLATE_BY_ID.get('filtered_supply')!).ok, 'reversed cap fails')
}
// Rotation footprint.
{
  const b = createBoard(8, 6)
  expect(canPlace(b, 'microcontroller', { x: 6, y: 4 }, 0), 'mcu fits at corner')
  expect(!canPlace(b, 'microcontroller', { x: 7, y: 4 }, 0), 'mcu blocked at edge')
  expect(canPlace(b, 'microcontroller', { x: 7, y: 4 }, 1), 'mcu rotated fits')
}
// Order pool only offers buildable work.
{
  const p = createProgress()
  const pool = availableTemplates(30, unlockedParts(p))
  expect(
    pool.every((t) => !['push_to_glow', 'door_chime', 'smart_badge'].includes(t.id)),
    'pool excludes orders needing locked parts',
  )
}
// Production line makes money from a blueprint.
{
  const p = createProgress()
  p.cash = 500
  p.reputation = 20
  expect(purchaseUpgrade(p, 'production_line').ok, 'buy line')
  const board = build(...NIGHTLIGHT)
  const bp = makeBlueprint('nightlight', board, listPriceBom(board), 3)
  const prod = createProductionState()
  prod.selected = 'nightlight'
  const before = p.cash
  let sold = 0
  for (let i = 0; i < 60 * 20; i++) {
    for (const e of tickProduction(prod, p, { nightlight: bp }, 0.05, () => 0.5)) {
      if (e.kind === 'sold') sold += 1
    }
  }
  expect(sold > 5, `line sold ${sold} boards in a minute`)
  expect(p.cash > before, 'line is profitable')
  const bom = billOfMaterials(p, board)
  console.log('logic.check', {
    nightlightBom: bom.total,
    lineSoldPerMinute: sold,
    cashAfterMinute: p.cash,
  })
}

if (failures) {
  throw new Error(`${failures} check(s) failed`)
}
console.log('logic.check OK')
