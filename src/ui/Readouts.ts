import { COMPONENT_CATALOG, type ComponentId } from '../game/Components.ts'
import { fmtMa, type PartReport } from '../game/Circuit.ts'
import { matchesReq, type OrderSpec } from '../game/Orders.ts'

/**
 * Little paper tags pinned above parts on the board: current, voltage and
 * brightness, coloured by how happy the part is. Outputs and the battery
 * always show; resistors show once current flows; the part under the mouse
 * expands with the full diagnosis.
 */

export type Tone = 'good' | 'warn' | 'bad' | 'idle'

export interface ReadoutItem {
  key: string
  /** World-space anchor, projected each frame. */
  anchor: { x: number; y: number; z: number }
  html: string
  tone: Tone
  focus: boolean
}

interface Tag {
  el: HTMLElement
  html: string
  w: number
  h: number
  item: ReadoutItem
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export class Readouts {
  private host: HTMLElement
  private tags = new Map<string, Tag>()
  private visible = true

  constructor(host: HTMLElement) {
    this.host = host
  }

  setVisible(on: boolean): void {
    if (on === this.visible) return
    this.visible = on
    this.host.style.display = on ? '' : 'none'
  }

  setItems(items: ReadoutItem[]): void {
    const want = new Set(items.map((i) => i.key))
    for (const [k, t] of this.tags) {
      if (!want.has(k)) {
        t.el.remove()
        this.tags.delete(k)
      }
    }
    for (const item of items) {
      let t = this.tags.get(item.key)
      if (!t) {
        const el = document.createElement('div')
        el.className = 'tag'
        this.host.appendChild(el)
        t = { el, html: '', w: 0, h: 0, item }
        this.tags.set(item.key, t)
      }
      t.item = item
      const cls = `tag ${item.tone}${item.focus ? ' focus' : ''}`
      if (t.el.className !== cls) t.el.className = cls
      if (t.html !== item.html) {
        t.html = item.html
        t.el.innerHTML = item.html
        t.w = 0
      }
    }
  }

  /** Position tags over their parts, nudging overlapping ones upwards. */
  update(project: (p: { x: number; y: number; z: number }) => { x: number; y: number; behind: boolean }): void {
    if (!this.visible || !this.tags.size) return
    const rect = this.host.getBoundingClientRect()
    const placed: Array<{ x0: number; x1: number; y0: number; y1: number }> = []
    const list = [...this.tags.values()].map((t) => {
      if (!t.w) {
        t.w = t.el.offsetWidth
        t.h = t.el.offsetHeight
      }
      const s = project(t.item.anchor)
      return { t, x: s.x - rect.left, y: s.y - rect.top - 6, behind: s.behind }
    })
    // Focused tag first, then from the bottom of the screen up.
    list.sort((a, b) => Number(b.t.item.focus) - Number(a.t.item.focus) || b.y - a.y)
    for (const e of list) {
      if (e.behind) {
        e.t.el.style.visibility = 'hidden'
        continue
      }
      e.t.el.style.visibility = ''
      const x0 = e.x - e.t.w / 2
      const x1 = e.x + e.t.w / 2
      let bottom = e.y
      for (let guard = 0; guard < 12; guard++) {
        const hit = placed.find((p) => x0 < p.x1 && x1 > p.x0 && bottom - e.t.h < p.y1 && bottom > p.y0)
        if (!hit) break
        bottom = hit.y0 - 3
      }
      placed.push({ x0, x1, y0: bottom - e.t.h, y1: bottom })
      e.t.el.classList.toggle('nudged', bottom < e.y - 4)
      e.t.el.style.transform = `translate(${Math.round(e.x - e.t.w / 2)}px, ${Math.round(bottom - e.t.h)}px)`
    }
  }
}

/** Build the tag for one part, or null when it has nothing worth saying. */
export function readoutFor(
  type: ComponentId,
  r: PartReport | undefined,
  spec: OrderSpec | null,
  focus: boolean,
  shorted: boolean,
): { html: string; tone: Tone } | null {
  const def = COMPONENT_CATALOG[type]
  const e = def.e
  const more = focus && r?.message ? `<small>${esc(r.message)}</small>` : ''
  const v = (x: number) => `${Math.abs(x).toFixed(2)} V`
  if (!r) return null
  switch (e.kind) {
    case 'source': {
      if (shorted) return { html: `<b>SHORT</b> · ${fmtMa(Math.abs(r.current))}${more}`, tone: 'bad' }
      if (!r.live) return { html: `<b>${e.volts.toFixed(1)} V</b> · idle${more}`, tone: 'idle' }
      return { html: `<b>${v(r.volts)}</b> · ${fmtMa(Math.abs(r.current))} out${more}`, tone: 'good' }
    }
    case 'resistor':
      if (!r.live && !focus) return null
      return { html: `<b>${fmtMa(Math.abs(r.current))}</b> · drops ${v(r.volts)}${more}`, tone: r.live ? 'good' : 'idle' }
    case 'led': {
      const ma = Math.abs(r.current)
      const band = spec?.outputs.find((o) => o.band && matchesReq(type, o.match))?.band
      const glow = `#${e.color.toString(16).padStart(6, '0')}`
      const bar = `<span class="bar" style="--glow:${glow}"><i style="width:${Math.round(Math.min(1, r.brightness) * 100)}%"></i></span>${Math.round(r.brightness * 100)}%`
      if (r.overdriven) return { html: `<b>${fmtMa(ma)}</b> · burning out!${more}`, tone: 'bad' }
      if (r.reversed) return { html: `backwards${more}`, tone: 'bad' }
      if (r.working) {
        if (band && (ma < band[0] - 1e-6 || ma > band[1] + 1e-6)) {
          return { html: `<b>${fmtMa(ma)}</b>${bar} · want ${band[0]}–${band[1]}${more}`, tone: 'warn' }
        }
        return { html: `<b>${fmtMa(ma)}</b>${bar}${band ? ' ✓' : ''}${more}`, tone: 'good' }
      }
      if (r.dim) return { html: `<b>${fmtMa(ma)}</b> · too dim${more}`, tone: 'warn' }
      return { html: `off${more}`, tone: 'idle' }
    }
    case 'buzzer':
      if (r.working) return { html: `<b>beep</b> · ${v(r.volts)}${more}`, tone: 'good' }
      return { html: `${r.live ? v(r.volts) : 'silent'}${more}`, tone: r.severity === 'bad' && r.live ? 'bad' : 'idle' }
    case 'mcu':
      if (r.working) return { html: `<b>running</b> · ${v(r.volts)}${more}`, tone: 'good' }
      return { html: `${r.live ? v(r.volts) : 'off'}${more}`, tone: r.overdriven ? 'bad' : 'idle' }
    case 'capacitor':
      if (r.severity === 'bad') return { html: `reversed!${more}`, tone: 'bad' }
      if (r.severity === 'good') return { html: `filtering${more}`, tone: 'good' }
      return focus ? { html: `not across a supply${more}`, tone: 'warn' } : null
    case 'switch':
      if (!r.live && !focus) return null
      return { html: `${r.live ? `pressed · ${fmtMa(Math.abs(r.current))}` : 'open'}${more}`, tone: r.live ? 'good' : 'idle' }
    case 'jumper':
      if (!focus) return null
      return { html: `${r.live ? fmtMa(Math.abs(r.current)) : 'jumper'}${more}`, tone: 'idle' }
  }
}
