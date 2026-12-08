import { COMPONENT_CATALOG, type ComponentId } from './Components.ts'
import {
  cellKey,
  type BoardState,
  type GridPos,
  type PlacedComponent,
} from './Board.ts'

/**
 * Tiny DC circuit model for the puzzle.
 *
 * Copper pads joined by traces form nets. Parts are edges between nets.
 * A battery pushes current from its + net to its − net; a part "works"
 * when it sits on a simple path from + to − (respecting polarity).
 *
 * Rules the player has to satisfy:
 * - Closed loop: current must leave + and come back to −.
 * - Polarity: LEDs, buzzers and the MCU only conduct one way.
 * - LEDs need a resistor somewhere in their loop or they burn out.
 * - A loop with no resistive part (only copper / switches) is a short.
 * - Capacitors block DC; across the rail they filter, reversed they pop.
 */

export type Severity = 'good' | 'info' | 'warn' | 'bad'

export interface PartReport {
  uid: string
  type: ComponentId
  /** Output parts: lit / beeping / running. */
  working: boolean
  overdriven: boolean
  reversed: boolean
  /** Every live loop through this part passes through a switch. */
  switched: boolean
  /** Driven from an MCU IO pin. */
  mcuDriven: boolean
  /** Carries current in at least one loop. */
  live: boolean
  /** Capacitor correctly across the supply. */
  filtering: boolean
  message: string
  severity: Severity
}

export interface FlowPath {
  cells: GridPos[]
  /** jumps[i] is true when cells[i] → cells[i+1] passes through a part body. */
  jumps: boolean[]
}

export interface CircuitReport {
  parts: Map<string, PartReport>
  hasShort: boolean
  shortMessages: string[]
  flows: FlowPath[]
  /** Trace keys (see segmentKey) that carry current. */
  liveSegments: Set<string>
  /** Pads that are on a live net. */
  liveCells: Set<string>
  netOf: Map<string, number>
}

interface Edge {
  uid: string
  from: number
  to: number
  fromCell: GridPos
  toCell: GridPos
  resistive: boolean
  limiter: boolean
  isSwitch: boolean
  /** Reverse direction of a polar part (only used to diagnose polarity). */
  reversed: boolean
}

export function segmentKey(a: GridPos, b: GridPos): string {
  const ka = cellKey(a)
  const kb = cellKey(b)
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
}

const MAX_PATHS = 4000

function buildNets(board: BoardState): Map<string, number> {
  const parent: number[] = []
  const idx = (p: GridPos) => p.y * board.width + p.x
  for (let i = 0; i < board.width * board.height; i++) parent[i] = i
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (const t of board.traces) {
    const a = find(idx(t.a))
    const b = find(idx(t.b))
    if (a !== b) parent[a] = b
  }
  const netOf = new Map<string, number>()
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      netOf.set(cellKey({ x, y }), find(idx({ x, y })))
    }
  }
  return netOf
}

function buildEdges(
  board: BoardState,
  net: (p: GridPos) => number,
): Edge[] {
  const edges: Edge[] = []
  const push = (
    c: PlacedComponent,
    a: number,
    b: number,
    opts: Partial<Edge>,
  ) => {
    const fromCell = c.pinCells[a]
    const toCell = c.pinCells[b]
    const from = net(fromCell)
    const to = net(toCell)
    if (from === to) return
    edges.push({
      uid: c.uid,
      from,
      to,
      fromCell,
      toCell,
      resistive: false,
      limiter: false,
      isSwitch: false,
      reversed: false,
      ...opts,
    })
  }
  for (const c of board.components) {
    switch (COMPONENT_CATALOG[c.type].kind) {
      case 'resistor':
        push(c, 0, 1, { resistive: true, limiter: true })
        push(c, 1, 0, { resistive: true, limiter: true })
        break
      case 'switch':
        push(c, 0, 1, { isSwitch: true })
        push(c, 1, 0, { isSwitch: true })
        break
      case 'diode':
      case 'load':
      case 'mcu':
        push(c, 0, 1, { resistive: true })
        push(c, 1, 0, { resistive: true, reversed: true })
        break
      default:
        break
    }
  }
  return edges
}

/** All simple paths from src to sink over the given edges. */
function enumeratePaths(
  edges: Edge[],
  src: number,
  sink: number,
  accept: (e: Edge) => boolean,
): Edge[][] {
  const out = new Map<number, Edge[]>()
  for (const e of edges) {
    if (!accept(e)) continue
    if (!out.has(e.from)) out.set(e.from, [])
    out.get(e.from)!.push(e)
  }
  const paths: Edge[][] = []
  const visited = new Set<number>([src])
  const stack: Edge[] = []
  const dfs = (node: number) => {
    if (paths.length >= MAX_PATHS) return
    if (node === sink) {
      paths.push([...stack])
      return
    }
    for (const e of out.get(node) ?? []) {
      if (visited.has(e.to)) continue
      visited.add(e.to)
      stack.push(e)
      dfs(e.to)
      stack.pop()
      visited.delete(e.to)
    }
  }
  dfs(src)
  return paths
}

function undirectedReach(edges: Edge[], start: number): Set<number> {
  const adj = new Map<number, number[]>()
  for (const e of edges) {
    if (!adj.has(e.from)) adj.set(e.from, [])
    adj.get(e.from)!.push(e.to)
  }
  const seen = new Set<number>([start])
  const stack = [start]
  while (stack.length) {
    const n = stack.pop()!
    for (const m of adj.get(n) ?? []) {
      if (!seen.has(m)) {
        seen.add(m)
        stack.push(m)
      }
    }
  }
  return seen
}

function traceAdjacency(board: BoardState): Map<string, GridPos[]> {
  const adj = new Map<string, GridPos[]>()
  const add = (a: GridPos, b: GridPos) => {
    const k = cellKey(a)
    if (!adj.has(k)) adj.set(k, [])
    adj.get(k)!.push(b)
  }
  for (const t of board.traces) {
    add(t.a, t.b)
    add(t.b, t.a)
  }
  return adj
}

/** Shortest copper route between two pads of the same net. */
function copperRoute(
  adj: Map<string, GridPos[]>,
  from: GridPos,
  to: GridPos,
): GridPos[] {
  const goal = cellKey(to)
  const prev = new Map<string, GridPos | null>([[cellKey(from), null]])
  const queue: GridPos[] = [from]
  while (queue.length) {
    const cur = queue.shift()!
    if (cellKey(cur) === goal) break
    for (const n of adj.get(cellKey(cur)) ?? []) {
      const k = cellKey(n)
      if (prev.has(k)) continue
      prev.set(k, cur)
      queue.push(n)
    }
  }
  if (!prev.has(goal)) return [from]
  const route: GridPos[] = []
  let cur: GridPos | null = to
  while (cur) {
    route.unshift(cur)
    cur = prev.get(cellKey(cur)) ?? null
  }
  return route
}

function buildFlow(
  adj: Map<string, GridPos[]>,
  start: GridPos,
  path: Edge[],
  end: GridPos,
): FlowPath {
  const cells: GridPos[] = [start]
  const jumps: boolean[] = []
  let cur = start
  const walk = (to: GridPos) => {
    const r = copperRoute(adj, cur, to)
    for (let i = 1; i < r.length; i++) {
      cells.push(r[i])
      jumps.push(false)
    }
    cur = to
  }
  for (const e of path) {
    walk(e.fromCell)
    cells.push(e.toCell)
    jumps.push(true)
    cur = e.toCell
  }
  walk(end)
  return { cells, jumps }
}

export function analyzeCircuit(board: BoardState): CircuitReport {
  const netOf = buildNets(board)
  const net = (p: GridPos) => netOf.get(cellKey(p)) ?? -1
  const edges = buildEdges(board, net)
  const adj = traceAdjacency(board)

  const parts = new Map<string, PartReport>()
  for (const c of board.components) {
    parts.set(c.uid, {
      uid: c.uid,
      type: c.type,
      working: false,
      overdriven: false,
      reversed: false,
      switched: true,
      mcuDriven: false,
      live: false,
      filtering: false,
      message: '',
      severity: 'info',
    })
  }

  const flows: FlowPath[] = []
  const shortMessages: string[] = []
  let hasShort = false
  const reachPlus = new Set<number>()
  const reachMinus = new Set<number>()

  const applyLoop = (path: Edge[], viaMcu: boolean) => {
    const limited = path.some((e) => e.limiter)
    const switched = path.some((e) => e.isSwitch)
    for (const e of path) {
      const r = parts.get(e.uid)!
      r.live = true
      r.switched = r.switched && switched
      const kind = COMPONENT_CATALOG[r.type].kind
      if (kind === 'diode' && !limited) r.overdriven = true
      if (kind === 'diode' || kind === 'load' || kind === 'mcu') {
        r.working = true
        if (viaMcu) r.mcuDriven = true
      }
    }
  }

  const batteries = board.components.filter((c) => c.type === 'battery')
  for (const bat of batteries) {
    const src = net(bat.pinCells[0])
    const sink = net(bat.pinCells[1])
    const batReport = parts.get(bat.uid)!
    for (const n of undirectedReach(edges, src)) reachPlus.add(n)
    for (const n of undirectedReach(edges, sink)) reachMinus.add(n)

    if (src === sink) {
      hasShort = true
      batReport.severity = 'bad'
      batReport.message = 'Copper connects + straight to − — dead short'
      shortMessages.push(batReport.message)
      continue
    }

    const loops = enumeratePaths(edges, src, sink, (e) => !e.reversed)
    const shorting = loops.find((p) => !p.some((e) => e.resistive))
    if (shorting) {
      hasShort = true
      batReport.severity = 'bad'
      batReport.message = shorting.some((e) => e.isSwitch)
        ? 'Pressing the switch shorts + to − — put a load in that loop'
        : 'Short circuit between + and −'
      shortMessages.push(batReport.message)
      for (const e of shorting) parts.get(e.uid)!.live = true
      continue
    }

    batReport.live = loops.length > 0
    for (const path of loops) {
      applyLoop(path, false)
      if (flows.length < 8) {
        flows.push(buildFlow(adj, bat.pinCells[0], path, bat.pinCells[1]))
      }
    }

    // Powered MCUs drive their IO pins back to ground.
    for (const mcu of board.components) {
      if (mcu.type !== 'microcontroller') continue
      const mr = parts.get(mcu.uid)!
      if (!mr.working) continue
      for (const io of [2, 3]) {
        const ioNet = net(mcu.pinCells[io])
        if (ioNet === sink || ioNet === src) continue
        const ioPaths = enumeratePaths(
          edges,
          ioNet,
          sink,
          (e) => !e.reversed && e.uid !== mcu.uid,
        )
        const ioShort = ioPaths.find((p) => !p.some((e) => e.resistive))
        if (ioShort) {
          mr.severity = 'bad'
          mr.message = `Pin ${io - 2} is shorted to ground`
          hasShort = true
          shortMessages.push(`MCU pin ${io - 2} shorted to ground`)
          continue
        }
        for (const path of ioPaths) {
          applyLoop(path, true)
          if (flows.length < 8) {
            flows.push(buildFlow(adj, mcu.pinCells[io], path, bat.pinCells[1]))
          }
        }
      }
    }

    // Capacitors across this battery's rail.
    for (const cap of board.components) {
      if (cap.type !== 'capacitor') continue
      const cr = parts.get(cap.uid)!
      const p = net(cap.pinCells[0])
      const m = net(cap.pinCells[1])
      if (p === src && m === sink) cr.filtering = true
      if (p === sink && m === src) cr.reversed = true
    }
  }

  // A short collapses the supply: nothing actually works.
  if (hasShort) {
    for (const r of parts.values()) {
      if (r.type !== 'battery') r.working = false
    }
    flows.length = 0
  }

  // Polarity diagnosis for dark polar parts.
  if (!hasShort) {
    for (const bat of batteries) {
      const src = net(bat.pinCells[0])
      const sink = net(bat.pinCells[1])
      if (src === sink) continue
      for (const r of parts.values()) {
        const kind = COMPONENT_CATALOG[r.type].kind
        if (r.working) continue
        if (kind !== 'diode' && kind !== 'load' && kind !== 'mcu') continue
        const loops = enumeratePaths(
          edges,
          src,
          sink,
          (e) => !e.reversed || e.uid === r.uid,
        )
        if (loops.some((p) => p.some((e) => e.uid === r.uid && e.reversed))) {
          r.reversed = true
        }
      }
    }
  }

  // Human-readable status per part.
  for (const c of board.components) {
    const r = parts.get(c.uid)!
    if (r.message) continue
    const kind = COMPONENT_CATALOG[c.type].kind
    const pinNets = c.pinCells.map(net)
    const touchesPlus = pinNets.some((n) => reachPlus.has(n))
    const touchesMinus = pinNets.some((n) => reachMinus.has(n))
    const darkReason = () =>
      batteries.length === 0
        ? 'No battery on the board'
        : !touchesPlus
          ? 'No path from battery +'
          : !touchesMinus
            ? 'No path back to battery −'
            : 'Open loop — current has nowhere to go'

    if (kind === 'source') {
      r.severity = r.live ? 'good' : 'info'
      r.message = r.live ? 'Supplying current' : 'Nothing connected yet'
      continue
    }
    if (hasShort) {
      r.severity = 'bad'
      r.message = 'Board is shorted — supply collapses'
      continue
    }
    switch (kind) {
      case 'diode':
        if (r.overdriven) {
          r.working = false
          r.severity = 'bad'
          r.message = 'No resistor in its loop — will burn out'
        } else if (r.working) {
          r.severity = 'good'
          r.message = r.mcuDriven ? 'Lit (driven by MCU)' : 'Lit'
        } else if (r.reversed) {
          r.severity = 'bad'
          r.message = 'Backwards — anode (A) must face +'
        } else {
          r.severity = 'bad'
          r.message = darkReason()
        }
        break
      case 'load':
      case 'mcu':
        if (r.working) {
          r.severity = 'good'
          r.message = kind === 'mcu' ? 'Running' : 'Beeping'
        } else if (r.reversed) {
          r.severity = 'bad'
          r.message =
            kind === 'mcu'
              ? 'Backwards — V must face +, G must face −'
              : 'Backwards — + must face battery +'
        } else {
          r.severity = 'bad'
          r.message = darkReason()
        }
        break
      case 'capacitor':
        if (r.reversed) {
          r.severity = 'bad'
          r.message = 'Reversed across the rail — it will pop!'
        } else if (r.filtering) {
          r.severity = 'good'
          r.message = 'Smoothing the supply rail'
        } else {
          r.severity = 'warn'
          r.message = 'Not across the battery (+ to +, − to −)'
        }
        break
      default:
        if (r.live) {
          r.severity = 'good'
          r.message = kind === 'switch' ? 'Controls its loop' : 'Limiting current'
        } else {
          r.severity = 'warn'
          r.message = 'Not carrying current — wasted part?'
        }
    }
  }

  const liveSegments = new Set<string>()
  const liveCells = new Set<string>()
  for (const f of flows) {
    for (let i = 0; i < f.cells.length; i++) {
      liveCells.add(cellKey(f.cells[i]))
      if (i < f.jumps.length && !f.jumps[i]) {
        liveSegments.add(segmentKey(f.cells[i], f.cells[i + 1]))
      }
    }
  }

  return {
    parts,
    hasShort,
    shortMessages,
    flows,
    liveSegments,
    liveCells,
    netOf,
  }
}
