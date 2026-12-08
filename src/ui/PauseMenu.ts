import { GAME_VERSION, ITCH_URL, PATREON_URL } from '../config.ts'
import type { AaChoice, QualityChoice, Settings, WeatherChoice } from '../settings.ts'

export type MenuMode = 'title' | 'pause'
type Tab = 'game' | 'sound' | 'graphics' | 'controls'

export interface PauseMenuCallbacks {
  onResume: () => void
  onSave: () => void
  onReset: () => void
  onManual: () => void
  /** Any setting changed; the menu has already updated `settings` in place. */
  onChange: (s: Settings, what: string) => void
  /** Play a UI sound (also used to preview the effects level). */
  onSfx: (name: 'ui' | 'cash' | 'stamp') => void
}

const QUALITY: Array<[QualityChoice, string]> = [
  ['auto', 'Auto'],
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['ultra', 'Ultra'],
]

const WEATHER: Array<[WeatherChoice, string]> = [
  ['sunny', '☀ Sunny'],
  ['rainy', '☂ Rainy'],
]

const AA: Array<[AaChoice, string]> = [
  ['auto', 'Auto'],
  ['on', 'On'],
  ['off', 'Off'],
]

/**
 * The pause menu, which is also the title card on first load (it needs a
 * click before the browser will play sound anyway). A painted board like
 * the shop sign, with tabs for the game, sound, graphics and controls, and
 * a note about the demo with a link to support the full game.
 */
export class PauseMenu {
  private root: HTMLElement
  private settings: Settings
  private cb: PauseMenuCallbacks
  private tab: Tab = 'game'
  private mode: MenuMode = 'title'
  private resetArmed = false
  private aaAtLoad: AaChoice

  constructor(host: HTMLElement, settings: Settings, cb: PauseMenuCallbacks) {
    this.settings = settings
    this.cb = cb
    this.aaAtLoad = settings.graphics.antialias
    this.root = document.createElement('div')
    this.root.className = 'pause'
    this.root.hidden = true
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-modal', 'true')
    this.root.innerHTML = this.template()
    host.appendChild(this.root)
    this.wire()
    this.syncAll()
  }

  get isOpen(): boolean {
    return !this.root.hidden
  }

  get currentMode(): MenuMode {
    return this.mode
  }

  open(mode: MenuMode, info: { name: string; hasSave: boolean }): void {
    this.mode = mode
    this.resetArmed = false
    this.root.dataset.mode = mode
    const title = this.q('#pm-title')
    const sub = this.q('#pm-sub')
    const resume = this.q('#pm-resume')
    if (mode === 'title') {
      title.textContent = 'Blinky Bench'
      sub.textContent = info.hasSave && info.name ? `${info.name} is waiting for you` : 'Build little circuits to order in a cosy repair shop'
      resume.textContent = info.hasSave ? 'Back to work' : 'Open the shop'
    } else {
      title.textContent = 'Paused'
      sub.textContent = info.name || 'An unnamed workshop'
      resume.textContent = 'Back to work'
    }
    this.setTab('game')
    this.syncReset()
    this.root.hidden = false
    requestAnimationFrame(() => resume.focus({ preventScroll: true }))
  }

  close(): void {
    this.root.hidden = true
    this.resetArmed = false
  }

  /** What the automatic quality has settled on, for the graphics tab. */
  setAutoLevelNote(text: string): void {
    this.q('#pm-auto-note').textContent = text
  }

  // ── Building ───────────────────────────────────────────────

  private template(): string {
    const seg = (name: string, opts: Array<[string, string]>) =>
      `<div class="pm-seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join('')}</div>`
    const slider = (id: string, label: string, min: number, max: number, step: number) => `
      <label class="pm-row">
        <span>${label}</span>
        <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" />
        <output id="${id}-out"></output>
      </label>`
    const toggle = (id: string, label: string, note = '') => `
      <label class="pm-row pm-toggle">
        <span>${label}${note ? `<small>${note}</small>` : ''}</span>
        <input type="checkbox" id="${id}" />
        <i aria-hidden="true"></i>
      </label>`
    const patreon = PATREON_URL
      ? `<a class="pm-patreon" href="${PATREON_URL}" target="_blank" rel="noopener">Support on Patreon</a>`
      : `<span class="pm-patreon soon" title="Set PATREON_URL in src/config.ts">Patreon page coming soon</span>`
    const itch = ITCH_URL ? `<a class="pm-follow" href="${ITCH_URL}" target="_blank" rel="noopener">Follow on itch.io</a>` : ''
    return `
      <div class="pm-panel">
        <header class="pm-head">
          <p class="pm-eyebrow">Blinky Bench · ${GAME_VERSION}</p>
          <h2 id="pm-title">Paused</h2>
          <p class="pm-sub" id="pm-sub"></p>
        </header>
        <nav class="pm-tabs" role="tablist">
          <button type="button" data-tab="game">Game</button>
          <button type="button" data-tab="sound">Sound</button>
          <button type="button" data-tab="graphics">Graphics</button>
          <button type="button" data-tab="controls">Controls</button>
        </nav>
        <div class="pm-body">
          <section data-pane="game">
            <button type="button" class="pm-primary" id="pm-resume">Back to work</button>
            <div class="pm-list">
              <button type="button" id="pm-manual">Read the bench manual</button>
              <button type="button" id="pm-save" class="pause-only">Save now</button>
              <button type="button" id="pm-reset" class="danger">Start over…</button>
            </div>
            <div class="pm-row pm-stack pm-weather">
              <span>Outside the window <small>Rain comes with its own sound</small></span>
              ${seg('weather', WEATHER)}
            </div>
            <p class="pm-note">The game saves itself every few seconds, in this browser.</p>
          </section>
          <section data-pane="sound" hidden>
            ${slider('pm-master', 'Master', 0, 1, 0.05)}
            ${slider('pm-music', 'Music', 0, 1, 0.05)}
            ${slider('pm-effects', 'Effects', 0, 1, 0.05)}
            ${slider('pm-ambience', 'Shop, street &amp; rain', 0, 1, 0.05)}
            ${toggle('pm-bgmute', 'Mute when the tab is hidden')}
            <button type="button" class="pm-small" id="pm-test">Ring the till</button>
          </section>
          <section data-pane="graphics" hidden>
            <div class="pm-row pm-stack">
              <span>Quality <small id="pm-auto-note"></small></span>
              ${seg('quality', QUALITY)}
            </div>
            ${toggle('pm-shadows', 'Shadows', 'Sunlight through the windows, the lamp on the desk')}
            <div class="pm-row pm-stack">
              <span>Anti-aliasing <small id="pm-aa-note">Smooths edges. Takes effect after a reload.</small></span>
              ${seg('aa', AA)}
            </div>
            <button type="button" class="pm-small" id="pm-reload" hidden>Reload now</button>
            ${slider('pm-fov', 'Field of view (walking)', 50, 85, 1)}
            ${toggle('pm-fps', 'Show frame rate')}
          </section>
          <section data-pane="controls" hidden>
            ${slider('pm-sens', 'Mouse sensitivity', 0.3, 2.5, 0.05)}
            ${toggle('pm-invert', 'Invert vertical look')}
            <table class="pm-keys">
              <tr><th>Walking</th><td><kbd>W A S D</kbd> move · <kbd>Shift</kbd> run · click to look · <kbd>E</kbd> sit</td></tr>
              <tr><th>Bench</th><td>drag a part out of a bin · drag pad to pad for copper</td></tr>
              <tr><th></th><td><kbd>R</kbd> turn part · <kbd>X</kbd> knife · <kbd>C</kbd> catalogue · <kbd>Space</kbd> pick up board</td></tr>
              <tr><th>View</th><td>drag the desk or <kbd>W A S D</kbd> · wheel zoom · right-drag orbit · <kbd>H</kbd> recentre</td></tr>
              <tr><th>Menu</th><td><kbd>Esc</kbd> (or <kbd>P</kbd>) · <kbd>E</kbd> stands up</td></tr>
            </table>
          </section>
        </div>
        <aside class="pm-support">
          <div>
            <strong>This is a demo.</strong>
            <p>Blinky Bench is a small test to see whether people want the full game: more parts, bigger jobs and a shop that grows. If you'd like that, you can help make it happen.</p>
          </div>
          <div class="pm-support-links">${patreon}${itch}</div>
        </aside>
        <footer class="pm-foot"><span>${GAME_VERSION}</span><span><kbd>Esc</kbd> back to work</span></footer>
      </div>`
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    const el = this.root.querySelector<T>(sel)
    if (!el) throw new Error(`Missing ${sel}`)
    return el
  }

  private wire(): void {
    // Clicking the dimmed shop behind the panel resumes, like Esc.
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root && this.mode === 'pause') this.cb.onResume()
    })
    this.root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        this.setTab(b.dataset.tab as Tab)
        this.cb.onSfx('ui')
      }),
    )
    this.q('#pm-resume').addEventListener('click', () => this.cb.onResume())
    this.q('#pm-manual').addEventListener('click', () => this.cb.onManual())
    this.q('#pm-save').addEventListener('click', () => {
      this.cb.onSave()
      this.cb.onSfx('stamp')
    })
    this.q('#pm-reset').addEventListener('click', () => {
      if (!this.resetArmed) {
        this.resetArmed = true
        this.syncReset()
        this.cb.onSfx('ui')
        return
      }
      this.resetArmed = false
      this.syncReset()
      this.cb.onReset()
    })
    this.q('#pm-test').addEventListener('click', () => this.cb.onSfx('cash'))
    this.q('#pm-reload').addEventListener('click', () => location.reload())

    const s = this.settings
    this.bindSlider('pm-master', () => s.sound.master, (v) => (s.sound.master = v), pct, 'sound')
    this.bindSlider('pm-music', () => s.sound.music, (v) => (s.sound.music = v), pct, 'sound')
    this.bindSlider('pm-effects', () => s.sound.effects, (v) => (s.sound.effects = v), pct, 'sound', true)
    this.bindSlider('pm-ambience', () => s.sound.ambience, (v) => (s.sound.ambience = v), pct, 'sound')
    this.bindToggle('pm-bgmute', () => s.sound.muteInBackground, (v) => (s.sound.muteInBackground = v), 'sound')
    this.bindToggle('pm-shadows', () => s.graphics.shadows, (v) => (s.graphics.shadows = v), 'shadows')
    this.bindSlider('pm-fov', () => s.graphics.fov, (v) => (s.graphics.fov = v), (v) => `${Math.round(v)}°`, 'fov')
    this.bindToggle('pm-fps', () => s.graphics.showFps, (v) => (s.graphics.showFps = v), 'fps')
    this.bindSlider('pm-sens', () => s.controls.sensitivity, (v) => (s.controls.sensitivity = v), (v) => `${v.toFixed(2)}×`, 'controls')
    this.bindToggle('pm-invert', () => s.controls.invertY, (v) => (s.controls.invertY = v), 'controls')

    this.root.querySelectorAll<HTMLButtonElement>('[data-seg="quality"] button').forEach((b) =>
      b.addEventListener('click', () => {
        s.graphics.quality = b.dataset.v as QualityChoice
        this.syncAll()
        this.cb.onChange(s, 'quality')
        this.cb.onSfx('ui')
      }),
    )
    this.root.querySelectorAll<HTMLButtonElement>('[data-seg="weather"] button').forEach((b) =>
      b.addEventListener('click', () => {
        s.world.weather = b.dataset.v as WeatherChoice
        this.syncAll()
        this.cb.onChange(s, 'weather')
        this.cb.onSfx('ui')
      }),
    )
    this.root.querySelectorAll<HTMLButtonElement>('[data-seg="aa"] button').forEach((b) =>
      b.addEventListener('click', () => {
        s.graphics.antialias = b.dataset.v as AaChoice
        this.syncAll()
        this.cb.onChange(s, 'antialias')
        this.cb.onSfx('ui')
      }),
    )
  }

  private bindSlider(id: string, get: () => number, set: (v: number) => void, fmt: (v: number) => string, what: string, preview = false): void {
    const input = this.q<HTMLInputElement>(`#${id}`)
    const out = this.q(`#${id}-out`)
    input.addEventListener('input', () => {
      set(Number(input.value))
      out.textContent = fmt(get())
      this.cb.onChange(this.settings, what)
    })
    if (preview) input.addEventListener('change', () => this.cb.onSfx('stamp'))
    this.syncers.push(() => {
      input.value = String(get())
      out.textContent = fmt(get())
    })
  }

  private bindToggle(id: string, get: () => boolean, set: (v: boolean) => void, what: string): void {
    const input = this.q<HTMLInputElement>(`#${id}`)
    input.addEventListener('change', () => {
      set(input.checked)
      this.cb.onChange(this.settings, what)
      this.cb.onSfx('ui')
    })
    this.syncers.push(() => {
      input.checked = get()
    })
  }

  private syncers: Array<() => void> = []

  private syncAll(): void {
    for (const f of this.syncers) f()
    const g = this.settings.graphics
    this.root.querySelectorAll<HTMLButtonElement>('[data-seg="quality"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === g.quality))
    this.root.querySelectorAll<HTMLButtonElement>('[data-seg="aa"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === g.antialias))
    this.root.querySelectorAll<HTMLButtonElement>('[data-seg="weather"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === this.settings.world.weather))
    this.q('#pm-reload').hidden = g.antialias === this.aaAtLoad
    this.q('#pm-auto-note').hidden = g.quality !== 'auto'
  }

  private syncReset(): void {
    const b = this.q('#pm-reset')
    b.textContent = this.resetArmed ? 'Really start over? Click again' : 'Start over…'
    b.classList.toggle('armed', this.resetArmed)
  }

  private setTab(t: Tab): void {
    this.tab = t
    this.syncAll()
    this.root.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => {
      b.classList.toggle('on', b.dataset.tab === t)
      b.setAttribute('aria-selected', String(b.dataset.tab === t))
    })
    this.root.querySelectorAll<HTMLElement>('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== this.tab))
  }
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`
}
