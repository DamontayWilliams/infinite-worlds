import * as THREE from 'three';
import { mergeAll, colorize, place, softDotTexture } from '../common/environment.js';

/**
 * Street furniture: lamps, trees, parked cars, benches, hydrants.
 *
 * Pattern used throughout: build each small part as a geometry, give it a
 * colour, then merge everything of one material into ONE mesh. A street with
 * 300 little parts still costs only a few draw calls.
 */

/** Streetlights. Returns { mesh, heads, glows, pools, positions }. */
export function buildStreetlights(spots) {
  const metal = [];
  const heads = [];
  const glowPositions = [];
  const pools = [];
  for (const { x, z, side } of spots) {
    // side: +1 = right curb (arm reaches toward -x, over the road)
    metal.push(colorize(place(new THREE.CylinderGeometry(0.07, 0.11, 5.4, 8), [x, 2.7, z]), 0x1f2622));
    metal.push(colorize(place(new THREE.CylinderGeometry(0.16, 0.2, 0.5, 8), [x, 0.25, z]), 0x1f2622));
    metal.push(colorize(place(new THREE.BoxGeometry(1.3, 0.08, 0.08), [x - side * 0.6, 5.35, z]), 0x1f2622));
    const hx = x - side * 1.2;
    metal.push(colorize(place(new THREE.ConeGeometry(0.32, 0.28, 10, 1, true), [hx, 5.25, z]), 0x1f2622));
    heads.push(place(new THREE.SphereGeometry(0.16, 10, 6), [hx, 5.12, z]));
    glowPositions.push(hx, 5.05, z);
    pools.push(place(new THREE.CircleGeometry(3.2, 24).rotateX(-Math.PI / 2), [hx, 0.03, z]));
  }
  const group = new THREE.Group();
  group.name = 'Streetlights';
  group.add(new THREE.Mesh(mergeAll(metal, { uv: false }), new THREE.MeshLambertMaterial({ vertexColors: true })));
  group.add(new THREE.Mesh(mergeAll(heads, { uv: false, color: false }), new THREE.MeshBasicMaterial({ color: 0xffe2b0 })));

  // Glows: one Points object = one draw call for every lamp's halo.
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glowPositions, 3));
  group.add(
    new THREE.Points(
      glowGeo,
      new THREE.PointsMaterial({
        size: 2.4,
        map: softDotTexture(64),
        color: 0xffc98a,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );

  // Pools of light on the ground — painted, not computed. Much cheaper than real lights.
  group.add(
    new THREE.Mesh(
      mergeAll(pools, { color: false }),
      new THREE.MeshBasicMaterial({
        map: softDotTexture(64),
        color: 0xffb870,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );
  return group;
}

/**
 * Bare winter street trees, strung with warm fairy lights. Each tree is a
 * trunk plus a fan of branches (thin tilted cylinders) that split once more;
 * the lights are dotted along the branches.
 */
export function buildTrees(spots, rng) {
  const wood = [];
  const lights = [];
  const up = new THREE.Vector3(0, 1, 0);
  const addBranch = (from, dir, length, radius, depth) => {
    const to = from.clone().addScaledVector(dir, length);
    const geo = new THREE.CylinderGeometry(radius * 0.6, radius, length, 5);
    geo.translate(0, length / 2, 0);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    geo.translate(from.x, from.y, from.z);
    wood.push(colorize(geo, 0x2e211a));
    // fairy lights along the branch
    for (let k = 1; k <= 3; k++) {
      const p = from.clone().lerp(to, k / 3.2);
      lights.push(p.x + rng.range(-0.05, 0.05), p.y + rng.range(-0.05, 0.05), p.z + rng.range(-0.05, 0.05));
    }
    if (depth > 0) {
      for (let k = 0; k < 2; k++) {
        const d2 = dir.clone().add(new THREE.Vector3(rng.range(-0.6, 0.6), rng.range(0.1, 0.5), rng.range(-0.6, 0.6))).normalize();
        addBranch(to, d2, length * rng.range(0.55, 0.75), radius * 0.6, depth - 1);
      }
    }
  };
  for (const { x, z } of spots) {
    const s = rng.range(0.9, 1.2);
    wood.push(colorize(place(new THREE.BoxGeometry(1.2, 0.1, 1.2), [x, 0.2, z]), 0x3a2e26)); // tree pit edge
    const trunkTop = 2.6 * s;
    wood.push(colorize(place(new THREE.CylinderGeometry(0.09, 0.15, trunkTop, 7), [x, trunkTop / 2 + 0.15, z]), 0x2e211a));
    const crown = new THREE.Vector3(x, trunkTop + 0.15, z);
    const n = rng.int(4, 6);
    for (let b = 0; b < n; b++) {
      const a = (b / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const tilt = rng.range(0.35, 0.75);
      const dir = new THREE.Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt));
      addBranch(crown, dir, rng.range(1.1, 1.6) * s, 0.07, 2);
    }
  }
  const group = new THREE.Group();
  group.name = 'Trees';
  group.add(new THREE.Mesh(mergeAll(wood, { uv: false }), new THREE.MeshLambertMaterial({ vertexColors: true })));
  const lightGeo = new THREE.BufferGeometry();
  lightGeo.setAttribute('position', new THREE.Float32BufferAttribute(lights, 3));
  const fairy = new THREE.Points(
    lightGeo,
    new THREE.PointsMaterial({
      size: 0.14,
      map: softDotTexture(32),
      color: 0xffd38f,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  fairy.name = 'FairyLights';
  group.add(fairy);
  group.userData.fairy = fairy;
  return group;
}

/** Parked cars along both curbs. Some are yellow cabs. */
export function buildCars(spots, rng) {
  const parts = [];
  const palette = [0x8a3a34, 0x3f5878, 0x6a7078, 0x9a9284, 0x4a4e58, 0x5e7660, 0xb8b0a0];
  for (const { x, z, facing } of spots) {
    const taxi = rng.chance(0.4);
    const body = taxi ? 0xe3b22c : rng.pick(palette);
    const car = [
      colorize(place(new THREE.BoxGeometry(1.8, 0.62, 4.4), [0, 0.62, 0]), body),
      colorize(place(new THREE.BoxGeometry(1.62, 0.52, 2.2), [0, 1.18, -0.15]), 0x2a3442),
      colorize(place(new THREE.BoxGeometry(1.66, 0.06, 2.0), [0, 1.46, -0.15]), body),
      colorize(place(new THREE.BoxGeometry(1.4, 0.12, 0.05), [0, 0.72, 2.21]), 0xfff1c8), // headlights
      colorize(place(new THREE.BoxGeometry(1.5, 0.1, 0.05), [0, 0.78, -2.21]), 0x8a1a1a), // tail lights
    ];
    if (taxi) car.push(colorize(place(new THREE.BoxGeometry(0.55, 0.16, 0.22), [0, 1.57, -0.15]), 0xfff3c4));
    for (const [wx, wz] of [[-0.84, 1.4], [0.84, 1.4], [-0.84, -1.4], [0.84, -1.4]]) {
      car.push(colorize(place(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12), [wx, 0.33, wz], [0, 0, Math.PI / 2]), 0x111111));
    }
    for (const g of car) place(g, [x, 0, z], [0, facing > 0 ? 0 : Math.PI, 0]);
    parts.push(...car);
  }
  const mesh = new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'Cars';
  return mesh;
}

/** Benches, hydrants, bins. `items` = [{ type, x, z, rotation }]. */
export function buildFurniture(items) {
  const parts = [];
  for (const it of items) {
    const local = [];
    if (it.type === 'bench') {
      for (let k = 0; k < 3; k++) local.push(colorize(place(new THREE.BoxGeometry(1.8, 0.05, 0.12), [0, 0.48, -0.15 + k * 0.15]), 0x6b4a30));
      for (let k = 0; k < 2; k++) local.push(colorize(place(new THREE.BoxGeometry(1.8, 0.1, 0.04), [0, 0.68 + k * 0.16, -0.28], [-0.2, 0, 0]), 0x6b4a30));
      for (const lx of [-0.8, 0.8]) local.push(colorize(place(new THREE.BoxGeometry(0.06, 0.48, 0.5), [lx, 0.24, -0.08]), 0x1f2622));
    } else if (it.type === 'hydrant') {
      local.push(colorize(place(new THREE.CylinderGeometry(0.13, 0.16, 0.6, 10), [0, 0.3, 0]), 0x8f2420));
      local.push(colorize(place(new THREE.SphereGeometry(0.14, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.6, 0]), 0x8f2420));
      local.push(colorize(place(new THREE.CylinderGeometry(0.05, 0.05, 0.4, 8), [0, 0.42, 0], [0, 0, Math.PI / 2]), 0x8f2420));
    } else if (it.type === 'bin') {
      local.push(colorize(place(new THREE.CylinderGeometry(0.28, 0.24, 0.9, 12, 1, true), [0, 0.45, 0]), 0x23382e));
    }
    for (const g of local) place(g, [it.x, 0.15, it.z], [0, it.rotation || 0, 0]);
    parts.push(...local);
  }
  const mesh = new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.name = 'StreetFurniture';
  return mesh;
}

/**
 * Gently falling snow around the player. Only 700 flakes, recycled: when a
 * flake falls below the ground it reappears at the top.
 */
export function buildSnow({ count = 700, area = 34, height = 16 } = {}) {
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * area;
    positions[i * 3 + 1] = Math.random() * height;
    positions[i * 3 + 2] = (Math.random() - 0.5) * area;
    speeds[i] = 0.35 + Math.random() * 0.45;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const snow = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ size: 0.07, map: softDotTexture(32), color: 0xf4f1ff, transparent: true, opacity: 0.85, depthWrite: false })
  );
  snow.name = 'Snow';
  snow.frustumCulled = false;
  snow.userData.update = (dt, t, center) => {
    snow.position.set(center.x, 0, center.z); // the snow box follows you
    const p = geometry.attributes.position.array;
    for (let i = 0; i < count; i++) {
      p[i * 3 + 1] -= speeds[i] * dt;
      p[i * 3] += Math.sin(t * 0.6 + i) * 0.12 * dt; // a little sideways drift
      if (p[i * 3 + 1] < 0) p[i * 3 + 1] += height;
    }
    geometry.attributes.position.needsUpdate = true;
  };
  return snow;
}
