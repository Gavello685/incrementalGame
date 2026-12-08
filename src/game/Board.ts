import {
  COMPONENT_CATALOG,
  LEGACY_PART,
  rotateOffset,
  type ComponentId,
} from './Components.ts'

export interface GridPos {
  x: number
  y: number
}

export interface PlacedComponent {
  uid: string
  type: ComponentId
  /** Cell of pin 0. */
  origin: GridPos
  /** Quarter turns, 0..3. */
  rotation: number
  /** Absolute pin cells, in catalog pin order. */
  pinCells: GridPos[]
  /** Placed by the customer's spec: cannot be moved or removed. */
  locked?: boolean
}

export interface Trace {
  a: GridPos
  b: GridPos
}

export interface BoardState {
  width: number
  height: number
  components: PlacedComponent[]
  traces: Trace[]
  /** Mounting holes / keep-out cells (cell keys): no parts, no copper. */
  keepOut: string[]
}

let uidCounter = 0
function nextUid(): string {
  uidCounter += 1
  return `c${uidCounter}`
}

export function createBoard(width = 8, height = 6): BoardState {
  return { width, height, components: [], traces: [], keepOut: [] }
}

export function resetUidCounter(value = 0): void {
  uidCounter = value
}

export function cellKey(p: GridPos): string {
  return `${p.x},${p.y}`
}

export function parseCellKey(k: string): GridPos {
  const [x, y] = k.split(',').map(Number)
  return { x, y }
}

export function sameCell(a: GridPos, b: GridPos): boolean {
  return a.x === b.x && a.y === b.y
}

export function isAdjacent(a: GridPos, b: GridPos): boolean {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1
}

export function inBounds(board: BoardState, p: GridPos): boolean {
  return p.x >= 0 && p.y >= 0 && p.x < board.width && p.y < board.height
}

/** Pin cells for a part placed with pin 0 at `origin`. */
export function pinCellsFor(
  type: ComponentId,
  origin: GridPos,
  rotation: number,
): GridPos[] {
  return COMPONENT_CATALOG[type].pins.map((pin) => {
    const r = rotateOffset(pin.dx, pin.dy, rotation)
    return { x: origin.x + r.dx, y: origin.y + r.dy }
  })
}

/** Every cell covered by a part: its pins plus the bounding box of pins and body. */
export function footprintCells(
  type: ComponentId,
  origin: GridPos,
  rotation: number,
): GridPos[] {
  const def = COMPONENT_CATALOG[type]
  const pins = pinCellsFor(type, origin, rotation)
  if (def.pinsOnly) return pins
  const xs = pins.map((p) => p.x)
  const ys = pins.map((p) => p.y)
  if (def.body) {
    const b = def.body
    for (const [dx, dy] of [[b.x0, b.y0], [b.x1, b.y1]]) {
      const r = rotateOffset(dx, dy, rotation)
      xs.push(origin.x + r.dx)
      ys.push(origin.y + r.dy)
    }
  }
  const cells: GridPos[] = []
  for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
      cells.push({ x, y })
    }
  }
  return cells
}

export function isKeepOut(board: BoardState, p: GridPos): boolean {
  return board.keepOut.includes(cellKey(p))
}

export function occupiedCells(board: BoardState): Map<string, PlacedComponent> {
  const map = new Map<string, PlacedComponent>()
  for (const c of board.components) {
    for (const cell of footprintCells(c.type, c.origin, c.rotation)) {
      map.set(cellKey(cell), c)
    }
  }
  return map
}

export function componentAt(
  board: BoardState,
  cell: GridPos,
): PlacedComponent | null {
  return occupiedCells(board).get(cellKey(cell)) ?? null
}

export function canPlace(
  board: BoardState,
  type: ComponentId,
  origin: GridPos,
  rotation = 0,
): boolean {
  const occ = occupiedCells(board)
  for (const p of footprintCells(type, origin, rotation)) {
    if (!inBounds(board, p)) return false
    if (occ.has(cellKey(p))) return false
    if (isKeepOut(board, p)) return false
  }
  return true
}

export function placeComponent(
  board: BoardState,
  type: ComponentId,
  origin: GridPos,
  rotation = 0,
  locked = false,
): PlacedComponent | null {
  if (!canPlace(board, type, origin, rotation)) return null
  const placed: PlacedComponent = {
    uid: nextUid(),
    type,
    origin: { ...origin },
    rotation: ((rotation % 4) + 4) % 4,
    pinCells: pinCellsFor(type, origin, rotation),
  }
  if (locked) placed.locked = true
  board.components.push(placed)
  return placed
}

export function removeComponent(board: BoardState, uid: string): boolean {
  const before = board.components.length
  board.components = board.components.filter((c) => c.uid !== uid)
  return board.components.length !== before
}

/** Remove everything the player added (customer-fixed parts stay). */
export function clearBoard(board: BoardState): void {
  board.components = board.components.filter((c) => c.locked)
  board.traces = []
}

export function hasTrace(board: BoardState, a: GridPos, b: GridPos): boolean {
  return board.traces.some(
    (t) =>
      (sameCell(t.a, a) && sameCell(t.b, b)) ||
      (sameCell(t.a, b) && sameCell(t.b, a)),
  )
}

export function addTrace(
  board: BoardState,
  a: GridPos,
  b: GridPos,
): Trace | null {
  if (!inBounds(board, a) || !inBounds(board, b)) return null
  if (!isAdjacent(a, b)) return null
  if (isKeepOut(board, a) || isKeepOut(board, b)) return null
  if (hasTrace(board, a, b)) return null
  const trace = { a: { ...a }, b: { ...b } }
  board.traces.push(trace)
  return trace
}

export function removeTrace(board: BoardState, a: GridPos, b: GridPos): boolean {
  const before = board.traces.length
  board.traces = board.traces.filter(
    (t) =>
      !(
        (sameCell(t.a, a) && sameCell(t.b, b)) ||
        (sameCell(t.a, b) && sameCell(t.b, a))
      ),
  )
  return board.traces.length !== before
}

/** Remove every trace touching a pad. */
export function removeTracesAt(board: BoardState, cell: GridPos): number {
  const before = board.traces.length
  board.traces = board.traces.filter(
    (t) => !sameCell(t.a, cell) && !sameCell(t.b, cell),
  )
  return before - board.traces.length
}

/**
 * Orthogonal single steps from `from` toward `to` (x first, then y).
 * Used to fill gaps when a fast drag skips cells.
 */
export function stepsBetween(from: GridPos, to: GridPos): GridPos[] {
  const out: GridPos[] = []
  let x = from.x
  let y = from.y
  while (x !== to.x) {
    x += Math.sign(to.x - x)
    out.push({ x, y })
  }
  while (y !== to.y) {
    y += Math.sign(to.y - y)
    out.push({ x, y })
  }
  return out
}

export function countTypes(board: BoardState): Map<ComponentId, number> {
  const map = new Map<ComponentId, number>()
  for (const c of board.components) {
    map.set(c.type, (map.get(c.type) ?? 0) + 1)
  }
  return map
}

export interface SerializedBoard {
  width: number
  height: number
  components: Array<{
    uid: string
    type: ComponentId
    origin: GridPos
    rotation?: number
    locked?: boolean
  }>
  traces: Trace[]
  keepOut?: string[]
}

export function serializeBoard(board: BoardState): SerializedBoard {
  return {
    width: board.width,
    height: board.height,
    components: board.components.map((c) => ({
      uid: c.uid,
      type: c.type,
      origin: { ...c.origin },
      rotation: c.rotation,
      ...(c.locked ? { locked: true } : {}),
    })),
    traces: board.traces.map((t) => ({ a: { ...t.a }, b: { ...t.b } })),
    keepOut: [...board.keepOut],
  }
}

export function deserializeBoard(data: SerializedBoard): BoardState {
  const board = createBoard(data.width, data.height)
  board.keepOut = [...(data.keepOut ?? [])]
  let maxUid = uidCounter
  for (const c of data.components) {
    const type = (COMPONENT_CATALOG[c.type] ? c.type : LEGACY_PART[c.type as string]) as ComponentId | undefined
    if (!type) continue
    const placed = placeComponent(board, type, c.origin, c.rotation ?? 0, !!c.locked)
    if (placed) {
      const num = Number(String(c.uid).replace(/\D/g, ''))
      if (!Number.isNaN(num)) maxUid = Math.max(maxUid, num)
      placed.uid = c.uid
    }
  }
  for (const t of data.traces) addTrace(board, t.a, t.b)
  resetUidCounter(maxUid)
  return board
}

export function cloneBoard(board: BoardState): BoardState {
  return {
    width: board.width,
    height: board.height,
    components: board.components.map((c) => ({
      ...c,
      origin: { ...c.origin },
      pinCells: c.pinCells.map((p) => ({ ...p })),
    })),
    traces: board.traces.map((t) => ({ a: { ...t.a }, b: { ...t.b } })),
    keepOut: [...board.keepOut],
  }
}
