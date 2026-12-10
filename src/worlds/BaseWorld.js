import * as THREE from 'three';
import { SeededRandom } from '../procedural/SeededRandom.js';

/**
 * BaseWorld — the template every environment follows.
 *
 * A "world" is one self-contained place (the street, the coffee shop, the
 * inside of a mug...). The WorldManager only ever talks to worlds through the
 * methods below, so adding a new world never requires changing the manager.
 *
 * A subclass overrides build() to create its 3D content, and may override
 * update() for animation. Everything it creates goes under `this.root`, so
 * dispose() can find and free it all when the world is unloaded.
 */
export class BaseWorld {
  /** Shown in the HUD. Subclasses override. */
  static displayName = 'Unnamed World';

  constructor({ app, seed = 1, params = {} }) {
    this.app = app;
    this.seed = seed >>> 0;
    this.params = params;
    this.rng = new SeededRandom(this.seed);
    this.root = new THREE.Group();
    this.root.name = this.constructor.name;

    /** Portal instances in this world (see interaction/Portal.js). */
    this.portals = [];
    /** Meshes the player may teleport onto in VR. */
    this.teleportSurfaces = [];
    /** Where the player appears on arrival. yaw is in radians. */
    this.spawn = { position: new THREE.Vector3(0, 0, 4), yaw: 0 };
    /** Sky colour and fog, applied by the WorldManager. */
    this.atmosphere = { background: 0x1a1420, fogColor: 0x1a1420, fogNear: 10, fogFar: 60 };
    /** Rough bounds that keep walking players from wandering into the void. */
    this.walkRadius = 30;
    /** Optional rectangle the player must stay inside: { minX, maxX, minZ, maxZ }. */
    this.bounds = null;
    /**
     * Things you can't walk through. Circles { x, z, r } or boxes
     * { minX, maxX, minZ, maxZ }. Kept deliberately simple: no physics engine.
     */
    this.obstacles = [];
    /**
     * Optional music for this world: a path under public/, e.g.
     * 'audio/music/new-york.mp3'. Missing files are simply skipped.
     */
    this.music = null;
    /** Big solid meshes (walls, buildings) that block the pointer from portals behind them. */
    this.occluders = [];
  }

  get name() {
    return this.params.name || this.constructor.displayName;
  }

  /** Create the world's content. May be async (e.g. to load assets later). */
  async build() {}

  /** Called every frame while this world is active. */
  update(/* dt, elapsed */) {}

  /** Called once the world is visible. */
  onEnter() {}

  /** Called just before the world is removed. */
  onExit() {}

  /**
   * Keep a position (the player's feet) inside the walkable area. Called every
   * frame by the movement code. `radius` is how "wide" the player is.
   */
  constrain(position, radius = 0.3) {
    if (this.bounds) {
      const b = this.bounds;
      position.x = Math.min(Math.max(position.x, b.minX + radius), b.maxX - radius);
      position.z = Math.min(Math.max(position.z, b.minZ + radius), b.maxZ - radius);
    } else {
      const r = Math.hypot(position.x, position.z);
      if (r > this.walkRadius) {
        position.x *= this.walkRadius / r;
        position.z *= this.walkRadius / r;
      }
    }
    for (const o of this.obstacles) {
      if (o.r !== undefined) {
        // Circle: push the player out along the line from its centre.
        const dx = position.x - o.x;
        const dz = position.z - o.z;
        const d = Math.hypot(dx, dz);
        const min = o.r + radius;
        if (d < min && d > 1e-5) {
          position.x = o.x + (dx / d) * min;
          position.z = o.z + (dz / d) * min;
        }
      } else {
        // Box: push out through the nearest side.
        const minX = o.minX - radius, maxX = o.maxX + radius;
        const minZ = o.minZ - radius, maxZ = o.maxZ + radius;
        if (position.x > minX && position.x < maxX && position.z > minZ && position.z < maxZ) {
          const pushes = [
            [position.x - minX, 'x', minX],
            [maxX - position.x, 'x', maxX],
            [position.z - minZ, 'z', minZ],
            [maxZ - position.z, 'z', maxZ],
          ].sort((a, b) => a[0] - b[0]);
          position[pushes[0][1]] = pushes[0][2];
        }
      }
    }
    return position;
  }

  /** Convenience: register a mesh as a surface you can teleport onto. */
  addTeleportSurface(mesh) {
    this.teleportSurfaces.push(mesh);
    return mesh;
  }

  /** Convenience: register a portal and add it to the scene. */
  addPortal(portal) {
    this.portals.push(portal);
    this.root.add(portal.object);
    return portal;
  }

  /**
   * Free GPU memory. Three.js does NOT do this automatically: removing a mesh
   * from the scene leaves its geometry and textures on the graphics card.
   * On a standalone headset that leak adds up fast, so we clean up explicitly.
   */
  dispose() {
    const seen = new Set();
    const free = (thing) => {
      if (thing && !seen.has(thing) && typeof thing.dispose === 'function') {
        seen.add(thing);
        thing.dispose();
      }
    };
    this.root.traverse((obj) => {
      free(obj.geometry);
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of materials) {
        if (!m) continue;
        for (const value of Object.values(m)) {
          if (value && value.isTexture) free(value);
        }
        free(m);
      }
      // Shadow-casting lights own a hidden "shadow map" texture; free it too.
      if (obj.isLight) {
        obj.shadow?.dispose?.();
        obj.dispose?.();
      }
      if (obj.isAudio) {
        try {
          if (obj.isPlaying) obj.stop();
          obj.disconnect();
        } catch {
          /* already stopped */
        }
      }
    });
    for (const portal of this.portals) portal.dispose?.();
    this.root.removeFromParent();
    this.portals = [];
    this.teleportSurfaces = [];
    this.occluders = [];
  }
}
