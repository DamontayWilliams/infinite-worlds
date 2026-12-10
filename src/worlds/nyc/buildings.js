import * as THREE from 'three';
import { facadeTextures, shopfrontAtlas } from '../common/textures.js';
import { mergeAll, colorize, place } from '../common/environment.js';

/**
 * City blocks. Every building is a box whose faces are covered with a
 * repeating facade texture. All buildings of one style are merged into a
 * single mesh, so ~50 buildings cost only a handful of draw calls.
 */
const TILE = 24; // metres of wall covered by one facade texture tile

/** A box with UVs scaled so windows stay the same real-world size. */
function buildingBox(width, height, depth, uOffset) {
  const geo = new THREE.BoxGeometry(width, height, depth);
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
 * side = +1 for the right side of the street (front faces -x), -1 for the left.
 */
export function buildCity(plots, rng) {
  const group = new THREE.Group();
  group.name = 'City';
  const byStyle = { brick: [], stone: [], modern: [] };
  const cornices = [];
  const towers = [];
  const shops = [];

  for (const p of plots) {
    const uOffset = rng.int(0, 7) / 8;
    // Buildings run along the street (z axis); their "front" faces the road (x).
    const geo = buildingBox(p.depth, p.height, p.width, uOffset);
    place(geo, [p.x, p.height / 2, p.z]);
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

    // Ground-floor shop front on the street-facing side.
    if (p.shop !== false) {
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
    const mesh = new THREE.Mesh(
      mergeAll(byStyle[style], { color: false }),
      new THREE.MeshLambertMaterial({ map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.1 })
    );
    mesh.name = `Buildings:${style}`;
    group.add(mesh);
  }
  group.add(new THREE.Mesh(mergeAll(cornices, { uv: false }), new THREE.MeshLambertMaterial({ vertexColors: true })));
  if (towers.length) group.add(new THREE.Mesh(mergeAll(towers, { uv: false }), new THREE.MeshLambertMaterial({ vertexColors: true })));
  if (shops.length) {
    const atlas = shopfrontAtlas();
    const shopMesh = new THREE.Mesh(
      mergeAll(shops, { color: false }),
      new THREE.MeshLambertMaterial({ map: atlas, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0.85 })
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
 * Far-away skyline: flat dark towers with lit windows, drawn without fog so
 * they read as silhouettes against the sky. MeshBasicMaterial = no lighting
 * maths at all, the cheapest possible material.
 */
export function buildSkyline(rng, { distance = 170, count = 46, spread = 260 } = {}) {
  const geos = [];
  for (let i = 0; i < count; i++) {
    const w = rng.range(10, 26);
    const h = rng.range(30, 120) * (rng.chance(0.12) ? 1.8 : 1);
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
  // The emissive map is black where there's wall, so walls read as silhouettes.
  mesh.name = 'Skyline';
  mesh.matrixAutoUpdate = false;
  return mesh;
}
