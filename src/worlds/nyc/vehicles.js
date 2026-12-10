import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { softDotTexture } from '../common/environment.js';

/**
 * Vehicles: parked cars and moving traffic.
 *
 * Procedural models: each body is a car's side silhouette (a 2D outline)
 * extruded sideways into 3D with rounded (bevelled) edges, then given PBR car
 * paint that reflects the night sky. Glass, wheels and lights are separate parts.
 *
 * Performance trick — instancing: every car of the same model shares ONE
 * mesh per part ("InstancedMesh"); each car is just a position/rotation in a
 * list. So 20 cars cost ~5 draw calls instead of ~100. Moving cars only
 * update their entry in the list each frame.
 *
 * Real models: if CC0 car models are listed in public/assets/manifest.json
 * (see ASSETS.md), they're used instead, automatically scaled to size.
 */

// Side profiles (x = along the car, y = up), metres. Front of the car is +x.
const MODELS = {
  sedan: {
    length: 4.6,
    width: 1.8,
    body: [[-2.3, 0.32], [2.3, 0.32], [2.32, 0.62], [2.18, 0.8], [1.0, 0.9], [0.45, 1.36], [-0.95, 1.4], [-1.65, 0.98], [-2.32, 0.9]],
    glass: [[0.92, 0.9], [0.43, 1.33], [-0.92, 1.37], [-1.58, 0.98]],
    wheels: [1.42, -1.4],
  },
  suv: {
    length: 4.8,
    width: 1.92,
    body: [[-2.4, 0.38], [2.4, 0.38], [2.42, 0.8], [2.2, 1.0], [1.25, 1.08], [0.85, 1.7], [-2.25, 1.74], [-2.42, 1.2]],
    glass: [[1.18, 1.08], [0.82, 1.66], [-2.16, 1.69], [-2.3, 1.12]],
    wheels: [1.5, -1.5],
  },
  van: {
    length: 5.2,
    width: 1.98,
    body: [[-2.6, 0.4], [2.6, 0.4], [2.62, 0.95], [2.3, 1.2], [1.75, 1.95], [-2.6, 2.05]],
    glass: [[2.25, 1.2], [1.72, 1.9], [-2.2, 1.94], [-2.2, 1.3], [1.1, 1.25]],
    wheels: [1.75, -1.7],
  },
};
const PAINTS = [0x1c2a44, 0x6b1e22, 0x2e3238, 0x8e9196, 0xd8d6d0, 0x1f3a2c, 0x3a2a22, 0x0d0f12];
const TAXI = 0xf2b51c;

function extrudeProfile(points, width, bevel) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 4,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2); // length now runs along z, front of the car toward +z
  geo.computeVertexNormals();
  return geo;
}

/** Geometry for one car model's parts, built once and shared by every car of that model. */
function buildModelParts(name) {
  const m = MODELS[name];
  const body = extrudeProfile(m.body, m.width, 0.09);
  const glass = extrudeProfile(m.glass, m.width + 0.02, 0.02);
  const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 20);
  wheel.rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.21, 0.21, 0.26, 12);
  rim.rotateZ(Math.PI / 2);
  const wheels = [];
  for (const z of m.wheels) for (const side of [-1, 1]) wheels.push([side * (m.width / 2 - 0.1), 0.34, z]);
  // Head- and tail-light positions (front = +z).
  const half = m.length / 2;
  const lights = {
    head: [[-m.width * 0.33, 0.72, half + 0.02], [m.width * 0.33, 0.72, half + 0.02]],
    tail: [[-m.width * 0.36, 0.82, -half - 0.02], [m.width * 0.36, 0.82, -half - 0.02]],
  };
  return { ...m, body, glass, wheel, rim, wheels, lights };
}

export class Traffic {
  /**
   * @param parked  [{ x, z, facing }]           cars that never move
   * @param lanes   [{ axis, lateral, dir, speed, min, max }]
   *                 moving lanes: cars drive along `axis` ('z' main street,
   *                 'x' cross street) at fixed `lateral` offset, between min and max.
   * @param signals optional list of intersections (TrafficSignals): cars stop at red lights
   */
  constructor({ parked, lanes, movingCount, rng, envMap = null, glbs = [], carSet = null, audio, castShadow, signals = null }) {
    this.signals = !signals ? [] : Array.isArray(signals) ? signals : [signals];
    this.group = new THREE.Group();
    this.group.name = 'Traffic';
    this.rng = rng;
    this.cars = [];

    // Decide every car: model, colour, position.
    const pickModel = () => rng.pick(['sedan', 'sedan', 'sedan', 'suv', 'van']);
    for (const p of parked) {
      const model = pickModel();
      const taxi = model === 'sedan' && rng.chance(0.3);
      const axis = p.axis || 'z'; // parked along the street (z) or across a lot (x)
      this.cars.push({ model, taxi, paint: taxi ? TAXI : rng.pick(PAINTS), axis, lateral: axis === 'z' ? p.x : p.z, s: axis === 'z' ? p.z : p.x, dir: p.facing, speed: 0, moving: false });
    }
    // Spread moving cars evenly along their lanes (so they don't start bunched up).
    const perLane = lanes.map(() => 0);
    for (let i = 0; i < movingCount; i++) perLane[i % lanes.length]++;
    lanes.forEach((lane, li) => {
      const n = perLane[li];
      for (let k = 0; k < n; k++) {
        const model = pickModel();
        const taxi = model === 'sedan' && rng.chance(0.45);
        this.cars.push({
          model,
          taxi,
          paint: taxi ? TAXI : rng.pick(PAINTS),
          lane,
          axis: lane.axis,
          lateral: lane.lateral,
          s: lane.min + ((k + rng.range(0.1, 0.6)) / n) * (lane.max - lane.min),
          dir: lane.dir,
          cruise: lane.speed * rng.range(0.85, 1.1),
          speed: lane.speed,
          moving: true,
        });
      }
    });

    if (carSet && Object.keys(carSet).length) this.#buildFromCarSet(carSet, castShadow);
    else if (glbs.length) this.#buildFromGLB(glbs, castShadow);
    else this.#buildProcedural(envMap, castShadow);
    this.#buildLights();

    // The sound of tyres on wet road, on a few moving cars (spatial audio).
    if (audio) {
      this.cars.filter((c) => c.moving).slice(0, 6).forEach((car) => {
        car.sound = new THREE.Object3D();
        this.group.add(car.sound);
        audio.addNoise(car.sound, { frequency: 260, q: 0.5, volume: 0.45, refDistance: 3, rolloff: 1.4 });
      });
    }
    this.update(0, 0, null);
  }

  #buildProcedural(envMap, castShadow) {
    const byModel = {};
    for (const car of this.cars) (byModel[car.model] ||= []).push(car);
    const paint = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.28, envMap, envMapIntensity: 1.2 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0b0f14, metalness: 0.9, roughness: 0.05, envMap, envMapIntensity: 1.5 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
    const rim = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 1, roughness: 0.35, envMap });
    this.instanced = [];
    for (const [name, cars] of Object.entries(byModel)) {
      const parts = buildModelParts(name);
      const n = cars.length;
      const bodyMesh = new THREE.InstancedMesh(parts.body, paint, n);
      const glassMesh = new THREE.InstancedMesh(parts.glass, glass, n);
      const tyreMesh = new THREE.InstancedMesh(parts.wheel, tyre, n * 4);
      const rimMesh = new THREE.InstancedMesh(parts.rim, rim, n * 4);
      cars.forEach((car, i) => {
        bodyMesh.setColorAt(i, new THREE.Color(car.paint));
        car.slot = { name, i, parts };
      });
      for (const mesh of [bodyMesh, glassMesh, tyreMesh, rimMesh]) {
        mesh.castShadow = castShadow;
        mesh.frustumCulled = false; // cars spread along the whole street; culling the group as a whole would be wrong
        this.group.add(mesh);
      }
      // Taxi roof signs share one tiny instanced mesh.
      const taxis = cars.filter((c) => c.taxi);
      let signMesh = null;
      if (taxis.length) {
        signMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 0.16, 0.24), new THREE.MeshBasicMaterial({ color: 0xfff1c4 }), taxis.length);
        taxis.forEach((c, k) => (c.signIndex = k));
        signMesh.frustumCulled = false;
        this.group.add(signMesh);
      }
      this.instanced.push({ name, cars, parts, bodyMesh, glassMesh, tyreMesh, rimMesh, signMesh });
    }
  }

  /**
   * Real models (Kenney Car Kit, CC0), prepared by assets/modelPrep.js: every
   * car of the same model is one InstancedMesh, so a dozen types = a dozen
   * draw calls for all the traffic. Each car keeps its "type" (sedan, SUV,
   * van) for driving and lights, and gets a matching real model.
   */
  #buildFromCarSet(carSet, castShadow) {
    const choices = {
      sedan: ['sedan', 'sedan', 'sedan-sports', 'hatchback-sports'],
      suv: ['suv', 'suv-luxury', 'suv', 'police'],
      van: ['van', 'delivery', 'van'],
    };
    const has = (n) => !!carSet[n];
    const byModel = new Map();
    for (const car of this.cars) {
      let name = car.taxi && has('taxi') ? 'taxi' : this.rng.pick((choices[car.model] || ['sedan']).filter(has)) || Object.keys(carSet)[0];
      // Now and then a bigger vehicle in traffic: a delivery truck, an ambulance, a garbage truck.
      if (car.moving && !car.taxi && this.rng.chance(0.12)) name = this.rng.pick(['delivery', 'ambulance', 'garbage-truck', 'truck'].filter(has)) || name;
      const m = carSet[name];
      car.kit = name;
      car.length = m.length;
      car.width = m.width;
      const half = m.length / 2;
      car.slot = {
        parts: {
          lights: {
            head: [[-m.width * 0.32, 0.62, half + 0.02], [m.width * 0.32, 0.62, half + 0.02]],
            tail: [[-m.width * 0.36, 0.75, -half - 0.02], [m.width * 0.36, 0.75, -half - 0.02]],
          },
        },
      };
      if (!byModel.has(name)) byModel.set(name, []);
      byModel.get(name).push(car);
    }
    this.kitInstanced = [];
    for (const [name, cars] of byModel) {
      const m = carSet[name];
      const mesh = new THREE.InstancedMesh(m.geometry, m.material, cars.length);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.kitInstanced.push({ mesh, cars });
    }
  }

  #buildFromGLB(glbs, castShadow) {
    // Real models: one clone per car (models are small, and there are few cars).
    for (const car of this.cars) {
      const src = glbs[Math.floor(this.rng.next() * glbs.length)];
      const obj = SkeletonUtils.clone(src.scene);
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const along = Math.max(size.x, size.z);
      const s = (MODELS[car.model].length || 4.6) / along;
      obj.scale.setScalar(s);
      if (size.x > size.z) obj.rotation.y = -Math.PI / 2; // make the long axis run along z
      obj.position.y = -box.min.y * s;
      obj.traverse((o) => {
        if (o.isMesh) o.castShadow = castShadow;
      });
      const holder = new THREE.Group();
      holder.add(obj);
      this.group.add(holder);
      car.object = holder;
      car.slot = { parts: buildModelParts(car.model) }; // for light positions
    }
  }

  /** Head- and tail-lights: glowing dots (one Points object each) + light pools on the road. */
  #buildLights() {
    const n = this.cars.length;
    const makePoints = (color, size, count) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      const pts = new THREE.Points(
        geo,
        new THREE.PointsMaterial({ color, size, map: softDotTexture(64), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      pts.frustumCulled = false;
      this.group.add(pts);
      return pts;
    };
    this.headGlow = makePoints(0xfff2d0, 0.32, n * 2);
    this.tailGlow = makePoints(0xffffff, 0.24, n * 2);
    // Each tail-light dot has its own colour: dim red normally, bright when braking.
    this.tailGlow.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    this.tailGlow.material.vertexColors = true;
    // Headlight beams on the road: one stretched soft ellipse per moving car.
    const moving = this.cars.filter((c) => c.moving);
    const poolGeo = new THREE.PlaneGeometry(2.6, 7).rotateX(-Math.PI / 2);
    this.pools = new THREE.InstancedMesh(
      poolGeo,
      new THREE.MeshBasicMaterial({ map: softDotTexture(64), color: 0xffe6b8, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }),
      Math.max(1, moving.length)
    );
    this.pools.frustumCulled = false;
    this.group.add(this.pools);
  }

  /**
   * Move traffic. Cars ease to a stop if someone is standing in their lane
   * just ahead (that someone is usually you), then pull away again.
   */
  update(dt, t, player) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (const car of this.cars) {
      if (!car.moving) continue;
      const lane = car.lane;
      const span = lane.max - lane.min;
      let target = car.cruise;
      // 1. Keep a safe distance behind the car in front (same lane, with wrap-around).
      let gap = Infinity;
      for (const other of this.cars) {
        if (other === car || other.lane !== lane) continue;
        let d = (other.s - car.s) * car.dir;
        if (d < 0) d += span;
        if (d < gap) gap = d;
      }
      target = Math.min(target, Math.max(0, (gap - 7) * 1.1));
      // 2. Stop at a red light (unless already too close to stop comfortably).
      for (const sig of this.signals) {
        // A lane only meets the intersections it actually drives through.
        if (car.axis === 'x' && Math.abs(sig.center.z - car.lateral) > 6) continue;
        if (car.axis === 'z' && Math.abs(sig.center.x - car.lateral) > 6) continue;
        if (sig.isGreen(car.axis)) continue;
        const toLine = (sig.stopLine(lane) - car.s) * car.dir;
        if (toLine > 0.5 && toLine < 30) target = Math.min(target, Math.max(0, (toLine - 0.5) * 0.9));
      }
      // 3. Stop for you if you're standing in the lane just ahead.
      if (player) {
        const pAlong = car.axis === 'z' ? player.z : player.x;
        const pAcross = car.axis === 'z' ? player.x : player.z;
        const ahead = (pAlong - car.s) * car.dir;
        if (Math.abs(pAcross - car.lateral) < 1.6 && ahead > 0 && ahead < 14) target = Math.min(target, Math.max(0, (ahead - 4) * 1.2));
      }
      const rate = target < car.speed ? 2.5 : 1.2; // brake faster than accelerate
      const before = car.speed;
      car.speed += (target - car.speed) * Math.min(1, dt * rate);
      // Brake lights: on while slowing down, or standing still at a light.
      car.braking = car.speed < before - 0.4 * dt || car.speed < 0.5;
      car.s += car.dir * car.speed * dt;
      if (car.s > lane.max) car.s -= span;
      if (car.s < lane.min) car.s += span;
      car.wheelSpin = (car.wheelSpin || 0) + (car.speed * dt) / 0.34;
    }
    for (const car of this.cars) {
      car.x = car.axis === 'z' ? car.lateral : car.s;
      car.z = car.axis === 'z' ? car.s : car.lateral;
      car.yaw = car.axis === 'z' ? (car.dir > 0 ? 0 : Math.PI) : car.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    }

    // Write positions into the instanced meshes.
    if (this.instanced) {
      for (const group of this.instanced) {
        const { parts } = group;
        group.cars.forEach((car, i) => {
          q.setFromAxisAngle(up, car.yaw);
          pos.set(car.x, 0, car.z);
          m.compose(pos, q, one);
          group.bodyMesh.setMatrixAt(i, m);
          group.glassMesh.setMatrixAt(i, m);
          const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), car.wheelSpin || 0);
          parts.wheels.forEach((w, k) => {
            const wp = new THREE.Vector3(...w).applyQuaternion(q).add(pos);
            const wq = q.clone().multiply(spin);
            m.compose(wp, wq, one);
            group.tyreMesh.setMatrixAt(i * 4 + k, m);
            group.rimMesh.setMatrixAt(i * 4 + k, m);
          });
          if (car.taxi && group.signMesh) {
            const sp = new THREE.Vector3(0, (MODELS[car.model].body.reduce((a, p) => Math.max(a, p[1]), 0)) + 0.08, -0.25).applyQuaternion(q).add(pos);
            m.compose(sp, q, one);
            group.signMesh.setMatrixAt(car.signIndex, m);
          }
        });
        for (const mesh of [group.bodyMesh, group.glassMesh, group.tyreMesh, group.rimMesh, group.signMesh]) {
          if (mesh) mesh.instanceMatrix.needsUpdate = true;
        }
        if (group.bodyMesh.instanceColor) group.bodyMesh.instanceColor.needsUpdate = true;
      }
    } else if (this.kitInstanced) {
      for (const { mesh, cars } of this.kitInstanced) {
        cars.forEach((car, i) => {
          q.setFromAxisAngle(up, car.yaw);
          pos.set(car.x, 0, car.z);
          m.compose(pos, q, one);
          mesh.setMatrixAt(i, m);
        });
        mesh.instanceMatrix.needsUpdate = true;
      }
    } else {
      for (const car of this.cars) {
        car.object.position.set(car.x, 0, car.z);
        car.object.rotation.y = car.yaw;
      }
    }

    // Lights + sounds follow the cars.
    const head = this.headGlow.geometry.attributes.position;
    const tail = this.tailGlow.geometry.attributes.position;
    const tailColor = this.tailGlow.geometry.attributes.color;
    let poolIndex = 0;
    this.cars.forEach((car, i) => {
      q.setFromAxisAngle(up, car.yaw);
      pos.set(car.x, 0, car.z);
      const L = car.slot.parts.lights;
      // Parked cars have their lights off (pushed far below ground).
      L.head.forEach((p, k) => {
        const v = car.moving ? new THREE.Vector3(...p).applyQuaternion(q).add(pos) : new THREE.Vector3(0, -999, 0);
        head.setXYZ(i * 2 + k, v.x, v.y, v.z);
      });
      L.tail.forEach((p, k) => {
        const v = car.moving ? new THREE.Vector3(...p).applyQuaternion(q).add(pos) : new THREE.Vector3(0, -999, 0);
        tail.setXYZ(i * 2 + k, v.x, v.y, v.z);
        const b = car.braking ? 1.0 : 0.38;
        tailColor.setXYZ(i * 2 + k, b, b * 0.16, b * 0.1);
      });
      if (car.moving) {
        const front = new THREE.Vector3(0, 0.02, (car.length || MODELS[car.model].length) / 2 + 3.8).applyQuaternion(q).add(pos);
        m.compose(front, q, one);
        this.pools.setMatrixAt(poolIndex++, m);
        car.sound?.position.set(car.x, 0.5, car.z);
      }
    });
    head.needsUpdate = true;
    tail.needsUpdate = true;
    tailColor.needsUpdate = true;
    this.pools.instanceMatrix.needsUpdate = true;
  }

  /** Rectangles to keep the player from walking through parked cars. */
  parkedObstacles() {
    return this.cars
      .filter((c) => !c.moving)
      .map((c) => {
        const m = { width: c.width || MODELS[c.model].width, length: c.length || MODELS[c.model].length };
        const across = { min: c.lateral - m.width / 2, max: c.lateral + m.width / 2 };
        const along = { min: c.s - m.length / 2, max: c.s + m.length / 2 };
        return c.axis === 'z'
          ? { minX: across.min, maxX: across.max, minZ: along.min, maxZ: along.max }
          : { minX: along.min, maxX: along.max, minZ: across.min, maxZ: across.max };
      });
  }
}
