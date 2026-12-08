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

const PART_SWATCH: Record<ComponentId, string> = {
  battery: '#d7dde4',
  resistor: '#e6d2a8',
  led: '#ff4d4d',
  capacitor: '#3d7ea6',
  switch: '#2c3340',
  buzzer: '#1f2430',
  microcontroller: '#1a1f28',
}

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
  onPullBoard: () => void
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
  private _lastUnlocked: ComponentId[] = []

  constructor(app: HTMLElement, cb: HudCallbacks) {
    this.root = app
    this.cb = cb
    this.mount()
  }

  private mount(): void {
    this.root.innerHTML = `
      <div id="three-host"></div>
      <div class="chrome">
        <div class="brand-lockup">
          <p class="eyebrow">tiny electronics atelier</p>
          <h1>Blinky <em>Bench</em></h1>
        </div>
        <div class="status-whisper" id="status-line">WASD move · hold RMB look · V freelook · H reset view · pull a test board</div>
        <div class="meters">
          <div class="meter"><span>Credits</span><strong id="stat-credits">0</strong></div>
          <div class="meter"><span>Renown</span><strong id="stat-rep">0</strong></div>
          <div class="meter"><span>Shipped</span><strong id="stat-shipped">0</strong></div>
          <button type="button" class="linkish" id="btn-save">Save</button>
          <button type="button" class="linkish" id="btn-reset">Reset</button>
        </div>

        <aside class="order-ticket">
          <p class="section-label">Today's orders</p>
          <div id="orders-list"></div>
          <p class="section-label" style="margin-top:0.85rem">Checklist</p>
          <ul class="checklist" id="issues-list"></ul>
          <ul class="synergies" id="synergy-list"></ul>
        </aside>

        <div class="stage-gap"></div>

        <aside class="atelier">
          <button type="button" class="catalog-toggle" id="btn-catalog">
            Parts catalog
          </button>
          <div class="catalog" id="catalog-panel" hidden>
            <div id="shop-list"></div>
          </div>
          <div id="fab-panel" class="fab-sheet" hidden>
            <h2>Little fab line</h2>
            <div class="stage" id="fab-stage">Idle</div>
            <div class="progress"><span id="fab-progress"></span></div>
            <button type="button" class="ghost-btn" id="btn-auto-toggle">Pause automation</button>
          </div>
        </aside>

        <div class="bench-tray">
          <div class="tool-modes">
            <button type="button" data-mode="place" class="selected">Place</button>
            <button type="button" data-mode="trace">Trace</button>
            <button type="button" data-mode="erase">Erase</button>
          </div>
          <div class="part-tray" id="inventory"></div>
          <div class="actions">
            <button type="button" class="ghost-btn" id="btn-pull">Pull test board</button>
            <button type="button" class="ghost-btn" id="btn-clear">Clear board</button>
            <button type="button" class="primary-btn" id="btn-ship">Ship it!</button>
          </div>
        </div>
      </div>
      <div class="toast-host" id="toast-host"></div>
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
    this.qs('#btn-pull').addEventListener('click', () => this.cb.onPullBoard())
    this.qs('#btn-save').addEventListener('click', () => this.cb.onSave())
    this.qs('#btn-reset').addEventListener('click', () => this.cb.onResetSave())
    this.qs('#btn-auto-toggle').addEventListener('click', () =>
      this.cb.onToggleAutomation(),
    )
    this.qs('#btn-catalog').addEventListener('click', () => {
      const panel = this.qs('#catalog-panel')
      const open = panel.hasAttribute('hidden')
      if (open) panel.removeAttribute('hidden')
      else panel.setAttribute('hidden', '')
      this.qs('#btn-catalog').classList.toggle('open', open)
      this.qs('#btn-catalog').textContent = open
        ? 'Hide catalog'
        : 'Parts catalog'
    })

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

  renderInventory(unlocked: ComponentId[]): void {
    this._lastUnlocked = unlocked
    this.invEl.innerHTML = ''
    for (const id of unlocked) {
      const def = COMPONENT_CATALOG[id]
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `part-chip${this.selectedPart === id ? ' selected' : ''}`
      btn.innerHTML = `
        <div class="swatch" style="background:${PART_SWATCH[id]}"></div>
        <strong>${def.name}</strong>
        <span>${def.short}</span>
      `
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
      const item = document.createElement('div')
      item.className = `order-item${order.instanceId === activeId ? ' active' : ''}`
      item.innerHTML = `
        <h3>${order.title}</h3>
        <div class="customer">for ${order.customer}</div>
        <p>${order.blurb}</p>
        <div class="pay">+${order.basePay}¢ · +${order.reputationGain} renown</div>
      `
      item.addEventListener('click', () => this.cb.onSelectOrder(order.instanceId))
      this.ordersEl.appendChild(item)
    }

    this.issuesEl.innerHTML = ''
    if (validation) {
      if (validation.ok) {
        const li = document.createElement('li')
        li.className = 'ok'
        li.textContent = 'Ready to ship — circuit looks happy'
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
      btn.className = 'shop-row'
      btn.disabled = owned || lockedRep || progress.credits < item.cost
      const status = owned
        ? 'Owned'
        : lockedRep
          ? `Renown ${item.minReputation}+`
          : `${item.cost}¢`
      btn.innerHTML = `
        <div>
          <strong>${item.label}</strong>
          <small>${item.description}</small>
        </div>
        <span class="price">${status}</span>
      `
      btn.addEventListener('click', () => this.cb.onBuy(item))
      this.shopEl.appendChild(btn)
    }

    this.fabEl.hidden = !progress.automationOwned
    const toggle = this.qs('#btn-auto-toggle') as HTMLButtonElement
    toggle.textContent = progress.automationEnabled
      ? 'Pause automation'
      : 'Resume automation'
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

  setBoardPresent(present: boolean): void {
    const pull = this.qs('#btn-pull') as HTMLButtonElement
    pull.textContent = present ? 'Board on mat' : 'Pull test board'
    pull.disabled = present
  }

  toast(message: string, warn = false): void {
    const el = document.createElement('div')
    el.className = `toast${warn ? ' warn' : ''}`
    el.textContent = message
    this.toastHost.appendChild(el)
    setTimeout(() => el.remove(), 2600)
  }
}
