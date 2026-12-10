import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BaseWorld } from '../BaseWorld.js';
import { Portal } from '../../interaction/Portal.js';
import { mergeAll, colorize, place, softDotTexture } from '../common/environment.js';
import {
  woodTexture,
  chalkboardTexture,
  nightWindowTexture,
  paintingTexture,
} from '../common/textures.js';
import { createCoffeeMug, createSteam } from '../props/CoffeeMug.js';
import { deriveSeed } from '../../procedural/SeededRandom.js';
import { woodFloorPBR, brickPBR, plasterPBR, applyPBR } from '../../graphics/ProceduralPBR.js';
import { Pedestrians } from '../nyc/pedestrians.js';

/**
 * Café Lumen — the inside of the coffee shop.
 *
 * A warm, low-lit room: brick behind the counter, wooden floor, pendant
 * lamps, rain-blurred city lights in the windows. By the side window there's
 * one table with a single steaming mug — and the mug is a portal: dive in and
 * you shrink into Coffee World.
 *
 * Room: x from -6 to 6, z from -4.5 (counter wall) to 4.5 (street door), 4.2 m tall.
 */
const W = 12;
const D = 9;
const H = 4.2;

export const MUG_TABLE = { x: -4.4, z: 1.2 };

export class CoffeeShopWorld extends BaseWorld {
  static displayName = 'Café Lumen';
  static fadeColor = 0x1a120e;

  async build() {
    // Embedded = built as a room inside the New York world (no loading, a real
    // door). Standalone = its own world (handy for testing: ?world=coffeeshop).
    this.embedded = !!this.params.embedded;
    this.music = 'audio/music/cafe-lumen.mp3'; // add your own track there (see public/audio/music/README.md)
    this.atmosphere = { background: 0x1a120e, fogColor: 0x2a1c14, fogNear: 7, fogFar: 32 };
    this.spawn = { position: new THREE.Vector3(0, 0, 3.3), yaw: 0 };
    this.bounds = { minX: -W / 2 + 0.2, maxX: W / 2 - 0.2, minZ: -D / 2 + 0.2, maxZ: D / 2 - 0.2 };
    // Soft indoor HDRI for reflections on the espresso machine, glass and varnish.
    this.environment = { hdri: 'apartment', intensity: 0.35 };
    this.shadows = this.app.graphics.preset.shadows;

    this.#buildRoom();
    this.#buildCounter();
    this.#buildFurniture();
    this.#buildLights();
    this.#buildDecor();
    this.#buildMug();
    if (!this.embedded) this.#buildExit();
    this.#buildPeople();

    if (!this.embedded) this.app.audio.setAmbience({ tone: 600, volume: 0.02 });
  }

  // ---------------------------------------------------------------- room

  #buildRoom() {
    // Varnished floorboards (PBR): the pendant lamps glint off the varnish.
    const floorMat = applyPBR(new THREE.MeshStandardMaterial(), woodFloorPBR(), W / 4, D / 4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), floorMat);
    floor.receiveShadow = this.shadows;
    this.root.add(this.addTeleportSurface(floor));

    const ceilTex = woodTexture('dark').clone();
    ceilTex.needsUpdate = true;
    ceilTex.repeat.set(W / 4, D / 4);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ map: ceilTex, roughness: 0.8 }));
    ceiling.position.y = H;
    ceiling.castShadow = this.shadows;
    this.root.add(ceiling);

    const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), applyPBR(new THREE.MeshStandardMaterial(), brickPBR('red'), W / 2, H / 2));
    back.receiveShadow = this.shadows;
    back.position.set(0, H / 2, -D / 2);
    this.root.add(back);

    // Plaster walls with openings for windows and the door, built from blocks.
    const plaster = applyPBR(new THREE.MeshStandardMaterial(), plasterPBR([217, 195, 162]), 3, 1.5);
    const wallPieces = [];
    const wall = (x, y, z, sx, sy, sz) => wallPieces.push(place(new THREE.BoxGeometry(sx, sy, sz), [x, y, z]));
    // Left wall (x = -6) with one wide window, z from -0.4 to 2.8, y from 1.0 to 3.0
    wall(-W / 2, H / 2, -2.45, 0.2, H, 4.1);
    wall(-W / 2, H / 2, 3.65, 0.2, H, 1.7);
    wall(-W / 2, 0.5, 1.2, 0.2, 1.0, 3.2);
    wall(-W / 2, 3.6, 1.2, 0.2, 1.2, 3.2);
    // Right wall (x = +6), solid.
    wall(W / 2, H / 2, 0, 0.2, H, D);
    // Front wall (z = +4.5) — the shop front: a doorway in the middle
    // (1.4 m wide, 2.5 m tall) and a big display window either side.
    const front = [];
    const frontWall = (x, y, sx, sy) => front.push([x, y, sx, sy]);
    frontWall(-5.3, H / 2, 1.4, H);
    frontWall(5.3, H / 2, 1.4, H);
    frontWall(-1.05, H / 2, 0.7, H);
    frontWall(1.05, H / 2, 0.7, H);
    frontWall(0, 3.35, 1.4, 1.7);
    for (const cx of [-3, 3]) {
      frontWall(cx, 0.375, 3.2, 0.75);
      frontWall(cx, 3.65, 3.2, 1.1);
    }
    for (const [x, y, sx, sy] of front) wall(x, y, D / 2, sx, sy, 0.2);
    const walls = new THREE.Mesh(mergeAll(wallPieces, { color: false }), plaster);
    walls.receiveShadow = this.shadows;
    walls.castShadow = this.shadows; // keeps moonlight from shining in through the walls
    this.root.add(walls);
    this.occluders.push(walls, back);

    if (this.embedded) {
      // Inside the street world, the shop front is seen from outside too:
      // paint its outer face dark green, and glaze the windows so you can see
      // the real street from inside (and the real café from the street).
      const skin = front.map(([x, y, sx, sy]) => place(new THREE.BoxGeometry(sx + 0.02, sy + 0.02, 0.04), [x, y, D / 2 + 0.12]));
      this.root.add(new THREE.Mesh(mergeAll(skin, { color: false }), new THREE.MeshStandardMaterial({ color: 0x1f3a33, roughness: 0.45, metalness: 0.1 })));
      const glass = new THREE.MeshStandardMaterial({ color: 0x9fb8c8, transparent: true, opacity: 0.12, roughness: 0.04, metalness: 0.3, depthWrite: false });
      for (const cx of [-3, 3]) {
        const pane = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.35), glass);
        pane.position.set(cx, 1.925, D / 2);
        this.root.add(pane);
      }
    }

    // The view outside the side window (and, standalone, the front windows):
    // a painted night street with blurred lights.
    const outside = new THREE.MeshBasicMaterial({ map: nightWindowTexture() });
    const side = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.0), outside);
    side.position.set(-W / 2 - 0.05, 2.0, 1.2);
    side.rotation.y = Math.PI / 2;
    this.root.add(side);
    if (!this.embedded) {
      for (const cx of [-3, 3]) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.35), outside);
        win.position.set(cx, 1.925, D / 2 + 0.05);
        win.rotation.y = Math.PI;
        this.root.add(win);
      }
    }

    // Wooden wainscot along the lower walls, ceiling beams, window sills.
    const trim = [];
    const wood = 0x4a2e1e;
    trim.push(colorize(place(new THREE.BoxGeometry(0.06, 1.0, 4.0), [W / 2 - 0.13, 0.5, -2.3]), wood));
    trim.push(colorize(place(new THREE.BoxGeometry(0.06, 1.0, 3.6), [W / 2 - 0.13, 0.5, 2.5]), wood));
    trim.push(colorize(place(new THREE.BoxGeometry(0.06, 1.0, 4.0), [-W / 2 + 0.13, 0.5, -2.45]), wood));
    trim.push(colorize(place(new THREE.BoxGeometry(0.35, 0.06, 3.3), [-W / 2 + 0.2, 1.02, 1.2]), 0x5a3a26));
    for (let x = -4.5; x <= 4.5; x += 3) trim.push(colorize(place(new THREE.BoxGeometry(0.25, 0.3, D), [x, H - 0.15, 0]), 0x2e1e14));
    this.root.add(new THREE.Mesh(mergeAll(trim, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));

    // A warm rug under the tables.
    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(5.5, 3.6).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x6b2e22, roughness: 1 })
    );
    rug.receiveShadow = this.shadows;
    rug.position.set(2.4, 0.005, 1.0);
    this.root.add(rug);
  }

  #buildCounter() {
    const parts = [];
    // Counter body and top
    parts.push(colorize(place(new THREE.BoxGeometry(6.6, 1.0, 1.0), [-0.9, 0.5, -3.5]), 0x3b2418));
    parts.push(colorize(place(new THREE.BoxGeometry(6.8, 0.07, 1.15), [-0.9, 1.035, -3.5]), 0x7a5236));
    for (let x = -4.0; x <= 2.2; x += 0.5) parts.push(colorize(place(new THREE.BoxGeometry(0.04, 0.85, 0.02), [x, 0.48, -2.99]), 0x2a180f)); // panel grooves
    // Shelves on the brick wall
    for (const y of [1.95, 2.5]) parts.push(colorize(place(new THREE.BoxGeometry(4.6, 0.05, 0.3), [-1.9, y, -4.33]), 0x5a3a26));
    // Jars and cups on the shelves
    const r = this.rng.fork('shelves');
    for (const y of [1.975, 2.525]) {
      for (let x = -4.0; x < 0.3; x += r.range(0.18, 0.32)) {
        const h = r.range(0.12, 0.26);
        const col = r.pick([0xf0e6d8, 0x8a5a34, 0x3b5a4a, 0xc9a24a, 0x6a3a2a]);
        parts.push(colorize(place(new THREE.CylinderGeometry(0.055, 0.055, h, 10), [x, y + h / 2, -4.33]), col));
      }
    }
    // Espresso machine (with a little chrome), grinder, cups stacked on top
    parts.push(colorize(place(new THREE.BoxGeometry(0.8, 0.5, 0.55), [-1.6, 1.32, -3.6]), 0xb8b2a8));
    parts.push(colorize(place(new THREE.BoxGeometry(0.82, 0.08, 0.57), [-1.6, 1.6, -3.6]), 0x8a1e1e));
    for (const dx of [-0.18, 0.18]) {
      parts.push(colorize(place(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), [-1.6 + dx, 1.12, -3.3]), 0x333333));
      parts.push(colorize(place(new THREE.CylinderGeometry(0.035, 0.03, 0.06, 10), [-1.6 + dx, 1.1, -3.2]), 0xf0e6d8));
    }
    for (let k = 0; k < 4; k++) parts.push(colorize(place(new THREE.CylinderGeometry(0.04, 0.035, 0.06, 10), [-1.85 + k * 0.17, 1.67, -3.6]), 0xf0e6d8));
    parts.push(colorize(place(new THREE.CylinderGeometry(0.1, 0.12, 0.35, 12), [-0.8, 1.24, -3.6]), 0x2a2a2a));
    parts.push(colorize(place(new THREE.ConeGeometry(0.13, 0.25, 12), [-0.8, 1.53, -3.6], [Math.PI, 0, 0]), 0x5a3a20));
    // Register
    parts.push(colorize(place(new THREE.BoxGeometry(0.4, 0.25, 0.35), [-3.4, 1.2, -3.3], [-0.3, 0.2, 0]), 0x2b2a33));
    this.root.add(new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));

    // Pastry case: glass box with croissants and (foreshadowing!) marshmallows.
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.5, 0.6),
      new THREE.MeshStandardMaterial({ color: 0xcfe6ee, transparent: true, opacity: 0.16, roughness: 0.03, metalness: 0.2, depthWrite: false })
    );
    glass.position.set(1.3, 1.32, -3.5);
    this.root.add(glass);
    const treats = [];
    for (let i = 0; i < 4; i++) treats.push(colorize(place(new THREE.TorusGeometry(0.07, 0.035, 8, 16, Math.PI * 1.2), [0.75 + i * 0.18, 1.12, -3.4], [Math.PI / 2, 0, 0.4]), 0xc98a3e));
    for (let i = 0; i < 7; i++) {
      treats.push(colorize(place(new RoundedBoxGeometry(0.08, 0.08, 0.08, 2, 0.025), [1.45 + (i % 4) * 0.12, 1.11 + Math.floor(i / 4) * 0.09, -3.55 + (i % 2) * 0.1], [0, i, 0]), 0xfbf6ef));
    }
    this.root.add(new THREE.Mesh(mergeAll(treats, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));

    // Chalkboard menu
    const menu = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 1.8),
      new THREE.MeshStandardMaterial({
        roughness: 0.95,
        map: chalkboardTexture('Café Lumen', [
          ['Espresso', '3.00'],
          ['Cappuccino', '4.25'],
          ['Honey Latte', '4.75'],
          ['Marshmallow Cocoa', '4.50'],
          ['Something Smaller', '?'],
        ]),
      })
    );
    menu.position.set(2.0, 2.65, -D / 2 + 0.03);
    this.root.add(menu);

    // Café sounds (all spatial): quiet conversations around the tables, cups
    // clinking at the counter, and the espresso machine's hiss.
    const room = new THREE.Object3D();
    room.position.set(2.5, 1.2, 0.8);
    this.root.add(room);
    this.app.audio.addMurmur(room, { volume: 0.3, refDistance: 3 });
    const counterSpot = new THREE.Object3D();
    counterSpot.position.set(-1.2, 1.1, -3.4);
    this.root.add(counterSpot);
    this.app.audio.addClinks(counterSpot, { volume: 0.12, every: [2.5, 8] });
    const machine = new THREE.Object3D();
    machine.position.set(-1.6, 1.3, -3.5);
    this.root.add(machine);
    this.app.audio.addNoise(machine, { frequency: 2400, q: 1.5, volume: 0.04, refDistance: 1 });

    this.obstacles.push({ minX: -4.4, maxX: 2.6, minZ: -D / 2, maxZ: -2.85 });
  }

  /** Round café tables with two chairs each. */
  #buildFurniture() {
    const parts = [];
    const decoys = [];
    const tables = [
      { x: 1.0, z: 0.6, a: 0.3 },
      { x: 3.7, z: -0.7, a: 1.2 },
      { x: 3.5, z: 2.6, a: -0.4 },
      { x: MUG_TABLE.x, z: MUG_TABLE.z, a: Math.PI / 2 },
    ];
    for (const t of tables) {
      parts.push(colorize(place(new THREE.CylinderGeometry(0.48, 0.48, 0.04, 28), [t.x, 0.74, t.z]), 0x6a4630));
      parts.push(colorize(place(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 8), [t.x, 0.37, t.z]), 0x1f1a16));
      parts.push(colorize(place(new THREE.CylinderGeometry(0.22, 0.25, 0.03, 16), [t.x, 0.015, t.z]), 0x1f1a16));
      for (const side of [-1, 1]) {
        const cx = t.x + Math.cos(t.a) * 0.72 * side;
        const cz = t.z + Math.sin(t.a) * 0.72 * side;
        const face = Math.atan2(t.x - cx, t.z - cz); // chair faces the table
        const chair = [
          colorize(new THREE.BoxGeometry(0.42, 0.04, 0.42).translate(0, 0.46, 0), 0x5a3a26),
          colorize(new THREE.BoxGeometry(0.42, 0.42, 0.04).translate(0, 0.7, -0.2), 0x5a3a26),
        ];
        for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) {
          chair.push(colorize(new THREE.CylinderGeometry(0.018, 0.018, 0.46, 6).translate(lx, 0.23, lz), 0x2a1d14));
        }
        for (const g of chair) place(g, [cx, 0, cz], [0, face, 0]);
        parts.push(...chair);
      }
      // Every table has the very same kind of mug — a couple of them steaming —
      // so the one that leads somewhere doesn't stand out. Find it if you can.
      if (t.x !== MUG_TABLE.x) {
        const decoy = createCoffeeMug();
        decoy.position.set(t.x + 0.12, 0.76, t.z + 0.05);
        decoy.rotation.y = t.a * 2;
        decoys.push(decoy);
        if (t.x > 3) {
          const steam = createSteam({ count: 5, height: 0.28, width: 0.03, opacity: 0.2 });
          steam.position.set(decoy.position.x, 0.85, decoy.position.z);
          this.root.add(steam);
          (this.decoySteams ||= []).push(steam);
        }
      }
      this.obstacles.push({ x: t.x, z: t.z, r: 0.6 });
    }
    // All the decoy mugs merged into two meshes (china, coffee) — 2 draw calls, not 24.
    if (decoys.length) {
      const china = [];
      const coffee = [];
      for (const d of decoys) {
        d.updateMatrixWorld(true);
        d.traverse((o) => {
          if (!o.isMesh) return;
          const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
          (o.name === 'CoffeeSurface' ? coffee : china).push(g);
        });
      }
      const first = decoys[0];
      const chinaMat = first.children.find((o) => o.isMesh && o.name !== 'CoffeeSurface').material;
      const coffeeMat = first.userData.surface.material;
      const chinaMesh = new THREE.Mesh(mergeAll(china, { color: false }), chinaMat);
      chinaMesh.castShadow = this.shadows;
      this.root.add(chinaMesh, new THREE.Mesh(mergeAll(coffee, { color: false }), coffeeMat));
      for (const d of decoys) d.traverse((o) => o.isMesh && o.geometry.dispose());
    }
    const furniture = new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }));
    furniture.castShadow = this.shadows;
    furniture.receiveShadow = this.shadows;
    this.root.add(furniture);
  }

  #buildLights() {
    if (!this.embedded) this.root.add(new THREE.HemisphereLight(0xffe2c4, 0x3a2418, 0.9));

    // Pendant lamps: cord, brass shade, glowing bulb. One merged mesh each.
    const lamps = [
      [MUG_TABLE.x, MUG_TABLE.z],
      [1.0, 0.6],
      [3.7, -0.7],
      [3.5, 2.6],
      [-2.6, -3.4],
      [0.4, -3.4],
    ];
    const cords = [];
    const shades = [];
    const bulbs = [];
    const glow = [];
    for (const [x, z] of lamps) {
      const drop = 1.9;
      cords.push(place(new THREE.CylinderGeometry(0.006, 0.006, drop, 4), [x, H - drop / 2, z]));
      shades.push(place(new THREE.ConeGeometry(0.2, 0.2, 16, 1, true), [x, H - drop - 0.05, z]));
      bulbs.push(place(new THREE.SphereGeometry(0.055, 10, 8), [x, H - drop - 0.14, z]));
      glow.push(x, H - drop - 0.16, z);
    }
    this.root.add(new THREE.Mesh(mergeAll(cords, { uv: false, color: false }), new THREE.MeshBasicMaterial({ color: 0x111111 })));
    this.root.add(new THREE.Mesh(mergeAll(shades, { uv: false, color: false }), new THREE.MeshStandardMaterial({ color: 0xa8823e, side: THREE.DoubleSide, metalness: 0.9, roughness: 0.35 })));
    this.root.add(new THREE.Mesh(mergeAll(bulbs, { uv: false, color: false }), new THREE.MeshBasicMaterial({ color: 0xfff0d0 })));
    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glow, 3));
    this.root.add(
      new THREE.Points(
        glowGeo,
        new THREE.PointsMaterial({ size: 1.1, map: softDotTexture(64), color: 0xffc98a, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending })
      )
    );

    // The focal light: a warm spotlight from the pendant over the mug's table.
    // It casts the room's shadows (table, chairs, mug) when shadows are on.
    const focus = new THREE.SpotLight(0xffc27a, 14, 8, Math.PI / 3.2, 0.6, 1.4);
    focus.position.set(MUG_TABLE.x, H - 2.2, MUG_TABLE.z);
    focus.target.position.set(MUG_TABLE.x, 0, MUG_TABLE.z);
    if (this.shadows) {
      focus.castShadow = true;
      const size = this.app.graphics.preset.shadowMapSize;
      focus.shadow.mapSize.set(size, size);
      focus.shadow.bias = -0.0005;
      focus.shadow.radius = 4;
    }
    this.root.add(focus, focus.target);
    const counter = new THREE.PointLight(0xffb870, 7, 9, 1.4);
    counter.position.set(-1, H - 1.3, -2.6);
    this.root.add(counter);
  }

  #buildDecor() {
    // Bookshelf on the right wall.
    const r = this.rng.fork('books');
    const parts = [];
    const sx = W / 2 - 0.3;
    parts.push(colorize(place(new THREE.BoxGeometry(0.4, 2.4, 1.8), [sx, 1.2, -2.6]), 0x3b2418));
    for (let row = 0; row < 4; row++) {
      const y = 0.25 + row * 0.55;
      parts.push(colorize(place(new THREE.BoxGeometry(0.42, 0.04, 1.7), [sx - 0.02, y, -2.6]), 0x5a3a26));
      for (let z = -3.4; z < -1.8; z += r.range(0.05, 0.09)) {
        const h = r.range(0.3, 0.45);
        parts.push(colorize(place(new THREE.BoxGeometry(0.28, h, 0.045), [sx - 0.05, y + 0.02 + h / 2, z], [r.range(-0.05, 0.05), 0, 0]), new THREE.Color().setHSL(r.range(0, 0.15), r.range(0.3, 0.6), r.range(0.2, 0.45))));
      }
    }
    // Potted plants in the corners.
    for (const [px, pz] of [[5.4, 3.9], [-5.4, 3.9], [-5.4, -2.4], [5.4, -0.9]]) {
      parts.push(colorize(place(new THREE.CylinderGeometry(0.25, 0.2, 0.45, 12), [px, 0.225, pz]), 0x8a4a30));
      for (let k = 0; k < 4; k++) {
        parts.push(colorize(place(new THREE.IcosahedronGeometry(r.range(0.22, 0.34), 1), [px + r.range(-0.15, 0.15), 0.65 + k * 0.22, pz + r.range(-0.15, 0.15)]), new THREE.Color().setHSL(0.28 + r.range(-0.03, 0.03), 0.35, r.range(0.18, 0.28))));
      }
      this.obstacles.push({ x: px, z: pz, r: 0.35 });
    }
    this.root.add(new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 })));
    this.obstacles.push({ minX: sx - 0.25, maxX: W / 2, minZ: -3.5, maxZ: -1.7 });

    // Three small paintings — "every picture hides a world".
    [0.4, 1.6, 2.8].forEach((z, i) => {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 0.74), new THREE.MeshStandardMaterial({ color: 0x8a6a3a, metalness: 0.5, roughness: 0.4 }));
      frame.position.set(W / 2 - 0.12, 2.3 + (i % 2) * 0.15, z);
      const art = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.78), new THREE.MeshStandardMaterial({ map: paintingTexture(i + 3), roughness: 0.7 }));
      art.position.set(W / 2 - 0.16, frame.position.y, z);
      art.rotation.y = -Math.PI / 2;
      this.root.add(frame, art);
    });
  }

  /** The table by the window, with the mug that matters — it's a portal. */
  #buildMug() {
    const tableTop = 0.76;
    const visual = new THREE.Group();
    visual.position.y = -0.05; // the portal's centre sits 5 cm above the table

    this.mug = createCoffeeMug();
    this.mug.rotation.y = 0.6;
    this.mug.traverse((o) => (o.castShadow = this.shadows));
    visual.add(this.mug);

    this.steam = createSteam({ count: 7, height: 0.32, width: 0.035, opacity: 0.25 });
    this.steam.position.y = 0.09;
    visual.add(this.steam);

    const surface = this.mug.userData.surface.material;
    this.mugHover = 0;
    const mugPortal = this.addPortal(
      new Portal({
        // No label, no glow: it's just a cup of coffee… unless you click it.
        label: null,
        hint: null,
        position: new THREE.Vector3(MUG_TABLE.x + 0.05, tableTop + 0.05, MUG_TABLE.z - 0.08),
        visual,
        hitSize: [0.34, 0.34, 0.34],
        enterDistance: 1.35,
        zoom: true,
        zoomPoint: new THREE.Vector3(0, 0.078 - 0.05, 0), // the coffee's surface
        onHover: (amount) => {
          this.mugHover = amount;
          surface.emissiveIntensity = 0.15 + amount * 0.25; // the faintest shimmer, if you look closely
        },
        target: { type: 'coffee', seed: deriveSeed(this.seed, 'the-mug'), params: { name: 'Coffee World' } },
      })
    );
    mugPortal.netName = 'cafe-lumen/the-mug'; // its name in the save file and on the (future) server

    // A closed book and a candle keep the mug company.
    const extras = [
      colorize(place(new THREE.BoxGeometry(0.16, 0.03, 0.22), [MUG_TABLE.x - 0.2, tableTop + 0.015, MUG_TABLE.z + 0.15], [0, 0.4, 0]), 0x3b5a4a),
      colorize(place(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 12), [MUG_TABLE.x + 0.22, tableTop + 0.04, MUG_TABLE.z + 0.2]), 0xf3e9dc),
    ];
    this.root.add(new THREE.Mesh(mergeAll(extras, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));
    this.flame = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd080 }));
    this.flame.scale.set(1, 1.8, 1);
    this.flame.position.set(MUG_TABLE.x + 0.22, tableTop + 0.1, MUG_TABLE.z + 0.2);
    this.root.add(this.flame);
  }

  /** A barista behind the counter and a couple of customers. */
  #buildPeople() {
    const idlers = [
      { x: -2.4, z: -4.1, facing: 0 }, // barista
      { x: 0.6, z: -2.35, facing: Math.PI }, // ordering at the counter
      { x: 4.6, z: 3.3, facing: -2.4 }, // by the front window
    ];
    if (this.embedded) {
      // Inside the street world, the street's crowd draws these people too
      // (one crowd = fewer draw calls). It reads them from here.
      this.idlers = idlers;
      this.obstacles.push({ x: 0.6, z: -2.35, r: 0.35 }, { x: 4.6, z: 3.3, r: 0.35 });
      return;
    }
    this.people = new Pedestrians({
      count: 0,
      lanes: [],
      idlers: [
        { x: -2.4, z: -4.1, facing: 0 }, // barista
        { x: 0.6, z: -2.35, facing: Math.PI }, // ordering at the counter
        { x: 4.6, z: 3.3, facing: -2.4 }, // by the front window
      ],
      zMin: -10,
      zMax: 10,
      rng: this.rng.fork('people'),
      castShadow: this.shadows,
    });
    this.root.add(this.people.group);
    this.obstacles.push({ x: 0.6, z: -2.35, r: 0.35 }, { x: 4.6, z: 3.3, r: 0.35 });
  }

  /** The street door, from the inside. Leads back out to New York. */
  #buildExit() {
    const group = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.3, 0.08), new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 0.5 }));
    group.add(slab);
    const glassMat = new THREE.MeshBasicMaterial({ map: nightWindowTexture(), color: 0xc8d0ff });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.3), glassMat);
    glass.position.set(0, 0.3, -0.05);
    glass.rotation.y = Math.PI;
    group.add(glass);
    this.addPortal(
      new Portal({
        label: 'Back to the street',
        hint: 'step outside',
        position: new THREE.Vector3(0, 1.15, D / 2 - 0.12),
        visual: group,
        hitSize: [1.4, 2.3, 0.6],
        enterDistance: 1.5,
        exit: true,
        onHover: (amount) => glassMat.color.setRGB(0.78 + amount * 0.22, 0.82 + amount * 0.18, 1),
        target: { type: 'nyc', seed: 1, params: {} },
      })
    );
  }

  update(dt, t) {
    this.people?.update(dt, t, null);
    this.steam.userData.update(dt, t);
    for (const s of this.decoySteams || []) s.userData.update(dt, t);
    this.flame.scale.y = 1.8 + Math.sin(t * 11) * 0.15 + Math.sin(t * 7.3) * 0.1;
  }
}
