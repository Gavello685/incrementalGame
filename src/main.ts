import './ui/styles.css'
import * as THREE from 'three'
import { Sound, type SfxName } from './audio/Sound.ts'
import { loadSettings, saveSettings, type Settings } from './settings.ts'
import { PauseMenu } from './ui/PauseMenu.ts'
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
import { COMPONENT_CATALOG, familyOf, type ComponentId } from './game/Components.ts'
import { analyzeCircuit, segmentKey, type CircuitReport } from './game/Circuit.ts'
import {
  benchBoardSize,
  blankCost,
  blankSizes,
  createProgress,
  ensureStock,
  formatMoney,
  fullPar,
  level,
  listPriceBom,
  onOrder,
  orderPack,
  orderSlots,
  partsUsedCost,
  purchaseUpgrade,
  receiveDeliveries,
  roundMoney,
  shipCosts,
  starsFor,
  stockOf,
  unlockedParts,
  UPGRADE_BY_ID,
  type GameProgress,
} from './game/Economy.ts'
import {
  boardForSpec,
  createOrder,
  pickNextOrder,
  sizeLocked,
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
import { NOTE_SLOTS, WorkbenchScene, type Interact } from './scene/WorkbenchScene.ts'
import { isTyping } from './scene/CameraRig.ts'
import { Paper } from './scene/Paper.ts'
import { DESK_HEIGHT } from './scene/Scale.ts'
import { Hud, type ScreenMode } from './ui/Hud.ts'
import { Readouts, readoutFor, type ReadoutItem } from './ui/Readouts.ts'
import {
  catalogueKey,
  clipboardKey,
  noteKey,
  paintCatalogue,
  paintClipboard,
  paintManual,
  paintNote,
  paintRegistration,
  type CatalogueTab,
  type ManualPage,
  type NoteState,
} from './ui/paperContent.ts'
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

let screenMode: ScreenMode = 'walk'
let hoverCell: GridPos | null = null
let hoverIt: Interact | null = null
let undoStack: SerializedBoard[] = []
let circuit: CircuitReport = analyzeCircuit(board)
let validation: OrderValidation | null = null

/** A part in the hand, following the pointer. */
let hand: { type: ComponentId; rotation: number } | null = null
/** The craft knife is in hand: cuts copper, pulls parts. */
let knife = false
/** The finished board is being carried to the packing table. */
let carrying = false
/** Last rotation used per part, so a fresh grab faces the same way. */
const lastRotation = new Map<ComponentId, number>()

interface Press {
  x: number
  y: number
  it: Interact | null
  moved: boolean
  /** Paper being slid across the desk. */
  drag?: { paper: Paper; offset: THREE.Vector3 }
  /** The press picked a part up (bin or board): releasing elsewhere drops it. */
  grabbed?: boolean
}
let press: Press | null = null
let rightDown: { x: number; y: number } | null = null

interface Stroke {
  kind: 'wire' | 'erase'
  path: GridPos[]
  added: Set<string>
  before: SerializedBoard
  changed: boolean
  /** Started on a part: a click without a drag picks it up. */
  pick?: boolean
}
let stroke: Stroke | null = null

// Papers
const notes = new Map<string, Paper>()
let passArmed: string | null = null
const hintsOpen = new Set<string>()
let catTab: CatalogueTab = 'parts'
let manualPage: ManualPage = 'bench'
let regEditing = false
let regDraft = ''
let greeted = false

// ── UI + scene ─────────────────────────────────────────────────

const settings: Settings = loadSettings()
const sound = new Sound()
const sfx = (name: SfxName, gain?: number, pan?: number) => sound.play(name, { gain, pan })
/** Stereo position of something on screen, for sounds at the bench. */
const panX = (x: number) => Math.max(-1, Math.min(1, (x / window.innerWidth) * 2 - 1)) * 0.6
const panCell = (cell: GridPos) => panX(scene.cellToScreen(cell).x)

const hud = new Hud(app, {
  onMenu: () => (menu.isOpen ? resume() : openMenu('pause')),
})
hud.onToast = (tone) => {
  if (tone === 'warn') sfx('error')
}

const scene = new WorkbenchScene(hud.getThreeHost(), {
  antialias: settings.graphics.antialias === 'auto' ? null : settings.graphics.antialias === 'on',
})
const readouts = new Readouts(hud.readoutLayer())

// ── Pause / title menu ─────────────────────────────────────────

const menu = new PauseMenu(app, settings, {
  onResume: () => resume(),
  onSave: () => {
    persist()
    hud.toast('Game saved', 'good')
  },
  onReset: () => {
    clearSave()
    hardReset()
    resume()
    hud.toast('A fresh start', 'warn')
  },
  onManual: () => {
    resume()
    if (screenMode !== 'bench') setScreenMode('bench')
    setTimeout(() => inspect(manual), 350)
  },
  onChange: (_s, what) => applySettings(what),
  onSfx: (name) => {
    // Menu sounds play even while paused.
    sound.setPaused(false)
    sfx(name)
    sound.setPaused(menu.isOpen)
  },
})
let pausedAt = 0
let pendingToasts: Array<[string, 'info' | 'warn' | 'good']> = []

function openMenu(mode: 'title' | 'pause'): void {
  if (menu.isOpen) return
  scene.rig.unlockPointer()
  scene.rig.blockKeys = true
  // Let go of anything mid-gesture.
  if (stroke) finishStroke()
  press = null
  pausedAt = Date.now()
  if (mode === 'pause') sfx('menuOpen')
  sound.setPaused(true)
  hud.setFps(null)
  menu.open(mode, { name: progress.businessName, hasSave: hasSave })
  updateAutoNote()
}

function resume(): void {
  if (!menu.isOpen) return
  const wasTitle = menu.currentMode === 'title'
  menu.close()
  sound.unlock()
  sound.setPaused(false)
  if (!wasTitle) sfx('menuClose')
  scene.rig.blockKeys = !!scene.inspecting
  // Parcels in the post don't arrive while the game is paused.
  const gap = Date.now() - pausedAt
  for (const d of progress.deliveries) d.eta += gap
  last = performance.now()
  for (const [m, t] of pendingToasts) hud.toast(m, t)
  pendingToasts = []
  if (wasTitle && !greeted && progress.businessName) {
    greeted = true
    setTimeout(() => hud.toast(`Welcome back to ${progress.businessName}`, 'good'), 300)
  }
  refresh()
}

function applySettings(what = 'all'): void {
  const g = settings.graphics
  if (what === 'all' || what === 'sound') {
    sound.setLevels(settings.sound)
    sound.muteInBackground = settings.sound.muteInBackground
  }
  if (what === 'all' || what === 'quality') {
    if (g.quality === 'auto') scene.setAutoQuality()
    else scene.setQuality(({ low: 0, medium: 1, high: 2, ultra: 3 } as const)[g.quality])
    updateAutoNote()
  }
  if (what === 'all' || what === 'shadows') scene.setShadows(g.shadows)
  if (what === 'all' || what === 'weather') {
    scene.setWeather(settings.world.weather, what === 'all')
    sound.setWeather(settings.world.weather, what === 'all')
  }
  if (what === 'all' || what === 'fov') scene.rig.walkFov = g.fov
  if (what === 'all' || what === 'controls') {
    scene.rig.sensitivity = settings.controls.sensitivity
    scene.rig.invertY = settings.controls.invertY
  }
  saveSettings(settings)
}

function updateAutoNote(): void {
  const names = ['Low', 'Medium', 'High', 'Ultra']
  menu.setAutoLevelNote(`Auto: running at ${names[scene.qualityLevel]} right now`)
}

// Browsers only start audio from a click or key press.
const unlockAudio = () => sound.unlock()
window.addEventListener('pointerdown', unlockAudio, { capture: true })
window.addEventListener('keydown', unlockAudio, { capture: true })
scene.rig.onLockChange = (locked) => {
  if (!locked) lockReleasedAt = performance.now()
  updateStatus()
}
scene.rig.onStep = () => sfx('step', 0.6)
scene.packing.onPhase = (phase) => {
  if (phase === 'drop') sfx('boardUp', 0.7)
  if (phase === 'fold') {
    sfx('boxDrop')
    setTimeout(() => sfx('boxFold'), 120)
  }
  if (phase === 'tape') sfx('tape')
  if (phase === 'label') sfx('printer')
}
let lockReleasedAt = 0
scene.rig.onWheelOverride = (e) => {
  if (!hand || screenMode !== 'bench') return false
  wheelAcc += e.deltaY
  if (Math.abs(wheelAcc) >= 60) {
    rotateHand(wheelAcc > 0 ? 1 : 3)
    wheelAcc = 0
  }
  return true
}
let wheelAcc = 0

const DESK_TOP = DESK_HEIGHT

function deskPaper(id: string, w: number, h: number, x: number, z: number, rot: number, opts: ConstructorParameters<typeof Paper>[3] = {}): Paper {
  const p = new Paper(id, w, h, opts)
  p.setHome(new THREE.Vector3(x, DESK_TOP + 0.0045, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), true)
  p.draggable = true
  scene.addPaper(p)
  return p
}

const catalogue = deskPaper('catalogue', 0.15, 0.2, -0.2, 0.25, 0.16, { px: 760, backing: { color: 0x243447, pad: 0.005, thick: 0.004 } })
const registration = deskPaper('registration', 0.12, 0.16, -0.43, 0.25, -0.12, { px: 600 })
const manual = deskPaper('manual', 0.1, 0.13, -0.53, -0.2, 0.22, { px: 520, backing: { color: 0xd9b840, pad: 0.002, thick: 0.003 } })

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

/** Parts you placed (not the customer's) per type. */
function ownParts(b: BoardState): Map<ComponentId, number> {
  const m = new Map<ComponentId, number>()
  for (const c of b.components) if (!c.locked) m.set(c.type, (m.get(c.type) ?? 0) + 1)
  return m
}

function addStock(id: ComponentId, n: number): void {
  progress.stock[id] = Math.max(0, stockOf(progress, id) + n)
}

function tallyFor(order: ActiveOrder, active: boolean): NonNullable<NoteState['tally']> {
  const par = fullPar(order.spec)
  if (!active) return { parts: 0, blank: 0, copper: 0, profit: 0, stars: 1, list: 0, par }
  const parts = partsUsedCost(progress, board)
  const { blank, copper } = shipCosts(progress, board)
  const list = listPriceBom(board)
  return {
    parts,
    blank,
    copper,
    profit: roundMoney(order.spec.price - parts - blank - copper),
    stars: starsFor(list, par),
    list,
    par,
  }
}

/** Re-simulate the board and push everything to the scene and HUD. */
function refresh(): void {
  circuit = analyzeCircuit(board)
  const order = activeOrder()
  validation = order ? validateOrder(board, order.spec, circuit) : null
  circuitSounds(order?.instanceId ?? null)
  if (!carrying) scene.syncBoard(board, circuit)
  const parts = unlockedParts(progress)
  scene.setBins(parts, (id) => stockOf(progress, id), (id) => onOrder(progress, id), hand?.type ?? null)
  scene.setBlanks(
    blankSizes(progress).map((s) => ({ ...s, price: formatMoney(blankCost(progress, s.w, s.h)) })),
    { w: board.width, h: board.height },
  )
  scene.setShippedCount(progress.boardsShipped)
  scene.setBusinessName(progress.businessName)
  hud.setBusinessName(progress.businessName)
  syncNotes()
  paintPapers()
  updateReadouts()
  hud.renderStats(progress)
  updateHoverVisuals()
  updateStatus()
}

/**
 * Sounds from the board itself: a chime when the checklist goes green, a
 * pop when an LED is driven too hard, a crackle on a short, and the buzz of
 * a powered buzzer while you're at the bench.
 */
let lastCircuit = { order: null as string | null, ok: false, burnt: 0, short: false }
function circuitSounds(orderId: string | null): void {
  let burnt = 0
  let buzzing = false
  for (const c of board.components) {
    const r = circuit.parts.get(c.uid)
    if (!r) continue
    if (r.overdriven) burnt++
    if (COMPONENT_CATALOG[c.type].e.kind === 'buzzer' && r.working) buzzing = true
  }
  const ok = !!validation?.ok
  const same = lastCircuit.order === orderId
  if (same) {
    if (ok && !lastCircuit.ok) sfx('valid')
    if (burnt > lastCircuit.burnt) sfx('pop')
    if (circuit.hasShort && !lastCircuit.short) sfx('zap')
  }
  lastCircuit = { order: orderId, ok, burnt, short: circuit.hasShort }
  sound.setBuzz(buzzing && screenMode === 'bench' && !carrying && !menu.isOpen)
}

function syncNotes(): void {
  const live = new Set(orders.map((o) => o.instanceId))
  for (const [id, p] of notes) {
    if (!live.has(id)) {
      scene.removePaper(p)
      notes.delete(id)
    }
  }
  orders.forEach((o, i) => {
    let p = notes.get(o.instanceId)
    if (!p) {
      p = new Paper(`note-${o.instanceId}`, 0.095, 0.134, { px: 600 })
      p.draggable = true
      const slot = o.note ?? NOTE_SLOTS[i % NOTE_SLOTS.length]
      const home = new THREE.Vector3(slot[0], DESK_TOP + 0.0006 + i * 0.0004, slot[1])
      p.setHome(home, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, slot[2], 0)), true)
      // New jobs slide in from the side of the desk.
      p.root.position.add(new THREE.Vector3(0.35, 0.12, 0.15))
      scene.addPaper(p)
      notes.set(o.instanceId, p)
    }
    const active = o.instanceId === activeOrder()?.instanceId
    const state: NoteState = {
      order: o,
      active,
      validation: active ? validation : null,
      tally: tallyFor(o, active),
      board: { w: board.width, h: board.height },
      passArmed: passArmed === o.instanceId,
      hint: hintsOpen.has(o.instanceId),
      bestStars: blueprints[o.spec.key]?.stars ?? null,
      carrying,
    }
    p.paint(noteKey(state), paintNote(state))
  })
}

let paperClock = 0
function paintPapers(): void {
  const now = Date.now()
  const parts = unlockedParts(progress)
  catalogue.paint(catalogueKey(catTab, progress, parts, now), paintCatalogue(catTab, progress, parts, now))
  const caret = regEditing && Math.floor(now / 500) % 2 === 0
  registration.paint(JSON.stringify([progress.businessName, regDraft, regEditing, caret]), paintRegistration(progress.businessName, regDraft, regEditing, caret))
  manual.paint(manualPage, paintManual(manualPage))
  scene.clipboard.paint(clipboardKey(progress, prod, blueprints), paintClipboard(progress, prod, blueprints))
}

/** Tags over the parts: what each one is doing electrically. */
function updateReadouts(): void {
  const show = screenMode === 'bench' && !carrying && !scene.inspecting
  readouts.setVisible(show)
  if (!show) return
  const spec = activeOrder()?.spec ?? null
  const focusUid = hoverCell ? componentAt(board, hoverCell)?.uid : undefined
  const items: ReadoutItem[] = []
  for (const c of board.components) {
    const focus = c.uid === focusUid
    const r = circuit.parts.get(c.uid)
    const tag = readoutFor(c.type, r, spec, focus, circuit.hasShort)
    if (!tag) continue
    const anchor = scene.boardView.partAnchor(c.uid)
    if (!anchor) continue
    items.push({ key: c.uid, anchor, html: tag.html, tone: tag.tone, focus })
  }
  readouts.setItems(items)
}

function persist(): void {
  stashBoard()
  saveGame(buildSavePayload({ progress, orders, activeOrderId, blueprints, production: prod, recent }))
}

function pushUndo(snapshot: SerializedBoard = serializeBoard(board)): void {
  undoStack.push(snapshot)
  if (undoStack.length > 60) undoStack.shift()
}

/** Undo also moves parts between the board and the bins. */
function undo(): void {
  returnHand()
  const prev = undoStack[undoStack.length - 1]
  if (!prev) {
    hud.toast('Nothing to undo')
    return
  }
  const restored = deserializeBoard(prev)
  const now = ownParts(board)
  const then = ownParts(restored)
  for (const [id, n] of then) {
    const need = n - (now.get(id) ?? 0)
    if (need > stockOf(progress, id)) {
      hud.toast(`Not enough ${COMPONENT_CATALOG[id].name} in the bin to undo that`, 'warn')
      return
    }
  }
  undoStack.pop()
  for (const id of new Set([...now.keys(), ...then.keys()])) addStock(id, (now.get(id) ?? 0) - (then.get(id) ?? 0))
  board = restored
  refresh()
}

// ── Modes ──────────────────────────────────────────────────────

function setScreenMode(mode: ScreenMode): void {
  if (screenMode === mode) return
  if (mode === 'walk') {
    returnHand()
    setKnife(false)
  }
  if (scene.inspecting && scene.inspecting !== scene.clipboard) putDown()
  if (mode === 'bench' && carrying) {
    carrying = false
    scene.carryBoard(false)
    hud.toast('Board back on the mat')
  }
  screenMode = mode
  sfx('sit', 0.8)
  stroke = null
  press = null
  hud.setScreenMode(mode)
  scene.setCameraMode(mode)
  requestAnimationFrame(updateInsets)
  if (mode === 'walk') {
    scene.setGhost(null, null, 0, true)
    scene.setHover(null, null)
    scene.setBinHover(null)
  }
  if (mode === 'bench' && !progress.businessName && !greeted) {
    greeted = true
    setTimeout(() => {
      if (screenMode !== 'bench') return
      regEditing = true
      regDraft = ''
      inspect(registration)
    }, 700)
  }
  refresh()
}

function inspect(p: Paper | null): void {
  if (p && p !== scene.inspecting) sfx('paperUp')
  else if (!p && scene.inspecting) sfx('paperDown')
  if (scene.inspecting) scene.inspecting.setHover(null)
  scene.inspect(p)
  scene.rig.blockKeys = !!p
  if (p) {
    scene.rig.unlockPointer()
    returnHand()
  }
  if (p !== registration) regEditing = false
  passArmed = null
  refresh()
}

function putDown(): void {
  if (scene.inspecting === registration && regEditing && progress.businessName) regEditing = false
  inspect(null)
}

function setKnife(on: boolean): void {
  if (on === knife) return
  knife = on
  sfx('knife', on ? 1 : 0.6)
  if (on) returnHand()
  scene.setKnifeInHand(on)
  updateHoverVisuals()
  updateStatus()
}

// ── Parts in hand ─────────────────────────────────────────────

function grabFromBin(id: ComponentId): boolean {
  if (stockOf(progress, id) <= 0) {
    hud.toast(`The ${COMPONENT_CATALOG[id].name} bin is empty — order more from the catalogue (C)`, 'warn')
    return false
  }
  returnHand()
  setKnife(false)
  addStock(id, -1)
  const binAt = scene.bins.binWorld(id)
  sfx('pick', 1, binAt ? panX(scene.worldToScreen(binAt).x) : 0)
  hand = { type: id, rotation: lastRotation.get(id) ?? 0 }
  scene.setHeld(id, hand.rotation)
  refresh()
  return true
}

function returnHand(): void {
  if (!hand) return
  addStock(hand.type, 1)
  sfx('return')
  hand = null
  scene.setHeld(null)
  refresh()
}

function rotateHand(step = 1): void {
  if (!hand) return
  hand.rotation = (hand.rotation + step) % 4
  sfx('rotate')
  lastRotation.set(hand.type, hand.rotation)
  scene.setHeld(hand.type, hand.rotation)
  updateHoverVisuals()
}

function placeHand(cell: GridPos): boolean {
  if (!hand) return false
  if (!canPlace(board, hand.type, cell, hand.rotation)) {
    hud.toast('It doesn’t fit there — turn it with R or the wheel', 'warn')
    return false
  }
  const spec = activeOrder()?.spec
  const fam = familyOf(hand.type)
  if (spec && fam !== 'resistor' && fam !== 'jumper' && !spec.bom[hand.type]) {
    hud.toast(`${COMPONENT_CATALOG[hand.type].name} isn’t on this job’s parts list`, 'warn')
  }
  pushUndo()
  placeComponent(board, hand.type, cell, hand.rotation)
  sfx('place', 1, panCell(cell))
  hand = null
  scene.setHeld(null)
  refresh()
  return true
}

/** Lift a placed part off the board into the hand. */
function pickUpPart(cell: GridPos): boolean {
  const occupant = componentAt(board, cell)
  if (!occupant) return false
  if (occupant.locked) {
    hud.toast('That part was fitted by the customer', 'warn')
    return false
  }
  pushUndo()
  removeComponent(board, occupant.uid)
  sfx('pick', 1, panCell(cell))
  // The part is still "out of the bin" while in hand: count it back for undo.
  hand = { type: occupant.type, rotation: occupant.rotation }
  scene.setHeld(occupant.type, occupant.rotation)
  refresh()
  return true
}

// ── Blanks, carrying and packing ──────────────────────────────

function swapBlank(w: number, h: number): void {
  const order = activeOrder()
  if (!order) return
  if (board.width === w && board.height === h) return
  if (sizeLocked(order.spec)) {
    hud.toast(`This job comes on the customer’s own ${order.spec.board.w}×${order.spec.board.h} panel`, 'warn')
    return
  }
  const fits = (p: GridPos) => p.x >= 0 && p.y >= 0 && p.x < w && p.y < h
  const ok =
    board.components.every((c) => footprintCells(c.type, c.origin, c.rotation).every(fits)) &&
    board.traces.every((t) => fits(t.a) && fits(t.b))
  if (!ok) {
    hud.toast(`Your work won’t fit on a ${w}×${h} — clear some of it first`, 'warn')
    return
  }
  pushUndo()
  const next = boardForSpec(order.spec, { w, h })
  for (const c of board.components) if (!c.locked) placeComponent(next, c.type, c.origin, c.rotation)
  for (const t of board.traces) addTrace(next, t.a, t.b)
  board = next
  sfx('blank')
  hud.toast(`Swapped to a ${w}×${h} blank (${formatMoney(blankCost(progress, w, h))})`)
  refresh()
}

function pickUpBoard(): void {
  const order = activeOrder()
  if (!order || carrying) return
  if (!validation?.ok) {
    hud.toast(validation?.problem ? `Not ready: ${validation.problem}` : 'Not ready yet', 'warn')
    return
  }
  returnHand()
  setKnife(false)
  if (scene.inspecting) inspect(null)
  carrying = true
  sfx('boardUp')
  setScreenMode('walk')
  scene.carryBoard(true)
  hud.toast('Carry it to the packing table by the right-hand window', 'good')
  refresh()
}

function packBoard(): void {
  const order = activeOrder()
  if (!order || !carrying) return
  const finished = serializeBoard(board)
  scene.packBoard({ from: progress.businessName, to: order.spec.customer, title: order.spec.title }, () => {
    carrying = false
    ship(order, deserializeBoard(finished))
  })
  updateStatus()
}

function ship(order: ActiveOrder, built: BoardState): void {
  const t = order.spec
  const { blank, copper } = shipCosts(progress, built)
  const parts = partsUsedCost(progress, built)
  const list = listPriceBom(built)
  const stars = starsFor(list, fullPar(t))
  const profit = roundMoney(t.price - parts - blank - copper)
  progress.cash = roundMoney(progress.cash + t.price - blank - copper)
  progress.reputation += t.rep + (stars - 1)
  progress.boardsShipped += 1
  sfx('cash')
  setTimeout(() => sfx('order'), 1400)

  const result = recordBlueprint(blueprints, makeBlueprint(t, built, list, stars))
  if (level(progress, 'production_line') > 0 && !prod.selected) prod.selected = t.key
  const bpNote = result === 'new' ? ' · blueprint filed' : result === 'improved' ? ' · blueprint improved' : ''
  hud.toast(`${t.title} is on its way to ${t.customer}: ${formatMoney(t.price)} in, ${formatMoney(profit)} profit · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}${bpNote}`, 'good')

  orders = orders.filter((o) => o.instanceId !== order.instanceId)
  activeOrderId = null
  boardOrderId = null
  ensureOrders()
  refresh()
  persist()
}

function declineOrder(id: string): void {
  const gone = orders.find((o) => o.instanceId === id)
  if (!gone) return
  // Parts on its board go back in the bins.
  const b = id === boardOrderId ? board : gone.draft ? deserializeBoard(gone.draft) : null
  if (b) for (const [type, n] of ownParts(b)) addStock(type, n)
  if (boardOrderId === id) boardOrderId = null
  orders = orders.filter((o) => o.instanceId !== id)
  if (activeOrderId === id) activeOrderId = null
  passArmed = null
  ensureOrders()
  hud.toast(`Passed on ${gone.spec.title}`)
  refresh()
  persist()
}

function activateOrder(id: string): void {
  if (id === activeOrderId) return
  returnHand()
  stashBoard()
  activeOrderId = id
  loadActiveBoard()
  hud.toast(`Working on ${activeOrder()?.spec.title}`)
  refresh()
}

function buy(id: string): void {
  const res = purchaseUpgrade(progress, id)
  hud.toast(res.message, res.ok ? 'good' : 'warn')
  if (!res.ok) return
  const def = UPGRADE_BY_ID.get(id)
  ensureStock(progress)
  if (def?.partIds?.length) sfx('unlock')
  if (def?.partIds?.length) hud.toast(`New bin on the bench: ${def.partIds.map((p) => COMPONENT_CATALOG[p].name).join(', ')}`, 'good')
  if (id === 'production_line') {
    prod.selected = prod.selected ?? Object.keys(blueprints)[0] ?? null
    hud.toast('The assembly line is by the window — its clipboard is on the stand', 'good')
  }
  ensureOrders()
  refresh()
  persist()
}

function signRegistration(): void {
  const name = regDraft.trim().replace(/\s+/g, ' ').slice(0, 30)
  if (name.length < 2) return
  const first = !progress.businessName
  progress.businessName = name
  regEditing = false
  hud.toast(first ? `${name} is open for business` : `Renamed to ${name}`, 'good')
  persist()
  refresh()
  setTimeout(() => {
    if (scene.inspecting === registration) inspect(null)
  }, first ? 900 : 500)
}

// ── Paper buttons ─────────────────────────────────────────────

function pressPaper(p: Paper, spot: string): void {
  const [kind, arg] = spot.split(':')
  sfx(kind === 'tab' || kind === 'page' || kind === 'field' ? 'paperDown' : 'stamp', kind === 'tab' || kind === 'page' ? 0.6 : 1)
  if (p === catalogue) {
    if (kind === 'tab') catTab = arg as CatalogueTab
    if (kind === 'buy') {
      const res = orderPack(progress, arg as ComponentId)
      hud.toast(res.message, res.ok ? 'good' : 'warn')
      if (res.ok) persist()
    }
    if (kind === 'up') buy(arg)
  } else if (p === registration) {
    if (kind === 'sign') signRegistration()
    if (kind === 'rename' || kind === 'field') {
      if (!regEditing) regDraft = progress.businessName
      regEditing = true
    }
  } else if (p === manual) {
    if (kind === 'page') manualPage = arg as ManualPage
  } else if (p === scene.clipboard) {
    if (kind === 'toggle') prod.running = !prod.running
    if (kind === 'produce') {
      prod.selected = arg
      hud.toast(`The line is now building ${blueprints[arg]?.title ?? arg}`, 'good')
    }
    persist()
  } else {
    const orderId = [...notes].find(([, n]) => n === p)?.[0]
    if (!orderId) return
    if (kind === 'activate') {
      activateOrder(orderId)
      inspect(null)
      return
    }
    if (kind === 'pass') {
      if (passArmed === orderId) declineOrder(orderId)
      else passArmed = orderId
    } else passArmed = null
    if (kind === 'hint') {
      if (hintsOpen.has(orderId)) hintsOpen.delete(orderId)
      else hintsOpen.add(orderId)
    }
    if (kind === 'carry') {
      pickUpBoard()
      return
    }
  }
  refresh()
}

// ── Hover feedback ────────────────────────────────────────────

function updateHoverVisuals(): void {
  if (screenMode !== 'bench' || scene.inspecting) {
    scene.setGhost(null, null, 0, true)
    scene.setHover(null, null)
    scene.setBinHover(null)
    return
  }
  scene.setBinHover(hoverIt?.kind === 'bin' ? hoverIt.part : null)
  if (!hoverCell) {
    scene.setGhost(null, null, 0, true)
    scene.setHover(null, null)
    return
  }
  const occupant = componentAt(board, hoverCell)
  if (hand) {
    scene.setGhost(hand.type, hoverCell, hand.rotation, canPlace(board, hand.type, hoverCell, hand.rotation))
    scene.setHover(null, null)
    return
  }
  scene.setGhost(null, null, 0, true)
  if (occupant) {
    scene.setHover(hoverCell, occupant.locked ? 'locked' : knife ? 'erase' : 'place', footprintCells(occupant.type, occupant.origin, occupant.rotation))
  } else {
    scene.setHover(hoverCell, knife ? 'erase' : 'wire')
  }
}

const BENCH_HINTS =
  '<kbd>W A S D</kbd>or drag the desk to look around <kbd>Wheel</kbd>zoom <kbd>H</kbd>recentre · <kbd>R</kbd>turn part <kbd>X</kbd>knife <kbd>C</kbd>catalogue <kbd>Space</kbd>pick up board <kbd>Ctrl Z</kbd>undo <kbd>E</kbd>stand up <kbd>Esc</kbd>menu'

function updateStatus(): void {
  if (screenMode === 'walk') {
    hud.setHints(
      carrying
        ? 'Carrying the board · the packing table is by the right-hand window · <kbd>E</kbd>sit back down'
        : 'Click to look around · <kbd>W A S D</kbd>walk · click the desk or <kbd>E</kbd>to sit · <kbd>Esc</kbd>frees the mouse, again for the menu',
    )
    const order = activeOrder()
    hud.setStatus(
      scene.inspecting === scene.clipboard
        ? 'Click outside the clipboard or press Esc to put it back'
        : carrying
          ? `Carrying ${order?.spec.title ?? 'the board'} — click the open box on the packing table`
          : scene.rig.isLocked()
            ? 'WASD to walk · click the desk to sit · Esc frees the mouse'
            : 'Click to look around · click the desk or press E to sit down',
    )
    return
  }
  hud.setHints(scene.inspecting ? '<kbd>Esc</kbd>or click outside to put it down' : BENCH_HINTS)
  if (scene.inspecting) {
    hud.setStatus(
      scene.inspecting === registration && regEditing
        ? 'Type the name of your business, then press Enter'
        : 'Click the buttons on the paper · click outside to put it down',
    )
    return
  }
  if (hand) {
    const def = COMPONENT_CATALOG[hand.type]
    hud.setStatus(`Holding ${def.name} — click a pad to place it · R or wheel turns it · right-click puts it back`)
    return
  }
  const it = hoverIt
  if (it?.kind === 'board' && hoverCell) {
    const occupant = componentAt(board, hoverCell)
    if (occupant) {
      const r = circuit.parts.get(occupant.uid)
      const def = COMPONENT_CATALOG[occupant.type]
      const pinIdx = occupant.pinCells.findIndex((p) => sameCell(p, hoverCell!))
      const pinName = pinIdx >= 0 ? def.pins[pinIdx].name : ''
      const action = occupant.locked ? ' · fitted by the customer' : knife ? ' · click to pull it off' : ' · click to pick it up, drag for copper'
      hud.setStatus(`${def.name}${pinName ? ` [pin ${pinName}]` : ''}: ${r?.message ?? ''}${action}`)
      return
    }
    if (isKeepOut(board, hoverCell)) {
      hud.setStatus('Mounting hole — no parts or copper here')
      return
    }
  }
  if (it?.kind === 'board' && !it.cell) {
    hud.setStatus(validation?.ok ? 'Finished! Click the board’s edge (or Space) to pick it up' : 'The board edge — pick it up here once the checklist is done')
    return
  }
  if (it?.kind === 'bin') {
    const def = COMPONENT_CATALOG[it.part]
    const n = stockOf(progress, it.part)
    hud.setStatus(`${def.name} — ${n} in the bin${onOrder(progress, it.part) ? `, ${onOrder(progress, it.part)} on the way` : ''} · ${def.description}`)
    return
  }
  if (it?.kind === 'blank') {
    hud.setStatus(`${it.w}×${it.h} blank board · ${formatMoney(blankCost(progress, it.w, it.h))} — click to swap to this size`)
    return
  }
  if (it?.kind === 'knife') {
    hud.setStatus(knife ? 'Put the knife down' : 'Craft knife — pick it up to cut copper and pull parts')
    return
  }
  if (it?.kind === 'paper') {
    const what = it.paper === catalogue ? 'Sparks & Sons catalogue — order parts and licences' : it.paper === registration ? 'Business registration' : it.paper === manual ? 'Bench notes — how things work' : 'Work order'
    hud.setStatus(`${what} · click to read · drag to move`)
    return
  }
  hud.setStatus(
    knife
      ? 'Craft knife: drag over copper to cut it, click a part to pull it off · X puts it down'
      : 'Drag parts from the bins onto the board · drag between pads to lay copper',
  )
}

function updateCursor(): void {
  const c = scene.renderer.domElement
  if (screenMode === 'walk') return
  if (scene.inspecting) {
    c.style.cursor = scene.inspecting.hover ? 'pointer' : 'default'
    return
  }
  if (press?.drag) c.style.cursor = 'grabbing'
  else if (hand) c.style.cursor = 'grabbing'
  else if (knife) c.style.cursor = 'crosshair'
  else if (hoverIt && hoverIt.kind !== 'desk' && !(hoverIt.kind === 'board' && hoverIt.cell && !componentAt(board, hoverIt.cell))) c.style.cursor = 'pointer'
  else c.style.cursor = hoverIt?.kind === 'board' ? 'crosshair' : 'grab'
}

// ── Pointer input on the 3D view ──────────────────────────────

const canvas = scene.renderer.domElement
canvas.style.touchAction = 'none'

function screenPoint(ev: PointerEvent): { x: number; y: number } {
  if (screenMode === 'walk' && scene.rig.isLocked()) {
    const rect = canvas.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }
  return { x: ev.clientX, y: ev.clientY }
}

function clickReading(x: number, y: number): void {
  const spot = scene.readingAt(x, y)
  const p = scene.inspecting
  if (!p) return
  if (spot === 'miss') {
    putDown()
    return
  }
  if (spot) pressPaper(p, spot)
}

canvas.addEventListener('pointerdown', (ev) => {
  if (ev.button === 2) {
    rightDown = { x: ev.clientX, y: ev.clientY }
    return
  }
  if (ev.button !== 0 || scene.packing.busy) return
  const { x, y } = screenPoint(ev)

  if (scene.inspecting) {
    clickReading(x, y)
    return
  }

  if (screenMode === 'walk') {
    const h = scene.interactAt(x, y, 2.4)
    if (h?.it.kind === 'pack') {
      if (carrying) packBoard()
      else hud.toast('Finished boards get boxed here. Pick one up off the mat when its checklist is done.')
      return
    }
    if (h?.it.kind === 'paper' && h.it.paper === scene.clipboard) {
      inspect(scene.clipboard)
      return
    }
    if (h && h.distance < 2.2 && h.it.kind !== 'paper') {
      setScreenMode('bench')
      return
    }
    if (h?.it.kind === 'paper') {
      setScreenMode('bench')
      return
    }
    if (!scene.rig.isLocked()) scene.rig.lockPointer()
    return
  }

  const h = scene.interactAt(x, y)
  const it = h?.it ?? null
  press = { x, y, it, moved: false }
  canvas.setPointerCapture(ev.pointerId)

  if (!it) {
    if (hand) returnHand()
    else startDeskPan(ev)
    return
  }
  switch (it.kind) {
    case 'bin':
      if (hand?.type === it.part) {
        returnHand()
        press = null
      } else if (grabFromBin(it.part)) press.grabbed = true
      return
    case 'board': {
      if (!it.cell) {
        if (hand) returnHand()
        else pickUpBoard()
        return
      }
      hoverCell = it.cell
      if (hand) {
        placeHand(it.cell)
        press = null
        return
      }
      const occupant = componentAt(board, it.cell)
      if (knife) {
        stroke = { kind: 'erase', path: [it.cell], added: new Set(), before: serializeBoard(board), changed: false }
        return
      }
      // Dragging from a pad lays copper (pins included); a plain click on a
      // part picks it up (see finishStroke).
      stroke = { kind: 'wire', path: [it.cell], added: new Set(), before: serializeBoard(board), changed: false, pick: !!occupant }
      return
    }
    case 'paper': {
      if (hand) returnHand()
      const pt = scene.deskPoint(x, y)
      if (it.paper.draggable && pt) press.drag = { paper: it.paper, offset: it.paper.home.pos.clone().sub(pt) }
      return
    }
    case 'blank':
      if (hand) returnHand()
      swapBlank(it.w, it.h)
      return
    case 'knife':
      setKnife(!knife)
      return
    case 'desk':
    case 'pack':
      if (hand) returnHand()
      else startDeskPan(ev)
      return
  }
})

/** Left-drag on bare desk slides the view around, like moving a map. */
function startDeskPan(ev: PointerEvent): void {
  if (scene.rig.beginGrabPan(ev.clientX, ev.clientY, ev.pointerId)) {
    press = null
    canvas.style.cursor = 'grabbing'
  }
}

canvas.addEventListener('pointermove', (ev) => {
  const { x, y } = screenPoint(ev)
  if (screenMode === 'walk') {
    if (!scene.rig.isLocked()) {
      if (scene.inspecting) {
        const spot = scene.readingAt(x, y)
        scene.inspecting.setHover(spot === 'miss' ? null : spot)
        canvas.style.cursor = spot && spot !== 'miss' ? 'pointer' : 'default'
      } else {
        canvas.style.cursor = scene.hitWorkArea(x, y) ? 'pointer' : 'grab'
      }
    }
    return
  }
  if (scene.inspecting) {
    const spot = scene.readingAt(x, y)
    scene.inspecting.setHover(spot === 'miss' ? null : spot)
    updateCursor()
    return
  }
  if (scene.rig.isLooking()) return
  if (press && !press.moved && Math.hypot(x - press.x, y - press.y) > 6) press.moved = true

  if (press?.drag && press.moved) {
    const pt = scene.deskPoint(x, y)
    if (pt) {
      const p = press.drag.paper
      p.home.pos.set(pt.x + press.drag.offset.x, p.home.pos.y, pt.z + press.drag.offset.z)
    }
    updateCursor()
    return
  }

  const h = scene.interactAt(x, y)
  hoverIt = h?.it ?? null
  const cell = hoverIt?.kind === 'board' ? hoverIt.cell : null
  const changedCell = !(cell && hoverCell && sameCell(cell, hoverCell)) && !(cell === null && hoverCell === null)
  hoverCell = cell
  if (stroke && cell) extendStroke(cell)
  if (hand) {
    const over = hoverIt?.kind === 'bin' ? scene.bins.binWorld(hoverIt.part)?.setY(DESK_TOP + 0.06) : null
    scene.moveHeld(cell ? null : (over ?? scene.deskPoint(x, y, 0.03)))
  }
  if (changedCell) updateReadouts()
  updateHoverVisuals()
  updateStatus()
  updateCursor()
})

canvas.addEventListener('pointerleave', () => {
  if (stroke) return
  hoverCell = null
  hoverIt = null
  updateHoverVisuals()
})

window.addEventListener('pointerup', (ev) => {
  if (ev.button === 2) {
    const r = rightDown
    rightDown = null
    if (r && Math.hypot(ev.clientX - r.x, ev.clientY - r.y) < 5) {
      if (scene.inspecting) putDown()
      else if (hand) returnHand()
      else if (knife) setKnife(false)
    }
    return
  }
  if (ev.button !== 0) return
  if (screenMode === 'bench') requestAnimationFrame(updateCursor)
  const p = press
  press = null
  if (stroke) {
    finishStroke()
    return
  }
  if (!p) return
  if (p.drag) {
    if (p.moved) {
      // Remember where an order note was left.
      const id = [...notes].find(([, n]) => n === p.drag!.paper)?.[0]
      const order = orders.find((o) => o.instanceId === id)
      const pos = p.drag.paper.home.pos
      const rot = new THREE.Euler().setFromQuaternion(p.drag.paper.home.quat).y
      if (order) order.note = [pos.x, pos.z, rot]
      sfx('paperDown', 0.5)
      updateCursor()
    } else {
      inspect(p.drag.paper)
    }
    return
  }
  if (p.it?.kind === 'paper' && !p.moved) {
    inspect(p.it.paper)
    return
  }
  // Releasing a dragged part: onto a pad places it, anywhere else returns it.
  if (hand && p.grabbed && p.moved) {
    if (hoverCell) placeHand(hoverCell)
    else returnHand()
  }
})

function finishStroke(): void {
  const s = stroke!
  stroke = null
  if (s.kind === 'erase' && s.path.length === 1) {
    // A click (no drag) pulls the part under the knife, or cuts copper on a pad.
    const occupant = componentAt(board, s.path[0])
    if (occupant?.locked) {
      hud.toast('That part was fitted by the customer', 'warn')
    } else if (occupant) {
      removeComponent(board, occupant.uid)
      addStock(occupant.type, 1)
      sfx('cut', 1, panCell(s.path[0]))
      sfx('return')
      s.changed = true
    } else if (removeTracesAt(board, s.path[0]) > 0) {
      sfx('cut', 1, panCell(s.path[0]))
      s.changed = true
    }
  }
  if (s.changed) {
    pushUndo(s.before)
    refresh()
  } else if (s.kind === 'wire' && s.pick && s.path.length === 1) {
    pickUpPart(s.path[0])
  } else if (s.kind === 'wire' && s.path.length === 1) {
    hud.setStatus('Hold the mouse button and drag from pad to pad to lay copper')
  }
}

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
          sfx('unwire', 1, panCell(step))
          changed = true
        }
        s.path.pop()
      } else {
        if (addTrace(board, cur, step)) {
          s.added.add(segmentKey(cur, step))
          sfx('wire', 1, panCell(step))
          changed = true
        }
        s.path.push(step)
      }
    } else {
      if (removeTrace(board, cur, step)) {
        sfx('cut', 1, panCell(step))
        changed = true
      }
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
  if (menu.isOpen) {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault()
      if (menu.currentMode === 'pause') resume()
    }
    return
  }
  if (e.code === 'KeyP') {
    openMenu('pause')
    return
  }
  // Typing the business name onto the registration form.
  if (scene.inspecting === registration && regEditing) {
    if (e.key === 'Enter') signRegistration()
    else if (e.key === 'Escape') {
      regEditing = false
      putDown()
    } else if (e.key === 'Backspace') regDraft = regDraft.slice(0, -1)
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && regDraft.length < 30) regDraft += e.key
    else return
    sfx('type')
    e.preventDefault()
    refresh()
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
    e.preventDefault()
    if (screenMode === 'bench') undo()
    return
  }
  if (e.code === 'Escape') {
    if (scene.inspecting) putDown()
    else if (hand) returnHand()
    else if (knife) setKnife(false)
    // The Esc that frees the captured mouse shouldn't also open the menu.
    else if (!scene.rig.isLocked() && performance.now() - lockReleasedAt > 250) openMenu('pause')
    return
  }
  if (scene.inspecting) return
  if (screenMode === 'walk') {
    if (e.code === 'KeyE') setScreenMode('bench')
    return
  }
  if (e.code === 'KeyE') {
    setScreenMode('walk')
    return
  }
  if (e.code === 'KeyR') rotateHand(e.shiftKey ? 3 : 1)
  if (e.code === 'KeyX' || e.code === 'Digit3') setKnife(!knife)
  if (e.code === 'Digit1') setKnife(false)
  if (e.code === 'KeyC') inspect(catalogue)
  if (e.code === 'Space') {
    e.preventDefault()
    pickUpBoard()
  }
})

// ── Reset & boot ───────────────────────────────────────────────

function hardReset(): void {
  if (scene.inspecting) inspect(null)
  hand = null
  scene.setHeld(null)
  setKnife(false)
  if (carrying) {
    carrying = false
    scene.carryBoard(false)
  }
  progress = createProgress()
  orders = []
  activeOrderId = null
  boardOrderId = null
  recent = []
  blueprints = {}
  prod = createProductionState()
  undoStack = []
  lastRotation.clear()
  greeted = false
  regDraft = ''
  ensureOrders()
  setScreenMode('walk')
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

let hasSave = false

function boot(): void {
  const data = loadGame()
  hasSave = !!data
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
      pendingToasts.push([`While you were away the line built ${off.boards} boards: +${formatMoney(off.cash)}`, 'good'])
    }
  }
  ensureOrders()
  hud.setScreenMode('walk')
  applySettings()
  refresh()
  requestAnimationFrame(updateInsets)
  openMenu('title')
}

boot()

let last = performance.now()
let fpsLast = last
let saveTimer = 0
let insetTimer = 0
let slowTimer = 0

let pausedRender = 0
let fpsFrames = 0
let fpsClock = 0

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now

  // Paused: nothing moves; the shop is redrawn now and then behind the menu.
  if (menu.isOpen) {
    pausedRender += dt
    if (pausedRender > 0.25) {
      pausedRender = 0
      scene.render(0)
    }
    requestAnimationFrame(frame)
    return
  }

  if (settings.graphics.showFps) {
    fpsFrames++
    fpsClock += (now - fpsLast) / 1000
    if (fpsClock >= 0.5) {
      hud.setFps(Math.round(fpsFrames / fpsClock))
      fpsFrames = 0
      fpsClock = 0
    }
  } else hud.setFps(null)
  fpsLast = now

  tickProduction(prod, progress, blueprints, dt)
  scene.syncLine(lineLevels(), prod, prod.status)
  hud.renderStats(progress)

  slowTimer += dt
  if (slowTimer > 0.25) {
    slowTimer = 0
    const arrived = receiveDeliveries(progress)
    if (arrived.length) {
      sfx('delivery')
      for (const d of arrived) hud.toast(`Delivery from Sparks & Sons: ${d.qty} × ${COMPONENT_CATALOG[d.part].name}`, 'good')
      refresh()
    }
  }
  paperClock += dt
  if (paperClock > 0.5) {
    paperClock = 0
    paintPapers()
  }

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

  if (screenMode === 'walk' && scene.rig.isLocked() && !scene.inspecting) {
    const t = scene.packing.busy ? null : scene.crosshairTarget()
    const label =
      t === 'pack'
        ? carrying
          ? `Click to pack ${activeOrder()?.spec.title ?? 'the board'}`
          : 'Packing table'
        : t === 'clipboard'
          ? 'Read the line’s clipboard'
          : t === 'desk'
            ? carrying
              ? 'Put the board back'
              : 'Click to sit'
            : ''
    hud.setCrosshair(true, label)
  } else {
    hud.setCrosshair(false)
  }

  scene.render(dt)
  readouts.update((p) => scene.worldToScreen(new THREE.Vector3(p.x, p.y, p.z)))
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

window.addEventListener('beforeunload', persist)
document.addEventListener('visibilitychange', () => {
  const hidden = document.visibilityState === 'hidden'
  sound.setHidden(hidden)
  if (hidden) {
    persist()
    // Switching away pauses the shop.
    openMenu('pause')
  }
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
    carrying,
    hand: hand?.type ?? null,
    stock: { ...progress.stock },
    name: progress.businessName,
    board: `${board.width}x${board.height}`,
  }),
  sit: () => {
    resume()
    setScreenMode('bench')
  },
  menu: (open: boolean) => (open ? openMenu('pause') : resume()),
  menuOpen: () => menu.isOpen,
  audio: () => ({ unlocked: sound.unlocked }),
  measure: (ms: number) => sound.measure(ms),
  levels: (l: Partial<Settings['sound']>) => {
    Object.assign(settings.sound, l)
    applySettings('sound')
  },
  weather: (w: 'sunny' | 'rainy') => {
    settings.world.weather = w
    applySettings('weather')
  },
  sfx: (n: SfxName) => sfx(n),
  settings: () => settings,
  stand: () => setScreenMode('walk'),
  carry: () => pickUpBoard(),
  pack: () => packBoard(),
  name: (n: string) => {
    regDraft = n
    signRegistration()
  },
  read: (id: 'catalogue' | 'registration' | 'manual' | 'clipboard' | 'note' | null) => {
    const p = id === 'catalogue' ? catalogue : id === 'registration' ? registration : id === 'manual' ? manual : id === 'clipboard' ? scene.clipboard : id === 'note' ? notes.get(activeOrder()?.instanceId ?? '') : null
    inspect(p ?? null)
  },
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
    for (const [type, n] of ownParts(board)) addStock(type, n)
    clearBoard(board)
    for (const [type, x, y, r] of parts) {
      if (placeComponent(board, type, { x, y }, r)) addStock(type, -1)
    }
    for (const path of paths) {
      for (let i = 1; i < path.length; i++) {
        addTrace(board, { x: path[i - 1][0], y: path[i - 1][1] }, { x: path[i][0], y: path[i][1] })
      }
    }
    refresh()
  },
  buy: (id: string) => buy(id),
  restock: (id: ComponentId) => orderPack(progress, id),
  cell: (x: number, y: number) => scene.cellToScreen({ x, y }),
  bin: (id: ComponentId) => {
    const p = scene.bins.binWorld(id)
    return p ? scene.worldToScreen(p) : null
  },
  view: (x: number, z: number, yaw: number, pitch: number) => scene.rig.setWalkPose(x, z, yaw, pitch),
  quality: (q: 0 | 1 | 2) => scene.setQuality(q),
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
