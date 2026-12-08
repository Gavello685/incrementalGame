import {
  COMPONENT_CATALOG,
  type ComponentId,
  type ComponentDef,
} from './Components.ts'

export interface GridPos {
  x: number
  y: number
}

export interface PlacedComponent {
  uid: string
  type: ComponentId
  origin: GridPos
  /** Absolute pin cells for this placement. */
  pinCells: GridPos[]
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
}

let uidCounter = 0
function nextUid(): string {
  uidCounter += 1
  return `c${uidCounter}`
}

export function createBoard(width = 8, height = 6): BoardState {
  return { width, height, components: [], traces: [] }
}

export function resetUidCounter(value = 0): void {
  uidCounter = value
}

export function cellKey(p: GridPos): string {
  return `${p.x},${p.y}`
}

export function sameCell(a: GridPos, b: GridPos): boolean {
  return a.x === b.x && a.y === b.y
}

export function inBounds(board: BoardState, p: GridPos): boolean {
  return p.x >= 0 && p.y >= 0 && p.x < board.width && p.y < board.height
}

export function occupiedCells(board: BoardState): Set<string> {
  const set = new Set<string>()
  for (const c of board.components) {
    const def = COMPONENT_CATALOG[c.type]
    for (let dx = 0; dx < def.footprintW; dx++) {
      for (let dy = 0; dy < def.footprintH; dy++) {
        set.add(cellKey({ x: c.origin.x + dx, y: c.origin.y + dy }))
      }
    }
  }
  return set
}

export function canPlace(
  board: BoardState,
  type: ComponentId,
  origin: GridPos,
): boolean {
  const def = COMPONENT_CATALOG[type]
  const occ = occupiedCells(board)
  for (let dx = 0; dx < def.footprintW; dx++) {
    for (let dy = 0; dy < def.footprintH; dy++) {
      const p = { x: origin.x + dx, y: origin.y + dy }
      if (!inBounds(board, p)) return false
      if (occ.has(cellKey(p))) return false
    }
  }
  return true
}

export function placeComponent(
  board: BoardState,
  type: ComponentId,
  origin: GridPos,
): PlacedComponent | null {
  if (!canPlace(board, type, origin)) return null
  const def = COMPONENT_CATALOG[type]
  const pinCells = def.pins.map((pin) => ({
    x: origin.x + pin.dx,
    y: origin.y + pin.dy,
  }))
  const placed: PlacedComponent = {
    uid: nextUid(),
    type,
    origin: { ...origin },
    pinCells,
  }
  board.components.push(placed)
  return placed
}

export function removeComponent(board: BoardState, uid: string): void {
  board.components = board.components.filter((c) => c.uid !== uid)
}

export function clearBoard(board: BoardState): void {
  board.components = []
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
  if (sameCell(a, b)) return null
  if (!inBounds(board, a) || !inBounds(board, b)) return null
  // Orthogonal neighbors only (Manhattan distance 1)
  const dist = Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
  if (dist !== 1) return null
  if (hasTrace(board, a, b)) return null
  const trace = { a: { ...a }, b: { ...b } }
  board.traces.push(trace)
  return trace
}

export function removeTrace(board: BoardState, a: GridPos, b: GridPos): void {
  board.traces = board.traces.filter(
    (t) =>
      !(
        (sameCell(t.a, a) && sameCell(t.b, b)) ||
        (sameCell(t.a, b) && sameCell(t.b, a))
      ),
  )
}

/** Build adjacency for pads/cells connected by traces and through components. */
export function buildNetGraph(board: BoardState): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>()

  const ensure = (k: string) => {
    if (!graph.has(k)) graph.set(k, new Set())
  }

  const link = (a: string, b: string) => {
    ensure(a)
    ensure(b)
    graph.get(a)!.add(b)
    graph.get(b)!.add(a)
  }

  for (const t of board.traces) {
    link(cellKey(t.a), cellKey(t.b))
  }

  // Component body connects its own pins together (idealized conductive package)
  for (const c of board.components) {
    for (let i = 0; i < c.pinCells.length; i++) {
      for (let j = i + 1; j < c.pinCells.length; j++) {
        link(cellKey(c.pinCells[i]), cellKey(c.pinCells[j]))
      }
    }
  }

  return graph
}

export function reachableFrom(
  graph: Map<string, Set<string>>,
  start: string,
): Set<string> {
  const seen = new Set<string>()
  const stack = [start]
  while (stack.length) {
    const cur = stack.pop()!
    if (seen.has(cur)) continue
    seen.add(cur)
    const neighbors = graph.get(cur)
    if (!neighbors) continue
    for (const n of neighbors) stack.push(n)
  }
  return seen
}

export interface ConnectivityReport {
  poweredLoads: ComponentId[]
  unpoweredLoads: ComponentId[]
  hasPower: boolean
  hasShort: boolean
  poweredNets: Set<string>
}

/**
 * Power flows from any battery pin through traces/components.
 * A short is flagged when battery + and - share the same net without a load
 * isolating path — simplified: if both battery pins are on the same net AND
 * no passive/load sits as the only path (we treat direct pin short via traces
 * that connect + to - without going through another component as a short).
 *
 * Practical rule for this game: if the two pins of a battery are connected
 * purely by traces (ignoring the battery's own body link), that's a short.
 */
export function analyzeConnectivity(board: BoardState): ConnectivityReport {
  const graph = buildNetGraph(board)
  const batteries = board.components.filter((c) => c.type === 'battery')
  const loads = board.components.filter((c) => {
    const tags = COMPONENT_CATALOG[c.type].tags
    return tags.includes('load') || tags.includes('output')
  })

  const poweredNets = new Set<string>()
  for (const bat of batteries) {
    // Use positive pin as power source seed
    const seed = cellKey(bat.pinCells[0])
    for (const cell of reachableFrom(graph, seed)) {
      poweredNets.add(cell)
    }
  }

  const poweredLoads: ComponentId[] = []
  const unpoweredLoads: ComponentId[] = []
  for (const load of loads) {
    const anyPowered = load.pinCells.some((p) => poweredNets.has(cellKey(p)))
    if (anyPowered) poweredLoads.push(load.type)
    else unpoweredLoads.push(load.type)
  }

  // Short detection: rebuild graph WITHOUT component body links, only traces
  const traceOnly = new Map<string, Set<string>>()
  const ensure = (k: string) => {
    if (!traceOnly.has(k)) traceOnly.set(k, new Set())
  }
  const link = (a: string, b: string) => {
    ensure(a)
    ensure(b)
    traceOnly.get(a)!.add(b)
    traceOnly.get(b)!.add(a)
  }
  for (const t of board.traces) link(cellKey(t.a), cellKey(t.b))

  let hasShort = false
  for (const bat of batteries) {
    if (bat.pinCells.length < 2) continue
    const plus = cellKey(bat.pinCells[0])
    const minus = cellKey(bat.pinCells[1])
    const reach = reachableFrom(traceOnly, plus)
    if (reach.has(minus)) {
      hasShort = true
      break
    }
  }

  return {
    poweredLoads,
    unpoweredLoads,
    hasPower: batteries.length > 0,
    hasShort,
    poweredNets,
  }
}

export function countTypes(board: BoardState): Map<ComponentId, number> {
  const map = new Map<ComponentId, number>()
  for (const c of board.components) {
    map.set(c.type, (map.get(c.type) ?? 0) + 1)
  }
  return map
}

export function getDef(type: ComponentId): ComponentDef {
  return COMPONENT_CATALOG[type]
}

export function serializeBoard(board: BoardState) {
  return {
    width: board.width,
    height: board.height,
    components: board.components.map((c) => ({
      uid: c.uid,
      type: c.type,
      origin: c.origin,
    })),
    traces: board.traces.map((t) => ({ a: t.a, b: t.b })),
  }
}

export function deserializeBoard(data: {
  width: number
  height: number
  components: Array<{ uid: string; type: ComponentId; origin: GridPos }>
  traces: Trace[]
}): BoardState {
  const board = createBoard(data.width, data.height)
  let maxUid = 0
  for (const c of data.components) {
    const placed = placeComponent(board, c.type, c.origin)
    if (placed) {
      // restore uid if possible
      const num = Number(String(c.uid).replace(/\D/g, ''))
      if (!Number.isNaN(num)) maxUid = Math.max(maxUid, num)
      placed.uid = c.uid
    }
  }
  for (const t of data.traces) {
    addTrace(board, t.a, t.b)
  }
  resetUidCounter(maxUid)
  return board
}
