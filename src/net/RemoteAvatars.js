import * as THREE from 'three';
import { unpackTransform } from './protocol.js';

/**
 * RemoteAvatars — draws OTHER players from network snapshots.
 *
 * Snapshots arrive ~10 times a second, but the screen updates 72–120 times.
 * So we draw everyone ~100 ms "in the past" and glide smoothly between the
 * two snapshots either side of that moment ("interpolation"). Movement looks
 * smooth even when packets arrive unevenly.
 *
 * Today avatars are simple procedural figures in the player's chosen colour.
 * The avatar descriptor already has a `kind`, so a `vrm` avatar (see
 * ASSETS.md: VRoid Studio + @pixiv/three-vrm) can slot in later.
 */
const DELAY = 0.1;

export class RemoteAvatars {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'RemoteAvatars';
    scene.add(this.group);
    this.avatars = new Map();
    this.clock = 0;
    this.body = new THREE.CapsuleGeometry(0.22, 0.95, 4, 10);
    this.body.translate(0, 0.7, 0);
    this.head = new THREE.SphereGeometry(0.13, 14, 10);
    this.head.translate(0, 1.58, 0);
    this.nose = new THREE.BoxGeometry(0.06, 0.06, 0.12);
    this.nose.translate(0, 1.58, 0.13); // shows which way they face
  }

  spawn(entity) {
    if (this.avatars.has(entity.id)) return;
    const color = new THREE.Color(entity.avatar?.color || '#8a8a90');
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9a882, roughness: 0.6 });
    const obj = new THREE.Group();
    obj.add(new THREE.Mesh(this.body, mat), new THREE.Mesh(this.head, skin), new THREE.Mesh(this.nose, skin));
    obj.position.set(entity.x, entity.y, entity.z);
    obj.userData.entityId = entity.id;
    this.group.add(obj);
    this.avatars.set(entity.id, { obj, mats: [mat, skin], buffer: [{ t: this.clock, x: entity.x, y: entity.y, z: entity.z, yaw: entity.yaw }] });
  }

  despawn(id) {
    const a = this.avatars.get(id);
    if (!a) return;
    a.obj.removeFromParent();
    for (const m of a.mats) m.dispose();
    this.avatars.delete(id);
  }

  clear() {
    for (const id of [...this.avatars.keys()]) this.despawn(id);
  }

  /** A snapshot: remember each entity's position with the time it arrived. */
  snapshot(entities) {
    for (const e of entities) {
      const a = this.avatars.get(e.id);
      if (!a) continue;
      a.buffer.push({ t: this.clock, ...unpackTransform(e.p) });
      if (a.buffer.length > 20) a.buffer.shift();
    }
  }

  update(dt) {
    this.clock += dt;
    const renderTime = this.clock - DELAY;
    for (const a of this.avatars.values()) {
      const b = a.buffer;
      let i = b.length - 1;
      while (i > 0 && b[i - 1].t > renderTime) i--;
      const p0 = b[Math.max(0, i - 1)];
      const p1 = b[i];
      const span = p1.t - p0.t;
      const k = span > 1e-6 ? THREE.MathUtils.clamp((renderTime - p0.t) / span, 0, 1) : 1;
      a.obj.position.set(p0.x + (p1.x - p0.x) * k, p0.y + (p1.y - p0.y) * k, p0.z + (p1.z - p0.z) * k);
      let dy = p1.yaw - p0.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy)); // turn the short way round
      a.obj.rotation.y = p0.yaw + dy * k;
    }
  }

  dispose() {
    this.clear();
    for (const g of [this.body, this.head, this.nose]) g.dispose();
    this.group.removeFromParent();
  }
}
