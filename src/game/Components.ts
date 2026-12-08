export type ComponentId =
  | 'battery'
  | 'resistor'
  | 'led'
  | 'capacitor'
  | 'switch'
  | 'buzzer'
  | 'microcontroller'

export type ComponentTag =
  | 'power'
  | 'load'
  | 'passive'
  | 'control'
  | 'logic'
  | 'output'

export interface ComponentDef {
  id: ComponentId
  name: string
  short: string
  tags: ComponentTag[]
  /** Relative pin offsets on the board grid (cell units). */
  pins: Array<{ dx: number; dy: number; name: string }>
  footprintW: number
  footprintH: number
  baseValue: number
  unlockCost: number
  unlockedByDefault: boolean
  color: number
  description: string
}

export const COMPONENT_CATALOG: Record<ComponentId, ComponentDef> = {
  battery: {
    id: 'battery',
    name: 'Coin Cell',
    short: 'BAT',
    tags: ['power'],
    pins: [
      { dx: 0, dy: 0, name: '+' },
      { dx: 1, dy: 0, name: '-' },
    ],
    footprintW: 2,
    footprintH: 1,
    baseValue: 4,
    unlockCost: 0,
    unlockedByDefault: true,
    color: 0xc4a35a,
    description: 'Provides power to the board.',
  },
  resistor: {
    id: 'resistor',
    name: 'Resistor',
    short: 'R',
    tags: ['passive'],
    pins: [
      { dx: 0, dy: 0, name: 'A' },
      { dx: 1, dy: 0, name: 'B' },
    ],
    footprintW: 2,
    footprintH: 1,
    baseValue: 2,
    unlockCost: 0,
    unlockedByDefault: true,
    color: 0xd4b483,
    description: 'Limits current for LEDs and loads.',
  },
  led: {
    id: 'led',
    name: 'LED',
    short: 'LED',
    tags: ['load', 'output'],
    pins: [
      { dx: 0, dy: 0, name: 'A' },
      { dx: 0, dy: 1, name: 'K' },
    ],
    footprintW: 1,
    footprintH: 2,
    baseValue: 5,
    unlockCost: 0,
    unlockedByDefault: true,
    color: 0xe85d4c,
    description: 'Lights up when powered.',
  },
  capacitor: {
    id: 'capacitor',
    name: 'Capacitor',
    short: 'C',
    tags: ['passive'],
    pins: [
      { dx: 0, dy: 0, name: '+' },
      { dx: 0, dy: 1, name: '-' },
    ],
    footprintW: 1,
    footprintH: 2,
    baseValue: 3,
    unlockCost: 25,
    unlockedByDefault: false,
    color: 0x5b8def,
    description: 'Smooths power; unlocks filter synergies.',
  },
  switch: {
    id: 'switch',
    name: 'Tact Switch',
    short: 'SW',
    tags: ['control'],
    pins: [
      { dx: 0, dy: 0, name: '1' },
      { dx: 1, dy: 0, name: '2' },
    ],
    footprintW: 2,
    footprintH: 1,
    baseValue: 4,
    unlockCost: 40,
    unlockedByDefault: false,
    color: 0x6b7280,
    description: 'Customer-facing control input.',
  },
  buzzer: {
    id: 'buzzer',
    name: 'Piezo Buzzer',
    short: 'BZ',
    tags: ['load', 'output'],
    pins: [
      { dx: 0, dy: 0, name: '+' },
      { dx: 1, dy: 0, name: '-' },
    ],
    footprintW: 2,
    footprintH: 1,
    baseValue: 6,
    unlockCost: 60,
    unlockedByDefault: false,
    color: 0x1f2937,
    description: 'Makes noise when powered.',
  },
  microcontroller: {
    id: 'microcontroller',
    name: 'Tiny MCU',
    short: 'MCU',
    tags: ['logic'],
    pins: [
      { dx: 0, dy: 0, name: 'VCC' },
      { dx: 1, dy: 0, name: 'GND' },
      { dx: 0, dy: 1, name: 'IO0' },
      { dx: 1, dy: 1, name: 'IO1' },
    ],
    footprintW: 2,
    footprintH: 2,
    baseValue: 12,
    unlockCost: 120,
    unlockedByDefault: false,
    color: 0x2d6a4f,
    description: 'Adds smart behavior and premium pricing.',
  },
}

export const DEFAULT_UNLOCKED: ComponentId[] = (
  Object.values(COMPONENT_CATALOG) as ComponentDef[]
)
  .filter((c) => c.unlockedByDefault)
  .map((c) => c.id)

export interface SynergyRule {
  id: string
  name: string
  required: ComponentId[]
  bonus: number
  minReputation?: number
}

export const SYNERGY_RULES: SynergyRule[] = [
  {
    id: 'blinky',
    name: 'Blinky Kit',
    required: ['battery', 'resistor', 'led'],
    bonus: 8,
  },
  {
    id: 'filtered',
    name: 'Clean Power',
    required: ['battery', 'capacitor'],
    bonus: 6,
  },
  {
    id: 'user_input',
    name: 'Interactive',
    required: ['switch', 'led'],
    bonus: 7,
    minReputation: 5,
  },
  {
    id: 'noisy',
    name: 'Beep Board',
    required: ['battery', 'buzzer'],
    bonus: 9,
    minReputation: 10,
  },
  {
    id: 'smart',
    name: 'Smart Device',
    required: ['microcontroller', 'led', 'battery'],
    bonus: 18,
    minReputation: 20,
  },
]
