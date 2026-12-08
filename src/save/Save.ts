import {
  createBoard,
  deserializeBoard,
  serializeBoard,
  type BoardState,
  type SerializedBoard,
} from '../game/Board.ts'
import { createProgress, type GameProgress } from '../game/Economy.ts'
import {
  resetOrderSeq,
  TEMPLATE_BY_ID,
  type ActiveOrder,
} from '../game/Orders.ts'
import {
  createProductionState,
  STAGES,
  type Blueprint,
  type ProductionState,
} from '../game/Production.ts'

const SAVE_KEY = 'blinky-bench-v2'
const LEGACY_KEY = 'pcb-workbench-v1'

export interface SaveData {
  version: 2
  progress: GameProgress
  board: SerializedBoard
  orders: ActiveOrder[]
  activeOrderId: string | null
  blueprints: Record<string, Blueprint>
  production: Pick<ProductionState, 'selected' | 'running' | 'scrapped' | 'earned'>
  savedAt: number
}

export interface GameSnapshot {
  progress: GameProgress
  board: BoardState
  orders: ActiveOrder[]
  activeOrderId: string | null
  blueprints: Record<string, Blueprint>
  production: ProductionState
}

export function buildSavePayload(s: GameSnapshot): SaveData {
  return {
    version: 2,
    progress: structuredClone(s.progress),
    board: serializeBoard(s.board),
    orders: structuredClone(s.orders),
    activeOrderId: s.activeOrderId,
    blueprints: structuredClone(s.blueprints),
    production: {
      selected: s.production.selected,
      running: s.production.running,
      scrapped: s.production.scrapped,
      earned: s.production.earned,
    },
    savedAt: Date.now(),
  }
}

export function saveGame(data: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data))
  } catch {
    /* storage full or blocked: nothing useful to do */
  }
}

interface LegacySave {
  version: 1
  progress: {
    credits?: number
    reputation?: number
    boardsShipped?: number
    purchased?: string[]
  }
}

/** Carry reputation, licences and some cash over from the first prototype. */
function migrateV1(old: LegacySave): SaveData {
  const progress = createProgress()
  progress.reputation = old.progress?.reputation ?? 0
  progress.boardsShipped = old.progress?.boardsShipped ?? 0
  progress.cash = Math.min(old.progress?.credits ?? 0, 250)
  const map: Record<string, string> = {
    unlock_capacitor: 'lic_capacitor',
    unlock_switch: 'lic_switch',
    unlock_buzzer: 'lic_buzzer',
    unlock_mcu: 'lic_mcu',
    order_slot_2: 'order_slot',
  }
  for (const p of old.progress?.purchased ?? []) {
    if (map[p]) progress.levels[map[p]] = 1
  }
  return {
    version: 2,
    progress,
    board: serializeBoard(createBoard()),
    orders: [],
    activeOrderId: null,
    blueprints: {},
    production: { selected: null, running: true, scrapped: 0, earned: 0 },
    savedAt: Date.now(),
  }
}

export function loadGame(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as SaveData
      if (parsed.version === 2) return parsed
    }
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy) {
      const parsed = JSON.parse(legacy) as LegacySave
      if (parsed.version === 1) {
        localStorage.removeItem(LEGACY_KEY)
        return migrateV1(parsed)
      }
    }
  } catch {
    /* corrupt save: start fresh */
  }
  return null
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY)
    localStorage.removeItem(LEGACY_KEY)
  } catch {
    /* storage unavailable (private mode / sandbox) */
  }
}

export function restoreFromSave(data: SaveData): GameSnapshot {
  const progress: GameProgress = {
    ...createProgress(),
    ...data.progress,
    levels: { ...(data.progress.levels ?? {}) },
  }
  const board = deserializeBoard(data.board)
  const orders = (data.orders ?? []).filter((o) => TEMPLATE_BY_ID.has(o.templateId))

  let maxOrd = 0
  for (const o of orders) {
    const n = Number(String(o.instanceId).replace(/\D/g, ''))
    if (!Number.isNaN(n)) maxOrd = Math.max(maxOrd, n)
  }
  resetOrderSeq(maxOrd)

  const blueprints: Record<string, Blueprint> = {}
  for (const [id, bp] of Object.entries(data.blueprints ?? {})) {
    if (TEMPLATE_BY_ID.has(id)) blueprints[id] = bp
  }

  const production = createProductionState()
  production.selected =
    data.production?.selected && blueprints[data.production.selected]
      ? data.production.selected
      : null
  production.running = data.production?.running ?? true
  production.scrapped = data.production?.scrapped ?? 0
  production.earned = data.production?.earned ?? 0
  production.stages = STAGES.map(() => null)

  return {
    progress,
    board,
    orders,
    activeOrderId: orders.some((o) => o.instanceId === data.activeOrderId)
      ? data.activeOrderId
      : null,
    blueprints,
    production,
  }
}
