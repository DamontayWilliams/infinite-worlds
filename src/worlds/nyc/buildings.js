import * as THREE from 'three';
import { facadeTextures, shopfrontAtlas, FACADE_LAYOUT } from '../common/textures.js';
import { facadePBR } from '../../graphics/ProceduralPBR.js';
import { mergeAll, colorize, place } from '../common/environment.js';

/**
 * City blocks. Every building is a box whose faces are covered with a
 * repeating facade texture. All buildings of one style are merged into a
 * single mesh, so ~50 buildings cost only a handful of draw calls.
 */
const TILE = 24; // metres of wall covered by one facade texture tile

/** A box with UVs scaled so windows stay the same real-world size. */
function buildingBox(width, height, depth, uOffset, { openBottom = false } = {}) {
  const geo = new THREE.BoxGeometry(width, height, depth);
  if (openBottom) {
    // Remove the underside (it would show as a "lid" over a stairwell below):
    // squash its four corners into a single point so it has no area.
    const pos = geo.attributes.position;
    for (let v = 12; v < 16; v++) pos.setXYZ(v, 0, height / 2, 0);
  }
  const uv = geo.attributes.uv;
  // BoxGeometry faces, 4 vertices each, in this order: +x, -x, +y, -y, +z, -z
  for (let face = 0; face < 6; face++) {
    for (let v = 0; v < 4; v++) {
      const i = face * 4 + v;
      if (face === 2 || face === 3) {
        uv.setXY(i, 0.002, 0.998); // roof/floor: a plain patch of wall colour
        continue;
      }
      const span = face < 2 ? depth : width;
      uv.setXY(i, uv.getX(i) * (span / TILE) + uOffset, uv.getY(i) * (height / TILE));
    }
  }
  return geo;
}

/**
 * Build the street's buildings.
 * `plots` is a list of { x, z, width (along z), depth (along x), height, style, side, shop }.
 * Optional: `openGround` (metres) leaves the ground floor out of the solid
 * box so a walk-in interior can sit there; `enterable` skips the painted
 * shop-front (the interior provides a real one).
 * side = +1 for the right side of the street (front faces -x), -1 for the left.
 */
export function buildCity(plots, rng, { envMap = null, shadows = false } = {}) {
  const group = new THREE.Group();
  group.name = 'City';
  const byStyle = { brick: [], stone: [], modern: [] };
  const cornices = [];
  const towers = [];
  const shops = [];
  const escapes = [];

  for (const p of plots) {
    const uOffset = rng.int(0, 7) / 8;
    // Buildings run along the street (z axis); their "front" faces the road (x).
    const base = p.openGround || 0;
    const geo = buildingBox(p.depth, p.height - base, p.width, uOffset, { openBottom: base > 0 });
    place(geo, [p.x, base + (p.height - base) / 2, p.z]);
    byStyle[p.style].push(geo);

    // Cornice: a projecting ledge along the top edge.
    cornices.push(colorize(place(new THREE.BoxGeometry(p.depth + 0.5, 0.45, p.width + 0.3), [p.x, p.height + 0.1, p.z]), p.style === 'modern' ? 0x30343c : 0x3a2c26));

    // Rooftop water towers — a classic New York silhouette.
    if (p.style !== 'modern' && p.height < 30 && rng.chance(0.45)) {
      const tx = p.x + rng.range(-p.depth / 4, p.depth / 4);
      const tz = p.z + rng.range(-p.width / 4, p.width / 4);
      const base = p.height + 0.3;
      towers.push(colorize(place(new THREE.CylinderGeometry(1.1, 1.1, 2.4, 10), [tx, base + 2.6, tz]), 0x5a4030));
      towers.push(colorize(place(new THREE.ConeGeometry(1.25, 1.1, 10), [tx, base + 4.35, tz]), 0x3a2a22));
      for (const [lx, lz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) {
        towers.push(colorize(place(new THREE.BoxGeometry(0.12, 1.5, 0.12), [tx + lx, base + 0.75, tz + lz]), 0x2a2420));
      }
    }

    // Fire escapes: zig-zag iron stairs on the front of older brick walk-ups.
    if (p.style === 'brick' && p.height > 11 && p.width > 6 && p.shop !== false && rng.chance(0.65)) {
      escapes.push(...fireEscape(p, rng));
    }

    // Ground-floor shop front on the street-facing side.
    if (p.shop !== false && !p.enterable) {
      const variant = p.shop ?? rng.int(0, 3);
      const frontX = p.x - (p.side * p.depth) / 2 - p.side * 0.02;
      const plane = new THREE.PlaneGeometry(p.width - 0.8, 4);
      const uv = plane.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (variant + uv.getX(i)) / 4);
      place(plane, [frontX, 2.1, p.z], [0, p.side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]);
      shops.push(plane);
    }
  }

  for (const style of Object.keys(byStyle)) {
    if (byStyle[style].length === 0) continue;
    const { map, emissiveMap } = facadeTextures(style);
    // PBR facade: recessed glossy windows (normal + roughness maps) that
    // reflect the night sky, matte masonry, and lit windows that glow.
    const pbr = facadePBR(style, FACADE_LAYOUT[style]);
    const mesh = new THREE.Mesh(
      mergeAll(byStyle[style], { color: false }),
      new THREE.MeshStandardMaterial({
        map,
        emissiveMap,
        emissive: 0xffffff,
        emissiveIntensity: 1.15,
        normalMap: pbr.normalMap,
        roughnessMap: pbr.roughnessMap,
        roughness: 1,
        metalness: 0,
        envMap,
        envMapIntensity: 1.4,
      })
    );
    mesh.name = `Buildings:${style}`;
    mesh.receiveShadow = shadows;
    group.add(mesh);
  }
  const stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const corniceMesh = new THREE.Mesh(mergeAll(cornices, { uv: false }), stone);
  corniceMesh.castShadow = shadows;
  group.add(corniceMesh);
  if (towers.length) group.add(new THREE.Mesh(mergeAll(towers, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })));
  if (escapes.length) {
    const iron = new THREE.Mesh(mergeAll(escapes, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.55, envMap }));
    iron.name = 'FireEscapes';
    iron.castShadow = shadows;
    group.add(iron);
  }
  if (shops.length) {
    const atlas = shopfrontAtlas();
    const shopMesh = new THREE.Mesh(
      mergeAll(shops, { color: false }),
      new THREE.MeshStandardMaterial({ map: atlas, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.25, metalness: 0.1, envMap })
    );
    shopMesh.name = 'Shopfronts';
    group.add(shopMesh);
  }
  for (const child of group.children) {
    child.matrixAutoUpdate = false;
    child.updateMatrix();
  }
  return group;
}

/**
 * A New York fire escape: a landing on each floor (from the 2nd up), with
 * railings, and a slanted stair between landings that switches direction
 * every floor. Built from thin boxes, merged with everything else made of iron.
 */
function fireEscape(p, rng) {
  const parts = [];
  const iron = 0x1c1f22;
  const front = p.x - (p.side * p.depth) / 2; // the wall facing the street
  const out = -p.side; // direction from the wall toward the street
  const width = Math.min(4.2, p.width - 1.5);
  const depth = 1.15;
  const cz = p.z + rng.range(-0.3, 0.3) * (p.width - width);
  const x = front + out * (depth / 2 + 0.05);
  const bar = (sx, sy, sz, px, py, pz, rot = [0, 0, 0]) => parts.push(colorize(place(new THREE.BoxGeometry(sx, sy, sz), [px, py, pz], rot), iron));
  for (let y = 6; y < p.height - 1.5; y += 3) {
    bar(depth, 0.05, width, x, y, cz); // landing floor (grating)
    bar(0.04, 0.9, width, x + out * depth / 2, y + 0.45, cz); // front railing (shown as a fine mesh panel)
    bar(depth, 0.04, 0.04, x, y + 0.9, cz - width / 2); // side top rails
    bar(depth, 0.04, 0.04, x, y + 0.9, cz + width / 2);
    for (let k = 0; k <= 8; k++) bar(0.03, 0.9, 0.03, x + out * depth / 2, y + 0.45, cz - width / 2 + (k * width) / 8); // balusters
    // Stair from this landing down to the one below, alternating direction.
    if (y > 6) {
      const flip = ((y / 3) % 2 ? 1 : -1) * (width / 4);
      const run = Math.hypot(3, width / 2);
      const angle = Math.atan2(3, width / 2);
      bar(0.55, 0.05, run, x - out * 0.2, y - 1.5, cz + flip * 0.5, [-angle * Math.sign(flip), 0, 0]);
    }
  }
  return parts;
}

/**
 * Far-away skyline: flat dark towers with lit windows, drawn without fog so
 * they read as silhouettes against the sky. MeshBasicMaterial = no lighting
 * maths at all, the cheapest possible material.
 */
export function buildSkyline(rng, { distance = 170, count = 46, spread = 260, heightScale = 1 } = {}) {
  const geos = [];
  for (let i = 0; i < count; i++) {
    const w = rng.range(10, 26);
    const h = rng.range(30, 120) * (rng.chance(0.12) ? 1.8 : 1) * heightScale;
    const x = rng.range(-spread / 2, spread / 2);
    const z = -distance - rng.range(0, 70);
    const geo = buildingBox(w, h, w, rng.int(0, 7) / 8);
    place(geo, [x, h / 2 - 2, z]);
    geos.push(geo);
    if (h > 110) {
      // a spire on the tallest ones
      geos.push(place(new THREE.ConeGeometry(w * 0.12, h * 0.18, 6), [x, h + h * 0.09 - 2, z]));
    }
  }
  const { emissiveMap } = facadeTextures('modern');
  const mesh = new THREE.Mesh(
    mergeAll(geos, { color: false }),
    new THREE.MeshBasicMaterial({ map: emissiveMap, color: 0x9aa0b8, fog: false })
  );
  mesh.frustumCulled = true;
  // The emissive map is black where there's wall, so walls read as silhouettes.
  mesh.name = 'Skyline';
  mesh.matrixAutoUpdate = false;
  return mesh;
}
