import * as THREE from 'three';
import { mergeAll, colorize, place, softDotTexture } from '../common/environment.js';
import { signTexture, paintingTexture } from '../common/textures.js';
import { woodFloorPBR, plasterPBR, concretePBR, applyPBR } from '../../graphics/ProceduralPBR.js';

/**
 * A walk-up apartment building you can explore: a lobby with mailboxes, a
 * real staircase, an upstairs hallway, and one furnished flat whose window
 * looks out over the street.
 *
 * Local space, like the shops: x from -W/2 to W/2 along the street, z from
 * -D (back) to 0 (front door). The ground floor is 4.2 m tall; upstairs
 * the floor is at y = 4.2 and the ceiling at 7.4.
 *
 *     z=0   ┌──────── front ──door──────┬───────┐
 *           │  lobby (y=0)              │ foot  │
 *           │                           │ of    │
 *           │  upstairs: the flat       │ stair │  ← stairwell (x > SX)
 *           │  (y=4.2, above the lobby) │  ↑    │
 *    z=-10.2├──────────── door ─────────┤ land- │
 *           │  hallway (y=4.2)                  │
 *    z=-D   └───────────────────────────────────┘
 *
 * Walking up the stairs works because the stair's walk area is a "ramp":
 * the floor height rises smoothly from 0 to 4.2 along it (see BaseWorld).
 */
const UP = 4.2; // upstairs floor height
const TOP = 7.4; // upstairs ceiling

export function buildApartment({ W = 10, D = 12, rng, shadows }) {
  const group = new THREE.Group();
  group.name = 'Apartment';
  const SX = W / 2 - 1.6; // inner edge of the stairwell
  const HALL = -10.2; // the wall between the flat and the upstairs hallway
  const STAIR_A = -2.5; // bottom step
  const STAIR_B = -8.8; // top step
  const obstacles = [];
  const people = [];
  const sitters = [];
  const warm = new THREE.Color(0x2a1a10);

  // ---------------------------------------------------------------- floors
  const lobbyMat = applyPBR(new THREE.MeshStandardMaterial({ color: 0xd8d0c4, emissive: warm, emissiveIntensity: 0.5 }), concretePBR(), W / 3, D / 3);
  const lobbyFloor = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), lobbyMat);
  lobbyFloor.position.set(0, 0.01, -D / 2);
  lobbyFloor.receiveShadow = shadows;
  group.add(lobbyFloor);

  const woodMat = applyPBR(new THREE.MeshStandardMaterial({ emissive: warm, emissiveIntensity: 0.55 }), woodFloorPBR(), 2.5, 2.5);
  const flatFloor = new THREE.Mesh(new THREE.PlaneGeometry(SX + W / 2, -HALL).rotateX(-Math.PI / 2), woodMat);
  flatFloor.position.set((SX - W / 2) / 2, UP + 0.005, HALL / 2);
  flatFloor.receiveShadow = shadows;
  group.add(flatFloor);

  const carpet = new THREE.MeshStandardMaterial({ color: 0x5a1e22, roughness: 1, emissive: 0x1a0806, emissiveIntensity: 1 });
  const hallFloor = new THREE.Mesh(new THREE.PlaneGeometry(W, D + HALL).rotateX(-Math.PI / 2), carpet);
  hallFloor.position.set(0, UP + 0.005, (HALL - D) / 2);
  const landing = new THREE.Mesh(new THREE.PlaneGeometry(1.6, STAIR_B - HALL).rotateX(-Math.PI / 2), carpet);
  landing.position.set(SX + 0.8, UP + 0.005, (STAIR_B + HALL) / 2);
  group.add(hallFloor, landing);

  // ------------------------------------------------------------- the walls
  const wallMat = applyPBR(new THREE.MeshStandardMaterial({ emissive: warm, emissiveIntensity: 0.45 }), plasterPBR([214, 200, 176]), 3, 2);
  const pieces = [];
  const box = (x0, x1, y0, y1, z0, z1) => pieces.push(place(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]));
  const T = 0.1; // half a wall's thickness
  box(-W / 2 - T, -W / 2 + T, 0, TOP, -D, 0); // left side
  box(W / 2 - T, W / 2 + T, 0, TOP, -D, 0); // right side
  box(-W / 2, W / 2, 0, TOP, -D - T, -D + T); // back
  // Ground-floor front: 1.3 m doorway in the middle, a window each side.
  const front = [];
  const winW = Math.max(0.8, (W - 1.3) / 2 - 0.9);
  for (const s of [-1, 1]) {
    front.push([s * (W / 2 - 0.3), UP / 2, 0.6, UP]);
    front.push([s * 0.8, UP / 2, 0.3, UP]);
    const cx = s * (0.95 + winW / 2);
    front.push([cx, 0.35, winW, 0.7], [cx, (3.4 + UP) / 2, winW, UP - 3.4]);
  }
  front.push([0, (2.5 + UP) / 2, 1.3, UP - 2.5]);
  for (const [x, y, sx, sy] of front) pieces.push(place(new THREE.BoxGeometry(sx, sy, 0.2), [x, y, 0]));
  // Upstairs front wall with the flat's window (you can see the real street through it).
  const WX = (SX - W / 2) / 2; // window centred on the flat
  box(-W / 2, WX - 1.1, UP, TOP, -T, T);
  box(WX + 1.1, W / 2, UP, TOP, -T, T);
  box(WX - 1.1, WX + 1.1, UP, UP + 0.9, -T, T);
  box(WX - 1.1, WX + 1.1, UP + 2.5, TOP, -T, T);
  // Between the flat and the stairwell; between the flat and the hallway (with its door).
  box(SX - 0.15, SX - 0.05, UP, TOP, HALL, 0);
  box(-W / 2, -0.55, UP, TOP, HALL - 0.06, HALL + 0.06);
  box(0.55, SX - 0.05, UP, TOP, HALL - 0.06, HALL + 0.06);
  box(-0.55, 0.55, UP + 2.25, TOP, HALL - 0.06, HALL + 0.06);
  // The slab between the floors (lobby ceiling underneath), with the stairwell left open.
  box(-W / 2, SX - 0.05, UP - 0.2, UP, -D, 0);
  box(SX - 0.05, W / 2, UP - 0.2, UP, -D, STAIR_B - 0.1);
  const walls = new THREE.Mesh(mergeAll(pieces, { color: false }), wallMat);
  walls.castShadow = shadows;
  walls.receiveShadow = shadows;
  group.add(walls);
  // Ceilings face down, away from the sky light, so they get a little glow of their own.
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0xe2dacd, roughness: 0.9, emissive: 0x4a3e32, emissiveIntensity: 1 });
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), ceilMat);
  ceiling.position.set(0, TOP, -D / 2);
  const lobbyCeiling = new THREE.Mesh(new THREE.PlaneGeometry(SX + W / 2 - 0.05, D).rotateX(Math.PI / 2), ceilMat);
  lobbyCeiling.position.set((SX - 0.05 - W / 2) / 2, UP - 0.205, -D / 2);
  group.add(ceiling, lobbyCeiling);

  // Outside: painted brick-red skin and a sign over the door; glass in every window.
  const skin = front.map(([x, y, sx, sy]) => place(new THREE.BoxGeometry(sx + 0.02, sy + 0.02, 0.04), [x, y, 0.12]));
  for (const e of [-1, 1]) skin.push(place(new THREE.BoxGeometry(0.4, UP, 0.3), [e * W / 2, UP / 2, 0.05])); // pilasters
  group.add(new THREE.Mesh(mergeAll(skin, { color: false }), new THREE.MeshStandardMaterial({ color: 0x4a2420, roughness: 0.6 })));
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fb8c8, transparent: true, opacity: 0.12, roughness: 0.04, metalness: 0.3, depthWrite: false });
  for (const s of [-1, 1]) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(winW, 2.7), glass);
    pane.position.set(s * (0.95 + winW / 2), 2.05, 0);
    group.add(pane);
  }
  const upPane = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.6), glass);
  upPane.position.set(WX, UP + 1.7, 0);
  group.add(upPane);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.55), new THREE.MeshBasicMaterial({ map: signTexture('The Alder · 118', { bg: '#1c1c1e', fg: '#d8c08a', border: '#d8c08a' }) }));
  sign.position.set(0, 3.1, 0.16);
  group.add(sign);

  // ------------------------------------------------- furniture & fittings
  const parts = [];
  const add = (sx, sy, sz, x, y, z, color, rot) => parts.push(colorize(place(new THREE.BoxGeometry(sx, sy, sz), [x, y, z], rot || [0, 0, 0]), color));
  const cyl = (r, h, x, y, z, color, rTop = r) => parts.push(colorize(place(new THREE.CylinderGeometry(rTop, r, h, 12), [x, y, z]), color));

  // The staircase: 21 solid steps (20 cm rise, 30 cm tread) and a handrail.
  const steps = 21;
  const run = (STAIR_A - STAIR_B) / steps;
  for (let i = 0; i < steps; i++) {
    const top = ((i + 1) * UP) / steps;
    const z = STAIR_A - (i + 0.5) * run;
    add(1.5, top, run, SX + 0.8, top / 2, z, i % 2 ? 0x5a3a26 : 0x553722);
    add(1.5, 0.03, run + 0.02, SX + 0.8, top + 0.015, z, 0x3b2418); // tread nosing
  }
  const rise = Math.atan2(UP, STAIR_A - STAIR_B);
  const railLen = Math.hypot(UP, STAIR_A - STAIR_B);
  add(0.06, 0.06, railLen, SX + 0.02, UP / 2 + 0.9, (STAIR_A + STAIR_B) / 2, 0x2a1a10, [rise, 0, 0]);
  for (let k = 0; k <= 7; k++) {
    const z = STAIR_A - (k / 7) * (STAIR_A - STAIR_B);
    const y = (k / 7) * UP;
    add(0.04, 0.9, 0.04, SX + 0.02, y + 0.45, z, 0x2a1a10);
  }
  // A short rail along the upstairs hallway where it overlooks the stairwell.
  add(0.06, 0.06, 1.5, SX + 0.8, UP + 0.95, STAIR_B - 0.12, 0x2a1a10, [0, Math.PI / 2, 0]);

  // Lobby: a wall of brass mailboxes, a bench, a potted plant, the old lift.
  for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) add(0.04, 0.16, 0.24, -W / 2 + 0.12, 1.0 + r * 0.2, -3.5 - c * 0.27, 0xa88a4e);
  add(0.5, 0.45, 1.6, -W / 2 + 0.4, 0.23, -6.6, 0x3b2418);
  cyl(0.24, 0.5, -W / 2 + 0.6, 0.25, -1.0, 0x8a4a30, 0.3);
  parts.push(colorize(place(new THREE.SphereGeometry(0.45, 10, 8), [-W / 2 + 0.6, 0.95, -1.0]), 0x2f5a30));
  add(2.0, 2.6, 0.12, -1.2, 1.3, -D + 0.12, 0x6a5030); // lift surround
  add(1.1, 2.2, 0.05, -1.2, 1.1, -D + 0.2, 0x9a8250); // brass lift doors
  add(0.02, 2.2, 0.07, -1.2, 1.1, -D + 0.22, 0x2a1a10);
  obstacles.push({ minX: -W / 2, maxX: -W / 2 + 0.7, minZ: -7.5, maxZ: -5.7, y: 0 }, { x: -W / 2 + 0.6, z: -1.0, r: 0.4, y: 0 });
  people.push({ x: 1.6, z: -4.5, y: 0, facing: Math.PI * 0.85 }); // the doorman
  obstacles.push({ x: 1.6, z: -4.5, r: 0.35, y: 0 });
  // A notice that the lift is out of order (the stairs it is, then).
  const notice = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.28), new THREE.MeshBasicMaterial({ map: signTexture('OUT OF ORDER', { bg: '#f2ead8', fg: '#7a1e1e', border: '#7a1e1e' }) }));
  notice.position.set(-1.2, 1.5, -D + 0.24);
  group.add(notice);

  // Hallway: two neighbours' doors (closed — not every door opens).
  for (const [x, label] of [[-W / 2 + 1.6, '2A'], [-W / 2 + 4.1, '2C']]) {
    add(1.0, 2.15, 0.06, x, UP + 1.08, -D + 0.13, 0x3a2418);
    add(0.06, 0.06, 0.08, x + 0.36, UP + 1.05, -D + 0.18, 0xc9a24a);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.12), new THREE.MeshBasicMaterial({ map: signTexture(label, { bg: '#c9a24a', fg: '#2a1a10', border: '#2a1a10' }) }));
    plate.position.set(x, UP + 1.65, -D + 0.17);
    group.add(plate);
  }
  const doorPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.12), new THREE.MeshBasicMaterial({ map: signTexture('2B', { bg: '#c9a24a', fg: '#2a1a10', border: '#2a1a10' }) }));
  doorPlate.position.set(0, UP + 2.35, HALL - 0.07);
  doorPlate.rotation.y = Math.PI;
  group.add(doorPlate);

  // The flat (2B): living room at the front, bedroom corner and kitchenette at the back.
  const F = UP; // floor height up here
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.0).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2c4a5a, roughness: 1 }));
  rug.position.set(WX, F + 0.012, -3.4);
  group.add(rug);
  const LX = -W / 2; // the flat's left wall
  // sofa against the left wall, facing the TV on the stairwell wall
  add(0.85, 0.42, 2.0, LX + 0.55, F + 0.21, -3.4, 0x6a4a3a);
  add(0.2, 0.5, 2.0, LX + 0.2, F + 0.62, -3.4, 0x6a4a3a);
  add(0.85, 0.25, 0.18, LX + 0.55, F + 0.55, -2.4, 0x5a3a2a);
  add(0.85, 0.25, 0.18, LX + 0.55, F + 0.55, -4.4, 0x5a3a2a);
  add(0.6, 0.12, 0.45, LX + 0.62, F + 0.48, -3.0, 0xd8c090); // cushion
  add(0.7, 0.05, 1.1, WX - 0.3, F + 0.42, -3.4, 0x4a2e1e); // coffee table
  for (const [dx, dz] of [[-0.3, -0.5], [0.3, -0.5], [-0.3, 0.5], [0.3, 0.5]]) add(0.05, 0.4, 0.05, WX - 0.3 + dx, F + 0.2, -3.4 + dz, 0x2a1a10);
  add(0.45, 0.55, 1.6, SX - 0.4, F + 0.28, -3.4, 0x2a2420); // TV stand
  add(0.06, 0.62, 1.1, SX - 0.4, F + 0.9, -3.4, 0x0c0d10); // TV
  // bookshelf on the left wall, bed and nightstand at the back left
  add(0.35, 2.0, 1.2, LX + 0.2, F + 1.0, -6.0, 0x4a2e1e);
  for (let y = 0.25; y < 1.9; y += 0.42) {
    for (let z = -6.5; z < -5.5; z += rng.range(0.04, 0.07)) add(0.24, rng.range(0.22, 0.32), 0.035, LX + 0.25, F + y + 0.14, z, new THREE.Color().setHSL(rng.range(0, 1), 0.4, rng.range(0.25, 0.45)));
  }
  add(1.6, 0.45, 2.1, LX + 0.9, F + 0.23, -8.9, 0xe8e2d6); // bed
  add(1.6, 0.08, 1.6, LX + 0.9, F + 0.49, -8.6, 0x3a5a6a); // blanket
  add(1.3, 0.14, 0.4, LX + 0.9, F + 0.53, -9.7, 0xf4efe6); // pillows
  add(1.7, 1.0, 0.08, LX + 0.9, F + 0.5, -10.05, 0x3b2418); // headboard
  add(0.45, 0.5, 0.45, LX + 2.0, F + 0.25, -9.7, 0x4a2e1e); // nightstand
  // kitchenette along the stairwell wall
  add(0.65, 0.92, 2.6, SX - 0.45, F + 0.46, -8.2, 0xe8e4dc);
  add(0.7, 0.04, 2.65, SX - 0.45, F + 0.94, -8.2, 0x2a2a2c);
  add(0.7, 1.85, 0.7, SX - 0.45, F + 0.93, -6.45, 0xd8dcdc); // fridge
  cyl(0.09, 0.12, SX - 0.45, F + 1.02, -8.8, 0xb8bcc4); // kettle
  // a small round dining table with two chairs, by the window
  cyl(0.45, 0.04, WX + 1.1, F + 0.74, -1.3, 0x6a4630);
  cyl(0.05, 0.72, WX + 1.1, F + 0.36, -1.3, 0x2a1a10);
  for (const dz of [-0.7, 0.7]) {
    add(0.42, 0.05, 0.42, WX + 1.1, F + 0.45, -1.3 + dz, 0x4a2e1e);
    add(0.42, 0.45, 0.04, WX + 1.1, F + 0.7, -1.3 + dz + Math.sign(dz) * 0.2, 0x4a2e1e);
  }
  obstacles.push(
    { minX: LX, maxX: LX + 1.0, minZ: -4.6, maxZ: -2.2, y: F },
    { minX: WX - 0.7, maxX: WX + 0.1, minZ: -4.0, maxZ: -2.8, y: F },
    { minX: SX - 0.7, maxX: SX, minZ: -4.3, maxZ: -2.5, y: F },
    { minX: LX, maxX: LX + 0.45, minZ: -6.7, maxZ: -5.3, y: F },
    { minX: LX, maxX: LX + 1.8, minZ: -10.1, maxZ: -7.8, y: F },
    { x: LX + 2.0, z: -9.7, r: 0.3, y: F },
    { minX: SX - 0.85, maxX: SX, minZ: -9.6, maxZ: -6.0, y: F },
    { x: WX + 1.1, z: -1.3, r: 0.75, y: F }
  );
  // Someone's home: reading on the sofa.
  sitters.push({ x: LX + 0.62, z: -3.9, y: F - 0.02, facing: Math.PI / 2 });

  // A painting over the sofa, and a snow globe on the shelf — a small
  // object worth a closer look one day (a candidate for a hidden world).
  const art = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.8), new THREE.MeshStandardMaterial({ map: paintingTexture(77), roughness: 0.7, emissive: 0xffffff, emissiveIntensity: 0.06 }));
  art.position.set(LX + 0.12, F + 1.75, -3.4);
  art.rotation.y = Math.PI / 2;
  group.add(art);
  const globe = new THREE.Group();
  globe.name = 'SnowGlobe';
  globe.userData.hiddenWorldCandidate = true;
  const globeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.05, 16), new THREE.MeshStandardMaterial({ color: 0x3b2418, roughness: 0.5 }));
  const globeGlass = new THREE.Mesh(new THREE.SphereGeometry(0.07, 18, 14), new THREE.MeshStandardMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.1, depthWrite: false }));
  globeGlass.position.y = 0.09;
  const globeHouse = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.04), new THREE.MeshStandardMaterial({ color: 0xb8502a, emissive: 0xffa040, emissiveIntensity: 0.2 }));
  globeHouse.position.y = 0.06;
  globe.add(globeBase, globeGlass, globeHouse);
  globe.position.set(LX + 0.27, F + 1.12, -5.65);
  group.add(globe);

  const furniture = new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, emissive: warm, emissiveIntensity: 0.55 }));
  furniture.castShadow = shadows;
  furniture.receiveShadow = shadows;
  group.add(furniture);

  // Light fittings: glowing panels and lamp shades (no real lights — cheap).
  const glow = [];
  glow.push(place(new THREE.CylinderGeometry(0.25, 0.25, 0.05, 16), [0, UP - 0.23, -3]));
  glow.push(place(new THREE.CylinderGeometry(0.25, 0.25, 0.05, 16), [0, UP - 0.23, -8]));
  glow.push(place(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16), [SX + 0.8, TOP - 0.03, -5.5]));
  for (const x of [-W / 4, W / 4]) glow.push(place(new THREE.BoxGeometry(0.3, 0.3, 0.05), [x, UP + 1.9, -D + 0.12])); // hallway sconces
  glow.push(place(new THREE.CylinderGeometry(0.16, 0.24, 0.3, 14, 1, true), [LX + 2.0, F + 0.75, -9.7])); // bedside lamp
  glow.push(place(new THREE.CylinderGeometry(0.2, 0.28, 0.35, 14, 1, true), [LX + 0.55, F + 1.65, -1.8])); // floor lamp shade
  group.add(new THREE.Mesh(mergeAll(glow, { uv: false, color: false }), new THREE.MeshBasicMaterial({ color: 0xffe2b0, side: THREE.DoubleSide })));
  add(0.03, 1.5, 0.03, LX + 0.55, F + 0.75, -1.8, 0x2a2a2a);
  // Soft halos around the lamps so the rooms feel lit.
  const haloPos = [0, UP - 0.3, -3, 0, UP - 0.3, -8, LX + 2.0, F + 0.8, -9.7, LX + 0.55, F + 1.6, -1.8, SX + 0.8, TOP - 0.2, -5.5];
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.Float32BufferAttribute(haloPos, 3));
  group.add(new THREE.Points(haloGeo, new THREE.PointsMaterial({ size: 1.2, map: softDotTexture(64), color: 0xffc98a, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending })));
  // The TV flickers softly (updated by the street world).
  const tvGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.55), new THREE.MeshBasicMaterial({ color: 0x6a8ac8 }));
  tvGlow.position.set(SX - 0.44, F + 0.9, -3.4);
  tvGlow.rotation.y = -Math.PI / 2;
  group.add(tvGlow);
  const update = (dt, t) => {
    const flick = 0.55 + Math.sin(t * 7.1) * 0.08 + Math.sin(t * 2.3) * 0.12 + (Math.sin(t * 0.7) > 0.8 ? 0.2 : 0);
    tvGlow.material.color.setRGB(0.4 * flick, 0.55 * flick, 0.85 * flick);
  };

  // ------------------------------------------------------ where you can walk
  const walk = [
    { minX: -W / 2 + 0.1, maxX: SX - 0.05, minZ: -D + 0.1, maxZ: -0.1, y: 0 }, // lobby
    { minX: SX - 0.8, maxX: W / 2 - 0.1, minZ: STAIR_A - 0.8, maxZ: -0.1, y: 0 }, // in front of the stairs
    { minX: SX + 0.05, maxX: W / 2 - 0.1, minZ: STAIR_B - 0.8, maxZ: STAIR_A + 0.6, ramp: { axis: 'z', a: STAIR_A, b: STAIR_B, y0: 0, y1: UP } },
    { minX: SX + 0.05, maxX: W / 2 - 0.1, minZ: -D + 0.1, maxZ: STAIR_B + 0.8, y: UP }, // landing
    { minX: -W / 2 + 0.1, maxX: W / 2 - 0.1, minZ: -D + 0.1, maxZ: HALL - 0.08, y: UP }, // hallway
    { minX: -0.5, maxX: 0.5, minZ: HALL - 0.9, maxZ: HALL + 0.9, y: UP }, // the flat's doorway
    { minX: -W / 2 + 0.1, maxX: SX - 0.2, minZ: HALL + 0.08, maxZ: -0.1, y: UP }, // the flat
    { minX: -0.6, maxX: 0.6, minZ: -1.2, maxZ: 1.4, y: 0 }, // front doorway (reaches out onto the pavement)
  ];
  // A ramp mesh under the steps, so the VR teleport arc can land on the stairs.
  const rampGeo = new THREE.PlaneGeometry(1.4, railLen).rotateX(-Math.PI / 2);
  const ramp = new THREE.Mesh(rampGeo, new THREE.MeshBasicMaterial({ visible: false }));
  ramp.position.set(SX + 0.8, UP / 2 + 0.01, (STAIR_A + STAIR_B) / 2);
  ramp.rotation.x = rise;
  group.add(ramp);

  return {
    group,
    walk,
    doors: [
      { x: 0, y: 0, z: 0, rotation: 0, width: 1.3 },
      { x: 0, y: UP, z: HALL, rotation: Math.PI, width: 1.0, color: 0x3a2418, glass: false },
    ],
    obstacles,
    people,
    sitters,
    occluders: [walls],
    surfaces: [lobbyFloor, flatFloor, hallFloor, landing, ramp],
    update,
  };
}
