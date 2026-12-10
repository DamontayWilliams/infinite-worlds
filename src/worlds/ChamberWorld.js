import * as THREE from 'three';
import { BaseWorld } from './BaseWorld.js';
import { Portal } from '../interaction/Portal.js';
import { deriveSeed } from '../procedural/SeededRandom.js';
import { worldNameFor, paletteFor, rootNoteFor } from '../procedural/WorldSeeds.js';
import { makeGround, makeLights, makeMotes, makeSkyGlow, makeInstanced } from './common/environment.js';

/**
 * ChamberWorld — a placeholder world generated entirely from its seed.
 *
 * Same seed => same world, every time. Each chamber contains more portals
 * whose seeds are derived from this one, so you can keep going deeper forever.
 * This is the seed (pun intended) of Phase 5's recursive world generation;
 * later the "rooms" will become coffee, marshmallows, and stranger things.
 */
export class ChamberWorld extends BaseWorld {
  static displayName = 'Chamber';
  static fadeColorFor(descriptor) {
    return paletteFor(descriptor.seed).fog;
  }

  get name() {
    return this.params.name || worldNameFor(this.seed);
  }

  async build() {
    const rng = this.rng;
    const pal = paletteFor(this.seed);
    this.palette = pal;
    this.atmosphere = { background: pal.sky, fogColor: pal.fog, fogNear: 8, fogFar: 48 };
    this.spawn = { position: new THREE.Vector3(0, 0, 8), yaw: 0 };
    this.walkRadius = 20;

    this.root.add(makeLights({ sky: pal.glow, ground: pal.ground, sun: pal.accent, sunIntensity: 1.4, hemiIntensity: 1.5, sunDirection: [rng.range(-8, 8), 7, -8] }));
    this.root.add(makeSkyGlow({ color: pal.accent, size: rng.range(24, 40), position: [rng.range(-25, 25), rng.range(8, 18), -55], opacity: 0.7 }));
    this.root.add(this.addTeleportSurface(makeGround({ radius: 28, color: pal.ground, rng })));

    // Decide where portals go first, so the scenery can keep out of their way.
    const portalCount = rng.int(1, 3);
    const spots = [];
    for (let i = 0; i < portalCount; i++) {
      const spread = portalCount === 1 ? 0 : (i / (portalCount - 1) - 0.5) * 1.6;
      const a = -Math.PI / 2 + spread + rng.range(-0.15, 0.15);
      const r = rng.range(4.5, 8);
      spots.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
    }
    const keepClear = [new THREE.Vector2(0, 8), new THREE.Vector2(0, 4), ...spots];

    const style = rng.pick(['crystals', 'monoliths', 'stones']);
    this.#buildFormations(rng, pal, style, keepClear);
    this.#buildCenterpiece(rng, pal);

    this.motes = makeMotes({ count: 180, radius: 15, height: 6, color: pal.glow, rng });
    this.root.add(this.motes);

    // Deeper portals: 1–3 of them, spread across the space in front of you.
    const plinthMaterial = new THREE.MeshLambertMaterial({ color: new THREE.Color(pal.ground).multiplyScalar(1.6) });
    const plinthGeometry = new THREE.CylinderGeometry(0.3, 0.42, 0.9, 12);
    spots.forEach(({ x, y: z }, i) => {
      const plinth = new THREE.Mesh(plinthGeometry, plinthMaterial);
      plinth.position.set(x, 0.45, z);
      this.root.add(plinth);

      const seed = deriveSeed(this.seed, `portal-${i}`);
      const name = worldNameFor(seed);
      const portal = this.addPortal(
        new Portal({
          label: name,
          color: paletteFor(seed).glow,
          position: new THREE.Vector3(x, 1.4, z),
          target: { type: 'chamber', seed, params: { name } },
        })
      );
      this.app.audio.addHum(portal.object, { frequency: rootNoteFor(seed) * 2, volume: 0.1 });
    });

    this.app.audio.setAmbience({ root: rootNoteFor(this.seed), airiness: rng.range(0.3, 0.8) });
  }

  #buildFormations(rng, pal, style, keepClear) {
    const transforms = [];
    const count = rng.int(40, 70);
    const accent = new THREE.Color(pal.accent);
    for (let i = 0; i < count; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(5, 24);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      // Keep the arrival spot and the portals clear of scenery.
      if (keepClear.some((p) => Math.hypot(p.x - x, p.y - z) < 3.2)) continue;
      const s = rng.range(0.4, 1.4) * (r / 14 + 0.5);
      const tint = accent.clone().offsetHSL(rng.range(-0.04, 0.04), 0, rng.range(-0.15, 0.1));
      if (style === 'crystals') {
        transforms.push({ position: [x, s * 0.9, z], rotation: [rng.range(-0.3, 0.3), rng.range(0, 6), rng.range(-0.3, 0.3)], scale: [s * 0.5, s * 1.8, s * 0.5], color: tint });
      } else if (style === 'monoliths') {
        const h = s * rng.range(1.5, 3.5);
        transforms.push({ position: [x, h / 2, z], rotation: [0, rng.range(0, 6), rng.range(-0.06, 0.06)], scale: [s * 0.6, h, s * 0.3], color: tint });
      } else {
        transforms.push({ position: [x, s * 0.25, z], rotation: [rng.range(0, 6), rng.range(0, 6), 0], scale: [s, s * 0.55, s * 0.9], color: tint });
      }
    }
    const geometry =
      style === 'crystals'
        ? new THREE.OctahedronGeometry(1, 0)
        : style === 'monoliths'
          ? new THREE.BoxGeometry(1, 1, 1)
          : new THREE.DodecahedronGeometry(1, 0);
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    this.root.add(makeInstanced(geometry, material, transforms));
  }

  #buildCenterpiece(rng, pal) {
    const kind = rng.pick(['ring', 'arch', 'pool']);
    const material = new THREE.MeshLambertMaterial({ color: new THREE.Color(pal.accent).multiplyScalar(0.8) });
    let piece;
    if (kind === 'ring') {
      piece = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.12, 8, 64), new THREE.MeshBasicMaterial({ color: pal.glow, transparent: true, opacity: 0.55 }));
      piece.position.set(0, 4.5, -14);
      this.spin = piece;
    } else if (kind === 'arch') {
      piece = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.35, 8, 32, Math.PI), material);
      piece.position.set(0, 0, -15);
    } else {
      piece = new THREE.Mesh(
        new THREE.CircleGeometry(3, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: pal.glow, transparent: true, opacity: 0.25 })
      );
      piece.position.set(0, 0.02, -12);
    }
    this.root.add(piece);
  }

  update(dt, t) {
    this.motes.userData.animate(dt, t);
    if (this.spin) {
      this.spin.rotation.y += dt * 0.15;
      this.spin.position.y = 4.5 + Math.sin(t * 0.5) * 0.3;
    }
  }
}
