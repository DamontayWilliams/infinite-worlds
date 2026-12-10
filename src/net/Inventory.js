/**
 * Inventory — what a player is carrying. Pure data, so a server can own it.
 *
 * Items are referenced by type ID from ITEMS (below). Stacks hold a count up
 * to the item's `stack` limit. There is deliberately NO currency or anything
 * that could be bought or sold for real money: items are found and earned in
 * the world only.
 */
export const ITEMS = {
  'snow-globe-shard': { name: 'Snow-globe shard', stack: 10, note: 'Glints like a tiny winter.' },
  'coffee-bean': { name: 'Glowing coffee bean', stack: 50, note: 'Found where the coffee runs deep.' },
  'park-coin': { name: 'Old fountain coin', stack: 20, note: 'Someone made a wish with this.' },
  'marshmallow': { name: 'Marshmallow', stack: 20, note: 'Soft. Suspiciously sentient?' },
  'map-fragment': { name: 'Map fragment', stack: 1, note: 'Part of a map to somewhere smaller.' },
};

export class Inventory {
  constructor({ slots = 16, contents = [] } = {}) {
    this.slots = slots;
    this.stacks = contents.map((s) => ({ ...s }));
  }

  count(item) {
    return this.stacks.filter((s) => s.item === item).reduce((n, s) => n + s.count, 0);
  }

  has(item, count = 1) {
    return this.count(item) >= count;
  }

  /** Add items; returns how many didn't fit (0 = all added). */
  add(item, count = 1) {
    const def = ITEMS[item];
    if (!def) throw new Error(`Unknown item "${item}"`);
    let left = count;
    for (const s of this.stacks) {
      if (s.item !== item || left === 0) continue;
      const room = def.stack - s.count;
      const put = Math.min(room, left);
      s.count += put;
      left -= put;
    }
    while (left > 0 && this.stacks.length < this.slots) {
      const put = Math.min(def.stack, left);
      this.stacks.push({ item, count: put });
      left -= put;
    }
    return left;
  }

  /** Remove items if there are enough; returns true on success. */
  remove(item, count = 1) {
    if (!this.has(item, count)) return false;
    let left = count;
    for (let i = this.stacks.length - 1; i >= 0 && left > 0; i--) {
      const s = this.stacks[i];
      if (s.item !== item) continue;
      const take = Math.min(s.count, left);
      s.count -= take;
      left -= take;
      if (s.count === 0) this.stacks.splice(i, 1);
    }
    return true;
  }

  toJSON() {
    return { slots: this.slots, contents: this.stacks };
  }

  static fromJSON(data) {
    return new Inventory(data || {});
  }
}
