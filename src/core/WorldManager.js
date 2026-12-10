import * as THREE from 'three';
import { clearTextureCache } from '../worlds/common/textures.js';

/**
 * WorldManager — loads, unloads and switches between worlds, and remembers
 * where you've been.
 *
 * Key idea: a world is described by a tiny "descriptor" object:
 *     { type: 'chamber', seed: 42, params: { name: 'Echo Chamber' } }
 * The manager turns a descriptor into a real 3D world only when you enter it,
 * and throws the 3D content away when you leave. The *history* stores
 * descriptors (a few bytes each), never whole worlds, so you can travel
 * thousands of worlds deep without running out of memory. Going "back"
 * simply rebuilds the previous world from its descriptor — identical, thanks
 * to seeded generation.
 */
export class WorldManager {
  constructor({ app, scene, player, portals, transitions }) {
    this.app = app;
    this.scene = scene;
    this.player = player;
    this.portals = portals;
    this.transitions = transitions;

    this.registry = new Map();
    this.current = null;
    this.currentDescriptor = null;
    this.history = [];
    this.maxHistory = 256;
    this.listeners = new Set();
  }

  /** Teach the manager about a world type: register('chamber', ChamberWorld). */
  register(type, WorldClass) {
    this.registry.set(type, WorldClass);
  }

  get canGoBack() {
    return this.history.length > 0 && !this.transitions.busy;
  }

  get depth() {
    return this.history.length;
  }

  /** First world: no fade-out needed, just appear. */
  async start(descriptor) {
    this.transitions.material.opacity = 1;
    this.transitions.veil.visible = true;
    await this.#load(descriptor);
    await this.transitions.fadeTo(0, 1.6);
  }

  /**
   * Travel to a new world. `returnPose` is where the player should reappear
   * if they come back here later.
   */
  async go(descriptor, { returnPose } = {}) {
    if (this.transitions.busy) return false;
    const leaving = this.currentDescriptor;
    const pose = returnPose || this.player.getPose();
    const fadeColor = this.#fadeColorFor(descriptor);

    return this.transitions.run(
      async () => {
        if (leaving) {
          this.history.push({ descriptor: leaving, pose });
          if (this.history.length > this.maxHistory) this.history.shift();
        }
        await this.#load(descriptor);
      },
      { color: fadeColor }
    );
  }

  /** Return to the previous world, standing where you left it. */
  async back() {
    if (!this.canGoBack) return false;
    const entry = this.history[this.history.length - 1];
    return this.transitions.run(
      async () => {
        this.history.pop();
        await this.#load(entry.descriptor, entry.pose);
      },
      { color: 0x000000, outDuration: 0.6, inDuration: 0.8 }
    );
  }

  /** Jump straight back to the very first world. */
  async home() {
    if (this.history.length === 0 || this.transitions.busy) return false;
    const first = this.history[0];
    return this.transitions.run(async () => {
      this.history.length = 0;
      await this.#load(first.descriptor, first.pose);
    });
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  update(dt, elapsed) {
    if (!this.current) return;
    this.current.update(dt, elapsed);
    for (const p of this.current.portals) p.update(dt, elapsed);
  }

  // ---------------------------------------------------------------- internals

  async #load(descriptor, pose = null) {
    const WorldClass = this.registry.get(descriptor.type);
    if (!WorldClass) throw new Error(`Unknown world type "${descriptor.type}"`);

    // 1. Unload the old world completely.
    if (this.current) {
      this.current.onExit();
      this.portals.setWorld(null);
      this.current.dispose();
      this.app.audio?.clearWorldSounds();
      clearTextureCache();
      this.current = null;
    }

    // 2. Build the new one.
    const world = new WorldClass({ app: this.app, seed: descriptor.seed, params: descriptor.params || {} });
    await world.build();
    this.scene.add(world.root);

    // 3. Atmosphere: background colour + fog (fog also hides distant pop-in).
    const a = world.atmosphere;
    this.scene.background = new THREE.Color(a.background);
    this.scene.fog = new THREE.Fog(a.fogColor ?? a.background, a.fogNear, a.fogFar);

    // 4. Place the player.
    if (pose) this.player.setPose(pose.position, pose.yaw);
    else this.player.setPose(world.spawn.position, world.spawn.yaw);

    this.current = world;
    this.currentDescriptor = descriptor;
    this.portals.setWorld(world);
    world.onEnter();
    this.#emit();
  }

  #fadeColorFor(descriptor) {
    const WorldClass = this.registry.get(descriptor.type);
    return WorldClass?.fadeColorFor?.(descriptor) ?? WorldClass?.fadeColor ?? 0x000000;
  }

  #emit() {
    const info = {
      world: this.current,
      name: this.current?.name,
      depth: this.depth,
      canGoBack: this.history.length > 0,
      trail: [...this.history.map((h) => h.descriptor.params?.name || h.descriptor.type), this.current?.name],
    };
    for (const fn of this.listeners) fn(info);
  }
}
