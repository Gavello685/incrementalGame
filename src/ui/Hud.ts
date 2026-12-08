import {
  COMPONENT_CATALOG,
  FAMILY_LABEL,
  familyOf,
  type ComponentId,
  type Family,
} from '../game/Components.ts'
import {
  formatMoney,
  level,
  partCost,
  UPGRADES,
  upgradeState,
  type Bom,
  type GameProgress,
  type UpgradeCategory,
} from '../game/Economy.ts'
import {
  bomEntries,
  describeOutput,
  type ActiveOrder,
  type OrderSpec,
  type OrderValidation,
} from '../game/Orders.ts'
import {
  lineStats,
  STAGE_LABEL,
  STAGES,
  type Blueprint,
  type ProductionState,
} from '../game/Production.ts'

export type Tool = 'place' | 'wire' | 'erase'
export type ScreenMode = 'walk' | 'bench'

export interface HudCallbacks {
  onSelectPart: (id: ComponentId) => void
  onSelectFamily: (family: Family) => void
  onTool: (tool: Tool) => void
  onRotate: () => void
  onUndo: () => void
  onClear: () => void
  onShip: () => void
  onSelectOrder: (instanceId: string) => void
  onDeclineOrder: (instanceId: string) => void
  onBuy: (upgradeId: string) => void
  onProduce: (key: string) => void
  onToggleLine: () => void
  onSit: () => void
  onStand: () => void
  onSave: () => void
  onReset: () => void
}

export interface QuoteView {
  bom: Bom
  price: number
  profit: number
  stars: 1 | 2 | 3
  par: number
  listBom: number
  canShip: boolean
  reason: string | null
  hasParts: boolean
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const starString = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n)

const CATEGORY_LABEL: Record<UpgradeCategory, string> = {
  parts: 'Parts licences',
  workshop: 'Workshop',
  production: 'Production',
}

export class Hud {
  private root: HTMLElement
  private cb: HudCallbacks
  private keys = new Map<string, string>()
  private el: Record<string, HTMLElement> = {}
  private drawerTab: 'upgrades' | 'blueprints' | 'help' = 'upgrades'

  constructor(app: HTMLElement, cb: HudCallbacks) {
    this.root = app
    this.cb = cb
    this.mount()
  }

  private mount(): void {
    this.root.innerHTML = `
      <div id="three-host"></div>
      <div class="chrome" data-mode="walk">
        <header class="topbar">
          <div class="brand">
            <p class="eyebrow">tiny electronics atelier</p>
            <h1>Blinky <em>Bench</em></h1>
          </div>
          <div class="status-whisper" id="status-line"></div>
          <div class="meters">
            <div class="meter cash"><span>Cash</span><strong id="stat-cash">$0.00</strong></div>
            <div class="meter"><span>Reputation</span><strong id="stat-rep">0</strong></div>
            <div class="meter"><span>Shipped</span><strong id="stat-shipped">0</strong></div>
            <button type="button" class="pill-btn" id="btn-business">Business</button>
          </div>
        </header>

        <aside class="panel orders" id="panel-orders">
          <button type="button" class="panel-head" data-collapse="panel-orders">
            <span class="section-label">Orders</span><span class="chev"></span>
          </button>
          <div class="panel-body">
            <div id="orders-list"></div>
            <p class="section-label">Requirements</p>
            <ul class="checklist" id="checklist"></ul>
            <details class="hint" id="order-hint" hidden><summary>Hint</summary><p></p></details>
          </div>
        </aside>

        <div class="stage-gap"></div>

        <div class="right-col" id="right-col">
          <aside class="panel quote" id="panel-quote">
            <button type="button" class="panel-head" data-collapse="panel-quote">
              <span class="section-label">Quote</span><span class="chev"></span>
            </button>
            <div class="panel-body">
              <table class="bom" id="bom"></table>
              <div class="quote-sum" id="quote-sum"></div>
              <button type="button" class="primary-btn" id="btn-ship">Ship board</button>
              <p class="ship-note" id="ship-note"></p>
            </div>
          </aside>
          <aside class="panel line-mini" id="panel-line" hidden>
            <button type="button" class="panel-head" data-collapse="panel-line">
              <span class="section-label">Assembly line</span><span class="chev"></span>
            </button>
            <div class="panel-body" id="line-mini"></div>
          </aside>
        </div>

        <div class="bench-tray" id="bench-tray">
          <div class="tool-modes" role="group" aria-label="Tools">
            <button type="button" data-tool="place" title="Place parts (1)"><kbd>1</kbd>Place</button>
            <button type="button" data-tool="wire" title="Draw copper (2)"><kbd>2</kbd>Wire</button>
            <button type="button" data-tool="erase" title="Erase (3)"><kbd>3</kbd>Erase</button>
          </div>
          <div class="part-tray" id="inventory">
            <div class="variant-row" id="variant-row"></div>
            <div class="family-row" id="family-row"></div>
          </div>
          <div class="actions">
            <button type="button" class="ghost-btn" id="btn-rotate" title="Rotate (R)"><kbd>R</kbd>Rotate</button>
            <button type="button" class="ghost-btn" id="btn-undo" title="Undo (Ctrl+Z)"><kbd>Z</kbd>Undo</button>
            <button type="button" class="ghost-btn" id="btn-clear">Clear</button>
            <button type="button" class="ghost-btn" id="btn-stand" title="Stand up (Esc)"><kbd>Esc</kbd>Stand up</button>
          </div>
        </div>

        <div class="walk-hint" id="walk-hint">
          <button type="button" class="primary-btn" id="btn-sit">Sit at the bench <kbd>E</kbd></button>
          <p id="walk-help">Click to look around · WASD to walk · Esc frees the mouse · the assembly line is to your right</p>
        </div>
        <div class="crosshair" id="crosshair"><i></i><span id="crosshair-label"></span></div>
      </div>

      <div class="drawer" id="drawer" hidden>
        <div class="drawer-head">
          <div class="tabs" role="tablist">
            <button type="button" data-tab="upgrades">Upgrades</button>
            <button type="button" data-tab="blueprints">Blueprints</button>
            <button type="button" data-tab="help">How to play</button>
          </div>
          <button type="button" class="pill-btn" id="btn-drawer-close" aria-label="Close">✕</button>
        </div>
        <div class="drawer-body" id="drawer-body"></div>
        <div class="drawer-foot">
          <button type="button" class="ghost-btn" id="btn-save">Save now</button>
          <button type="button" class="ghost-btn danger" id="btn-reset">Reset progress</button>
        </div>
      </div>
      <div class="toast-host" id="toast-host"></div>
    `

    for (const id of [
      'stat-cash', 'stat-rep', 'stat-shipped', 'status-line', 'orders-list', 'checklist',
      'bom', 'quote-sum', 'btn-ship', 'ship-note', 'panel-line', 'line-mini', 'inventory',
      'drawer', 'drawer-body', 'toast-host', 'walk-hint', 'bench-tray', 'right-col', 'panel-orders',
      'panel-quote', 'family-row', 'variant-row', 'order-hint', 'crosshair', 'crosshair-label',
    ]) {
      this.el[id] = this.qs(`#${id}`)
    }
    this.el.chrome = this.qs('.chrome')
    this.el.topbar = this.qs('.topbar')

    this.qs('#btn-ship').addEventListener('click', () => this.cb.onShip())
    this.qs('#btn-clear').addEventListener('click', () => this.cb.onClear())
    this.qs('#btn-rotate').addEventListener('click', () => this.cb.onRotate())
    this.qs('#btn-undo').addEventListener('click', () => this.cb.onUndo())
    this.qs('#btn-stand').addEventListener('click', () => this.cb.onStand())
    this.qs('#btn-sit').addEventListener('click', () => this.cb.onSit())
    this.qs('#btn-save').addEventListener('click', () => this.cb.onSave())
    this.qs('#btn-reset').addEventListener('click', () => {
      if (confirm('Reset all progress? This cannot be undone.')) this.cb.onReset()
    })
    this.qs('#btn-business').addEventListener('click', () => this.toggleDrawer())
    this.qs('#btn-drawer-close').addEventListener('click', () => this.toggleDrawer(false))
    this.root.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) =>
      b.addEventListener('click', () => this.cb.onTool(b.dataset.tool as Tool)),
    )
    this.root.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        this.drawerTab = b.dataset.tab as typeof this.drawerTab
        this.keys.delete('drawer')
        this.highlightTab()
      }),
    )
    this.root.querySelectorAll<HTMLElement>('[data-collapse]').forEach((b) =>
      b.addEventListener('click', () => {
        const panel = this.qs(`#${b.dataset.collapse}`)
        panel.classList.toggle('collapsed')
        this.onLayoutChange?.()
      }),
    )
    // Event delegation for dynamic lists.
    this.el['orders-list'].addEventListener('click', (e) => {
      const t = e.target as HTMLElement
      const decline = t.closest<HTMLElement>('[data-decline]')
      if (decline) {
        e.stopPropagation()
        this.cb.onDeclineOrder(decline.dataset.decline!)
        return
      }
      const card = t.closest<HTMLElement>('[data-order]')
      if (card) this.cb.onSelectOrder(card.dataset.order!)
    })
    this.el['inventory'].addEventListener('click', (e) => {
      const t = e.target as HTMLElement
      const chip = t.closest<HTMLElement>('[data-part]')
      if (chip) this.cb.onSelectPart(chip.dataset.part as ComponentId)
      const fam = t.closest<HTMLElement>('[data-family]')
      if (fam) this.cb.onSelectFamily(fam.dataset.family as Family)
    })
    this.el['drawer-body'].addEventListener('click', (e) => {
      const t = e.target as HTMLElement
      const buy = t.closest<HTMLElement>('[data-buy]')
      if (buy && !(buy as HTMLButtonElement).disabled) this.cb.onBuy(buy.dataset.buy!)
      const produce = t.closest<HTMLElement>('[data-produce]')
      if (produce) this.cb.onProduce(produce.dataset.produce!)
      if (t.closest('[data-toggle-line]')) this.cb.onToggleLine()
    })
    this.el['line-mini'].addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-manage]')) {
        this.drawerTab = 'blueprints'
        this.keys.delete('drawer')
        this.toggleDrawer(true)
      }
      if ((e.target as HTMLElement).closest('[data-toggle-line]')) this.cb.onToggleLine()
    })

    if (window.matchMedia('(max-width: 820px)').matches) {
      this.el['panel-orders'].classList.add('collapsed')
    }
    this.highlightTab()
  }

  /** Set by main to re-measure camera insets when panels change size. */
  onLayoutChange: (() => void) | null = null

  private qs(sel: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(sel)
    if (!el) throw new Error(`Missing ${sel}`)
    return el
  }

  /** Only touch the DOM when content actually changes. */
  private changed(slot: string, key: string): boolean {
    if (this.keys.get(slot) === key) return false
    this.keys.set(slot, key)
    return true
  }

  getThreeHost(): HTMLElement {
    return this.qs('#three-host')
  }

  isDrawerOpen(): boolean {
    return !this.el.drawer.hidden
  }

  toggleDrawer(open = this.el.drawer.hidden): void {
    this.el.drawer.hidden = !open
    this.keys.delete('drawer')
  }

  private highlightTab(): void {
    this.root.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) =>
      b.classList.toggle('selected', b.dataset.tab === this.drawerTab),
    )
  }

  /** Rects of panels that cover the 3D view, for camera framing. */
  measureInsets(): { left: number; right: number; top: number; bottom: number } {
    const W = window.innerWidth
    const H = window.innerHeight
    const bench = this.el.chrome.dataset.mode === 'bench'
    const top = this.el.topbar.getBoundingClientRect().bottom
    const orders = this.el['panel-orders'].getBoundingClientRect()
    const right = this.el['right-col'].getBoundingClientRect()
    const tray = this.el['bench-tray'].getBoundingClientRect()
    const narrow = W < 820
    return {
      left: narrow ? 0 : orders.right,
      right: narrow ? 0 : W - right.left,
      top: narrow ? Math.max(top, orders.bottom, right.bottom) : top,
      bottom: bench ? H - tray.top : 0,
    }
  }

  setScreenMode(mode: ScreenMode): void {
    if (this.el.chrome.dataset.mode === mode) return
    this.el.chrome.dataset.mode = mode
  }

  setTool(tool: Tool): void {
    this.root.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) =>
      b.classList.toggle('selected', b.dataset.tool === tool),
    )
  }

  setStatus(text: string): void {
    if (this.changed('status', text)) this.el['status-line'].textContent = text
  }

  renderStats(p: GameProgress): void {
    const cash = formatMoney(p.cash)
    if (this.changed('cash', cash)) {
      this.el['stat-cash'].textContent = cash
    }
    const rep = String(p.reputation)
    if (this.changed('rep', rep)) this.el['stat-rep'].textContent = rep
    const shipped = String(p.boardsShipped)
    if (this.changed('shipped', shipped)) this.el['stat-shipped'].textContent = shipped
  }

  /** Walk-mode crosshair: shown while the mouse is captured. */
  setCrosshair(visible: boolean, label = ''): void {
    this.el.crosshair.classList.toggle('on', visible)
    this.el.chrome.classList.toggle('mouse-locked', visible)
    this.el.crosshair.classList.toggle('target', visible && !!label)
    if (this.changed('xhair', label)) this.el['crosshair-label'].textContent = label
  }

  renderInventory(progress: GameProgress, unlocked: ComponentId[], selected: ComponentId | null): void {
    const key = `${unlocked.join()}|${selected}|${level(progress, 'supplier')}`
    if (!this.changed('inv', key)) return
    const families = [...new Set(unlocked.map(familyOf))]
    const selFam = selected ? familyOf(selected) : null
    this.el['family-row'].innerHTML = families
      .map((f) => {
        const members = unlocked.filter((id) => familyOf(id) === f)
        const shown = selFam === f && selected ? selected : members[0]
        return `
          <button type="button" class="family-chip${selFam === f ? ' selected' : ''}" data-family="${f}"
            title="${esc(FAMILY_LABEL[f])} (${members.length} type${members.length > 1 ? 's' : ''})">
            ${partIcon(shown)}
            <span>${esc(FAMILY_LABEL[f])}</span>
            ${members.length > 1 ? `<small>${members.length}</small>` : ''}
          </button>`
      })
      .join('')
    const variants = selFam ? unlocked.filter((id) => familyOf(id) === selFam) : []
    this.el['variant-row'].innerHTML = variants
      .map((id) => {
        const def = COMPONENT_CATALOG[id]
        return `
          <button type="button" class="part-chip${selected === id ? ' selected' : ''}" data-part="${id}"
            title="${esc(def.description)}">
            ${partIcon(id)}
            <span class="chip-text"><strong>${esc(def.variant)}</strong><small>${formatMoney(partCost(progress, id))}</small></span>
          </button>`
      })
      .join('')
    this.onLayoutChange?.()
  }

  renderOrders(
    orders: ActiveOrder[],
    activeId: string | null,
    blueprints: Record<string, Blueprint>,
  ): void {
    const key = `${orders.map((o) => o.instanceId).join()}|${activeId}|${Object.keys(blueprints).join()}|${orders.length}`
    if (!this.changed('orders', key)) return
    this.el['orders-list'].innerHTML = orders
      .map((o) => {
        const t = o.spec
        const bp = blueprints[t.key]
        const active = o.instanceId === activeId
        return `
          <div class="order-card${active ? ' active' : ''}" data-order="${o.instanceId}" role="button" tabindex="0">
            <div class="order-top">
              <h3>${esc(t.title)}</h3>
              <span class="price">${formatMoney(t.price)}</span>
            </div>
            <div class="customer">for ${esc(t.customer)} · +${t.rep} rep · ${t.board.w}×${t.board.h} board</div>
            ${active ? `<p>${esc(t.blurb)}</p>` : ''}
            <div class="bom-chips">${bomEntries(t)
              .map(([id, n]) => `<span class="bom-chip" title="${esc(COMPONENT_CATALOG[id].name)}">${partIcon(id)}${n > 1 ? `<b>×${n}</b>` : ''}</span>`)
              .join('')}<span class="bom-chip free" title="Resistors and jumpers are your choice">+ R</span></div>
            ${active ? specNotes(t) : ''}
            <div class="order-foot">
              <span class="par" title="Parts + copper at list price for 3 stars">Par ${formatMoney(t.par)}${bp ? ` · best ${starString(bp.stars)}` : ''}</span>
              <button type="button" class="link-btn" data-decline="${o.instanceId}" title="Pass on this job and get another">Pass</button>
            </div>
          </div>`
      })
      .join('')
  }

  renderChecklist(validation: OrderValidation | null, hint: string | null = null): void {
    const items = validation?.checks ?? []
    const key = items.map((c) => `${c.ok}${c.label}${c.detail ?? ''}`).join('|')
    if (this.changed('checklist', key)) {
      this.el.checklist.innerHTML = items
        .map(
          (c) =>
            `<li class="${c.ok ? 'ok' : 'todo'}">${esc(c.label)}${!c.ok && c.detail ? `<small>${esc(c.detail)}</small>` : ''}</li>`,
        )
        .join('')
    }
    if (this.changed('hint', hint ?? '')) {
      const h = this.el['order-hint'] as HTMLDetailsElement
      h.hidden = !hint
      h.open = false
      h.querySelector('p')!.textContent = hint ?? ''
    }
  }

  renderQuote(q: QuoteView | null): void {
    const key = JSON.stringify(q)
    if (!this.changed('quote', key)) return
    const ship = this.el['btn-ship'] as HTMLButtonElement
    if (!q) {
      this.el.bom.innerHTML = ''
      this.el['quote-sum'].innerHTML = ''
      ship.disabled = true
      return
    }
    this.el.bom.innerHTML = q.bom.lines
      .map(
        (l) => `<tr><td>${esc(l.label)}</td><td class="qty">${l.qty > 1 ? `×${l.qty}` : ''}</td><td class="amt">${formatMoney(l.total)}</td></tr>`,
      )
      .join('')
    const profitClass = q.profit >= 0 ? 'pos' : 'neg'
    this.el['quote-sum'].innerHTML = `
      <div class="row"><span>Cost to build</span><strong>${formatMoney(q.bom.total)}</strong></div>
      <div class="row"><span>Customer pays</span><strong>${formatMoney(q.price)}</strong></div>
      <div class="row profit ${q.hasParts ? profitClass : ''}"><span>Profit</span><strong>${q.hasParts ? formatMoney(q.profit) : '—'}</strong></div>
      <div class="row stars-row" title="Parts + copper at list price vs. par">
        <span class="stars s${q.hasParts ? q.stars : 0}">${q.hasParts ? starString(q.stars) : '☆☆☆'}</span>
        <small>${formatMoney(q.listBom)} vs par ${formatMoney(q.par)}</small>
      </div>`
    ship.disabled = !q.canShip
    ship.textContent = q.canShip ? `Ship · ${formatMoney(q.profit)} profit` : 'Ship board'
    this.el['ship-note'].textContent = q.canShip
      ? 'Parts and copper are only paid for when you ship.'
      : (q.reason ?? '')
  }

  renderLineMini(progress: GameProgress, prod: ProductionState, blueprints: Record<string, Blueprint>): void {
    const owned = level(progress, 'production_line') > 0
    this.el['panel-line'].hidden = !owned
    if (!owned) return
    const bp = prod.selected ? blueprints[prod.selected] : undefined
    const stats = bp ? lineStats(progress, bp) : null
    const root = this.el['line-mini']
    // Structure (and its buttons) only rebuilds when the job or run state
    // changes, so clicks never land on a node that was just replaced.
    const key = `${prod.selected}|${prod.running}|${JSON.stringify(progress.levels)}`
    if (this.changed('line', key)) {
      root.innerHTML = `
        <div class="line-status" data-f="status"></div>
        ${bp ? `<div class="line-job">Building <strong>${esc(bp.title)}</strong></div>` : ''}
        <div class="stages">${STAGES.map((st) => `<span class="stage-dot" title="${STAGE_LABEL[st]}"><i></i></span>`).join('')}</div>
        ${stats ? `<div class="line-rate">~${formatMoney(stats.profitPerMinute)}/min · bottleneck: ${STAGE_LABEL[stats.bottleneck]}</div>` : ''}
        <div class="line-actions">
          <button type="button" class="ghost-btn" data-toggle-line>${prod.running ? 'Pause' : 'Run'}</button>
          <button type="button" class="ghost-btn" data-manage>Blueprints</button>
        </div>`
    }
    const status = root.querySelector<HTMLElement>('[data-f=status]')!
    if (status.textContent !== prod.status) {
      status.textContent = prod.status
      status.className = `line-status ${prod.status === 'Running' ? 'ok' : 'idle'}`
    }
    root.querySelectorAll<HTMLElement>('.stage-dot i').forEach((bar, i) => {
      const u = prod.stages[i]
      bar.style.width = `${u ? Math.round(Math.min(1, u.t / u.need) * 100) : 0}%`
    })
  }

  renderDrawer(progress: GameProgress, prod: ProductionState, blueprints: Record<string, Blueprint>): void {
    if (this.el.drawer.hidden) return
    const body = this.el['drawer-body']
    if (this.drawerTab === 'upgrades') {
      const key = `up|${JSON.stringify(progress.levels)}|${progress.reputation}`
      if (!this.changed('drawer', key)) {
        // Affordability changes constantly; toggle buttons in place.
        body.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => {
          b.disabled = progress.cash < Number(b.dataset.cost)
        })
        return
      }
      const cats: UpgradeCategory[] = ['parts', 'workshop', 'production']
      body.innerHTML = cats
        .map((cat) => {
          const rows = UPGRADES.filter((u) => u.category === cat)
            .map((u) => {
              const lvl = level(progress, u.id)
              const st = upgradeState(progress, u)
              const pips =
                u.maxLevel > 1
                  ? `<span class="pips">${Array.from({ length: u.maxLevel }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span>`
                  : ''
              const desc = u.describe(Math.min(lvl + 1, u.maxLevel))
              let action: string
              if (st.kind === 'maxed') action = `<span class="tag owned">${u.maxLevel > 1 ? 'Maxed' : 'Owned'}</span>`
              else if (st.kind === 'locked') action = `<span class="tag locked">${esc(st.reason)}</span>`
              else
                action = `<button type="button" class="buy-btn" data-buy="${u.id}" data-cost="${st.cost}" ${st.affordable ? '' : 'disabled'}>${formatMoney(st.cost)}</button>`
              return `
                <div class="upgrade ${st.kind}">
                  <div><strong>${esc(u.name)}</strong>${pips}<small>${esc(desc)}</small></div>
                  ${action}
                </div>`
            })
            .join('')
          return `<h4>${CATEGORY_LABEL[cat]}</h4>${rows}`
        })
        .join('')
      return
    }

    if (this.drawerTab === 'blueprints') {
      const owned = level(progress, 'production_line') > 0
      const list = Object.values(blueprints)
      const key = `bp|${owned}|${prod.selected}|${prod.running}|${list.map((b) => b.listBom).join()}|${JSON.stringify(progress.levels)}`
      if (!this.changed('drawer', key)) return
      const intro = owned
        ? '<p class="drawer-note">The line builds copies of a blueprint and sells them wholesale. Cheaper layouts earn more; fewer parts and joints build faster.</p>'
        : '<p class="drawer-note">Every board you ship becomes a blueprint (your cheapest layout per order type is kept). Buy the <strong>Assembly Line</strong> under Upgrades to mass-produce them.</p>'
      const cards = list.length
        ? list
            .map((bp) => {
              const s = lineStats(progress, bp)
              const sel = prod.selected === bp.key
              return `
                <div class="blueprint${sel ? ' selected' : ''}">
                  <div class="bp-head"><strong>${esc(bp.title)}</strong><span class="stars s${bp.stars}">${starString(bp.stars)}</span></div>
                  <div class="bp-grid">
                    <span>Unit cost</span><b>${formatMoney(s.unitCost)}</b>
                    <span>Wholesale</span><b>${formatMoney(s.sale)}</b>
                    <span>Parts / joints</span><b>${bp.parts} / ${bp.joints}</b>
                    <span>Rate</span><b>${s.perMinute.toFixed(1)}/min</b>
                    <span>Profit</span><b class="${s.profitPerMinute >= 0 ? 'pos' : 'neg'}">${formatMoney(s.profitPerMinute)}/min</b>
                    <span>Bottleneck</span><b>${STAGE_LABEL[s.bottleneck]}</b>
                  </div>
                  ${owned ? `<button type="button" class="${sel ? 'ghost-btn' : 'primary-btn'} small" data-produce="${bp.key}" ${sel ? 'disabled' : ''}>${sel ? 'In production' : 'Produce this'}</button>` : ''}
                </div>`
            })
            .join('')
        : '<p class="empty">No blueprints yet — ship a board by hand first.</p>'
      const toggle = owned && prod.selected
        ? `<button type="button" class="ghost-btn" data-toggle-line>${prod.running ? 'Pause line' : 'Run line'}</button>`
        : ''
      body.innerHTML = intro + toggle + cards
      return
    }

    if (!this.changed('drawer', 'help')) return
    body.innerHTML = `
      <div class="help">
        <h4>The bench</h4>
        <p>Pick an order, then build a circuit that meets its requirements using the parts on its list. Each order keeps its own board, so you can switch between jobs freely. The board is simulated live: lit LEDs glow, yellow dots show current flowing, and <b class="bad">!</b> markers flag problems.</p>
        <ul>
          <li><b>Place</b> (1): pick a family in the tray, then a variant above it. Click a pad to place; <kbd>R</kbd> rotates; click a part to pick it up.</li>
          <li><b>Wire</b> (2): drag across pads to lay copper. Drag back to retract. Copper can't cross itself — use a <b>jumper</b> to hop over.</li>
          <li><b>Erase</b> (3): click a part to remove it, drag over copper to cut it.</li>
          <li><kbd>Q</kbd>/<kbd>E</kbd> switch family · <kbd>[</kbd>/<kbd>]</kbd> switch variant · <kbd>Ctrl+Z</kbd> undo · right-drag orbits · wheel zooms · <kbd>Esc</kbd> stands up.</li>
          <li>Parts with a padlock outline are fixed by the customer. Dark holes are mounting holes: keep clear.</li>
        </ul>
        <h4>Circuit rules</h4>
        <ul>
          <li>Current leaves the battery's <b class="plus">+</b> (red pad), passes through your parts and must return to <b>−</b> (dark pad).</li>
          <li>A red ring around a pad marks the pin that must face <b>+</b>: battery +, LED anode, electrolytic +, MCU V.</li>
          <li>LED current ≈ (battery V − LED V) ÷ resistance. Red ~1.8V, yellow ~2.0V, green ~2.1V, blue ~2.9V, white ~3.0V. More than 30 mA burns an LED out.</li>
          <li>Resistor bands read the value: brown-black-brown 100Ω, red-red-brown 220Ω, brown-black-red 1kΩ…</li>
          <li>Batteries sag under load: a coin cell has ~10Ω inside, so it can't push much current.</li>
          <li>Two LEDs in series need the sum of their voltages. In parallel, each wants its own resistor or they share unevenly.</li>
          <li>Capacitors block DC. A filter cap goes across the supply (or the MCU's V/G) — electrolytics the right way round.</li>
          <li>A running MCU (V to +, G to −, 2.4–5.5V) blinks pins 0 and 1. Drive an LED from a pin, through a resistor, back to G.</li>
        </ul>
        <h4>Business</h4>
        <p>Nothing is paid until you ship: the quote shows the cost of parts, copper and the blank board. Beat the par cost for three stars and bonus reputation. Shipped designs become blueprints that the assembly line can mass-produce.</p>
      </div>`
  }

  toast(message: string, tone: 'info' | 'warn' | 'good' = 'info'): void {
    const el = document.createElement('div')
    el.className = `toast ${tone}`
    el.textContent = message
    this.el['toast-host'].appendChild(el)
    while (this.el['toast-host'].children.length > 4) this.el['toast-host'].firstElementChild?.remove()
    setTimeout(() => el.remove(), 3200)
  }
}

const FAMILY_GLYPH: Record<Family, string> = {
  battery: 'bat',
  resistor: 'res',
  led: 'led',
  capacitor: 'cap',
  switch: 'sw',
  buzzer: 'bz',
  mcu: 'mcu',
  jumper: 'jmp',
}

/** Small inline icon coloured by the part's swatch. */
function partIcon(id: ComponentId): string {
  const def = COMPONENT_CATALOG[id]
  return `<span class="part-icon i-${FAMILY_GLYPH[def.family]}" style="--swatch:${def.swatch}" aria-hidden="true"><i></i></span>`
}

function specNotes(t: OrderSpec): string {
  const notes: string[] = t.outputs.map((o) => describeOutput(o))
  if (t.maxResistors !== undefined) notes.push(t.maxResistors === 1 ? 'Only one resistor allowed' : `At most ${t.maxResistors} resistors`)
  if (t.matched) notes.push('All lights matched in brightness (within 20%)')
  if (t.filter) {
    notes.push(`${COMPONENT_CATALOG[t.filter.part].name} across the ${t.filter.across === 'mcu' ? 'MCU supply (V–G)' : 'battery'}`)
  }
  if (t.maxListBom !== undefined) notes.push(`Parts budget ${formatMoney(t.maxListBom)}`)
  if (t.fixed?.length) notes.push('Some parts are already fitted')
  return `<ul class="spec-notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`
}
