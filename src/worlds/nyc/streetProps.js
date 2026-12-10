import * as THREE from 'three';
import { mergeAll, colorize, place, softDotTexture } from '../common/environment.js';

/**
 * Street furniture: lamps, trees, parked cars, benches, hydrants.
 *
 * Pattern used throughout: build each small part as a geometry, give it a
 * colour, then merge everything of one material into ONE mesh. A street with
 * 300 little parts still costs only a few draw calls.
 */

/**
 * Classic New York "bishop's crook" streetlights: a fluted cast-iron post on a
 * flared base, curving over the road to a lantern. The post's outline is a
 * lathe profile; the crook is a tube along a curve. All posts share one mesh.
 */
export function buildStreetlights(spots, { envMap = null, shadows = false } = {}) {
  const metal = [];
  const heads = [];
  const glowPositions = [];
  const pools = [];
  const reflections = [];
  const post = new THREE.LatheGeometry(
    [[0.2, 0], [0.2, 0.12], [0.15, 0.2], [0.14, 0.55], [0.1, 0.7], [0.085, 0.8], [0.07, 4.6], [0.09, 4.7], [0.06, 4.8], [0, 4.85]].map(([r, y]) => new THREE.Vector2(r, y)),
    12
  );
  for (const { x, z, side } of spots) {
    // side: +1 = right curb (the crook reaches toward -x, over the road)
    metal.push(colorize(place(post.clone(), [x, 0.15, z]), 0x1a221e));
    const curve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(x, 4.7, z),
      new THREE.Vector3(x, 5.6, z),
      new THREE.Vector3(x - side * 0.9, 5.7, z),
      new THREE.Vector3(x - side * 1.25, 5.3, z)
    );
    metal.push(colorize(new THREE.TubeGeometry(curve, 12, 0.05, 6), 0x1a221e));
    const hx = x - side * 1.25;
    metal.push(colorize(place(new THREE.ConeGeometry(0.3, 0.22, 12, 1, true), [hx, 5.2, z]), 0x1a221e));
    heads.push(place(new THREE.CylinderGeometry(0.17, 0.12, 0.3, 12), [hx, 4.98, z]));
    glowPositions.push(hx, 4.95, z);
    pools.push(place(new THREE.CircleGeometry(3.2, 24).rotateX(-Math.PI / 2), [hx, 0.03, z]));
    // On wet asphalt, a lamp makes a long shimmering streak of reflection.
    reflections.push(place(new THREE.PlaneGeometry(0.7, 5.5).rotateX(-Math.PI / 2), [hx, 0.025, z]));
  }
  post.dispose();
  const group = new THREE.Group();
  group.name = 'Streetlights';
  const posts = new THREE.Mesh(mergeAll(metal, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.45, envMap }));
  posts.castShadow = shadows;
  group.add(posts);
  group.add(new THREE.Mesh(mergeAll(heads, { uv: false, color: false }), new THREE.MeshBasicMaterial({ color: 0xffe2b0 })));
  group.add(
    new THREE.Mesh(
      mergeAll(reflections, { color: false }),
      new THREE.MeshBasicMaterial({ map: softDotTexture(64), color: 0xffb870, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending })
    )
  );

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
export function buildTrees(spots, rng, { shadows = false } = {}) {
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
  const trunks = new THREE.Mesh(mergeAll(wood, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  trunks.castShadow = shadows;
  group.add(trunks);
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

/** Benches, hydrants, bins. `items` = [{ type, x, z, rotation, y? }] (y defaults to sidewalk height). */
export function buildFurniture(items, { shadows = false } = {}) {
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
    for (const g of local) place(g, [it.x, it.y ?? 0.15, it.z], [0, it.rotation || 0, 0]); // 0.15 = on the kerb
    parts.push(...local);
  }
  const mesh = new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2, side: THREE.DoubleSide }));
  mesh.name = 'StreetFurniture';
  mesh.castShadow = shadows;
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
