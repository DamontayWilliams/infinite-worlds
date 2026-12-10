import * as THREE from 'three';

/**
 * PortalSystem — answers "what portal is this pointer aimed at?"
 *
 * Desktop and VR both use *raycasting*: shoot an invisible line (a ray) from
 * the camera or from a controller and see what it hits first. Each input
 * device is a "pointer" with an id ('mouse', 'left', 'right'), so two
 * controllers can hover different things at the same time.
 */
export class PortalSystem {
  constructor() {
    this.world = null;
    this.hoverByPointer = new Map();
    this.raycaster = new THREE.Raycaster();
    this.listeners = new Set();
  }

  setWorld(world) {
    this.world = world;
    this.hoverByPointer.clear();
    this.#emit();
  }

  /** Return { portal, distance, point } for the nearest portal hit, or null. */
  raycast(raycaster) {
    if (!this.world || this.world.portals.length === 0) return null;
    const targets = this.world.portals.map((p) => p.hitTarget);
    const hits = raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;
    const hit = hits[0];
    // Is something solid (a wall, a building) in the way? Then you can't see it.
    if (this.world.occluders.length) {
      const far = raycaster.far;
      raycaster.far = hit.distance;
      const blocked = raycaster.intersectObjects(this.world.occluders, false).length > 0;
      raycaster.far = far;
      if (blocked) return null;
    }
    return { portal: hit.object.userData.portal, distance: hit.distance, point: hit.point };
  }

  /** Raycast from an origin along a direction (helper for controllers). */
  raycastFrom(origin, direction, far = 50) {
    this.raycaster.set(origin, direction);
    this.raycaster.far = far;
    return this.raycast(this.raycaster);
  }

  setHover(pointerId, portal) {
    const previous = this.hoverByPointer.get(pointerId) || null;
    if (previous === portal) return;
    if (portal) this.hoverByPointer.set(pointerId, portal);
    else this.hoverByPointer.delete(pointerId);

    if (this.world) {
      const hovered = new Set(this.hoverByPointer.values());
      for (const p of this.world.portals) p.setHovered(hovered.has(p));
    }
    this.#emit();
  }

  getHover(pointerId) {
    return this.hoverByPointer.get(pointerId) || null;
  }

  /** Any hovered portal (used by the HUD to show a label). */
  anyHovered() {
    for (const p of this.hoverByPointer.values()) return p;
    return null;
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  #emit() {
    const portal = this.anyHovered();
    for (const fn of this.listeners) fn(portal);
  }
}
