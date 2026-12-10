import * as THREE from 'three';
import { GRID, chunkKey, chunkRect, plotRect } from './CityPlan.js';
import { buildCity } from '../worlds/nyc/buildings.js';
import { buildStreetlights, buildTrees } from '../worlds/nyc/streetProps.js';
import { mergeAll, colorize, place } from '../worlds/common/environment.js';
import { asphaltPBR, concretePBR, applyPBR } from '../graphics/ProceduralPBR.js';
import { SeededRandom, hashString } from '../procedural/SeededRandom.js';

/**
 * ChunkManager — world streaming.
 *
 * The city is a grid of 128 m chunks. Each frame we work out, for every chunk
 * near the player, what it should look like:
 *
 *   LOD 0  (closer than `near`)   real building models, props, lamps, trees
 *   LOD 1  (closer than `far`)    cheap box silhouettes + flat roads
 *   none   (beyond `unload`)      nothing at all — its memory is freed
 *
 * Building a chunk takes a few milliseconds, so it happens bit by bit: each
 * build is a "generator" that does one small step at a time, and we only do
 * as many steps per frame as fit in `budgetMs`. No stalls, no loading screens.
 * (Unloading is slightly further out than loading, so walking back and forth
 * across a line doesn't rebuild the same chunk over and over.)
 */
export class ChunkManager {
  constructor({ plan, world, pool, kit, rng, shadows = false, near = 110, far = 230, unload = 290, budgetMs = 4 }) {
    this.plan = plan;
    this.world = world; // for teleport surfaces
    this.pool = pool;
    this.kit = kit; // { buildings: [{ name, width, depth, height, cx, frontZ }], props: Set<string> } or null
    this.shadows = shadows;
    this.near = near;
    this.far = far;
    this.unloadDist = unload;
    this.budgetMs = budgetMs;
    this.group = new THREE.Group();
    this.group.name = 'Chunks';
    this.chunks = new Map(); // key → chunk
    this.jobs = []; // pending { chunk, lod, iterator }
    this.seed = rng ? Math.floor(rng.next() * 1e9) : 1;
    // Materials shared by every chunk (never disposed per chunk).
    this.mats = {
      road: applyPBR(new THREE.MeshStandardMaterial({ metalness: 0, envMapIntensity: 0.45 }), asphaltPBR(), 1, 1),
      walk: applyPBR(new THREE.MeshStandardMaterial(), concretePBR(), 1, 1),
      marks: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }),
    };
    for (const m of Object.values(this.mats)) m.userData.shared = true;
    this.stats = { loaded: 0, lod0: 0, lod1: 0, built: 0, unloaded: 0, queue: 0 };
  }

  /** Call every frame with the player's position. */
  update(player) {
    const S = GRID.chunkSize;
    const e = this.plan.extent;
    const R = this.unloadDist;
    const want = new Map();
    for (let cx = Math.floor((Math.max(e.minX, player.x - R)) / S); cx * S < Math.min(e.maxX, player.x + R); cx++) {
      for (let cz = Math.floor((Math.max(e.minZ, player.z - R)) / S); cz * S < Math.min(e.maxZ, player.z + R); cz++) {
        const r = chunkRect(cx, cz);
        const dx = Math.max(r.minX - player.x, 0, player.x - r.maxX);
        const dz = Math.max(r.minZ - player.z, 0, player.z - r.maxZ);
        const d = Math.hypot(dx, dz);
        const key = chunkKey(cx, cz);
        const current = this.chunks.get(key);
        // Hysteresis: keep the current level a little longer than we'd load it.
        const slack = 25;
        let lod = d < this.near ? 0 : d < this.far ? 1 : d < R ? (current ? current.lod : -1) : -1;
        if (current?.lod === 0 && d < this.near + slack) lod = 0;
        if (lod >= 0) want.set(key, { cx, cz, lod, d });
      }
    }
    // Unload chunks no longer wanted.
    for (const [key, chunk] of this.chunks) {
      if (!want.has(key)) this.#unload(chunk);
    }
    // Queue level changes, nearest first.
    const todo = [...want.values()].filter((w) => {
      const c = this.chunks.get(chunkKey(w.cx, w.cz));
      return !c || (c.lod !== w.lod && c.targetLod !== w.lod);
    });
    todo.sort((a, b) => a.d - b.d);
    for (const w of todo) {
      const key = chunkKey(w.cx, w.cz);
      let chunk = this.chunks.get(key);
      if (!chunk) {
        chunk = { key, id: `chunk:${key}`, cx: w.cx, cz: w.cz, rect: chunkRect(w.cx, w.cz), lod: -1, targetLod: -1, group: null, handles: [], surfaces: [] };
        this.chunks.set(key, chunk);
      }
      chunk.targetLod = w.lod;
      this.jobs = this.jobs.filter((j) => j.chunk !== chunk);
      this.jobs.push({ chunk, lod: w.lod, d: w.d, iterator: null });
    }
    this.jobs.sort((a, b) => a.d - b.d);
    // Work through the queue within the time budget.
    const t0 = performance.now();
    while (this.jobs.length && performance.now() - t0 < this.budgetMs) {
      const job = this.jobs[0];
      if (!job.iterator) job.iterator = this.#build(job.chunk, job.lod);
      const step = job.iterator.next();
      if (step.done) this.jobs.shift();
    }
    let lod0 = 0;
    let lod1 = 0;
    for (const c of this.chunks.values()) c.lod === 0 ? lod0++ : c.lod === 1 && lod1++;
    Object.assign(this.stats, { loaded: this.chunks.size, lod0, lod1, queue: this.jobs.length });
  }

  /** Build (or rebuild) one chunk at a detail level, a step at a time. */
  *#build(chunk, lod) {
    const group = new THREE.Group();
    group.name = `Chunk ${chunk.key} L${lod}`;
    const handles = [];
    const surfaces = [];
    const rect = chunk.rect;
    const rng = new SeededRandom(hashString(`${this.seed}:${chunk.key}`));

    // 1. Ground: roads and sidewalks (two merged meshes).
    const { roads, walks } = this.plan.surfacesIn(rect);
    const geo = (list, y, h) =>
      list.map((r) => {
        const w = r.maxX - r.minX;
        const d = r.maxZ - r.minZ;
        const g = h ? new THREE.BoxGeometry(w, h, d) : new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
        // UVs in world metres (÷4) so textures line up from chunk to chunk.
        const uv = g.attributes.uv;
        const pos = g.attributes.position;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + r.minX + w / 2) / 4, (pos.getZ(i) + r.minZ + d / 2) / 4);
        return place(g, [r.minX + w / 2, y, r.minZ + d / 2]);
      });
    if (roads.length) {
      const m = new THREE.Mesh(mergeAll(geo(roads, 0, 0), { color: false }), this.mats.road);
      m.receiveShadow = this.shadows;
      group.add(m);
      surfaces.push(m);
    }
    if (walks.length) {
      const m = new THREE.Mesh(mergeAll(geo(walks, 0.075, 0.15), { color: false }), this.mats.walk);
      m.receiveShadow = this.shadows;
      group.add(m);
      surfaces.push(m);
    }
    yield;

    // 2. Buildings.
    const kitByName = new Map((this.kit?.buildings || []).map((k) => [k.name, k]));
    const plots = [];
    for (const block of this.plan.blocksIn(rect)) {
      for (const p of this.plan.plotsOfBlock(block, this.kit?.buildings || [])) {
        if (p.x >= rect.minX && p.x < rect.maxX && p.z >= rect.minZ && p.z < rect.maxZ) plots.push(p);
      }
    }
    yield;
    const boxes = [];
    for (const p of plots) {
      const k = p.kind === 'kit' ? kitByName.get(p.model) : null;
      if (k && lod === 0) {
        // A real model, drawn by the shared instance pool. Its front sits on the building line.
        const m = new THREE.Matrix4()
          .makeTranslation(p.fx, 0, p.fz)
          .multiply(new THREE.Matrix4().makeRotationY(p.rot))
          .multiply(new THREE.Matrix4().makeTranslation(-k.cx, 0, -k.frontZ));
        handles.push(this.pool.add(k.name, m));
      } else {
        // Procedural box (or the far-away stand-in for a real model).
        const r = plotRect(p);
        const height = p.height;
        const style = p.style || (rng.chance(0.6) ? 'brick' : 'stone');
        // buildCity's plot: width runs along z, depth along x.
        boxes.push({ x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2, width: r.maxZ - r.minZ, depth: r.maxX - r.minX, height, style, side: 1, shop: false });
      }
    }
    if (boxes.length) {
      const city = buildCity(boxes, rng, { shadows: this.shadows });
      if (lod > 0) {
        // Far away: keep only the building shells (drop ledges, water towers, fire escapes).
        for (const c of [...city.children]) if (!c.name.startsWith('Buildings')) {
          c.removeFromParent();
          c.geometry.dispose();
          for (const v of Object.values(c.material)) if (v?.isTexture && !v.userData.cached) v.dispose();
          c.material.dispose();
        }
      }
      group.add(city);
    }
    yield;

    // 3. Street life at full detail: lamps, trees, kit props.
    if (lod === 0) {
      const lamps = [];
      const trees = [];
      const props = this.kit?.props || new Set();
      for (const w of walks) {
        const alongX = w.maxX - w.minX > w.maxZ - w.minZ;
        const len = alongX ? w.maxX - w.minX : w.maxZ - w.minZ;
        if (len < 10) continue;
        const kerbSide = (alongX ? (w.minZ + w.maxZ) / 2 : (w.minX + w.maxX) / 2);
        for (let t = 6; t < len - 4; t += 13) {
          const a = alongX ? w.minX + t : w.minZ + t;
          // Lamp posts at the kerb edge, trees between them.
          const nearRoad = this.#kerb(w, alongX);
          if ((Math.round(a / 13) & 1) === 0) lamps.push(alongX ? { x: a, z: nearRoad, side: 1 } : { x: nearRoad, z: a, side: 1 });
          else if (rng.chance(0.65)) trees.push(alongX ? { x: a, z: nearRoad } : { x: nearRoad, z: a });
          if (props.has('Prop_Planter_Single') && rng.chance(0.12)) {
            const off = alongX ? { x: a + 4, z: kerbSide } : { x: kerbSide, z: a + 4 };
            handles.push(this.pool.add('Prop_Planter_Single', new THREE.Matrix4().makeTranslation(off.x, 0.15, off.z)));
          }
        }
      }
      if (lamps.length) group.add(buildStreetlights(lamps, { shadows: false }));
      yield;
      if (trees.length) {
        const t = buildTrees(trees, rng, { shadows: false });
        group.add(t);
        chunk.fairy = t.userData.fairy;
      }
      // Manhole covers in the roads.
      if (props.has('Prop_ManholeCover')) {
        for (const r of roads) {
          if (rng.chance(0.5)) {
            const x = r.minX + (r.maxX - r.minX) * rng.range(0.2, 0.8);
            const z = r.minZ + (r.maxZ - r.minZ) * rng.range(0.2, 0.8);
            handles.push(this.pool.add('Prop_ManholeCover', new THREE.Matrix4().makeTranslation(x, 0.005, z)));
          }
        }
      }
    }
    yield;

    // 4. Swap in: remove the old level, show the new one.
    this.#clear(chunk);
    chunk.group = group;
    chunk.handles = handles;
    chunk.surfaces = surfaces;
    chunk.lod = lod;
    this.group.add(group);
    for (const s of surfaces) this.world.teleportSurfaces.push(s);
    this.stats.built++;
  }

  /** The line along a sidewalk closest to the road (where lamps and trees stand). */
  #kerb(w, alongX) {
    // Sidewalks are 2–4 m wide; stand things 0.6 m in from the road edge.
    const e = this.plan.extent;
    if (alongX) {
      const mid = (w.minZ + w.maxZ) / 2;
      const streets = this.plan.streets();
      const z = streets.reduce((best, s) => (Math.abs(s - mid) < Math.abs(best - mid) ? s : best), streets[0] ?? mid);
      return mid < z ? w.maxZ - 0.6 : w.minZ + 0.6;
    }
    const mid = (w.minX + w.maxX) / 2;
    const avs = this.plan.avenues();
    const x = avs.reduce((best, a) => (Math.abs(a - mid) < Math.abs(best - mid) ? a : best), avs[0] ?? mid);
    void e;
    return mid < x ? w.maxX - 0.6 : w.minX + 0.6;
  }

  #clear(chunk) {
    for (const h of chunk.handles) this.pool.remove(h);
    chunk.handles = [];
    if (chunk.surfaces.length) {
      const ts = this.world.teleportSurfaces;
      for (const s of chunk.surfaces) {
        const i = ts.indexOf(s);
        if (i >= 0) ts.splice(i, 1);
      }
    }
    chunk.surfaces = [];
    if (chunk.group) {
      chunk.group.traverse((o) => {
        o.geometry?.dispose();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) {
          if (m.userData.shared) continue;
          // Cached textures (brick, windows, signs…) are shared with other chunks
          // and freed when the world closes; anything else belongs to this chunk.
          for (const v of Object.values(m)) if (v?.isTexture && !v.userData.cached) v.dispose();
          m.dispose();
        }
      });
      chunk.group.removeFromParent();
      chunk.group = null;
    }
  }

  #unload(chunk) {
    this.jobs = this.jobs.filter((j) => j.chunk !== chunk);
    this.#clear(chunk);
    this.chunks.delete(chunk.key);
    this.stats.unloaded++;
  }

  /** Twinkle the fairy lights in loaded chunks (cheap: just an opacity). */
  animate(t) {
    for (const c of this.chunks.values()) if (c.fairy) c.fairy.material.opacity = 0.75 + Math.sin(t * 2.1 + c.cx) * 0.15;
  }

  dispose() {
    for (const c of [...this.chunks.values()]) this.#unload(c);
    for (const m of Object.values(this.mats)) {
      for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
      m.dispose();
    }
    this.group.removeFromParent();
  }
}
