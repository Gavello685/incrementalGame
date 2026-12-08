export type ComponentId =
  | 'battery'
  | 'resistor'
  | 'led'
  | 'capacitor'
  | 'switch'
  | 'buzzer'
  | 'microcontroller'

/**
 * How a part behaves in the circuit simulation.
 * - source:    battery; drives current from pin 0 (+) to pin 1 (−) through the board
 * - resistor:  non-polar, current limiting
 * - diode:     LED; conducts anode (pin 0) → cathode (pin 1) only, needs a series resistor
 * - load:      polar load with its own driver (buzzer); conducts pin 0 → pin 1
 * - switch:    non-polar, zero resistance (assumed pressed when testing)
 * - capacitor: polar, blocks DC; useful across the supply rail
 * - mcu:       VCC (pin 0) → GND (pin 1) load; IO pins (2, 3) drive outputs once powered
 */
export type ElectricalKind =
  | 'source'
  | 'resistor'
  | 'diode'
  | 'load'
  | 'switch'
  | 'capacitor'
  | 'mcu'

export interface PinDef {
  /** Offset from pin 0 in grid cells, at rotation 0. */
  dx: number
  dy: number
  name: string
}

export interface ComponentDef {
  id: ComponentId
  name: string
  short: string
  kind: ElectricalKind
  /** Pin 0 is always at (0,0). */
  pins: PinDef[]
  /** Unit cost charged when a board using it ships. */
  unitCost: number
  /** Shop upgrade that licenses this part, if not available from the start. */
  license?: string
  /** Swatch colour used in the HUD. */
  swatch: string
  description: string
  /** True for parts a customer expects to "do something" (must work on ship). */
  isOutput: boolean
}

export const COMPONENT_CATALOG: Record<ComponentId, ComponentDef> = {
  battery: {
    id: 'battery',
    name: 'Coin Cell',
    short: 'BAT',
    kind: 'source',
    pins: [
      { dx: 0, dy: 0, name: '+' },
      { dx: 1, dy: 0, name: '−' },
    ],
    unitCost: 3,
    swatch: '#d7dde4',
    description: '3V CR2032 in a holder. Current leaves + and must return to −.',
    isOutput: false,
  },
  resistor: {
    id: 'resistor',
    name: 'Resistor',
    short: 'R',
    kind: 'resistor',
    pins: [
      { dx: 0, dy: 0, name: '' },
      { dx: 1, dy: 0, name: '' },
    ],
    unitCost: 0.5,
    swatch: '#e6d2a8',
    description: 'Limits current. Every LED needs one in series or it burns out.',
    isOutput: false,
  },
  led: {
    id: 'led',
    name: 'LED',
    short: 'LED',
    kind: 'diode',
    pins: [
      { dx: 0, dy: 0, name: 'A' },
      { dx: 1, dy: 0, name: 'K' },
    ],
    unitCost: 0.75,
    swatch: '#ff4d4d',
    description: 'Lights when current flows anode (A) → cathode (K). Polarity matters.',
    isOutput: true,
  },
  capacitor: {
    id: 'capacitor',
    name: 'Capacitor',
    short: 'C',
    kind: 'capacitor',
    pins: [
      { dx: 0, dy: 0, name: '+' },
      { dx: 1, dy: 0, name: '−' },
    ],
    unitCost: 1,
    license: 'lic_capacitor',
    swatch: '#3d7ea6',
    description: 'Blocks DC. Put it across the battery (+ to +, − to −) to smooth the rail.',
    isOutput: false,
  },
  switch: {
    id: 'switch',
    name: 'Tact Switch',
    short: 'SW',
    kind: 'switch',
    pins: [
      { dx: 0, dy: 0, name: '' },
      { dx: 1, dy: 0, name: '' },
    ],
    unitCost: 1.25,
    license: 'lic_switch',
    swatch: '#2c3340',
    description: 'Push button. Tested as pressed — never let it bridge + straight to −.',
    isOutput: false,
  },
  buzzer: {
    id: 'buzzer',
    name: 'Piezo Buzzer',
    short: 'BZ',
    kind: 'load',
    pins: [
      { dx: 0, dy: 0, name: '+' },
      { dx: 1, dy: 0, name: '−' },
    ],
    unitCost: 2.5,
    license: 'lic_buzzer',
    swatch: '#1f2430',
    description: 'Active buzzer with its own driver: no resistor needed, but polarity matters.',
    isOutput: true,
  },
  microcontroller: {
    id: 'microcontroller',
    name: 'Tiny MCU',
    short: 'MCU',
    kind: 'mcu',
    pins: [
      { dx: 0, dy: 0, name: 'V' },
      { dx: 1, dy: 0, name: 'G' },
      { dx: 0, dy: 1, name: '0' },
      { dx: 1, dy: 1, name: '1' },
    ],
    unitCost: 6,
    license: 'lic_mcu',
    swatch: '#5b3fa8',
    description: 'Needs V on + and G on −. Once running, pins 0 and 1 can drive LEDs to G.',
    isOutput: true,
  },
}

export const ALL_COMPONENTS: ComponentId[] = Object.keys(
  COMPONENT_CATALOG,
) as ComponentId[]

export const DEFAULT_UNLOCKED: ComponentId[] = ALL_COMPONENTS.filter(
  (id) => !COMPONENT_CATALOG[id].license,
)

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
