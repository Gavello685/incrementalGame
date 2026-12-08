/**
 * Player settings (sound, graphics, controls), kept apart from the save so
 * "Start over" doesn't reset them.
 */

export type QualityChoice = 'auto' | 'low' | 'medium' | 'high' | 'ultra'
export type AaChoice = 'auto' | 'on' | 'off'
export type WeatherChoice = 'sunny' | 'rainy'

export interface Settings {
  sound: { master: number; effects: number; ambience: number; music: number; muteInBackground: boolean }
  world: { weather: WeatherChoice }
  graphics: { quality: QualityChoice; shadows: boolean; antialias: AaChoice; fov: number; showFps: boolean }
  controls: { sensitivity: number; invertY: boolean }
}

const KEY = 'blinky-bench-settings'

export function defaultSettings(): Settings {
  return {
    sound: { master: 0.8, effects: 0.9, ambience: 0.6, music: 0.5, muteInBackground: true },
    world: { weather: 'sunny' },
    graphics: { quality: 'auto', shadows: true, antialias: 'auto', fov: 60, showFps: false },
    controls: { sensitivity: 1, invertY: false },
  }
}

export function loadSettings(): Settings {
  const d = defaultSettings()
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return d
    const s = JSON.parse(raw) as Partial<Settings>
    return {
      sound: { ...d.sound, ...s.sound },
      world: { ...d.world, ...s.world },
      graphics: { ...d.graphics, ...s.graphics },
      controls: { ...d.controls, ...s.controls },
    }
  } catch {
    return d
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* storage may be full or blocked in an embed */
  }
}
