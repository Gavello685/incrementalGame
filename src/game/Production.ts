import { COMPONENT_CATALOG } from './Components.ts'
import {
  deserializeBoard,
  serializeBoard,
  type BoardState,
  type SerializedBoard,
} from './Board.ts'
import {
  billOfMaterials,
  level,
  roundMoney,
  type GameProgress,
} from './Economy.ts'
import type { OrderSpec } from './Orders.ts'

/**
 * Every order you ship by hand becomes a blueprint. The assembly line builds
 * copies of a chosen blueprint and sells them wholesale: a cheaper layout
 * means more profit per unit, and fewer parts / joints means faster stations.
 */

export interface Blueprint {
  /** Product key (see OrderSpec.key). */
  key: string
  title: string
  /** Retail price of the hand-shipped order. */
  price: number
  board: SerializedBoard
  listBom: number
  stars: number
  parts: number
  joints: number
  traces: number
}

export const STAGES = ['feed', 'place', 'solder', 'qa', 'pack'] as const
export type Stage = (typeof STAGES)[number]

export const STAGE_LABEL: Record<Stage, string> = {
  feed: 'Feed blanks',
  place: 'Place parts',
  solder: 'Solder',
  qa: 'Test',
  pack: 'Pack & ship',
}

export interface Unit {
  id: number
  t: number
  need: number
  defective: boolean
}

export interface ProductionState {
  selected: string | null
  running: boolean
  stages: Array<Unit | null>
  scrapped: number
  earned: number
  status: string
  nextId: number
}

export type ProductionEvent =
  | { kind: 'sold'; amount: number; profit: number }
  | { kind: 'scrapped'; loss: number }

export function createProductionState(): ProductionState {
  return {
    selected: null,
    running: true,
    stages: STAGES.map(() => null),
    scrapped: 0,
    earned: 0,
    status: 'Idle',
    nextId: 1,
  }
}

export function makeBlueprint(
  spec: OrderSpec,
  board: BoardState,
  listBom: number,
  stars: number,
): Blueprint {
  let joints = 0
  for (const c of board.components) joints += COMPONENT_CATALOG[c.type].pins.length
  return {
    key: spec.key,
    title: spec.title,
    price: spec.price,
    board: serializeBoard(board),
    listBom,
    stars,
    parts: board.components.length,
    joints,
    traces: board.traces.length,
  }
}

/** Store the design if it's the first or cheapest for its order type. */
export function recordBlueprint(
  blueprints: Record<string, Blueprint>,
  bp: Blueprint,
): 'new' | 'improved' | 'kept' {
  const prev = blueprints[bp.key]
  if (!prev) {
    blueprints[bp.key] = bp
    return 'new'
  }
  if (bp.listBom < prev.listBom - 1e-6) {
    blueprints[bp.key] = { ...bp, title: prev.title }
    return 'improved'
  }
  return 'kept'
}

const boardCache = new Map<SerializedBoard, BoardState>()
function bpBoard(bp: Blueprint): BoardState {
  let b = boardCache.get(bp.board)
  if (!b) {
    b = deserializeBoard(bp.board)
    boardCache.set(bp.board, b)
  }
  return b
}

export function unitCost(progress: GameProgress, bp: Blueprint): number {
  return billOfMaterials(progress, bpBoard(bp)).total
}

export function salePrice(progress: GameProgress, bp: Blueprint): number {
  return roundMoney(bp.price * 0.75 * (1 + 0.1 * level(progress, 'sales_rep')))
}

export function stageTime(progress: GameProgress, bp: Blueprint, stage: Stage): number {
  const conveyor = Math.pow(0.7, level(progress, 'conveyor'))
  switch (stage) {
    case 'feed':
      return 1.6 * conveyor
    case 'place': {
      const pp = level(progress, 'pick_place')
      const perPart = pp === 0 ? 1.8 : 0.6 * Math.pow(0.75, pp - 1)
      return Math.max(0.4, bp.parts * perPart)
    }
    case 'solder': {
      const sf = level(progress, 'solder_float')
      return sf === 0
        ? Math.max(0.5, bp.joints * 0.7)
        : 2.4 * Math.pow(0.75, sf - 1)
    }
    case 'qa':
      return 3 * Math.pow(0.7, level(progress, 'qa_jig'))
    case 'pack':
      return 1.4 * conveyor
  }
}

export function defectRate(progress: GameProgress): number {
  const sf = level(progress, 'solder_float')
  return sf === 0 ? 0.08 : 0.03 * Math.pow(0.7, sf - 1)
}

export interface LineStats {
  cycle: number
  bottleneck: Stage
  perMinute: number
  unitCost: number
  sale: number
  profitPerMinute: number
}

export function lineStats(progress: GameProgress, bp: Blueprint): LineStats {
  let cycle = 0
  let bottleneck: Stage = 'feed'
  for (const s of STAGES) {
    const t = stageTime(progress, bp, s)
    if (t > cycle) {
      cycle = t
      bottleneck = s
    }
  }
  const perMinute = 60 / cycle
  const cost = unitCost(progress, bp)
  const sale = salePrice(progress, bp)
  const yieldRate = 1 - defectRate(progress)
  return {
    cycle,
    bottleneck,
    perMinute,
    unitCost: cost,
    sale,
    profitPerMinute: roundMoney(perMinute * (sale * yieldRate - cost)),
  }
}

export function tickProduction(
  prod: ProductionState,
  progress: GameProgress,
  blueprints: Record<string, Blueprint>,
  dt: number,
  rand: () => number = Math.random,
): ProductionEvent[] {
  const events: ProductionEvent[] = []
  if (level(progress, 'production_line') === 0) {
    prod.status = 'Not built'
    return events
  }
  const bp = prod.selected ? blueprints[prod.selected] : undefined
  if (!bp) {
    prod.status = 'Choose a blueprint'
    return events
  }

  for (const u of prod.stages) if (u) u.t += dt

  for (let i = STAGES.length - 1; i >= 0; i--) {
    const u = prod.stages[i]
    if (!u || u.t < u.need) continue
    const stage = STAGES[i]
    if (stage === 'qa' && u.defective) {
      prod.stages[i] = null
      prod.scrapped += 1
      events.push({ kind: 'scrapped', loss: unitCost(progress, bp) })
      continue
    }
    if (i === STAGES.length - 1) {
      const sale = salePrice(progress, bp)
      progress.cash = roundMoney(progress.cash + sale)
      progress.boardsProduced += 1
      prod.earned = roundMoney(prod.earned + sale)
      prod.stages[i] = null
      events.push({ kind: 'sold', amount: sale, profit: roundMoney(sale - unitCost(progress, bp)) })
      continue
    }
    if (prod.stages[i + 1] === null) {
      const next = STAGES[i + 1]
      prod.stages[i] = null
      u.t = 0
      u.need = stageTime(progress, bp, next)
      if (next === 'solder') u.defective = rand() < defectRate(progress)
      prod.stages[i + 1] = u
    }
  }

  if (!prod.running) {
    prod.status = 'Paused'
  } else if (prod.stages[0] === null) {
    const cost = unitCost(progress, bp)
    if (progress.cash >= cost) {
      progress.cash = roundMoney(progress.cash - cost)
      prod.stages[0] = {
        id: prod.nextId++,
        t: 0,
        need: stageTime(progress, bp, 'feed'),
        defective: false,
      }
      prod.status = 'Running'
    } else {
      prod.status = 'Waiting for cash to buy parts'
    }
  } else {
    prod.status = 'Running'
  }
  return events
}

/** Earnings while the tab was closed: steady-state rate, capped at 4 hours. */
export function offlineEarnings(
  progress: GameProgress,
  prod: ProductionState,
  blueprints: Record<string, Blueprint>,
  seconds: number,
): { boards: number; cash: number } {
  if (level(progress, 'production_line') === 0 || !prod.running) {
    return { boards: 0, cash: 0 }
  }
  const bp = prod.selected ? blueprints[prod.selected] : undefined
  if (!bp) return { boards: 0, cash: 0 }
  const s = lineStats(progress, bp)
  const secs = Math.min(seconds, 4 * 3600)
  const started = Math.floor(secs / s.cycle)
  const yieldRate = 1 - defectRate(progress)
  const boards = Math.floor(started * yieldRate)
  const cash = roundMoney(boards * s.sale - started * s.unitCost)
  if (cash <= 0) return { boards: 0, cash: 0 }
  return { boards, cash }
}
