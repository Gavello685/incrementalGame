/**
 * Logic tests: `npm run check`.
 * Every handcrafted order has a reference layout that must pass, cost no more
 * than par, and the solver's numbers are spot-checked against hand maths.
 */
import { addTrace, placeComponent, type BoardState } from './Board.ts'
import { analyzeCircuit } from './Circuit.ts'
import { ALL_COMPONENTS, type ComponentId } from './Components.ts'
import { createProgress, fullPar, listPriceBom, roundMoney } from './Economy.ts'
import {
  boardForSpec,
  generateOrder,
  ORDER_TEMPLATES,
  pickNextOrder,
  TEMPLATE_BY_KEY,
  validateOrder,
  type OrderSpec,
} from './Orders.ts'
import { lineStats, makeBlueprint } from './Production.ts'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`)
}

type P = [ComponentId, number, number, number]
type Path = Array<[number, number]>

function build(spec: OrderSpec, parts: P[], paths: Path[]): BoardState {
  const b = boardForSpec(spec)
  for (const [t, x, y, r] of parts) {
    assert(placeComponent(b, t, { x, y }, r), `${spec.key}: could not place ${t} at ${x},${y} r${r}`)
  }
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1]
      const [bx, by] = path[i]
      assert(addTrace(b, { x: ax, y: ay }, { x: bx, y: by }), `${spec.key}: trace ${path[i - 1]}→${path[i]}`)
    }
  }
  return b
}

const T = (key: string) => {
  const t = TEMPLATE_BY_KEY.get(key)
  assert(t, `template ${key}`)
  return t
}

/** Reference solutions for handcrafted orders. */
const SOLUTIONS: Record<string, { parts: P[]; paths: Path[] }> = {
  first_light: {
    parts: [['bat_coin', 0, 2, 0], ['res_100', 0, 3, 0], ['led_red', 2, 3, 3]],
    paths: [[[0, 2], [0, 3]], [[1, 3], [2, 3]], [[2, 2], [1, 2]]],
  },
  soft_glow: {
    parts: [['bat_coin', 0, 2, 0], ['res_220', 0, 3, 0], ['led_green', 2, 3, 3]],
    paths: [[[0, 2], [0, 3]], [[1, 3], [2, 3]], [[2, 2], [1, 2]]],
  },
  crossover: {
    parts: [['bat_coin', 3, 3, 2], ['res_100', 3, 1, 1], ['jumper', 4, 2, 2]],
    paths: [[[2, 0], [3, 0], [4, 0]], [[3, 0], [3, 1]], [[3, 2], [3, 3]], [[2, 1], [2, 2], [2, 3]], [[4, 1], [4, 2]]],
  },
  string_lights: {
    parts: [
      ['bat_9v', 0, 4, 0], ['res_100', 0, 5, 0],
      ['led_red', 2, 5, 0], ['led_red', 3, 4, 0], ['led_red', 4, 3, 2], ['led_red', 2, 3, 1],
    ],
    paths: [[[0, 4], [0, 5]], [[1, 5], [2, 5]], [[3, 5], [3, 4]], [[4, 4], [4, 3]], [[3, 3], [2, 3]], [[2, 4], [1, 4]]],
  },
  traffic_light: {
    parts: [
      ['bat_aaa3', 0, 4, 0],
      ['res_220', 4, 5, 3], ['res_220', 5, 5, 3], ['res_220', 6, 5, 3],
      ['led_red', 4, 3, 3], ['led_yellow', 5, 3, 3], ['led_green', 6, 3, 3],
    ],
    paths: [
      [[0, 4], [0, 5], [1, 5], [2, 5], [3, 5], [4, 5], [5, 5], [6, 5]],
      [[4, 4], [4, 3]], [[5, 4], [5, 3]], [[6, 4], [6, 3]],
      [[2, 4], [3, 4], [3, 3], [3, 2], [4, 2], [5, 2], [6, 2]],
    ],
  },
  mood_lamp: {
    parts: [['bat_aaa3', 0, 4, 0], ['res_470', 0, 5, 0], ['led_white', 2, 5, 0]],
    paths: [[[0, 4], [0, 5]], [[1, 5], [2, 5]], [[3, 5], [3, 4], [2, 4]]],
  },
  doorbell: {
    parts: [['bat_coin', 0, 2, 0], ['switch', 0, 3, 0], ['buzzer', 2, 3, 3]],
    paths: [[[0, 2], [0, 3]], [[1, 3], [2, 3]], [[2, 2], [1, 2]]],
  },
  loud_buzzer: {
    parts: [['bat_9v', 0, 4, 0], ['res_220', 0, 5, 0], ['buzzer', 2, 5, 3]],
    paths: [[[0, 4], [0, 5]], [[1, 5], [2, 5]], [[2, 4], [1, 4]]],
  },
  two_key: {
    parts: [
      ['bat_coin', 0, 2, 0], ['switch', 0, 3, 0], ['switch', 2, 3, 0],
      ['res_220', 4, 3, 3], ['led_green', 3, 2, 2],
    ],
    paths: [[[0, 2], [0, 3]], [[1, 3], [2, 3]], [[3, 3], [4, 3]], [[4, 2], [3, 2]], [[2, 2], [1, 2]]],
  },
  quiz_buzzer: {
    parts: [['bat_coin', 0, 2, 0], ['switch', 0, 3, 0], ['switch', 0, 4, 0], ['buzzer', 2, 3, 3]],
    paths: [[[0, 2], [0, 3], [0, 4]], [[1, 3], [1, 4]], [[1, 3], [2, 3]], [[2, 2], [1, 2]]],
  },
  porch_panel: {
    parts: [
      ['bat_coin', 0, 2, 0], ['res_100', 0, 3, 0], ['led_red', 2, 3, 3],
      ['switch', 0, 4, 0], ['res_100', 2, 4, 0], ['led_green', 3, 3, 3],
    ],
    paths: [
      [[0, 2], [0, 3], [0, 4]], [[1, 3], [2, 3]], [[2, 2], [1, 2]],
      [[1, 4], [2, 4]], [[3, 4], [3, 3]], [[3, 2], [2, 2]],
    ],
  },
  heartbeat: {
    parts: [['bat_coin', 2, 1, 0], ['mcu', 2, 2, 0], ['res_100', 2, 4, 0], ['led_red', 4, 4, 3]],
    paths: [[[2, 1], [2, 2]], [[3, 1], [3, 2], [4, 2], [4, 3]], [[2, 3], [2, 4]], [[3, 4], [4, 4]]],
  },
  police_badge: {
    parts: [
      ['bat_aaa3', 4, 0, 1], ['mcu', 2, 1, 1], ['cap_cer', 3, 1, 3],
      ['res_220', 0, 1, 1], ['led_red', 0, 3, 1],
      ['res_220', 1, 3, 0], ['led_blue', 2, 4, 1],
    ],
    paths: [
      [[4, 0], [3, 0], [2, 0], [2, 1]],
      [[2, 2], [3, 2], [4, 2]],
      [[3, 1], [3, 2]],
      [[1, 1], [0, 1]], [[0, 2], [0, 3]],
      [[1, 2], [1, 3]], [[2, 3], [2, 4]],
      [[0, 4], [0, 5], [1, 5], [2, 5], [3, 5], [3, 4], [3, 3], [3, 2]],
    ],
  },
}

// ── Reference solutions ───────────────────────────────────────

for (const t of ORDER_TEMPLATES) {
  const sol = SOLUTIONS[t.key]
  assert(sol, `${t.key}: missing reference solution`)
  const b = build(t, sol.parts, sol.paths)
  const v = validateOrder(b, t)
  if (!v.ok) {
    const detail = v.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`).join('\n  ')
    const parts = [...v.circuit.parts.values()].map((r) => `${r.type}: ${r.message}`).join('\n  ')
    throw new Error(`FAIL: ${t.key} reference solution invalid\n  ${detail}\n  ${parts}`)
  }
  const cost = listPriceBom(b)
  assert(cost <= fullPar(t) + 1e-6, `${t.key}: reference costs ${cost} > par ${fullPar(t)}`)
  assert(t.price > cost + 2, `${t.key}: price should leave profit`)
}

// ── Solver spot checks ───────────────────────────────────────

{
  const t = T('first_light')
  const b = build(t, SOLUTIONS.first_light.parts, SOLUTIONS.first_light.paths)
  const c = analyzeCircuit(b)
  const led = [...c.parts.values()].find((r) => r.type === 'led_red')!
  // (3 − 1.8) / (10 + 100 + 15) = 9.6 mA
  assert(Math.abs(led.current - 9.6) < 0.2, `coin + 100Ω + red ≈ 9.6 mA (got ${led.current})`)
  assert(c.flows.length > 0, 'flows present')
  assert(c.liveSegments.size === 3, 'all three traces live')
}

{
  // No resistor: the LED burns.
  const t = T('first_light')
  const b = build(t, [['bat_coin', 0, 2, 0], ['led_red', 0, 3, 0]], [[[0, 2], [0, 3]], [[1, 3], [1, 2]]])
  const r = [...analyzeCircuit(b).parts.values()].find((x) => x.type === 'led_red')!
  assert(r.overdriven && !r.working, 'unprotected LED overdriven')
  assert(!validateOrder(b, t).ok, 'unprotected LED fails')
}

{
  // Reversed LED.
  const t = T('first_light')
  const b = build(t, [['bat_coin', 0, 2, 0], ['res_100', 0, 3, 0], ['led_red', 2, 2, 1]], [[[0, 2], [0, 3]], [[1, 3], [2, 3]], [[2, 2], [1, 2]]])
  const r = [...analyzeCircuit(b).parts.values()].find((x) => x.type === 'led_red')!
  assert(r.reversed && !r.working, `reversed LED detected (${r.message})`)
}

{
  // Dead short through copper.
  const t = T('first_light')
  const b = build(t, [['bat_coin', 0, 2, 0]], [[[0, 2], [0, 3], [1, 3], [1, 2]]])
  assert(analyzeCircuit(b).hasShort, 'copper short detected')
}

{
  // Wrong resistor value: soft glow wants 2–5 mA, 100Ω gives ~7 mA.
  const t = T('soft_glow')
  const b = build(t, [['bat_coin', 0, 2, 0], ['res_100', 0, 3, 0], ['led_green', 2, 3, 3]], SOLUTIONS.soft_glow.paths)
  assert(!validateOrder(b, t).ok, 'soft glow rejects 100Ω')
}

{
  // A blue LED can't light from a 3V coin cell.
  const t = { ...T('first_light'), bom: { bat_coin: 1, led_blue: 1 } }
  const b = build(t, [['bat_coin', 0, 2, 0], ['res_47', 0, 3, 0], ['led_blue', 2, 3, 3]], SOLUTIONS.first_light.paths)
  const r = [...analyzeCircuit(b).parts.values()].find((x) => x.type === 'led_blue')!
  assert(!r.working, `blue on coin cell stays dark (${r.message})`)
}

{
  // Crossover without the jumper: the second LED has no way home.
  const t = T('crossover')
  const sol = SOLUTIONS.crossover
  const b = build(t, sol.parts.filter((p) => p[0] !== 'jumper'), sol.paths)
  assert(!validateOrder(b, t).ok, 'crossover needs the jumper')
}

{
  // Two-key with switches in parallel is an OR, not an AND.
  const t = T('two_key')
  const b = build(
    t,
    [['bat_coin', 0, 2, 0], ['switch', 0, 3, 0], ['switch', 0, 4, 0], ['res_220', 2, 3, 0], ['led_green', 4, 3, 3]],
    [[[0, 2], [0, 3], [0, 4]], [[1, 3], [1, 4]], [[1, 3], [2, 3]], [[3, 3], [4, 3]], [[4, 2], [3, 2], [2, 2], [1, 2]]],
  )
  const c = analyzeCircuit(b)
  const led = [...c.parts.values()].find((x) => x.type === 'led_green')!
  assert(led.working && led.enabledBy.length === 2, `parallel switches enable separately (${led.message})`)
  assert(!validateOrder(b, t, c).ok, 'parallel switches fail an AND order')
  assert(validateOrder(b, T('quiz_buzzer'), c).checks.some((x) => !x.ok), 'still wrong parts for quiz')
}

{
  // 9V fries the MCU.
  const t = { ...T('heartbeat'), bom: { bat_9v: 1, mcu: 1 } }
  const b = build(t, [['bat_9v', 0, 3, 0], ['mcu', 1, 4, 0]], [[[0, 3], [0, 4], [1, 4]], [[2, 4], [2, 3], [1, 3]]])
  const r = [...analyzeCircuit(b).parts.values()].find((x) => x.type === 'mcu')!
  assert(!r.working && r.overdriven, `9V fries the MCU (${r.message})`)
}

// ── Generator ────────────────────────────────────────────────

let seed = 42
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 4294967296
}

const everything = ALL_COMPONENTS
const starter = ALL_COMPONENTS.filter((id) => ['bat_coin', 'res_100', 'res_220', 'res_470', 'res_1k', 'led_red', 'led_green', 'jumper'].includes(id))
for (const [label, unlocked, rep] of [['starter', starter, 0], ['starter-rep', starter, 8], ['all', everything, 20]] as const) {
  const keys = new Set<string>()
  let made = 0
  for (let i = 0; i < 300; i++) {
    const spec = generateOrder({ rep, unlocked: [...unlocked], board: { w: 8, h: 6 } }, rand)
    if (!spec) continue
    made += 1
    keys.add(spec.key)
    for (const id of Object.keys(spec.bom) as ComponentId[]) {
      assert(unlocked.includes(id), `${label}: generated order uses locked ${id}`)
    }
    assert(spec.price > spec.par, `${label}: generated price covers par`)
    assert(spec.outputs.length > 0, `${label}: generated outputs`)
  }
  assert(made > 150, `${label}: generator mostly succeeds (${made}/300)`)
  assert(keys.size >= (label === 'starter' ? 12 : 15), `${label}: generator variety (${keys.size} distinct jobs)`)
  console.log(`generator ${label}: ${made}/300 ok, ${keys.size} distinct jobs`)
}

{
  // The job board never shows the same job twice in a row.
  const ctx = { rep: 4, unlocked: [...starter], board: { w: 8, h: 6 } }
  const recent: string[] = []
  for (let i = 0; i < 30; i++) {
    const o = pickNextOrder(ctx, recent.slice(-4), rand)
    assert(!recent.slice(-4).includes(o.spec.key), 'job repeats too soon')
    recent.push(o.spec.key)
  }
  console.log(`job board sample: ${new Set(recent).size}/30 distinct`)
}

// ── Production ───────────────────────────────────────────────

{
  const t = T('first_light')
  const b = build(t, SOLUTIONS.first_light.parts, SOLUTIONS.first_light.paths)
  const progress = createProgress()
  progress.levels.production_line = 1
  const bp = makeBlueprint(t, b, listPriceBom(b), 3)
  const s = lineStats(progress, bp)
  assert(s.profitPerMinute > 0, 'line is profitable on first light')
  // The same layout on a bigger blank costs more to reproduce.
  const big = boardForSpec(t, { w: 8, h: 6 })
  for (const c of b.components) placeComponent(big, c.type, c.origin, c.rotation)
  for (const tr of b.traces) addTrace(big, tr.a, tr.b)
  const bigBp = makeBlueprint(t, big, listPriceBom(big), 3)
  assert(lineStats(progress, bigBp).unitCost > s.unitCost, 'smaller blanks reproduce cheaper')
  console.log('logic.check', { firstLightBom: listPriceBom(b), linePerMinute: roundMoney(s.profitPerMinute) })
}

console.log('logic.check OK')
