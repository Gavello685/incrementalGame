import { formatMoney, type GameProgress } from '../game/Economy.ts'

export type ScreenMode = 'walk' | 'bench'

export interface HudCallbacks {
  /** The ☰ button: open the pause menu. */
  onMenu: () => void
}

/**
 * What's left on screen once the shop does the talking: the sign with the
 * business name, brass plaques for the till, a status line, key hints,
 * toasts and the crosshair. Orders, parts and upgrades are all in the room.
 */
export class Hud {
  private root: HTMLElement
  private keys = new Map<string, string>()
  private el: Record<string, HTMLElement> = {}

  constructor(app: HTMLElement, cb: HudCallbacks) {
    this.root = app
    this.root.innerHTML = `
      <div id="three-host"></div>
      <div class="readouts" id="readouts"></div>
      <div class="chrome" data-mode="walk">
        <header class="topbar">
          <div class="brand">
            <p class="eyebrow" id="brand-eyebrow">Blinky Bench</p>
            <h1 id="brand-name">An unnamed workshop</h1>
          </div>
          <div class="status-whisper" id="status-line"></div>
          <div class="meters">
            <div class="meter cash"><span>Till</span><strong id="stat-cash">$0.00</strong></div>
            <div class="meter"><span>Reputation</span><strong id="stat-rep">0</strong></div>
            <div class="meter"><span>Shipped</span><strong id="stat-shipped">0</strong></div>
            <button type="button" class="pill-btn" id="btn-menu" aria-label="Menu (Esc)" title="Menu (Esc)">☰</button>
          </div>
        </header>
        <div class="hint-bar" id="hint-bar"></div>
        <div class="crosshair" id="crosshair"><i></i><span id="crosshair-label"></span></div>
      </div>
      <div class="toast-host" id="toast-host"></div>
      <div class="fps" id="fps" hidden></div>
    `
    for (const id of ['stat-cash', 'stat-rep', 'stat-shipped', 'status-line', 'toast-host', 'crosshair', 'crosshair-label', 'hint-bar', 'brand-name', 'readouts', 'fps']) {
      this.el[id] = this.qs(`#${id}`)
    }
    this.el.chrome = this.qs('.chrome')
    this.el.topbar = this.qs('.topbar')

    this.qs('#btn-menu').addEventListener('click', () => cb.onMenu())
  }

  private qs(sel: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(sel)
    if (!el) throw new Error(`Missing ${sel}`)
    return el
  }

  private changed(slot: string, key: string): boolean {
    if (this.keys.get(slot) === key) return false
    this.keys.set(slot, key)
    return true
  }

  getThreeHost(): HTMLElement {
    return this.qs('#three-host')
  }

  readoutLayer(): HTMLElement {
    return this.el.readouts
  }

  /** Only the sign covers the 3D view now. */
  measureInsets(): { left: number; right: number; top: number; bottom: number } {
    const top = this.el.topbar.getBoundingClientRect().bottom
    return { left: 0, right: 0, top: top + 4, bottom: 28 }
  }

  setScreenMode(mode: ScreenMode): void {
    this.el.chrome.dataset.mode = mode
  }

  setBusinessName(name: string): void {
    if (this.changed('name', name)) this.el['brand-name'].textContent = name || 'An unnamed workshop'
  }

  setStatus(text: string): void {
    if (this.changed('status', text)) this.el['status-line'].textContent = text
  }

  /** Key hints along the bottom; `html` may contain <kbd>. */
  setHints(html: string): void {
    if (this.changed('hints', html)) this.el['hint-bar'].innerHTML = html
  }

  renderStats(p: GameProgress): void {
    const cash = formatMoney(p.cash)
    if (this.changed('cash', cash)) {
      this.el['stat-cash'].textContent = cash
      this.el['stat-cash'].style.color = p.cash < 0 ? '#8a2b1d' : ''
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

  /** Frame-rate readout in the corner; null hides it. */
  setFps(fps: number | null): void {
    this.el.fps.hidden = fps === null
    if (fps !== null && this.changed('fps', String(fps))) this.el.fps.textContent = `${fps} fps`
  }

  /** Fires for every toast (the shop makes a noise for warnings). */
  onToast: ((tone: 'info' | 'warn' | 'good') => void) | null = null

  toast(message: string, tone: 'info' | 'warn' | 'good' = 'info'): void {
    this.onToast?.(tone)
    const el = document.createElement('div')
    el.className = `toast ${tone}`
    el.textContent = message
    this.el['toast-host'].appendChild(el)
    while (this.el['toast-host'].children.length > 4) this.el['toast-host'].firstElementChild?.remove()
    setTimeout(() => el.remove(), 3400)
  }
}
