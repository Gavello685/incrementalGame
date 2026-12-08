/**
 * Every sound in the shop is synthesised with Web Audio: no files to load,
 * nothing to license. Effects are short envelopes over oscillators and a
 * shared noise buffer; the ambience is a quiet room tone with the street
 * outside (cars passing, the odd bird) scheduled at random.
 *
 * Browsers only allow audio after a user gesture, so nothing is created
 * until `unlock()` is called from a click or key press.
 */

export type SfxName =
  | 'pick'
  | 'place'
  | 'return'
  | 'rotate'
  | 'wire'
  | 'unwire'
  | 'cut'
  | 'paperUp'
  | 'paperDown'
  | 'stamp'
  | 'type'
  | 'blank'
  | 'boardUp'
  | 'boxDrop'
  | 'boxFold'
  | 'tape'
  | 'printer'
  | 'cash'
  | 'delivery'
  | 'order'
  | 'valid'
  | 'error'
  | 'pop'
  | 'zap'
  | 'ui'
  | 'step'
  | 'sit'
  | 'knife'

export interface SoundLevels {
  master: number
  effects: number
  ambience: number
}

interface Env {
  attack?: number
  decay: number
  gain: number
  delay?: number
  pan?: number
}

export class Sound {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private sfxBus!: GainNode
  private ambBus!: GainNode
  private noiseBuf!: AudioBuffer
  private levels: SoundLevels = { master: 0.8, effects: 0.9, ambience: 0.6 }
  private lastPlayed = new Map<SfxName, number>()
  private ambTimer: number | null = null
  private buzz: { osc: OscillatorNode; gain: GainNode } | null = null
  private paused = false
  private hidden = false
  muteInBackground = true

  /** Create the audio graph; call from a user gesture. Safe to call often. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !this.hidden) void this.ctx.resume()
      return
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    const ctx = new Ctor()
    this.ctx = ctx
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 3
    comp.connect(ctx.destination)
    this.master = ctx.createGain()
    this.master.connect(comp)
    this.sfxBus = ctx.createGain()
    this.sfxBus.connect(this.master)
    this.ambBus = ctx.createGain()
    this.ambBus.connect(this.master)
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = this.noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    this.applyLevels()
    this.startAmbience()
  }

  get unlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running'
  }

  setLevels(l: SoundLevels): void {
    this.levels = { ...l }
    this.applyLevels()
  }

  /** Paused: effects stop, the room goes quieter. */
  setPaused(on: boolean): void {
    this.paused = on
    this.applyLevels()
    if (on) this.setBuzz(false)
  }

  /** Tab hidden or shown. */
  setHidden(on: boolean): void {
    this.hidden = on
    if (!this.ctx) return
    if (on && this.muteInBackground) void this.ctx.suspend()
    else if (!on) void this.ctx.resume()
  }

  private applyLevels(): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const curve = (v: number) => v * v // perceptual-ish
    this.master.gain.setTargetAtTime(curve(this.levels.master), t, 0.05)
    this.sfxBus.gain.setTargetAtTime(curve(this.levels.effects), t, 0.05)
    this.ambBus.gain.setTargetAtTime(curve(this.levels.ambience) * (this.paused ? 0.5 : 1), t, 0.2)
  }

  // ── Building blocks ─────────────────────────────────────────

  private out(env: Env, bus: GainNode = this.sfxBus): { node: GainNode; t: number } {
    const ctx = this.ctx!
    const t = ctx.currentTime + (env.delay ?? 0)
    const g = ctx.createGain()
    const a = env.attack ?? 0.004
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(env.gain, t + a)
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + env.decay)
    if (env.pan) {
      const p = ctx.createStereoPanner()
      p.pan.value = env.pan
      g.connect(p)
      p.connect(bus)
    } else {
      g.connect(bus)
    }
    return { node: g, t }
  }

  private tone(freq: number, env: Env & { type?: OscillatorType; to?: number }, bus?: GainNode): void {
    const ctx = this.ctx!
    const { node, t } = this.out(env, bus)
    const o = ctx.createOscillator()
    o.type = env.type ?? 'sine'
    o.frequency.setValueAtTime(freq, t)
    if (env.to) o.frequency.exponentialRampToValueAtTime(env.to, t + (env.attack ?? 0.004) + env.decay)
    o.connect(node)
    o.start(t)
    o.stop(t + (env.attack ?? 0.004) + env.decay + 0.05)
  }

  private noise(env: Env & { filter?: BiquadFilterType; freq: number; q?: number; to?: number }, bus?: GainNode): void {
    const ctx = this.ctx!
    const { node, t } = this.out(env, bus)
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const f = ctx.createBiquadFilter()
    f.type = env.filter ?? 'bandpass'
    f.frequency.setValueAtTime(env.freq, t)
    if (env.to) f.frequency.exponentialRampToValueAtTime(env.to, t + (env.attack ?? 0.004) + env.decay)
    f.Q.value = env.q ?? 1
    src.connect(f)
    f.connect(node)
    const dur = (env.attack ?? 0.004) + env.decay + 0.05
    src.start(t, Math.random() * 1.5)
    src.stop(t + dur)
  }

  // ── Effects ─────────────────────────────────────────────────

  play(name: SfxName, opts: { pan?: number; gain?: number } = {}): void {
    if (!this.ctx || this.paused || this.ctx.state !== 'running') return
    // Rapid repeats (dragging copper across many pads) are thinned out.
    const now = this.ctx.currentTime
    const min = name === 'wire' || name === 'unwire' || name === 'step' || name === 'type' ? 0.045 : 0.02
    if (now - (this.lastPlayed.get(name) ?? -1) < min) return
    this.lastPlayed.set(name, now)
    const k = opts.gain ?? 1
    const pan = opts.pan
    const r = (a: number, b: number) => a + Math.random() * (b - a)
    switch (name) {
      case 'pick':
        this.noise({ freq: 3200, q: 3, decay: 0.035, gain: 0.25 * k, pan })
        this.tone(r(1500, 1800), { to: 1100, decay: 0.03, gain: 0.05 * k, pan })
        break
      case 'place':
        this.noise({ freq: 2400, q: 2, decay: 0.03, gain: 0.35 * k, pan })
        this.tone(r(170, 200), { to: 120, decay: 0.06, gain: 0.22 * k, pan })
        this.tone(r(950, 1050), { decay: 0.025, gain: 0.05 * k, pan, delay: 0.012 })
        break
      case 'return':
        for (let i = 0; i < 3; i++) this.noise({ freq: r(2500, 4200), q: 4, decay: 0.02, gain: 0.16 * k, delay: i * r(0.025, 0.045), pan })
        break
      case 'rotate':
        this.noise({ freq: 5000, q: 5, decay: 0.015, gain: 0.12 * k, pan })
        break
      case 'wire':
        // A short solder hiss with a tick as the copper lands.
        this.noise({ filter: 'highpass', freq: 3800, decay: r(0.09, 0.14), gain: 0.07 * k, attack: 0.01, pan })
        this.noise({ freq: 1800, q: 6, decay: 0.02, gain: 0.12 * k, pan })
        break
      case 'unwire':
        this.noise({ freq: 1200, q: 4, decay: 0.03, gain: 0.1 * k, to: 700, pan })
        break
      case 'cut':
        this.noise({ freq: 6500, q: 3, decay: 0.05, gain: 0.2 * k, to: 3000, pan })
        this.tone(2400, { to: 1400, decay: 0.02, gain: 0.04 * k, pan })
        break
      case 'knife':
        this.noise({ freq: 5200, q: 8, decay: 0.08, gain: 0.08 * k, to: 7000, pan })
        break
      case 'paperUp':
        this.noise({ freq: 1800, q: 0.8, attack: 0.03, decay: 0.16, gain: 0.12 * k, to: 3200, pan })
        break
      case 'paperDown':
        this.noise({ freq: 2600, q: 0.8, attack: 0.015, decay: 0.12, gain: 0.1 * k, to: 1300, pan })
        this.noise({ filter: 'lowpass', freq: 500, decay: 0.05, gain: 0.08 * k, delay: 0.08, pan })
        break
      case 'stamp':
        this.tone(150, { to: 90, decay: 0.08, gain: 0.3 * k, pan })
        this.noise({ filter: 'lowpass', freq: 900, decay: 0.04, gain: 0.25 * k, pan })
        break
      case 'type':
        this.noise({ freq: r(2200, 3000), q: 6, decay: 0.025, gain: 0.18 * k, pan })
        this.tone(r(90, 120), { decay: 0.03, gain: 0.08 * k, pan })
        break
      case 'blank':
        this.noise({ filter: 'lowpass', freq: 1400, decay: 0.07, gain: 0.3 * k, pan })
        this.tone(240, { to: 160, decay: 0.05, gain: 0.12 * k, pan })
        break
      case 'boardUp':
        this.noise({ freq: 500, q: 0.9, attack: 0.06, decay: 0.22, gain: 0.12 * k, to: 1400, pan })
        break
      case 'boxDrop':
        this.noise({ filter: 'lowpass', freq: 700, decay: 0.12, gain: 0.35 * k, pan })
        this.tone(110, { to: 70, decay: 0.12, gain: 0.25 * k, pan })
        break
      case 'boxFold':
        this.noise({ filter: 'lowpass', freq: 900, attack: 0.02, decay: 0.1, gain: 0.25 * k, pan })
        this.noise({ filter: 'lowpass', freq: 800, attack: 0.02, decay: 0.1, gain: 0.22 * k, delay: 0.25, pan })
        this.tone(95, { decay: 0.1, gain: 0.15 * k, delay: 0.25, pan })
        break
      case 'tape':
        this.noise({ freq: 1600, q: 5, attack: 0.03, decay: 0.42, gain: 0.16 * k, to: 3600, pan })
        this.noise({ freq: 5000, q: 2, decay: 0.03, gain: 0.12 * k, delay: 0.46, pan })
        break
      case 'printer':
        for (let i = 0; i < 4; i++) this.tone(1150, { type: 'square', decay: 0.05, gain: 0.025 * k, delay: i * 0.085, pan })
        this.noise({ freq: 3000, q: 2, attack: 0.05, decay: 0.3, gain: 0.05 * k, pan })
        break
      case 'cash':
        // The till: a drawer thump and two bright bells.
        this.noise({ filter: 'lowpass', freq: 600, decay: 0.12, gain: 0.25 * k, pan })
        for (const [f, d] of [
          [2093, 0.06],
          [2637, 0.14],
        ] as const) {
          this.tone(f, { decay: 0.9, gain: 0.12 * k, delay: d, pan })
          this.tone(f * 2.76, { decay: 0.35, gain: 0.03 * k, delay: d, pan })
        }
        break
      case 'delivery':
        // The shop door's bell.
        for (let i = 0; i < 3; i++) {
          const f = r(2600, 3100)
          this.tone(f, { decay: 0.5, gain: 0.07 * k, delay: i * 0.07, pan: -0.4 })
          this.tone(f * 1.5, { decay: 0.25, gain: 0.025 * k, delay: i * 0.07, pan: -0.4 })
        }
        break
      case 'order':
        this.noise({ freq: 2200, q: 0.7, attack: 0.04, decay: 0.2, gain: 0.1 * k, pan: 0.3 })
        this.tone(880, { decay: 0.3, gain: 0.05 * k, delay: 0.1, pan: 0.3 })
        break
      case 'valid':
        this.tone(784, { decay: 0.35, gain: 0.09 * k, pan })
        this.tone(1175, { decay: 0.5, gain: 0.09 * k, delay: 0.11, pan })
        this.tone(1568, { decay: 0.6, gain: 0.05 * k, delay: 0.22, pan })
        break
      case 'error':
        this.tone(220, { type: 'triangle', to: 170, decay: 0.16, gain: 0.14 * k, pan })
        break
      case 'pop':
        this.noise({ filter: 'highpass', freq: 1500, decay: 0.04, gain: 0.35 * k, pan })
        this.noise({ filter: 'highpass', freq: 5000, attack: 0.02, decay: 0.4, gain: 0.05 * k, delay: 0.03, pan })
        break
      case 'zap':
        this.noise({ filter: 'highpass', freq: 2500, decay: 0.12, gain: 0.18 * k, pan })
        this.tone(120, { type: 'sawtooth', decay: 0.15, gain: 0.05 * k, pan })
        break
      case 'ui':
        this.noise({ freq: 3500, q: 4, decay: 0.02, gain: 0.12 * k })
        this.tone(1300, { decay: 0.03, gain: 0.03 * k })
        break
      case 'step':
        this.noise({ filter: 'lowpass', freq: r(250, 380), decay: 0.09, gain: 0.3 * k, pan })
        this.tone(r(60, 80), { decay: 0.06, gain: 0.12 * k, pan })
        break
      case 'sit':
        this.noise({ freq: 700, q: 6, attack: 0.05, decay: 0.25, gain: 0.05 * k, to: 500, pan })
        this.noise({ filter: 'lowpass', freq: 300, decay: 0.12, gain: 0.2 * k, delay: 0.15, pan })
        break
    }
  }

  /** An active buzzer on the board sounds while it's powered (quietly). */
  setBuzz(on: boolean): void {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    if (on && !this.paused) {
      if (this.buzz) return
      const osc = this.ctx.createOscillator()
      osc.type = 'square'
      osc.frequency.value = 2300
      const lp = this.ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 3000
      const gain = this.ctx.createGain()
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.linearRampToValueAtTime(0.018, t + 0.02)
      osc.connect(lp)
      lp.connect(gain)
      gain.connect(this.sfxBus)
      osc.start(t)
      this.buzz = { osc, gain }
    } else if (this.buzz) {
      const b = this.buzz
      this.buzz = null
      b.gain.gain.setTargetAtTime(0.0001, t, 0.01)
      b.osc.stop(t + 0.1)
    }
  }

  // ── Ambience ────────────────────────────────────────────────

  private startAmbience(): void {
    const ctx = this.ctx!
    // Room tone: brown noise, low and soft.
    const len = ctx.sampleRate * 4
    const buf = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch)
      let last = 0
      for (let i = 0; i < len; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
        d[i] = last * 3.2
      }
      // Cross-fade the loop point.
      const fade = 2000
      for (let i = 0; i < fade; i++) {
        const k = i / fade
        d[len - fade + i] = d[len - fade + i] * (1 - k) + d[i] * k
      }
    }
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    src.loopEnd = (len - 2000) / ctx.sampleRate
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 420
    const g = ctx.createGain()
    g.gain.value = 0.11
    src.connect(lp)
    lp.connect(g)
    g.connect(this.ambBus)
    src.start()
    this.scheduleStreet()
  }

  private scheduleStreet(): void {
    const wait = 6000 + Math.random() * 16000
    this.ambTimer = window.setTimeout(() => {
      if (this.ctx?.state === 'running') {
        if (Math.random() < 0.7) this.carPass()
        else this.birds()
      }
      this.scheduleStreet()
    }, wait)
  }

  private carPass(): void {
    const ctx = this.ctx!
    const t = ctx.currentTime
    const dur = 3.5 + Math.random() * 2.5
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf
    src.loop = true
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.setValueAtTime(220, t)
    f.frequency.linearRampToValueAtTime(650, t + dur * 0.5)
    f.frequency.linearRampToValueAtTime(240, t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.09, t + dur * 0.5)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    const p = ctx.createStereoPanner()
    const dir = Math.random() < 0.5 ? -1 : 1
    p.pan.setValueAtTime(-0.8 * dir, t)
    p.pan.linearRampToValueAtTime(0.8 * dir, t + dur)
    src.connect(f)
    f.connect(g)
    g.connect(p)
    p.connect(this.ambBus)
    src.start(t)
    src.stop(t + dur + 0.1)
  }

  private birds(): void {
    const n = 2 + Math.floor(Math.random() * 4)
    const pan = Math.random() * 1.2 - 0.6
    const base = 2800 + Math.random() * 1600
    for (let i = 0; i < n; i++) {
      const f = base * (0.9 + Math.random() * 0.25)
      this.tone(f, { to: f * (Math.random() < 0.5 ? 1.35 : 0.75), attack: 0.01, decay: 0.08, gain: 0.025, delay: i * (0.12 + Math.random() * 0.1), pan }, this.ambBus)
    }
  }

  dispose(): void {
    if (this.ambTimer) clearTimeout(this.ambTimer)
    void this.ctx?.close()
  }
}
