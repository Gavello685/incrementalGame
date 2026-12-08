import {
  COMPONENT_CATALOG,
  DEFAULT_UNLOCKED,
  SYNERGY_RULES,
  type ComponentId,
} from './Components.ts'
import { countTypes, type BoardState } from './Board.ts'
import type { ActiveOrder, OrderValidation } from './Orders.ts'

export interface ShopItem {
  id: string
  kind: 'part' | 'slot' | 'automation'
  label: string
  description: string
  cost: number
  partId?: ComponentId
  minReputation?: number
}

export const SHOP_ITEMS: ShopItem[] = [
  {
    id: 'unlock_capacitor',
    kind: 'part',
    label: 'Capacitor',
    description: 'Unlock electrolytic caps for filter boards.',
    cost: 25,
    partId: 'capacitor',
  },
  {
    id: 'unlock_switch',
    kind: 'part',
    label: 'Tact Switch',
    description: 'Unlock switches for interactive boards.',
    cost: 40,
    partId: 'switch',
  },
  {
    id: 'unlock_buzzer',
    kind: 'part',
    label: 'Piezo Buzzer',
    description: 'Unlock buzzers for chime orders.',
    cost: 60,
    partId: 'buzzer',
    minReputation: 8,
  },
  {
    id: 'unlock_mcu',
    kind: 'part',
    label: 'Tiny MCU',
    description: 'Unlock microcontrollers for premium jobs.',
    cost: 120,
    partId: 'microcontroller',
    minReputation: 18,
  },
  {
    id: 'order_slot_2',
    kind: 'slot',
    label: '2nd Order Slot',
    description: 'Hold two customer orders at once.',
    cost: 50,
  },
  {
    id: 'auto_placer',
    kind: 'automation',
    label: 'Auto-Placer Cell',
    description: 'Linear fab cell that builds Nightlight boards slowly.',
    cost: 150,
    minReputation: 10,
  },
]

export interface SynergyHit {
  id: string
  name: string
  bonus: number
}

export function findSynergies(
  board: BoardState,
  reputation: number,
): SynergyHit[] {
  const counts = countTypes(board)
  const hits: SynergyHit[] = []
  for (const rule of SYNERGY_RULES) {
    if ((rule.minReputation ?? 0) > reputation) continue
    const ok = rule.required.every((id) => (counts.get(id) ?? 0) >= 1)
    if (ok) hits.push({ id: rule.id, name: rule.name, bonus: rule.bonus })
  }
  return hits
}

export function computePartValue(board: BoardState): number {
  let total = 0
  for (const c of board.components) {
    total += COMPONENT_CATALOG[c.type].baseValue
  }
  return total
}

export function computeShipPayout(
  board: BoardState,
  order: ActiveOrder,
  validation: OrderValidation,
  reputation: number,
): { credits: number; synergies: SynergyHit[]; qualityMult: number } {
  if (!validation.ok) {
    return { credits: 0, synergies: [], qualityMult: 0 }
  }

  const synergies = findSynergies(board, reputation)
  const synergyBonus = synergies.reduce((s, h) => s + h.bonus, 0)
  const parts = computePartValue(board)

  let qualityMult = 1
  if (!validation.connectivity.hasShort) qualityMult += 0.1
  if (validation.connectivity.unpoweredLoads.length === 0) qualityMult += 0.05
  // Neatness: fewer traces than a messy upper bound gets a tiny bump
  const traceCount = board.traces.length
  if (traceCount > 0 && traceCount <= 12) qualityMult += 0.05

  const raw = (order.basePay + parts + synergyBonus) * qualityMult
  return {
    credits: Math.round(raw),
    synergies,
    qualityMult,
  }
}

export interface GameProgress {
  credits: number
  reputation: number
  unlockedParts: ComponentId[]
  orderSlots: number
  purchased: string[]
  boardsShipped: number
  automationOwned: boolean
  automationEnabled: boolean
}

export function createProgress(): GameProgress {
  return {
    credits: 0,
    reputation: 0,
    unlockedParts: [...DEFAULT_UNLOCKED],
    orderSlots: 1,
    purchased: [],
    boardsShipped: 0,
    automationOwned: false,
    automationEnabled: false,
  }
}

export function canAfford(progress: GameProgress, item: ShopItem): boolean {
  if (progress.purchased.includes(item.id)) return false
  if ((item.minReputation ?? 0) > progress.reputation) return false
  return progress.credits >= item.cost
}

export function purchaseItem(
  progress: GameProgress,
  item: ShopItem,
): { ok: boolean; message: string } {
  if (progress.purchased.includes(item.id)) {
    return { ok: false, message: 'Already owned' }
  }
  if ((item.minReputation ?? 0) > progress.reputation) {
    return { ok: false, message: 'Need more reputation' }
  }
  if (progress.credits < item.cost) {
    return { ok: false, message: 'Not enough credits' }
  }

  progress.credits -= item.cost
  progress.purchased.push(item.id)

  if (item.kind === 'part' && item.partId) {
    if (!progress.unlockedParts.includes(item.partId)) {
      progress.unlockedParts.push(item.partId)
    }
  }
  if (item.kind === 'slot') {
    progress.orderSlots = Math.max(progress.orderSlots, 2)
  }
  if (item.kind === 'automation') {
    progress.automationOwned = true
    progress.automationEnabled = true
  }

  return { ok: true, message: `Purchased ${item.label}` }
}
