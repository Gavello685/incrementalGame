import './ui/styles.css'
import {
  addTrace,
  analyzeConnectivity,
  clearBoard,
  createBoard,
  placeComponent,
  removeTrace,
  sameCell,
  type BoardState,
  type GridPos,
} from './game/Board.ts'
import {
  computeShipPayout,
  createProgress,
  findSynergies,
  purchaseItem,
  type GameProgress,
  type ShopItem,
} from './game/Economy.ts'
import {
  createOrderFromTemplate,
  ORDER_TEMPLATES,
  pickNextOrder,
  validateOrder,
  type ActiveOrder,
} from './game/Orders.ts'
import {
  createAutomationState,
  tickAutomation,
  type AutomationState,
} from './game/Automation.ts'
import type { ComponentId } from './game/Components.ts'
import { WorkbenchScene } from './scene/WorkbenchScene.ts'
import { Hud, type InteractMode } from './ui/Hud.ts'
import {
  buildSavePayload,
  clearSave,
  loadGame,
  restoreFromSave,
  saveGame,
} from './save/Save.ts'

const app = document.querySelector<HTMLDivElement>('#app')
if (!app) throw new Error('#app missing')

let progress: GameProgress = createProgress()
let board: BoardState = createBoard(8, 6)
let orders: ActiveOrder[] = []
let activeOrderId: string | null = null
let selectedPart: ComponentId | null = 'battery'
let mode: InteractMode = 'place'
let traceAnchor: GridPos | null = null
let automation: AutomationState = createAutomationState()

const hud = new Hud(app, {
  onSelectPart: (id) => {
    selectedPart = id
    hud.setStatus(id ? `Placing ${id}` : 'Select a part')
  },
  onModeChange: (m) => {
    mode = m
    traceAnchor = null
    scene.highlightPad(null)
    hud.setStatus(
      m === 'place'
        ? 'Place mode — tap a copper pad · H reset view'
        : m === 'trace'
          ? 'Trace mode — connect neighboring pads · H reset view'
          : 'Erase mode — snip a trace · H reset view',
    )
  },
  onShip: () => shipBoard(),
  onClear: () => {
    clearBoard(board)
    refreshBoardView()
    hud.toast('Board cleared')
  },
  onBuy: (item) => buyItem(item),
  onSelectOrder: (id) => {
    activeOrderId = id
    refreshUi()
  },
  onToggleAutomation: () => {
    if (!progress.automationOwned) return
    progress.automationEnabled = !progress.automationEnabled
    hud.toast(
      progress.automationEnabled ? 'Automation resumed' : 'Automation paused',
    )
    refreshUi()
  },
  onSave: () => {
    persist()
    hud.toast('Game saved')
  },
  onResetSave: () => {
    clearSave()
    hardReset()
    hud.toast('Progress reset', true)
  },
  onPullBoard: () => {
    pullBoard()
  },
})

const scene = new WorkbenchScene(hud.getThreeHost())
scene.initBoardGrid(board.width, board.height)
scene.setUnlockedParts(progress.unlockedParts)

function pullBoard(): void {
  scene.pullTestBoard()
  hud.setBoardPresent(true)
  hud.setStatus('Test board on the mat — place parts on the pads')
  hud.toast('Pulled a blank test board')
}

function ensureBoardForInteract(): boolean {
  if (scene.isBoardPresent()) return true
  pullBoard()
  return true
}

function ensureOrders(): void {
  while (orders.length < progress.orderSlots) {
    const exclude = orders.map((o) => o.templateId)
    // First-ever order should be the tutorial nightlight when available.
    if (progress.boardsShipped === 0 && orders.length === 0) {
      const night = ORDER_TEMPLATES.find((t) => t.id === 'nightlight')
      if (night) {
        orders.push(createOrderFromTemplate(night))
        continue
      }
    }
    orders.push(pickNextOrder(progress.reputation, exclude))
  }
  if (!activeOrderId && orders.length) {
    activeOrderId = orders[0].instanceId
  }
}

function activeOrder(): ActiveOrder | null {
  return orders.find((o) => o.instanceId === activeOrderId) ?? orders[0] ?? null
}

function refreshBoardView(): void {
  const report = analyzeConnectivity(board)
  const valid = activeOrder() ? validateOrder(board, activeOrder()!).ok : false
  scene.syncBoard(board, report.poweredNets, valid)
  refreshUi()
}

function refreshUi(): void {
  const order = activeOrder()
  const validation = order ? validateOrder(board, order) : null
  const synergies = findSynergies(board, progress.reputation)
  hud.renderProgress(progress)
  hud.renderInventory(progress.unlockedParts)
  hud.renderOrders(orders, order?.instanceId ?? null, validation, synergies)
  hud.renderShop(progress)
  hud.renderFab(automation, progress)
  hud.setBoardPresent(scene.isBoardPresent())
  scene.syncFab(automation.stage, automation.progress, progress.automationOwned)
}

function buyItem(item: ShopItem): void {
  const result = purchaseItem(progress, item)
  hud.toast(result.message, !result.ok)
  if (result.ok) {
    ensureOrders()
    scene.setUnlockedParts(progress.unlockedParts)
    if (item.kind === 'automation') {
      scene.setFabVisible(true)
    }
  }
  refreshUi()
}

function shipBoard(): void {
  const order = activeOrder()
  if (!order) return
  const validation = validateOrder(board, order)
  if (!validation.ok) {
    hud.toast('Order requirements not met', true)
    return
  }

  const payout = computeShipPayout(
    board,
    order,
    validation,
    progress.reputation,
  )
  progress.credits += payout.credits
  progress.reputation += order.reputationGain
  progress.boardsShipped += 1

  const synergyText =
    payout.synergies.length > 0
      ? ` · ${payout.synergies.map((s) => s.name).join(', ')}`
      : ''
  hud.toast(`Shipped +${payout.credits}¢${synergyText}`)
  scene.playShipPulse()
  hud.setStatus('Board shipped — pull another test board when ready')
  hud.setBoardPresent(false)

  orders = orders.filter((o) => o.instanceId !== order.instanceId)
  activeOrderId = null
  clearBoard(board)
  ensureOrders()
  refreshBoardView()
  persist()
}

function hardReset(): void {
  progress = createProgress()
  board = createBoard(8, 6)
  orders = []
  activeOrderId = null
  selectedPart = 'battery'
  mode = 'place'
  traceAnchor = null
  automation = createAutomationState()
  scene.initBoardGrid(board.width, board.height)
  scene.setFabVisible(false)
  scene.setUnlockedParts(progress.unlockedParts)
  scene.stowTestBoard()
  ensureOrders()
  hud.setSelectedPart(selectedPart)
  hud.setMode(mode)
  hud.setBoardPresent(false)
  refreshBoardView()
}

function persist(): void {
  saveGame(
    buildSavePayload({
      progress,
      board,
      orders,
      selectedPart,
      automation,
    }),
  )
}

function tryLoad(): void {
  const data = loadGame()
  if (!data) {
    ensureOrders()
    refreshBoardView()
    return
  }
  const restored = restoreFromSave(data)
  progress = restored.progress
  board = restored.board
  orders = restored.orders
  selectedPart = restored.selectedPart ?? 'battery'
  automation = restored.automation
  scene.initBoardGrid(board.width, board.height)
  scene.setFabVisible(progress.automationOwned)
  scene.setUnlockedParts(progress.unlockedParts)
  if (board.components.length > 0 || board.traces.length > 0) {
    scene.pullTestBoard()
  }
  ensureOrders()
  hud.setSelectedPart(selectedPart)
  refreshBoardView()
  hud.toast('Save restored')
}

const host = hud.getThreeHost()

host.addEventListener('pointerdown', (ev) => {
  // Left click only for board interaction (RMB is look)
  if (ev.button !== 0) return
  const pick = scene.pick(ev.clientX, ev.clientY)
  if (!pick) {
    // Clicking empty mat area can pull a board
    return
  }
  ensureBoardForInteract()

  if (mode === 'place') {
    if (!selectedPart) {
      hud.toast('Select a part first', true)
      return
    }
    if (!progress.unlockedParts.includes(selectedPart)) return
    const placed = placeComponent(board, selectedPart, pick.cell)
    if (!placed) {
      hud.toast('Cannot place there', true)
      return
    }
    hud.setStatus(`Placed ${selectedPart}`)
    refreshBoardView()
    return
  }

  if (mode === 'trace') {
    if (!traceAnchor) {
      traceAnchor = pick.cell
      scene.highlightPad(traceAnchor)
      hud.setStatus(`Trace from (${traceAnchor.x},${traceAnchor.y})`)
      return
    }
    if (sameCell(traceAnchor, pick.cell)) {
      traceAnchor = null
      scene.highlightPad(null)
      return
    }
    const dist =
      Math.abs(traceAnchor.x - pick.cell.x) +
      Math.abs(traceAnchor.y - pick.cell.y)
    if (dist !== 1) {
      hud.toast('Traces must connect adjacent pads', true)
      traceAnchor = pick.cell
      scene.highlightPad(traceAnchor)
      return
    }
    const t = addTrace(board, traceAnchor, pick.cell)
    if (!t) {
      hud.toast('Trace already exists', true)
    } else {
      hud.setStatus('Trace added')
    }
    traceAnchor = pick.cell
    scene.highlightPad(traceAnchor)
    refreshBoardView()
    return
  }

  if (mode === 'erase') {
    if (!traceAnchor) {
      traceAnchor = pick.cell
      scene.highlightPad(traceAnchor)
      hud.setStatus('Select other end of trace to erase')
      return
    }
    removeTrace(board, traceAnchor, pick.cell)
    traceAnchor = null
    scene.highlightPad(null)
    hud.setStatus('Trace removed')
    refreshBoardView()
  }
})

tryLoad()

let last = performance.now()
let saveTimer = 0

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now

  tickAutomation(automation, progress, dt)
  scene.syncFab(automation.stage, automation.progress, progress.automationOwned)
  hud.renderFab(automation, progress)
  hud.renderProgress(progress)

  saveTimer += dt
  if (saveTimer > 15) {
    saveTimer = 0
    persist()
  }

  scene.render(dt)
  requestAnimationFrame(frame)
}

requestAnimationFrame(frame)

declare global {
  interface Window {
    __pcb?: {
      getState: () => {
        credits: number
        reputation: number
        orders: number
        parts: number
        traces: number
        boardPresent: boolean
      }
      ship: () => void
      placeDemo: () => void
      pullBoard: () => void
    }
  }
}

window.__pcb = {
  getState: () => ({
    credits: progress.credits,
    reputation: progress.reputation,
    orders: orders.length,
    parts: board.components.length,
    traces: board.traces.length,
    boardPresent: scene.isBoardPresent(),
  }),
  ship: () => shipBoard(),
  placeDemo: () => {
    pullBoard()
    clearBoard(board)
    placeComponent(board, 'battery', { x: 1, y: 1 })
    placeComponent(board, 'resistor', { x: 3, y: 1 })
    placeComponent(board, 'led', { x: 5, y: 0 })
    addTrace(board, { x: 2, y: 1 }, { x: 3, y: 1 })
    addTrace(board, { x: 4, y: 1 }, { x: 5, y: 1 })
    addTrace(board, { x: 5, y: 0 }, { x: 4, y: 0 })
    addTrace(board, { x: 4, y: 0 }, { x: 3, y: 0 })
    addTrace(board, { x: 3, y: 0 }, { x: 2, y: 0 })
    addTrace(board, { x: 2, y: 0 }, { x: 1, y: 0 })
    addTrace(board, { x: 1, y: 0 }, { x: 1, y: 1 })
    const match =
      orders.find((o) => o.templateId === 'nightlight') ??
      orders.find((o) => validateOrder(board, o).ok) ??
      orders[0]
    if (match) activeOrderId = match.instanceId
    refreshBoardView()
  },
  pullBoard: () => pullBoard(),
}
