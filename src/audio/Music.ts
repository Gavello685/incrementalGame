/**
 * Generative background music: slow, soft electric piano over a warm pad
 * and a round bass, in the spirit of a lazy afternoon in a workshop.
 *
 * It plays in "pieces" of 16 bars (a four-chord progression, each chord held
 * for two bars, played twice), then leaves 20–40 s of quiet for the room and
 * the street before the next piece starts in another key with another
 * progression. Chords are voiced close together and led smoothly from one
 * to the next; the melody is sparse, pentatonic, mostly stepwise, and only
 * answers in the second half of each phrase. Nothing is louder than the
 * shop's own sounds.
 */

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

const QUALITY: Record<string, number[]> = {
  maj9: [0, 4, 7, 11, 14],
  maj7: [0, 4, 7, 11],
  m9: [0, 3, 7, 10, 14],
  m7: [0, 3, 7, 10],
  m6: [0, 3, 7, 9],
  sus9: [0, 5, 7, 10, 14],
  add9: [0, 4, 7, 14],
}

/** Degree (semitones above the key) and chord quality. */
type Chord = [number, keyof typeof QUALITY]

const PROGRESSIONS: Chord[][] = [
  [[0, 'maj9'], [9, 'm9'], [5, 'maj9'], [7, 'sus9']], // I  vi IV V
  [[0, 'maj9'], [4, 'm7'], [5, 'maj9'], [5, 'm6']], // I  iii IV iv
  [[9, 'm9'], [5, 'maj9'], [0, 'add9'], [7, 'sus9']], // vi IV I  V
  [[0, 'maj9'], [2, 'm9'], [4, 'm7'], [5, 'maj9']], // I  ii iii IV
  [[5, 'maj9'], [7, 'sus9'], [4, 'm7'], [9, 'm9']], // IV V  iii vi
  [[0, 'maj7'], [5, 'maj9'], [2, 'm9'], [7, 'sus9']], // I  IV ii V
]

/** Key roots as MIDI notes in the bass octave (E♭2 … A2). */
const KEYS = [39, 41, 43, 44, 45, 38]
const PENTA = [0, 2, 4, 7, 9]

const BPM = 64
const BEAT = 60 / BPM
const BAR = BEAT * 4

interface Ev {
  t: number
  run: (t: number) => void
}

export class Music {
  private ctx: BaseAudioContext
  private out: AudioNode
  private timer: number | null = null
  private queue: Ev[] = []
  private nextPieceAt = 0
  private lastKey = -1
  private lastProg = -1
  private voicing: number[] = [60, 64, 67, 71]
  private melodyNote = 76
  enabled = true

  constructor(ctx: BaseAudioContext, out: AudioNode) {
    this.ctx = ctx
    this.out = out
  }

  start(delay = 3): void {
    if (this.timer !== null) return
    this.nextPieceAt = this.ctx.currentTime + delay
    this.timer = window.setInterval(() => this.tick(), 120)
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
    this.queue = []
  }

  /** Schedule anything due within the next half second. */
  private tick(): void {
    const now = this.ctx.currentTime
    const horizon = now + 0.5
    if (this.queue.length === 0 && now >= this.nextPieceAt - 0.5) {
      if (this.enabled) this.composePiece(Math.max(now + 0.1, this.nextPieceAt))
      else this.nextPieceAt = now + 5
    }
    this.queue.sort((a, b) => a.t - b.t)
    while (this.queue.length && this.queue[0].t < horizon) {
      const ev = this.queue.shift()!
      if (ev.t >= now - 0.05 && this.enabled) ev.run(Math.max(ev.t, now))
    }
  }

  private at(t: number, run: (t: number) => void): void {
    this.queue.push({ t, run })
  }

  private composePiece(t0: number): void {
    const r = Math.random
    let key = KEYS[Math.floor(r() * KEYS.length)]
    if (key === this.lastKey) key = KEYS[(KEYS.indexOf(key) + 2) % KEYS.length]
    this.lastKey = key
    let pi = Math.floor(r() * PROGRESSIONS.length)
    if (pi === this.lastProg) pi = (pi + 1) % PROGRESSIONS.length
    this.lastProg = pi
    const prog = PROGRESSIONS[pi]
    const repeats = 2
    let t = t0
    for (let rep = 0; rep < repeats; rep++) {
      prog.forEach((chord, ci) => {
        const voicing = this.voice(key, chord)
        const bass = key + chord[0] - (key + chord[0] > 47 ? 12 : 0)
        const start = t
        const phraseHalf = ci >= 2 // melody answers in the back half
        const last = rep === repeats - 1 && ci === prog.length - 1
        // Bass: a round root, again softly halfway.
        this.at(start, (tt) => this.bass(bass, tt, 0.9))
        if (r() < 0.6) this.at(start + BAR, (tt) => this.bass(bass, tt, 0.55))
        // Pad under the whole chord.
        this.at(start, (tt) => this.pad(voicing, tt, BAR * 2))
        // Rolled chord, low to high.
        this.at(start, (tt) => voicing.forEach((n, i) => this.ep(n, tt + i * (0.045 + r() * 0.03), 0.42 + r() * 0.12)))
        // A few softer re-strikes.
        if (r() < 0.65) {
          const upper = voicing.slice(-3)
          this.at(start + BAR, (tt) => upper.forEach((n, i) => this.ep(n, tt + i * 0.05, 0.26 + r() * 0.08)))
        }
        if (r() < 0.35) this.at(start + BEAT * 2.5, (tt) => this.ep(voicing[1 + Math.floor(r() * (voicing.length - 1))], tt, 0.22))
        // Melody: sparse, mostly stepwise, over the second half of each phrase.
        if (phraseHalf || (rep === 1 && r() < 0.5)) {
          let beat = 0
          while (beat < 8) {
            const play = r() < (beat % 2 === 0 ? 0.5 : 0.22)
            if (play) {
              const note = this.nextMelody(key, voicing)
              const vel = 0.3 + r() * 0.15
              this.at(start + beat * BEAT + (r() - 0.5) * 0.03, (tt) => this.ep(note, tt, vel, 1.15))
            }
            beat += r() < 0.3 ? 0.5 : 1
          }
        }
        // End on a long, quiet chord.
        if (last) this.at(start + BAR * 2, (tt) => voicing.forEach((n, i) => this.ep(n, tt + i * 0.08, 0.3)))
        t += BAR * 2
      })
    }
    this.nextPieceAt = t + BAR * 2 + 20 + r() * 20
  }

  /** Chord tones (root left to the bass) placed near the last voicing. */
  private voice(key: number, [deg, q]: Chord): number[] {
    const centre = this.voicing.reduce((a, b) => a + b, 0) / this.voicing.length
    const target = 0.7 * centre + 0.3 * 64 // drift back to the middle
    const tones = QUALITY[q].slice(1).map((iv) => key + deg + iv)
    const placed = tones.map((n) => {
      let best = n
      for (let o = -4; o <= 4; o++) {
        const c = n + o * 12
        if (Math.abs(c - target) < Math.abs(best - target)) best = c
      }
      return Math.min(77, Math.max(53, best))
    })
    const out = [...new Set(placed)].sort((a, b) => a - b)
    this.voicing = out
    return out
  }

  private nextMelody(key: number, voicing: number[]): number {
    const pool: number[] = []
    for (let m = 70; m <= 86; m++) {
      const pc = (((m - key) % 12) + 12) % 12
      if (PENTA.includes(pc)) pool.push(m)
    }
    const r = Math.random()
    const idx = pool.findIndex((m) => m >= this.melodyNote)
    let i = idx < 0 ? pool.length - 1 : idx
    // Mostly a step, sometimes a leap, gently pulled toward the middle.
    const step = r < 0.55 ? 1 : r < 0.85 ? 2 : 3
    const dir = this.melodyNote > 80 ? -1 : this.melodyNote < 74 ? 1 : Math.random() < 0.5 ? -1 : 1
    i = Math.max(0, Math.min(pool.length - 1, i + dir * step))
    let note = pool[i]
    // Avoid a semitone rub against the chord.
    if (voicing.some((v) => Math.abs(((note - v) % 12 + 12) % 12) === 1)) note = pool[Math.max(0, i - 1)]
    this.melodyNote = note
    return note
  }

  // ── Voices ──────────────────────────────────────────────────

  /** Soft electric piano: a sine carrier with a decaying FM bark, filtered. */
  ep(midi: number, t: number, vel: number, len = 1): void {
    epNote(this.ctx, this.out, midi, t, vel, len)
  }

  private bass(midi: number, t: number, vel: number): void {
    const ctx = this.ctx
    const f = midiHz(midi)
    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.value = f
    const o2 = ctx.createOscillator()
    o2.type = 'triangle'
    o2.frequency.value = f * 2
    const g2 = ctx.createGain()
    g2.gain.value = 0.18
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 320
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.2 * vel, t + 0.06)
    g.gain.exponentialRampToValueAtTime(0.0001, t + BAR * 1.9)
    o.connect(lp)
    o2.connect(g2)
    g2.connect(lp)
    lp.connect(g)
    g.connect(this.out)
    o.start(t)
    o2.start(t)
    o.stop(t + BAR * 2)
    o2.stop(t + BAR * 2)
  }

  private pad(notes: number[], t: number, dur: number): void {
    const ctx = this.ctx
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 900
    lp.Q.value = 0.4
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.022, t + 1.6)
    g.gain.setValueAtTime(0.022, t + dur - 0.4)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 2.2)
    lp.connect(g)
    g.connect(this.out)
    for (const n of notes) {
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator()
        o.type = 'triangle'
        o.frequency.value = midiHz(n - 12)
        o.detune.value = det
        o.connect(lp)
        o.start(t)
        o.stop(t + dur + 2.4)
      }
    }
  }
}

/** The electric piano voice, shared with the shop's chimes. */
export function epNote(ctx: BaseAudioContext, out: AudioNode, midi: number, t: number, vel: number, len = 1): void {
  const f = midiHz(midi)
  const car = ctx.createOscillator()
  car.type = 'sine'
  car.frequency.value = f
  const mod = ctx.createOscillator()
  mod.type = 'sine'
  mod.frequency.value = f
  const modGain = ctx.createGain()
  modGain.gain.setValueAtTime(f * (0.9 + vel * 1.2), t)
  modGain.gain.exponentialRampToValueAtTime(f * 0.08, t + 0.9)
  mod.connect(modGain)
  modGain.connect(car.frequency)
  // A faint tine an octave and a fifth up, gone almost at once.
  const tine = ctx.createOscillator()
  tine.type = 'sine'
  tine.frequency.value = f * 3
  const tineGain = ctx.createGain()
  tineGain.gain.setValueAtTime(0.05 * vel, t)
  tineGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
  tine.connect(tineGain)

  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 1800 + vel * 1600
  const amp = ctx.createGain()
  const dur = Math.max(0.8, (3.6 - (midi - 60) * 0.05) * len)
  amp.gain.setValueAtTime(0.0001, t)
  amp.gain.linearRampToValueAtTime(0.16 * vel, t + 0.008)
  amp.gain.exponentialRampToValueAtTime(0.06 * vel, t + 0.35)
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  car.connect(lp)
  tineGain.connect(lp)
  lp.connect(amp)
  if ('createStereoPanner' in ctx) {
    const p = ctx.createStereoPanner()
    p.pan.value = Math.max(-0.5, Math.min(0.5, (midi - 64) / 36))
    amp.connect(p)
    p.connect(out)
  } else {
    amp.connect(out)
  }
  for (const o of [car, mod, tine]) {
    o.start(t)
    o.stop(t + dur + 0.05)
  }
}
