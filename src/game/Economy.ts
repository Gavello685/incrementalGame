import {
  ALL_COMPONENTS,
  COMPONENT_CATALOG,
  DEFAULT_UNLOCKED,
  FAMILY_ORDER,
  familyOf,
  type ComponentId,
} from './Components.ts'
import { countTypes, type BoardState } from './Board.ts'

export type UpgradeCategory = 'parts' | 'workshop' | 'production'

export interface UpgradeDef {
  id: string
  category: UpgradeCategory
  name: string
  /** Describes the effect at a given (next) level. */
  describe: (nextLevel: number) => string
  baseCost: number
  costGrowth: number
  maxLevel: number
  minReputation: number
  requires?: string[]
  partIds?: ComponentId[]
}

export const UPGRADES: UpgradeDef[] = [
  // ── Parts licenses ────────────────────────────────────────────
  {
    id: 'lic_resistor_kit',
    category: 'parts',
    name: 'Resistor Kit',
    describe: () => '47Ω and 2.2kΩ resistors for finer tuning.',
    baseCost: 30,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 1,
    partIds: ['res_47', 'res_2k2'],
  },
  {
    id: 'lic_aaa',
    category: 'parts',
    name: 'AAA Battery Packs',
    describe: () => '4.5V packs: enough voltage for blue and white LEDs, or two reds in series.',
    baseCost: 45,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 2,
    partIds: ['bat_aaa3'],
  },
  {
    id: 'lic_led_colors',
    category: 'parts',
    name: 'Colour LEDs',
    describe: () => 'Yellow, blue and white LEDs. Blue and white need over 3V.',
    baseCost: 55,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 3,
    partIds: ['led_yellow', 'led_blue', 'led_white'],
  },
  {
    id: 'lic_switch',
    category: 'parts',
    name: 'Tact Switches',
    describe: () => 'Push buttons: lamps, doorbells and logic puzzles.',
    baseCost: 60,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 4,
    partIds: ['switch'],
  },
  {
    id: 'lic_capacitor',
    category: 'parts',
    name: 'Capacitors',
    describe: () => '0.1µF ceramics and 100µF electrolytics for filtered supplies.',
    baseCost: 60,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 5,
    partIds: ['cap_cer', 'cap_elec'],
  },
  {
    id: 'lic_9v',
    category: 'parts',
    name: '9V Batteries',
    describe: () => '9V with a snap clip: long LED strings, but too much for an MCU.',
    baseCost: 75,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 5,
    partIds: ['bat_9v'],
  },
  {
    id: 'lic_buzzer',
    category: 'parts',
    name: 'Active Buzzers',
    describe: () => 'Buzzers for chimes and alarms (2.5–6.5V).',
    baseCost: 80,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 6,
    partIds: ['buzzer'],
  },
  {
    id: 'lic_mcu',
    category: 'parts',
    name: 'Tiny MCUs',
    describe: () => 'Microcontrollers that blink outputs from their pins.',
    baseCost: 160,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 11,
    partIds: ['mcu'],
  },
  // ── Workshop ─────────────────────────────────────────────────
  {
    id: 'order_slot',
    category: 'workshop',
    name: 'Order Desk',
    describe: (n) => `Hold ${n + 1} customer orders at once.`,
    baseCost: 50,
    costGrowth: 3,
    maxLevel: 2,
    minReputation: 3,
  },
  {
    id: 'supplier',
    category: 'workshop',
    name: 'Supplier Contract',
    describe: (n) => `Parts cost ${n * 8}% less (bench and line).`,
    baseCost: 60,
    costGrowth: 1.8,
    maxLevel: 5,
    minReputation: 5,
  },
  {
    id: 'big_board',
    category: 'workshop',
    name: 'Large Protoboards',
    describe: () => 'Work on a 10×8 board — more room to route. Blanks cost a bit more.',
    baseCost: 120,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 8,
  },
  {
    id: 'pcb_fab',
    category: 'workshop',
    name: 'In-house PCB Etching',
    describe: () => 'Etch your own blanks: board cost drops by 60%.',
    baseCost: 320,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 16,
    requires: ['production_line'],
  },
  // ── Production ───────────────────────────────────────────────
  {
    id: 'production_line',
    category: 'production',
    name: 'Assembly Line',
    describe: () =>
      'A conveyor and an apprentice who hand-builds copies of your shipped designs.',
    baseCost: 120,
    costGrowth: 1,
    maxLevel: 1,
    minReputation: 6,
  },
  {
    id: 'pick_place',
    category: 'production',
    name: 'Pick & Place Machine',
    describe: (n) =>
      n === 1
        ? 'Robot gantry places parts 3× faster than the apprentice.'
        : `Faster head: placement ${Math.round(100 / Math.pow(0.75, n - 1))}% speed.`,
    baseCost: 200,
    costGrowth: 1.9,
    maxLevel: 5,
    minReputation: 9,
    requires: ['production_line'],
  },
  {
    id: 'solder_float',
    category: 'production',
    name: 'Solder Float',
    describe: (n) =>
      n === 1
        ? 'Dip-solder every joint at once. Fewer bad joints.'
        : `Hotter pot, better flux: ${Math.round(100 / Math.pow(0.75, n - 1))}% speed.`,
    baseCost: 180,
    costGrowth: 1.9,
    maxLevel: 5,
    minReputation: 9,
    requires: ['production_line'],
  },
  {
    id: 'qa_jig',
    category: 'production',
    name: 'Test Jig',
    describe: (n) => `Bed-of-nails tester: QA ${Math.round(100 / Math.pow(0.7, n))}% speed.`,
    baseCost: 150,
    costGrowth: 1.8,
    maxLevel: 4,
    minReputation: 8,
    requires: ['production_line'],
  },
  {
    id: 'conveyor',
    category: 'production',
    name: 'Faster Conveyor',
    describe: (n) => `Feed and packing ${Math.round(100 / Math.pow(0.7, n))}% speed.`,
    baseCost: 100,
    costGrowth: 1.8,
    maxLevel: 3,
    minReputation: 7,
    requires: ['production_line'],
  },
  {
    id: 'sales_rep',
    category: 'production',
    name: 'Sales Rep',
    describe: (n) => `Wholesale price +${n * 10}%.`,
    baseCost: 150,
    costGrowth: 2,
    maxLevel: 5,
    minReputation: 12,
    requires: ['production_line'],
  },
]

export const UPGRADE_BY_ID = new Map(UPGRADES.map((u) => [u.id, u]))

export interface GameProgress {
  cash: number
  reputation: number
  boardsShipped: number
  /** Boards built by the production line (lifetime). */
  boardsProduced: number
  levels: Record<string, number>
}

export function createProgress(): GameProgress {
  return {
    cash: 0,
    reputation: 0,
    boardsShipped: 0,
    boardsProduced: 0,
    levels: {},
  }
}

export function level(progress: GameProgress, id: string): number {
  return progress.levels[id] ?? 0
}

export function unlockedParts(progress: GameProgress): ComponentId[] {
  const out = new Set<ComponentId>(DEFAULT_UNLOCKED)
  for (const u of UPGRADES) {
    if (u.partIds && level(progress, u.id) > 0) for (const id of u.partIds) out.add(id)
  }
  // Catalog order, grouped by family.
  return ALL_COMPONENTS.filter((id) => out.has(id)).sort(
    (a, b) => FAMILY_ORDER.indexOf(familyOf(a)) - FAMILY_ORDER.indexOf(familyOf(b)),
  )
}

export function orderSlots(progress: GameProgress): number {
  return 1 + level(progress, 'order_slot')
}

export function benchBoardSize(progress: GameProgress): { w: number; h: number } {
  return level(progress, 'big_board') > 0 ? { w: 10, h: 8 } : { w: 8, h: 6 }
}

export function upgradeCost(def: UpgradeDef, currentLevel: number): number {
  return Math.round(def.baseCost * Math.pow(def.costGrowth, currentLevel))
}

export type UpgradeState =
  | { kind: 'maxed' }
  | { kind: 'locked'; reason: string }
  | { kind: 'available'; cost: number; affordable: boolean }

export function upgradeState(progress: GameProgress, def: UpgradeDef): UpgradeState {
  const lvl = level(progress, def.id)
  if (lvl >= def.maxLevel) return { kind: 'maxed' }
  for (const req of def.requires ?? []) {
    if (level(progress, req) === 0) {
      return { kind: 'locked', reason: `Needs ${UPGRADE_BY_ID.get(req)?.name}` }
    }
  }
  if (progress.reputation < def.minReputation) {
    return { kind: 'locked', reason: `Reputation ${def.minReputation}` }
  }
  const cost = upgradeCost(def, lvl)
  return { kind: 'available', cost, affordable: progress.cash >= cost }
}

export function purchaseUpgrade(
  progress: GameProgress,
  id: string,
): { ok: boolean; message: string } {
  const def = UPGRADE_BY_ID.get(id)
  if (!def) return { ok: false, message: 'Unknown upgrade' }
  const st = upgradeState(progress, def)
  if (st.kind === 'maxed') return { ok: false, message: 'Already maxed' }
  if (st.kind === 'locked') return { ok: false, message: st.reason }
  if (!st.affordable) return { ok: false, message: 'Not enough cash' }
  progress.cash = roundMoney(progress.cash - st.cost)
  progress.levels[id] = level(progress, id) + 1
  const lvl = progress.levels[id]
  return {
    ok: true,
    message: def.maxLevel > 1 ? `${def.name} → level ${lvl}` : `Bought ${def.name}`,
  }
}

// ── Costs ──────────────────────────────────────────────────────

export const TRACE_COST = 0.25

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100
}

export function formatMoney(n: number): string {
  const sign = n < 0 ? '−' : ''
  const abs = Math.abs(n)
  if (abs >= 10000) return `${sign}$${(abs / 1000).toFixed(1)}k`
  return `${sign}$${abs.toFixed(2)}`
}

export function partCost(progress: GameProgress, id: ComponentId): number {
  const discount = 1 - 0.08 * level(progress, 'supplier')
  return roundMoney(COMPONENT_CATALOG[id].unitCost * discount)
}

export function blankCost(progress: GameProgress, width: number, height: number): number {
  const area = width * height
  const base = area <= 30 ? 1.5 : area <= 48 ? 2 : 3
  const fab = level(progress, 'pcb_fab') > 0 ? 0.4 : 1
  return roundMoney(base * fab)
}

export interface BomLine {
  label: string
  qty: number
  unit: number
  total: number
}

export interface Bom {
  lines: BomLine[]
  total: number
}

export function billOfMaterials(progress: GameProgress, board: BoardState): Bom {
  const lines: BomLine[] = []
  const blank = blankCost(progress, board.width, board.height)
  lines.push({
    label: `Blank ${board.width}×${board.height} board`,
    qty: 1,
    unit: blank,
    total: blank,
  })
  const counts = [...countTypes(board)].sort(
    (a, b) => FAMILY_ORDER.indexOf(familyOf(a[0])) - FAMILY_ORDER.indexOf(familyOf(b[0])),
  )
  for (const [id, qty] of counts) {
    const unit = partCost(progress, id)
    lines.push({
      label: COMPONENT_CATALOG[id].name,
      qty,
      unit,
      total: roundMoney(unit * qty),
    })
  }
  if (board.traces.length) {
    lines.push({
      label: 'Copper traces',
      qty: board.traces.length,
      unit: TRACE_COST,
      total: roundMoney(TRACE_COST * board.traces.length),
    })
  }
  return { lines, total: roundMoney(lines.reduce((s, l) => s + l.total, 0)) }
}

/**
 * Star rating against the order's par cost (measured at list prices so
 * supplier discounts don't make stars trivial). The blank board is left
 * out so a larger protoboard isn't penalised.
 */
export function listPriceBom(board: BoardState): number {
  let total = board.traces.length * TRACE_COST
  for (const c of board.components) total += COMPONENT_CATALOG[c.type].unitCost
  return roundMoney(total)
}

export function starsFor(listBom: number, par: number): 1 | 2 | 3 {
  if (listBom <= par + 1e-6) return 3
  if (listBom <= par * 1.3 + 1e-6) return 2
  return 1
}
