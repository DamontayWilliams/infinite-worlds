import * as THREE from 'three';
import { mergeAll, colorize, place, softDotTexture } from '../common/environment.js';
import { concretePBR, applyPBR } from '../../graphics/ProceduralPBR.js';
import { buildStreetlights, buildTrees, buildFurniture } from './streetProps.js';

/**
 * A small city park: snowy lawns, paved paths in a cross, a round plaza with
 * a fountain in the middle, benches, lamps, and trees strung with lights,
 * all behind a low iron fence with gates.
 *
 * `area` is the park's rectangle in world space. Returns the 3D group plus
 * what the world needs: walkable rectangles (lawns are walkable too),
 * obstacles, walking loops for people, and an update function.
 */
export function buildPark({ area, rng, shadows, gates }) {
  const group = new THREE.Group();
  group.name = 'Park';
  const cx = (area.minX + area.maxX) / 2;
  const cz = (area.minZ + area.maxZ) / 2;
  const w = area.maxX - area.minX;
  const d = area.maxZ - area.minZ;
  const obstacles = [];

  // ---- ground: a lightly snow-dusted lawn (canvas texture), then paths on top
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: lawnTexture(), roughness: 0.95 }));
  lawn.material.map.repeat.set(w / 6, d / 6);
  lawn.position.set(cx, 0.02, cz);
  lawn.receiveShadow = shadows;
  group.add(lawn);

  const pathMat = applyPBR(new THREE.MeshStandardMaterial(), concretePBR(), 6, 6);
  const paths = [
    place(new THREE.PlaneGeometry(3, d).rotateX(-Math.PI / 2), [cx, 0.035, cz]),
    place(new THREE.PlaneGeometry(w, 3).rotateX(-Math.PI / 2), [cx, 0.036, cz]),
    place(new THREE.CircleGeometry(7, 48).rotateX(-Math.PI / 2), [cx, 0.037, cz]),
  ];
  const pathMesh = new THREE.Mesh(mergeAll(paths, { color: false }), pathMat);
  pathMesh.receiveShadow = shadows;
  group.add(pathMesh);

  // ---- fountain: a stone basin, a central column, and falling water drops
  const stone = new THREE.MeshStandardMaterial({ color: 0x8a8478, roughness: 0.8 });
  const basin = new THREE.Mesh(
    new THREE.LatheGeometry([[0, 0.05], [2.6, 0.05], [2.7, 0.55], [2.45, 0.6], [2.4, 0.2], [0, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)), 48),
    stone
  );
  basin.position.set(cx, 0, cz);
  basin.castShadow = shadows;
  basin.receiveShadow = shadows;
  group.add(basin);
  const column = new THREE.Mesh(
    new THREE.LatheGeometry([[0.4, 0], [0.25, 0.3], [0.18, 1.3], [0.7, 1.5], [0.75, 1.65], [0.12, 1.7], [0.1, 2.2], [0, 2.3]].map(([x, y]) => new THREE.Vector2(x, y)), 24),
    stone
  );
  column.position.set(cx, 0.2, cz);
  column.castShadow = shadows;
  group.add(column);
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(2.42, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x1a2a38, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.85 })
  );
  water.position.set(cx, 0.45, cz);
  group.add(water);
  obstacles.push({ x: cx, z: cz, r: 2.8 });

  // Water drops: particles that arc out of the top bowl and fall back (one draw call).
  const N = 260;
  const pos = new Float32Array(N * 3);
  const vel = new Float32Array(N * 3);
  const respawn = (i) => {
    const a = Math.random() * Math.PI * 2;
    pos[i * 3] = cx + Math.cos(a) * 0.7;
    pos[i * 3 + 1] = 1.85;
    pos[i * 3 + 2] = cz + Math.sin(a) * 0.7;
    const out = 0.6 + Math.random() * 0.5;
    vel[i * 3] = Math.cos(a) * out;
    vel[i * 3 + 1] = 0.6 + Math.random() * 0.8;
    vel[i * 3 + 2] = Math.sin(a) * out;
  };
  for (let i = 0; i < N; i++) {
    respawn(i);
    pos[i * 3 + 1] -= Math.random() * 1.4;
  }
  const dropsGeo = new THREE.BufferGeometry();
  dropsGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const drops = new THREE.Points(
    dropsGeo,
    new THREE.PointsMaterial({ color: 0xd8e8ff, size: 0.06, map: softDotTexture(32), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  drops.frustumCulled = false;
  group.add(drops);
  const fountainSound = new THREE.Object3D();
  fountainSound.position.set(cx, 1, cz);
  group.add(fountainSound);

  // ---- trees, lamps, benches
  const trees = [];
  for (let i = 0; i < 16; i++) {
    const x = rng.range(area.minX + 2, area.maxX - 2);
    const z = rng.range(area.minZ + 2, area.maxZ - 2);
    if (Math.abs(x - cx) < 2.5 || Math.abs(z - cz) < 2.5 || Math.hypot(x - cx, z - cz) < 8.5) continue;
    trees.push({ x, z });
    obstacles.push({ x, z, r: 0.5 });
  }
  const treeGroup = buildTrees(trees, rng, { shadows });
  group.add(treeGroup);
  const lamps = [];
  for (const t of [-1, 1]) {
    lamps.push({ x: cx + 1.9, z: cz + t * 11, side: -1 }, { x: cx + t * 11, z: cz + 1.9, side: 1 });
  }
  group.add(buildStreetlights(lamps, { shadows }));
  for (const l of lamps) obstacles.push({ x: l.x, z: l.z, r: 0.2 });
  // Eight benches round the plaza, set between the four paths so none blocks a way in.
  const benches = [];
  const seats = []; // places a person could sit: just in front of each bench
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    benches.push({ type: 'bench', x: cx + Math.cos(a) * 6.3, z: cz + Math.sin(a) * 6.3, y: 0, rotation: -a - Math.PI / 2 });
    // Facing the fountain (yaw 0 = facing +z, so face along -(cos a, sin a)).
    seats.push({ x: cx + Math.cos(a) * 6.3, z: cz + Math.sin(a) * 6.3, facing: Math.atan2(-Math.cos(a), -Math.sin(a)) });
  }
  group.add(buildFurniture(benches, { shadows }));
  for (const b of benches) obstacles.push({ x: b.x, z: b.z, r: 0.6 });

  // ---- low iron fence around the edge, with gaps for the gates
  const bars = [];
  const iron = 0x15191a;
  const fenceSide = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ang = Math.atan2(x1 - x0, z1 - z0);
    for (let t = 0; t <= len; t += 0.18) {
      const x = x0 + ((x1 - x0) * t) / len;
      const z = z0 + ((z1 - z0) * t) / len;
      if (gates.some((g) => Math.hypot(g.x - x, g.z - z) < g.width / 2)) continue;
      bars.push(colorize(place(new THREE.CylinderGeometry(0.015, 0.015, 1.0, 4), [x, 0.5, z]), iron));
    }
    // top rail, broken at gates (approximate: one rail per segment between gates)
    bars.push(colorize(place(new THREE.BoxGeometry(0.04, 0.04, len), [(x0 + x1) / 2, 1.0, (z0 + z1) / 2], [0, ang, 0]), iron));
  };
  fenceSide(area.maxX, area.minZ, area.maxX, area.maxZ);
  fenceSide(area.minX, area.maxZ, area.maxX, area.maxZ);
  const fence = new THREE.Mesh(mergeAll(bars, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.5 }));
  fence.castShadow = shadows;
  group.add(fence);

  const update = (dt, t) => {
    for (let i = 0; i < N; i++) {
      vel[i * 3 + 1] -= 9.8 * dt * 0.35;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      if (pos[i * 3 + 1] < 0.45) respawn(i);
    }
    dropsGeo.attributes.position.needsUpdate = true;
    treeGroup.userData.fairy.material.opacity = 0.75 + Math.sin(t * 2.1 + 1) * 0.15;
  };

  return {
    group,
    obstacles,
    fountainSound,
    seats,
    // Path junctions for walkers: the plaza ring (just inside the benches)
    // and the four path ends. The street world links them into its path graph.
    paths: {
      center: { x: cx, z: cz },
      ring: [0, 1, 2, 3].map((k) => ({ x: cx + Math.cos((k * Math.PI) / 2) * 4.6, z: cz + Math.sin((k * Math.PI) / 2) * 4.6 })),
      ends: [
        { x: area.maxX - 1.5, z: cz }, // east, toward the main street
        { x: cx, z: area.minZ + 1.5 }, // south
        { x: area.minX + 1.5, z: cz }, // west
        { x: cx, z: area.maxZ - 1.5 }, // north, toward the cross street
      ],
    },
    // Open grass and paving where pigeons like to gather.
    birdSpots: [
      { x: cx + 5, z: cz - 9, r: 1.6 },
      { x: cx - 9, z: cz + 4, r: 1.6 },
      { x: cx + 9, z: cz + 6, r: 1.4 },
    ],
    update,
  };
}

let lawnCache = null;
function lawnTexture() {
  if (lawnCache?.image) return lawnCache;
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#3a4a34';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    const v = Math.random();
    // dark green blades with a dusting of snow
    ctx.fillStyle = v < 0.12 ? 'rgba(235,240,248,0.55)' : `rgba(${40 + v * 40},${60 + v * 50},${36 + v * 30},0.6)`;
    ctx.fillRect(Math.random() * S, Math.random() * S, 1.5, 1.5);
  }
  lawnCache = new THREE.CanvasTexture(canvas);
  lawnCache.colorSpace = THREE.SRGBColorSpace;
  lawnCache.wrapS = lawnCache.wrapT = THREE.RepeatWrapping;
  return lawnCache;
}
