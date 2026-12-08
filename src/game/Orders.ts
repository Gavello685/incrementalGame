import {
  COMPONENT_CATALOG,
  type ComponentId,
  type ComponentTag,
} from './Components.ts'
import {
  analyzeConnectivity,
  countTypes,
  type BoardState,
} from './Board.ts'

export interface OrderRequirement {
  /** Exact component counts required (minimum). */
  parts?: Partial<Record<ComponentId, number>>
  /** Must power at least one load of these types (if listed). */
  poweredLoads?: ComponentId[]
  /** Require closed circuit: all loads powered. */
  requirePoweredLoads?: boolean
  /** Forbid battery shorts. */
  forbidShorts?: boolean
  /** Must include at least one of each tag. */
  tags?: ComponentTag[]
}

export interface OrderTemplate {
  id: string
  title: string
  customer: string
  blurb: string
  basePay: number
  reputationGain: number
  minReputation: number
  requirements: OrderRequirement
}

export interface ActiveOrder {
  instanceId: string
  templateId: string
  title: string
  customer: string
  blurb: string
  basePay: number
  reputationGain: number
  requirements: OrderRequirement
}

export const ORDER_TEMPLATES: OrderTemplate[] = [
  {
    id: 'nightlight',
    title: 'LED Nightlight',
    customer: 'Nora Chen',
    blurb: 'Simple glow circuit: battery, resistor, and an LED — powered.',
    basePay: 18,
    reputationGain: 2,
    minReputation: 0,
    requirements: {
      parts: { battery: 1, resistor: 1, led: 1 },
      requirePoweredLoads: true,
      forbidShorts: true,
    },
  },
  {
    id: 'status_lamp',
    title: 'Status Lamp',
    customer: 'ByteCart Labs',
    blurb: 'Powered LED indicator. Resistor recommended; no shorts.',
    basePay: 14,
    reputationGain: 1,
    minReputation: 0,
    requirements: {
      parts: { battery: 1, led: 1 },
      poweredLoads: ['led'],
      forbidShorts: true,
    },
  },
  {
    id: 'filtered_supply',
    title: 'Filtered Supply',
    customer: 'QuietRail Audio',
    blurb: 'Battery with a smoothing capacitor on the rail.',
    basePay: 28,
    reputationGain: 3,
    minReputation: 4,
    requirements: {
      parts: { battery: 1, capacitor: 1 },
      forbidShorts: true,
      tags: ['power', 'passive'],
    },
  },
  {
    id: 'push_to_glow',
    title: 'Push-to-Glow',
    customer: 'Arcade Retro',
    blurb: 'Switch + LED novelty board. Must light when wired.',
    basePay: 36,
    reputationGain: 4,
    minReputation: 8,
    requirements: {
      parts: { battery: 1, switch: 1, led: 1 },
      requirePoweredLoads: true,
      forbidShorts: true,
    },
  },
  {
    id: 'door_chime',
    title: 'Door Chime',
    customer: 'Hearth Hardware',
    blurb: 'Battery-powered piezo buzzer module.',
    basePay: 42,
    reputationGain: 4,
    minReputation: 12,
    requirements: {
      parts: { battery: 1, buzzer: 1 },
      poweredLoads: ['buzzer'],
      forbidShorts: true,
    },
  },
  {
    id: 'smart_badge',
    title: 'Smart Badge',
    customer: 'ConfTech',
    blurb: 'MCU + LED badge. Premium if cleanly powered.',
    basePay: 70,
    reputationGain: 6,
    minReputation: 20,
    requirements: {
      parts: { battery: 1, microcontroller: 1, led: 1 },
      requirePoweredLoads: true,
      forbidShorts: true,
    },
  },
  {
    id: 'dual_indicator',
    title: 'Dual Indicator',
    customer: 'OpsDeck',
    blurb: 'Two powered LEDs with current limiting.',
    basePay: 48,
    reputationGain: 5,
    minReputation: 15,
    requirements: {
      parts: { battery: 1, resistor: 1, led: 2 },
      requirePoweredLoads: true,
      forbidShorts: true,
    },
  },
  {
    id: 'starter_kit',
    title: 'Maker Starter',
    customer: 'Community Workshop',
    blurb: 'Any working powered output — teach the basics.',
    basePay: 12,
    reputationGain: 1,
    minReputation: 0,
    requirements: {
      parts: { battery: 1 },
      requirePoweredLoads: true,
      forbidShorts: true,
      tags: ['power', 'output'],
    },
  },
]

let orderSeq = 0

export function resetOrderSeq(value = 0): void {
  orderSeq = value
}

export function createOrderFromTemplate(template: OrderTemplate): ActiveOrder {
  orderSeq += 1
  return {
    instanceId: `ord-${orderSeq}`,
    templateId: template.id,
    title: template.title,
    customer: template.customer,
    blurb: template.blurb,
    basePay: template.basePay,
    reputationGain: template.reputationGain,
    requirements: template.requirements,
  }
}

export function availableTemplates(reputation: number): OrderTemplate[] {
  return ORDER_TEMPLATES.filter((t) => reputation >= t.minReputation)
}

export function pickNextOrder(
  reputation: number,
  excludeIds: string[] = [],
): ActiveOrder {
  const pool = availableTemplates(reputation).filter(
    (t) => !excludeIds.includes(t.id),
  )
  const use = pool.length ? pool : availableTemplates(reputation)
  const template = use[Math.floor(Math.random() * use.length)] ?? ORDER_TEMPLATES[0]
  return createOrderFromTemplate(template)
}

export interface ValidationIssue {
  code: string
  message: string
}

export interface OrderValidation {
  ok: boolean
  issues: ValidationIssue[]
  connectivity: ReturnType<typeof analyzeConnectivity>
}

export function validateOrder(
  board: BoardState,
  order: ActiveOrder,
): OrderValidation {
  const issues: ValidationIssue[] = []
  const connectivity = analyzeConnectivity(board)
  const counts = countTypes(board)
  const req = order.requirements

  if (req.parts) {
    for (const [id, need] of Object.entries(req.parts) as Array<
      [ComponentId, number]
    >) {
      const have = counts.get(id) ?? 0
      if (have < need) {
        issues.push({
          code: 'missing_part',
          message: `Need ${need}× ${COMPONENT_CATALOG[id].name} (have ${have})`,
        })
      }
    }
  }

  if (req.tags) {
    const present = new Set<ComponentTag>()
    for (const c of board.components) {
      for (const tag of COMPONENT_CATALOG[c.type].tags) present.add(tag)
    }
    for (const tag of req.tags) {
      if (!present.has(tag)) {
        issues.push({
          code: 'missing_tag',
          message: `Board needs a ${tag} component`,
        })
      }
    }
  }

  if (req.forbidShorts !== false && connectivity.hasShort) {
    issues.push({
      code: 'short',
      message: 'Battery short detected — fix your traces',
    })
  }

  if (req.requirePoweredLoads) {
    if (!connectivity.hasPower) {
      issues.push({ code: 'no_power', message: 'Add a power source' })
    }
    if (connectivity.unpoweredLoads.length > 0 || connectivity.poweredLoads.length === 0) {
      issues.push({
        code: 'unpowered',
        message: 'All loads must be powered by a closed circuit',
      })
    }
  }

  if (req.poweredLoads) {
    for (const load of req.poweredLoads) {
      if (!connectivity.poweredLoads.includes(load)) {
        issues.push({
          code: 'load_dark',
          message: `${COMPONENT_CATALOG[load].name} must be powered`,
        })
      }
    }
  }

  return { ok: issues.length === 0, issues, connectivity }
}

/** Simple auto-build recipe for automation of the nightlight order. */
export interface AutoRecipeStep {
  type: ComponentId
  origin: { x: number; y: number }
}

export interface AutoRecipe {
  orderTemplateId: string
  steps: AutoRecipeStep[]
  traces: Array<{ a: { x: number; y: number }; b: { x: number; y: number } }>
}

/** Manual layout that powers LED without a battery short on traces. */
export const NIGHTLIGHT_RECIPE: AutoRecipe = {
  orderTemplateId: 'nightlight',
  steps: [
    { type: 'battery', origin: { x: 1, y: 1 } },
    { type: 'resistor', origin: { x: 3, y: 1 } },
    { type: 'led', origin: { x: 5, y: 0 } },
  ],
  traces: [
    { a: { x: 2, y: 1 }, b: { x: 3, y: 1 } },
    { a: { x: 4, y: 1 }, b: { x: 5, y: 1 } },
    { a: { x: 5, y: 0 }, b: { x: 4, y: 0 } },
    { a: { x: 4, y: 0 }, b: { x: 3, y: 0 } },
    { a: { x: 3, y: 0 }, b: { x: 2, y: 0 } },
    { a: { x: 2, y: 0 }, b: { x: 1, y: 0 } },
    { a: { x: 1, y: 0 }, b: { x: 1, y: 1 } },
  ],
}
