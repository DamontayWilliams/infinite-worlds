import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Building blocks shared by many worlds. Everything is procedural (made from
 * code), so the project needs no downloaded models or textures.
 *
 * Performance notes for standalone headsets like the Quest:
 *  - Few lights, no real-time shadows (shadows are expensive on mobile GPUs).
 *  - InstancedMesh: draw 100 identical pillars in ONE draw call instead of 100.
 *  - Low polygon counts and fog to hide the edge of the world.
 */

/** A round ground disc with gently varied colour, so it doesn't look flat. */
export function makeGround({ radius = 30, color = 0x4a3038, rng, segments = 48, rings = 12 }) {
  // A ring with a tiny hole has many concentric rows of vertices, which gives
  // us room to paint a soft colour gradient (a plain circle has only one row).
  const disc = new THREE.RingGeometry(0.001, radius, segments, rings);
  disc.rotateX(-Math.PI / 2);

  const base = new THREE.Color(color);
  const colors = [];
  const pos = disc.attributes.position;
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z) / radius;
    const jitter = rng ? rng.range(-0.06, 0.06) : 0;
    // Slightly lighter in the middle, darker at the rim: a natural vignette.
    c.copy(base).multiplyScalar(1.15 - r * 0.45 + jitter);
    colors.push(c.r, c.g, c.b);
  }
  disc.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(
    disc,
    new THREE.MeshLambertMaterial({ vertexColors: true })
  );
  mesh.name = 'Ground';
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}

/** Warm key light + soft sky/ground fill. Two lights total — cheap and pretty. */
export function makeLights({ sky = 0xffe6c7, ground = 0x2a1c26, sun = 0xffc48a, sunIntensity = 1.6, hemiIntensity = 1.1, sunDirection = [-6, 8, -4] }) {
  const group = new THREE.Group();
  const hemi = new THREE.HemisphereLight(sky, ground, hemiIntensity);
  const dir = new THREE.DirectionalLight(sun, sunIntensity);
  dir.position.set(...sunDirection);
  group.add(hemi, dir);
  return group;
}

/** Drifting specks of light — dust in a sunbeam, or fireflies. One draw call. */
export function makeMotes({ count = 200, radius = 14, height = 6, color = 0xffd9a0, size = 0.06, rng }) {
  const positions = new Float32Array(count * 3);
  const r = () => (rng ? rng.next() : Math.random());
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * radius;
    positions[i * 3] = Math.cos(a) * d;
    positions[i * 3 + 1] = 0.3 + r() * height;
    positions[i * 3 + 2] = Math.sin(a) * d;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color,
    size,
    map: softDotTexture(),
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'Motes';
  // Animate with a cheap whole-cloud rotation + bob instead of per-particle updates.
  points.userData.animate = (dt, t) => {
    points.rotation.y += dt * 0.015;
    points.position.y = Math.sin(t * 0.25) * 0.15;
  };
  return points;
}

/** A huge soft glowing disc in the sky (sun / moon). */
export function makeSkyGlow({ color = 0xffd2a0, size = 40, position = [0, 18, -70], opacity = 0.9 }) {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: softDotTexture(128),
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      fog: false,
    })
  );
  sprite.scale.setScalar(size);
  sprite.position.set(...position);
  sprite.name = 'SkyGlow';
  return sprite;
}

/** Radial gradient texture drawn on a canvas. */
export function softDotTexture(size = 64) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Place many copies of one geometry in a single draw call.
 * `transforms` is an array of { position, rotation?, scale? }.
 */
export function makeInstanced(geometry, material, transforms) {
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  transforms.forEach((t, i) => {
    e.set(...(t.rotation || [0, 0, 0]));
    q.setFromEuler(e);
    const sc = t.scale ?? 1;
    if (typeof sc === 'number') s.setScalar(sc);
    else s.set(...sc);
    m.compose(new THREE.Vector3(...t.position), q, s);
    mesh.setMatrixAt(i, m);
    if (t.color !== undefined) mesh.setColorAt(i, new THREE.Color(t.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/**
 * A gradient sky: a huge sphere seen from the inside, coloured from the
 * horizon up. Fog is switched off for it so it always stays visible.
 */
export function makeSkyDome({ top = 0x0e1426, horizon = 0x3a3350, bottom = 0x1a1420, radius = 400 }) {
  const geometry = new THREE.SphereGeometry(radius, 24, 16);
  const colors = [];
  const t = new THREE.Color(top);
  const h = new THREE.Color(horizon);
  const b = new THREE.Color(bottom);
  const c = new THREE.Color();
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / radius; // -1 (down) .. 1 (up)
    if (y >= 0) c.copy(h).lerp(t, Math.pow(y, 0.55));
    else c.copy(h).lerp(b, Math.min(1, -y * 4));
    colors.push(c.r, c.g, c.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
  );
  mesh.name = 'SkyDome';
  mesh.renderOrder = -1;
  return mesh;
}

/** Give every vertex of a geometry one colour (for merged, vertex-coloured meshes). */
export function colorize(geometry, color) {
  const c = new THREE.Color(color);
  const count = geometry.attributes.position.count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    data[i * 3] = c.r;
    data[i * 3 + 1] = c.g;
    data[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return geometry;
}

/** Move/rotate a geometry in place: place(geo, [x,y,z], [rx,ry,rz], [sx,sy,sz]). */
export function place(geometry, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1]) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scale)
  );
  geometry.applyMatrix4(m);
  return geometry;
}

/**
 * Merge many geometries into ONE, so they draw in a single draw call.
 * (Fewer draw calls is the #1 performance win on a standalone headset.)
 * All inputs are converted to the same layout first so they can be joined.
 */
export function mergeAll(geometries, { uv = true, color = true } = {}) {
  const prepared = geometries.map((g) => {
    let geo = g.index ? g.toNonIndexed() : g;
    if (geo !== g) g.dispose();
    for (const name of Object.keys(geo.attributes)) {
      const keep = name === 'position' || name === 'normal' || (uv && name === 'uv') || (color && name === 'color');
      if (!keep) geo.deleteAttribute(name);
    }
    if (uv && !geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    }
    if (color && !geo.attributes.color) colorize(geo, 0xffffff);
    geo.clearGroups();
    return geo;
  });
  const merged = mergeGeometries(prepared, false);
  prepared.forEach((g) => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}
