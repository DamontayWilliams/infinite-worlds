import * as THREE from 'three';
import { mergeAll, colorize, place } from '../common/environment.js';

/**
 * Traffic lights for one intersection. The cycle:
 *   main street green → yellow → all red → cross street green → yellow → all red …
 * Cars ask `isGreen(axis)` and stop at `stopLine(lane)` when it isn't.
 */
const PHASES = [
  { main: 'green', cross: 'red', time: 12 },
  { main: 'yellow', cross: 'red', time: 3 },
  { main: 'red', cross: 'red', time: 1.5 },
  { main: 'red', cross: 'green', time: 9 },
  { main: 'red', cross: 'yellow', time: 3 },
  { main: 'red', cross: 'red', time: 1.5 },
];
const COLORS = { red: 0xff2a1a, yellow: 0xffb020, green: 0x2aff7a };

export class TrafficSignals {
  /** @param center { x, z } of the intersection; mainHalf/crossHalf: half-widths of the two roads. */
  constructor({ center, mainHalf = 4, crossHalf = 4, shadows = false }) {
    this.center = center;
    this.mainHalf = mainHalf;
    this.crossHalf = crossHalf;
    this.time = 0;
    this.phase = 0;
    this.group = new THREE.Group();
    this.group.name = 'TrafficLights';

    // Poles + housings (one merged mesh), lamps grouped by street and colour.
    const metal = [];
    const lampGeos = { main: { red: [], yellow: [], green: [] }, cross: { red: [], yellow: [], green: [] } };
    const corners = [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ];
    for (const [sx, sz] of corners) {
      const px = center.x + sx * (mainHalf + 0.6);
      const pz = center.z + sz * (crossHalf + 0.6);
      metal.push(colorize(place(new THREE.CylinderGeometry(0.08, 0.1, 4.2, 8), [px, 2.1, pz]), 0x202326));
      // A head facing traffic coming along the main street, and one for the cross street.
      for (const which of ['main', 'cross']) {
        const facing = which === 'main' ? (sz > 0 ? 0 : Math.PI) : sx > 0 ? Math.PI / 2 : -Math.PI / 2;
        const off = new THREE.Vector3(0, 0, 0.25).applyAxisAngle(new THREE.Vector3(0, 1, 0), facing);
        const hx = px + off.x;
        const hz = pz + off.z;
        metal.push(colorize(place(new THREE.BoxGeometry(0.34, 0.95, 0.26), [hx, 3.55, hz], [0, facing, 0]), 0x1a1c1e));
        ['red', 'yellow', 'green'].forEach((c, k) => {
          const lampPos = new THREE.Vector3(0, 0, 0.14).applyAxisAngle(new THREE.Vector3(0, 1, 0), facing);
          lampGeos[which][c].push(place(new THREE.CircleGeometry(0.1, 14), [hx + lampPos.x, 3.85 - k * 0.3, hz + lampPos.z], [0, facing, 0]));
        });
      }
    }
    // Pedestrian "walk / don't walk" signals on every pole: a white walking
    // figure (lit when it's safe to cross) and an orange hand (when it isn't).
    // Each pole has one facing across the main street and one across the cross street.
    const walkGeos = { main: { walk: [], stop: [] }, cross: { walk: [], stop: [] } };
    for (const [sx, sz] of corners) {
      const px = center.x + sx * (mainHalf + 0.6);
      const pz = center.z + sz * (crossHalf + 0.6);
      // Crossing the main street means looking across it (along x); crossing the cross street, along z.
      for (const road of ['main', 'cross']) {
        const facing = road === 'main' ? (sx > 0 ? -Math.PI / 2 : Math.PI / 2) : sz > 0 ? Math.PI : 0;
        const off = new THREE.Vector3(0, 0, 0.16).applyAxisAngle(new THREE.Vector3(0, 1, 0), facing);
        metal.push(colorize(place(new THREE.BoxGeometry(0.3, 0.46, 0.18), [px + off.x, 2.55, pz + off.z], [0, facing, 0]), 0x1a1c1e));
        const face = new THREE.Vector3(0, 0, 0.26).applyAxisAngle(new THREE.Vector3(0, 1, 0), facing);
        walkGeos[road].stop.push(place(new THREE.PlaneGeometry(0.2, 0.16), [px + face.x, 2.66, pz + face.z], [0, facing, 0]));
        walkGeos[road].walk.push(place(new THREE.PlaneGeometry(0.2, 0.16), [px + face.x, 2.45, pz + face.z], [0, facing, 0]));
      }
    }
    const poles = new THREE.Mesh(mergeAll(metal, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.5 }));
    poles.castShadow = shadows;
    this.group.add(poles);
    // Every lamp of the junction in ONE mesh; switching a light on or off just
    // rewrites the colours of its vertices (one draw call for all of them).
    const all = [];
    this.ranges = [];
    let at = 0;
    const addLamps = (geos, key) => {
      for (const g0 of geos) {
        const g = g0.index ? g0.toNonIndexed() : g0;
        const n = g.attributes.position.count;
        this.ranges.push({ key, start: at, count: n });
        at += n;
        all.push(g);
      }
    };
    for (const which of ['main', 'cross']) for (const c of ['red', 'yellow', 'green']) addLamps(lampGeos[which][c], `${which}:${c}`);
    for (const road of ['main', 'cross']) for (const kind of ['walk', 'stop']) addLamps(walkGeos[road][kind], `${road}:${kind}`);
    const lampGeo = mergeAll(all, { uv: false });
    this.lampMesh = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.group.add(this.lampMesh);
    this.#paint();
  }

  get state() {
    return PHASES[this.phase];
  }

  isGreen(axis) {
    return this.state[axis === 'z' ? 'main' : 'cross'] === 'green';
  }

  /**
   * May a pedestrian start crossing the road that runs along `roadAxis`?
   * Only while that road's cars have a red light that will last a while yet.
   */
  canWalk(roadAxis) {
    const carsGreenPhase = roadAxis === 'z' ? 3 : 0; // the OTHER street's green phase
    return this.phase === carsGreenPhase && this.state.time - this.time > 4;
  }

  /** Is this intersection the one at (x, z)? */
  covers(x, z, slack = 8) {
    return Math.abs(x - this.center.x) < this.mainHalf + slack && Math.abs(z - this.center.z) < this.crossHalf + slack;
  }

  /** Where a car in `lane` must stop (a coordinate along its axis). */
  stopLine(lane) {
    if (lane.axis === 'z') return this.center.z - lane.dir * (this.crossHalf + 1.5);
    return this.center.x - lane.dir * (this.mainHalf + 1.5);
  }

  update(dt) {
    this.time += dt;
    if (this.time > this.state.time) {
      this.time = 0;
      this.phase = (this.phase + 1) % PHASES.length;
      this.#paint();
    }
  }

  #paint() {
    const colors = this.lampMesh.geometry.attributes.color;
    const tint = new THREE.Color();
    for (const r of this.ranges) {
      const [which, kind] = r.key.split(':');
      if (COLORS[kind]) {
        tint.set(COLORS[kind]).multiplyScalar(this.state[which] === kind ? 1.6 : 0.12);
      } else {
        // 'main' walk signal = crossing the main street (whose cars run along z).
        const walk = this.phase === (which === 'main' ? 3 : 0);
        if (kind === 'walk') tint.set(0xf4f6ff).multiplyScalar(walk ? 1.4 : 0.08);
        else tint.set(0xff7a1a).multiplyScalar(walk ? 0.08 : 1.3);
      }
      for (let i = r.start; i < r.start + r.count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    }
    colors.needsUpdate = true;
  }
}
