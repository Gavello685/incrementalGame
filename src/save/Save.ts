import type { SerializedBoard } from '../game/Board.ts'
import { createProgress, ensureStock, type GameProgress } from '../game/Economy.ts'
import { resetOrderSeq, type ActiveOrder } from '../game/Orders.ts'
import {
  createProductionState,
  STAGES,
  type Blueprint,
  type ProductionState,
} from '../game/Production.ts'

const SAVE_KEY = 'blinky-bench-v3'
const V2_KEY = 'blinky-bench-v2'
const LEGACY_KEY = 'pcb-workbench-v1'

export interface SaveData {
  version: 3
  progress: GameProgress
  /** Orders carry their own spec and work-in-progress board. */
  orders: ActiveOrder[]
  activeOrderId: string | null
  blueprints: Record<string, Blueprint>
  production: Pick<ProductionState, 'selected' | 'running' | 'scrapped' | 'earned'>
  /** Recently offered product keys (to keep the job board varied). */
  recent: string[]
  savedAt: number
}

export interface GameSnapshot {
  progress: GameProgress
  orders: ActiveOrder[]
  activeOrderId: string | null
  blueprints: Record<string, Blueprint>
  production: ProductionState
  recent: string[]
}

export function buildSavePayload(s: GameSnapshot): SaveData {
  return {
    version: 3,
    progress: structuredClone(s.progress),
    orders: structuredClone(s.orders),
    activeOrderId: s.activeOrderId,
    blueprints: structuredClone(s.blueprints),
    production: {
      selected: s.production.selected,
      running: s.production.running,
      scrapped: s.production.scrapped,
      earned: s.production.earned,
    },
    recent: [...s.recent],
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

// ── Migrations ────────────────────────────────────────────────

interface V1Save {
  version: 1
  progress: { credits?: number; reputation?: number; boardsShipped?: number; purchased?: string[] }
}

interface V2Blueprint {
  templateId: string
  board: SerializedBoard
  listBom: number
  stars: number
  parts: number
  joints: number
  traces: number
}

interface V2Save {
  version: 2
  progress: GameProgress
  blueprints?: Record<string, V2Blueprint>
  production?: { selected: string | null; running: boolean; scrapped: number; earned: number }
  savedAt: number
}

/** Titles and prices of the first job list, so old blueprints keep selling. */
const V2_JOBS: Record<string, [string, number]> = {
  nightlight: ['LED Nightlight', 14],
  keychain: ['Keychain Light', 15],
  twin_indicator: ['Twin Indicator', 20],
  filtered_supply: ['Filtered Lamp', 24],
  push_to_glow: ['Push-to-Glow', 26],
  door_chime: ['Door Chime', 28],
  night_alarm: ['Night Alarm', 32],
  smart_badge: ['Smart Badge', 45],
  party_blinker: ['Party Blinker', 58],
}

function emptyV3(progress: GameProgress): SaveData {
  return {
    version: 3,
    progress,
    orders: [],
    activeOrderId: null,
    blueprints: {},
    production: { selected: null, running: true, scrapped: 0, earned: 0 },
    recent: [],
    savedAt: Date.now(),
  }
}

function migrateV1(old: V1Save): SaveData {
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
  return emptyV3(progress)
}

/** Keep progress, licences and blueprints; the job board is rebuilt. */
function migrateV2(old: V2Save): SaveData {
  const progress: GameProgress = {
    ...createProgress(),
    ...old.progress,
    levels: { ...(old.progress?.levels ?? {}) },
  }
  const data = emptyV3(progress)
  for (const [id, bp] of Object.entries(old.blueprints ?? {})) {
    const [title, price] = V2_JOBS[id] ?? [id, 15]
    data.blueprints[id] = {
      key: id,
      title,
      price,
      board: bp.board,
      listBom: bp.listBom,
      stars: bp.stars,
      parts: bp.parts,
      joints: bp.joints,
      traces: bp.traces,
    }
  }
  if (old.production) {
    data.production = { ...old.production }
    if (old.production.selected && !data.blueprints[old.production.selected]) data.production.selected = null
  }
  data.savedAt = old.savedAt ?? Date.now()
  return data
}

export function loadGame(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as SaveData
      if (parsed.version === 3) return parsed
    }
    const v2 = localStorage.getItem(V2_KEY)
    if (v2) {
      const parsed = JSON.parse(v2) as V2Save
      if (parsed.version === 2) return migrateV2(parsed)
    }
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy) {
      const parsed = JSON.parse(legacy) as V1Save
      if (parsed.version === 1) return migrateV1(parsed)
    }
  } catch {
    /* corrupt save: start fresh */
  }
  return null
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY)
    localStorage.removeItem(V2_KEY)
    localStorage.removeItem(LEGACY_KEY)
  } catch {
    /* storage unavailable (private mode / sandbox) */
  }
}

export function restoreFromSave(data: SaveData): GameSnapshot {
  const fresh = createProgress()
  const progress: GameProgress = {
    ...fresh,
    ...data.progress,
    levels: { ...(data.progress.levels ?? {}) },
    stock: { ...(data.progress.stock ?? fresh.stock) },
    deliveries: [...(data.progress.deliveries ?? [])],
    businessName: data.progress.businessName ?? '',
  }
  ensureStock(progress)
  const orders = (data.orders ?? []).filter((o) => o && o.spec && o.spec.key)

  let maxOrd = 0
  for (const o of orders) {
    const n = Number(String(o.instanceId).replace(/\D/g, ''))
    if (!Number.isNaN(n)) maxOrd = Math.max(maxOrd, n)
  }
  resetOrderSeq(maxOrd)

  const blueprints: Record<string, Blueprint> = { ...(data.blueprints ?? {}) }
  const production = createProductionState()
  production.selected =
    data.production?.selected && blueprints[data.production.selected] ? data.production.selected : null
  production.running = data.production?.running ?? true
  production.scrapped = data.production?.scrapped ?? 0
  production.earned = data.production?.earned ?? 0
  production.stages = STAGES.map(() => null)

  return {
    progress,
    orders,
    activeOrderId: orders.some((o) => o.instanceId === data.activeOrderId) ? data.activeOrderId : null,
    blueprints,
    production,
    recent: data.recent ?? [],
  }
}
