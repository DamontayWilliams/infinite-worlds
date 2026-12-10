import * as THREE from 'three';
import { BaseWorld } from './BaseWorld.js';
import { Portal } from '../interaction/Portal.js';
import { deriveSeed } from '../procedural/SeededRandom.js';
import { worldNameFor } from '../procedural/WorldSeeds.js';
import { makeGround, makeLights, makeMotes, makeSkyGlow, makeInstanced } from './common/environment.js';

/**
 * The Threshold — Phase 1's starting world.
 *
 * A quiet twilight plaza ringed by old pillars, with three glowing orbs on
 * pedestals. Each orb is a portal to a procedurally generated world. It exists
 * to prove the engine works end to end (walking, VR, portals, transitions,
 * history, audio) before we build New York in Phase 2.
 */
export class ThresholdWorld extends BaseWorld {
  static displayName = 'The Threshold';
  static fadeColor = 0x120d14;

  async build() {
    const rng = this.rng;
    const root = this.root;
    this.atmosphere = { background: 0x241722, fogColor: 0x2d1c28, fogNear: 12, fogFar: 70 };
    this.spawn = { position: new THREE.Vector3(0, 0, 7), yaw: 0 };
    this.walkRadius = 24;

    root.add(makeLights({ sky: 0xffe2c4, ground: 0x2a1a26, sun: 0xffb27a, sunIntensity: 1.8, sunDirection: [0, 5, -10] }));
    root.add(makeSkyGlow({ color: 0xffb27a, size: 46, position: [0, 9, -75], opacity: 0.85 }));

    // Ground + a raised stone plaza in the middle. Both are teleport surfaces.
    const ground = makeGround({ radius: 34, color: 0x3e2833, rng });
    root.add(this.addTeleportSurface(ground));

    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(5.5, 5.7, 0.14, 48),
      new THREE.MeshLambertMaterial({ color: 0x7a5a5c })
    );
    plaza.position.y = 0.07;
    root.add(this.addTeleportSurface(plaza));

    const inlay = new THREE.Mesh(
      new THREE.RingGeometry(3.6, 3.75, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffc98a, transparent: true, opacity: 0.35 })
    );
    inlay.position.y = 0.145;
    root.add(inlay);

    this.#buildPillars(rng);
    this.#buildTrees(rng);
    this.#buildHills(rng);
    this.#buildLanterns(rng);

    this.motes = makeMotes({ count: 260, radius: 18, height: 7, color: 0xffd3a0, rng });
    root.add(this.motes);

    // Three pedestals, each holding a portal to a different seeded world.
    const pedestalMaterial = new THREE.MeshLambertMaterial({ color: 0x8a6a66 });
    const pedestalGeometry = new THREE.CylinderGeometry(0.28, 0.4, 1.1, 16);
    const spots = [
      { x: -2.6, z: -1.2, color: 0xffc98a },
      { x: 0, z: -2.6, color: 0xffe9c4 },
      { x: 2.6, z: -1.2, color: 0xf3b6c8 },
    ];
    spots.forEach((spot, i) => {
      const pedestal = new THREE.Mesh(pedestalGeometry, pedestalMaterial);
      pedestal.position.set(spot.x, 0.69, spot.z);
      root.add(pedestal);

      const seed = deriveSeed(this.seed, `pedestal-${i}`);
      const name = worldNameFor(seed);
      const portal = this.addPortal(
        new Portal({
          label: name,
          color: spot.color,
          position: new THREE.Vector3(spot.x, 1.62, spot.z),
          target: { type: 'chamber', seed, params: { name } },
        })
      );
      this.app.audio.addHum(portal.object, { frequency: [196, 246.9, 293.7][i], volume: 0.12 });
    });

    this.app.audio.setAmbience({ root: 110, airiness: 0.6 });
  }

  #buildPillars(rng) {
    const count = 14;
    const transforms = [];
    const caps = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const r = 10.5;
      const broken = rng.chance(0.3);
      const h = broken ? rng.range(1.2, 2.6) : rng.range(4.2, 5.2);
      transforms.push({
        position: [Math.cos(a) * r, h / 2, Math.sin(a) * r],
        rotation: [rng.range(-0.02, 0.02), rng.range(0, 6), rng.range(-0.02, 0.02)],
        scale: [1, h, 1],
      });
      if (!broken) caps.push({ position: [Math.cos(a) * r, h + 0.12, Math.sin(a) * r], rotation: [0, a, 0] });
    }
    const material = new THREE.MeshLambertMaterial({ color: 0x9b7b76 });
    this.root.add(makeInstanced(new THREE.CylinderGeometry(0.36, 0.42, 1, 10), material, transforms));
    this.root.add(makeInstanced(new THREE.BoxGeometry(1.1, 0.24, 1.1), material, caps));
  }

  #buildTrees(rng) {
    const trunks = [];
    const crowns = [];
    for (let i = 0; i < 34; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(13, 30);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = rng.range(0.8, 1.6);
      trunks.push({ position: [x, 0.6 * s, z], scale: [s, s, s] });
      crowns.push({
        position: [x, 2.4 * s, z],
        rotation: [0, rng.range(0, 6), 0],
        scale: [s, s * rng.range(0.9, 1.3), s],
        color: new THREE.Color().setHSL(rng.range(0.02, 0.1), 0.35, rng.range(0.22, 0.32)),
      });
    }
    this.root.add(makeInstanced(new THREE.CylinderGeometry(0.1, 0.16, 1.2, 6), new THREE.MeshLambertMaterial({ color: 0x3a2620 }), trunks));
    this.root.add(makeInstanced(new THREE.ConeGeometry(0.9, 2.8, 7), new THREE.MeshLambertMaterial({ color: 0xffffff }), crowns));
  }

  #buildHills(rng) {
    const hills = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + rng.range(-0.1, 0.1);
      const r = rng.range(45, 60);
      const w = rng.range(10, 20);
      hills.push({ position: [Math.cos(a) * r, -2, Math.sin(a) * r], scale: [w, rng.range(5, 14), w] });
    }
    this.root.add(makeInstanced(new THREE.SphereGeometry(1, 10, 6), new THREE.MeshLambertMaterial({ color: 0x2b1c27 }), hills));
  }

  #buildLanterns(rng) {
    // Small floating lights that circle the plaza. One InstancedMesh, and the
    // whole group rotates — no per-lantern work each frame.
    const transforms = [];
    for (let i = 0; i < 22; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(4, 9);
      transforms.push({ position: [Math.cos(a) * r, rng.range(2.4, 5.5), Math.sin(a) * r], rotation: [0, rng.range(0, 6), 0], scale: rng.range(0.7, 1.2) });
    }
    this.lanterns = makeInstanced(
      new THREE.OctahedronGeometry(0.06, 0),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0 }),
      transforms
    );
    this.lanterns.matrixAutoUpdate = true;
    this.root.add(this.lanterns);
  }

  update(dt, t) {
    this.motes.userData.animate(dt, t);
    this.lanterns.rotation.y += dt * 0.03;
    this.lanterns.position.y = Math.sin(t * 0.4) * 0.2;
  }
}
