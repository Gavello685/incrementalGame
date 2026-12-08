/**
 * Shared real-world-ish meters for the workshop.
 *
 * The room and desk are true scale. The protoboard pitch is exaggerated
 * (real THT is 2.54mm; we use 16mm) so an 8×6 board is ~14×11cm and parts
 * are modelled ~1.5× real size so they read clearly when the camera leans in.
 */

export const DESK_HEIGHT = 0.74
export const DESK_WIDTH = 1.35
export const DESK_DEPTH = 0.72

/** Pad pitch (m). */
export const CELL = 0.016

/** FR4 thickness. */
export const BOARD_THICK = 0.0016

/** Annular copper pad. */
export const PAD_RADIUS = 0.003
export const PAD_HOLE = 0.0009
export const PAD_HEIGHT = 0.00025

/** Copper trace ribbon. */
export const TRACE_WIDTH = 0.0018
export const TRACE_HEIGHT = 0.0003

/** Board outline margin beyond the pad grid. */
export const BOARD_MARGIN = 0.011
