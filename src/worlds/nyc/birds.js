import * as THREE from 'three';
import { mergeAll, colorize, place } from '../common/environment.js';

/**
 * Pigeons. They peck about on the ground; walk up to them and they burst
 * into the air, circle, and land again a little way off.
 *
 * One InstancedMesh for every body (body + head + tail merged) and one for
 * every wing, so a flock of 30 costs two draw calls.
 */
const GREYS = [0x6a6e78, 0x7a7e88, 0x5a5e66, 0x8a8a90, 0x4a4c52, 0x9a8f86];

export class Pigeons {
  /**
   * @param spots  [{ x, z, r }] patches of ground where pigeons gather
   * @param count  how many birds
   * @param onScare called (with a position) when a group takes off — for sound
   */
  constructor({ spots, count = 24, rng, shadows = false, onScare = null }) {
    this.group = new THREE.Group();
    this.group.name = 'Pigeons';
    this.spots = spots;
    this.rng = rng;
    this.onScare = onScare;
    this.birds = [];
    for (let i = 0; i < count; i++) {
      const spot = spots[i % spots.length];
      const b = { spot, x: 0, z: 0, y: 0, yaw: rng.range(0, Math.PI * 2), state: 'ground', t: 0, peck: rng.range(0, 10), size: rng.range(0.9, 1.1), flap: 0 };
      this.#land(b, spot);
      this.birds.push(b);
    }

    // Body: an egg-shaped torso, a round head and a little fan tail. Faces +z.
    const body = [
      colorize(place(new THREE.SphereGeometry(0.11, 10, 8).scale(0.8, 0.75, 1.25), [0, 0.12, 0]), 0xffffff),
      colorize(place(new THREE.SphereGeometry(0.055, 8, 6), [0, 0.22, 0.12]), 0xd8d8e0),
      colorize(place(new THREE.ConeGeometry(0.02, 0.05, 6).rotateX(Math.PI / 2), [0, 0.215, 0.18]), 0x3a3030),
      colorize(place(new THREE.BoxGeometry(0.1, 0.02, 0.12), [0, 0.12, -0.16], [0.25, 0, 0]), 0x9a9aa0),
      colorize(place(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 4), [-0.03, 0.03, 0.01]), 0xc0604a),
      colorize(place(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 4), [0.03, 0.03, 0.01]), 0xc0604a),
    ];
    const wing = new THREE.BoxGeometry(0.2, 0.012, 0.13);
    wing.translate(0.1, 0, 0); // hinge at the shoulder
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    this.bodies = new THREE.InstancedMesh(mergeAll(body, { uv: false }), mat, count);
    this.wings = new THREE.InstancedMesh(wing, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), count * 2);
    const c = new THREE.Color();
    this.birds.forEach((b, i) => {
      const grey = rng.pick(GREYS);
      this.bodies.setColorAt(i, c.set(grey));
      this.wings.setColorAt(i * 2, c.set(grey).multiplyScalar(0.9));
      this.wings.setColorAt(i * 2 + 1, c.set(grey).multiplyScalar(0.9));
    });
    for (const mesh of [this.bodies, this.wings]) {
      mesh.castShadow = shadows;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._e = new THREE.Euler();
    this.update(0, 0, null);
  }

  #land(b, spot) {
    const a = this.rng.range(0, Math.PI * 2);
    const r = Math.sqrt(this.rng.next()) * spot.r;
    b.spot = spot;
    b.x = spot.x + Math.cos(a) * r;
    b.z = spot.z + Math.sin(a) * r;
    b.y = 0;
    b.state = 'ground';
  }

  update(dt, t, player) {
    let scaredAt = null;
    for (const b of this.birds) {
      if (b.state === 'ground') {
        // Wander a few centimetres at a time, pecking.
        b.peck += dt;
        if (this.rng.next() < dt * 0.4) b.yaw += this.rng.range(-1.2, 1.2);
        const step = Math.sin(b.peck * 3) > 0.6 ? 0.12 * dt : 0;
        b.x += Math.sin(b.yaw) * step;
        b.z += Math.cos(b.yaw) * step;
        if (player && Math.abs(player.y - b.y) < 2 && Math.hypot(player.x - b.x, player.z - b.z) < 2.6) {
          // Scared! Take off towards another spot, away from you.
          const options = this.spots.filter((s) => s !== b.spot);
          const to = options.length ? this.rng.pick(options) : b.spot;
          b.state = 'flying';
          b.t = 0;
          b.from = { x: b.x, z: b.z };
          b.to = to;
          b.dur = this.rng.range(2.5, 4.5);
          b.height = this.rng.range(2.5, 5);
          b.land = null;
          scaredAt ||= { x: b.x, z: b.z };
        }
      } else {
        b.t += dt / b.dur;
        if (!b.land) {
          const a = this.rng.range(0, Math.PI * 2);
          const r = Math.sqrt(this.rng.next()) * b.to.r;
          b.land = { x: b.to.x + Math.cos(a) * r, z: b.to.z + Math.sin(a) * r };
        }
        const e = Math.min(1, b.t);
        const s = e * e * (3 - 2 * e);
        const nx = b.from.x + (b.land.x - b.from.x) * s;
        const nz = b.from.z + (b.land.z - b.from.z) * s;
        if (Math.abs(nx - b.x) + Math.abs(nz - b.z) > 1e-4) b.yaw = Math.atan2(nx - b.x, nz - b.z);
        b.x = nx;
        b.z = nz;
        b.y = Math.sin(e * Math.PI) * b.height;
        b.flap += dt * (e < 0.2 ? 30 : 18);
        if (b.t >= 1) {
          b.spot = b.to;
          b.y = 0;
          b.state = 'ground';
        }
      }
    }
    if (scaredAt) this.onScare?.(scaredAt);
    this.#write();
  }

  #write() {
    const { _m: m, _q: q, _q2: q2, _p: p, _s: s, _e: e } = this;
    this.birds.forEach((b, i) => {
      const flying = b.state === 'flying';
      const peck = !flying && Math.sin(b.peck * 5) > 0.7 ? 0.45 : 0; // head-down pecking
      q.setFromEuler(e.set(flying ? -0.15 : peck, b.yaw, 0, 'YXZ'));
      s.setScalar(b.size);
      p.set(b.x, b.y, b.z);
      m.compose(p, q, s);
      this.bodies.setMatrixAt(i, m);
      // Wings: folded along the body on the ground, flapping in the air.
      const flap = flying ? Math.sin(b.flap) * 0.9 : 0;
      for (const side of [-1, 1]) {
        const fold = flying ? side * flap : side * 1.45;
        q2.setFromEuler(e.set(0, flying ? 0 : side * 1.4, fold * (flying ? 1 : 0.05), 'YXZ'));
        const qq = q.clone().multiply(q2);
        if (side < 0) qq.multiply(FLIP);
        const shoulder = new THREE.Vector3(side * 0.05, 0.15, 0).multiplyScalar(b.size).applyQuaternion(q).add(p);
        m.compose(shoulder, qq, s);
        this.wings.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), m);
      }
    });
    this.bodies.instanceMatrix.needsUpdate = true;
    this.wings.instanceMatrix.needsUpdate = true;
  }
}

/** Mirror for the left wing (the wing geometry sticks out to +x). */
const FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
