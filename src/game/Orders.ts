import {
  COMPONENT_CATALOG,
  FAMILY_LABEL,
  familyOf,
  isOutput,
  type ComponentId,
  type Family,
} from './Components.ts'
import {
  cellKey,
  createBoard,
  placeComponent,
  type BoardState,
  type SerializedBoard,
} from './Board.ts'
import { analyzeCircuit, fmtMa, type CircuitReport, type PartReport } from './Circuit.ts'
import { formatMoney, listPriceBom, TRACE_COST } from './Economy.ts'

/**
 * Orders are data: a customer's parts list (exact BOM), what the outputs must
 * do, and optionally a fixed layout (pre-placed parts, mounting holes, board
 * size). Resistors and jumper wires are the designer's choice.
 */

export type Control =
  | 'any'
  | 'always'
  | 'switch'
  | 'own-switch'
  | 'and'
  | 'or'
  | 'mcu'
  | 'mcu-own-pin'

export interface OutputReq {
  match: ComponentId | Family
  count: number
  /** LED current window in mA. */
  band?: [number, number]
  control?: Control
}

export interface FixedPart {
  type: ComponentId
  x: number
  y: number
  rot: number
}

export interface OrderSpec {
  /** Stable product id: blueprints are kept per key. */
  key: string
  title: string
  customer: string
  blurb: string
  hint?: string
  price: number
  rep: number
  /** Parts + copper at list price for three stars. */
  par: number
  /** Suggested blank. Jobs with fitted parts or mounting holes must use it. */
  board: { w: number; h: number }
  fixed?: FixedPart[]
  keepOut?: Array<[number, number]>
  /** Exact counts of every non-resistor part (fixed parts included). */
  bom: Partial<Record<ComponentId, number>>
  outputs: OutputReq[]
  maxResistors?: number
  /** All LEDs within 20% of each other's current. */
  matched?: boolean
  filter?: { part: ComponentId; across: 'battery' | 'mcu' }
  maxListBom?: number
}

export interface OrderTemplate extends OrderSpec {
  minRep: number
}

export interface ActiveOrder {
  instanceId: string
  spec: OrderSpec
  /** Work in progress on this order's board. */
  draft?: SerializedBoard
  /** Where the order note lies on the desk: x, z (desk metres) and turn. */
  note?: [number, number, number]
}

const FREE_FAMILIES: Family[] = ['resistor', 'jumper']

// ── Handcrafted jobs ──────────────────────────────────────────

const STD = { w: 8, h: 6 }

export const ORDER_TEMPLATES: OrderTemplate[] = [
  {
    key: 'first_light',
    title: 'First Light',
    customer: 'Nora Chen',
    blurb: 'One red LED that glows steadily from a coin cell.',
    hint: 'Battery + → resistor → LED anode (red ring) → LED cathode → battery −. Hover the LED to read its current.',
    price: 12,
    rep: 2,
    par: 4.25,
    minRep: 0,
    board: { w: 6, h: 4 },
    bom: { bat_coin: 1, led_red: 1 },
    outputs: [{ match: 'led_red', count: 1, band: [4, 20] }],
  },
  {
    key: 'soft_glow',
    title: 'Soft Glow',
    customer: 'Juniper Sleep Co.',
    blurb: 'A gentle green standby light. Too bright keeps people awake.',
    hint: 'Green LEDs drop more voltage than red. Try resistor values until the current sits in the window.',
    price: 13,
    rep: 2,
    par: 4.25,
    minRep: 1,
    board: { w: 6, h: 4 },
    bom: { bat_coin: 1, led_green: 1 },
    outputs: [{ match: 'led_green', count: 1, band: [2, 5] }],
  },
  {
    key: 'crossover',
    title: 'Crossover',
    customer: 'Lumen Signs',
    blurb: 'Two red LEDs in fixed panel holes, equally bright. Their routes have to cross.',
    hint: 'A jumper wire hops over the pad between its ends, so copper can cross without touching.',
    price: 22,
    rep: 4,
    par: 5.75,
    minRep: 3,
    board: { w: 7, h: 5 },
    fixed: [
      { type: 'led_red', x: 2, y: 0, rot: 1 },
      { type: 'led_red', x: 4, y: 0, rot: 1 },
    ],
    keepOut: [[0, 0], [6, 0], [0, 4], [6, 4]],
    bom: { bat_coin: 1, led_red: 2 },
    outputs: [{ match: 'led_red', count: 2, band: [3, 15] }],
    matched: true,
  },
  {
    key: 'string_lights',
    title: 'String of Lights',
    customer: 'Hollyhock Market',
    blurb: 'Four red LEDs from one 9V battery, using a single resistor.',
    hint: 'In series every LED shares the same current, and their voltage drops add up.',
    price: 24,
    rep: 4,
    par: 9,
    minRep: 6,
    board: STD,
    bom: { bat_9v: 1, led_red: 4 },
    outputs: [{ match: 'led_red', count: 4, band: [8, 25] }],
    maxResistors: 1,
  },
  {
    key: 'traffic_light',
    title: 'Toy Traffic Light',
    customer: 'Little Roads Toys',
    blurb: 'Red, yellow and green on a 4.5V pack, all equally bright.',
    hint: 'Each colour drops a different voltage, so the same resistor gives slightly different currents.',
    price: 32,
    rep: 5,
    par: 11.25,
    minRep: 5,
    board: STD,
    bom: { bat_aaa3: 1, led_red: 1, led_yellow: 1, led_green: 1 },
    outputs: [{ match: 'led', count: 3, band: [5, 15] }],
    matched: true,
  },
  {
    key: 'mood_lamp',
    title: 'Mood Lamp',
    customer: 'Hygge House',
    blurb: 'One white LED, soft, from a 4.5V pack.',
    price: 16,
    rep: 3,
    par: 7,
    minRep: 4,
    board: STD,
    bom: { bat_aaa3: 1, led_white: 1 },
    outputs: [{ match: 'led_white', count: 1, band: [2, 5] }],
  },
  {
    key: 'doorbell',
    title: 'Doorbell',
    customer: 'Hearth Hardware',
    blurb: 'A buzzer that sounds only while the button is held.',
    price: 20,
    rep: 3,
    par: 6.5,
    minRep: 4,
    board: STD,
    bom: { bat_coin: 1, switch: 1, buzzer: 1 },
    outputs: [{ match: 'buzzer', count: 1, control: 'switch' }],
  },
  {
    key: 'loud_buzzer',
    title: 'Workshop Alarm',
    customer: 'Ironside Garage',
    blurb: 'A buzzer on a 9V battery. The buzzer only takes 6.5V.',
    hint: 'A resistor in series with the buzzer takes up the extra voltage.',
    price: 22,
    rep: 4,
    par: 8.5,
    minRep: 7,
    board: STD,
    bom: { bat_9v: 1, buzzer: 1 },
    outputs: [{ match: 'buzzer', count: 1 }],
  },
  {
    key: 'two_key',
    title: 'Two-Key Vault',
    customer: 'Brightvault Safes',
    blurb: 'A green LED that lights only while BOTH buttons are held.',
    hint: 'Buttons in a row (series) must all be pressed for current to pass.',
    price: 26,
    rep: 5,
    par: 6.75,
    minRep: 6,
    board: STD,
    bom: { bat_coin: 1, switch: 2, led_green: 1 },
    outputs: [{ match: 'led_green', count: 1, band: [2, 15], control: 'and' }],
  },
  {
    key: 'quiz_buzzer',
    title: 'Quiz Buzzer',
    customer: 'Pub Quiz Nights',
    blurb: 'A buzzer that sounds when EITHER contestant presses.',
    hint: 'Buttons side by side (parallel) give current two ways through.',
    price: 26,
    rep: 5,
    par: 7.75,
    minRep: 6,
    board: STD,
    bom: { bat_coin: 1, switch: 2, buzzer: 1 },
    outputs: [{ match: 'buzzer', count: 1, control: 'or' }],
  },
  {
    key: 'porch_panel',
    title: 'Porch Panel',
    customer: 'Maple Lane HOA',
    blurb: 'A red power light that is always on, and a green light on a button.',
    price: 26,
    rep: 5,
    par: 7.5,
    minRep: 6,
    board: STD,
    bom: { bat_coin: 1, switch: 1, led_red: 1, led_green: 1 },
    outputs: [
      { match: 'led_red', count: 1, band: [3, 20], control: 'always' },
      { match: 'led_green', count: 1, band: [3, 20], control: 'switch' },
    ],
  },
  {
    key: 'heartbeat',
    title: 'Heartbeat Badge',
    customer: 'ConfTech',
    blurb: 'An MCU that blinks a red LED from one of its pins.',
    hint: 'Power the MCU (V to +, G to −), then wire pin → resistor → LED → G.',
    price: 32,
    rep: 6,
    par: 10,
    minRep: 12,
    board: STD,
    bom: { bat_coin: 1, mcu: 1, led_red: 1 },
    outputs: [{ match: 'led_red', count: 1, band: [3, 20], control: 'mcu' }],
  },
  {
    key: 'police_badge',
    title: 'Siren Badge',
    customer: 'Junior Patrol',
    blurb: 'Red and blue LEDs, each on its own MCU pin, with a 0.1µF cap across the MCU.',
    price: 54,
    rep: 8,
    par: 16.25,
    minRep: 14,
    board: STD,
    bom: { bat_aaa3: 1, mcu: 1, led_red: 1, led_blue: 1, cap_cer: 1 },
    outputs: [{ match: 'led', count: 2, band: [3, 20], control: 'mcu-own-pin' }],
    filter: { part: 'cap_cer', across: 'mcu' },
  },
]

export const TEMPLATE_BY_KEY = new Map(ORDER_TEMPLATES.map((t) => [t.key, t]))

// ── Helpers ───────────────────────────────────────────────────

/** Parts a spec can't be built without (bom + at least one standard resistor). */
export function requiredParts(spec: OrderSpec): ComponentId[] {
  return Object.keys(spec.bom) as ComponentId[]
}

/** The customer supplies the panel: fitted parts or mounting holes fix its size. */
export function sizeLocked(spec: OrderSpec): boolean {
  return !!(spec.fixed?.length || spec.keepOut?.length)
}

/** A fresh board for an order: size, mounting holes and customer-fixed parts. */
export function boardForSpec(spec: OrderSpec, size: { w: number; h: number } = spec.board): BoardState {
  const s = sizeLocked(spec) ? spec.board : size
  const b = createBoard(s.w, s.h)
  b.keepOut = (spec.keepOut ?? []).map(([x, y]) => cellKey({ x, y }))
  for (const f of spec.fixed ?? []) placeComponent(b, f.type, { x: f.x, y: f.y }, f.rot, true)
  return b
}

export function matchesReq(type: ComponentId, match: ComponentId | Family): boolean {
  return type === match || familyOf(type) === match
}

export function matchName(match: ComponentId | Family, n: number): string {
  const base = match in COMPONENT_CATALOG ? COMPONENT_CATALOG[match as ComponentId].name : FAMILY_LABEL[match as Family]
  return n > 1 ? `${n}× ${base}` : base
}

const CONTROL_TEXT: Record<Control, string> = {
  any: '',
  always: ', always on',
  switch: ', only while a button is held',
  'own-switch': ', each on its own button',
  and: ', only while both buttons are held',
  or: ', from either button',
  mcu: ', blinking from the MCU',
  'mcu-own-pin': ', each on its own MCU pin',
}

function verbFor(match: ComponentId | Family): string {
  const fam = match in COMPONENT_CATALOG ? familyOf(match as ComponentId) : (match as Family)
  return fam === 'buzzer' ? 'beeping' : fam === 'mcu' ? 'running' : 'lit'
}

export function describeOutput(o: OutputReq): string {
  const band = o.band ? ` at ${o.band[0]}–${o.band[1]} mA` : ''
  return `${matchName(o.match, o.count)} ${verbFor(o.match)}${band}${CONTROL_TEXT[o.control ?? 'any']}`
}

export function bomEntries(spec: OrderSpec): Array<[ComponentId, number]> {
  return (Object.entries(spec.bom) as Array<[ComponentId, number]>).filter(([, n]) => n > 0)
}

// ── Validation ────────────────────────────────────────────────

export interface CheckItem {
  label: string
  ok: boolean
  detail?: string
}

export interface OrderValidation {
  ok: boolean
  checks: CheckItem[]
  /** First problem, for short status messages. */
  problem: string | null
  circuit: CircuitReport
}

function controlOk(r: PartReport, c: Control): boolean {
  switch (c) {
    case 'any':
      return true
    case 'always':
      return r.alwaysOn
    case 'switch':
      return r.switched
    case 'own-switch':
      return r.switched && r.controlledBy.length === 1
    case 'and':
      return r.controlledBy.length >= 2
    case 'or':
      return r.switched && r.enabledBy.length >= 2
    case 'mcu':
      return r.mcuDriven
    case 'mcu-own-pin':
      return r.mcuDriven && r.pins.length === 1
  }
}

function satisfies(type: ComponentId, r: PartReport, o: OutputReq): boolean {
  if (!matchesReq(type, o.match) || !r.working) return false
  if (o.band && (r.current < o.band[0] - 1e-6 || r.current > o.band[1] + 1e-6)) return false
  return controlOk(r, o.control ?? 'any')
}

/** Assign parts to output requirements (bipartite matching over slots). */
function matchOutputs(
  board: BoardState,
  circuit: CircuitReport,
  outputs: OutputReq[],
): number[] {
  const slots: number[] = []
  outputs.forEach((o, gi) => {
    for (let i = 0; i < o.count; i++) slots.push(gi)
  })
  const parts = board.components.filter((c) => isOutput(c.type))
  const ok = parts.map((c) =>
    slots.map((gi) => {
      const r = circuit.parts.get(c.uid)
      return !!r && satisfies(c.type, r, outputs[gi])
    }),
  )
  const slotOwner = slots.map(() => -1)
  const tryPart = (p: number, seen: boolean[]): boolean => {
    for (let s = 0; s < slots.length; s++) {
      if (!ok[p][s] || seen[s]) continue
      seen[s] = true
      if (slotOwner[s] === -1 || tryPart(slotOwner[s], seen)) {
        slotOwner[s] = p
        return true
      }
    }
    return false
  }
  for (let p = 0; p < parts.length; p++) tryPart(p, slots.map(() => false))

  const counts = outputs.map(() => 0)
  const used: Array<Map<string, number>> = outputs.map(() => new Map())
  slots.forEach((gi, s) => {
    const p = slotOwner[s]
    if (p === -1) return
    const o = outputs[gi]
    const r = circuit.parts.get(parts[p].uid)!
    // "Own" controls need a different button / pin per output.
    if (o.control === 'own-switch' || o.control === 'mcu-own-pin') {
      const k = o.control === 'own-switch' ? r.controlledBy[0] : r.pins[0]
      if (used[gi].has(k)) return
      used[gi].set(k, p)
    }
    counts[gi] += 1
  })
  return counts
}

export function validateOrder(
  board: BoardState,
  spec: OrderSpec,
  circuit: CircuitReport = analyzeCircuit(board),
): OrderValidation {
  const checks: CheckItem[] = []
  const counts = new Map<ComponentId, number>()
  for (const c of board.components) counts.set(c.type, (counts.get(c.type) ?? 0) + 1)

  // Parts list.
  for (const [id, need] of bomEntries(spec)) {
    const have = counts.get(id) ?? 0
    checks.push({
      label: `${need}× ${COMPONENT_CATALOG[id].name}${have !== need ? ` (have ${have})` : ''}`,
      ok: have === need,
    })
  }
  const extras = [...counts.keys()].filter(
    (id) => !FREE_FAMILIES.includes(familyOf(id)) && !spec.bom[id],
  )
  if (extras.length) {
    checks.push({
      label: `Not on the parts list: ${extras.map((id) => COMPONENT_CATALOG[id].name).join(', ')}`,
      ok: false,
    })
  }
  if (spec.maxResistors !== undefined) {
    const n = board.components.filter((c) => familyOf(c.type) === 'resistor').length
    checks.push({
      label: `At most ${spec.maxResistors} resistor${spec.maxResistors === 1 ? '' : 's'} (using ${n})`,
      ok: n <= spec.maxResistors,
    })
  }

  // What the outputs must do.
  const got = matchOutputs(board, circuit, spec.outputs)
  spec.outputs.forEach((o, i) => {
    checks.push({ label: `${describeOutput(o)} (${got[i]}/${o.count})`, ok: got[i] >= o.count })
  })

  if (spec.matched) {
    const leds = board.components
      .filter((c) => familyOf(c.type) === 'led')
      .map((c) => circuit.parts.get(c.uid)!)
    const lit = leds.filter((r) => r.working).map((r) => r.current)
    const lo = Math.min(...lit)
    const hi = Math.max(...lit)
    const ok = lit.length === leds.length && lit.length > 0 && (hi - lo) / hi <= 0.2 + 1e-9
    checks.push({
      label: lit.length
        ? `Even brightness, within 20% (now ${fmtMa(lo)}–${fmtMa(hi)})`
        : 'Even brightness, within 20%',
      ok,
    })
  }

  if (spec.filter) {
    const f = spec.filter
    const ok = board.components.some((c) => {
      if (c.type !== f.part) return false
      const r = circuit.parts.get(c.uid)!
      return !r.reversed && (f.across === 'mcu' ? r.acrossMcu : r.acrossBattery)
    })
    checks.push({
      label: `${COMPONENT_CATALOG[f.part].name} right across the ${f.across === 'mcu' ? 'MCU’s V and G' : 'battery'}`,
      ok,
    })
  }

  if (spec.maxListBom !== undefined) {
    const cost = listPriceBom(board)
    checks.push({
      label: `Parts + copper ≤ ${formatMoney(spec.maxListBom)} (now ${formatMoney(cost)})`,
      ok: cost <= spec.maxListBom + 1e-6,
    })
  }

  checks.push({ label: 'No short circuits', ok: !circuit.hasShort })

  let broken: string | null = null
  for (const c of board.components) {
    const r = circuit.parts.get(c.uid)
    if (!r) continue
    const def = COMPONENT_CATALOG[c.type]
    // Outputs are judged with every button pressed and MCU pins high.
    const bad = (isOutput(c.type) && !r.working) || r.overdriven || (def.e.kind === 'capacitor' && r.reversed)
    if (bad && !broken) broken = `${def.name}: ${r.message}`
  }
  checks.push({ label: broken ? `Every part works — ${broken}` : 'Every part works', ok: !broken })

  const firstFail = checks.find((c) => !c.ok)
  return {
    ok: !firstFail && board.components.length > 0,
    checks,
    problem: firstFail ? firstFail.label : null,
    circuit,
  }
}

// ── Order pool ───────────────────────────────────────────────

let orderSeq = 0

/** A comfortable blank for a generated job, from how busy it is. */
function suggestBoard(complexity: number, traces: number, max: { w: number; h: number }): { w: number; h: number } {
  const want = complexity + traces / 2
  const size = want <= 5 ? { w: 6, h: 4 } : want <= 10 || max.w < 10 ? { w: 8, h: 6 } : { w: 10, h: 8 }
  return { w: Math.min(size.w, max.w), h: Math.min(size.h, max.h) }
}

export function resetOrderSeq(value = 0): void {
  orderSeq = value
}

export function createOrder(spec: OrderSpec): ActiveOrder {
  orderSeq += 1
  return { instanceId: `ord-${orderSeq}`, spec: structuredClone(spec) }
}

export interface PoolContext {
  rep: number
  unlocked: ComponentId[]
  board: { w: number; h: number }
}

function fits(spec: OrderSpec, ctx: PoolContext): boolean {
  return !sizeLocked(spec) || (spec.board.w <= ctx.board.w && spec.board.h <= ctx.board.h)
}

export function availableTemplates(ctx: PoolContext): OrderTemplate[] {
  return ORDER_TEMPLATES.filter(
    (t) => ctx.rep >= t.minRep && fits(t, ctx) && requiredParts(t).every((p) => ctx.unlocked.includes(p)),
  )
}

/**
 * Next job: a handcrafted puzzle you haven't seen recently, or a generated
 * one built from whatever parts you have licensed.
 */
export function pickNextOrder(
  ctx: PoolContext,
  avoidKeys: string[] = [],
  rand: () => number = Math.random,
): ActiveOrder {
  const fresh = availableTemplates(ctx).filter((t) => !avoidKeys.includes(t.key))
  if (fresh.length && rand() < 0.4) {
    // Prefer the newest puzzles a little.
    const w = fresh.map((t) => 1 + t.minRep / 4)
    let roll = rand() * w.reduce((a, b) => a + b, 0)
    for (let i = 0; i < fresh.length; i++) {
      roll -= w[i]
      if (roll <= 0) return createOrder(fresh[i])
    }
    return createOrder(fresh[fresh.length - 1])
  }
  for (let attempt = 0; attempt < 40; attempt++) {
    const spec = generateOrder(ctx, rand)
    if (spec && !avoidKeys.includes(spec.key)) return createOrder(spec)
  }
  const any = generateOrder(ctx, rand)
  return createOrder(any ?? fresh[0] ?? ORDER_TEMPLATES[0])
}

// ── Generator ────────────────────────────────────────────────

const CUSTOMERS = [
  'Alder & Finch', 'Bramble Bikes', 'Copperleaf Café', 'Driftwood Camping', 'Ember Theatre',
  'Fernhill School', 'Gull Harbor Marina', 'Hollow Pine Books', 'Iris Florists', 'Juno Robotics Club',
  'Kestrel Outdoor', 'Larkspur Studio', 'Moss & Stone', 'Nightjar Records', 'Otter Creek Aquarium',
  'Pebble Toys', 'Quill Stationers', 'Rook Escape Rooms', 'Saltmarsh Inn', 'Thistle Makerspace',
  'Umber Gallery', 'Vale Veterinary', 'Willow Yoga', 'Yarrow Farm Shop', 'Zephyr Kites',
]

const TITLES: Record<string, string[]> = {
  indicator: ['Status Light', 'Shelf Glow', 'Bike Tail Light', 'Aquarium Glow', 'Desk Beacon', 'Porch Marker', 'Book Light', 'Tent Lantern', 'Sign Backlight', 'Exit Marker'],
  string: ['Fairy String', 'Garland Lights', 'Window Strip', 'Runway Lights', 'Stair Edge Strip'],
  mixed: ['Signal Tower', 'Mood Panel', 'Colour Badge', 'Gauge Lamps', 'Festival Pin'],
  button: ['Push Lamp', 'Reading Light', 'Call Button', 'Torch Module', 'Closet Light'],
  dual: ['Two-Zone Panel', 'Duo Switchboard', 'Lockout Switch', 'Quiz Pod', 'Twin Lamp'],
  alarm: ['Door Alarm', 'Freezer Alarm', 'Shop Bell', 'Cat Flap Alert', 'Mail Chime'],
  blinker: ['Blinky Pin', 'Bike Flasher', 'Beacon Badge', 'Night Marker', 'Rave Pendant'],
}

const BANDS: Array<{ lo: number; hi: number; word: string }> = [
  { lo: 2, hi: 6, word: 'softly' },
  { lo: 4, hi: 10, word: 'gently' },
  { lo: 6, hi: 18, word: 'steadily' },
  { lo: 12, hi: 28, word: 'brightly' },
]

function pick<T>(arr: T[], rand: () => number): T {
  return arr[Math.floor(rand() * arr.length) % arr.length]
}

function supplyOf(id: ComponentId): { v: number; r: number } {
  const e = COMPONENT_CATALOG[id].e
  return e.kind === 'source' ? { v: e.volts, r: e.ohms } : { v: 0, r: 0 }
}

function vfOf(id: ComponentId): number {
  const e = COMPONENT_CATALOG[id].e
  return e.kind === 'led' ? e.vf : 0
}

function resistorValues(unlocked: ComponentId[]): number[] {
  return unlocked
    .map((id) => COMPONENT_CATALOG[id].e)
    .filter((e) => e.kind === 'resistor')
    .map((e) => (e as { ohms: number }).ohms)
}

/** mA through one of `branches` identical series strings (LEDs + resistor). */
function stringMa(v: number, r: number, vfs: number[], R: number, branches = 1, extraOhms = 0): number {
  const drop = vfs.reduce((a, b) => a + b, 0)
  return Math.max(0, ((v - drop) / (R + 15 * vfs.length + r * branches + extraOhms)) * 1000)
}

/** Resistor values putting the current inside the band, with a safety margin. */
function goodValues(values: number[], ma: (R: number) => number, band: { lo: number; hi: number }): number[] {
  return values.filter((R) => {
    const i = ma(R)
    return i >= band.lo * 1.08 && i <= band.hi * 0.92
  })
}

/** Choose a band that some (but ideally not all) resistor values satisfy. */
function chooseBand(values: number[], ma: (R: number) => number, rand: () => number) {
  const options = BANDS.filter((b) => {
    const n = goodValues(values, ma, b).length
    return n >= 1 && n < values.length
  })
  return options.length ? pick(options, rand) : null
}

interface Draft {
  arch: string
  bom: Partial<Record<ComponentId, number>>
  outputs: OutputReq[]
  blurb: string
  maxResistors?: number
  matched?: boolean
  filter?: OrderSpec['filter']
  /** Resistors a sensible design needs. */
  resistors: number
  /** Rough copper count for par. */
  traces: number
  complexity: number
}

export function generateOrder(ctx: PoolContext, rand: () => number = Math.random): OrderSpec | null {
  const has = (id: ComponentId) => ctx.unlocked.includes(id)
  const supplies = (['bat_coin', 'bat_aaa3', 'bat_9v'] as ComponentId[]).filter(has)
  const leds = (['led_red', 'led_green', 'led_yellow', 'led_blue', 'led_white'] as ComponentId[]).filter(has)
  const values = resistorValues(ctx.unlocked)
  const archs: Array<[string, number]> = [['indicator', 3]]
  if (supplies.some((s) => supplyOf(s).v >= 4)) archs.push(['string', 2])
  if (leds.length >= 2 && ctx.rep >= 1) archs.push(['mixed', 2])
  if (has('switch')) archs.push(['button', 2])
  if (has('switch') && ctx.rep >= 6) archs.push(['dual', 2])
  if (has('buzzer') && has('switch')) archs.push(['alarm', 2])
  if (has('mcu')) archs.push(['blinker', 3])
  let roll = rand() * archs.reduce((a, [, w]) => a + w, 0)
  let arch = archs[0][0]
  for (const [a, w] of archs) {
    roll -= w
    if (roll <= 0) {
      arch = a
      break
    }
  }

  const supply = pick(supplies, rand)
  const { v, r } = supplyOf(supply)
  const usable = leds.filter((l) => vfOf(l) < v - 0.4)
  if (!usable.length) return null
  let d: Draft | null = null

  switch (arch) {
    case 'indicator': {
      const led = pick(usable, rand)
      const n = 1 + Math.floor(rand() * Math.min(4, 2 + Math.floor(ctx.rep / 3)))
      const band = chooseBand(values, (R) => stringMa(v, r, [vfOf(led)], R, n), rand)
      if (!band) return null
      d = {
        arch,
        bom: { [supply]: 1, [led]: n },
        outputs: [{ match: led, count: n, band: [band.lo, band.hi] }],
        blurb: `${n > 1 ? `${n} ${COMPONENT_CATALOG[led].variant.toLowerCase()} LEDs` : `A ${COMPONENT_CATALOG[led].variant.toLowerCase()} LED`} glowing ${band.word} from a ${COMPONENT_CATALOG[supply].variant} battery.`,
        resistors: n,
        traces: 2 + 2 * n,
        complexity: n + (band.hi - band.lo < 8 ? 1 : 0),
      }
      // Some customers only allow one resistor: parallel LEDs share it.
      if (n === 2 && rand() < 0.35) {
        const shared = goodValues(values, (R) => stringMa(v, r, [vfOf(led)], R * 2, 2), band)
        if (shared.length) {
          d.maxResistors = 1
          d.resistors = 1
          d.blurb += ' Only one resistor allowed.'
          d.complexity += 1
        }
      }
      break
    }
    case 'string': {
      const led = pick(usable, rand)
      const maxN = Math.floor((v - 0.6) / vfOf(led))
      if (maxN < 2) return null
      const n = 2 + Math.floor(rand() * Math.min(3, maxN - 1))
      const vfs = Array(n).fill(vfOf(led))
      const band = chooseBand(values, (R) => stringMa(v, r, vfs, R), rand)
      if (!band) return null
      d = {
        arch,
        bom: { [supply]: 1, [led]: n },
        outputs: [{ match: led, count: n, band: [band.lo, band.hi] }],
        blurb: `${n} ${COMPONENT_CATALOG[led].variant.toLowerCase()} LEDs on one resistor, glowing ${band.word}. ${COMPONENT_CATALOG[supply].variant} battery.`,
        maxResistors: 1,
        resistors: 1,
        traces: 2 + n,
        complexity: n + 1,
      }
      break
    }
    case 'mixed': {
      if (usable.length < 2) return null
      const shuffled = [...usable].sort(() => rand() - 0.5)
      const colours = shuffled.slice(0, Math.min(usable.length, 2 + (rand() < 0.4 ? 1 : 0)))
      // Find a band where every colour can land within 20% of the others.
      const bands = BANDS.filter((band) => {
        const per = colours.map((c) => goodValues(values, (R) => stringMa(v, r, [vfOf(c)], R, colours.length), band).map((R) => stringMa(v, r, [vfOf(c)], R, colours.length)))
        if (per.some((p) => !p.length)) return false
        // Any combination within 18%?
        const combos = (i: number, chosen: number[]): boolean => {
          if (i === per.length) return (Math.max(...chosen) - Math.min(...chosen)) / Math.max(...chosen) <= 0.18
          return per[i].some((x) => combos(i + 1, [...chosen, x]))
        }
        return combos(0, [])
      })
      if (!bands.length) return null
      const band = pick(bands, rand)
      const bom: Partial<Record<ComponentId, number>> = { [supply]: 1 }
      for (const c of colours) bom[c] = 1
      d = {
        arch,
        bom,
        outputs: [{ match: 'led', count: colours.length, band: [band.lo, band.hi] }],
        blurb: `${colours.map((c) => COMPONENT_CATALOG[c].variant.toLowerCase()).join(', ')} LEDs, all equally bright. ${COMPONENT_CATALOG[supply].variant} battery.`,
        matched: true,
        resistors: colours.length,
        traces: 2 + 2 * colours.length,
        complexity: colours.length + 2,
      }
      break
    }
    case 'button': {
      const led = pick(usable, rand)
      const n = rand() < 0.6 ? 1 : 2
      const band = chooseBand(values, (R) => stringMa(v, r, [vfOf(led)], R, n), rand)
      if (!band) return null
      d = {
        arch,
        bom: { [supply]: 1, switch: 1, [led]: n },
        outputs: [{ match: led, count: n, band: [band.lo, band.hi], control: 'switch' }],
        blurb: `${n > 1 ? `${n} ${COMPONENT_CATALOG[led].variant.toLowerCase()} LEDs` : `A ${COMPONENT_CATALOG[led].variant.toLowerCase()} LED`} that light${n > 1 ? '' : 's'} ${band.word} only while the button is held.`,
        resistors: n,
        traces: 3 + 2 * n,
        complexity: n + 1,
      }
      break
    }
    case 'dual': {
      const mode = pick(['own', 'and', 'or'] as const, rand)
      if (mode === 'own') {
        const [a, b] = [pick(usable, rand), pick(usable, rand)]
        const same = a === b
        const band = BANDS.find((bd) => [a, b].every((c) => goodValues(values, (R) => stringMa(v, r, [vfOf(c)], R, 2), bd).length)) ?? null
        if (!band) return null
        const bom: Partial<Record<ComponentId, number>> = { [supply]: 1, switch: 2 }
        bom[a] = (bom[a] ?? 0) + 1
        bom[b] = (bom[b] ?? 0) + 1
        d = {
          arch,
          bom,
          outputs: [{ match: same ? a : 'led', count: 2, band: [band.lo, band.hi], control: 'own-switch' }],
          blurb: `Two LEDs, each with its own button: pressing one lights only its LED.`,
          resistors: 2,
          traces: 6,
          complexity: 4,
        }
      } else {
        const useBuzzer = has('buzzer') && rand() < 0.5 && supply === 'bat_coin'
        const led = pick(usable, rand)
        const band = useBuzzer ? null : chooseBand(values, (R) => stringMa(v, r, [vfOf(led)], R), rand)
        if (!useBuzzer && !band) return null
        const out: OutputReq = useBuzzer
          ? { match: 'buzzer', count: 1, control: mode }
          : { match: led, count: 1, band: [band!.lo, band!.hi], control: mode }
        d = {
          arch,
          bom: { [supply]: 1, switch: 2, [useBuzzer ? 'buzzer' : led]: 1 },
          outputs: [out],
          blurb:
            mode === 'and'
              ? `A ${useBuzzer ? 'buzzer' : 'light'} that works only while BOTH buttons are held.`
              : `A ${useBuzzer ? 'buzzer' : 'light'} that works when EITHER button is pressed.`,
          resistors: useBuzzer ? 0 : 1,
          traces: 6,
          complexity: 4,
        }
      }
      break
    }
    case 'alarm': {
      // Buzzer on a button, plus an always-on power LED.
      const led = pick(usable, rand)
      const bz = supply === 'bat_9v' ? 1 : 0 // 9V needs a dropping resistor for the buzzer
      const band = chooseBand(values, (R) => stringMa(v, r, [vfOf(led)], R, 2), rand)
      if (!band) return null
      d = {
        arch,
        bom: { [supply]: 1, switch: 1, buzzer: 1, [led]: 1 },
        outputs: [
          { match: led, count: 1, band: [band.lo, band.hi], control: 'always' },
          { match: 'buzzer', count: 1, control: 'switch' },
        ],
        blurb: `A power light that's always on, and a buzzer that sounds while the button is held.${bz ? ' Mind the buzzer’s 6.5V limit.' : ''}`,
        resistors: 1 + bz,
        traces: 7,
        complexity: 4 + bz,
      }
      break
    }
    case 'blinker': {
      if (v > 5.5) return null
      const n = rand() < 0.5 ? 1 : 2
      const own = n === 2 && rand() < 0.5
      const led = pick(usable.filter((l) => vfOf(l) < v - 0.6), rand)
      if (!led) return null
      // LED current from an IO pin: supply minus the LED drop over pin + resistor + LED.
      const band = chooseBand(values, (R) => stringMa(v, r, [vfOf(led)], R, n, 30), rand)
      if (!band) return null
      const cap = has('cap_cer') && rand() < 0.4
      const bom: Partial<Record<ComponentId, number>> = { [supply]: 1, mcu: 1, [led]: n }
      if (cap) bom.cap_cer = 1
      d = {
        arch,
        bom,
        outputs: [{ match: led, count: n, band: [band.lo, band.hi], control: own ? 'mcu-own-pin' : 'mcu' }],
        blurb: `${n > 1 ? `${n} ${COMPONENT_CATALOG[led].variant.toLowerCase()} LEDs` : `A ${COMPONENT_CATALOG[led].variant.toLowerCase()} LED`} blinking from the MCU${own ? ', each on its own pin' : ''}.${cap ? ' Decouple the MCU with a 0.1µF cap.' : ''}`,
        filter: cap ? { part: 'cap_cer', across: 'mcu' } : undefined,
        resistors: n,
        traces: 4 + 2 * n + (cap ? 1 : 0),
        complexity: 3 + n + (own ? 1 : 0) + (cap ? 1 : 0),
      }
      break
    }
  }
  if (!d) return null

  // Optional bulk cap on simple boards.
  if (!d.filter && has('cap_elec') && d.arch !== 'blinker' && rand() < 0.2) {
    d.bom.cap_elec = 1
    d.filter = { part: 'cap_elec', across: 'battery' }
    d.blurb += ' Add a 100µF cap across the battery.'
    d.traces += 1
    d.complexity += 1
  }

  let partsCost = d.resistors * 0.4
  for (const [id, n] of Object.entries(d.bom) as Array<[ComponentId, number]>) {
    partsCost += COMPONENT_CATALOG[id].unitCost * n
  }
  const par = Math.ceil((partsCost + d.traces * TRACE_COST) * 4) / 4 + 0.25
  const price = Math.round(par * 1.8 + 5 + d.complexity * 2.5)
  const key = [
    d.arch,
    ...(Object.entries(d.bom) as Array<[string, number]>).sort().map(([k, n]) => `${k}*${n}`),
    JSON.stringify(d.outputs),
    d.maxResistors ?? '',
    d.matched ? 'm' : '',
    d.filter ? `${d.filter.part}@${d.filter.across}` : '',
  ].join('|')
  return {
    key,
    title: pick(TITLES[d.arch] ?? TITLES.indicator, rand),
    customer: pick(CUSTOMERS, rand),
    blurb: d.blurb,
    price,
    rep: Math.min(9, 1 + Math.ceil(d.complexity / 1.5)),
    par,
    board: suggestBoard(d.complexity, d.traces, ctx.board),
    bom: d.bom,
    outputs: d.outputs,
    maxResistors: d.maxResistors,
    matched: d.matched,
    filter: d.filter,
  }
}
