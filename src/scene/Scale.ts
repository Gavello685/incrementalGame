/**
 * Shared real-world-ish meters for the workshop.
 *
 * Desk / room are true-ish. The protoboard uses a readable exaggeration of
 * 0.1" pitch (2.54mm → 12.5mm) so an 8×6 board stays ~10×8 cm on the desk —
 * a handheld test board, not a tabletop slab.
 */

export const DESK_HEIGHT = 0.74
export const DESK_WIDTH = 1.35
export const DESK_DEPTH = 0.72

/**
 * Pad pitch (m). Real THT is 2.54mm.
 * 16mm pitch keeps an 8×6 board ~12×10 cm — a handheld protoboard on the desk.
 */
export const CELL = 0.016

/** Standard FR4 thickness ≈ 1.6mm */
export const BOARD_THICK = 0.0016

/** Visual annular pad (slightly proud of the mask) */
export const PAD_RADIUS = 0.0028
export const PAD_HOLE = 0.0008
export const PAD_HEIGHT = 0.0002

/** Invisible pick helper — larger than the copper for mouse aim */
export const PAD_HIT_RADIUS = 0.0065

/** Copper trace ribbon — thin, flush, not a beam */
export const TRACE_WIDTH = 0.001
export const TRACE_HEIGHT = 0.00025

/** Board outline margin beyond the pad grid */
export const BOARD_MARGIN = 0.01
