import { Inventory } from './Inventory.js';

/**
 * WorldState — what this player has done and found, kept between visits.
 *
 *  • discoveries: secrets found ("cafe-lumen/the-mug" — the hidden portal)
 *  • zones: places visited, with when
 *  • flags: any small fact a world wants to remember ("door 2B unlocked")
 *  • inventory: see Inventory.js
 *
 * Stored in this browser for now (localStorage). In the MMO the server owns
 * this record — a client can ask to change it, never change it directly —
 * so `save()` is the single place that would become a network call.
 */
const KEY = 'infinite-worlds:state';

export class WorldState {
  constructor(playerId) {
    this.playerId = playerId;
    this.discoveries = {};
    this.zones = {};
    this.flags = {};
    this.inventory = new Inventory();
    this.listeners = new Set();
    this.load();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  #changed(kind, key) {
    this.save();
    for (const fn of this.listeners) fn(kind, key);
  }

  /** Record a secret as found. Returns true the first time only. */
  discover(key) {
    if (this.discoveries[key]) return false;
    this.discoveries[key] = Date.now();
    this.#changed('discovery', key);
    return true;
  }

  hasDiscovered(key) {
    return !!this.discoveries[key];
  }

  visit(zone) {
    const first = !this.zones[zone];
    this.zones[zone] = { first: this.zones[zone]?.first || Date.now(), last: Date.now() };
    this.#changed('zone', zone);
    return first;
  }

  setFlag(key, value = true) {
    this.flags[key] = value;
    this.#changed('flag', key);
  }

  load() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!data || data.playerId !== this.playerId) return;
      this.discoveries = data.discoveries || {};
      this.zones = data.zones || {};
      this.flags = data.flags || {};
      this.inventory = Inventory.fromJSON(data.inventory);
    } catch {
      /* corrupted or blocked storage: start fresh */
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ playerId: this.playerId, discoveries: this.discoveries, zones: this.zones, flags: this.flags, inventory: this.inventory }));
    } catch {
      /* storage full or blocked: keep playing, just don't persist */
    }
  }
}
