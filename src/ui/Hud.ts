import { COMPONENT_CATALOG, type ComponentId } from '../game/Components.ts'
import type { ActiveOrder, OrderValidation } from '../game/Orders.ts'
import {
  SHOP_ITEMS,
  type GameProgress,
  type SynergyHit,
  type ShopItem,
} from '../game/Economy.ts'
import { fabStageLabel, type AutomationState } from '../game/Automation.ts'

export type InteractMode = 'place' | 'trace' | 'erase'

export interface HudCallbacks {
  onSelectPart: (id: ComponentId | null) => void
  onModeChange: (mode: InteractMode) => void
  onShip: () => void
  onClear: () => void
  onBuy: (item: ShopItem) => void
  onSelectOrder: (instanceId: string) => void
  onToggleAutomation: () => void
  onSave: () => void
  onResetSave: () => void
}

export class Hud {
  private root: HTMLElement
  private creditsEl!: HTMLElement
  private repEl!: HTMLElement
  private shippedEl!: HTMLElement
  private ordersEl!: HTMLElement
  private shopEl!: HTMLElement
  private invEl!: HTMLElement
  private statusEl!: HTMLElement
  private issuesEl!: HTMLElement
  private synergyEl!: HTMLElement
  private fabEl!: HTMLElement
  private fabProgressEl!: HTMLElement
  private toastHost!: HTMLElement
  private shipBtn!: HTMLButtonElement
  private mode: InteractMode = 'place'
  private selectedPart: ComponentId | null = 'battery'
  private cb: HudCallbacks

  constructor(app: HTMLElement, cb: HudCallbacks) {
    this.root = app
    this.cb = cb
    this.mount()
  }

  private mount(): void {
    this.root.innerHTML = `
      <header class="top-bar">
        <div class="brand">PCB <span>Workbench</span></div>
        <div class="stat">Credits <strong id="stat-credits">0</strong></div>
        <div class="stat">Rep <strong id="stat-rep">0</strong></div>
        <div class="stat">Shipped <strong id="stat-shipped">0</strong></div>
        <div class="top-actions">
          <button type="button" id="btn-save">Save</button>
          <button type="button" id="btn-reset">Reset</button>
        </div>
      </header>
      <div class="viewport">
        <div id="three-host" style="position:absolute;inset:0"></div>
        <div class="hud">
          <aside class="side-panel" id="orders-panel">
            <h2>Customer Orders</h2>
            <div id="orders-list"></div>
            <h2 style="margin-top:0.85rem">Validation</h2>
            <ul class="issues" id="issues-list"></ul>
            <ul class="synergy-list" id="synergy-list"></ul>
          </aside>
          <div class="spacer"></div>
          <aside class="side-panel">
            <h2>Shop</h2>
            <div id="shop-list"></div>
            <div id="fab-panel" class="fab-panel" hidden>
              <h2 style="margin-top:0.85rem">Fab Cell</h2>
              <div class="stage" id="fab-stage">Idle</div>
              <div class="progress"><span id="fab-progress"></span></div>
              <button type="button" id="btn-auto-toggle">Pause Automation</button>
            </div>
          </aside>
        </div>
        <div class="toast-host" id="toast-host"></div>
      </div>
      <footer class="bottom-bar">
        <div class="mode-pill">
          <button type="button" data-mode="place" class="selected">Place</button>
          <button type="button" data-mode="trace">Trace</button>
          <button type="button" data-mode="erase">Erase</button>
        </div>
        <div class="inventory-strip" id="inventory"></div>
        <div class="status-line" id="status-line">Select a part, click a pad</div>
        <button type="button" id="btn-clear">Clear Board</button>
        <button type="button" class="primary" id="btn-ship">Ship Board</button>
      </footer>
    `

    this.creditsEl = this.qs('#stat-credits')
    this.repEl = this.qs('#stat-rep')
    this.shippedEl = this.qs('#stat-shipped')
    this.ordersEl = this.qs('#orders-list')
    this.shopEl = this.qs('#shop-list')
    this.invEl = this.qs('#inventory')
    this.statusEl = this.qs('#status-line')
    this.issuesEl = this.qs('#issues-list')
    this.synergyEl = this.qs('#synergy-list')
    this.fabEl = this.qs('#fab-panel')
    this.fabProgressEl = this.qs('#fab-progress')
    this.toastHost = this.qs('#toast-host')
    this.shipBtn = this.qs('#btn-ship') as HTMLButtonElement

    this.qs('#btn-ship').addEventListener('click', () => this.cb.onShip())
    this.qs('#btn-clear').addEventListener('click', () => this.cb.onClear())
    this.qs('#btn-save').addEventListener('click', () => this.cb.onSave())
    this.qs('#btn-reset').addEventListener('click', () => this.cb.onResetSave())
    this.qs('#btn-auto-toggle').addEventListener('click', () =>
      this.cb.onToggleAutomation(),
    )

    this.root.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn as HTMLElement).dataset.mode as InteractMode
        this.setMode(mode)
        this.cb.onModeChange(mode)
      })
    })
  }

  private qs(sel: string): HTMLElement {
    const el = this.root.querySelector(sel)
    if (!el) throw new Error(`Missing ${sel}`)
    return el as HTMLElement
  }

  getThreeHost(): HTMLElement {
    return this.qs('#three-host')
  }

  setMode(mode: InteractMode): void {
    this.mode = mode
    this.root.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.classList.toggle(
        'selected',
        (btn as HTMLElement).dataset.mode === mode,
      )
    })
  }

  getMode(): InteractMode {
    return this.mode
  }

  getSelectedPart(): ComponentId | null {
    return this.selectedPart
  }

  setSelectedPart(id: ComponentId | null): void {
    this.selectedPart = id
    this.renderInventory(this._lastUnlocked)
  }

  private _lastUnlocked: ComponentId[] = []

  renderInventory(unlocked: ComponentId[]): void {
    this._lastUnlocked = unlocked
    this.invEl.innerHTML = ''
    for (const id of unlocked) {
      const def = COMPONENT_CATALOG[id]
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `inv-btn${this.selectedPart === id ? ' selected' : ''}`
      btn.innerHTML = `<div class="meta"><strong>${def.short}</strong><span>${def.name}</span></div>`
      btn.addEventListener('click', () => {
        this.selectedPart = id
        this.setMode('place')
        this.cb.onModeChange('place')
        this.cb.onSelectPart(id)
        this.renderInventory(unlocked)
      })
      this.invEl.appendChild(btn)
    }
  }

  renderProgress(progress: GameProgress): void {
    this.creditsEl.textContent = String(progress.credits)
    this.repEl.textContent = String(progress.reputation)
    this.shippedEl.textContent = String(progress.boardsShipped)
  }

  renderOrders(
    orders: ActiveOrder[],
    activeId: string | null,
    validation: OrderValidation | null,
    synergies: SynergyHit[],
  ): void {
    this.ordersEl.innerHTML = ''
    for (const order of orders) {
      const card = document.createElement('div')
      card.className = `order-card${order.instanceId === activeId ? ' active' : ''}`
      card.innerHTML = `
        <h3>${order.title}</h3>
        <div class="customer">${order.customer}</div>
        <p>${order.blurb}</p>
        <div class="pay">+${order.basePay}¢ · +${order.reputationGain} rep</div>
      `
      card.addEventListener('click', () => this.cb.onSelectOrder(order.instanceId))
      this.ordersEl.appendChild(card)
    }

    this.issuesEl.innerHTML = ''
    if (validation) {
      if (validation.ok) {
        const li = document.createElement('li')
        li.className = 'ok'
        li.textContent = 'Board meets order requirements'
        this.issuesEl.appendChild(li)
      } else {
        for (const issue of validation.issues) {
          const li = document.createElement('li')
          li.textContent = issue.message
          this.issuesEl.appendChild(li)
        }
      }
    }

    this.synergyEl.innerHTML = ''
    for (const s of synergies) {
      const li = document.createElement('li')
      li.textContent = `${s.name} +${s.bonus}¢`
      this.synergyEl.appendChild(li)
    }

    this.shipBtn.disabled = !(validation?.ok)
  }

  renderShop(progress: GameProgress): void {
    this.shopEl.innerHTML = ''
    for (const item of SHOP_ITEMS) {
      const owned = progress.purchased.includes(item.id)
      const lockedRep = (item.minReputation ?? 0) > progress.reputation
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'shop-item'
      btn.disabled = owned || lockedRep || progress.credits < item.cost
      const status = owned
        ? 'Owned'
        : lockedRep
          ? `Rep ${item.minReputation}+`
          : `${item.cost}¢`
      btn.innerHTML = `<div class="meta"><strong>${item.label}</strong><span>${item.description}</span></div><span>${status}</span>`
      btn.addEventListener('click', () => this.cb.onBuy(item))
      this.shopEl.appendChild(btn)
    }

    this.fabEl.hidden = !progress.automationOwned
    const toggle = this.qs('#btn-auto-toggle') as HTMLButtonElement
    toggle.textContent = progress.automationEnabled
      ? 'Pause Automation'
      : 'Resume Automation'
  }

  renderFab(auto: AutomationState, progress: GameProgress): void {
    if (!progress.automationOwned) return
    this.qs('#fab-stage').textContent =
      `${fabStageLabel(auto.stage)} · built ${auto.boardsProduced}`
    this.fabProgressEl.style.width = `${Math.round(auto.progress * 100)}%`
  }

  setStatus(text: string): void {
    this.statusEl.textContent = text
  }

  toast(message: string, warn = false): void {
    const el = document.createElement('div')
    el.className = `toast${warn ? ' warn' : ''}`
    el.textContent = message
    this.toastHost.appendChild(el)
    setTimeout(() => el.remove(), 2400)
  }
}
