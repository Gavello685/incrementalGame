import { epNote, Music } from './Music.ts'

/**
 * Every sound in the shop is synthesised with Web Audio: no files to load,
 * nothing to license. Effects are short envelopes over oscillators and a
 * shared noise buffer, with a touch of room reverb and slight random pitch
 * so repeats don't sound mechanical. The ambience is a quiet room tone with
 * the street outside (cars, birds) or rain on the windows, and there is
 * generative music (Music.ts) on its own bus.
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
  | 'menuOpen'
  | 'menuClose'
  | 'unlock'

export type Weather = 'sunny' | 'rainy'

/**
 * Per-sound level trims, set by metering every effect against the others
 * (peaks around −20 dBFS for handling sounds, a little more for impacts).
 */
const TRIM: Partial<Record<SfxName, number>> = {
  rotate: 3.2,
  knife: 2.6,
  type: 2.2,
  printer: 2.2,
  sit: 2.2,
  boardUp: 1.8,
  return: 1.6,
  ui: 1.5,
  paperDown: 1.5,
  paperUp: 1.15,
  step: 1.2,
}

export interface SoundLevels {
  master: number
  effects: number
  ambience: number
  music: number
}

interface Env {
  attack?: number
  decay: number
  gain: number
  delay?: number
  pan?: number
  /** Send to the room reverb (0–1). */
  wet?: number
}

export class Sound {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private sfxBus!: GainNode
  private ambBus!: GainNode
  private musicBus!: GainNode
  private roomVerb!: ConvolverNode
  private roomSend!: GainNode
  private hallVerb!: ConvolverNode
  private noiseBuf!: AudioBuffer
  private music: Music | null = null
  private levels: SoundLevels = { master: 0.8, effects: 0.9, ambience: 0.6, music: 0.5 }
  private lastPlayed = new Map<SfxName, number>()
  private ambTimer: number | null = null
  private buzz: { osc: OscillatorNode; gain: GainNode } | null = null
  private paused = false
  private hidden = false
  private weather: Weather = 'sunny'
  private rain: { gain: GainNode; stop: () => void } | null = null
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
    comp.threshold.value = -16
    comp.knee.value = 12
    comp.ratio.value = 3
    comp.connect(ctx.destination)
    this.master = ctx.createGain()
    this.master.connect(comp)

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = this.noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1

    // A small wooden room for the effects, a longer soft hall for music.
    this.roomVerb = ctx.createConvolver()
    this.roomVerb.buffer = impulse(ctx, 0.7, 3.2, 3500)
    const roomOut = ctx.createGain()
    roomOut.gain.value = 0.5
    this.roomVerb.connect(roomOut)
    this.hallVerb = ctx.createConvolver()
    this.hallVerb.buffer = impulse(ctx, 3.4, 2.4, 2800)

    this.sfxBus = ctx.createGain()
    this.sfxBus.connect(this.master)
    this.roomSend = ctx.createGain()
    this.roomSend.connect(this.roomVerb)
    roomOut.connect(this.sfxBus)
    this.ambBus = ctx.createGain()
    this.ambBus.connect(this.master)
    this.musicBus = ctx.createGain()
    this.musicBus.connect(this.master)
    const musicDry = ctx.createGain()
    musicDry.gain.value = 0.75
    const musicSend = ctx.createGain()
    musicSend.gain.value = 0.42
    const musicIn = ctx.createGain()
    musicIn.connect(musicDry)
    musicIn.connect(musicSend)
    musicDry.connect(this.musicBus)
    musicSend.connect(this.hallVerb)
    this.hallVerb.connect(this.musicBus)

    this.music = new Music(ctx, musicIn)
    this.applyLevels()
    this.startAmbience()
    this.music.start(4)
    this.setWeather(this.weather, true)
  }

  get unlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running'
  }

  setLevels(l: SoundLevels): void {
    this.levels = { ...l }
    this.applyLevels()
  }

  /** Paused: effects stop and the room goes quieter; the music plays on. */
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
    const curve = (v: number) => v * v // closer to how loudness is heard
    this.master.gain.setTargetAtTime(curve(this.levels.master), t, 0.05)
    this.sfxBus.gain.setTargetAtTime(curve(this.levels.effects), t, 0.05)
    this.ambBus.gain.setTargetAtTime(curve(this.levels.ambience) * (this.paused ? 0.55 : 1), t, 0.2)
    this.musicBus.gain.setTargetAtTime(curve(this.levels.music) * 2, t, 0.3)
    if (this.music) this.music.enabled = this.levels.music > 0.01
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
    let tail: AudioNode = g
    if (env.pan) {
      const p = ctx.createStereoPanner()
      p.pan.value = Math.max(-1, Math.min(1, env.pan))
      g.connect(p)
      tail = p
    }
    tail.connect(bus)
    // Effects get a little of the room by default.
    const wet = env.wet ?? (bus === this.sfxBus ? 0.18 : 0)
    if (wet > 0) {
      const s = ctx.createGain()
      s.gain.value = wet
      tail.connect(s)
      s.connect(this.roomSend)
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

  /** Noise chopped by a fast square wave: tape pulling off a roll, a ratchet. */
  private ratchet(env: Env & { freq: number; q?: number; to?: number; rate: number; rateTo?: number }): void {
    const ctx = this.ctx!
    const { node, t } = this.out(env)
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const f = ctx.createBiquadFilter()
    f.type = 'bandpass'
    const end = t + (env.attack ?? 0.004) + env.decay
    f.frequency.setValueAtTime(env.freq, t)
    if (env.to) f.frequency.exponentialRampToValueAtTime(env.to, end)
    f.Q.value = env.q ?? 2
    const chop = ctx.createGain()
    chop.gain.value = 0.5
    const lfo = ctx.createOscillator()
    lfo.type = 'square'
    lfo.frequency.setValueAtTime(env.rate, t)
    if (env.rateTo) lfo.frequency.exponentialRampToValueAtTime(env.rateTo, end)
    const depth = ctx.createGain()
    depth.gain.value = 0.5
    lfo.connect(depth)
    depth.connect(chop.gain)
    src.connect(f)
    f.connect(chop)
    chop.connect(node)
    src.start(t, Math.random())
    lfo.start(t)
    src.stop(end + 0.05)
    lfo.stop(end + 0.05)
  }

  /** A note on the music's electric piano, through the effects bus. */
  private chime(midi: number, delay: number, vel: number, pan = 0): void {
    const ctx = this.ctx!
    const g = ctx.createGain()
    g.gain.value = 1.2
    const p = ctx.createStereoPanner()
    p.pan.value = pan
    g.connect(p)
    p.connect(this.sfxBus)
    const s = ctx.createGain()
    s.gain.value = 0.35
    p.connect(s)
    s.connect(this.roomSend)
    epNote(ctx, g, midi, ctx.currentTime + delay, vel, 1.2)
  }

  // ── Effects ─────────────────────────────────────────────────

  play(name: SfxName, opts: { pan?: number; gain?: number } = {}): void {
    if (!this.ctx || this.ctx.state !== 'running') return
    if (this.paused && name !== 'ui' && name !== 'menuOpen' && name !== 'menuClose' && name !== 'cash' && name !== 'stamp') return
    // Rapid repeats (dragging copper across many pads) are thinned out.
    const now = this.ctx.currentTime
    const min = name === 'wire' || name === 'unwire' || name === 'step' || name === 'type' ? 0.045 : 0.02
    if (now - (this.lastPlayed.get(name) ?? -1) < min) return
    this.lastPlayed.set(name, now)
    const k = (opts.gain ?? 1) * (TRIM[name] ?? 1)
    const pan = opts.pan
    const r = (a: number, b: number) => a + Math.random() * (b - a)
    /** Slight random pitch, so no two clicks are identical. */
    const v = (f: number, amt = 0.06) => f * (1 + (Math.random() - 0.5) * amt)
    switch (name) {
      case 'pick':
        // Plastic lead-legs lifted out of a bin.
        this.noise({ freq: v(3400), q: 3, decay: 0.03, gain: 0.22 * k, pan })
        this.noise({ freq: v(5200), q: 6, decay: 0.02, gain: 0.1 * k, delay: r(0.02, 0.04), pan })
        this.tone(v(1600), { to: 1150, decay: 0.03, gain: 0.04 * k, pan })
        break
      case 'place':
        // Legs through the board, a soft seat, a tiny solder kiss.
        this.noise({ freq: v(2600), q: 2.5, decay: 0.025, gain: 0.32 * k, pan })
        this.tone(v(190), { to: 125, decay: 0.07, gain: 0.2 * k, pan })
        this.tone(v(1050), { decay: 0.025, gain: 0.04 * k, pan, delay: 0.012 })
        this.noise({ filter: 'highpass', freq: 4500, attack: 0.02, decay: 0.12, gain: 0.035 * k, delay: 0.07, pan })
        break
      case 'return':
        // Dropped back among its friends in the bin.
        for (let i = 0; i < 4; i++) this.noise({ freq: r(2400, 4600), q: 5, decay: r(0.015, 0.03), gain: r(0.08, 0.16) * k, delay: i * r(0.022, 0.05), pan })
        break
      case 'rotate':
        this.noise({ freq: v(4800), q: 6, decay: 0.014, gain: 0.1 * k, pan })
        this.noise({ freq: v(3600), q: 6, decay: 0.012, gain: 0.06 * k, delay: 0.03, pan })
        break
      case 'wire': {
        // Iron on copper: a crackly hiss and a faint tick as the trace lands.
        const n = 3 + Math.floor(Math.random() * 3)
        for (let i = 0; i < n; i++) this.noise({ filter: 'highpass', freq: r(3500, 6500), decay: r(0.01, 0.03), gain: r(0.03, 0.07) * k, delay: r(0, 0.11), pan })
        this.noise({ filter: 'highpass', freq: 4200, attack: 0.015, decay: r(0.1, 0.16), gain: 0.04 * k, pan })
        this.noise({ freq: v(1900), q: 6, decay: 0.018, gain: 0.1 * k, pan })
        break
      }
      case 'unwire':
        this.noise({ freq: v(1300), q: 4, decay: 0.035, gain: 0.09 * k, to: 700, pan })
        break
      case 'cut':
        // Blade through copper.
        this.noise({ freq: v(6800), q: 4, decay: 0.045, gain: 0.18 * k, to: 3200, pan })
        this.noise({ freq: v(2200), q: 3, decay: 0.02, gain: 0.12 * k, delay: 0.03, pan })
        break
      case 'knife':
        // Picked up: a small metallic shing.
        this.noise({ freq: 5600, q: 12, decay: 0.1, gain: 0.09 * k, to: 7600, pan })
        this.tone(v(4300), { decay: 0.22, gain: 0.012 * k, delay: 0.03, pan })
        break
      case 'paperUp':
        this.crinkle(6, 0.18, 0.14 * k, pan, true)
        break
      case 'paperDown':
        this.crinkle(4, 0.12, 0.11 * k, pan, false)
        this.noise({ filter: 'lowpass', freq: 600, decay: 0.05, gain: 0.08 * k, delay: 0.1, pan })
        break
      case 'stamp':
        // Rubber stamp: a padded thump and a little ink-pad squelch.
        this.tone(v(150), { to: 85, decay: 0.09, gain: 0.3 * k, pan })
        this.noise({ filter: 'lowpass', freq: 1000, decay: 0.045, gain: 0.24 * k, pan })
        this.noise({ freq: 2200, q: 1.5, decay: 0.03, gain: 0.05 * k, delay: 0.05, pan })
        break
      case 'type':
        // Pen on paper: a short scribble.
        this.noise({ freq: r(2600, 4200), q: 5, attack: 0.008, decay: r(0.04, 0.07), gain: 0.08 * k, to: r(2000, 5000), pan })
        this.noise({ freq: r(1800, 2600), q: 4, attack: 0.01, decay: 0.03, gain: 0.05 * k, delay: 0.03, pan })
        break
      case 'blank':
        // A blank slapped down from the stack.
        this.noise({ filter: 'lowpass', freq: 1500, decay: 0.06, gain: 0.3 * k, pan })
        this.tone(v(260), { to: 170, decay: 0.05, gain: 0.1 * k, pan })
        this.noise({ freq: 3500, q: 2, decay: 0.03, gain: 0.06 * k, delay: 0.02, pan })
        break
      case 'boardUp':
        this.noise({ freq: 500, q: 0.9, attack: 0.06, decay: 0.22, gain: 0.1 * k, to: 1400, pan })
        this.noise({ freq: v(3000), q: 4, decay: 0.02, gain: 0.08 * k, pan })
        break
      case 'boxDrop':
        this.noise({ filter: 'lowpass', freq: 700, decay: 0.14, gain: 0.34 * k, pan })
        this.tone(v(105), { to: 65, decay: 0.14, gain: 0.24 * k, pan })
        break
      case 'boxFold':
        // Two cardboard flaps, then the other two.
        for (const [d, g] of [
          [0, 0.24],
          [0.16, 0.2],
          [0.32, 0.22],
          [0.46, 0.18],
        ] as const) {
          this.noise({ filter: 'lowpass', freq: r(700, 1100), attack: 0.015, decay: 0.08, gain: g * k, delay: d, pan })
          this.noise({ freq: r(1800, 2600), q: 2, decay: 0.03, gain: 0.04 * k, delay: d + 0.02, pan })
        }
        break
      case 'tape':
        // Tape pulled off the gun: a ratcheting screech that rises, then the cut.
        this.ratchet({ freq: 1500, to: 3400, q: 4, attack: 0.03, decay: 0.42, gain: 0.2 * k, rate: 55, rateTo: 95, pan })
        this.noise({ freq: 5200, q: 2, decay: 0.03, gain: 0.12 * k, delay: 0.47, pan })
        this.tone(220, { decay: 0.04, gain: 0.05 * k, delay: 0.47, pan })
        break
      case 'printer':
        // Little thermal label printer: stepper whine and paper feed.
        this.ratchet({ freq: 2400, q: 3, attack: 0.03, decay: 0.4, gain: 0.07 * k, rate: 140, pan })
        this.tone(880, { type: 'triangle', attack: 0.03, decay: 0.4, gain: 0.015 * k, to: 920, pan })
        this.noise({ freq: 4800, q: 3, decay: 0.03, gain: 0.08 * k, delay: 0.44, pan })
        break
      case 'cash':
        // The till: key clunk, drawer rolling out, the bell.
        this.noise({ filter: 'lowpass', freq: 1400, decay: 0.05, gain: 0.25 * k })
        this.noise({ freq: 600, q: 1.2, attack: 0.05, decay: 0.18, gain: 0.12 * k, to: 300, delay: 0.06 })
        this.tone(2093, { decay: 1.1, gain: 0.1 * k, delay: 0.1, wet: 0.35 })
        this.tone(2093 * 2.76, { decay: 0.4, gain: 0.025 * k, delay: 0.1 })
        this.tone(2637, { decay: 0.9, gain: 0.06 * k, delay: 0.1 })
        this.noise({ filter: 'lowpass', freq: 500, decay: 0.08, gain: 0.22 * k, delay: 0.26 })
        break
      case 'delivery':
        // The shop door's bell, then a parcel set down.
        for (let i = 0; i < 4; i++) {
          const f = r(2500, 3200)
          this.tone(f, { decay: r(0.35, 0.6), gain: 0.06 * k, delay: i * r(0.05, 0.09), pan: -0.45, wet: 0.4 })
          this.tone(f * 1.51, { decay: 0.2, gain: 0.02 * k, delay: i * 0.07, pan: -0.45 })
        }
        this.noise({ filter: 'lowpass', freq: 500, decay: 0.12, gain: 0.18 * k, delay: 0.7, pan: -0.4 })
        this.tone(90, { decay: 0.1, gain: 0.12 * k, delay: 0.7, pan: -0.4 })
        break
      case 'order':
        // A new note slides in: paper, then a soft two-note hello.
        this.crinkle(3, 0.1, 0.08 * k, 0.3, true)
        this.chime(76, 0.12, 0.35, 0.3)
        this.chime(81, 0.26, 0.3, 0.3)
        break
      case 'valid':
        // The checklist goes green.
        this.chime(72, 0, 0.45, pan ?? 0)
        this.chime(76, 0.09, 0.42, pan ?? 0)
        this.chime(79, 0.18, 0.4, pan ?? 0)
        this.chime(84, 0.3, 0.32, pan ?? 0)
        break
      case 'unlock':
        this.chime(67, 0, 0.4)
        this.chime(72, 0.12, 0.42)
        this.chime(76, 0.24, 0.42)
        this.chime(79, 0.36, 0.45)
        this.chime(84, 0.6, 0.35)
        break
      case 'error':
        // A soft wooden "nope": two low knocks, falling.
        this.tone(v(330), { type: 'triangle', to: 300, decay: 0.07, gain: 0.1 * k, pan })
        this.tone(v(247), { type: 'triangle', to: 225, decay: 0.1, gain: 0.1 * k, delay: 0.09, pan })
        this.noise({ filter: 'lowpass', freq: 800, decay: 0.03, gain: 0.06 * k, pan })
        break
      case 'pop':
        // An LED giving up: a pop and a little smoke hiss.
        this.noise({ filter: 'highpass', freq: 1500, decay: 0.035, gain: 0.32 * k, pan })
        this.tone(v(900), { to: 300, decay: 0.05, gain: 0.08 * k, pan })
        this.noise({ filter: 'highpass', freq: 5200, attack: 0.04, decay: 0.5, gain: 0.04 * k, delay: 0.03, pan })
        break
      case 'zap':
        for (let i = 0; i < 4; i++) this.noise({ filter: 'highpass', freq: r(2000, 5000), decay: r(0.01, 0.04), gain: r(0.08, 0.18) * k, delay: r(0, 0.12), pan })
        this.tone(100, { type: 'sawtooth', decay: 0.14, gain: 0.04 * k, pan })
        break
      case 'ui':
        this.noise({ freq: 3200, q: 4, decay: 0.018, gain: 0.1 * k, wet: 0 })
        this.tone(1250, { decay: 0.03, gain: 0.025 * k, wet: 0 })
        break
      case 'menuOpen':
        this.crinkle(3, 0.08, 0.06 * k, 0, true)
        this.chime(64, 0.02, 0.25)
        this.chime(71, 0.1, 0.22)
        break
      case 'menuClose':
        this.chime(71, 0, 0.22)
        this.chime(64, 0.08, 0.24)
        break
      case 'step': {
        // Footsteps on old floorboards, a little left and right.
        const side = pan ?? (Math.random() < 0.5 ? -0.12 : 0.12)
        this.noise({ filter: 'lowpass', freq: r(220, 340), decay: 0.09, gain: 0.3 * k, pan: side, wet: 0.25 })
        this.tone(v(72, 0.2), { decay: 0.06, gain: 0.12 * k, pan: side })
        this.noise({ freq: r(800, 1300), q: 3, decay: 0.025, gain: 0.05 * k, delay: 0.015, pan: side })
        if (Math.random() < 0.12) this.creak(0.03 * k, side, 0.05)
        break
      }
      case 'sit':
        this.creak(0.06 * k, pan ?? 0, 0)
        this.noise({ filter: 'lowpass', freq: 300, decay: 0.12, gain: 0.18 * k, delay: 0.16, pan })
        break
    }
  }

  /** Paper handling: a cluster of short crisp crackles. */
  private crinkle(n: number, span: number, gain: number, pan: number | undefined, rising: boolean): void {
    for (let i = 0; i < n; i++) {
      const at = (i / n) * span + Math.random() * 0.02
      const f = (rising ? 1800 + i * 450 : 3600 - i * 450) * (0.85 + Math.random() * 0.3)
      this.noise({ freq: f, q: 1.4, attack: 0.004, decay: 0.02 + Math.random() * 0.035, gain: gain * (0.6 + Math.random() * 0.6), delay: at, pan })
    }
    this.noise({ freq: rising ? 2400 : 2000, q: 0.7, attack: 0.03, decay: span, gain: gain * 0.35, pan })
  }

  /** Wood creak: a rough resonant squeak. */
  private creak(gain: number, pan: number, delay: number): void {
    const f = 380 + Math.random() * 300
    for (let i = 0; i < 6; i++) {
      this.noise({ freq: f * (1 + i * 0.04), q: 18, attack: 0.01, decay: 0.035, gain, delay: delay + i * 0.03, pan })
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
      gain.gain.linearRampToValueAtTime(0.016, t + 0.02)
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
    const src = ctx.createBufferSource()
    src.buffer = brownNoise(ctx, 4)
    src.loop = true
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 420
    const g = ctx.createGain()
    g.gain.value = 0.1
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
        const rainy = this.weather === 'rainy'
        if (rainy || Math.random() < 0.65) this.carPass(rainy)
        else this.birds()
      }
      this.scheduleStreet()
    }, wait)
  }

  private carPass(wet: boolean): void {
    const ctx = this.ctx!
    const t = ctx.currentTime
    const dur = 3.5 + Math.random() * 2.5
    const dir = Math.random() < 0.5 ? -1 : 1
    const layer = (filter: BiquadFilterType, f0: number, f1: number, gain: number) => {
      const src = ctx.createBufferSource()
      src.buffer = this.noiseBuf
      src.loop = true
      const f = ctx.createBiquadFilter()
      f.type = filter
      f.frequency.setValueAtTime(f0, t)
      f.frequency.linearRampToValueAtTime(f1, t + dur * 0.5)
      f.frequency.linearRampToValueAtTime(f0, t + dur)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.5)
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
      const p = ctx.createStereoPanner()
      p.pan.setValueAtTime(-0.8 * dir, t)
      p.pan.linearRampToValueAtTime(0.8 * dir, t + dur)
      src.connect(f)
      f.connect(g)
      g.connect(p)
      p.connect(this.ambBus)
      src.start(t)
      src.stop(t + dur + 0.1)
    }
    layer('lowpass', 220, 650, 0.08)
    // Tyres on a wet road hiss.
    if (wet) layer('bandpass', 1800, 3200, 0.05)
  }

  private birds(): void {
    const n = 2 + Math.floor(Math.random() * 4)
    const pan = Math.random() * 1.2 - 0.6
    const base = 2800 + Math.random() * 1600
    for (let i = 0; i < n; i++) {
      const f = base * (0.9 + Math.random() * 0.25)
      this.tone(f, { to: f * (Math.random() < 0.5 ? 1.35 : 0.75), attack: 0.01, decay: 0.08, gain: 0.022, delay: i * (0.12 + Math.random() * 0.1), pan }, this.ambBus)
    }
  }

  // ── Rain ────────────────────────────────────────────────────

  setWeather(w: Weather, immediate = false): void {
    this.weather = w
    if (!this.ctx) return
    const t = this.ctx.currentTime
    if (w === 'rainy' && !this.rain) this.rain = this.startRain()
    if (this.rain) {
      const target = w === 'rainy' ? 1 : 0.0001
      this.rain.gain.gain.cancelScheduledValues(t)
      this.rain.gain.gain.setValueAtTime(Math.max(0.0001, this.rain.gain.gain.value), t)
      this.rain.gain.gain.exponentialRampToValueAtTime(target, t + (immediate ? 0.3 : 3))
      if (w !== 'rainy') {
        const r = this.rain
        this.rain = null
        setTimeout(() => r.stop(), immediate ? 500 : 3300)
      }
    }
  }

  /** Steady rain heard through the glass, pattering drops and the odd drip. */
  private startRain(): { gain: GainNode; stop: () => void } {
    const ctx = this.ctx!
    const gain = ctx.createGain()
    gain.gain.value = 0.0001
    gain.connect(this.ambBus)
    const sources: AudioScheduledSourceNode[] = []

    // Hiss: the rain itself, softened by the window.
    const hiss = ctx.createBufferSource()
    hiss.buffer = this.noiseBuf
    hiss.loop = true
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 900
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 5200
    const hg = ctx.createGain()
    hg.gain.value = 0.05
    hiss.connect(hp)
    hp.connect(lp)
    lp.connect(hg)
    hg.connect(gain)
    // Body: rain on the road and the roof, slowly swelling.
    const body = ctx.createBufferSource()
    body.buffer = brownNoise(ctx, 5)
    body.loop = true
    const bp = ctx.createBiquadFilter()
    bp.type = 'lowpass'
    bp.frequency.value = 700
    const bg = ctx.createGain()
    bg.gain.value = 0.12
    const lfo = ctx.createOscillator()
    lfo.frequency.value = 0.07
    const lfoG = ctx.createGain()
    lfoG.gain.value = 0.035
    lfo.connect(lfoG)
    lfoG.connect(bg.gain)
    body.connect(bp)
    bp.connect(bg)
    bg.connect(gain)
    for (const s of [hiss, body, lfo]) {
      s.start()
      sources.push(s)
    }

    // Patter on the glass and drips off the gutter, scheduled at random.
    let alive = true
    const patter = () => {
      if (!alive) return
      if (ctx.state === 'running') {
        const t = ctx.currentTime
        for (let i = 0; i < 4; i++) {
          if (Math.random() < 0.7) this.drop(gain, t + Math.random() * 0.25)
        }
        if (Math.random() < 0.06) this.drip(gain, t + Math.random() * 0.2)
      }
      window.setTimeout(patter, 250)
    }
    patter()
    // Distant thunder, rarely.
    const thunder = () => {
      if (!alive) return
      if (ctx.state === 'running' && Math.random() < 0.5) this.thunder(gain)
      window.setTimeout(thunder, 60000 + Math.random() * 90000)
    }
    window.setTimeout(thunder, 25000 + Math.random() * 30000)

    return {
      gain,
      stop: () => {
        alive = false
        for (const s of sources) s.stop()
        gain.disconnect()
      },
    }
  }

  private drop(out: GainNode, t: number): void {
    const ctx = this.ctx!
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const f = ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.value = 2000 + Math.random() * 4500
    f.Q.value = 2.5
    const g = ctx.createGain()
    const peak = 0.02 + Math.random() * 0.05
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(peak, t + 0.002)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.012 + Math.random() * 0.02)
    const p = ctx.createStereoPanner()
    p.pan.value = Math.random() * 1.6 - 0.8
    src.connect(f)
    f.connect(g)
    g.connect(p)
    p.connect(out)
    src.start(t, Math.random() * 1.5)
    src.stop(t + 0.05)
  }

  private drip(out: GainNode, t: number): void {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    const f = 1200 + Math.random() * 1200
    o.frequency.setValueAtTime(f, t)
    o.frequency.exponentialRampToValueAtTime(f * 1.8, t + 0.05)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.03, t + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
    const p = ctx.createStereoPanner()
    p.pan.value = Math.random() < 0.5 ? -0.6 : 0.6
    o.connect(g)
    g.connect(p)
    p.connect(out)
    o.start(t)
    o.stop(t + 0.12)
  }

  private thunder(out: GainNode): void {
    const ctx = this.ctx!
    const t = ctx.currentTime
    const dur = 4 + Math.random() * 3
    const src = ctx.createBufferSource()
    src.buffer = brownNoise(ctx, Math.ceil(dur) + 1)
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(180, t)
    lp.frequency.exponentialRampToValueAtTime(70, t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.8)
    g.gain.exponentialRampToValueAtTime(0.25, t + 1.8)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    src.connect(lp)
    lp.connect(g)
    g.connect(out)
    src.start(t)
    src.stop(t + dur + 0.1)
  }

  /** Debug: loudness of the mix over a stretch of time (RMS and peak, linear). */
  async measure(ms: number): Promise<{ rms: number; peak: number }> {
    if (!this.ctx) return { rms: 0, peak: 0 }
    // A script tap sees every sample, even when the page is busy.
    const sp = this.ctx.createScriptProcessor(4096, 2, 1)
    let sum = 0
    let n = 0
    let peak = 0
    sp.onaudioprocess = (e) => {
      for (let ch = 0; ch < e.inputBuffer.numberOfChannels; ch++) {
        const d = e.inputBuffer.getChannelData(ch)
        for (let i = 0; i < d.length; i++) {
          const x = d[i]
          sum += x * x
          if (Math.abs(x) > peak) peak = Math.abs(x)
        }
        n += d.length
      }
    }
    this.master.connect(sp)
    sp.connect(this.ctx.destination)
    await new Promise((r) => setTimeout(r, ms))
    this.master.disconnect(sp)
    sp.disconnect()
    return { rms: Math.sqrt(sum / Math.max(1, n)), peak }
  }

  dispose(): void {
    if (this.ambTimer) clearTimeout(this.ambTimer)
    this.music?.stop()
    void this.ctx?.close()
  }
}

/** Stereo reverb tail: decaying noise, darker as it fades. */
function impulse(ctx: BaseAudioContext, seconds: number, decay: number, damp: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let lp = 0
    for (let i = 0; i < len; i++) {
      const x = i / len
      // One-pole lowpass that closes over time: high frequencies die first.
      const a = Math.exp((-2 * Math.PI * damp * (1 - 0.8 * x)) / ctx.sampleRate)
      lp = (1 - a) * (Math.random() * 2 - 1) + a * lp
      d[i] = lp * Math.pow(1 - x, decay) * (i < 40 ? i / 40 : 1)
    }
  }
  return buf
}

function brownNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let last = 0
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
      d[i] = last * 3.2
    }
    // Cross-fade the ends so the loop has no click.
    const fade = Math.min(4000, len / 4)
    for (let i = 0; i < fade; i++) {
      const k = i / fade
      d[i] = d[i] * k + d[len - fade + i] * (1 - k)
    }
  }
  return buf
}
