/**
 * Parts catalog. Every part belongs to a family (battery, resistor, LED, …)
 * and carries the electrical values the circuit solver uses.
 */

export type Family =
  | 'battery'
  | 'resistor'
  | 'led'
  | 'capacitor'
  | 'switch'
  | 'buzzer'
  | 'mcu'
  | 'jumper'

export type ComponentId =
  | 'bat_coin'
  | 'bat_aaa3'
  | 'bat_9v'
  | 'res_47'
  | 'res_100'
  | 'res_220'
  | 'res_470'
  | 'res_1k'
  | 'res_2k2'
  | 'led_red'
  | 'led_green'
  | 'led_yellow'
  | 'led_blue'
  | 'led_white'
  | 'cap_cer'
  | 'cap_elec'
  | 'switch'
  | 'buzzer'
  | 'mcu'
  | 'jumper'

export interface PinDef {
  /** Offset from pin 0 in grid cells, at rotation 0. */
  dx: number
  dy: number
  name: string
  /** Pin should face battery + (drawn with a red ring). */
  plus?: boolean
  /** Pin should face battery − (drawn with a dark ring). */
  minus?: boolean
}

/** Electrical model used by the solver. */
export type Electrical =
  | { kind: 'source'; volts: number; ohms: number }
  | { kind: 'resistor'; ohms: number }
  | { kind: 'led'; vf: number; maxMa: number; color: number }
  | { kind: 'capacitor'; polar: boolean }
  | { kind: 'switch' }
  | { kind: 'buzzer'; ohms: number; minV: number; maxV: number }
  | { kind: 'mcu'; ohms: number; minV: number; maxV: number }
  | { kind: 'jumper' }

export interface ComponentDef {
  id: ComponentId
  family: Family
  /** Full name, e.g. "Blue LED". */
  name: string
  /** Short variant label for chips, e.g. "Blue" or "220Ω". */
  variant: string
  /** Silkscreen-style code for bins, e.g. "R220". */
  short: string
  e: Electrical
  /** Pin 0 is always at (0,0). */
  pins: PinDef[]
  /**
   * Extra cells the body covers beyond its pins (rotation 0, relative to pin 0).
   * Parts may not overlap; copper may run underneath.
   */
  body?: { x0: number; y0: number; x1: number; y1: number }
  /** Only the pin cells are occupied (jumper wires hop over copper). */
  pinsOnly?: boolean
  unitCost: number
  /** Shop upgrade that licenses this part, if not available from the start. */
  license?: string
  /** CSS colour for HUD icons. */
  swatch: string
  description: string
}

const TWO_PIN = (a = '', b = ''): PinDef[] => [
  { dx: 0, dy: 0, name: a },
  { dx: 1, dy: 0, name: b },
]
const POLAR = (a: string, b: string): PinDef[] => [
  { dx: 0, dy: 0, name: a, plus: true },
  { dx: 1, dy: 0, name: b, minus: true },
]

function resistor(id: ComponentId, ohms: number, label: string, license?: string): ComponentDef {
  return {
    id,
    family: 'resistor',
    name: `${label} resistor`,
    variant: label,
    short: `R${label.replace('Ω', '')}`,
    e: { kind: 'resistor', ohms },
    pins: TWO_PIN(),
    unitCost: 0.4,
    license,
    swatch: '#e6d2a8',
    description: `${label}. Current through it = volts across it ÷ ${ohms}.`,
  }
}

function led(
  id: ComponentId,
  label: string,
  vf: number,
  color: number,
  swatch: string,
  cost: number,
  license?: string,
): ComponentDef {
  return {
    id,
    family: 'led',
    name: `${label} LED`,
    variant: label,
    short: label.slice(0, 3).toUpperCase(),
    e: { kind: 'led', vf, maxMa: 30, color },
    pins: POLAR('A', 'K'),
    unitCost: cost,
    license,
    swatch,
    description: `Drops ~${vf.toFixed(1)}V. Lights from ~2mA, burns out above 30mA. Anode (A, red ring) towards +.`,
  }
}

export const COMPONENT_CATALOG: Record<ComponentId, ComponentDef> = {
  bat_coin: {
    id: 'bat_coin',
    family: 'battery',
    name: 'Coin cell (3V)',
    variant: '3V coin',
    short: '3V',
    e: { kind: 'source', volts: 3, ohms: 10 },
    pins: POLAR('+', '−'),
    body: { x0: 0, y0: -1, x1: 1, y1: 0 },
    unitCost: 2.5,
    swatch: '#d7dde4',
    description: 'CR2032 in a holder: 3V, weak (≈10Ω inside). + pin has the red ring.',
  },
  bat_aaa3: {
    id: 'bat_aaa3',
    family: 'battery',
    name: '3×AAA pack (4.5V)',
    variant: '4.5V pack',
    short: '4.5V',
    e: { kind: 'source', volts: 4.5, ohms: 0.5 },
    pins: [
      { dx: 0, dy: 0, name: '+', plus: true },
      { dx: 2, dy: 0, name: '−', minus: true },
    ],
    body: { x0: 0, y0: -3, x1: 2, y1: -1 },
    unitCost: 4.5,
    license: 'lic_aaa',
    swatch: '#5aa0e6',
    description: 'Three AAAs in a holder: 4.5V. Enough for blue and white LEDs.',
  },
  bat_9v: {
    id: 'bat_9v',
    family: 'battery',
    name: '9V battery',
    variant: '9V',
    short: '9V',
    e: { kind: 'source', volts: 9, ohms: 1.5 },
    pins: POLAR('+', '−'),
    body: { x0: 0, y0: -3, x1: 1, y1: -1 },
    unitCost: 5,
    license: 'lic_9v',
    swatch: '#f0b429',
    description: '9V with a snap clip. Plenty of push: LEDs in series, but fries an MCU.',
  },
  res_47: resistor('res_47', 47, '47Ω', 'lic_resistor_kit'),
  res_100: resistor('res_100', 100, '100Ω'),
  res_220: resistor('res_220', 220, '220Ω'),
  res_470: resistor('res_470', 470, '470Ω'),
  res_1k: resistor('res_1k', 1000, '1kΩ'),
  res_2k2: resistor('res_2k2', 2200, '2.2kΩ', 'lic_resistor_kit'),
  led_red: led('led_red', 'Red', 1.8, 0xff3b2f, '#ff4d4d', 0.5),
  led_green: led('led_green', 'Green', 2.1, 0x35e06a, '#3ccf6e', 0.5),
  led_yellow: led('led_yellow', 'Yellow', 2.0, 0xffc21a, '#ffc21a', 0.5, 'lic_led_colors'),
  led_blue: led('led_blue', 'Blue', 2.9, 0x2f7bff, '#3d7bff', 0.9, 'lic_led_colors'),
  led_white: led('led_white', 'White', 3.0, 0xf2f6ff, '#f2f6ff', 0.9, 'lic_led_colors'),
  cap_cer: {
    id: 'cap_cer',
    family: 'capacitor',
    name: 'Ceramic cap 0.1µF',
    variant: '0.1µF',
    short: '104',
    e: { kind: 'capacitor', polar: false },
    pins: TWO_PIN(),
    unitCost: 0.3,
    license: 'lic_capacitor',
    swatch: '#e2a03f',
    description: 'Tiny decoupling cap, either way round. Put it right across an MCU’s V and G.',
  },
  cap_elec: {
    id: 'cap_elec',
    family: 'capacitor',
    name: 'Electrolytic 100µF',
    variant: '100µF',
    short: '100µ',
    e: { kind: 'capacitor', polar: true },
    pins: POLAR('+', '−'),
    unitCost: 0.8,
    license: 'lic_capacitor',
    swatch: '#3d7ea6',
    description: 'Bulk cap across the battery to smooth the rail. Polar: reversed, it pops.',
  },
  switch: {
    id: 'switch',
    family: 'switch',
    name: 'Tact switch',
    variant: 'Button',
    short: 'SW',
    e: { kind: 'switch' },
    pins: TWO_PIN(),
    unitCost: 1,
    license: 'lic_switch',
    swatch: '#d64033',
    description: 'Push button. Tested pressed and released — never let it bridge + to −.',
  },
  buzzer: {
    id: 'buzzer',
    family: 'buzzer',
    name: 'Active buzzer',
    variant: 'Buzzer',
    short: 'BZ',
    e: { kind: 'buzzer', ohms: 220, minV: 2.5, maxV: 6.5 },
    pins: POLAR('+', '−'),
    unitCost: 2,
    license: 'lic_buzzer',
    swatch: '#1f2430',
    description: 'Beeps with 2.5–6.5V across it (it acts like ~220Ω). + pin towards +.',
  },
  mcu: {
    id: 'mcu',
    family: 'mcu',
    name: 'Tiny MCU',
    variant: 'MCU',
    short: 'MCU',
    e: { kind: 'mcu', ohms: 600, minV: 2.4, maxV: 5.5 },
    pins: [
      { dx: 0, dy: 0, name: 'V', plus: true },
      { dx: 1, dy: 0, name: 'G', minus: true },
      { dx: 0, dy: 1, name: '0' },
      { dx: 1, dy: 1, name: '1' },
    ],
    unitCost: 5,
    license: 'lic_mcu',
    swatch: '#5b3fa8',
    description: 'Runs on 2.4–5.5V (V to +, G to −). Pins 0 and 1 blink: wire LEDs from them to G.',
  },
  jumper: {
    id: 'jumper',
    family: 'jumper',
    name: 'Jumper wire',
    variant: 'Jumper',
    short: 'J',
    e: { kind: 'jumper' },
    pins: [
      { dx: 0, dy: 0, name: '' },
      { dx: 2, dy: 0, name: '' },
    ],
    pinsOnly: true,
    unitCost: 0.1,
    swatch: '#c9cfd6',
    description: 'Hops over the pad between its ends, so two routes can cross.',
  },
}

export const ALL_COMPONENTS = Object.keys(COMPONENT_CATALOG) as ComponentId[]

export const FAMILY_ORDER: Family[] = [
  'battery',
  'resistor',
  'led',
  'jumper',
  'capacitor',
  'switch',
  'buzzer',
  'mcu',
]

export const FAMILY_LABEL: Record<Family, string> = {
  battery: 'Battery',
  resistor: 'Resistor',
  led: 'LED',
  capacitor: 'Capacitor',
  switch: 'Switch',
  buzzer: 'Buzzer',
  mcu: 'MCU',
  jumper: 'Jumper',
}

export function familyOf(id: ComponentId): Family {
  return COMPONENT_CATALOG[id].family
}

export function partsInFamily(f: Family): ComponentId[] {
  return ALL_COMPONENTS.filter((id) => COMPONENT_CATALOG[id].family === f)
}

export const DEFAULT_UNLOCKED: ComponentId[] = ALL_COMPONENTS.filter(
  (id) => !COMPONENT_CATALOG[id].license,
)

/** Old (v2) part ids → new ids, for save migration. */
export const LEGACY_PART: Record<string, ComponentId> = {
  battery: 'bat_coin',
  resistor: 'res_220',
  led: 'led_red',
  capacitor: 'cap_elec',
  switch: 'switch',
  buzzer: 'buzzer',
  microcontroller: 'mcu',
}

export function isOutput(id: ComponentId): boolean {
  const k = COMPONENT_CATALOG[id].e.kind
  return k === 'led' || k === 'buzzer' || k === 'mcu'
}

/** Rotate a pin offset by `rot` quarter turns (clockwise when viewed from above). */
export function rotateOffset(
  dx: number,
  dy: number,
  rot: number,
): { dx: number; dy: number } {
  switch (((rot % 4) + 4) % 4) {
    case 1:
      return { dx: -dy, dy: dx }
    case 2:
      return { dx: -dx, dy: -dy }
    case 3:
      return { dx: dy, dy: -dx }
    default:
      return { dx, dy }
  }
}
