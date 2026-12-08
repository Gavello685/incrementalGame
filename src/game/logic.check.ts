/**
 * Lightweight logic check runnable via: npx tsx src/game/logic.check.ts
 * Not part of the browser bundle.
 */
import {
  addTrace,
  analyzeConnectivity,
  createBoard,
  placeComponent,
} from './Board.ts'
import { createOrderFromTemplate, ORDER_TEMPLATES, validateOrder } from './Orders.ts'
import { computeShipPayout, createProgress, purchaseItem, SHOP_ITEMS } from './Economy.ts'
import { createAutomationState, tickAutomation } from './Automation.ts'
import { NIGHTLIGHT_RECIPE } from './Orders.ts'

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg)
}

const board = createBoard()
placeComponent(board, 'battery', { x: 1, y: 1 })
placeComponent(board, 'resistor', { x: 3, y: 1 })
placeComponent(board, 'led', { x: 5, y: 0 })
for (const t of NIGHTLIGHT_RECIPE.traces) addTrace(board, t.a, t.b)

const conn = analyzeConnectivity(board)
assert(!conn.hasShort, 'expected no short')
assert(conn.poweredLoads.includes('led'), 'LED should be powered')

const order = createOrderFromTemplate(ORDER_TEMPLATES.find((t) => t.id === 'nightlight')!)
const validation = validateOrder(board, order)
assert(validation.ok, `order should validate: ${validation.issues.map((i) => i.message).join('; ')}`)

const progress = createProgress()
const payout = computeShipPayout(board, order, validation, progress.reputation)
assert(payout.credits > 0, 'payout should be positive')
assert(payout.synergies.some((s) => s.id === 'blinky'), 'blinky synergy expected')

const cap = SHOP_ITEMS.find((i) => i.id === 'unlock_capacitor')!
progress.credits = 100
const buy = purchaseItem(progress, cap)
assert(buy.ok, 'should buy capacitor')
assert(progress.unlockedParts.includes('capacitor'), 'capacitor unlocked')

const auto = createAutomationState()
progress.automationOwned = true
progress.automationEnabled = true
let earned = 0
for (let i = 0; i < 500; i++) {
  earned += tickAutomation(auto, progress, 0.25)
}
assert(auto.boardsProduced > 0, 'automation should produce boards')
assert(earned > 0, 'automation should pay')

console.log('logic.check OK', {
  payout: payout.credits,
  synergies: payout.synergies.map((s) => s.id),
  autoBoards: auto.boardsProduced,
  earned,
})
