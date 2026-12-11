import * as THREE from 'three';
import { BaseWorld } from '../BaseWorld.js';
import { Portal } from '../../interaction/Portal.js';
import { deriveSeed } from '../../procedural/SeededRandom.js';
import { makeSkyDome, makeSkyGlow, mergeAll, colorize, place, softDotTexture } from '../common/environment.js';
import { signTexture, awningTexture } from '../common/textures.js';
import { buildCity, buildSkyline } from './buildings.js';
import { buildStreetlights, buildTrees, buildFurniture, buildSnow } from './streetProps.js';
import { Traffic } from './vehicles.js';
import { Pedestrians } from './pedestrians.js';
import { TrafficSignals } from './trafficLights.js';
import { buildShopInterior, openSign } from './interiors.js';
import { buildApartment } from './apartment.js';
import { buildPark } from './park.js';
import { Pigeons } from './birds.js';
import { Door, roomTransform } from '../common/Door.js';
import { CoffeeShopWorld } from '../coffeeshop/CoffeeShopWorld.js';
import { asphaltPBR, concretePBR, applyPBR } from '../../graphics/ProceduralPBR.js';
import { createSteam } from '../props/CoffeeMug.js';
import { CityPlan } from '../../city/CityPlan.js';
import { ChunkManager } from '../../city/ChunkManager.js';
import { InstancePool } from '../../city/InstancePool.js';

/**
 * New York — a few snowy blocks at blue hour.
 *
 * Map (looking down; north is -z, the way you face when you arrive):
 *
 *                      x = -8   main street   x = +8
 *        z = +48  ══════ 2nd cross street (traffic lights) ══════
 *                 parking lot │              │ alley
 *                   apartment │  you start → │
 *                             │              │ Café Lumen (z ≈ -5)
 *        z = -30  ══════ 1st cross street (traffic lights) ══════
 *            the park         │              │
 *
 * Everything is one continuous place: the café, five shops and an apartment
 * building are real rooms behind real doors — no loading screens. Lit shop
 * fronts are open (walk in); dark ones with their shutters down are closed.
 */
const CROSSINGS = [-30, 48]; // z of each cross street
const CROSS_HALF = 4; // half the width of a cross street's road
/**
 * "Lumen Core": the hand-built neighbourhood. Everything outside it is
 * streamed in chunks from the city plan (src/city/, docs/CITY-MASTER-PLAN.md).
 */
const CORE = { minX: -75, maxX: 75, minZ: -101, maxZ: 96 };
const STREET_MIN_Z = CORE.minZ;
const STREET_MAX_Z = CORE.maxZ;
/** How much of the city exists so far (milestone W1-1: a ring of blocks round the core). */
const EXTENT = { minX: -330, maxX: 330, minZ: -268, maxZ: 360 };
const FRONT = 8.2; // where a ground-floor room's front wall stands (|x|)
const CAFE = { zMin: -11, zMax: 1, doorZ: -5, front: 8 };
const PARK = { minX: -36, maxX: -8, minZ: -62, maxZ: -36.4 };
const APT = { zMin: 4, zMax: 14 }; // left side, across the street from where you start
const LOT = { minX: -22, maxX: -8, minZ: 30, maxZ: 42 }; // parking lot, left side
const ALLEY = { zMin: 30, zMax: 34 }; // right side
const SHOP_ORDER = ['deli', 'books', 'diner', 'lobby', 'laundry', 'gallery']; // 'lobby' = an office building's lobby
const INTERIOR_VIEW = 60; // rooms further away than this are hidden (and not updated)

export class NewYorkWorld extends BaseWorld {
  static displayName = 'New York';
  static fadeColor = 0x0e1220;

  async build() {
    this.music = 'audio/music/new-york.mp3'; // add your own track there (see public/audio/music/README.md)
    const rng = this.rng;
    this.atmosphere = { background: 0x1a2238, fogColor: 0x232a40, fogNear: 22, fogFar: 120 };
    this.spawn = { position: new THREE.Vector3(6.0, 0, 16), yaw: -0.1 }; // on the sidewalk, facing the café
    // Where you can walk. Rooms, the lot, the alley and park gates add their own.
    // Neighbouring rectangles must overlap by more than a body's width (0.6 m),
    // or you couldn't pass from one into the other.
    this.walkAreas = [
      { minX: -7.7, maxX: 7.7, minZ: -78, maxZ: 62 }, // main street + sidewalks
      ...CROSSINGS.map((c) => ({ minX: -60, maxX: 60, minZ: c - 6, maxZ: c + 6 })),
      PARK,
      { minX: -9.3, maxX: -6.8, minZ: -50.6, maxZ: -47.8 }, // park gate on the main street
      { minX: -23.6, maxX: -20.4, minZ: -37.6, maxZ: -35.0 }, // park gate on the cross street
      { minX: LOT.minX + 0.2, maxX: -6.8, minZ: LOT.minZ + 0.2, maxZ: LOT.maxZ - 0.2 },
      { minX: 6.8, maxX: 21.6, minZ: ALLEY.zMin + 0.3, maxZ: ALLEY.zMax - 0.3 },
    ];
    this.rooms = []; // walk-in interiors: { group, box, center, update }
    this.doors = [];
    this.environment = { hdri: 'night', intensity: 0.6 }; // reflections on glass, paint, wet asphalt
    this.preset = this.app.graphics.preset;
    this.shadows = this.preset.shadows;

    // Real models (CC0, see ASSETS.md), loaded in the background meanwhile.
    const assetsReady = this.app.assets.prepared();
    // The city plan: the street grid beyond the core, streamed in chunks.
    this.plan = new CityPlan({ seed: this.seed, extent: EXTENT, core: CORE });
    this.walkAreas.push(...this.plan.walkAreas());

    this.#buildSkyAndLight();
    this.#buildGround();
    // Traffic lights at the core's two junctions and where its cross streets meet the next avenues.
    const junctions = [];
    for (const c of CROSSINGS) for (const x of this.plan.avenues()) junctions.push({ x, z: c });
    this.signals = junctions.map((center) => new TrafficSignals({ center, mainHalf: 4, crossHalf: CROSS_HALF, shadows: this.shadows }));
    for (const s of this.signals) this.root.add(s.group);
    const plots = this.#planBlocks(rng);
    this.#buildCityChunks(plots, rng);
    this.#buildShops(plots, rng);
    this.#buildApartmentBuilding(rng);
    await this.#buildCafe();
    this.#buildPark(rng);
    this.#buildLot();
    this.#buildAlley();
    const models = await assetsReady;
    this.#buildStreaming(models);
    this.#buildStreetLife(rng, models);
    this.#buildSteam();
    this.#buildStrayLight();

    this.snow = buildSnow();
    this.root.add(this.snow);
    // Sound: distant city rumble and wind. (No music — see public/audio/music.)
    this.app.audio.setAmbience({ tone: 380, width: 1.2, volume: 0.05, rumble: 0.8 });
  }

  // ---------------------------------------------------------------- pieces

  #buildSkyAndLight() {
    this.root.add(makeSkyDome({ top: 0x0b1226, horizon: 0x4a3f58, bottom: 0x1a1a24 }));
    this.root.add(makeSkyGlow({ color: 0xdfe6ff, size: 14, position: [-40, 75, -190], opacity: 0.9 })); // moon
    this.root.add(makeSkyGlow({ color: 0xff9a5a, size: 160, position: [0, 8, -240], opacity: 0.22 })); // city glow
    this.root.add(buildSkyline(this.rng.fork('skyline'), { distance: 420, count: 70, spread: 900, heightScale: 1.6 }));

    // Cool moonlight from above, warm bounce from below. The moon casts the
    // shadows: a shadow box ~50 m wide that follows you (see update()).
    this.root.add(new THREE.HemisphereLight(0x9aa6cc, 0x4a3a30, 0.9));
    this.moon = new THREE.DirectionalLight(0xb4c2f0, 0.9);
    this.moonOffset = new THREE.Vector3(-18, 40, -24);
    this.app.graphics.configureShadowLight(this.moon, { size: 50 });
    this.root.add(this.moon, this.moon.target);

    // Very few real lights (each one makes every surface costlier to draw):
    // this lamp near where you arrive, plus the café's two inside.
    const lampLight = new THREE.PointLight(0xffc98a, 14, 14, 1.6);
    lampLight.position.set(3.4, 4.6, 9);
    this.root.add(lampLight);
  }

  #buildGround() {
    // A dark base under everything, so no gap ever shows the void.
    const base = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 1 }));
    base.position.y = -0.03;
    this.root.add(base);

    // Wet asphalt (PBR): grain bumps + shiny puddles that mirror the night.
    const length = STREET_MAX_Z - STREET_MIN_Z;
    const roadMat = applyPBR(new THREE.MeshStandardMaterial({ metalness: 0, envMapIntensity: 0.45 }), asphaltPBR(), 2, length / 4);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(8, length).rotateX(-Math.PI / 2), roadMat);
    road.position.set(0, 0, (STREET_MAX_Z + STREET_MIN_Z) / 2);
    road.receiveShadow = this.shadows;
    this.root.add(this.addTeleportSurface(road));

    // Cross streets (two halves each, so they don't overlap the main road).
    const crossMat = applyPBR(new THREE.MeshStandardMaterial({ envMapIntensity: 0.45 }), asphaltPBR(), 70 / 4, 2);
    const walkMat = applyPBR(new THREE.MeshStandardMaterial(), concretePBR(), 1, 1);
    // Every sidewalk slab is merged into one mesh, every cross-street road into another.
    const slabs = [];
    const crossRoads = [];
    this.curbs = []; // raised sidewalk rectangles, for groundAt()
    const slab = (x0, x1, z0, z1) => {
      this.curbs.push({ x0, x1, z0, z1, y: 0.15 });
      // A raised 15 cm concrete sidewalk slab, with UVs in real metres.
      const w = x1 - x0;
      const len = z1 - z0;
      const geo = new THREE.BoxGeometry(w, 0.15, len);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 3), uv.getY(i) * (len / 3));
      slabs.push(place(geo, [(x0 + x1) / 2, 0.075, (z0 + z1) / 2]));
    };
    for (const c of CROSSINGS) {
      for (const sx of [-1, 1]) {
        crossRoads.push(place(new THREE.PlaneGeometry(CORE.maxX - 4, CROSS_HALF * 2).rotateX(-Math.PI / 2), [sx * (4 + (CORE.maxX - 4) / 2), 0, c]));
        // Sidewalks along both sides of the cross street.
        const [x0, x1] = sx > 0 ? [8, CORE.maxX] : [CORE.minX, -8];
        slab(x0, x1, c - 6, c - CROSS_HALF);
        slab(x0, x1, c + CROSS_HALF, c + 6);
      }
    }
    // Main-street sidewalks, broken by the cross streets.
    const cuts = [STREET_MIN_Z, ...CROSSINGS.flatMap((c) => [c - CROSS_HALF, c + CROSS_HALF]), STREET_MAX_Z];
    for (let k = 0; k < cuts.length; k += 2) for (const side of [-1, 1]) slab(side > 0 ? 4 : -8, side > 0 ? 8 : -4, cuts[k], cuts[k + 1]);
    for (const [geos, mat] of [[slabs, walkMat], [crossRoads, crossMat]]) {
      const mesh = new THREE.Mesh(mergeAll(geos, { color: false }), mat);
      mesh.receiveShadow = this.shadows;
      this.root.add(this.addTeleportSurface(mesh));
    }

    // Road markings: dashed centre lines and zebra crossings on all four sides of each junction.
    const marks = [];
    for (let z = STREET_MIN_Z; z < STREET_MAX_Z; z += 6) {
      if (CROSSINGS.some((c) => Math.abs(z - c) < CROSS_HALF + 2)) continue;
      marks.push(colorize(place(new THREE.PlaneGeometry(0.14, 3).rotateX(-Math.PI / 2), [0, 0.012, z]), 0xd8b24a));
    }
    for (const c of CROSSINGS) {
      for (let x = 10; x < 72; x += 6) for (const s of [-1, 1]) marks.push(colorize(place(new THREE.PlaneGeometry(3, 0.14).rotateX(-Math.PI / 2), [s * x, 0.012, c]), 0xd8b24a));
      for (const cz of [c + CROSS_HALF + 1.4, c - CROSS_HALF - 1.4]) {
        for (let x = -3.4; x <= 3.4; x += 0.85) marks.push(colorize(place(new THREE.PlaneGeometry(0.45, 2.2).rotateX(-Math.PI / 2), [x, 0.012, cz]), 0xcfcac0));
      }
      for (const cx of [-6, 6]) {
        for (let z = c - 3.4; z <= c + 3.4; z += 0.85) marks.push(colorize(place(new THREE.PlaneGeometry(2.2, 0.45).rotateX(-Math.PI / 2), [cx, 0.012, z]), 0xcfcac0));
      }
      // Stop lines before each crossing.
      marks.push(colorize(place(new THREE.PlaneGeometry(3.8, 0.3).rotateX(-Math.PI / 2), [-2, 0.012, c + CROSS_HALF + 2.8]), 0xe8e4dc));
      marks.push(colorize(place(new THREE.PlaneGeometry(3.8, 0.3).rotateX(-Math.PI / 2), [2, 0.012, c - CROSS_HALF - 2.8]), 0xe8e4dc));
    }
    const markings = new THREE.Mesh(mergeAll(marks, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }));
    markings.receiveShadow = this.shadows;
    this.root.add(markings);
  }

  /**
   * Decide every building plot. Along the main street, plots are laid out
   * from north to south on each side, leaving gaps for the cross streets
   * and the special places (café, apartment, lot, alley, park).
   */
  #planBlocks(rng) {
    const plots = [];
    const styles = ['brick', 'brick', 'stone', 'stone', 'modern'];
    const reserved = {
      1: [
        ...CROSSINGS.map((c) => ({ zMin: c - 6, zMax: c + 6 })),
        { ...ALLEY },
        { zMin: CAFE.zMin, zMax: CAFE.zMax, plot: { x: FRONT + 6.9, z: (CAFE.zMin + CAFE.zMax) / 2, width: CAFE.zMax - CAFE.zMin, depth: 14, height: 13.5, style: 'brick', side: 1, openGround: 4.2, enterable: true, kind: 'cafe' } },
      ],
      [-1]: [
        ...CROSSINGS.map((c) => ({ zMin: c - 6, zMax: c + 6 })),
        { zMin: LOT.minZ, zMax: LOT.maxZ },
        { zMin: APT.zMin, zMax: APT.zMax, plot: { x: -15, z: (APT.zMin + APT.zMax) / 2, width: APT.zMax - APT.zMin - 0.15, depth: 14, height: 19, style: 'brick', side: -1, openGround: 4.2, enterable: true, kind: 'apartment' } },
        { zMin: PARK.minZ, zMax: PARK.maxZ },
      ],
    };
    for (const side of [-1, 1]) {
      const zones = reserved[side].sort((a, b) => b.zMax - a.zMax);
      // "Exposed" plots stand next to an open space (a street corner, the
      // lot, the alley, the park): their side walls show, so they can't have
      // a walk-in room (you'd see the room's plain side wall from outside).
      zones.push({ zMin: -9999, zMax: CORE.minZ }); // the streamed city begins here
      let z = CORE.maxZ;
      let last = null;
      let nextExposed = false;
      const push = (plot) => {
        plot.exposed = nextExposed;
        nextExposed = false;
        plots.push(plot);
        last = plot;
      };
      while (z > STREET_MIN_Z - 10) {
        const width = rng.range(6.5, 13);
        const z1 = z - width;
        const hit = zones.find((r) => r.zMax > z1 && r.zMin < z);
        if (hit) {
          if (z - hit.zMax >= 3) push(this.#plot(side, hit.zMax, z, rng, styles));
          if (!hit.plot && last) last.exposed = true;
          if (hit.plot) push(hit.plot);
          nextExposed = !hit.plot;
          z = hit.zMin;
          continue;
        }
        push(this.#plot(side, z1, z, rng, styles));
        z = z1;
      }
    }
    // Rows of buildings along each cross street, beyond the corner buildings.
    for (const c of CROSSINGS) {
      for (const side of [-1, 1]) {
        for (let x = 22; x < CORE.maxX; ) {
          const width = rng.range(7, 12);
          if (x + width > CORE.maxX) break; // beyond here the streamed blocks take over
          for (const zs of [-1, 1]) {
            // The park (and the buildings round it) sit south of the first street on the left.
            if (side < 0 && zs < 0 && c === CROSSINGS[0] && x < 50) continue;
            plots.push({ x: side * (x + width / 2), z: c + zs * 12, width: 12, depth: width, height: rng.range(12, 40), style: rng.pick(styles), side, shop: false });
          }
          x += width + 0.15;
        }
      }
    }
    // Buildings round the park's far sides (west and south), facing in.
    for (let z = PARK.maxZ; z > PARK.minZ + 1; ) {
      const w = Math.min(13, z - PARK.minZ);
      plots.push({ x: -43, z: z - w / 2, width: w - 0.15, depth: 14, height: rng.range(14, 34), style: rng.pick(styles), side: -1, shop: false });
      z -= w;
    }
    plots.push({ x: -29, z: PARK.minZ - 7, width: 14, depth: 14, height: 22, style: 'stone', side: 1, shop: false });

    // Pick some ground floors to be real, walk-in shops (up to 6, spread out).
    const candidates = plots.filter((p) => !p.kind && !p.exposed && p.shop !== false && p.width >= 6.8 && p.z > -74 && p.z < 58);
    const chosen = [];
    for (const p of rng.shuffle(candidates)) {
      if (chosen.length >= 6) break;
      if (chosen.some((q) => q.side === p.side && Math.abs(q.z - p.z) < 8)) continue;
      if (p.side > 0 && Math.abs(p.z - CAFE.doorZ) < 9) continue;
      chosen.push(p);
    }
    chosen.forEach((p, i) => {
      p.enterable = true;
      p.openGround = 4.2;
      p.kind = SHOP_ORDER[i % SHOP_ORDER.length];
    });
    // Every other shop front is closed for the night: shutters down. That's
    // the rule of thumb in this city — lit shop windows are open, walk in.
    for (const p of plots) if (!p.enterable && p.shop !== false) p.shop = 3;
    return plots;
  }

  #plot(side, z0, z1, rng, styles) {
    const width = z1 - z0 - 0.15; // a hairline gap between neighbours
    const style = rng.pick(styles);
    const height = style === 'modern' ? rng.range(28, 60) : rng.range(12, 30);
    const depth = 14;
    return { x: side * (8 + depth / 2), z: (z0 + z1) / 2, width, depth, height, style, side };
  }

  /**
   * Spatial partitioning: the city is split into chunks ~40 m across, each
   * its own few merged meshes. The renderer then skips (frustum-culls)
   * whole chunks that are behind you or off to the side.
   */
  #buildCityChunks(plots, rng) {
    const chunks = new Map();
    for (const p of plots) {
      const key = `${Math.floor(p.x / 40)}:${Math.floor(p.z / 40)}`;
      if (!chunks.has(key)) chunks.set(key, []);
      chunks.get(key).push(p);
    }
    this.cityChunks = [];
    for (const list of chunks.values()) {
      const city = buildCity(list, rng, { shadows: this.shadows });
      this.root.add(city);
      this.cityChunks.push(city);
      // Buildings block the pointer: no selecting a portal through a wall.
      this.occluders.push(...city.children.filter((c) => c.name.startsWith('Buildings')));
    }
  }

  /** Register a walk-in room built in local space and placed at (position, rotation). */
  #addRoom(room, position, rotation, { name }) {
    const T = roomTransform(position, rotation);
    room.group.position.copy(position);
    room.group.rotation.y = rotation;
    this.root.add(room.group);
    for (const a of room.walk) this.walkAreas.push(T.box(a));
    for (const o of room.obstacles) this.obstacles.push(T.obstacle(o));
    this.occluders.push(...room.occluders);
    for (const s of room.surfaces) this.addTeleportSurface(s);
    for (const d of room.doors) {
      const [x, z] = T.point(d.x, d.z);
      const door = new Door(new THREE.Vector3(x, d.y, z), rotation + d.rotation, { width: d.width, height: d.height ?? 2.4, color: d.color, glass: d.glass ?? true });
      this.root.add(door.group);
      this.doors.push(door);
    }
    const box = T.box(room.walk[0]);
    for (const a of room.walk.slice(1)) {
      const b = T.box(a);
      box.minX = Math.min(box.minX, b.minX);
      box.maxX = Math.max(box.maxX, b.maxX);
      box.minZ = Math.min(box.minZ, b.minZ);
      box.maxZ = Math.max(box.maxZ, b.maxZ);
    }
    const people = [...(room.people || [])].map((p) => {
      const [x, z] = T.point(p.x, p.z);
      return { x, z, y: p.y || 0, facing: p.facing + rotation };
    });
    const sitters = [...(room.sitters || [])].map((p) => {
      const [x, z] = T.point(p.x, p.z);
      return { x, z, y: p.y || 0, facing: p.facing + rotation };
    });
    for (const p of people) this.obstacles.push({ x: p.x, z: p.z, r: 0.35, y: p.y });
    this.rooms.push({ name, group: room.group, box, center: new THREE.Vector3((box.minX + box.maxX) / 2, 0, (box.minZ + box.maxZ) / 2), update: room.update, people, sitters });
    return T;
  }

  #buildShops(plots, rng) {
    for (const p of plots) {
      if (!p.enterable || !SHOP_ORDER.includes(p.kind)) continue;
      const room = buildShopInterior({ type: p.kind, W: p.width - 0.2, D: 9, H: 4.2, rng: rng.fork(p.kind), shadows: this.shadows });
      const rotation = p.side > 0 ? -Math.PI / 2 : Math.PI / 2; // the room's back goes away from the street
      this.#addRoom(room, new THREE.Vector3(p.side * FRONT, 0, p.z), rotation, { name: p.kind });
    }
  }

  #buildApartmentBuilding(rng) {
    const room = buildApartment({ W: APT.zMax - APT.zMin - 0.35, D: 12, rng: rng.fork('apartment'), shadows: this.shadows });
    this.#addRoom(room, new THREE.Vector3(-FRONT, 0, (APT.zMin + APT.zMax) / 2), Math.PI / 2, { name: 'apartment' });
  }

  /**
   * Café Lumen is the SAME coffee shop world as before — built right here
   * inside its building instead of as a separate place. Walk up, the door
   * swings open, step in. The mug inside is still the way to Coffee World.
   */
  async #buildCafe() {
    const cafe = new CoffeeShopWorld({ app: this.app, seed: deriveSeed(this.seed, 'cafe-lumen'), params: { embedded: true, name: 'Café Lumen' } });
    cafe.shadows = this.shadows;
    await cafe.build();
    this.cafe = cafe;
    // Its front wall (local z = +4.5) lines up with the other shop fronts.
    const rotation = -Math.PI / 2;
    const position = new THREE.Vector3(FRONT + 4.5, 0, CAFE.doorZ);
    const room = {
      group: cafe.root,
      walk: [
        { ...cafe.bounds, y: 0 },
        { minX: -0.65, maxX: 0.65, minZ: 3.4, maxZ: 6.0, y: 0 }, // through the doorway (overlapping the room, so you can pass)
      ],
      obstacles: cafe.obstacles.map((o) => ({ ...o, y: 0 })),
      occluders: cafe.occluders,
      surfaces: cafe.teleportSurfaces,
      doors: [{ x: 0, y: 0, z: 4.5, rotation: 0, width: 1.4, height: 2.5 }],
      people: cafe.idlers || [],
      update: (dt, t) => cafe.update(dt, t),
    };
    this.#addRoom(room, position, rotation, { name: 'cafe' });
    // The café's portals (the mug!) belong to this world now.
    this.portals.push(...cafe.portals);
    // Without its own sky light the café needs a little warmth of its own.
    cafe.root.traverse((o) => {
      const m = o.material;
      if (o.isMesh && m?.isMeshStandardMaterial && !m.emissiveMap && m.emissive.getHex() === 0) {
        m.emissive.set(0x2a1a10);
        m.emissiveIntensity = 0.45;
      }
    });

    // Outside: the striped awning and the painted sign.
    const f = CAFE.front;
    const awning = new THREE.Mesh(
      new THREE.PlaneGeometry(CAFE.zMax - CAFE.zMin - 0.4, 1.6),
      new THREE.MeshStandardMaterial({ map: awningTexture('#1f3a33', '#efe2c8'), side: THREE.DoubleSide, roughness: 0.9 })
    );
    awning.material.map.repeat.set(4, 1);
    awning.position.set(f - 0.85, 3.55, CAFE.doorZ);
    awning.rotation.set(0, -Math.PI / 2, 0);
    awning.rotateX(-0.75);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.05), new THREE.MeshBasicMaterial({ map: signTexture('Café Lumen') }));
    sign.position.set(f - 0.06, 4.45, CAFE.doorZ);
    sign.rotation.y = -Math.PI / 2;
    // Pilasters at the shop front's two ends (hide the side walls' edges).
    const pilasterMat = new THREE.MeshStandardMaterial({ color: 0x1f3a33, roughness: 0.45, metalness: 0.1 });
    for (const z of [CAFE.zMin, CAFE.zMax]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.2, 0.4), pilasterMat);
      pil.position.set(FRONT - 0.05, 2.1, z);
      this.root.add(pil);
    }
    const open = openSign(f + 0.32, 2.7, CAFE.doorZ + 3.4);
    open.rotation.y = -Math.PI / 2;
    this.root.add(awning, sign, open);
  }

  #buildPark(rng) {
    const park = buildPark({
      area: PARK,
      rng: rng.fork('park'),
      shadows: this.shadows,
      gates: [
        { x: PARK.maxX, z: (PARK.minZ + PARK.maxZ) / 2, width: 3 },
        { x: (PARK.minX + PARK.maxX) / 2, z: PARK.maxZ, width: 3 },
      ],
    });
    this.park = park;
    this.root.add(park.group);
    this.obstacles.push(...park.obstacles);
    this.app.audio.addNoise(park.fountainSound, { frequency: 2200, q: 0.35, volume: 0.3, refDistance: 2.5 });
    this.parkBirds = this.app.audio.addChirps(park.fountainSound, { volume: 0.1 });

    // Two small things in the park worth a closer look one day (hidden-world candidates).
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.005, 16), new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 1, roughness: 0.25 }));
    coin.position.set(park.paths.center.x + 1.3, 0.24, park.paths.center.z - 0.8);
    coin.userData.hiddenWorldCandidate = true;
    const birdhouse = new THREE.Group();
    birdhouse.userData.hiddenWorldCandidate = true;
    const house = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.3, 0.25), new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.8 }));
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.16, 4).rotateY(Math.PI / 4), new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.8 }));
    roof.position.y = 0.23;
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.04, 12), new THREE.MeshBasicMaterial({ color: 0x0a0604 }));
    hole.position.set(0, 0.04, 0.126);
    birdhouse.add(house, roof, hole);
    birdhouse.position.set(PARK.minX + 1.2, 2.2, PARK.maxZ - 3);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 2.1, 6), new THREE.MeshStandardMaterial({ color: 0x3a2a22 }));
    post.position.set(PARK.minX + 1.2, 1.05, PARK.maxZ - 3);
    this.root.add(coin, birdhouse, post);
    this.obstacles.push({ x: PARK.minX + 1.2, z: PARK.maxZ - 3, r: 0.15 });
  }

  /** A small open-air parking lot off the main street. */
  #buildLot() {
    const w = LOT.maxX - LOT.minX;
    const d = LOT.maxZ - LOT.minZ;
    const cx = (LOT.minX + LOT.maxX) / 2;
    const cz = (LOT.minZ + LOT.maxZ) / 2;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), applyPBR(new THREE.MeshStandardMaterial({ envMapIntensity: 0.4 }), asphaltPBR(), w / 4, d / 4));
    ground.position.set(cx, 0.005, cz);
    ground.receiveShadow = this.shadows;
    this.root.add(this.addTeleportSurface(ground));
    const parts = [];
    // Painted stalls, a low brick wall on the street-corner side, bollards at the entrance.
    for (let z = LOT.minZ + 0.3; z <= LOT.maxZ - 0.2; z += 2.75) parts.push(colorize(place(new THREE.PlaneGeometry(5.2, 0.1).rotateX(-Math.PI / 2), [LOT.minX + 3.1, 0.015, z]), 0xe8e4dc));
    parts.push(colorize(place(new THREE.BoxGeometry(w, 0.7, 0.3), [cx, 0.35, LOT.maxZ - 0.15]), 0x5a2e24));
    const bollards = [LOT.minZ + 0.6, LOT.minZ + 1.8, LOT.maxZ - 1.8, LOT.maxZ - 0.9];
    for (const z of bollards) {
      parts.push(colorize(place(new THREE.CylinderGeometry(0.11, 0.12, 0.9, 10), [-8.25, 0.45, z]), 0xc9a020));
      this.obstacles.push({ x: -8.25, z, r: 0.2 });
    }
    // Pay machine.
    parts.push(colorize(place(new THREE.BoxGeometry(0.4, 1.4, 0.35), [-9.2, 0.7, LOT.minZ + 0.5]), 0x2a3a4a));
    this.obstacles.push({ minX: -9.45, maxX: -8.95, minZ: LOT.minZ + 0.25, maxZ: LOT.minZ + 0.75 });
    const mesh = new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
    mesh.castShadow = this.shadows;
    this.root.add(mesh);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.7), new THREE.MeshBasicMaterial({ map: signTexture('PARKING', { bg: '#1f4a8a', fg: '#ffffff', border: '#ffffff' }) }));
    sign.position.set(-8.3, 2.6, LOT.minZ + 0.6);
    sign.rotation.y = Math.PI / 2;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 6), new THREE.MeshStandardMaterial({ color: 0x30343a }));
    pole.position.set(-8.3, 1.15, LOT.minZ + 0.6);
    this.root.add(sign, pole);
    this.root.add(buildStreetlights([{ x: LOT.minX + 1, z: cz, side: 1 }], { shadows: this.shadows }));
    this.obstacles.push({ x: LOT.minX + 1, z: cz, r: 0.2 });
    // The parked cars themselves are added to the traffic (see #buildStreetLife).
    this.lotCars = [];
    for (let z = LOT.minZ + 1.65; z < LOT.maxZ - 1; z += 2.75) this.lotCars.push({ x: LOT.minX + 3.1, z, facing: this.rng.chance(0.5) ? 1 : -1, axis: 'x' });
  }

  /** A narrow service alley: bins, crates, a steaming vent and a single lamp. */
  #buildAlley() {
    const z0 = ALLEY.zMin;
    const z1 = ALLEY.zMax;
    const cz = (z0 + z1) / 2;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, z1 - z0).rotateX(-Math.PI / 2), applyPBR(new THREE.MeshStandardMaterial({ envMapIntensity: 0.6 }), asphaltPBR(), 3.5, 1));
    ground.position.set(15, 0.005, cz);
    ground.receiveShadow = this.shadows;
    this.root.add(this.addTeleportSurface(ground));
    const parts = [];
    const dumpster = (x, z, color) => {
      parts.push(colorize(place(new THREE.BoxGeometry(1.0, 1.15, 1.8), [x, 0.6, z]), color));
      parts.push(colorize(place(new THREE.BoxGeometry(1.1, 0.06, 1.9), [x - 0.05, 1.2, z], [0, 0, 0.12]), color));
      this.obstacles.push({ minX: x - 0.55, maxX: x + 0.55, minZ: z - 0.95, maxZ: z + 0.95 });
    };
    dumpster(20.6, cz - 0.6, 0x24503a);
    dumpster(17.6, z1 - 0.6, 0x2a3a5a);
    for (const [x, z, s] of [[12.4, z0 + 0.45, 0.6], [13.0, z0 + 0.4, 0.5], [12.7, z0 + 0.45, 0.45]]) {
      parts.push(colorize(place(new THREE.BoxGeometry(s, s, s), [x, s / 2 + (x === 12.7 ? 0.6 : 0), z], [0, 0.3, 0]), 0x7a5a3a));
    }
    this.obstacles.push({ minX: 12.0, maxX: 13.4, minZ: z0, maxZ: z0 + 0.8 });
    parts.push(colorize(place(new THREE.BoxGeometry(0.15, 0.5, 0.3), [21.9, 3.1, cz]), 0x202326)); // lamp bracket
    const mesh = new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 }));
    mesh.castShadow = this.shadows;
    this.root.add(mesh);
    // A bare bulb over the back door, glowing (no real light — it's cheap).
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
    bulb.position.set(21.7, 2.85, cz);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDotTexture(64), color: 0xffb870, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(2.2);
    glow.position.copy(bulb.position);
    const backDoor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.2, 1.0), new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.6 }));
    backDoor.position.set(21.98, 1.1, cz);
    this.root.add(bulb, glow, backDoor);
    this.alleySteam = createSteam({ count: 6, height: 2.2, width: 0.35, opacity: 0.12, size: 7, color: 0xd8dcf0 });
    this.alleySteam.position.set(15.5, 0.02, z0 + 0.6);
    this.root.add(this.alleySteam);
    this.app.audio.addNoise(this.alleySteam, { frequency: 700, q: 0.7, volume: 0.1, refDistance: 1.2 });
  }

  #buildStreetLife(rng, models) {
    const nearCrossing = (z, pad) => CROSSINGS.some((c) => Math.abs(z - c) < CROSS_HALF + pad);
    const doorZs = this.rooms.map((r) => ({ x: r.center.x, z: (r.box.minZ + r.box.maxZ) / 2 }));
    const nearDoor = (side, z) => doorZs.some((d) => Math.sign(d.x) === side && Math.abs(d.z - z) < 2.2);

    // Streetlights every 13 m, alternating sides.
    const lamps = [];
    for (let z = 74; z > STREET_MIN_Z; z -= 13) {
      if (!nearCrossing(z, 1.5)) lamps.push({ x: 4.55, z, side: 1 });
      if (!nearCrossing(z - 6.5, 1.5)) lamps.push({ x: -4.55, z: z - 6.5, side: -1 });
    }
    this.root.add(buildStreetlights(lamps, { shadows: this.shadows }));
    for (const l of lamps) this.obstacles.push({ x: l.x, z: l.z, r: 0.2 });

    // Trees between the lamps (kept away from doors, corners, the alley and the lot).
    const trees = [];
    for (let z = 70; z > STREET_MIN_Z; z -= 9) {
      for (const side of [-1, 1]) {
        const tz = z + rng.range(-1, 1) - (side < 0 ? 4 : 0);
        if (nearCrossing(tz, 2.5) || nearDoor(side, tz)) continue;
        if (side > 0 && tz > ALLEY.zMin - 1.5 && tz < ALLEY.zMax + 1.5) continue;
        if (side < 0 && tz > LOT.minZ - 1 && tz < LOT.maxZ + 1) continue;
        if (rng.chance(0.25)) continue;
        trees.push({ x: side * 5.1, z: tz });
        this.obstacles.push({ x: side * 5.1, z: tz, r: 0.55 });
      }
    }
    this.trees = buildTrees(trees, rng, { shadows: this.shadows });
    this.root.add(this.trees);

    // Parked cars hugging both curbs (and in the lot); moving traffic in every lane.
    const parked = [...this.lotCars];
    for (const side of [-1, 1]) {
      for (let z = 76; z > STREET_MIN_Z; z -= rng.range(5.6, 9)) {
        if (nearCrossing(z, 3.5) || rng.chance(0.35)) continue;
        parked.push({ x: side * 2.95, z, facing: side > 0 ? -1 : 1 });
      }
    }
    const lanes = [
      // Every avenue, plus the two cross streets (which have traffic lights at each avenue).
      ...this.plan.avenues().flatMap((x) => [
        { axis: 'z', lateral: x - 1.05, dir: 1, speed: 9, min: EXTENT.minZ, max: EXTENT.maxZ },
        { axis: 'z', lateral: x + 1.05, dir: -1, speed: 8, min: EXTENT.minZ, max: EXTENT.maxZ },
      ]),
      ...CROSSINGS.flatMap((c) => [
        { axis: 'x', lateral: c + 1.05, dir: 1, speed: 8, min: EXTENT.minX, max: EXTENT.maxX },
        { axis: 'x', lateral: c - 1.05, dir: -1, speed: 8, min: EXTENT.minX, max: EXTENT.maxX },
      ]),
    ];
    this.traffic = new Traffic({
      parked,
      lanes,
      movingCount: this.preset.traffic,
      rng: rng.fork('traffic'),
      carSet: models.cars,
      audio: this.app.audio,
      castShadow: this.shadows,
      signals: this.signals,
    });
    this.root.add(this.traffic.group);
    this.obstacles.push(...this.traffic.parkedObstacles());

    // People: walkers on the path network, plus shopkeepers, residents, people on benches.
    const graph = this.#pathGraph();
    const seats = this.park.seats.filter(() => rng.chance(0.45));
    const roomPeople = this.rooms.flatMap((r) => r.people.map((p) => ({ ...p, room: r })));
    const roomSitters = this.rooms.flatMap((r) => r.sitters);
    this.people = new Pedestrians({
      graph,
      count: this.preset.pedestrians,
      idlers: [
        { x: 6.9, z: -1.6, facing: Math.PI / 2 }, // looking in the café window
        { x: -6.5, z: CROSSINGS[0] + CROSS_HALF + 2.6, facing: Math.PI }, // waiting at the corner
        { x: 5.6, z: 9.4, facing: -Math.PI / 2 },
        ...roomPeople,
      ],
      sitters: [...seats.map((s) => ({ ...s, y: 0 })), { x: 7.3, z: -12.5, y: 0.15, facing: -Math.PI / 2 }, ...roomSitters],
      rng: rng.fork('people'),
      rigged: models.characters ? { characters: models.characters, clips: models.clips, max: this.preset.rigged, distance: 26 } : null,
      castShadow: this.shadows,
      groundAt: (x, z) => this.groundAt(x, z),
    });
    this.root.add(this.people.group);
    for (const p of [{ x: 6.9, z: -1.6 }, { x: -6.5, z: CROSSINGS[0] + CROSS_HALF + 2.6 }, { x: 5.6, z: 9.4 }]) this.obstacles.push({ x: p.x, z: p.z, r: 0.35, y: 0 });

    // Pigeons in the park and on the sidewalk near you.
    const spots = [...this.park.birdSpots, { x: -6.2, z: 21, r: 1.1 }, { x: 6.4, z: -17.5, r: 1.0 }];
    this.pigeons = new Pigeons({
      spots,
      count: this.preset.birds,
      rng: rng.fork('pigeons'),
      shadows: false,
      onScare: (at) => {
        this.flutterAnchor.position.set(at.x, 0.5, at.z);
        this.flutter.flutter();
      },
    });
    this.root.add(this.pigeons.group);
    this.flutterAnchor = new THREE.Object3D();
    this.root.add(this.flutterAnchor);
    this.flutter = this.app.audio.addChirps(this.flutterAnchor, { volume: 0.12, every: [6, 14] });

    const furniture = [
      { type: 'bench', x: 7.3, z: -12.5, rotation: -Math.PI / 2 },
      { type: 'bench', x: -7.3, z: 22.5, rotation: Math.PI / 2 },
      { type: 'hydrant', x: 4.5, z: 1.5 },
      { type: 'hydrant', x: -4.5, z: -21 },
      { type: 'hydrant', x: 4.5, z: 40 },
      { type: 'bin', x: 4.6, z: -10 },
      { type: 'bin', x: -4.6, z: 18 },
      { type: 'bin', x: 4.6, z: 38.5 },
    ];
    this.root.add(buildFurniture(furniture, { shadows: this.shadows }));
    this.obstacles.push(
      { minX: 6.9, maxX: 7.8, minZ: -13.5, maxZ: -11.5 },
      { minX: -7.8, maxX: -6.9, minZ: 21.5, maxZ: 23.5 },
      { x: 4.5, z: 1.5, r: 0.2 },
      { x: -4.5, z: -21, r: 0.2 },
      { x: 4.5, z: 40, r: 0.2 },
      { x: 4.6, z: -10, r: 0.3 },
      { x: -4.6, z: 18, r: 0.3 },
      { x: 4.6, z: 38.5, r: 0.3 }
    );
  }

  /**
   * The walkers' map: sidewalk corners, crossings (which wait for the walk
   * signal), the cross streets, and the park's paths. See pedestrians.js.
   */
  #pathGraph() {
    const nodes = [];
    const edges = [];
    const node = (x, z) => nodes.push({ x, z }) - 1;
    const L = 6.2; // walking line along the main sidewalks
    const [c1, c2] = CROSSINGS;
    const sig1 = this.signals[0];
    const sig2 = this.signals[1];
    const corners = {};
    for (const s of [-1, 1]) {
      const n = {
        north: node(s * L, 62),
        c2n: node(s * L, c2 + 5.4),
        c2s: node(s * L, c2 - 5.4),
        c1n: node(s * L, c1 + 5.4),
        c1s: node(s * L, c1 - 5.4),
        south: node(s * L, -76),
      };
      corners[s] = n;
      edges.push([n.north, n.c2n], [n.c2n, n.c2s, { cross: 'x', signal: sig2 }], [n.c2s, n.c1n], [n.c1n, n.c1s, { cross: 'x', signal: sig1 }]);
      // Along each cross street, out to the edge of the map.
      edges.push([n.c2n, node(s * 58, c2 + 5.2)], [n.c2s, node(s * 58, c2 - 5.2)], [n.c1n, node(s * 58, c1 + 5.2)]);
      if (s > 0) {
        edges.push([n.c1s, node(58, c1 - 5.2)], [n.c1s, n.south]);
      }
    }
    // Across the main street at both junctions.
    for (const k of ['c2n', 'c2s', 'c1n', 'c1s']) edges.push([corners[-1][k], corners[1][k], { cross: 'z', signal: k.startsWith('c2') ? sig2 : sig1 }]);

    // The park: an octagon round the fountain, paths out to its gates.
    const { center, ends } = this.park.paths;
    const ring = [];
    for (let k = 0; k < 8; k++) ring.push(node(center.x + Math.cos((k * Math.PI) / 4) * 4.8, center.z + Math.sin((k * Math.PI) / 4) * 4.8));
    for (let k = 0; k < 8; k++) edges.push([ring[k], ring[(k + 1) % 8]]);
    const east = node(ends[0].x, ends[0].z);
    const south = node(ends[1].x, ends[1].z);
    const west = node(ends[2].x, ends[2].z);
    const north = node(ends[3].x, ends[3].z);
    edges.push([ring[0], east], [ring[2], north], [ring[4], west], [ring[6], south]);
    // East gate → main street; north gate → the cross street's sidewalk.
    const left = corners[-1];
    const gateMain = node(-L, center.z);
    edges.push([left.c1s, gateMain], [gateMain, left.south], [east, gateMain]);
    const gateCross = node(center.x, c1 - 5.2);
    edges.push([left.c1s, gateCross], [gateCross, node(-58, c1 - 5.2)], [north, gateCross]);
    return { nodes, edges };
  }

  /** World streaming: chunks of city blocks load and unload around you (src/city/). */
  #buildStreaming(models) {
    // Detail rings follow the graphics preset: less real-model detail on slower settings.
    const near = { low: 65, medium: 85, high: 110 }[this.app.graphics.presetName] ?? 85;
    this.pool = new InstancePool({ maxDistance: near + 40, castShadow: false, receiveShadow: this.shadows });
    this.root.add(this.pool.group);
    let kit = null;
    if (models.kit) {
      const buildings = [];
      for (const [name, m] of Object.entries(models.kit)) {
        if (!m.parts.length) continue;
        this.pool.define(name, m.parts, { mid: models.kitMid?.[name]?.parts || null, midDistance: 40 });
        if (name.startsWith('Building')) {
          const b = m.box;
          buildings.push({ name, width: m.size.x, depth: m.size.z, height: m.size.y, cx: (b.min.x + b.max.x) / 2, frontZ: b.max.z });
        }
      }
      kit = { buildings, props: new Set(Object.keys(models.kit).filter((n) => n.startsWith('Prop'))) };
    }
    this.chunks = new ChunkManager({ plan: this.plan, world: this, pool: this.pool, kit, rng: this.rng.fork('chunks'), shadows: this.shadows, near, far: near + 120, unload: near + 180 });
    this.root.add(this.chunks.group);
    // Build what's around the spawn point before the world appears (no pop-in at the start).
    const spawn = this.spawn.position;
    this.chunks.budgetMs = 1e9;
    this.chunks.update(spawn);
    this.chunks.budgetMs = 4;
  }

  #buildSteam() {
    const manhole = new THREE.Mesh(
      new THREE.CircleGeometry(0.4, 20).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x1c1c1f, metalness: 0.6, roughness: 0.5 })
    );
    manhole.position.set(-1.4, 0.015, -16);
    this.root.add(manhole);
    // Street steam: the same effect as coffee steam, just much bigger.
    this.steam = createSteam({ count: 9, height: 3.2, width: 0.5, opacity: 0.16, size: 9, color: 0xd8dcf0 });
    this.steam.position.copy(manhole.position);
    this.root.add(this.steam);
    this.app.audio.addNoise(manhole, { frequency: 900, q: 0.6, volume: 0.18, refDistance: 1.5 });
  }

  /** Easter egg: a stray light at the corner leads back to The Threshold. */
  #buildStrayLight() {
    this.addPortal(
      new Portal({
        label: 'A stray light',
        color: 0xffe9c4,
        radius: 0.16,
        position: new THREE.Vector3(-6.6, 1.5, CROSSINGS[0] + CROSS_HALF + 1.2),
        target: { type: 'threshold', seed: 20260101, params: {} },
      })
    );
  }

  dispose() {
    // Streaming owns things that may not be in the scene right now: free them first.
    this.chunks?.dispose();
    super.dispose();
    this.pool?.dispose();
  }

  /** Height of the ground at (x, z): sidewalks are a 15 cm curb above the road. */
  groundAt(x, z) {
    for (const c of this.curbs) if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) return c.y;
    return 0;
  }

  /** Which room (if any) is the player standing in? */
  roomAt(p) {
    return this.rooms.find((r) => p.x > r.box.minX - 0.2 && p.x < r.box.maxX + 0.2 && p.z > r.box.minZ - 0.2 && p.z < r.box.maxZ + 0.2) || null;
  }

  update(dt, t) {
    const player = this.app.player.rig.position;
    this.chunks?.update(player);
    this.chunks?.animate(t);
    if (this.pool) {
      const xr = this.app.renderer.xr;
      this.pool.update(xr.isPresenting ? xr.getCamera() : this.app.camera);
    }
    for (const s of this.signals) s.update(dt);
    this.traffic.update(dt, t, player);
    this.people.update(dt, t, player);
    this.pigeons.update(dt, t, player);
    this.park.update(dt, t);
    for (const d of this.doors) d.update(dt, player);
    // Rooms far away are hidden and paused (they'd be lost in the fog anyway).
    this.roomTimer = (this.roomTimer || 0) - dt;
    if (this.roomTimer <= 0) {
      this.roomTimer = 0.25;
      for (const r of this.rooms) r.group.visible = r.center.distanceTo(player) < INTERIOR_VIEW;
    }
    for (const r of this.rooms) if (r.group.visible) r.update?.(dt, t);
    // No snow indoors.
    const inside = this.roomAt(player);
    this.snow.visible = !inside;
    if (this.shadows) this.app.graphics.followPlayer(this.moon, this.moonOffset);
    this.snow.userData.update(dt, t, player);
    this.steam.userData.update(dt, t);
    this.alleySteam.userData.update(dt, t);
    // Fairy lights twinkle by gently pulsing their brightness.
    this.trees.userData.fairy.material.opacity = 0.75 + Math.sin(t * 2.1) * 0.15;
  }
}
