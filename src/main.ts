import './ui/styles.css'
import {
  addTrace,
  canPlace,
  clearBoard,
  componentAt,
  deserializeBoard,
  footprintCells,
  isKeepOut,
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
import { COMPONENT_CATALOG, familyOf, type ComponentId, type Family } from './game/Components.ts'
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
  boardForSpec,
  createOrder,
  pickNextOrder,
  TEMPLATE_BY_KEY,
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
let orders: ActiveOrder[] = []
let activeOrderId: string | null = null
let board: BoardState = boardForSpec(TEMPLATE_BY_KEY.get('first_light')!)
let boardOrderId: string | null = null
let blueprints: Record<string, Blueprint> = {}
let prod: ProductionState = createProductionState()
let recent: string[] = []

let tool: Tool = 'place'
let selectedPart: ComponentId = 'bat_coin'
/** Last variant picked in each family, so switching families remembers it. */
const familyPick = new Map<Family, ComponentId>()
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
  onSelectFamily: (f) => selectFamily(f),
  onTool: (t) => setTool(t),
  onRotate: () => rotate(),
  onUndo: () => undo(),
  onClear: () => {
    if (!board.components.some((c) => !c.locked) && !board.traces.length) return
    pushUndo()
    clearBoard(board)
    refresh()
    hud.toast('Board cleared — Ctrl+Z to undo')
  },
  onShip: () => ship(),
  onSelectOrder: (id) => {
    activeOrderId = id
    loadActiveBoard()
    refresh()
  },
  onDeclineOrder: (id) => declineOrder(id),
  onBuy: (id) => buy(id),
  onProduce: (key) => {
    prod.selected = key
    hud.toast(`Line now building ${blueprints[key]?.title ?? key}`, 'good')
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
scene.rig.onLockChange = () => updateStatus()

function updateInsets(): void {
  scene.setInsets(hud.measureInsets())
}

// ── Core helpers ───────────────────────────────────────────────

function activeOrder(): ActiveOrder | null {
  return orders.find((o) => o.instanceId === activeOrderId) ?? orders[0] ?? null
}

function poolContext() {
  return { rep: progress.reputation, unlocked: unlockedParts(progress), board: benchBoardSize(progress) }
}

function ensureOrders(): void {
  while (orders.length < orderSlots(progress)) {
    let o: ActiveOrder
    if (progress.boardsShipped === 0 && !orders.some((x) => x.spec.key === 'first_light')) {
      o = createOrder(TEMPLATE_BY_KEY.get('first_light')!)
    } else if (progress.boardsShipped === 1 && !recent.includes('soft_glow') && !orders.some((x) => x.spec.key === 'soft_glow')) {
      o = createOrder(TEMPLATE_BY_KEY.get('soft_glow')!)
    } else {
      o = pickNextOrder(poolContext(), [...recent.slice(-6), ...orders.map((x) => x.spec.key)])
    }
    orders.push(o)
    recent.push(o.spec.key)
    if (recent.length > 12) recent.shift()
  }
  if (!orders.some((o) => o.instanceId === activeOrderId)) {
    activeOrderId = orders[0]?.instanceId ?? null
  }
  loadActiveBoard()
}

/** Keep the board in step with the selected order (each order has its own draft). */
function loadActiveBoard(): void {
  const order = activeOrder()
  if (!order || order.instanceId === boardOrderId) return
  stashBoard()
  board = order.draft ? deserializeBoard(order.draft) : boardForSpec(order.spec)
  boardOrderId = order.instanceId
  undoStack = []
  stroke = null
}

function stashBoard(): void {
  const prev = orders.find((o) => o.instanceId === boardOrderId)
  if (prev) prev.draft = serializeBoard(board)
}

function buildQuote(): QuoteView | null {
  const order = activeOrder()
  if (!order) return null
  const t = order.spec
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
  validation = order ? validateOrder(board, order.spec, circuit) : null
  scene.syncBoard(board, circuit)
  scene.setUnlockedParts(unlockedParts(progress))
  scene.setShippedCount(progress.boardsShipped)
  hud.renderOrders(orders, order?.instanceId ?? null, blueprints)
  hud.renderChecklist(validation, order?.spec.hint ?? null)
  hud.renderQuote(buildQuote())
  hud.renderInventory(progress, unlockedParts(progress), selectedPart)
  hud.renderStats(progress)
  updateHoverVisuals()
}

function persist(): void {
  stashBoard()
  saveGame(buildSavePayload({ progress, orders, activeOrderId, blueprints, production: prod, recent }))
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
  familyPick.set(familyOf(id), id)
  setTool('place')
  hud.renderInventory(progress, unlockedParts(progress), selectedPart)
  updateStatus()
}

function selectFamily(f: Family): void {
  const list = unlockedParts(progress).filter((id) => familyOf(id) === f)
  if (!list.length) return
  const remembered = familyPick.get(f)
  selectPart(remembered && list.includes(remembered) ? remembered : list[0])
}

/** Q/E: step through families. Shift+Q/E (or [ ]): step through variants. */
function cyclePart(dir: number, withinFamily = false): void {
  const list = unlockedParts(progress)
  if (withinFamily) {
    const fam = list.filter((id) => familyOf(id) === familyOf(selectedPart))
    const i = fam.indexOf(selectedPart)
    selectPart(fam[(i + dir + fam.length) % fam.length])
    return
  }
  const fams = [...new Set(list.map(familyOf))]
  const i = fams.indexOf(familyOf(selectedPart))
  selectFamily(fams[(i + dir + fams.length) % fams.length])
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
      scene.setHover(hoverCell, occupant.locked ? 'locked' : 'erase', footprintCells(occupant.type, occupant.origin, occupant.rotation))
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
      occupant?.locked ? 'locked' : 'erase',
      occupant ? footprintCells(occupant.type, occupant.origin, occupant.rotation) : null,
    )
  }
}

function updateStatus(): void {
  if (screenMode === 'walk') {
    hud.setStatus(
      scene.rig.isLocked()
        ? 'WASD to walk · click the desk to sit · Esc frees the mouse'
        : 'Click to look around · click the desk or press E to sit down',
    )
    return
  }
  if (hoverCell) {
    const occupant = componentAt(board, hoverCell)
    if (occupant) {
      const r = circuit.parts.get(occupant.uid)
      const name = COMPONENT_CATALOG[occupant.type].name
      const pinIdx = occupant.pinCells.findIndex((p) => sameCell(p, hoverCell!))
      const pinName = pinIdx >= 0 ? COMPONENT_CATALOG[occupant.type].pins[pinIdx].name : ''
      const pin = pinName ? ` [pin ${pinName}]` : ''
      const action = occupant.locked
        ? ' · fixed by the customer'
        : tool === 'place'
          ? ' · click to pick up'
          : tool === 'erase'
            ? ' · click to remove'
            : ''
      hud.setStatus(`${name}${pin}: ${r?.message ?? ''}${action}`)
      return
    }
    if (isKeepOut(board, hoverCell)) {
      hud.setStatus('Mounting hole — no parts or copper here')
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
    // While the mouse is locked, aim with the crosshair at the screen centre.
    const locked = scene.rig.isLocked()
    const rect = canvas.getBoundingClientRect()
    const x = locked ? rect.left + rect.width / 2 : ev.clientX
    const y = locked ? rect.top + rect.height / 2 : ev.clientY
    if (scene.hitWorkArea(x, y)) setScreenMode('bench')
    else if (!locked) scene.rig.lockPointer()
    return
  }
  const cell = scene.pickCell(ev.clientX, ev.clientY)
  if (!cell) return
  hoverCell = cell
  canvas.setPointerCapture(ev.pointerId)

  if (tool === 'place') {
    const occupant = componentAt(board, cell)
    if (occupant?.locked) {
      hud.toast('That part is fixed by the customer’s design', 'warn')
      return
    }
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
    const fam = familyOf(selectedPart)
    const spec = activeOrder()?.spec
    if (spec && fam !== 'resistor' && fam !== 'jumper' && !spec.bom[selectedPart]) {
      hud.toast(`${COMPONENT_CATALOG[selectedPart].name} isn’t on this job’s parts list`, 'warn')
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
    if (!scene.rig.isLocked()) canvas.style.cursor = scene.hitWorkArea(ev.clientX, ev.clientY) ? 'pointer' : 'grab'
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
    if (occupant?.locked) {
      hud.toast('That part is fixed by the customer’s design', 'warn')
    } else if (occupant) {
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
    if (hud.isDrawerOpen()) scene.rig.unlockPointer()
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
  if (e.code === 'KeyQ') cyclePart(-1, e.shiftKey)
  if (e.code === 'KeyE') cyclePart(1, e.shiftKey)
  if (e.code === 'BracketLeft') cyclePart(-1, true)
  if (e.code === 'BracketRight') cyclePart(1, true)
})

// ── Business actions ───────────────────────────────────────────

function declineOrder(id: string): void {
  const gone = orders.find((o) => o.instanceId === id)
  if (!gone) return
  if (boardOrderId === id) boardOrderId = null
  orders = orders.filter((o) => o.instanceId !== id)
  if (activeOrderId === id) activeOrderId = null
  ensureOrders()
  hud.toast(`Passed on ${gone.spec.title}`)
  refresh()
  persist()
}

function ship(): void {
  const order = activeOrder()
  if (!order || shipping) return
  const t = order.spec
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
  progress.reputation += t.rep + (stars - 1)
  progress.boardsShipped += 1

  const result = recordBlueprint(blueprints, makeBlueprint(t, board, list, stars))
  if (level(progress, 'production_line') > 0 && !prod.selected) prod.selected = t.key
  const bpNote =
    result === 'new' ? ' · blueprint saved' : result === 'improved' ? ' · blueprint improved' : ''
  hud.toast(
    `Shipped ${t.title}: ${formatMoney(profit)} profit · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}${bpNote}`,
    'good',
  )

  shipping = true
  orders = orders.filter((o) => o.instanceId !== order.instanceId)
  activeOrderId = null
  boardOrderId = null
  hud.renderQuote(null)
  scene.playShip(() => {
    ensureOrders()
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
  if (def?.partIds?.length) selectPart(def.partIds[0])
  if (id === 'production_line') {
    prod.selected = prod.selected ?? Object.keys(blueprints)[0] ?? null
  }
  ensureOrders()
  refresh()
  persist()
}

function hardReset(): void {
  progress = createProgress()
  orders = []
  activeOrderId = null
  boardOrderId = null
  recent = []
  blueprints = {}
  prod = createProductionState()
  undoStack = []
  selectedPart = 'bat_coin'
  familyPick.clear()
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
    orders = restored.orders
    activeOrderId = restored.activeOrderId
    blueprints = restored.blueprints
    prod = restored.production
    recent = restored.recent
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

  if (screenMode === 'walk' && scene.rig.isLocked()) {
    hud.setCrosshair(true, scene.crosshairOnDesk() ? 'Click to sit' : '')
  } else {
    hud.setCrosshair(false)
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
    order: activeOrder()?.spec.key,
    parts: board.components.length,
    traces: board.traces.length,
    valid: validation?.ok,
    problem: validation?.problem,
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
  order: (key: string) => {
    const t = TEMPLATE_BY_KEY.get(key)
    if (!t) return false
    stashBoard()
    const o = createOrder(t)
    orders = [o, ...orders].slice(0, Math.max(1, orderSlots(progress)))
    activeOrderId = o.instanceId
    boardOrderId = null
    loadActiveBoard()
    refresh()
    return true
  },
  orders: () => orders.map((o) => ({ id: o.instanceId, key: o.spec.key, title: o.spec.title })),
  layout: (parts: Array<[ComponentId, number, number, number]>, paths: Array<Array<[number, number]>>) => {
    pushUndo()
    clearBoard(board)
    for (const [type, x, y, r] of parts) placeComponent(board, type, { x, y }, r)
    for (const path of paths) {
      for (let i = 1; i < path.length; i++) {
        addTrace(board, { x: path[i - 1][0], y: path[i - 1][1] }, { x: path[i][0], y: path[i][1] })
      }
    }
    refresh()
  },
  buy: (id: string) => buy(id),
  cell: (x: number, y: number) => scene.cellToScreen({ x, y }),
  view: (x: number, z: number, yaw: number, pitch: number) => scene.rig.setWalkPose(x, z, yaw, pitch),
  drawer: (open: boolean) => hud.toggleDrawer(open),
  quality: (q: 0 | 1 | 2) => scene.setQuality(q),
  /** Draw calls, triangles and object counts for the last frame. */
  _s: scene,
  stats: () => {
    let meshes = 0
    let lights = 0
    scene.scene.traverse((o) => {
      if ((o as { isMesh?: boolean }).isMesh) meshes++
      if ((o as { isLight?: boolean }).isLight) lights++
    })
    const i = scene.renderer.info
    return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length, meshes, lights }
  },
}
