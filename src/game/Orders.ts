import { COMPONENT_CATALOG, type ComponentId } from './Components.ts'
import { countTypes, type BoardState } from './Board.ts'
import { analyzeCircuit, type CircuitReport } from './Circuit.ts'
import { formatMoney, listPriceBom } from './Economy.ts'

export type Counts = Partial<Record<ComponentId, number>>

export interface OrderRequirement {
  /** Minimum count of each part on the board. */
  parts?: Counts
  /** Minimum number of working outputs of each type. */
  working?: Counts
  /** Working outputs of each type that are switch-controlled. */
  switched?: Counts
  /** Working outputs of each type driven by an MCU pin. */
  mcuDriven?: Counts
  /** A capacitor must sit across the battery. */
  filtered?: boolean
  /** Parts + copper at list price must not exceed this. */
  maxListBom?: number
}

export interface OrderTemplate {
  id: string
  title: string
  customer: string
  blurb: string
  /** Retail price paid when you hand-ship it. */
  price: number
  reputationGain: number
  minReputation: number
  /** Best known parts + copper cost at list price (3 stars). */
  par: number
  requirements: OrderRequirement
}

export interface ActiveOrder {
  instanceId: string
  templateId: string
}

export const ORDER_TEMPLATES: OrderTemplate[] = [
  {
    id: 'nightlight',
    title: 'LED Nightlight',
    customer: 'Nora Chen',
    blurb: 'One LED that glows. Battery → resistor → LED → back to the battery.',
    price: 14,
    reputationGain: 2,
    minReputation: 0,
    par: 5,
    requirements: { working: { led: 1 } },
  },
  {
    id: 'keychain',
    title: 'Keychain Light',
    customer: 'Pocket Goods Co.',
    blurb: 'A single lit LED on a strict budget. Keep the copper short.',
    price: 15,
    reputationGain: 2,
    minReputation: 1,
    par: 5,
    requirements: { working: { led: 1 }, maxListBom: 5.25 },
  },
  {
    id: 'twin_indicator',
    title: 'Twin Indicator',
    customer: 'OpsDeck',
    blurb: 'Two lit LEDs for a status panel. Both need current limiting.',
    price: 20,
    reputationGain: 3,
    minReputation: 3,
    par: 6,
    requirements: { working: { led: 2 } },
  },
  {
    id: 'filtered_supply',
    title: 'Filtered Lamp',
    customer: 'QuietRail Audio',
    blurb: 'A lit LED plus a capacitor across the battery to smooth the rail.',
    price: 24,
    reputationGain: 3,
    minReputation: 4,
    par: 6.5,
    requirements: { working: { led: 1 }, parts: { capacitor: 1 }, filtered: true },
  },
  {
    id: 'push_to_glow',
    title: 'Push-to-Glow',
    customer: 'Arcade Retro',
    blurb: 'An LED that only lights while the button is pressed.',
    price: 26,
    reputationGain: 4,
    minReputation: 6,
    par: 6.5,
    requirements: { working: { led: 1 }, switched: { led: 1 } },
  },
  {
    id: 'door_chime',
    title: 'Door Chime',
    customer: 'Hearth Hardware',
    blurb: 'A buzzer behind a doorbell button.',
    price: 28,
    reputationGain: 4,
    minReputation: 8,
    par: 7.5,
    requirements: { working: { buzzer: 1 }, switched: { buzzer: 1 } },
  },
  {
    id: 'night_alarm',
    title: 'Night Alarm',
    customer: 'Safe & Sound',
    blurb: 'A lit LED and a beeping buzzer, both always on.',
    price: 32,
    reputationGain: 5,
    minReputation: 10,
    par: 8,
    requirements: { working: { led: 1, buzzer: 1 } },
  },
  {
    id: 'smart_badge',
    title: 'Smart Badge',
    customer: 'ConfTech',
    blurb: 'A running MCU that drives an LED from one of its pins.',
    price: 45,
    reputationGain: 6,
    minReputation: 14,
    par: 11.5,
    requirements: {
      working: { microcontroller: 1, led: 1 },
      mcuDriven: { led: 1 },
    },
  },
  {
    id: 'party_blinker',
    title: 'Party Blinker',
    customer: 'Glowstick Events',
    blurb: 'An MCU driving two LEDs.',
    price: 58,
    reputationGain: 7,
    minReputation: 18,
    par: 12.75,
    requirements: {
      working: { microcontroller: 1, led: 2 },
      mcuDriven: { led: 2 },
    },
  },
]

export const TEMPLATE_BY_ID = new Map(ORDER_TEMPLATES.map((t) => [t.id, t]))

export function templateFor(order: ActiveOrder): OrderTemplate {
  return TEMPLATE_BY_ID.get(order.templateId) ?? ORDER_TEMPLATES[0]
}

/** Every part type an order cannot be built without. */
export function requiredParts(t: OrderTemplate): ComponentId[] {
  const set = new Set<ComponentId>()
  const r = t.requirements
  for (const counts of [r.parts, r.working, r.switched, r.mcuDriven]) {
    for (const id of Object.keys(counts ?? {}) as ComponentId[]) set.add(id)
  }
  if (r.switched) set.add('switch')
  if (r.filtered) set.add('capacitor')
  if (r.mcuDriven) set.add('microcontroller')
  set.add('battery')
  for (const id of set) {
    if (COMPONENT_CATALOG[id].kind === 'diode') set.add('resistor')
  }
  return [...set]
}

let orderSeq = 0

export function resetOrderSeq(value = 0): void {
  orderSeq = value
}

export function currentOrderSeq(): number {
  return orderSeq
}

export function createOrder(templateId: string): ActiveOrder {
  orderSeq += 1
  return { instanceId: `ord-${orderSeq}`, templateId }
}

export function availableTemplates(
  reputation: number,
  unlocked: ComponentId[],
): OrderTemplate[] {
  return ORDER_TEMPLATES.filter(
    (t) =>
      reputation >= t.minReputation &&
      requiredParts(t).every((p) => unlocked.includes(p)),
  )
}

export function pickNextOrder(
  reputation: number,
  unlocked: ComponentId[],
  excludeIds: string[] = [],
  rand: () => number = Math.random,
): ActiveOrder {
  const all = availableTemplates(reputation, unlocked)
  const pool = all.filter((t) => !excludeIds.includes(t.id))
  const use = pool.length ? pool : all.length ? all : [ORDER_TEMPLATES[0]]
  // Favour newer, better-paying work a little.
  const weights = use.map((t) => 1 + t.minReputation / 6)
  let roll = rand() * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < use.length; i++) {
    roll -= weights[i]
    if (roll <= 0) return createOrder(use[i].id)
  }
  return createOrder(use[use.length - 1].id)
}

export interface CheckItem {
  label: string
  ok: boolean
}

export interface OrderValidation {
  ok: boolean
  checks: CheckItem[]
  /** First problem, for short status messages. */
  problem: string | null
  circuit: CircuitReport
}

function countWhere(
  board: BoardState,
  circuit: CircuitReport,
  type: ComponentId,
  pred: (r: ReturnType<CircuitReport['parts']['get']> & object) => boolean,
): number {
  let n = 0
  for (const c of board.components) {
    if (c.type !== type) continue
    const r = circuit.parts.get(c.uid)
    if (r && pred(r)) n += 1
  }
  return n
}

export function validateOrder(
  board: BoardState,
  template: OrderTemplate,
  circuit: CircuitReport = analyzeCircuit(board),
): OrderValidation {
  const checks: CheckItem[] = []
  const counts = countTypes(board)
  const req = template.requirements
  const name = (id: ComponentId, n: number) =>
    `${n > 1 ? `${n}× ` : ''}${COMPONENT_CATALOG[id].name}`

  for (const [id, need] of Object.entries(req.parts ?? {}) as [ComponentId, number][]) {
    const have = counts.get(id) ?? 0
    checks.push({ label: `${name(id, need)} on the board (${have}/${need})`, ok: have >= need })
  }

  for (const [id, need] of Object.entries(req.working ?? {}) as [ComponentId, number][]) {
    const have = countWhere(board, circuit, id, (r) => r.working)
    const verb =
      COMPONENT_CATALOG[id].kind === 'diode'
        ? 'lit'
        : COMPONENT_CATALOG[id].kind === 'mcu'
          ? 'running'
          : 'beeping'
    checks.push({ label: `${name(id, need)} ${verb} (${have}/${need})`, ok: have >= need })
  }

  for (const [id, need] of Object.entries(req.switched ?? {}) as [ComponentId, number][]) {
    const have = countWhere(board, circuit, id, (r) => r.working && r.switched)
    checks.push({
      label: `${name(id, need)} controlled by a switch (${have}/${need})`,
      ok: have >= need,
    })
  }

  for (const [id, need] of Object.entries(req.mcuDriven ?? {}) as [ComponentId, number][]) {
    const have = countWhere(board, circuit, id, (r) => r.working && r.mcuDriven)
    checks.push({
      label: `${name(id, need)} driven by an MCU pin (${have}/${need})`,
      ok: have >= need,
    })
  }

  if (req.filtered) {
    const ok = [...circuit.parts.values()].some((r) => r.filtering)
    checks.push({ label: 'Capacitor across the battery', ok })
  }

  if (req.maxListBom !== undefined) {
    const cost = listPriceBom(board)
    checks.push({
      label: `Parts + copper ≤ ${formatMoney(req.maxListBom)} (now ${formatMoney(cost)})`,
      ok: cost <= req.maxListBom + 1e-6,
    })
  }

  // Universal quality rules.
  checks.push({ label: 'No short circuits', ok: !circuit.hasShort })

  let broken: string | null = null
  for (const c of board.components) {
    const r = circuit.parts.get(c.uid)
    if (!r) continue
    const def = COMPONENT_CATALOG[c.type]
    const bad =
      (def.isOutput && !r.working) || r.overdriven || (def.kind === 'capacitor' && r.reversed)
    if (bad && !broken) broken = `${def.name}: ${r.message}`
  }
  checks.push({
    label: broken ? `Every part works — ${broken}` : 'Every part works',
    ok: !broken,
  })

  const firstFail = checks.find((c) => !c.ok)
  return {
    ok: !firstFail && board.components.length > 0,
    checks,
    problem: firstFail ? firstFail.label : null,
    circuit,
  }
}
