import './ui/styles.css'
import {
  addTrace,
  canPlace,
  componentAt,
  createBoard,
  deserializeBoard,
  footprintCells,
  placeComponent,
  removeComponent,
  removeTrace,
  removeTracesAt,
  sameCell,
  serializeBoard,
  stepsBetween,
  type BoardState,
  type GridPos,
  type SerializedBoard,
} from './game/Board.ts'
import { COMPONENT_CATALOG, type ComponentId } from './game/Components.ts'
import { analyzeCircuit, segmentKey, type CircuitReport } from './game/Circuit.ts'
import {
  benchBoardSize,
  billOfMaterials,
  createProgress,
  formatMoney,
  level,
  listPriceBom,
  orderSlots,
  purchaseUpgrade,
  roundMoney,
  starsFor,
  unlockedParts,
  UPGRADE_BY_ID,
  type GameProgress,
} from './game/Economy.ts'
import {
  createOrder,
  pickNextOrder,
  templateFor,
  validateOrder,
  type ActiveOrder,
  type OrderValidation,
} from './game/Orders.ts'
import {
  createProductionState,
  makeBlueprint,
  offlineEarnings,
  recordBlueprint,
  tickProduction,
  type Blueprint,
  type ProductionState,
} from './game/Production.ts'
import { WorkbenchScene } from './scene/WorkbenchScene.ts'
import { isTyping } from './scene/CameraRig.ts'
import { Hud, type QuoteView, type ScreenMode, type Tool } from './ui/Hud.ts'
import { buildSavePayload, clearSave, loadGame, restoreFromSave, saveGame } from './save/Save.ts'

const app = document.querySelector<HTMLDivElement>('#app')
if (!app) throw new Error('#app missing')

// ── State ──────────────────────────────────────────────────────

let progress: GameProgress = createProgress()
let board: BoardState = createBoard()
let orders: ActiveOrder[] = []
let activeOrderId: string | null = null
let blueprints: Record<string, Blueprint> = {}
let prod: ProductionState = createProductionState()

let tool: Tool = 'place'
let selectedPart: ComponentId = 'battery'
let rotation = 0
let screenMode: ScreenMode = 'walk'
let hoverCell: GridPos | null = null
let shipping = false
let undoStack: SerializedBoard[] = []
let circuit: CircuitReport = analyzeCircuit(board)
let validation: OrderValidation | null = null

interface Stroke {
  kind: 'wire' | 'erase'
  path: GridPos[]
  added: Set<string>
  before: SerializedBoard
  changed: boolean
}
let stroke: Stroke | null = null

// ── UI + scene ─────────────────────────────────────────────────

const hud = new Hud(app, {
  onSelectPart: (id) => selectPart(id),
  onTool: (t) => setTool(t),
  onRotate: () => rotate(),
  onUndo: () => undo(),
  onClear: () => {
    if (!board.components.length && !board.traces.length) return
    pushUndo()
    const { w, h } = benchBoardSize(progress)
    board = createBoard(w, h)
    refresh()
    hud.toast('Board cleared — Ctrl+Z to undo')
  },
  onShip: () => ship(),
  onSelectOrder: (id) => {
    activeOrderId = id
    refresh()
  },
  onDeclineOrder: (id) => declineOrder(id),
  onBuy: (id) => buy(id),
  onProduce: (templateId) => {
    prod.selected = templateId
    hud.toast(`Line now building ${templateFor({ instanceId: '', templateId }).title}`, 'good')
    persist()
  },
  onToggleLine: () => {
    prod.running = !prod.running
    persist()
  },
  onSit: () => setScreenMode('bench'),
  onStand: () => setScreenMode('walk'),
  onSave: () => {
    persist()
    hud.toast('Game saved', 'good')
  },
  onReset: () => {
    clearSave()
    hardReset()
    hud.toast('Progress reset', 'warn')
  },
})

const scene = new WorkbenchScene(hud.getThreeHost())
scene.rig.onWalkAway = () => setScreenMode('walk')
hud.onLayoutChange = () => requestAnimationFrame(updateInsets)

function updateInsets(): void {
  scene.setInsets(hud.measureInsets())
}

// ── Core helpers ───────────────────────────────────────────────

function activeOrder(): ActiveOrder | null {
  return orders.find((o) => o.instanceId === activeOrderId) ?? orders[0] ?? null
}

function ensureOrders(): void {
  const unlocked = unlockedParts(progress)
  while (orders.length < orderSlots(progress)) {
    if (progress.boardsShipped === 0 && !orders.some((o) => o.templateId === 'nightlight')) {
      orders.push(createOrder('nightlight'))
      continue
    }
    orders.push(pickNextOrder(progress.reputation, unlocked, orders.map((o) => o.templateId)))
  }
  if (!orders.some((o) => o.instanceId === activeOrderId)) {
    activeOrderId = orders[0]?.instanceId ?? null
  }
}

function resizeBoardIfEmpty(): void {
  const { w, h } = benchBoardSize(progress)
  if ((board.width !== w || board.height !== h) && !board.components.length && !board.traces.length) {
    board = createBoard(w, h)
  }
}

function buildQuote(): QuoteView | null {
  const order = activeOrder()
  if (!order) return null
  const t = templateFor(order)
  const bom = billOfMaterials(progress, board)
  const list = listPriceBom(board)
  const profit = roundMoney(t.price - bom.total)
  const affordable = progress.cash + t.price >= bom.total
  const ok = !!validation?.ok
  return {
    bom,
    price: t.price,
    profit,
    stars: starsFor(list, t.par),
    par: t.par,
    listBom: list,
    hasParts: board.components.length > 0,
    canShip: ok && affordable && !shipping,
    reason: !board.components.length
      ? 'Place some parts to get a quote.'
      : !ok
        ? `Not ready: ${validation?.problem ?? ''}`
        : !affordable
          ? 'You can’t cover the parts for this board yet.'
          : null,
  }
}

/** Re-simulate the board and push everything to the scene and HUD. */
function refresh(): void {
  circuit = analyzeCircuit(board)
  const order = activeOrder()
  validation = order ? validateOrder(board, templateFor(order), circuit) : null
  scene.syncBoard(board, circuit)
  scene.setUnlockedParts(unlockedParts(progress))
  scene.setShippedCount(progress.boardsShipped)
  hud.renderOrders(orders, order?.instanceId ?? null, blueprints)
  hud.renderChecklist(validation)
  hud.renderQuote(buildQuote())
  hud.renderInventory(progress, unlockedParts(progress), selectedPart)
  hud.renderStats(progress)
  updateHoverVisuals()
}

function persist(): void {
  saveGame(buildSavePayload({ progress, board, orders, activeOrderId, blueprints, production: prod }))
}

function pushUndo(snapshot: SerializedBoard = serializeBoard(board)): void {
  undoStack.push(snapshot)
  if (undoStack.length > 60) undoStack.shift()
}

function undo(): void {
  const prev = undoStack.pop()
  if (!prev) {
    hud.toast('Nothing to undo')
    return
  }
  board = deserializeBoard(prev)
  refresh()
}

// ── Tools & modes ──────────────────────────────────────────────

function setScreenMode(mode: ScreenMode): void {
  if (screenMode === mode) return
  screenMode = mode
  stroke = null
  hud.setScreenMode(mode)
  scene.setCameraMode(mode)
  requestAnimationFrame(updateInsets)
  if (mode === 'walk') {
    scene.setGhost(null, null, 0, true)
    scene.setHover(null, null)
  }
  updateStatus()
}

function setTool(t: Tool): void {
  tool = t
  stroke = null
  hud.setTool(t)
  updateHoverVisuals()
  updateStatus()
}

function selectPart(id: ComponentId): void {
  if (!unlockedParts(progress).includes(id)) return
  selectedPart = id
  setTool('place')
  hud.renderInventory(progress, unlockedParts(progress), selectedPart)
}

function cyclePart(dir: number): void {
  const list = unlockedParts(progress)
  const i = list.indexOf(selectedPart)
  selectPart(list[(i + dir + list.length) % list.length])
}

function rotate(): void {
  rotation = (rotation + 1) % 4
  updateHoverVisuals()
}

function updateHoverVisuals(): void {
  if (screenMode !== 'bench' || !hoverCell) {
    scene.setGhost(null, null, 0, true)
    scene.setHover(null, null)
    return
  }
  if (tool === 'place') {
    const occupant = componentAt(board, hoverCell)
    if (occupant) {
      scene.setGhost(null, null, 0, true)
      scene.setHover(hoverCell, 'erase', footprintCells(occupant.type, occupant.origin, occupant.rotation))
    } else {
      scene.setGhost(selectedPart, hoverCell, rotation, canPlace(board, selectedPart, hoverCell, rotation))
      scene.setHover(null, null)
    }
  } else if (tool === 'wire') {
    scene.setGhost(null, null, 0, true)
    scene.setHover(hoverCell, 'wire')
  } else {
    scene.setGhost(null, null, 0, true)
    const occupant = componentAt(board, hoverCell)
    scene.setHover(
      hoverCell,
      'erase',
      occupant ? footprintCells(occupant.type, occupant.origin, occupant.rotation) : null,
    )
  }
}

function updateStatus(): void {
  if (screenMode === 'walk') {
    hud.setStatus('Click the desk or press E to sit down and build')
    return
  }
  if (hoverCell) {
    const occupant = componentAt(board, hoverCell)
    if (occupant) {
      const r = circuit.parts.get(occupant.uid)
      const name = COMPONENT_CATALOG[occupant.type].name
      hud.setStatus(`${name}: ${r?.message ?? ''}${tool === 'place' ? ' · click to pick up' : tool === 'erase' ? ' · click to remove' : ''}`)
      return
    }
  }
  const def = COMPONENT_CATALOG[selectedPart]
  hud.setStatus(
    tool === 'place'
      ? `Placing ${def.name} — ${def.description} (R rotates)`
      : tool === 'wire'
        ? 'Drag across pads to lay copper. Drag back to retract.'
        : 'Click a part to remove it, or drag over copper to cut it.',
  )
}

// ── Pointer input on the 3D view ──────────────────────────────

const canvas = scene.renderer.domElement
canvas.style.touchAction = 'none'

canvas.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0) return
  if (screenMode === 'walk') {
    if (scene.hitWorkArea(ev.clientX, ev.clientY)) setScreenMode('bench')
    return
  }
  const cell = scene.pickCell(ev.clientX, ev.clientY)
  if (!cell) return
  hoverCell = cell
  canvas.setPointerCapture(ev.pointerId)

  if (tool === 'place') {
    const occupant = componentAt(board, cell)
    if (occupant) {
      pushUndo()
      removeComponent(board, occupant.uid)
      selectedPart = occupant.type
      rotation = occupant.rotation
      hud.setStatus(`Picked up ${COMPONENT_CATALOG[occupant.type].name} — click to drop it`)
      refresh()
      return
    }
    if (!canPlace(board, selectedPart, cell, rotation)) {
      hud.toast('That part doesn’t fit there — try rotating (R)', 'warn')
      return
    }
    pushUndo()
    placeComponent(board, selectedPart, cell, rotation)
    refresh()
    return
  }

  stroke = {
    kind: tool === 'wire' ? 'wire' : 'erase',
    path: [cell],
    added: new Set(),
    before: serializeBoard(board),
    changed: false,
  }
})

canvas.addEventListener('pointermove', (ev) => {
  if (screenMode === 'walk') {
    canvas.style.cursor = scene.hitWorkArea(ev.clientX, ev.clientY) ? 'pointer' : 'default'
    return
  }
  canvas.style.cursor = 'crosshair'
  if (scene.rig.isLooking()) return
  const cell = scene.pickCell(ev.clientX, ev.clientY)
  const changedCell = !(cell && hoverCell && sameCell(cell, hoverCell)) && !(cell === null && hoverCell === null)
  hoverCell = cell
  if (stroke && cell) extendStroke(cell)
  if (changedCell) {
    updateHoverVisuals()
    updateStatus()
  }
})

canvas.addEventListener('pointerleave', () => {
  if (stroke) return
  hoverCell = null
  updateHoverVisuals()
})

window.addEventListener('pointerup', (ev) => {
  if (ev.button !== 0 || !stroke) return
  const s = stroke
  stroke = null
  if (s.kind === 'erase' && s.path.length === 1) {
    // A click (no drag) removes the part under the cursor, or the copper on a bare pad.
    const occupant = componentAt(board, s.path[0])
    if (occupant) {
      removeComponent(board, occupant.uid)
      s.changed = true
    } else if (removeTracesAt(board, s.path[0]) > 0) {
      s.changed = true
    }
  }
  if (s.changed) {
    pushUndo(s.before)
    refresh()
  } else if (s.kind === 'wire' && s.path.length === 1) {
    hud.setStatus('Hold the mouse button and drag from pad to pad to draw copper')
  }
})

function extendStroke(cell: GridPos): void {
  const s = stroke!
  const last = s.path[s.path.length - 1]
  if (sameCell(last, cell)) return
  let changed = false
  for (const step of stepsBetween(last, cell)) {
    const cur = s.path[s.path.length - 1]
    const prev = s.path[s.path.length - 2]
    if (s.kind === 'wire') {
      if (prev && sameCell(prev, step)) {
        const key = segmentKey(cur, step)
        if (s.added.has(key)) {
          removeTrace(board, cur, step)
          s.added.delete(key)
          changed = true
        }
        s.path.pop()
      } else {
        if (addTrace(board, cur, step)) {
          s.added.add(segmentKey(cur, step))
          changed = true
        }
        s.path.push(step)
      }
    } else {
      if (removeTrace(board, cur, step)) changed = true
      s.path.push(step)
    }
  }
  if (changed) {
    s.changed = true
    refresh()
  }
}

// ── Keyboard ───────────────────────────────────────────────────

window.addEventListener('keydown', (e) => {
  if (isTyping(e)) return
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
    e.preventDefault()
    if (screenMode === 'bench') undo()
    return
  }
  if (e.code === 'Escape') {
    if (hud.isDrawerOpen()) hud.toggleDrawer(false)
    else setScreenMode('walk')
    return
  }
  if (e.code === 'KeyB') {
    hud.toggleDrawer()
    return
  }
  if (screenMode === 'walk') {
    if (e.code === 'KeyE') setScreenMode('bench')
    return
  }
  if (e.code === 'Digit1') setTool('place')
  if (e.code === 'Digit2') setTool('wire')
  if (e.code === 'Digit3') setTool('erase')
  if (e.code === 'KeyR') rotate()
  if (e.code === 'KeyQ') cyclePart(-1)
  if (e.code === 'KeyE') cyclePart(1)
})

// ── Business actions ───────────────────────────────────────────

function declineOrder(id: string): void {
  const gone = orders.find((o) => o.instanceId === id)
  if (!gone) return
  orders = orders.filter((o) => o.instanceId !== id)
  const replacement = pickNextOrder(
    progress.reputation,
    unlockedParts(progress),
    [gone.templateId, ...orders.map((o) => o.templateId)],
  )
  orders.push(replacement)
  if (activeOrderId === id) activeOrderId = replacement.instanceId
  hud.toast(`Passed on ${templateFor(gone).title}`)
  refresh()
  persist()
}

function ship(): void {
  const order = activeOrder()
  if (!order || shipping) return
  const t = templateFor(order)
  const v = validateOrder(board, t)
  if (!v.ok) {
    hud.toast(v.problem ?? 'Requirements not met', 'warn')
    return
  }
  const bom = billOfMaterials(progress, board)
  if (progress.cash + t.price < bom.total) {
    hud.toast('Not enough cash to cover the parts', 'warn')
    return
  }
  const list = listPriceBom(board)
  const stars = starsFor(list, t.par)
  const profit = roundMoney(t.price - bom.total)
  progress.cash = roundMoney(progress.cash + profit)
  progress.reputation += t.reputationGain + (stars - 1)
  progress.boardsShipped += 1

  const result = recordBlueprint(blueprints, makeBlueprint(t.id, board, list, stars))
  if (level(progress, 'production_line') > 0 && !prod.selected) prod.selected = t.id
  const bpNote =
    result === 'new' ? ' · blueprint saved' : result === 'improved' ? ' · blueprint improved' : ''
  hud.toast(
    `Shipped ${t.title}: ${formatMoney(profit)} profit · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}${bpNote}`,
    'good',
  )

  shipping = true
  orders = orders.filter((o) => o.instanceId !== order.instanceId)
  activeOrderId = null
  ensureOrders()
  hud.renderQuote(null)
  scene.playShip(() => {
    const { w, h } = benchBoardSize(progress)
    board = createBoard(w, h)
    undoStack = []
    shipping = false
    refresh()
  })
  refresh()
  persist()
}

function buy(id: string): void {
  const res = purchaseUpgrade(progress, id)
  hud.toast(res.message, res.ok ? 'good' : 'warn')
  if (!res.ok) return
  const def = UPGRADE_BY_ID.get(id)
  if (def?.partId) selectPart(def.partId)
  if (id === 'production_line') {
    prod.selected = prod.selected ?? Object.keys(blueprints)[0] ?? null
  }
  ensureOrders()
  resizeBoardIfEmpty()
  refresh()
  persist()
}

function hardReset(): void {
  progress = createProgress()
  board = createBoard()
  orders = []
  activeOrderId = null
  blueprints = {}
  prod = createProductionState()
  undoStack = []
  selectedPart = 'battery'
  rotation = 0
  ensureOrders()
  setTool('place')
  refresh()
}

function lineLevels() {
  return {
    line: level(progress, 'production_line'),
    pickPlace: level(progress, 'pick_place'),
    solderFloat: level(progress, 'solder_float'),
    qaJig: level(progress, 'qa_jig'),
    conveyor: level(progress, 'conveyor'),
  }
}

// ── Boot ───────────────────────────────────────────────────────

function boot(): void {
  const data = loadGame()
  if (data) {
    const restored = restoreFromSave(data)
    progress = restored.progress
    board = restored.board
    orders = restored.orders
    activeOrderId = restored.activeOrderId
    blueprints = restored.blueprints
    prod = restored.production
    const away = (Date.now() - data.savedAt) / 1000
    const off = offlineEarnings(progress, prod, blueprints, away)
    if (off.cash > 0) {
      progress.cash = roundMoney(progress.cash + off.cash)
      progress.boardsProduced += off.boards
      prod.earned = roundMoney(prod.earned + off.cash)
      setTimeout(
        () => hud.toast(`While you were away the line built ${off.boards} boards: +${formatMoney(off.cash)}`, 'good'),
        600,
      )
    }
  }
  resizeBoardIfEmpty()
  ensureOrders()
  setTool('place')
  hud.setScreenMode('walk')
  refresh()
  updateStatus()
  requestAnimationFrame(updateInsets)
}

boot()

let last = performance.now()
let saveTimer = 0
let insetTimer = 0

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now

  const cashBefore = progress.cash
  tickProduction(prod, progress, blueprints, dt)
  scene.syncLine(lineLevels(), prod, prod.status)
  hud.renderStats(progress)
  hud.renderLineMini(progress, prod, blueprints)
  hud.renderDrawer(progress, prod, blueprints)
  if (progress.cash !== cashBefore) hud.renderQuote(buildQuote())

  saveTimer += dt
  if (saveTimer > 10) {
    saveTimer = 0
    persist()
  }
  insetTimer += dt
  if (insetTimer > 0.5) {
    insetTimer = 0
    updateInsets()
  }

  scene.render(dt)
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

window.addEventListener('beforeunload', persist)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') persist()
})

// Console helpers for testing: window.__bb
declare global {
  interface Window {
    __bb?: Record<string, unknown>
  }
}
window.__bb = {
  state: () => ({
    cash: progress.cash,
    reputation: progress.reputation,
    shipped: progress.boardsShipped,
    order: activeOrder()?.templateId,
    parts: board.components.length,
    traces: board.traces.length,
    valid: validation?.ok,
    mode: screenMode,
  }),
  sit: () => setScreenMode('bench'),
  stand: () => setScreenMode('walk'),
  ship: () => ship(),
  grant: (cash: number, rep: number) => {
    progress.cash = roundMoney(progress.cash + cash)
    progress.reputation += rep
    refresh()
  },
  order: (templateId: string) => {
    const o = createOrder(templateId)
    orders = [o, ...orders].slice(0, Math.max(1, orderSlots(progress)))
    activeOrderId = o.instanceId
    refresh()
  },
  layout: (parts: Array<[ComponentId, number, number, number]>, traces: Array<[[number, number], [number, number]]>) => {
    pushUndo()
    const { w, h } = benchBoardSize(progress)
    board = createBoard(w, h)
    for (const [type, x, y, r] of parts) placeComponent(board, type, { x, y }, r)
    for (const [[ax, ay], [bx, by]] of traces) addTrace(board, { x: ax, y: ay }, { x: bx, y: by })
    refresh()
  },
  buy: (id: string) => buy(id),
  cell: (x: number, y: number) => scene.cellToScreen({ x, y }),
  view: (x: number, z: number, yaw: number, pitch: number) => scene.rig.setWalkPose(x, z, yaw, pitch),
  drawer: (open: boolean) => hud.toggleDrawer(open),
}
