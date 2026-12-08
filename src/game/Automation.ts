import {
  addTrace,
  clearBoard,
  createBoard,
  placeComponent,
  type BoardState,
} from './Board.ts'
import { NIGHTLIGHT_RECIPE } from './Orders.ts'
import type { GameProgress } from './Economy.ts'

export type FabStage =
  | 'idle'
  | 'feed'
  | 'place'
  | 'solder'
  | 'qa'
  | 'ship'

export interface AutomationState {
  stage: FabStage
  /** 0..1 progress within the current stage */
  progress: number
  boardsProduced: number
  lastPayout: number
  /** Working board being built by the cell */
  workBoard: BoardState
  placeIndex: number
  solderIndex: number
}

const STAGE_DURATION: Record<FabStage, number> = {
  idle: 0.4,
  feed: 0.8,
  place: 0.55,
  solder: 0.4,
  qa: 0.7,
  ship: 0.9,
}

export function createAutomationState(): AutomationState {
  return {
    stage: 'idle',
    progress: 0,
    boardsProduced: 0,
    lastPayout: 0,
    workBoard: createBoard(),
    placeIndex: 0,
    solderIndex: 0,
  }
}

function nextStage(stage: FabStage): FabStage {
  switch (stage) {
    case 'idle':
      return 'feed'
    case 'feed':
      return 'place'
    case 'place':
      return 'solder'
    case 'solder':
      return 'qa'
    case 'qa':
      return 'ship'
    case 'ship':
      return 'idle'
  }
}

/**
 * Tick the linear fab cell. Returns credits earned this frame (usually 0).
 * Nightlight auto-recipe payout is fixed for simplicity.
 */
export function tickAutomation(
  auto: AutomationState,
  progress: GameProgress,
  dt: number,
): number {
  if (!progress.automationOwned || !progress.automationEnabled) {
    auto.stage = 'idle'
    auto.progress = 0
    return 0
  }

  const duration = STAGE_DURATION[auto.stage]
  auto.progress += dt / Math.max(duration, 0.05)

  if (auto.progress < 1) return 0

  auto.progress = 0
  let payout = 0

  switch (auto.stage) {
    case 'idle':
      clearBoard(auto.workBoard)
      auto.placeIndex = 0
      auto.solderIndex = 0
      break
    case 'feed':
      // parts arrive — nothing to mutate yet
      break
    case 'place': {
      const step = NIGHTLIGHT_RECIPE.steps[auto.placeIndex]
      if (step) {
        placeComponent(auto.workBoard, step.type, step.origin)
        auto.placeIndex += 1
      }
      // stay in place until all steps done
      if (auto.placeIndex < NIGHTLIGHT_RECIPE.steps.length) {
        return 0
      }
      break
    }
    case 'solder': {
      const trace = NIGHTLIGHT_RECIPE.traces[auto.solderIndex]
      if (trace) {
        addTrace(auto.workBoard, trace.a, trace.b)
        auto.solderIndex += 1
      }
      if (auto.solderIndex < NIGHTLIGHT_RECIPE.traces.length) {
        return 0
      }
      break
    }
    case 'qa':
      break
    case 'ship': {
      // Fixed nightlight payout with a small reputation trickle
      payout = 22
      progress.credits += payout
      progress.boardsShipped += 1
      progress.reputation += 1
      auto.boardsProduced += 1
      auto.lastPayout = payout
      clearBoard(auto.workBoard)
      break
    }
  }

  auto.stage = nextStage(auto.stage)
  return payout
}

export function fabStageLabel(stage: FabStage): string {
  switch (stage) {
    case 'idle':
      return 'Idle'
    case 'feed':
      return 'Feed parts'
    case 'place':
      return 'Auto-place'
    case 'solder':
      return 'Solder traces'
    case 'qa':
      return 'QA check'
    case 'ship':
      return 'Ship board'
  }
}
