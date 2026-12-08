import { COMPONENT_CATALOG, type ComponentId } from './Components.ts'
import { cellKey, type BoardState, type GridPos } from './Board.ts'

/**
 * DC circuit solver for the puzzle.
 *
 * Copper joined by traces forms nets (ideal wire). Parts are elements between
 * nets and the whole thing is solved with nodal analysis:
 * - batteries are a voltage behind a small internal resistance,
 * - LEDs / buzzers / the MCU core are piecewise-linear diodes (a forward
 *   drop plus a series resistance, open when reverse biased),
 * - a running MCU connects each IO pin to its V pin through ~30Ω.
 *
 * Diode states are iterated until consistent. The board is solved several
 * times: everything pressed / IO high (the "main" scenario), and with
 * switches released or MCU pins low, to tell which outputs they control.
 */

export type Severity = 'good' | 'info' | 'warn' | 'bad'

export const LED_MIN_MA = 2
export const LED_DIM_MA = 0.2
export const IO_MAX_MA = 40
const SHORT_OHMS = 2

export interface PartReport {
  uid: string
  type: ComponentId
  /** Output doing its job in the main scenario (lit / beeping / running). */
  working: boolean
  /** Too much current or voltage: LED burns, MCU fries, pin overloaded. */
  overdriven: boolean
  reversed: boolean
  /** LED glowing below the lit threshold. */
  dim: boolean
  /** Carries current in the main scenario. */
  live: boolean
  /** mA from pin 0 to pin 1 through the part (battery: mA out of +). */
  current: number
  /** Volts from pin 0 to pin 1. */
  volts: number
  /** 0..1 for drawing LEDs. */
  brightness: number
  /** Working with buttons pressed, not with all released. */
  switched: boolean
  /** Works with every button released and every MCU pin low. */
  alwaysOn: boolean
  /** Works with MCU pins high, not low. */
  mcuDriven: boolean
  /** Switches that turn it off when released on their own. */
  controlledBy: string[]
  /** Switches that turn it on when pressed on their own. */
  enabledBy: string[]
  /** MCU pins ("uid:0") that turn it off when they go low on their own. */
  pins: string[]
  /** Capacitors: what they sit across. */
  acrossBattery: boolean
  acrossMcu: boolean
  message: string
  severity: Severity
}

export interface FlowPath {
  cells: GridPos[]
  /** jumps[i] is true when cells[i] → cells[i+1] passes through a part body. */
  jumps: boolean[]
  /** Relative dot speed (current). */
  rate: number
}

export interface CircuitReport {
  parts: Map<string, PartReport>
  hasShort: boolean
  shortMessages: string[]
  flows: FlowPath[]
  /** Trace keys (see segmentKey) that carry current. */
  liveSegments: Set<string>
  /** Pads that carry current. */
  liveCells: Set<string>
  netOf: Map<string, number>
}

export function segmentKey(a: GridPos, b: GridPos): string {
  const ka = cellKey(a)
  const kb = cellKey(b)
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
}

// ── Nets ───────────────────────────────────────────────────────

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

// ── Elements ───────────────────────────────────────────────────

type Element =
  | { kind: 'source'; uid: string; a: number; b: number; ca: GridPos; cb: GridPos; volts: number; ohms: number }
  | { kind: 'resistor'; uid: string; a: number; b: number; ca: GridPos; cb: GridPos; ohms: number }
  | { kind: 'switch'; uid: string; a: number; b: number; ca: GridPos; cb: GridPos }
  | { kind: 'diode'; uid: string; a: number; b: number; ca: GridPos; cb: GridPos; vf: number; ohms: number; di: number }
  | { kind: 'io'; uid: string; pin: number; a: number; b: number; ca: GridPos; cb: GridPos }

const GMIN = 1e-9
const SWITCH_OHMS = 0.05
const JUMPER_OHMS = 0.02
const LED_OHMS = 15
const IO_OHMS = 30

interface Scenario {
  closed: (switchUid: string) => boolean
  io: (mcuUid: string, pin: number) => boolean
}

interface Solution {
  v: Float64Array
  diodeOn: boolean[]
  running: Map<string, boolean>
}

class Model {
  nodes = new Map<number, number>()
  elements: Element[] = []
  diodes: Extract<Element, { kind: 'diode' }>[] = []
  mcus: Array<{ uid: string; core: Extract<Element, { kind: 'diode' }>; minV: number; maxV: number }> = []
  shortedBatteries = new Set<string>()

  constructor(board: BoardState, net: (p: GridPos) => number) {
    const node = (p: GridPos) => {
      const n = net(p)
      let i = this.nodes.get(n)
      if (i === undefined) {
        i = this.nodes.size
        this.nodes.set(n, i)
      }
      return i
    }
    for (const c of board.components) {
      const def = COMPONENT_CATALOG[c.type]
      const [p0, p1] = c.pinCells
      const a = node(p0)
      const b = node(p1)
      const e = def.e
      switch (e.kind) {
        case 'source':
          if (a === b) this.shortedBatteries.add(c.uid)
          else this.elements.push({ kind: 'source', uid: c.uid, a, b, ca: p0, cb: p1, volts: e.volts, ohms: e.ohms })
          break
        case 'resistor':
          this.elements.push({ kind: 'resistor', uid: c.uid, a, b, ca: p0, cb: p1, ohms: e.ohms })
          break
        case 'jumper':
          this.elements.push({ kind: 'resistor', uid: c.uid, a, b, ca: p0, cb: p1, ohms: JUMPER_OHMS })
          break
        case 'switch':
          this.elements.push({ kind: 'switch', uid: c.uid, a, b, ca: p0, cb: p1 })
          break
        case 'led':
        case 'buzzer': {
          const d = {
            kind: 'diode' as const,
            uid: c.uid,
            a,
            b,
            ca: p0,
            cb: p1,
            vf: e.kind === 'led' ? e.vf : 0,
            ohms: e.kind === 'led' ? LED_OHMS : e.ohms,
            di: this.diodes.length,
          }
          this.diodes.push(d)
          this.elements.push(d)
          break
        }
        case 'mcu': {
          const core = { kind: 'diode' as const, uid: c.uid, a, b, ca: p0, cb: p1, vf: 0, ohms: e.ohms, di: this.diodes.length }
          this.diodes.push(core)
          this.elements.push(core)
          this.mcus.push({ uid: c.uid, core, minV: e.minV, maxV: e.maxV })
          for (const pin of [0, 1]) {
            const pc = c.pinCells[2 + pin]
            this.elements.push({ kind: 'io', uid: c.uid, pin, a, b: node(pc), ca: p0, cb: pc })
          }
          break
        }
        case 'capacitor':
          // Open at DC; still give its pins nodes so they read a voltage.
          node(p0)
          node(p1)
          break
      }
    }
  }

  /** Conductance and source term of an element: I(a→b) = g·(Va−Vb) − s. */
  stamp(e: Element, sc: Scenario, st: Solution): { g: number; s: number } {
    switch (e.kind) {
      case 'source':
        return { g: 1 / e.ohms, s: e.volts / e.ohms }
      case 'resistor':
        return { g: 1 / e.ohms, s: 0 }
      case 'switch':
        return { g: sc.closed(e.uid) ? 1 / SWITCH_OHMS : GMIN, s: 0 }
      case 'diode':
        return st.diodeOn[e.di] ? { g: 1 / e.ohms, s: e.vf / e.ohms } : { g: GMIN, s: 0 }
      case 'io':
        return st.running.get(e.uid) && sc.io(e.uid, e.pin) ? { g: 1 / IO_OHMS, s: 0 } : { g: GMIN, s: 0 }
    }
  }

  current(e: Element, sc: Scenario, st: Solution): number {
    const { g, s } = this.stamp(e, sc, st)
    return g * (st.v[e.a] - st.v[e.b]) - s
  }

  solve(sc: Scenario): Solution {
    const n = this.nodes.size
    const st: Solution = {
      v: new Float64Array(n),
      diodeOn: this.diodes.map(() => false),
      running: new Map(this.mcus.map((m) => [m.uid, false])),
    }
    for (let iter = 0; iter < 60; iter++) {
      st.v = this.linearSolve(sc, st)
      let changed = false
      for (const d of this.diodes) {
        const vd = st.v[d.a] - st.v[d.b]
        if (st.diodeOn[d.di]) {
          if ((vd - d.vf) / d.ohms < -1e-9) {
            st.diodeOn[d.di] = false
            changed = true
          }
        } else if (vd > d.vf + 1e-6) {
          st.diodeOn[d.di] = true
          changed = true
        }
      }
      for (const m of this.mcus) {
        const vd = st.v[m.core.a] - st.v[m.core.b]
        const run = st.diodeOn[m.core.di] && vd >= m.minV - 1e-6 && vd <= m.maxV + 1e-6
        if (run !== st.running.get(m.uid)) {
          st.running.set(m.uid, run)
          changed = true
          break // re-solve before judging other MCUs
        }
      }
      if (!changed) break
    }
    return st
  }

  private linearSolve(sc: Scenario, st: Solution): Float64Array {
    const n = this.nodes.size
    const G: number[][] = Array.from({ length: n }, () => new Array(n).fill(0))
    const I = new Array(n).fill(0)
    for (let i = 0; i < n; i++) G[i][i] += GMIN
    for (const e of this.elements) {
      if (e.a === e.b) continue
      const { g, s } = this.stamp(e, sc, st)
      G[e.a][e.a] += g
      G[e.b][e.b] += g
      G[e.a][e.b] -= g
      G[e.b][e.a] -= g
      I[e.a] += s
      I[e.b] -= s
    }
    return gauss(G, I)
  }
}

function gauss(A: number[][], b: number[]): Float64Array {
  const n = b.length
  for (let col = 0; col < n; col++) {
    let piv = col
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r
    if (piv !== col) {
      ;[A[col], A[piv]] = [A[piv], A[col]]
      ;[b[col], b[piv]] = [b[piv], b[col]]
    }
    const p = A[col][col]
    if (Math.abs(p) < 1e-300) continue
    for (let r = col + 1; r < n; r++) {
      const f = A[r][col] / p
      if (f === 0) continue
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c]
      b[r] -= f * b[col]
    }
  }
  const x = new Float64Array(n)
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]
    for (let c = r + 1; c < n; c++) s -= A[r][c] * x[c]
    x[r] = Math.abs(A[r][r]) < 1e-300 ? 0 : s / A[r][r]
  }
  return x
}

// ── Output evaluation ─────────────────────────────────────────

interface OutputState {
  working: boolean
  overdriven: boolean
  dim: boolean
  ma: number
  vd: number
}

function evalOutputs(model: Model, board: BoardState, _sc: Scenario, st: Solution): Map<string, OutputState> {
  const out = new Map<string, OutputState>()
  for (const d of model.diodes) {
    const type = board.components.find((c) => c.uid === d.uid)!.type
    const e = COMPONENT_CATALOG[type].e
    const vd = st.v[d.a] - st.v[d.b]
    const ma = st.diodeOn[d.di] ? ((vd - d.vf) / d.ohms) * 1000 : 0
    let working = false
    let overdriven = false
    let dim = false
    if (e.kind === 'led') {
      working = ma >= LED_MIN_MA && ma <= e.maxMa
      overdriven = ma > e.maxMa
      dim = ma >= LED_DIM_MA && ma < LED_MIN_MA
    } else if (e.kind === 'buzzer') {
      working = vd >= e.minV && vd <= e.maxV
      overdriven = vd > e.maxV
    } else if (e.kind === 'mcu') {
      working = !!st.running.get(d.uid)
      overdriven = vd > e.maxV
    }
    out.set(d.uid, { working, overdriven, dim, ma, vd })
  }
  return out
}

const ALL_CLOSED: Scenario = { closed: () => true, io: () => true }

// ── Main entry ─────────────────────────────────────────────────

export function analyzeCircuit(board: BoardState): CircuitReport {
  const netOf = buildNets(board)
  const net = (p: GridPos) => netOf.get(cellKey(p)) ?? -1
  const model = new Model(board, net)

  const parts = new Map<string, PartReport>()
  for (const c of board.components) {
    parts.set(c.uid, {
      uid: c.uid,
      type: c.type,
      working: false,
      overdriven: false,
      reversed: false,
      dim: false,
      live: false,
      current: 0,
      volts: 0,
      brightness: 0,
      switched: false,
      alwaysOn: false,
      mcuDriven: false,
      controlledBy: [],
      enabledBy: [],
      pins: [],
      acrossBattery: false,
      acrossMcu: false,
      message: '',
      severity: 'info',
    })
  }

  // Main scenario: every button pressed, every MCU pin high.
  const main = model.solve(ALL_CLOSED)
  const mainOut = evalOutputs(model, board, ALL_CLOSED, main)
  const vAt = (p: GridPos) => {
    const i = model.nodes.get(net(p))
    return i === undefined ? 0 : main.v[i]
  }

  // Per-element currents (mA, a→b).
  const elementMa = model.elements.map((e) => model.current(e, ALL_CLOSED, main) * 1000)

  // Shorts.
  const shortMessages: string[] = []
  for (const uid of model.shortedBatteries) {
    shortMessages.push('Copper connects the battery’s + straight to − — dead short')
    const r = parts.get(uid)!
    r.severity = 'bad'
    r.message = 'Short circuit: + and − are on the same copper'
  }
  model.elements.forEach((e, i) => {
    if (e.kind !== 'source') return
    const out = -elementMa[i] // mA leaving +
    const r = parts.get(e.uid)!
    r.current = out
    r.volts = vAt(e.ca) - vAt(e.cb)
    r.live = Math.abs(out) > LED_DIM_MA
    if (out > 50 && r.volts / (out / 1000) < SHORT_OHMS) {
      r.severity = 'bad'
      r.message = `Short circuit! ${Math.round(out)} mA rushing straight from + to −`
      shortMessages.push(r.message)
    }
  })
  const hasShort = shortMessages.length > 0

  // Scenario sweeps for switches and MCU pins.
  const switches = board.components.filter((c) => COMPONENT_CATALOG[c.type].e.kind === 'switch').map((c) => c.uid)
  const ioPins: Array<[string, number]> = []
  for (const m of model.mcus) ioPins.push([m.uid, 0], [m.uid, 1])
  const run = (sc: Scenario) => evalOutputs(model, board, sc, model.solve(sc))

  const allOpen = switches.length ? run({ closed: () => false, io: () => true }) : mainOut
  const ioLow = ioPins.length ? run({ closed: () => true, io: () => false }) : mainOut
  const quiet = switches.length || ioPins.length ? run({ closed: () => false, io: () => false }) : mainOut
  const controlledBy = new Map<string, string[]>()
  const enabledBy = new Map<string, string[]>()
  const drivenBy = new Map<string, string[]>()
  const add = (m: Map<string, string[]>, k: string, v: string) => {
    if (!m.has(k)) m.set(k, [])
    m.get(k)!.push(v)
  }
  for (const s of switches) {
    const openOnly = switches.length === 1 ? allOpen : run({ closed: (u) => u !== s, io: () => true })
    const closedOnly = switches.length === 1 ? mainOut : run({ closed: (u) => u === s, io: () => true })
    for (const [uid, o] of mainOut) {
      if (o.working && !openOnly.get(uid)?.working) add(controlledBy, uid, s)
      if (closedOnly.get(uid)?.working && !allOpen.get(uid)?.working) add(enabledBy, uid, s)
    }
  }
  for (const [mu, pin] of ioPins) {
    const low = run({ closed: () => true, io: (u, p) => !(u === mu && p === pin) })
    for (const [uid, o] of mainOut) {
      if (o.working && !low.get(uid)?.working) add(drivenBy, uid, `${mu}:${pin}`)
    }
  }

  // Fill in reports.
  const pinWired = (p: GridPos) => {
    const n = net(p)
    if (board.traces.some((t) => net(t.a) === n)) return true
    return board.components.some((c) => c.pinCells.some((q) => q !== p && net(q) === n && !(q.x === p.x && q.y === p.y)))
  }
  const batteries = board.components.filter((c) => COMPONENT_CATALOG[c.type].e.kind === 'source')
  const darkReason = (pinCells: GridPos[], names: string[]) => {
    if (!batteries.length) return 'No battery on the board'
    for (let i = 0; i < pinCells.length && i < 2; i++) {
      if (!pinWired(pinCells[i])) return `Pin ${names[i] || i + 1} isn’t wired to anything`
    }
    return 'Not in a closed loop from + back to −'
  }

  for (const c of board.components) {
    const r = parts.get(c.uid)!
    const def = COMPONENT_CATALOG[c.type]
    const e = def.e
    const names = def.pins.map((p) => p.name)
    if (e.kind === 'source') {
      if (!r.message) {
        r.severity = r.live ? 'good' : 'info'
        r.message = r.live ? `Supplying ${fmtMa(r.current)} at ${r.volts.toFixed(2)}V` : 'Nothing drawing current yet'
      }
      continue
    }
    if (e.kind === 'capacitor') {
      const n0 = net(c.pinCells[0])
      const n1 = net(c.pinCells[1])
      const v = vAt(c.pinCells[0]) - vAt(c.pinCells[1])
      r.volts = v
      for (const b of batteries) {
        const bp = net(b.pinCells[0])
        const bm = net(b.pinCells[1])
        if ((n0 === bp && n1 === bm) || (!e.polar && n0 === bm && n1 === bp)) r.acrossBattery = true
      }
      for (const m of board.components.filter((x) => x.type === 'mcu')) {
        const mv = net(m.pinCells[0])
        const mg = net(m.pinCells[1])
        if ((n0 === mv && n1 === mg) || (!e.polar && n0 === mg && n1 === mv)) r.acrossMcu = true
      }
      if (e.polar && v < -0.5) {
        r.reversed = true
        r.severity = 'bad'
        r.message = `Reversed (${v.toFixed(1)}V) — it will pop! + must face battery +`
      } else if (r.acrossBattery || r.acrossMcu) {
        r.severity = 'good'
        r.message = r.acrossMcu ? 'Decoupling the MCU supply' : 'Smoothing the battery rail'
      } else {
        r.severity = 'warn'
        r.message = 'Not across a supply (battery or MCU V–G)'
      }
      continue
    }

    // Element-based current for passive / output parts.
    let ma = 0
    let vd = 0
    model.elements.forEach((el, i) => {
      if (el.uid !== c.uid || el.kind === 'io') return
      ma = elementMa[i]
      vd = main.v[el.a] - main.v[el.b]
    })
    r.current = ma
    r.volts = vd
    r.live = Math.abs(ma) > LED_DIM_MA

    if (e.kind === 'resistor' || e.kind === 'jumper' || e.kind === 'switch') {
      if (r.live) {
        r.severity = 'good'
        r.message =
          e.kind === 'resistor'
            ? `${fmtMa(Math.abs(ma))} through it, ${Math.abs(vd).toFixed(2)}V across`
            : e.kind === 'switch'
              ? `Pressed: passes ${fmtMa(Math.abs(ma))}`
              : `Carrying ${fmtMa(Math.abs(ma))}`
      } else {
        r.severity = 'warn'
        r.message = e.kind === 'switch' ? 'Pressing it does nothing yet' : 'No current through it — wasted part?'
      }
      continue
    }

    const o = mainOut.get(c.uid)!
    r.working = o.working
    r.overdriven = o.overdriven
    r.dim = o.dim
    r.current = o.ma
    r.volts = o.vd
    r.switched = o.working && !allOpen.get(c.uid)?.working
    r.mcuDriven = o.working && !ioLow.get(c.uid)?.working
    r.alwaysOn = !!quiet.get(c.uid)?.working
    r.controlledBy = controlledBy.get(c.uid) ?? []
    r.enabledBy = enabledBy.get(c.uid) ?? []
    r.pins = drivenBy.get(c.uid) ?? []
    r.reversed = o.vd < -0.5
    if (e.kind === 'led') r.brightness = o.working ? Math.min(1, 0.35 + o.ma / 25) : o.dim ? 0.18 : 0

    const how = r.mcuDriven ? ' (blinking from the MCU)' : r.switched ? ' (while pressed)' : ''
    if (e.kind === 'led') {
      if (o.overdriven) {
        r.severity = 'bad'
        r.message = `${fmtMa(o.ma)} — over ${e.maxMa} mA, it will burn out. Add resistance.`
      } else if (o.working) {
        r.severity = 'good'
        r.message = `Lit at ${fmtMa(o.ma)}${how}`
      } else if (o.dim) {
        r.severity = 'bad'
        r.message = `Barely glowing (${fmtMa(o.ma)}) — needs at least ${LED_MIN_MA} mA. Less resistance or more volts.`
      } else if (r.reversed) {
        r.severity = 'bad'
        r.message = 'Backwards — the anode (red ring) must face +'
      } else if (o.vd > 0.3) {
        r.severity = 'bad'
        r.message = `Only ${o.vd.toFixed(1)}V across it — a ${def.variant.toLowerCase()} LED needs ~${e.vf.toFixed(1)}V`
      } else {
        r.severity = 'bad'
        r.message = darkReason(c.pinCells, names)
      }
    } else if (e.kind === 'buzzer') {
      if (o.overdriven) {
        r.severity = 'bad'
        r.message = `${o.vd.toFixed(1)}V across it — max ${e.maxV}V. Add a resistor in series.`
      } else if (o.working) {
        r.severity = 'good'
        r.message = `Beeping at ${o.vd.toFixed(1)}V${how}`
      } else if (r.reversed) {
        r.severity = 'bad'
        r.message = 'Backwards — its + (red ring) must face battery +'
      } else if (o.vd > 0.3) {
        r.severity = 'bad'
        r.message = `Only ${o.vd.toFixed(1)}V — needs ${e.minV}V to beep`
      } else {
        r.severity = 'bad'
        r.message = darkReason(c.pinCells, names)
      }
    } else if (e.kind === 'mcu') {
      let ioMa = 0
      model.elements.forEach((el, i) => {
        if (el.kind === 'io' && el.uid === c.uid) ioMa = Math.max(ioMa, Math.abs(elementMa[i]))
      })
      if (o.overdriven) {
        r.severity = 'bad'
        r.message = `${o.vd.toFixed(1)}V — the MCU only takes ${e.maxV}V. It would fry.`
      } else if (o.working && ioMa > IO_MAX_MA) {
        r.overdriven = true
        r.working = false
        r.severity = 'bad'
        r.message = `A pin is sourcing ${fmtMa(ioMa)} — max ${IO_MAX_MA} mA. Add a resistor.`
      } else if (o.working) {
        r.severity = 'good'
        r.message = `Running on ${o.vd.toFixed(1)}V`
      } else if (r.reversed) {
        r.severity = 'bad'
        r.message = 'Backwards — V to +, G to −'
      } else if (o.vd > 0.3) {
        r.severity = 'bad'
        r.message = `Only ${o.vd.toFixed(1)}V — needs ${e.minV}V to boot`
      } else {
        r.severity = 'bad'
        r.message = darkReason(c.pinCells, names)
      }
    }
  }

  if (hasShort) {
    for (const r of parts.values()) {
      if (COMPONENT_CATALOG[r.type].e.kind === 'source') continue
      if (r.severity !== 'bad' && r.severity !== 'warn') continue
      if (!r.working) r.message = `${r.message} (the board has a short)`
    }
  }

  // Current flow for the dots: parts as hops, copper solved per net.
  const flows: FlowPath[] = []
  const liveSegments = new Set<string>()
  const liveCells = new Set<string>()
  const inject = new Map<string, number>() // mA into the net at a pin cell
  const addInject = (p: GridPos, ma: number) => inject.set(cellKey(p), (inject.get(cellKey(p)) ?? 0) + ma)
  model.elements.forEach((el, i) => {
    const ma = elementMa[i]
    addInject(el.ca, -ma)
    addInject(el.cb, ma)
    if (Math.abs(ma) < LED_DIM_MA) return
    const [from, to] = ma > 0 ? [el.ca, el.cb] : [el.cb, el.ca]
    flows.push({ cells: [from, to], jumps: [true], rate: rateFor(ma) })
    liveCells.add(cellKey(from))
    liveCells.add(cellKey(to))
  })
  for (const f of copperFlows(board, net, inject)) {
    flows.push(f)
    liveSegments.add(segmentKey(f.cells[0], f.cells[1]))
    for (const c of f.cells) liveCells.add(cellKey(c))
  }

  return { parts, hasShort, shortMessages, flows, liveSegments, liveCells, netOf }
}

function rateFor(ma: number): number {
  return Math.min(2.6, Math.max(0.35, Math.sqrt(Math.abs(ma) / 10)))
}

/** Solve each net as a mesh of 1Ω traces to find which way current runs along copper. */
function copperFlows(
  board: BoardState,
  net: (p: GridPos) => number,
  inject: Map<string, number>,
): FlowPath[] {
  const byNet = new Map<number, GridPos[]>()
  const seen = new Set<string>()
  for (const t of board.traces) {
    for (const p of [t.a, t.b]) {
      const k = cellKey(p)
      if (seen.has(k)) continue
      seen.add(k)
      const n = net(p)
      if (!byNet.has(n)) byNet.set(n, [])
      byNet.get(n)!.push(p)
    }
  }
  const out: FlowPath[] = []
  for (const cells of byNet.values()) {
    const total = cells.reduce((s, c) => s + Math.abs(inject.get(cellKey(c)) ?? 0), 0)
    if (total < LED_DIM_MA) continue
    const index = new Map(cells.map((c, i) => [cellKey(c), i]))
    const n = cells.length
    const G: number[][] = Array.from({ length: n }, () => new Array(n).fill(0))
    const I = cells.map((c) => inject.get(cellKey(c)) ?? 0)
    const ts = board.traces.filter((t) => index.has(cellKey(t.a)))
    for (const t of ts) {
      const a = index.get(cellKey(t.a))!
      const b = index.get(cellKey(t.b))!
      G[a][a] += 1
      G[b][b] += 1
      G[a][b] -= 1
      G[b][a] -= 1
    }
    // Ground the first cell.
    for (let j = 0; j < n; j++) G[0][j] = 0
    G[0][0] = 1
    I[0] = 0
    const v = gauss(G, I)
    for (const t of ts) {
      const a = index.get(cellKey(t.a))!
      const b = index.get(cellKey(t.b))!
      const ma = v[a] - v[b]
      if (Math.abs(ma) < LED_DIM_MA) continue
      out.push({ cells: ma > 0 ? [t.a, t.b] : [t.b, t.a], jumps: [false], rate: rateFor(ma) })
    }
  }
  return out
}

export function fmtMa(ma: number): string {
  const a = Math.abs(ma)
  if (a >= 1000) return `${(ma / 1000).toFixed(2)} A`
  if (a >= 10) return `${ma.toFixed(0)} mA`
  return `${ma.toFixed(1)} mA`
}
