import * as THREE from 'three';
import { BaseWorld } from '../BaseWorld.js';
import { Portal } from '../../interaction/Portal.js';
import { deriveSeed } from '../../procedural/SeededRandom.js';
import { makeSkyDome, makeSkyGlow, mergeAll, colorize, place } from '../common/environment.js';
import { signTexture, awningTexture, cafeInteriorTexture } from '../common/textures.js';
import { buildCity, buildSkyline } from './buildings.js';
import { buildStreetlights, buildTrees, buildFurniture, buildSnow } from './streetProps.js';
import { Traffic } from './vehicles.js';
import { Pedestrians } from './pedestrians.js';
import { asphaltPBR, concretePBR, applyPBR } from '../../graphics/ProceduralPBR.js';
import { createSteam } from '../props/CoffeeMug.js';

/**
 * New York — a quiet street at blue hour, with snow falling and warm windows.
 *
 * Layout (looking from above; the street runs along the z axis):
 *
 *     x = -8 ┃ sidewalk ┃      road      ┃ sidewalk ┃ x = +8
 *   buildings  -8..-4       -4..+4          +4..+8     buildings
 *
 * A cross street cuts through at z = -30. Café Lumen is on the right-hand
 * side at z ≈ -5; its door is a portal into the coffee shop world.
 */
const CROSS_Z = -30;
const CROSS_HALF = 4;
const STREET_MIN_Z = -95;
const STREET_MAX_Z = 90; // the street carries on behind you, into the fog
const CAFE = { zMin: -9, zMax: -1, doorZ: -5, front: 8 };

export class NewYorkWorld extends BaseWorld {
  static displayName = 'New York';
  static fadeColor = 0x0e1220;

  async build() {
    this.music = 'audio/music/new-york.mp3'; // add your own track there (see public/audio/music/README.md)
    const rng = this.rng;
    this.atmosphere = { background: 0x1a2238, fogColor: 0x232a40, fogNear: 22, fogFar: 120 };
    this.spawn = { position: new THREE.Vector3(6.0, 0, 16), yaw: -0.1 }; // on the sidewalk, facing the café
    this.bounds = { minX: -7.7, maxX: 7.7, minZ: -78, maxZ: 26 };
    // Night-sky HDRI for reflections on glass, car paint and wet asphalt.
    this.environment = { hdri: 'night', intensity: 0.6 };
    this.preset = this.app.graphics.preset;
    this.shadows = this.preset.shadows;

    // Optional real models (see ASSETS.md); loaded in the background while the sky is built.
    const assetsReady = Promise.all([this.app.assets.group('vehicles'), this.app.assets.group('characters')]);

    this.#buildSkyAndLight();
    this.#buildGround();
    this.#buildBlocks(rng);
    const [carModels, peopleModels] = await assetsReady;
    this.#buildStreetLife(rng, carModels, peopleModels);
    this.#buildCafe();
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
    this.root.add(buildSkyline(this.rng.fork('skyline')));

    // Cool moonlight from above, warm-ish bounce from below.
    // Cool moonlight from above, warm bounce from below. The moon casts the
    // shadows: a shadow box ~50 m wide that follows you (see update()).
    this.root.add(new THREE.HemisphereLight(0x9aa6cc, 0x4a3a30, 0.9));
    this.moon = new THREE.DirectionalLight(0xb4c2f0, 0.9);
    this.moonOffset = new THREE.Vector3(-18, 40, -24);
    this.app.graphics.configureShadowLight(this.moon, { size: 50 });
    this.root.add(this.moon, this.moon.target);

    // Only two real point lights (they cost the most per pixel): the café
    // front and the lamp nearest where you arrive.
    const cafeLight = new THREE.PointLight(0xffb070, 18, 12, 1.6);
    cafeLight.position.set(CAFE.front - 1.4, 3.2, CAFE.doorZ);
    this.root.add(cafeLight);
    const lampLight = new THREE.PointLight(0xffc98a, 14, 14, 1.6);
    lampLight.position.set(3.4, 4.6, 9);
    this.root.add(lampLight);
  }

  #buildGround() {
    // Wet asphalt (PBR): grain bumps + shiny puddles that mirror the night.
    const length = STREET_MAX_Z - STREET_MIN_Z;
    const roadMat = applyPBR(new THREE.MeshStandardMaterial({ metalness: 0, envMapIntensity: 0.45 }), asphaltPBR(), 2, length / 4);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(8, length).rotateX(-Math.PI / 2), roadMat);
    road.position.set(0, 0, (STREET_MAX_Z + STREET_MIN_Z) / 2);
    road.receiveShadow = this.shadows;
    this.root.add(this.addTeleportSurface(road));

    // Cross street (two halves, so it doesn't overlap the main road).
    const crossMat = applyPBR(new THREE.MeshStandardMaterial({ envMapIntensity: 0.45 }), asphaltPBR(), 70 / 4, 2);
    for (const sx of [-1, 1]) {
      const half = new THREE.Mesh(new THREE.PlaneGeometry(70, CROSS_HALF * 2).rotateX(-Math.PI / 2), crossMat);
      half.position.set(sx * (4 + 35), 0, CROSS_Z);
      half.receiveShadow = this.shadows;
      this.root.add(half);
    }

    // Sidewalks: raised 15 cm concrete slabs, broken by the cross street.
    const walkMat = applyPBR(new THREE.MeshStandardMaterial(), concretePBR(), 1, 1);
    const segments = [
      [CROSS_Z + CROSS_HALF, STREET_MAX_Z],
      [STREET_MIN_Z, CROSS_Z - CROSS_HALF],
    ];
    for (const side of [-1, 1]) {
      for (const [z0, z1] of segments) {
        const len = z1 - z0;
        const geo = new THREE.BoxGeometry(4, 0.15, len);
        const uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (4 / 3), uv.getY(i) * (len / 3));
        const slab = new THREE.Mesh(geo, walkMat);
        slab.receiveShadow = this.shadows;
        slab.position.set(side * 6, 0.075, (z0 + z1) / 2);
        this.root.add(this.addTeleportSurface(slab));
      }
    }

    // Road markings: dashed centre line, crosswalk stripes.
    const marks = [];
    for (let z = STREET_MIN_Z; z < STREET_MAX_Z; z += 6) {
      if (Math.abs(z - CROSS_Z) < CROSS_HALF + 2) continue;
      marks.push(colorize(place(new THREE.PlaneGeometry(0.14, 3).rotateX(-Math.PI / 2), [0, 0.012, z]), 0xd8b24a));
    }
    for (const cz of [CROSS_Z + CROSS_HALF + 1.4, CROSS_Z - CROSS_HALF - 1.4]) {
      for (let x = -3.4; x <= 3.4; x += 0.85) {
        marks.push(colorize(place(new THREE.PlaneGeometry(0.45, 2.2).rotateX(-Math.PI / 2), [x, 0.012, cz]), 0xcfcac0));
      }
    }
    const markings = new THREE.Mesh(mergeAll(marks, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }));
    markings.receiveShadow = this.shadows;
    this.root.add(markings);
  }

  #buildBlocks(rng) {
    const plots = [];
    const styles = ['brick', 'brick', 'stone', 'stone', 'modern'];
    for (const side of [-1, 1]) {
      let z = STREET_MAX_Z + 6;
      while (z > STREET_MIN_Z - 10) {
        const width = rng.range(6, 13);
        const z1 = z - width;
        // Leave a gap for the cross street, and leave room for Café Lumen.
        const hitsCross = z1 < CROSS_Z + CROSS_HALF && z > CROSS_Z - CROSS_HALF;
        const hitsCafe = side > 0 && z1 < CAFE.zMax && z > CAFE.zMin;
        if (hitsCross) {
          z = CROSS_Z - CROSS_HALF;
          continue;
        }
        if (hitsCafe) {
          if (z > CAFE.zMax + 1) plots.push(this.#plot(side, CAFE.zMax, z, rng, styles));
          z = CAFE.zMin;
          continue;
        }
        plots.push(this.#plot(side, z1, z, rng, styles));
        z = z1;
      }
      // A row along the cross street, beyond the corner buildings.
      for (let x = 24; x < 75; x += rng.range(8, 14)) {
        for (const zs of [-1, 1]) {
          const depth = 12;
          const width = rng.range(7, 12);
          plots.push({
            x: side * (x + width / 2),
            z: CROSS_Z + zs * (CROSS_HALF + 2 + depth / 2),
            width: depth,
            depth: width,
            height: rng.range(12, 40),
            style: rng.pick(styles),
            side,
            shop: false,
          });
        }
      }
    }
    // Café Lumen's own building: a four-storey brick walk-up (its ground floor is custom).
    plots.push({ x: CAFE.front + 7, z: (CAFE.zMin + CAFE.zMax) / 2, width: CAFE.zMax - CAFE.zMin, depth: 14, height: 13.5, style: 'brick', side: 1, shop: false });

    const city = buildCity(plots, rng, { shadows: this.shadows });
    this.root.add(city);
    // Buildings block the pointer: no selecting a portal through a wall.
    this.occluders.push(...city.children.filter((c) => c.name.startsWith('Buildings')));
  }

  #plot(side, z0, z1, rng, styles) {
    const width = z1 - z0 - 0.15; // a hairline gap between neighbours
    const style = rng.pick(styles);
    const height = style === 'modern' ? rng.range(28, 60) : rng.range(12, 30);
    const depth = 14;
    return { x: side * (8 + depth / 2), z: (z0 + z1) / 2, width, depth, height, style, side };
  }

  #buildStreetLife(rng, carModels, peopleModels) {
    // Streetlights every 13 m, alternating sides a little.
    const lamps = [];
    for (let z = 74; z > STREET_MIN_Z; z -= 13) {
      if (Math.abs(z - CROSS_Z) < CROSS_HALF + 1.5) continue;
      lamps.push({ x: 4.55, z, side: 1 }, { x: -4.55, z: z - 6.5, side: -1 });
    }
    this.root.add(buildStreetlights(lamps, { shadows: this.shadows }));
    for (const l of lamps) this.obstacles.push({ x: l.x, z: l.z, r: 0.2 });

    // Trees between the lamps (kept away from the café door and the corner).
    const trees = [];
    for (let z = 70; z > STREET_MIN_Z; z -= 9) {
      for (const side of [-1, 1]) {
        const tz = z + rng.range(-1, 1) - (side < 0 ? 4 : 0);
        if (Math.abs(tz - CROSS_Z) < CROSS_HALF + 2.5) continue;
        if (side > 0 && tz > CAFE.zMin - 1 && tz < CAFE.zMax + 1) continue;
        if (rng.chance(0.25)) continue;
        trees.push({ x: side * 5.1, z: tz });
        this.obstacles.push({ x: side * 5.1, z: tz, r: 0.55 });
      }
    }
    this.trees = buildTrees(trees, rng, { shadows: this.shadows });
    this.root.add(this.trees);

    // Parked cars hugging both curbs, plus moving traffic in the two middle lanes.
    const parked = [];
    for (const side of [-1, 1]) {
      for (let z = 76; z > STREET_MIN_Z; z -= rng.range(5.6, 9)) {
        if (Math.abs(z - CROSS_Z) < CROSS_HALF + 3.5) continue;
        if (rng.chance(0.35)) continue;
        parked.push({ x: side * 2.95, z, facing: side > 0 ? -1 : 1 });
      }
    }
    this.traffic = new Traffic({
      parked,
      lanes: [
        { x: -1.05, dir: 1, speed: 9 },
        { x: 1.05, dir: -1, speed: 8 },
      ],
      movingCount: this.preset.traffic,
      zMin: STREET_MIN_Z,
      zMax: STREET_MAX_Z,
      rng: rng.fork('traffic'),
      glbs: carModels,
      audio: this.app.audio,
      castShadow: this.shadows,
    });
    this.root.add(this.traffic.group);
    this.obstacles.push(...this.traffic.parkedObstacles());

    // People on the sidewalks; a few waiting near the café and the corner.
    this.people = new Pedestrians({
      count: this.preset.pedestrians,
      lanes: [{ x: -6.3 }, { x: -7.1 }, { x: 6.3 }, { x: 7.1 }],
      idlers: [
        { x: 6.9, z: -2.6, facing: Math.PI / 2 }, // looking in the café window
        { x: -6.5, z: CROSS_Z + CROSS_HALF + 2.6, facing: Math.PI }, // waiting at the corner
        { x: 5.6, z: 9.4, facing: -Math.PI / 2 },
      ],
      zMin: STREET_MIN_Z + 20,
      zMax: 40,
      rng: rng.fork('people'),
      glbs: peopleModels,
      castShadow: this.shadows,
    });
    this.root.add(this.people.group);
    this.obstacles.push(...this.people.idleObstacles());

    const furniture = [
      { type: 'bench', x: 7.3, z: -12.5, rotation: -Math.PI / 2 },
      { type: 'bench', x: -7.3, z: 4, rotation: Math.PI / 2 },
      { type: 'hydrant', x: 4.5, z: 1.5 },
      { type: 'hydrant', x: -4.5, z: -21 },
      { type: 'bin', x: 4.6, z: -10 },
      { type: 'bin', x: -4.6, z: 12 },
    ];
    this.root.add(buildFurniture(furniture, { shadows: this.shadows }));
    this.obstacles.push(
      { minX: 6.9, maxX: 7.8, minZ: -13.5, maxZ: -11.5 },
      { minX: -7.8, maxX: -6.9, minZ: 3, maxZ: 5 },
      { x: 4.5, z: 1.5, r: 0.2 },
      { x: -4.5, z: -21, r: 0.2 },
      { x: 4.6, z: -10, r: 0.3 },
      { x: -4.6, z: 12, r: 0.3 }
    );
  }

  /** Café Lumen's storefront: windows, awning, sign, and the door portal. */
  #buildCafe() {
    const f = CAFE.front;
    const group = new THREE.Group();
    group.name = 'CafeLumen';

    // Dark green painted frame around the whole ground floor.
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1f3a33, roughness: 0.45, metalness: 0.1 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.25, 4.2, CAFE.zMax - CAFE.zMin), frameMat);
    frame.position.set(f - 0.12, 2.1, CAFE.doorZ);
    group.add(frame);

    // Two big windows glowing with the café's interior.
    const interior = cafeInteriorTexture();
    for (const dz of [-2.35, 2.35]) {
      const win = new THREE.Mesh(
        new THREE.PlaneGeometry(2.7, 2.4),
        new THREE.MeshBasicMaterial({ map: interior, color: 0xffffff })
      );
      win.position.set(f - 0.26, 1.85, CAFE.doorZ + dz);
      win.rotation.y = -Math.PI / 2;
      group.add(win);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 2.9), frameMat);
      sill.position.set(f - 0.3, 0.6, CAFE.doorZ + dz);
      group.add(sill);
    }

    // Striped awning, tilted out over the sidewalk.
    const awning = new THREE.Mesh(
      new THREE.PlaneGeometry(CAFE.zMax - CAFE.zMin - 0.4, 1.6),
      new THREE.MeshStandardMaterial({ map: awningTexture('#1f3a33', '#efe2c8'), side: THREE.DoubleSide, roughness: 0.9 })
    );
    awning.material.map.repeat.set(4, 1);
    awning.position.set(f - 0.85, 3.55, CAFE.doorZ);
    awning.rotation.set(0, -Math.PI / 2, 0);
    awning.rotateX(-0.75);
    group.add(awning);

    // The sign: a fictional name, painted on a board.
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 1.05),
      new THREE.MeshBasicMaterial({ map: signTexture('Café Lumen') })
    );
    sign.position.set(f - 0.27, 4.45, CAFE.doorZ);
    sign.rotation.y = -Math.PI / 2;
    group.add(sign);

    this.root.add(group);

    // The door is a portal into the café world.
    const door = this.#makeDoor();
    const portal = this.addPortal(
      new Portal({
        label: 'Café Lumen',
        hint: 'step inside',
        position: new THREE.Vector3(f - 0.2, 1.15, CAFE.doorZ),
        visual: door.group,
        hitSize: [0.6, 2.3, 1.4],
        enterDistance: 1.9,
        onHover: door.onHover,
        target: { type: 'coffeeshop', seed: deriveSeed(this.seed, 'cafe-lumen'), params: { name: 'Café Lumen' } },
      })
    );
    // Muffled chatter from inside the café, heard near the door.
    this.app.audio.addMurmur(portal.object, { volume: 0.14, refDistance: 1.5 });
  }

  #makeDoor() {
    const group = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 0.5 });
    const glassMat = new THREE.MeshBasicMaterial({ map: cafeInteriorTexture(), color: 0xffc27a });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.3, 1.1), wood);
    group.add(slab);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.3), glassMat);
    glass.position.set(-0.05, 0.3, 0);
    glass.rotation.y = -Math.PI / 2;
    group.add(glass);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.35, 8), new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 1, roughness: 0.3 }));
    handle.position.set(-0.08, -0.1, -0.4);
    group.add(handle);
    // A soft light spilling out around the door when you look at it.
    const spill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 2.7),
      new THREE.MeshBasicMaterial({ color: 0xffb870, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    spill.position.set(-0.1, 0.05, 0);
    spill.rotation.y = -Math.PI / 2;
    group.add(spill);
    const onHover = (amount, t) => {
      glassMat.color.setHSL(0.09, 0.6, 0.62 + amount * 0.3 + Math.sin(t * 1.3) * 0.02);
      spill.material.opacity = amount * 0.35;
    };
    return { group, onHover };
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
        position: new THREE.Vector3(-6.6, 1.5, CROSS_Z + CROSS_HALF + 1.2),
        target: { type: 'threshold', seed: 20260101, params: {} },
      })
    );
  }

  update(dt, t) {
    const player = this.app.player.rig.position;
    this.traffic.update(dt, t, player);
    this.people.update(dt, t, player);
    if (this.shadows) this.app.graphics.followPlayer(this.moon, this.moonOffset);
    this.snow.userData.update(dt, t, player);
    this.steam.userData.update(dt, t);
    // Fairy lights twinkle by gently pulsing their brightness.
    this.trees.userData.fairy.material.opacity = 0.75 + Math.sin(t * 2.1) * 0.15;
  }
}
