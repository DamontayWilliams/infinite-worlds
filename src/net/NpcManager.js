import { stableId } from './ids.js';

/**
 * NpcManager — gives every non-player character an entity ID.
 *
 * Today NPCs are simulated on each player's own machine: worlds are built
 * from a seed, so everyone's café has the same barista in the same place.
 * Walkers wander randomly, though, so in the MMO the SERVER will run them
 * and send their positions in snapshots, like players. Registering them with
 * stable IDs now is the first step: the server and every client will agree
 * on "npc nyc:1/person-12" without ever having to negotiate it.
 */
export class NpcManager {
  constructor(registry) {
    this.registry = registry;
    this.tracked = [];
  }

  /** Register the NPCs a world created (its crowd, if it has one). */
  registerWorld(world, zone) {
    this.tracked = [];
    const crowd = world.people?.people || [];
    crowd.forEach((p, i) => {
      const id = stableId(zone, `person-${i}`);
      p.entityId = id;
      this.registry.add({ id, kind: 'npc', zone, x: p.x, y: p.y || 0, z: p.z, yaw: p.facing || 0, state: { gait: p.gait } });
      this.tracked.push(p);
    });
    return this.tracked.length;
  }

  /** Copy the simulation's positions into the registry (cheap: a few times a second). */
  sync() {
    for (const p of this.tracked) {
      const e = this.registry.get(p.entityId);
      if (!e) continue;
      e.x = p.x;
      e.y = p.y || 0;
      e.z = p.z;
      e.yaw = p.facing || 0;
      e.state.gait = p.waiting ? 'stand' : p.gait;
    }
  }
}
