import * as THREE from 'three';
import { mergeAll, colorize, place } from '../common/environment.js';
import { signTexture, paintingTexture, neonOpenTexture } from '../common/textures.js';
import { woodFloorPBR, plasterPBR, concretePBR, applyPBR } from '../../graphics/ProceduralPBR.js';

/**
 * Walk-in shops for the street's ground floors.
 *
 * Each interior is built in its own local space:
 *   x  from -W/2 to W/2   (along the street)
 *   z  from -D to 0       (z = 0 is the shop front, facing the street)
 * and the street world rotates/places it behind a building's facade.
 *
 * Lighting is "baked": no extra real lights (each real light makes every
 * surface in the whole city more expensive to draw). Instead the ceiling
 * fixtures glow and surfaces get a faint warm emissive "bounce".
 */
export const SHOP_TYPES = {
  books: { name: 'Margins & Co. Books', sign: ['#2c3a52', '#f1e6cf'], skin: 0x2c3a52, wall: [205, 186, 158], floor: 'wood' },
  deli: { name: 'Corner Deli', sign: ['#7a1e1e', '#fff3d8'], skin: 0x6b1e1e, wall: [226, 218, 200], floor: 'tile' },
  lobby: { name: '214 Lobby', sign: ['#1c1c1e', '#d8c08a'], skin: 0x1c1c1e, wall: [196, 176, 150], floor: 'stone' },
  laundry: { name: 'Bubbles Laundromat', sign: ['#1f4a5a', '#e8f4f6'], skin: 0x1f4a5a, wall: [212, 222, 224], floor: 'tile' },
  diner: { name: 'Blue Plate Diner', sign: ['#1f3a5a', '#ff6a5a'], skin: 0x1f3a5a, wall: [232, 222, 206], floor: 'tile' },
  gallery: { name: 'Gallery Nine', sign: ['#f2efe8', '#1a1a1a'], skin: 0xe8e4dc, wall: [236, 232, 224], floor: 'wood' },
};

export function buildShopInterior({ type, W, D, H = 4, rng, shadows }) {
  const spec = SHOP_TYPES[type];
  const group = new THREE.Group();
  group.name = `Shop:${type}`;
  const obstacles = [];
  const people = [];
  const sitters = [];
  const warm = new THREE.Color(0x2a1a10);

  // ---- floor, walls, ceiling
  const floorMat = new THREE.MeshStandardMaterial({ emissive: warm, emissiveIntensity: 0.6 });
  if (spec.floor === 'wood') applyPBR(floorMat, woodFloorPBR(), W / 4, D / 4);
  else if (spec.floor === 'stone') applyPBR(floorMat, concretePBR(), W / 3, D / 3);
  else applyPBR(floorMat, checkerTiles(), W / 2, D / 2);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), floorMat);
  floor.position.set(0, 0.01, -D / 2);
  floor.receiveShadow = shadows;
  group.add(floor);

  const wallMat = applyPBR(new THREE.MeshStandardMaterial({ emissive: warm, emissiveIntensity: 0.5 }), plasterPBR(spec.wall), 3, 1.5);
  const pieces = [];
  const wall = (x, y, z, sx, sy, sz) => pieces.push(place(new THREE.BoxGeometry(sx, sy, sz), [x, y, z]));
  wall(-W / 2, H / 2, -D / 2, 0.2, H, D); // sides
  wall(W / 2, H / 2, -D / 2, 0.2, H, D);
  wall(0, H / 2, -D, W, H, 0.2); // back
  // Front: doorway (1.3 m) in the middle, display windows either side.
  const front = [];
  const side = (W - 1.3) / 2;
  const winW = Math.max(0.8, side - 0.9);
  for (const s of [-1, 1]) {
    const edge = s * (W / 2 - 0.3);
    front.push([edge, H / 2, 0.6, H]); // pier at the corner
    front.push([s * (0.65 + 0.15), H / 2, 0.3, H]); // pier by the door
    const cx = s * (0.95 + winW / 2);
    front.push([cx, 0.35, winW, 0.7]); // below the window
    front.push([cx, (3.4 + H) / 2, winW, H - 3.4]); // above
  }
  front.push([0, (2.5 + H) / 2, 1.3, H - 2.5]); // over the door
  for (const [x, y, sx, sy] of front) wall(x, y, 0, sx, sy, 0.2);
  const walls = new THREE.Mesh(mergeAll(pieces, { color: false }), wallMat);
  walls.castShadow = shadows;
  walls.receiveShadow = shadows;
  group.add(walls);
  // Painted outer skin of the shop front, plus glass and a sign.
  const skin = front.map(([x, y, sx, sy]) => place(new THREE.BoxGeometry(sx + 0.02, sy + 0.02, 0.04), [x, y, 0.12]));
  // Pilasters at both ends hide the side walls' plaster edges from the street.
  for (const e of [-1, 1]) skin.push(place(new THREE.BoxGeometry(0.4, H, 0.3), [e * W / 2, H / 2, 0.05]));
  group.add(new THREE.Mesh(mergeAll(skin, { color: false }), new THREE.MeshStandardMaterial({ color: spec.skin, roughness: 0.45, metalness: 0.1 })));
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fb8c8, transparent: true, opacity: 0.12, roughness: 0.04, metalness: 0.3, depthWrite: false });
  for (const s of [-1, 1]) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(winW, 2.7), glass);
    pane.position.set(s * (0.95 + winW / 2), 2.05, 0);
    group.add(pane);
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(W - 1, 3.6), 0.7), new THREE.MeshBasicMaterial({ map: signTexture(spec.name, { bg: spec.sign[0], fg: spec.sign[1], border: spec.sign[1] }) }));
  sign.position.set(0, 3.15, 0.16);
  group.add(sign);
  group.add(openSign(-(0.95 + winW / 2), 2.75, -0.12));

  // (Ceilings face down, so the sky light barely reaches them: a little emissive keeps them from going brown.)
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8d0c4, roughness: 0.9, emissive: 0x4a3e32, emissiveIntensity: 1 }));
  ceiling.position.set(0, H, -D / 2);
  ceiling.castShadow = shadows;
  group.add(ceiling);
  // Glowing ceiling fixtures (the "light" of the room, at no lighting cost).
  const fixtures = [];
  for (let z = -1.5; z > -D + 0.5; z -= 2.5) for (const x of [-W / 4, W / 4]) fixtures.push(place(new THREE.BoxGeometry(0.9, 0.05, 0.3), [x, H - 0.03, z]));
  group.add(new THREE.Mesh(mergeAll(fixtures, { uv: false, color: false }), new THREE.MeshBasicMaterial({ color: type === 'laundry' ? 0xe8f4ff : 0xffe6c0 })));

  // ---- furnishings, per shop type (all merged into one vertex-coloured mesh)
  const parts = [];
  const box = (sx, sy, sz, x, y, z, color, rot) => parts.push(colorize(place(new THREE.BoxGeometry(sx, sy, sz), [x, y, z], rot || [0, 0, 0]), color));
  const cyl = (r, h, x, y, z, color) => parts.push(colorize(place(new THREE.CylinderGeometry(r, r, h, 10), [x, y, z]), color));
  const shelfWall = (x0, x1, z, items) => {
    for (let y = 0.3; y < 2.4; y += 0.5) {
      box(x1 - x0, 0.04, 0.4, (x0 + x1) / 2, y, z, 0x5a3a26);
      for (let x = x0 + 0.08; x < x1 - 0.08; ) {
        const w = items(x, y + 0.02, z);
        x += w;
      }
    }
    box(x1 - x0, 2.4, 0.05, (x0 + x1) / 2, 1.2, z - 0.2, 0x3b2418);
  };
  const book = (x, y, z) => {
    const w = rng.range(0.03, 0.06);
    const h = rng.range(0.22, 0.34);
    box(w, h, 0.26, x, y + h / 2, z + 0.02, new THREE.Color().setHSL(rng.range(0, 1), rng.range(0.25, 0.55), rng.range(0.2, 0.5)), [0, 0, rng.range(-0.04, 0.04)]);
    return w + 0.003;
  };
  const can = (x, y, z) => {
    cyl(0.04, 0.12, x, y + 0.06, z + 0.05, rng.pick([0xc23b22, 0xe8b020, 0x2a6aa0, 0x3a8a4a, 0xf0e6d8]));
    return 0.1;
  };

  if (type === 'books') {
    shelfWall(-W / 2 + 0.3, W / 2 - 0.3, -D + 0.35, book);
    for (const s of [-1, 1]) {
      const x = s * (W / 2 - 0.35);
      for (let y = 0.3; y < 2.4; y += 0.5) {
        box(0.4, 0.04, D - 2.5, x, y, -D / 2 - 0.8, 0x5a3a26);
        for (let z = -D + 1; z < -1.8; z += rng.range(0.035, 0.06)) box(0.26, rng.range(0.22, 0.34), 0.04, x, y + 0.15, z, new THREE.Color().setHSL(rng.range(0, 1), 0.4, rng.range(0.2, 0.45)));
      }
      obstacles.push({ minX: x - 0.3, maxX: x + 0.3, minZ: -D, maxZ: -1.6 });
    }
    box(1.6, 0.06, 0.9, 0, 0.78, -D / 2, 0x6a4630);
    for (const [lx, lz] of [[-0.7, -0.35], [0.7, -0.35], [-0.7, 0.35], [0.7, 0.35]]) box(0.06, 0.76, 0.06, lx, 0.38, -D / 2 + lz, 0x3b2418);
    for (let i = 0; i < 6; i++) box(0.2, 0.05, 0.28, rng.range(-0.6, 0.6), 0.83, -D / 2 + rng.range(-0.3, 0.3), new THREE.Color().setHSL(rng.range(0, 1), 0.4, 0.4), [0, rng.range(0, 3), 0]);
    obstacles.push({ minX: -0.9, maxX: 0.9, minZ: -D / 2 - 0.55, maxZ: -D / 2 + 0.55 });
    people.push({ x: W / 2 - 1.2, z: -D + 1.4, facing: Math.PI * 0.8 });
  } else if (type === 'deli') {
    box(W * 0.55, 1.0, 0.8, -W * 0.1, 0.5, -D + 1.6, 0x8a2a22); // counter
    box(W * 0.55, 0.05, 0.85, -W * 0.1, 1.02, -D + 1.6, 0xd8d0c4);
    box(1.2, 0.5, 0.6, -W * 0.1 - 0.6, 1.3, -D + 1.6, 0xcfe0e8); // display case
    shelfWall(-W / 2 + 0.3, W / 2 - 0.3, -D + 0.35, can);
    for (const z of [-2.2, -3.4]) {
      if (z < -D + 2.5) continue;
      box(W * 0.5, 1.5, 0.5, 0.3, 0.75, z, 0x6a6a6a);
      for (let y = 0.3; y < 1.5; y += 0.35) for (let x = -W * 0.2 + 0.3; x < W * 0.3 + 0.2; x += 0.11) cyl(0.04, 0.12, x, y + 0.06, z + 0.28, rng.pick([0xc23b22, 0xe8b020, 0x2a6aa0, 0x3a8a4a, 0xa03a8a]));
      obstacles.push({ minX: 0.3 - W * 0.25, maxX: 0.3 + W * 0.25, minZ: z - 0.3, maxZ: z + 0.3 });
    }
    box(0.9, 2.0, 0.7, W / 2 - 0.6, 1.0, -1.4, 0xd8e8f0); // drinks fridge
    obstacles.push({ minX: -W * 0.38, maxX: W * 0.18, minZ: -D + 1.1, maxZ: -D + 2.05 }, { minX: W / 2 - 1.1, maxX: W / 2, minZ: -1.8, maxZ: -1.0 });
    people.push({ x: -W * 0.1, z: -D + 0.8, facing: 0 });
  } else if (type === 'lobby') {
    box(2.2, 2.6, 0.15, -0.8, 1.3, -D + 0.12, 0x8a6a3a); // elevator surround
    box(1.2, 2.2, 0.06, -0.8, 1.1, -D + 0.22, 0xb89a5a); // brass doors
    box(0.02, 2.2, 0.08, -0.8, 1.1, -D + 0.24, 0x3a2a1a);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) box(0.22, 0.14, 0.04, W / 2 - 0.15, 1.0 + r * 0.18, -D + 1.2 + c * 0.25, 0x8a7a5a); // mailboxes
    box(1.6, 0.45, 0.5, -W / 2 + 0.5, 0.25, -2.4, 0x3b2418); // bench
    cyl(0.28, 0.5, W / 2 - 0.6, 0.25, -1.2, 0x8a4a30);
    obstacles.push({ minX: -W / 2, maxX: -W / 2 + 0.8, minZ: -3.2, maxZ: -1.6 }, { x: W / 2 - 0.6, z: -1.2, r: 0.35 });
    people.push({ x: 0.6, z: -D + 1.2, facing: 0.3 });
  } else if (type === 'laundry') {
    for (let x = -W / 2 + 0.6; x < W / 2 - 0.5; x += 0.75) {
      box(0.68, 0.9, 0.7, x, 0.45, -D + 0.45, 0xeef2f2);
      box(0.68, 0.9, 0.7, x, 1.35, -D + 0.45, 0xe2e8e8);
      cyl(0.2, 0.02, x, 0.5, -D + 0.81, 0x3a4a5a);
      cyl(0.2, 0.02, x, 1.4, -D + 0.81, 0x3a4a5a);
    }
    obstacles.push({ minX: -W / 2, maxX: W / 2, minZ: -D, maxZ: -D + 0.9 });
    box(2.0, 0.06, 0.7, 0, 0.9, -D / 2, 0xd8d0c4); // folding table
    box(1.9, 0.86, 0.6, 0, 0.43, -D / 2, 0x8a8a8a);
    obstacles.push({ minX: -1.05, maxX: 1.05, minZ: -D / 2 - 0.4, maxZ: -D / 2 + 0.4 });
    for (const x of [-W / 2 + 0.4]) for (let z = -1.6; z > -D + 1.6; z -= 0.6) box(0.45, 0.45, 0.45, x, 0.23, z, 0x2a5a7a);
    people.push({ x: 0.9, z: -D / 2 + 0.8, facing: Math.PI });
  } else if (type === 'diner') {
    // Red vinyl booths down one side, a long counter with stools down the other.
    const bx = -W / 2 + 0.75;
    for (let z = -1.6; z > -D + 1.4; z -= 2.0) {
      box(1.3, 0.05, 0.75, bx + 0.1, 0.76, z - 0.9, 0xe8e4dc); // table top
      box(0.1, 0.72, 0.1, bx + 0.1, 0.38, z - 0.9, 0x8a8a8a);
      for (const dz of [0, -1.8]) {
        box(1.3, 0.45, 0.5, bx, 0.23, z + dz, 0x9a1e22); // seat
        box(1.3, 0.7, 0.14, bx, 0.8, z + dz + (dz === 0 ? 0.2 : -0.2), 0x9a1e22); // backrest
      }
      obstacles.push({ minX: -W / 2, maxX: bx + 0.8, minZ: z - 2.1, maxZ: z + 0.3 });
    }
    sitters.push({ x: bx, z: -1.6, facing: Math.PI }, { x: bx, z: -5.4, facing: 0 });
    const cx = W / 2 - 0.55;
    box(0.7, 1.05, D - 3.2, cx, 0.52, -D / 2 - 0.6, 0xd8d0c4); // counter
    box(0.8, 0.05, D - 3.1, cx - 0.05, 1.07, -D / 2 - 0.6, 0x2a6a8a);
    for (let z = -2.4; z > -D + 1.4; z -= 1.0) {
      cyl(0.18, 0.06, cx - 0.75, 0.75, z, 0xc23b3b); // stool seat
      cyl(0.04, 0.72, cx - 0.75, 0.36, z, 0xb8bcc4);
    }
    obstacles.push({ minX: cx - 0.95, maxX: W / 2, minZ: -D + 1.0, maxZ: -2.0 });
    sitters.push({ x: cx - 0.75, z: -4.4, facing: Math.PI / 2 });
    people.push({ x: W / 2 - 0.25, z: -D + 0.6, facing: -Math.PI / 2 }); // cook at the pass
    // A pie under a glass dome on the counter, and a menu board on the back wall.
    cyl(0.14, 0.05, cx, 1.12, -3.0, 0xd89a4a);
    const menu = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9), new THREE.MeshBasicMaterial({ map: signTexture('Pie · Coffee · Eggs', { bg: '#1a1a1a', fg: '#f4efe6', border: '#ff6a5a' }) }));
    menu.position.set(-0.4, 2.6, -D + 0.12);
    group.add(menu);
  } else {
    // gallery: framed paintings on white walls, a long bench
    let k = 0;
    for (const s of [-1, 1]) {
      for (let z = -1.8; z > -D + 0.8; z -= 2.2) {
        const art = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.25), new THREE.MeshStandardMaterial({ map: paintingTexture(20 + k++), roughness: 0.7, emissive: 0xffffff, emissiveIntensity: 0.08 }));
        art.position.set(s * (W / 2 - 0.12), 1.7, z);
        art.rotation.y = -s * Math.PI / 2;
        group.add(art);
        box(0.05, 1.35, 1.1, s * (W / 2 - 0.1), 1.7, z, 0x2a2a2a);
      }
    }
    box(2.2, 0.42, 0.5, 0, 0.21, -D / 2, 0x3b2418);
    obstacles.push({ minX: -1.2, maxX: 1.2, minZ: -D / 2 - 0.35, maxZ: -D / 2 + 0.35 });
    people.push({ x: -W / 2 + 1.2, z: -D / 2 - 1.2, facing: -Math.PI / 2 });
  }
  if (parts.length) {
    const furniture = new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: warm, emissiveIntensity: 0.6 }));
    furniture.castShadow = shadows;
    group.add(furniture);
  }

  for (const o of obstacles) o.y = 0;
  return {
    group,
    // Walkable floor: the room, plus a strip through the doorway out to the pavement.
    walk: [
      { minX: -W / 2 + 0.1, maxX: W / 2 - 0.1, minZ: -D + 0.1, maxZ: -0.1, y: 0 },
      { minX: -0.6, maxX: 0.6, minZ: -1.2, maxZ: 1.4, y: 0 }, // overlaps both room and pavement
    ],
    doors: [{ x: 0, y: 0, z: 0, rotation: 0, width: 1.3 }],
    obstacles,
    people,
    sitters,
    occluders: [walls],
    surfaces: [floor],
  };
}

/**
 * The neon "OPEN" sign that marks every place you can walk into. (Closed
 * shops have their shutters down; the café, shops and apartment lobby are lit.)
 */
export function openSign(x, y, z, scale = 1) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.75 * scale, 0.33 * scale),
    new THREE.MeshBasicMaterial({ map: neonOpenTexture(), transparent: true, depthWrite: false, color: 0xffffff })
  );
  mesh.position.set(x, y, z);
  mesh.name = 'OpenSign';
  return mesh;
}

/** Black-and-white floor tiles (deli, laundromat). */
let tileCache = null;
function checkerTiles() {
  if (tileCache && tileCache.map.image) return tileCache;
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    ctx.fillStyle = (x + y) % 2 ? '#e8e4dc' : '#2a2a2c';
    ctx.fillRect(x * 32, y * 32, 32, 32);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  for (let i = 0; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 32, 0);
    ctx.lineTo(i * 32, S);
    ctx.moveTo(0, i * 32);
    ctx.lineTo(S, i * 32);
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  tileCache = { map };
  return tileCache;
}
