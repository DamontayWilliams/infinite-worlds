import * as THREE from 'three';
import { BaseWorld } from '../BaseWorld.js';
import { Portal } from '../../interaction/Portal.js';
import { makeSkyDome, makeSkyGlow, makeMotes, mergeAll, colorize, place, softDotTexture } from '../common/environment.js';
import { cremaSwirlTexture, rippleNormalTexture } from '../common/textures.js';
import { marshmallowGeometry, marshmallowMaterial } from '../props/Marshmallow.js';
import { createSteam } from '../props/CoffeeMug.js';

/**
 * Coffee World — the inside of the mug, from the point of view of someone
 * a few millimetres tall.
 *
 * A warm ocean of coffee stretches to the curved ceramic walls of the mug,
 * which rise like cream-coloured cliffs. Far above, through the mug's
 * opening, the café's pendant lamp hangs like a sun. Enormous marshmallows
 * float in the coffee; the nearest ones are islands you can walk on,
 * linked by bridges of biscotti.
 *
 * Walking: you can only walk on the island tops and bridges (see constrain()).
 * Everything walkable has its top at y = 0; the coffee lies at y = -1.2.
 */
const COFFEE_Y = -1.2;
const MUG_RADIUS = 150;
const WALL_TOP = 190;

/** Walkable islands: x, z, radius. All tops at y = 0. */
const ISLANDS = [
  { x: 0, z: 0, r: 7.5, toast: 0 }, // where you arrive
  { x: 17, z: -9, r: 6, toast: 0.7 },
  { x: -15, z: -13, r: 5.5, toast: 0.3 },
  { x: 3, z: -27, r: 8.5, toast: 0.15 }, // the big one — someone lives here…
  { x: 23, z: -31, r: 5, toast: 0.9 },
];
/** Biscotti bridges between islands (by index). */
const BRIDGES = [
  [0, 1],
  [0, 2],
  [1, 3],
  [2, 3],
  [3, 4],
];

export class CoffeeWorld extends BaseWorld {
  static displayName = 'Coffee World';
  static fadeColor = 0x2a170c;

  async build() {
    this.music = 'audio/music/coffee-world.mp3'; // add your own track there (see public/audio/music/README.md)
    this.atmosphere = { background: 0x3a2618, fogColor: 0x4e3424, fogNear: 50, fogFar: 430 };
    this.spawn = { position: new THREE.Vector3(0, 0, 4), yaw: 0 };
    this.walkRadius = 10_000; // walking limits come from the islands instead (see constrain)

    this.#buildSkyAndLight();
    this.#buildMugWalls();
    this.#buildCoffee();
    this.#buildIslands();
    this.#buildFloaters();
    this.#buildSteam();
    this.#buildCottage();
    this.#buildBubble();

    this.motes = makeMotes({ count: 260, radius: 30, height: 14, color: 0xfff2d6, size: 0.09, rng: this.rng.fork('sugar') });
    this.root.add(this.motes);

    this.app.audio.setAmbience({ tone: 220, width: 1.4, volume: 0.05, rumble: 0.5 });
    // Coffee lapping against the island edges.
    for (const is of ISLANDS.slice(0, 3)) {
      const edge = new THREE.Object3D();
      edge.position.set(is.x + is.r, COFFEE_Y, is.z);
      this.root.add(edge);
      this.app.audio.addNoise(edge, { frequency: 420, q: 0.7, volume: 0.12, refDistance: 2 });
    }
  }

  // ------------------------------------------------------------ the space

  #buildSkyAndLight() {
    // Looking up: the dark café ceiling seen through the mug's opening, with
    // the pendant lamp blazing like a sun.
    this.root.add(makeSkyDome({ top: 0x1a120d, horizon: 0x3a2618, bottom: 0x2a170c, radius: 420 }));
    // The pendant lamp, high above the mug's opening — a warm sun.
    // (placed so it shows through the opening when you look ahead and up)
    this.root.add(makeSkyGlow({ color: 0xfff6e0, size: 50, position: [30, 300, -165], opacity: 1 }));
    this.root.add(makeSkyGlow({ color: 0xffc98a, size: 280, position: [30, 290, -165], opacity: 0.45 }));

    this.root.add(new THREE.HemisphereLight(0xffe8cc, 0x3b2214, 0.95));
    // Light falls from the lamp at a slight angle, so the marshmallows get a
    // bright side and a soft shadowed side.
    const lamp = new THREE.DirectionalLight(0xffe2b8, 2.1);
    lamp.position.set(110, 260, -150);
    this.root.add(lamp);
    // A weak cool fill from the opposite side keeps the shadows from going muddy.
    const fill = new THREE.DirectionalLight(0xd8c8b8, 0.3);
    fill.position.set(-100, 40, 80);
    this.root.add(fill);
  }

  /** The inside of the mug: a huge open cylinder seen from inside, plus the rim. */
  #buildMugWalls() {
    const height = WALL_TOP - (COFFEE_Y - 10);
    const geometry = new THREE.CylinderGeometry(MUG_RADIUS, MUG_RADIUS * 0.96, height, 96, 12, true);
    geometry.translate(0, COFFEE_Y - 10 + height / 2, 0);
    const pos = geometry.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const ceramic = new THREE.Color(0xf6ead6);
    const stain = new THREE.Color(0x5a3620);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      // A coffee stain line just above the surface, fading upward.
      // (two bands: a dark tide line, then a paler wash above it)
      const k = 1 - THREE.MathUtils.smoothstep(y, COFFEE_Y + 2, COFFEE_Y + 9);
      const wash = 1 - THREE.MathUtils.smoothstep(y, COFFEE_Y + 9, COFFEE_Y + 30);
      c.copy(ceramic).lerp(stain, Math.max(k * 0.9, wash * 0.35));
      // Slightly darker high up, where less lamp light reaches the inner wall.
      c.multiplyScalar(1 - THREE.MathUtils.smoothstep(y, 60, WALL_TOP) * 0.25);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // fog: false — the wall should stay crisp and ceramic, not melt into the haze.
    const wall = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }));
    wall.name = 'MugWall';
    this.root.add(wall);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(MUG_RADIUS + 3, 4, 10, 96), new THREE.MeshLambertMaterial({ color: 0xf6ead8, fog: false }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = WALL_TOP;
    this.root.add(rim);
  }

  /** The coffee: a flat disc whose textures do all the work (swirls + ripples + shine). */
  #buildCoffee() {
    const crema = cremaSwirlTexture();
    crema.repeat.set(9, 9);
    const ripples = rippleNormalTexture();
    ripples.repeat.set(40, 40);
    this.coffeeMaterial = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      map: crema,
      normalMap: ripples,
      normalScale: new THREE.Vector2(0.55, 0.55),
      shininess: 110,
      specular: 0x8a6444,
    });
    const coffee = new THREE.Mesh(new THREE.CircleGeometry(MUG_RADIUS, 96).rotateX(-Math.PI / 2), this.coffeeMaterial);
    coffee.position.y = COFFEE_Y;
    coffee.name = 'Coffee';
    this.root.add(coffee);

    // Soft rings of foam hugging each island where it meets the coffee.
    const foam = [];
    for (const is of ISLANDS) {
      foam.push(place(new THREE.RingGeometry(is.r * 0.98, is.r + 1.1, 48).rotateX(-Math.PI / 2), [is.x, COFFEE_Y + 0.02, is.z]));
    }
    this.root.add(
      new THREE.Mesh(
        mergeAll(foam, { color: false }),
        new THREE.MeshBasicMaterial({ color: 0xe9cfa8, transparent: true, opacity: 0.35, depthWrite: false })
      )
    );
  }

  /** The walkable marshmallows and the biscotti bridges between them. */
  #buildIslands() {
    const height = 3.2;
    const islands = ISLANDS.map((is) =>
      place(marshmallowGeometry({ radius: is.r, height, corner: 0.9, toast: is.toast, segments: 48 }), [is.x, -height / 2, is.z])
    );
    this.islandMesh = new THREE.Mesh(mergeAll(islands, { uv: false }), marshmallowMaterial());
    this.islandMesh.name = 'Islands';
    this.root.add(this.addTeleportSurface(this.islandMesh));

    const r = this.rng.fork('bridges');
    const planks = [];
    this.bridges = [];
    for (const [ia, ib] of BRIDGES) {
      const a = ISLANDS[ia];
      const b = ISLANDS[ib];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const angle = Math.atan2(dx, dz);
      // A biscotto: a long, slightly rounded slab, golden with darker almond flecks.
      planks.push(colorize(place(new THREE.BoxGeometry(1.7, 0.32, len), [(a.x + b.x) / 2, -0.17, (a.z + b.z) / 2], [0, angle, 0]), 0xd2a368));
      for (let k = 0; k < len * 0.5; k++) {
        const t = r.range(0.15, 0.85);
        planks.push(
          colorize(place(new THREE.BoxGeometry(r.range(0.12, 0.22), 0.012, r.range(0.12, 0.25)), [a.x + dx * t + r.range(-0.6, 0.6) * Math.cos(angle), -0.005, a.z + dz * t - r.range(-0.6, 0.6) * Math.sin(angle)], [0, r.range(0, 3), 0]), 0xa8743e)
        );
      }
      this.bridges.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, hw: 0.8 });
    }
    const bridgeMesh = new THREE.Mesh(mergeAll(planks, { uv: false }), new THREE.MeshLambertMaterial({ vertexColors: true }));
    bridgeMesh.name = 'Bridges';
    this.root.add(this.addTeleportSurface(bridgeMesh));
  }

  /** Giant marshmallows drifting further out, chocolate shavings, cinnamon sticks. */
  #buildFloaters() {
    const r = this.rng.fork('floaters');
    // Three groups bob at different rhythms, so the scenery never moves in lockstep.
    this.bobbers = [];
    for (let g = 0; g < 3; g++) {
      const parts = [];
      for (let i = 0; i < 6; i++) {
        const a = r.range(0, Math.PI * 2);
        const d = r.range(48, 128);
        const radius = r.range(6, 22);
        const h = radius * r.range(1.0, 1.4);
        const sink = r.range(0.25, 0.6); // how much is underwater
        parts.push(
          place(
            marshmallowGeometry({ radius, height: h, corner: radius * 0.25, toast: r.chance(0.35) ? r.range(0.4, 1) : 0, segments: 36 }),
            [Math.cos(a) * d, COFFEE_Y + h * (0.5 - sink), Math.sin(a) * d],
            [r.range(-0.25, 0.25), r.range(0, 3), r.range(-0.25, 0.25)]
          )
        );
      }
      const mesh = new THREE.Mesh(mergeAll(parts, { uv: false }), marshmallowMaterial());
      mesh.userData.phase = g * 2.1;
      this.root.add(mesh);
      this.bobbers.push(mesh);
    }

    // Floating flotsam near the islands: chocolate curls and cinnamon logs.
    const flotsam = [];
    for (let i = 0; i < 26; i++) {
      const a = r.range(0, Math.PI * 2);
      const d = r.range(10, 45);
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d - 12;
      if (ISLANDS.some((is) => Math.hypot(is.x - x, is.z - z) < is.r + 2)) continue;
      if (r.chance(0.7)) {
        flotsam.push(colorize(place(new THREE.TorusGeometry(r.range(0.6, 1.2), 0.18, 6, 16, Math.PI * r.range(0.8, 1.4)), [x, COFFEE_Y + 0.1, z], [Math.PI / 2, 0, r.range(0, 6)]), r.pick([0x3a2014, 0x4a2a18, 0x2a160c])));
      } else {
        flotsam.push(colorize(place(new THREE.CylinderGeometry(0.32, 0.32, r.range(4, 8), 10), [x, COFFEE_Y + 0.15, z], [Math.PI / 2, 0, r.range(0, 6)]), 0x7a3e1e));
      }
    }
    this.flotsam = new THREE.Mesh(mergeAll(flotsam, { uv: false }), new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.root.add(this.flotsam);
  }

  /** Columns of steam rising from the hot coffee, like slow clouds. */
  #buildSteam() {
    const r = this.rng.fork('steam');
    this.steamColumns = [];
    for (let i = 0; i < 6; i++) {
      const a = r.range(0, Math.PI * 2);
      const d = r.range(35, 110);
      const steam = createSteam({ count: 9, height: 90, width: 12, opacity: 0.11, size: 170, color: 0xf8eadb, rate: 0.03 });
      steam.position.set(Math.cos(a) * d, COFFEE_Y, Math.sin(a) * d);
      this.root.add(steam);
      this.steamColumns.push(steam);
    }
  }

  /**
   * On the big island: a small marshmallow with a lit doorway and a smoking
   * chimney. Someone lives in there. (Phase 4 will let you visit.)
   */
  #buildCottage() {
    const home = ISLANDS[3];
    const group = new THREE.Group();
    group.position.set(home.x + 1.5, 0, home.z - 1);
    const house = new THREE.Mesh(marshmallowGeometry({ radius: 0.9, height: 1.3, corner: 0.28, toast: 0.25 }), marshmallowMaterial());
    house.position.y = 0.65;
    group.add(house);
    const warm = new THREE.MeshBasicMaterial({ color: 0xffc070 });
    const door = new THREE.Mesh(new THREE.CircleGeometry(0.17, 16, 0, Math.PI), warm);
    door.position.set(0, 0.02, 0.905);
    door.scale.set(1, 1.6, 1);
    const doorBase = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.2), warm);
    doorBase.position.set(0, 0.1, 0.905);
    group.add(door, doorBase);
    for (const a of [-0.65, 0.65]) {
      const win = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), warm);
      win.position.set(Math.sin(a) * 0.91, 0.75, Math.cos(a) * 0.91);
      win.rotation.y = a;
      group.add(win);
    }
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.4, 8), new THREE.MeshLambertMaterial({ color: 0x7a3e1e }));
    chimney.position.set(0.35, 1.45, -0.2);
    group.add(chimney);
    this.chimneySmoke = createSteam({ count: 6, height: 1.6, width: 0.12, opacity: 0.25, size: 3, color: 0xe8ddd0, rate: 0.18 });
    this.chimneySmoke.position.set(0.35, 1.65, -0.2);
    group.add(this.chimneySmoke);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDotTexture(64), color: 0xffb060, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.set(0, 0.25, 1.1);
    glow.scale.setScalar(1.1);
    group.add(glow);
    group.rotation.y = 0.5;
    this.root.add(group);
    this.obstacles.push({ x: group.position.x, z: group.position.z, r: 1.0 });
    this.app.audio.addNoise(this.chimneySmoke, { frequency: 2200, q: 1.5, volume: 0.03, refDistance: 1 }); // a crackling hearth
  }

  /** A big glossy bubble: touch it to float back up to the café. */
  #buildBubble() {
    const visual = new THREE.Group();
    const skin = new THREE.Mesh(
      new THREE.SphereGeometry(0.75, 32, 20),
      new THREE.MeshPhongMaterial({ color: 0xfff4e0, transparent: true, opacity: 0.22, shininess: 120, specular: 0xffffff, depthWrite: false })
    );
    visual.add(skin);
    const shine = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDotTexture(64), color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
    shine.position.set(-0.28, 0.3, 0.55);
    shine.scale.setScalar(0.22);
    visual.add(shine);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDotTexture(64), color: 0xffe2b0, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(2.4);
    visual.add(glow);

    this.addPortal(
      new Portal({
        label: 'A rising bubble',
        hint: 'float back up to the café',
        position: new THREE.Vector3(-3.8, 1.5, 1.8),
        visual,
        radius: 0.75,
        enterDistance: 1.6,
        exit: true,
        float: true,
        onHover: (amount) => {
          skin.material.opacity = 0.22 + amount * 0.18;
          glow.material.opacity = 0.25 + amount * 0.35;
        },
        target: { type: 'nyc', seed: 1, params: { name: 'New York' } },
      })
    );
    this.obstacles.push({ x: -3.8, z: 1.8, r: 0.6 });
  }

  // ------------------------------------------------------------ walking

  /**
   * You can only stand on the island tops and the bridges. If a step would
   * take you off the edge, you're moved to the nearest point that's still on
   * solid marshmallow (or biscotti) — so you slide along the edge instead.
   */
  constrain(position, radius = 0.3, feetY = position.y) {
    let best = null;
    let bestDist = Infinity;
    const consider = (x, z) => {
      const d = Math.hypot(position.x - x, position.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = [x, z];
      }
    };
    for (const is of ISLANDS) {
      const r = is.r - 0.9 - radius; // stay off the rounded edge
      const dx = position.x - is.x;
      const dz = position.z - is.z;
      const d = Math.hypot(dx, dz);
      if (d <= r) return super.constrain(position, radius, feetY) && position; // on an island: fine
      consider(is.x + (dx / d) * r, is.z + (dz / d) * r);
    }
    for (const b of this.bridges) {
      const vx = b.bx - b.ax;
      const vz = b.bz - b.az;
      const len2 = vx * vx + vz * vz;
      const t = Math.min(1, Math.max(0, ((position.x - b.ax) * vx + (position.z - b.az) * vz) / len2));
      const cx = b.ax + vx * t;
      const cz = b.az + vz * t;
      const dx = position.x - cx;
      const dz = position.z - cz;
      const d = Math.hypot(dx, dz);
      const hw = b.hw - radius;
      if (d <= hw) return super.constrain(position, radius, feetY) && position;
      consider(cx + (dx / (d || 1)) * hw, cz + (dz / (d || 1)) * hw);
    }
    position.x = best[0];
    position.z = best[1];
    return super.constrain(position, radius, feetY) && position;
  }

  update(dt, t) {
    // The coffee drifts and shimmers.
    this.coffeeMaterial.map.offset.set(t * 0.004, t * 0.0025);
    this.coffeeMaterial.normalMap.offset.set(t * 0.02, -t * 0.013);
    for (const b of this.bobbers) {
      b.position.y = Math.sin(t * 0.25 + b.userData.phase) * 0.6;
      b.rotation.y = Math.sin(t * 0.05 + b.userData.phase) * 0.03;
    }
    this.flotsam.position.y = Math.sin(t * 0.6) * 0.06;
    this.flotsam.rotation.y = t * 0.004;
    for (const s of this.steamColumns) s.userData.update(dt, t);
    this.chimneySmoke.userData.update(dt, t);
    this.motes.userData.animate(dt, t);
  }
}
