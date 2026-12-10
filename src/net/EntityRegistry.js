/**
 * EntityRegistry — the list of everything that exists, by ID.
 *
 * An entity is plain data: { id, kind, zone, x, y, z, yaw, owner, state }.
 * 3D objects (meshes) are *views* of entities, not the entities themselves:
 * the server only ever deals in this data; each client decides how to draw it.
 */
export class EntityRegistry {
  constructor() {
    this.entities = new Map();
    this.listeners = { add: new Set(), remove: new Set(), change: new Set() };
  }

  on(event, fn) {
    this.listeners[event].add(fn);
    return () => this.listeners[event].delete(fn);
  }

  add(entity) {
    const e = { y: 0, yaw: 0, state: {}, ...entity };
    this.entities.set(e.id, e);
    for (const fn of this.listeners.add) fn(e);
    return e;
  }

  get(id) {
    return this.entities.get(id) || null;
  }

  update(id, changes) {
    const e = this.entities.get(id);
    if (!e) return null;
    Object.assign(e, changes);
    for (const fn of this.listeners.change) fn(e, changes);
    return e;
  }

  remove(id) {
    const e = this.entities.get(id);
    if (!e) return;
    this.entities.delete(id);
    for (const fn of this.listeners.remove) fn(e);
  }

  /** Everything in one zone (optionally of one kind). */
  inZone(zone, kind = null) {
    const out = [];
    for (const e of this.entities.values()) if (e.zone === zone && (!kind || e.kind === kind)) out.push(e);
    return out;
  }

  /** Drop every entity of a zone (when you leave it). */
  clearZone(zone) {
    for (const e of [...this.entities.values()]) if (e.zone === zone) this.remove(e.id);
  }
}
