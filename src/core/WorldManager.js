import * as THREE from 'three';
import { clearTextureCache } from '../worlds/common/textures.js';
import { clearPBRCache } from '../graphics/ProceduralPBR.js';
import { smoothstep, scaleAbout } from './TransitionManager.js';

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
  async go(descriptor, { returnPose, zoom } = {}) {
    if (this.transitions.busy) return false;
    const leaving = this.currentDescriptor;
    const pose = returnPose || this.player.getPose();
    const fadeColor = this.#fadeColorFor(descriptor);

    if (zoom) return this.#zoomInto(descriptor, leaving, pose, zoom.point.clone(), fadeColor);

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
    if (entry.zoomPoint) return this.#zoomOutTo(entry);
    return this.transitions.run(
      async () => {
        this.history.pop();
        await this.#load(entry.descriptor, entry.pose);
      },
      { color: 0x000000, outDuration: 0.6, inDuration: 0.8 }
    );
  }

  /** Rebuild the current world in place (e.g. after changing graphics quality). */
  async reload() {
    if (!this.currentDescriptor || this.transitions.busy) return false;
    const pose = this.player.getPose();
    const descriptor = this.currentDescriptor;
    return this.transitions.run(() => this.#load(descriptor, pose), { color: 0x000000, outDuration: 0.4, inDuration: 0.6 });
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

  // ------------------------------------------------------------ zoom travel

  /**
   * Shrink into something (e.g. the coffee mug):
   *  1. The current world grows enormous around `point` (you seem to shrink).
   *  2. While the view is covered, swap worlds.
   *  3. The new world grows up around your feet from tiny to full size.
   * The camera never moves; only the worlds scale. Comfortable in VR.
   */
  async #zoomInto(descriptor, leaving, pose, point, color) {
    this.app.audio?.playWhoosh();
    return this.transitions.runCustom(async (tr) => {
      const old = this.current;
      await tr.animate(1.9, (t) => {
        scaleAbout(old.root, point, Math.pow(60, t * t * t)); // slow start, then a rush
        tr.setVeil(smoothstep(0.55, 1, t), color);
      });
      if (leaving) {
        this.history.push({ descriptor: leaving, pose, zoomPoint: point });
        if (this.history.length > this.maxHistory) this.history.shift();
      }
      await this.#load(descriptor);
      await this.#growIn(tr, 1 / 18, color);
    });
  }

  /** The reverse: the world shrinks away beneath you, and the old one settles back down to size. */
  async #zoomOutTo(entry) {
    this.app.audio?.playWhoosh();
    const color = this.#fadeColorFor(this.currentDescriptor);
    return this.transitions.runCustom(async (tr) => {
      const feet = this.#feet();
      const old = this.current;
      await tr.animate(1.4, (t) => {
        scaleAbout(old.root, feet, Math.pow(1 / 18, t * t));
        tr.setVeil(smoothstep(0.45, 1, t), color);
      });
      this.history.pop();
      await this.#load(entry.descriptor, entry.pose);
      const world = this.current;
      const start = 60;
      scaleAbout(world.root, entry.zoomPoint, start);
      await tr.animate(1.9, (t) => {
        const e = 1 - Math.pow(1 - t, 3); // fast at first, gently settling
        scaleAbout(world.root, entry.zoomPoint, Math.pow(start, 1 - e));
        tr.setVeil(1 - smoothstep(0, 0.4, t), color);
      });
      scaleAbout(world.root, entry.zoomPoint, 1);
    });
  }

  /** New world starts tiny around your feet and grows to full size. */
  async #growIn(tr, startScale, color) {
    const world = this.current;
    const feet = this.#feet();
    scaleAbout(world.root, feet, startScale);
    await tr.animate(2.0, (t) => {
      const e = 1 - Math.pow(1 - t, 3);
      scaleAbout(world.root, feet, Math.pow(startScale, 1 - e));
      tr.setVeil(1 - smoothstep(0, 0.45, t), color);
    });
    scaleAbout(world.root, feet, 1);
  }

  #feet() {
    const head = this.player.getHeadPosition(new THREE.Vector3());
    return new THREE.Vector3(head.x, this.player.rig.position.y, head.z);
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
      clearPBRCache();
      this.current = null;
    }

    // 2. Build the new one (this may load models and textures in the background).
    const world = new WorldClass({ app: this.app, seed: descriptor.seed, params: descriptor.params || {} });
    this.app.ui?.setLoading(world.name || WorldClass.displayName);
    try {
      await world.build();
    } finally {
      this.app.ui?.setLoading(null);
    }
    this.scene.add(world.root);

    // Image-based lighting: an HDRI gives PBR materials realistic reflections.
    if (world.environment && this.app.graphics) {
      this.scene.environment = await this.app.graphics.environment(world.environment.hdri);
      this.scene.environmentIntensity = (world.environment.intensity ?? 1) * this.app.graphics.preset.envIntensity;
    } else {
      this.scene.environment = null;
    }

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
    this.app.audio?.setMusic(world.music);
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
