/**
 * Settings — the player's preferences, remembered between visits.
 *
 * Saved in the browser's localStorage (a small key/value store each website
 * gets). Wrapped in try/catch because some browsers block storage in private
 * mode; the app then simply uses the defaults.
 */
const KEY = 'infinite-worlds:settings';

const DEFAULTS = {
  /** Dim the edges of your view while gliding in VR (off by default). */
  vignette: false,
  /** 'auto' | 'low' | 'medium' | 'high' */
  graphics: 'auto',
  /** Smooth thumbstick walking in VR (otherwise teleport only). */
  smoothLocomotion: true,
  /** 0..1 */
  soundVolume: 0.9,
  musicVolume: 0.6,
};

export class Settings {
  constructor() {
    this.values = { ...DEFAULTS };
    try {
      Object.assign(this.values, JSON.parse(localStorage.getItem(KEY) || '{}'));
    } catch {
      /* storage unavailable: keep defaults */
    }
    this.listeners = new Set();
  }

  get(key) {
    return this.values[key];
  }

  set(key, value) {
    if (this.values[key] === value) return;
    this.values[key] = value;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.values));
    } catch {
      /* ignore */
    }
    for (const fn of this.listeners) fn(key, value);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
