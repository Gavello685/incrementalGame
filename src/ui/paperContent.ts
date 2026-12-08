import { COMPONENT_CATALOG, type ComponentId } from '../game/Components.ts'
import {
  CREDIT_LIMIT,
  formatMoney,
  level,
  onOrder,
  packPrice,
  packSize,
  stockOf,
  UPGRADES,
  upgradeState,
  type GameProgress,
  type UpgradeCategory,
} from '../game/Economy.ts'
import { bomEntries, describeOutput, sizeLocked, type ActiveOrder, type OrderValidation } from '../game/Orders.ts'
import { lineStats, STAGE_LABEL, type Blueprint, type ProductionState } from '../game/Production.ts'
import {
  ACCENT,
  GREEN_INK,
  HAND,
  INK,
  INK_SOFT,
  paperGround,
  RED_INK,
  roundRect,
  SANS,
  SERIF,
  stampButton,
  text,
  tickBox,
  TYPE,
  wrap,
  type Painter,
} from '../scene/Paper.ts'

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n)

// ── Order note ────────────────────────────────────────────────

export interface NoteState {
  order: ActiveOrder
  active: boolean
  validation: OrderValidation | null
  /** Live tally when this is the job on the mat. */
  tally: { parts: number; blank: number; copper: number; profit: number; stars: 1 | 2 | 3; list: number; par: number } | null
  board: { w: number; h: number }
  passArmed: boolean
  hint: boolean
  bestStars: number | null
  carrying: boolean
}

export function noteKey(s: NoteState): string {
  return JSON.stringify([
    s.order.instanceId,
    s.active,
    s.validation?.checks.map((c) => [c.ok, c.label]),
    s.tally,
    s.board,
    s.passArmed,
    s.hint,
    s.bestStars,
    s.carrying,
  ])
}

export function paintNote(s: NoteState): Painter {
  return (ctx, p) => {
    const { w, h } = p
    const t = s.order.spec
    paperGround(ctx, w, h, '#fbf6ea', 34)
    // Red margin line like a pad.
    ctx.fillStyle = 'rgba(220,90,70,0.35)'
    ctx.fillRect(44, 0, 2, h)
    const L = 60
    const R = w - 26

    text(ctx, `WORK ORDER  ${s.order.instanceId.replace('ord-', '№ ')}`, L, 40, `bold 19px ${TYPE}`, INK_SOFT)
    text(ctx, formatMoney(t.price), R, 44, `bold 34px ${SERIF}`, GREEN_INK, 'right')
    let y = 92
    const title = t.title
    let size = 40
    ctx.font = `bold ${size}px ${SERIF}`
    while (size > 24 && ctx.measureText(title).width > R - L) ctx.font = `bold ${(size -= 2)}px ${SERIF}`
    text(ctx, title, L, y, ctx.font)
    y += 30
    text(ctx, `for ${t.customer} · +${t.rep} rep${s.bestStars ? ` · best ${stars(s.bestStars)}` : ''}`, L, y, `18px ${SANS}`, INK_SOFT)
    y += 34
    y = wrap(ctx, t.blurb, L, y, R - L, 28, `22px ${HAND}`)
    y += 6

    // Parts list
    text(ctx, 'PARTS', L, y, `bold 16px ${TYPE}`, INK_SOFT)
    y += 24
    for (const [id, n] of bomEntries(t)) {
      text(ctx, `${n} × ${COMPONENT_CATALOG[id].name}`, L + 8, y, `20px ${SANS}`)
      y += 25
    }
    text(ctx, '+ resistors & jumpers of your choosing', L + 8, y, `italic 17px ${SANS}`, INK_SOFT)
    y += 28
    const locked = sizeLocked(t)
    const boardLine = locked
      ? `Board: ${t.board.w}×${t.board.h} panel, supplied`
      : `Board: ${t.board.w}×${t.board.h} suggested — any blank fits${s.active ? ` (on mat: ${s.board.w}×${s.board.h})` : ''}`
    y = wrap(ctx, boardLine, L, y, R - L, 22, `bold 17px ${SANS}`, locked ? INK : INK_SOFT)
    y += 8

    // Requirements
    text(ctx, s.active ? 'CHECKLIST' : 'MUST', L, y, `bold 16px ${TYPE}`, INK_SOFT)
    y += 10
    const items = s.active && s.validation ? s.validation.checks : t.outputs.map((o) => ({ label: describeOutput(o), ok: false }))
    for (const c of items) {
      if (y > h - 210) {
        text(ctx, '…', L + 30, y + 22, `20px ${SANS}`)
        y += 26
        break
      }
      tickBox(ctx, L, y + 6, 18, s.active && c.ok)
      y = wrap(ctx, c.label, L + 30, y + 22, R - L - 30, 21, `17px ${SANS}`, s.active && c.ok ? INK_SOFT : INK)
      y += 2
    }

    if (s.hint && t.hint) {
      y += 4
      y = wrap(ctx, `Hint: ${t.hint}`, L, y + 18, R - L, 22, `18px ${HAND}`, '#7a4a12')
    }

    // Tally / actions along the bottom.
    const by = h - 168
    ctx.strokeStyle = 'rgba(36,52,71,0.35)'
    ctx.setLineDash([6, 6])
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(L, by)
    ctx.lineTo(R, by)
    ctx.stroke()
    ctx.setLineDash([])
    if (s.tally && s.active) {
      const q = s.tally
      text(ctx, `parts ${formatMoney(q.parts)} · blank ${formatMoney(q.blank)} · copper ${formatMoney(q.copper)}`, L, by + 28, `17px ${TYPE}`, INK_SOFT)
      text(ctx, 'Profit', L, by + 62, `bold 22px ${SANS}`)
      text(ctx, formatMoney(q.profit), L + 80, by + 62, `bold 26px ${SERIF}`, q.profit >= 0 ? GREEN_INK : RED_INK)
      text(ctx, stars(q.stars), R, by + 62, `30px ${SERIF}`, ACCENT, 'right')
      text(ctx, `${formatMoney(q.list)} at list vs par ${formatMoney(q.par)}`, R, by + 84, `15px ${SANS}`, INK_SOFT, 'right')
    } else {
      text(ctx, `Par ${formatMoney(s.tally?.par ?? 0)} for ★★★`, L, by + 32, `18px ${SANS}`, INK_SOFT)
    }

    const ready = s.active && !!s.validation?.ok
    const bY = h - 62
    if (s.carrying && s.active) {
      text(ctx, 'Board in hand — take it to the packing table', w / 2, bY + 30, `bold 20px ${SANS}`, GREEN_INK, 'center')
    } else if (ready) {
      stampButton(ctx, p, 'carry', 'READY · take to packing', L, bY, R - L, 46, { color: GREEN_INK, filled: true })
    } else if (!s.active) {
      stampButton(ctx, p, 'activate', 'Work on this job', L, bY, (R - L) * 0.62, 46)
    }
    if (!ready && !s.carrying) {
      const pw = s.active ? 130 : (R - L) * 0.34
      stampButton(ctx, p, 'pass', s.passArmed ? 'Sure?' : 'Pass', R - pw, bY, pw, 46, { color: RED_INK, filled: s.passArmed })
      if (t.hint && s.active) stampButton(ctx, p, 'hint', s.hint ? 'Hide hint' : 'Hint', L, bY, 140, 46, { color: '#7a4a12' })
    }

    if (s.active) {
      // A paperclip marks the job on the mat.
      ctx.save()
      ctx.strokeStyle = '#8a96a3'
      ctx.lineWidth = 6
      ctx.lineCap = 'round'
      roundRect(ctx, w - 120, -30, 36, 110, 18)
      ctx.stroke()
      roundRect(ctx, w - 112, -10, 20, 70, 10)
      ctx.stroke()
      ctx.restore()
    }
  }
}

// ── Supplier catalogue ────────────────────────────────────────

export type CatalogueTab = 'parts' | 'licences' | 'workshop' | 'line'

const TABS: Array<[CatalogueTab, string]> = [
  ['parts', 'Restock'],
  ['licences', 'New parts'],
  ['workshop', 'Workshop'],
  ['line', 'Assembly'],
]

export function catalogueKey(tab: CatalogueTab, progress: GameProgress, unlocked: ComponentId[], now: number): string {
  return JSON.stringify([tab, progress.cash, progress.reputation, progress.levels, progress.stock, progress.deliveries.map((d) => [d.part, d.qty, Math.ceil((d.eta - now) / 1000)]), unlocked])
}

export function paintCatalogue(tab: CatalogueTab, progress: GameProgress, unlocked: ComponentId[], now: number): Painter {
  return (ctx, p) => {
    const { w, h } = p
    paperGround(ctx, w, h, '#fffaf0')
    ctx.fillStyle = '#243447'
    ctx.fillRect(0, 0, w, 120)
    text(ctx, 'Sparks & Sons', 40, 58, `bold 44px ${SERIF}`, '#ffb347')
    text(ctx, 'ELECTRONIC SUPPLY · PARTS BY RETURN POST', 42, 94, `bold 17px ${SANS}`, '#e9e2d6')
    text(ctx, formatMoney(progress.cash), w - 36, 58, `bold 34px ${SERIF}`, progress.cash < 0 ? '#ff8a7a' : '#bfe6c8', 'right')
    text(ctx, progress.cash < 0 ? 'on the tab' : 'in the till', w - 36, 90, `16px ${SANS}`, '#e9e2d6', 'right')

    // Tabs
    const tw = (w - 60) / TABS.length
    TABS.forEach(([id, label], i) => {
      const x = 30 + i * tw
      const on = id === tab
      ctx.fillStyle = on ? '#fffaf0' : p.hover === `tab:${id}` ? '#efe4cf' : '#e4d6bb'
      roundRect(ctx, x + 3, 132, tw - 6, 52, 10)
      ctx.fill()
      text(ctx, label, x + tw / 2, 166, `bold 22px ${SANS}`, on ? INK : INK_SOFT, 'center')
      if (!on) p.spot(`tab:${id}`, x, 132, tw, 52)
    })
    ctx.fillStyle = INK
    ctx.fillRect(30, 184, w - 60, 3)

    let y = 222
    const L = 40
    const R = w - 40
    if (tab === 'parts') {
      wrap(ctx, `Packs arrive in a few seconds and go straight into the bins. The supplier runs a tab down to −${formatMoney(CREDIT_LIMIT)}.`, L, y, R - L, 24, `19px ${SANS}`, INK_SOFT)
      y += 62
      for (const id of unlocked) {
        const def = COMPONENT_CATALOG[id]
        const stock = stockOf(progress, id)
        const due = onOrder(progress, id)
        ctx.fillStyle = def.swatch
        ctx.beginPath()
        ctx.arc(L + 10, y - 7, 10, 0, Math.PI * 2)
        ctx.fill()
        text(ctx, def.name, L + 30, y, `bold 21px ${SANS}`)
        const eta = progress.deliveries.filter((d) => d.part === id).reduce((m, d) => Math.max(m, d.eta), 0)
        const stockTxt = `${stock} in bin${due ? ` · ${due} arriving in ${Math.max(1, Math.ceil((eta - now) / 1000))}s` : ''}`
        text(ctx, stockTxt, L + 30, y + 22, `17px ${SANS}`, stock === 0 ? RED_INK : INK_SOFT)
        const price = packPrice(progress, id)
        text(ctx, `${packSize(id)} for ${formatMoney(price)}`, R - 150, y + 8, `19px ${TYPE}`, INK, 'right')
        const canAfford = progress.cash - price >= -CREDIT_LIMIT
        stampButton(ctx, p, `buy:${id}`, 'Order', R - 130, y - 24, 130, 40, { disabled: !canAfford })
        y += 52
        if (y > h - 60) break
      }
      return
    }

    const cat: UpgradeCategory = tab === 'licences' ? 'parts' : tab === 'workshop' ? 'workshop' : 'production'
    const intro =
      tab === 'licences'
        ? 'A licence brings a new bin to the bench, with the first pack free.'
        : tab === 'workshop'
          ? 'Fittings for the shop itself.'
          : 'Machines for the assembly line by the window. It builds copies of boards you have shipped.'
    y = wrap(ctx, intro, L, y, R - L, 24, `19px ${SANS}`, INK_SOFT) + 10
    for (const u of UPGRADES.filter((x) => x.category === cat)) {
      const lvl = level(progress, u.id)
      const st = upgradeState(progress, u)
      const nameW = text(ctx, u.name, L, y, `bold 23px ${SANS}`, st.kind === 'locked' ? INK_SOFT : INK)
      if (u.maxLevel > 1) {
        for (let i = 0; i < u.maxLevel; i++) {
          ctx.fillStyle = i < lvl ? ACCENT : 'rgba(36,52,71,0.18)'
          ctx.beginPath()
          ctx.arc(L + nameW + 18 + i * 16, y - 8, 5, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      const desc = u.describe(Math.min(lvl + 1, u.maxLevel))
      const after = wrap(ctx, desc, L, y + 26, R - L - 190, 22, `18px ${SANS}`, INK_SOFT)
      if (st.kind === 'maxed') {
        text(ctx, u.maxLevel > 1 ? 'MAXED' : 'OWNED', R, y + 10, `bold 20px ${TYPE}`, GREEN_INK, 'right')
      } else if (st.kind === 'locked') {
        text(ctx, st.reason, R, y + 10, `italic 17px ${SANS}`, INK_SOFT, 'right')
      } else {
        stampButton(ctx, p, `up:${u.id}`, formatMoney(st.cost), R - 160, y - 18, 160, 44, { disabled: !st.affordable })
      }
      y = Math.max(after, y + 50) + 14
      if (y > h - 40) break
    }
  }
}

// ── Business registration ─────────────────────────────────────

export function paintRegistration(name: string, draft: string, editing: boolean, caret: boolean): Painter {
  return (ctx, p) => {
    const { w, h } = p
    paperGround(ctx, w, h, '#f7f1df')
    ctx.strokeStyle = '#8a6d3b'
    ctx.lineWidth = 6
    ctx.strokeRect(18, 18, w - 36, h - 36)
    ctx.lineWidth = 2
    ctx.strokeRect(30, 30, w - 60, h - 60)
    text(ctx, 'CERTIFICATE OF', w / 2, 96, `bold 26px ${SERIF}`, '#8a6d3b', 'center')
    text(ctx, 'Business Registration', w / 2, 140, `bold 38px ${SERIF}`, INK, 'center')
    wrap(ctx, 'This certifies that the electronics workshop at this address trades under the name', 60, 200, w - 120, 28, `21px ${SERIF}`, INK_SOFT)

    const shown = editing ? draft : name
    const fieldY = 330
    ctx.strokeStyle = INK
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(60, fieldY + 12)
    ctx.lineTo(w - 60, fieldY + 12)
    ctx.stroke()
    let size = 44
    ctx.font = `${size}px ${HAND}`
    while (size > 20 && ctx.measureText(shown || ' ').width > w - 140) ctx.font = `${(size -= 2)}px ${HAND}`
    const tw = text(ctx, shown, w / 2, fieldY, ctx.font, '#1d3a8a', 'center')
    if (editing && caret) {
      ctx.fillStyle = '#1d3a8a'
      ctx.fillRect(w / 2 + tw / 2 + 3, fieldY - size * 0.8, 3, size * 0.9)
    }
    if (editing && !draft) text(ctx, 'type a name…', w / 2, fieldY, `italic 24px ${SERIF}`, 'rgba(36,52,71,0.35)', 'center')
    p.spot('field', 60, fieldY - 60, w - 120, 80)

    wrap(ctx, 'and is entitled to print it on every circuit board and parcel it sends out into the world.', 60, 400, w - 120, 28, `21px ${SERIF}`, INK_SOFT)

    if (editing) {
      stampButton(ctx, p, 'sign', 'Sign & register', w / 2 - 150, h - 150, 300, 56, { color: '#8a2b1d', disabled: draft.trim().length < 2 })
      text(ctx, 'Type the name, then Enter', w / 2, h - 66, `17px ${SANS}`, INK_SOFT, 'center')
    } else {
      // Signed: a wax seal and a scribble.
      ctx.save()
      ctx.fillStyle = '#a3271c'
      ctx.beginPath()
      ctx.arc(w - 140, h - 130, 52, 0, Math.PI * 2)
      ctx.fill()
      text(ctx, 'REG', w - 140, h - 122, `bold 26px ${SERIF}`, '#f2c9a0', 'center')
      ctx.strokeStyle = '#1d3a8a'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(70, h - 110)
      for (let i = 0; i < 9; i++) ctx.quadraticCurveTo(90 + i * 22, h - 150 + (i % 2) * 60, 100 + i * 22, h - 115)
      ctx.stroke()
      ctx.restore()
      stampButton(ctx, p, 'rename', 'Rename', 60, h - 84, 150, 40, { color: INK_SOFT })
    }
  }
}

// ── Bench notes (how to play) ─────────────────────────────────

export type ManualPage = 'bench' | 'circuits' | 'business'

const MANUAL: Record<ManualPage, string[]> = {
  bench: [
    'Grab a part from its bin and drop it on the board. Click a bin to carry one, click a pad to set it down.',
    'R or the mouse wheel turns the part in hand. Right-click or click a bin to put it back.',
    'Drag from pad to pad to lay copper; drag back to take it up.',
    'Pick up the craft knife to cut copper or pull parts off. Click it again to set it down.',
    'Click a stack of blanks to swap to that size of board.',
    'Each part shows its numbers: current, volts, brightness. Hover for the full story.',
    'When the checklist is all ticks, pick up the board (Space, or click its edge) and carry it to the packing table by the window.',
  ],
  circuits: [
    'Current leaves the battery + (red ring), runs through your parts and must get back to −.',
    'LED current ≈ (battery V − LED V) ÷ ohms. Red ~1.8V, green ~2.1V, blue/white ~3V. Over 30 mA burns it.',
    'Bands read the value: brown-black-brown 100Ω, red-red-brown 220Ω, brown-black-red 1kΩ.',
    'Coin cells have ~10Ω inside: they sag under load.',
    'Caps block DC. A filter cap sits right across the supply, electrolytics the right way round.',
    'A running MCU (V to +, G to −, 2.4–5.5V) blinks pins 0 and 1.',
    'Jumpers hop over the pad between their ends so copper can cross.',
  ],
  business: [
    'Parts come out of your bins: order more from the Sparks & Sons catalogue.',
    'Blanks and copper are paid when the board ships. Smaller blanks cost less.',
    'Beat par (parts + copper + blank at list) for ★★★ and extra reputation.',
    'Every shipped design becomes a blueprint. The assembly line copies the cheapest — a small blank and few parts earn the most.',
    'Reputation unlocks new licences and machines in the catalogue.',
  ],
}

export function paintManual(page: ManualPage): Painter {
  return (ctx, p) => {
    const { w, h } = p
    paperGround(ctx, w, h, '#fff3a8', 30)
    text(ctx, 'Bench notes', 34, 52, `bold 36px ${HAND}`, '#1d3a8a')
    const tabs: Array<[ManualPage, string]> = [['bench', 'Bench'], ['circuits', 'Circuits'], ['business', 'Business']]
    const tw = (w - 60) / 3
    tabs.forEach(([id, label], i) => {
      const x = 30 + i * tw
      const on = id === page
      text(ctx, label, x + tw / 2, 100, `${on ? 'bold ' : ''}22px ${SANS}`, on ? INK : INK_SOFT, 'center')
      if (on) ctx.fillRect(x + 20, 106, tw - 40, 3)
      else p.spot(`page:${id}`, x, 74, tw, 40)
    })
    let y = 150
    for (const line of MANUAL[page]) {
      text(ctx, '•', 34, y, `20px ${HAND}`, '#1d3a8a')
      y = wrap(ctx, line, 56, y, w - 86, 25, `19px ${HAND}`, '#1d2a4a') + 10
      if (y > h - 20) break
    }
  }
}

// ── Assembly line clipboard ───────────────────────────────────

export function clipboardKey(progress: GameProgress, prod: ProductionState, blueprints: Record<string, Blueprint>): string {
  return JSON.stringify([level(progress, 'production_line'), progress.levels, prod.selected, prod.running, prod.status, Math.floor(prod.earned), Object.values(blueprints).map((b) => [b.key, b.listBom, b.stars])])
}

export function paintClipboard(progress: GameProgress, prod: ProductionState, blueprints: Record<string, Blueprint>): Painter {
  return (ctx, p) => {
    const { w, h } = p
    paperGround(ctx, w, h, '#fbf8f0', 0)
    text(ctx, 'ASSEMBLY LINE', 36, 56, `bold 30px ${TYPE}`)
    const owned = level(progress, 'production_line') > 0
    if (!owned) {
      wrap(ctx, 'No line yet. Buy the Assembly Line from the Sparks & Sons catalogue (Assembly tab) and it will build copies of boards you have shipped.', 36, 110, w - 72, 28, `21px ${SANS}`, INK_SOFT)
      return
    }
    text(ctx, prod.status, 36, 96, `bold 22px ${SANS}`, prod.status === 'Running' ? GREEN_INK : RED_INK)
    text(ctx, `earned ${formatMoney(prod.earned)}`, w - 36, 96, `18px ${SANS}`, INK_SOFT, 'right')
    if (prod.selected) stampButton(ctx, p, 'toggle', prod.running ? 'Pause line' : 'Run line', w - 216, 118, 180, 46)
    let y = 200
    text(ctx, 'BLUEPRINTS', 36, y, `bold 17px ${TYPE}`, INK_SOFT)
    y += 16
    const list = Object.values(blueprints)
    if (!list.length) {
      wrap(ctx, 'Ship a board by hand first — every shipped design lands here.', 36, y + 30, w - 72, 26, `20px ${SANS}`, INK_SOFT)
      return
    }
    for (const bp of list) {
      const s = lineStats(progress, bp)
      const sel = prod.selected === bp.key
      if (sel) {
        ctx.fillStyle = 'rgba(232,116,59,0.12)'
        ctx.fillRect(24, y + 4, w - 48, 92)
      }
      text(ctx, bp.title, 36, y + 34, `bold 22px ${SANS}`)
      text(ctx, stars(bp.stars), w - 36, y + 34, `22px ${SERIF}`, ACCENT, 'right')
      text(ctx, `cost ${formatMoney(s.unitCost)} · sells ${formatMoney(s.sale)} · ${formatMoney(s.profitPerMinute)}/min`, 36, y + 60, `17px ${SANS}`, s.profitPerMinute >= 0 ? INK_SOFT : RED_INK)
      text(ctx, `slowest: ${STAGE_LABEL[s.bottleneck]}`, 36, y + 84, `16px ${SANS}`, INK_SOFT)
      if (sel) text(ctx, 'ON THE LINE', w - 36, y + 80, `bold 17px ${TYPE}`, GREEN_INK, 'right')
      else stampButton(ctx, p, `produce:${bp.key}`, 'Build these', w - 186, y + 52, 150, 38)
      y += 100
      if (y > h - 100) break
    }
  }
}
