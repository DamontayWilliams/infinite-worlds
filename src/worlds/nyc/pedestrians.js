import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

/**
 * Pedestrians: people walking along the sidewalks, and a few standing still.
 *
 * Procedural figures (the default): a long winter coat, head, hair or hat,
 * legs and arms that swing as they walk. Like the cars, every body part is an
 * InstancedMesh shared by all figures, so a crowd of 20 costs ~6 draw calls;
 * each frame we just recompute where every arm and leg is.
 *
 * Rigged characters: if CC0 animated characters are listed in
 * public/assets/manifest.json (see ASSETS.md), they're used instead, playing
 * their own "Walk" / "Idle" animations through three.js's AnimationMixer.
 */
const COATS = [0x2a2e38, 0x4a2c24, 0x1e2a24, 0x5a5048, 0x6b1e22, 0x22252b, 0x7a6a52, 0x2c3a52, 0x3a3030];
const SKIN = [0xf1c8a8, 0xd9a882, 0xb07a55, 0x8a5a3a, 0x5e3b26];
const HAIR = [0x1a1410, 0x3a2618, 0x6a4a2a, 0xb89a6a, 0x2a2a2a];

export class Pedestrians {
  /**
   * @param lanes   sidewalk lanes: [{ x }]       people walk along z at these x positions
   * @param idlers  [{ x, z, facing }]            people standing still
   */
  constructor({ count, lanes, idlers = [], zMin, zMax, rng, glbs = [], castShadow }) {
    this.group = new THREE.Group();
    this.group.name = 'Pedestrians';
    this.zMin = zMin;
    this.zMax = zMax;
    this.people = [];
    for (let i = 0; i < count; i++) {
      const lane = lanes[i % lanes.length];
      this.people.push({
        x: lane.x + rng.range(-0.25, 0.25),
        z: rng.range(zMin, zMax),
        dir: rng.chance(0.5) ? 1 : -1,
        speed: rng.range(1.0, 1.5),
        phase: rng.range(0, 6),
        height: rng.range(1.6, 1.88),
        build: rng.range(0.9, 1.12),
        coat: rng.pick(COATS),
        skin: rng.pick(SKIN),
        hair: rng.pick(HAIR),
        hat: rng.chance(0.35),
        walking: true,
        sidestep: 0,
      });
    }
    for (const it of idlers) {
      this.people.push({
        x: it.x, z: it.z, dir: 1, facing: it.facing, speed: 0, phase: rng.range(0, 6),
        height: rng.range(1.6, 1.85), build: rng.range(0.95, 1.1),
        coat: rng.pick(COATS), skin: rng.pick(SKIN), hair: rng.pick(HAIR), hat: rng.chance(0.3), walking: false, sidestep: 0,
      });
    }
    if (glbs.length) this.#buildFromGLB(glbs, rng, castShadow);
    else this.#buildProcedural(castShadow);
    this.update(0, 0, null);
  }

  #buildProcedural(castShadow) {
    const n = this.people.length;
    // A coat: a lathe (spun profile) that flares slightly towards the hem.
    const coatGeo = new THREE.LatheGeometry(
      [[0, 0], [0.2, 0.02], [0.215, 0.3], [0.2, 0.62], [0.205, 0.72], [0.15, 0.8], [0.07, 0.83], [0, 0.83]].map(([x, y]) => new THREE.Vector2(x, y)),
      14
    );
    coatGeo.scale(1, 1, 0.72); // people are narrower front-to-back
    const headGeo = new THREE.SphereGeometry(0.105, 14, 10);
    headGeo.scale(0.9, 1.08, 0.95);
    const hairGeo = new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const hatGeo = new THREE.CylinderGeometry(0.1, 0.12, 0.12, 14);
    hatGeo.translate(0, 0.08, 0);
    const legGeo = new THREE.CapsuleGeometry(0.065, 0.62, 4, 8);
    legGeo.translate(0, -0.37, 0); // pivot at the hip
    const armGeo = new THREE.CapsuleGeometry(0.055, 0.5, 4, 8);
    armGeo.translate(0, -0.3, 0); // pivot at the shoulder

    const mat = (rough) => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: rough });
    this.meshes = {
      coat: new THREE.InstancedMesh(coatGeo, mat(0.9), n),
      head: new THREE.InstancedMesh(headGeo, mat(0.6), n),
      hair: new THREE.InstancedMesh(hairGeo, mat(0.8), n),
      hat: new THREE.InstancedMesh(hatGeo, mat(0.8), n),
      legs: new THREE.InstancedMesh(legGeo, mat(0.85), n * 2),
      arms: new THREE.InstancedMesh(armGeo, mat(0.9), n * 2),
    };
    const c = new THREE.Color();
    this.people.forEach((p, i) => {
      this.meshes.coat.setColorAt(i, c.set(p.coat));
      this.meshes.head.setColorAt(i, c.set(p.skin));
      this.meshes.hair.setColorAt(i, c.set(p.hair));
      this.meshes.hat.setColorAt(i, c.set(p.hat ? 0x1a1a1e : p.hair));
      this.meshes.legs.setColorAt(i * 2, c.set(0x1a1c22));
      this.meshes.legs.setColorAt(i * 2 + 1, c.set(0x1a1c22));
      this.meshes.arms.setColorAt(i * 2, c.set(p.coat).multiplyScalar(0.9));
      this.meshes.arms.setColorAt(i * 2 + 1, c.set(p.coat).multiplyScalar(0.9));
    });
    for (const mesh of Object.values(this.meshes)) {
      mesh.castShadow = castShadow;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  #buildFromGLB(glbs, rng, castShadow) {
    for (const p of this.people) {
      const src = rng.pick(glbs);
      const obj = SkeletonUtils.clone(src.scene);
      const box = new THREE.Box3().setFromObject(obj);
      const s = p.height / Math.max(0.01, box.getSize(new THREE.Vector3()).y);
      obj.scale.setScalar(s);
      obj.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = castShadow;
          o.frustumCulled = false;
        }
      });
      const holder = new THREE.Group();
      holder.add(obj);
      this.group.add(holder);
      p.object = holder;
      p.mixer = new THREE.AnimationMixer(obj);
      const clips = src.animations;
      const find = (re) => clips.find((a) => re.test(a.name));
      const clip = p.walking ? find(/walk/i) || clips[0] : find(/idle|stand/i) || clips[0];
      if (clip) {
        const action = p.mixer.clipAction(clip);
        action.time = rng.range(0, clip.duration);
        action.play();
      }
    }
  }

  update(dt, t, player) {
    const span = this.zMax - this.zMin;
    for (const p of this.people) {
      if (p.walking) {
        // Make way for the player: slow down and step aside a little.
        let slow = 1;
        let aside = 0;
        if (player) {
          const ahead = (player.z - p.z) * p.dir;
          const lateral = player.x - p.x;
          if (ahead > -0.5 && ahead < 2.2 && Math.abs(lateral) < 0.9) {
            slow = 0.35;
            aside = lateral > 0 ? -0.8 : 0.8;
          }
        }
        p.sidestep += (aside - p.sidestep) * Math.min(1, dt * 2);
        p.z += p.dir * p.speed * slow * dt;
        if (p.z > this.zMax) p.z -= span;
        if (p.z < this.zMin) p.z += span;
        p.phase += dt * p.speed * slow * 5.2;
      } else {
        p.phase += dt * 0.8; // gentle idle sway
      }
    }
    if (this.meshes) this.#writeInstances(t);
    else {
      for (const p of this.people) {
        p.object.position.set(p.x + p.sidestep, 0, p.z);
        p.object.rotation.y = p.walking ? (p.dir > 0 ? 0 : Math.PI) : p.facing;
        p.mixer.update(dt);
      }
    }
  }

  #writeInstances() {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const qLimb = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const xAxis = new THREE.Vector3(1, 0, 0);
    this.people.forEach((p, i) => {
      const h = p.height / 1.75; // scale everything to this person's height
      const yaw = p.walking ? (p.dir > 0 ? 0 : Math.PI) : p.facing;
      q.setFromEuler(e.set(0, yaw, 0));
      const swing = p.walking ? Math.sin(p.phase) : 0;
      const bob = p.walking ? Math.abs(Math.cos(p.phase)) * 0.03 : Math.sin(p.phase) * 0.005;
      const base = new THREE.Vector3(p.x + p.sidestep, 0, p.z);
      const hip = 0.78 * h + bob; // legs reach the ground from here
      const coatBase = hip - 0.16 * h; // knee-length coat
      const local = (x, y, z) => v.set(x, y, z).applyQuaternion(q).add(base);

      sc.set(p.build * h, h, p.build * h);
      m.compose(local(0, coatBase, 0), q, sc);
      this.meshes.coat.setMatrixAt(i, m);
      sc.setScalar(h);
      const headY = coatBase + 0.83 * h + 0.11 * h;
      m.compose(local(0, headY, 0), q, sc);
      this.meshes.head.setMatrixAt(i, m);
      m.compose(local(0, headY + 0.015 * h, -0.006), q, sc);
      this.meshes.hair.setMatrixAt(i, m);
      m.compose(local(0, p.hat ? headY + 0.06 * h : headY - 50, 0), q, sc);
      this.meshes.hat.setMatrixAt(i, m);

      for (const side of [-1, 1]) {
        const k = i * 2 + (side > 0 ? 1 : 0);
        // Legs swing opposite to each other; arms swing opposite to the legs.
        qLimb.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(xAxis, swing * 0.45 * side));
        m.compose(local(side * 0.09 * p.build * h, hip, 0), qLimb, v.clone().setScalar(h));
        this.meshes.legs.setMatrixAt(k, m);
        qLimb.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(xAxis, -swing * 0.38 * side + (p.walking ? 0 : 0.05)));
        m.compose(local(side * 0.23 * p.build * h, coatBase + 0.7 * h, 0), qLimb, v.clone().setScalar(h));
        this.meshes.arms.setMatrixAt(k, m);
      }
    });
    for (const mesh of Object.values(this.meshes)) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** People standing still are obstacles; walkers step around you instead. */
  idleObstacles() {
    return this.people.filter((p) => !p.walking).map((p) => ({ x: p.x, z: p.z, r: 0.35 }));
  }
}
