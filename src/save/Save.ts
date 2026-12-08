import {
  deserializeBoard,
  serializeBoard,
  type BoardState,
} from '../game/Board.ts'
import {
  createProgress,
  type GameProgress,
} from '../game/Economy.ts'
import {
  createOrderFromTemplate,
  ORDER_TEMPLATES,
  resetOrderSeq,
  type ActiveOrder,
} from '../game/Orders.ts'
import {
  createAutomationState,
  type AutomationState,
} from '../game/Automation.ts'
import type { ComponentId } from '../game/Components.ts'

const SAVE_KEY = 'pcb-workbench-v1'

export interface SaveData {
  version: 1
  progress: GameProgress
  board: ReturnType<typeof serializeBoard>
  orders: ActiveOrder[]
  selectedPart: ComponentId | null
  automation: {
    boardsProduced: number
    stage: AutomationState['stage']
  }
  savedAt: number
}

export function buildSavePayload(args: {
  progress: GameProgress
  board: BoardState
  orders: ActiveOrder[]
  selectedPart: ComponentId | null
  automation: AutomationState
}): SaveData {
  return {
    version: 1,
    progress: structuredClone(args.progress),
    board: serializeBoard(args.board),
    orders: structuredClone(args.orders),
    selectedPart: args.selectedPart,
    automation: {
      boardsProduced: args.automation.boardsProduced,
      stage: args.automation.stage,
    },
    savedAt: Date.now(),
  }
}

export function saveGame(data: SaveData): void {
  localStorage.setItem(SAVE_KEY, JSON.stringify(data))
}

export function loadGame(): SaveData | null {
  const raw = localStorage.getItem(SAVE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as SaveData
    if (parsed.version !== 1) return null
    return parsed
  } catch {
    return null
  }
}

export function clearSave(): void {
  localStorage.removeItem(SAVE_KEY)
}

export interface RestoredGame {
  progress: GameProgress
  board: BoardState
  orders: ActiveOrder[]
  selectedPart: ComponentId | null
  automation: AutomationState
}

export function restoreFromSave(data: SaveData): RestoredGame {
  const progress = { ...createProgress(), ...data.progress }
  const board = deserializeBoard(data.board)
  const orders = data.orders.map((o) => {
    const template = ORDER_TEMPLATES.find((t) => t.id === o.templateId)
    if (!template) return o
    const fresh = createOrderFromTemplate(template)
    return { ...fresh, ...o, instanceId: o.instanceId }
  })
  const automation = createAutomationState()
  automation.boardsProduced = data.automation?.boardsProduced ?? 0
  automation.stage = data.automation?.stage ?? 'idle'

  // Keep order seq ahead of restored ids
  let maxOrd = 0
  for (const o of orders) {
    const n = Number(String(o.instanceId).replace(/\D/g, ''))
    if (!Number.isNaN(n)) maxOrd = Math.max(maxOrd, n)
  }
  resetOrderSeq(maxOrd)

  return {
    progress,
    board,
    orders,
    selectedPart: data.selectedPart,
    automation,
  }
}
