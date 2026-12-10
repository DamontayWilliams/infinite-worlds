import { SeededRandom, hashString } from '../procedural/SeededRandom.js';

/**
 * CityPlan — the master layout of World One, as pure data.
 *
 * Answers "what is at (x, z)?" without building anything: which avenues and
 * streets exist, where the blocks are, which district a spot belongs to, and
 * which building plots each block has. Everything comes from the seed and the
 * grid, so asking twice — on two computers, or after a chunk was unloaded —
 * always gives the same answer. See docs/CITY-MASTER-PLAN.md.
 *
 * Grid (metres, +x east, −z north):
 *   avenues run north–south at x = 160·k        (road ±4, sidewalks to ±8)
 *   streets run east–west  at z = 48 + 78·k     (road ±4, sidewalks to ±6)
 */
export const GRID = {
  avenueSpacing: 160,
  streetSpacing: 78,
  streetOffset: 48,
  avenueRoad: 4,
  avenueWalk: 8,
  streetRoad: 4,
  streetWalk: 6,
  cityHalf: 2500,
  chunkSize: 128,
};

/** The nine districts (rectangles; first match wins). See the master plan map. */
export const DISTRICTS = [
  { id: 'park', name: 'Central Park', rect: { minX: -480, maxX: 480, minZ: -2500, maxZ: -900 } },
  { id: 'waterfront', name: 'Waterfront', rect: { minX: -2500, maxX: -2150, minZ: -2500, maxZ: 2500 } },
  { id: 'financial', name: 'Financial District', rect: { minX: -2150, maxX: 2500, minZ: 1700, maxZ: 2500 } },
  { id: 'residential', name: 'Residential', rect: { minX: -2500, maxX: 2500, minZ: -2500, maxZ: -900 } },
  { id: 'arts', name: 'Arts District', rect: { minX: -2150, maxX: -800, minZ: -900, maxZ: 1700 } },
  { id: 'cafe', name: 'Café District', rect: { minX: -800, maxX: 800, minZ: -900, maxZ: 700 } },
  { id: 'entertainment', name: 'Entertainment District', rect: { minX: 800, maxX: 2500, minZ: -900, maxZ: 700 } },
  { id: 'shopping', name: 'Shopping District', rect: { minX: -800, maxX: 800, minZ: 700, maxZ: 1700 } },
  { id: 'downtown', name: 'Downtown', rect: { minX: 800, maxX: 2500, minZ: 700, maxZ: 1700 } },
];

const inRect = (r, x, z) => x >= r.minX && x < r.maxX && z >= r.minZ && z < r.maxZ;
const overlaps = (a, b) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

export class CityPlan {
  /**
   * @param seed    world seed
   * @param extent  the part of the city that exists so far: { minX, maxX, minZ, maxZ }
   * @param core    the hand-built neighbourhood (Lumen Core): generated content stays out of it
   */
  constructor({ seed = 1, extent, core }) {
    this.seed = seed;
    this.extent = extent;
    this.core = core;
  }

  districtAt(x, z) {
    return DISTRICTS.find((d) => inRect(d.rect, x, z)) || DISTRICTS[5];
  }

  /** Avenue x positions inside the extent. */
  avenues() {
    const s = GRID.avenueSpacing;
    const out = [];
    for (let k = Math.ceil(this.extent.minX / s); k * s <= this.extent.maxX; k++) out.push(k * s);
    return out;
  }

  /** Street z positions inside the extent. */
  streets() {
    const s = GRID.streetSpacing;
    const o = GRID.streetOffset;
    const out = [];
    for (let k = Math.ceil((this.extent.minZ - o) / s); o + k * s <= this.extent.maxZ; k++) out.push(o + k * s);
    return out;
  }

  /**
   * Walkable rectangles for every avenue and street (sidewalks + road).
   * Long thin rectangles: cheap for the collision system even city-wide.
   */
  walkAreas() {
    const e = this.extent;
    const out = [];
    for (const x of this.avenues()) out.push({ minX: x - GRID.avenueWalk + 0.3, maxX: x + GRID.avenueWalk - 0.3, minZ: e.minZ, maxZ: e.maxZ, y: 0 });
    for (const z of this.streets()) out.push({ minX: e.minX, maxX: e.maxX, minZ: z - GRID.streetWalk + 0.3, maxZ: z + GRID.streetWalk - 0.3, y: 0 });
    return out;
  }

  /** Rectangles of road, sidewalk and crossings that touch a rectangle (for one chunk). */
  surfacesIn(rect) {
    const roads = [];
    const walks = [];
    const avs = this.avenues();
    const sts = this.streets();
    const clip = (r) => {
      const c = { minX: Math.max(r.minX, rect.minX), maxX: Math.min(r.maxX, rect.maxX), minZ: Math.max(r.minZ, rect.minZ), maxZ: Math.min(r.maxZ, rect.maxZ) };
      return c.minX < c.maxX && c.minZ < c.maxZ ? c : null;
    };
    const e = this.extent;
    for (const x of avs) {
      roads.push({ minX: x - GRID.avenueRoad, maxX: x + GRID.avenueRoad, minZ: e.minZ, maxZ: e.maxZ, kind: 'avenue' });
      // Sidewalks run between the street roads; the corner squares belong to the avenue.
      const cuts = [e.minZ, ...sts.flatMap((z) => [z - GRID.streetRoad, z + GRID.streetRoad]), e.maxZ];
      for (let i = 0; i < cuts.length; i += 2) {
        for (const s of [-1, 1]) {
          const a = x + s * GRID.avenueRoad;
          const b = x + s * GRID.avenueWalk;
          walks.push({ minX: Math.min(a, b), maxX: Math.max(a, b), minZ: cuts[i], maxZ: cuts[i + 1] });
        }
      }
    }
    for (const z of sts) {
      const cuts = [e.minX, ...avs.flatMap((x) => [x - GRID.avenueRoad, x + GRID.avenueRoad]), e.maxX];
      for (let i = 0; i < cuts.length; i += 2) roads.push({ minX: cuts[i], maxX: cuts[i + 1], minZ: z - GRID.streetRoad, maxZ: z + GRID.streetRoad, kind: 'street' });
      const wcuts = [e.minX, ...avs.flatMap((x) => [x - GRID.avenueWalk, x + GRID.avenueWalk]), e.maxX];
      for (let i = 0; i < wcuts.length; i += 2) {
        for (const s of [-1, 1]) {
          const a = z + s * GRID.streetRoad;
          const b = z + s * GRID.streetWalk;
          walks.push({ minX: wcuts[i], maxX: wcuts[i + 1], minZ: Math.min(a, b), maxZ: Math.max(a, b) });
        }
      }
    }
    // Keep only the parts inside this rectangle and outside the hand-built core.
    const out = { roads: [], walks: [] };
    for (const [list, dst] of [[roads, out.roads], [walks, out.walks]]) {
      for (const r of list) {
        for (const piece of subtract(r, this.core)) {
          const c = clip(piece);
          if (c) dst.push({ ...c, kind: r.kind });
        }
      }
    }
    return out;
  }

  /** All blocks (land between two avenues and two streets) touching a rectangle. */
  blocksIn(rect) {
    const avs = this.avenues();
    const sts = this.streets();
    const out = [];
    for (let i = 0; i < avs.length - 1; i++) {
      for (let j = 0; j < sts.length - 1; j++) {
        const b = {
          i: Math.round(avs[i] / GRID.avenueSpacing),
          j: Math.round((sts[j] - GRID.streetOffset) / GRID.streetSpacing),
          minX: avs[i] + GRID.avenueWalk,
          maxX: avs[i + 1] - GRID.avenueWalk,
          minZ: sts[j] + GRID.streetWalk,
          maxZ: sts[j + 1] - GRID.streetWalk,
        };
        if (overlaps(b, rect)) out.push(b);
      }
    }
    return out;
  }

  /**
   * The building plots of one block: buildings along all four frontages.
   * Each plot: { id, x, z, w (along its frontage), d (depth), rot, kind, model?, height, style }
   *   rot: which way the front faces (0 = +z, π = −z, π/2 = +x, −π/2 = −x)
   *   kind 'kit' uses a Downtown City MegaKit model; 'box' a procedural building.
   */
  plotsOfBlock(block, kitModels) {
    const rng = new SeededRandom(hashString(`${this.seed}:block:${block.i}:${block.j}`));
    const plots = [];
    const depth = 16;
    // Frontages: south side faces the street at +z (front +z), north side faces −z, east/west face the avenues.
    const fronts = [
      { axis: 'x', from: block.minX, to: block.maxX, line: block.maxZ, rot: 0, inward: -1 },
      { axis: 'x', from: block.minX, to: block.maxX, line: block.minZ, rot: Math.PI, inward: 1 },
      { axis: 'z', from: block.minZ + depth, to: block.maxZ - depth, line: block.minX, rot: -Math.PI / 2, inward: 1 },
      { axis: 'z', from: block.minZ + depth, to: block.maxZ - depth, line: block.maxX, rot: Math.PI / 2, inward: -1 },
    ];
    let n = 0;
    const district = this.districtAt((block.minX + block.maxX) / 2, (block.minZ + block.maxZ) / 2);
    for (const f of fronts) {
      let at = f.from;
      while (at < f.to - 5) {
        const room = f.to - at;
        let plot = null;
        // A Downtown-kit building if one fits (and 60 % of the time), else a procedural one.
        const fits = kitModels.filter((m) => m.width + 0.4 <= room);
        if (fits.length && rng.chance(0.6)) {
          const m = rng.pick(fits);
          const w = m.width + 0.4;
          plot = { kind: 'kit', model: m.name, w, d: m.depth, height: m.height };
        } else {
          const w = Math.min(room, rng.range(8, 13));
          if (w < 5) break;
          plot = { kind: 'box', w, d: depth, height: district.id === 'financial' || district.id === 'downtown' ? rng.range(30, 70) : rng.range(12, 32), style: rng.pick(['brick', 'brick', 'stone', 'modern']) };
        }
        const mid = at + plot.w / 2;
        const off = f.inward * (plot.d / 2);
        plot.x = f.axis === 'x' ? mid : f.line + off;
        plot.z = f.axis === 'x' ? f.line + off : mid;
        // The point on the building line where the front is (for kit models, whose origin is at the front).
        plot.fx = f.axis === 'x' ? mid : f.line;
        plot.fz = f.axis === 'x' ? f.line : mid;
        plot.rot = f.rot;
        plot.axis = f.axis;
        plot.id = `block:${block.i}:${block.j}/bldg:${n++}`;
        at += plot.w;
        const r = plotRect(plot);
        if (!overlaps(r, this.core)) plots.push(plot);
      }
    }
    return plots;
  }
}

/** The footprint rectangle of a plot. */
export function plotRect(p) {
  const hw = p.axis === 'x' ? p.w / 2 : p.d / 2;
  const hd = p.axis === 'x' ? p.d / 2 : p.w / 2;
  return { minX: p.x - hw, maxX: p.x + hw, minZ: p.z - hd, maxZ: p.z + hd };
}

/** Rectangle a minus rectangle b → up to 4 rectangles. */
export function subtract(a, b) {
  if (!b || !overlaps(a, b)) return [a];
  const out = [];
  if (a.minZ < b.minZ) out.push({ ...a, maxZ: b.minZ });
  if (a.maxZ > b.maxZ) out.push({ ...a, minZ: b.maxZ });
  const zMin = Math.max(a.minZ, b.minZ);
  const zMax = Math.min(a.maxZ, b.maxZ);
  if (a.minX < b.minX) out.push({ ...a, minZ: zMin, maxZ: zMax, maxX: b.minX });
  if (a.maxX > b.maxX) out.push({ ...a, minZ: zMin, maxZ: zMax, minX: b.maxX });
  return out.filter((r) => r.minX < r.maxX && r.minZ < r.maxZ);
}

export function chunkKey(cx, cz) {
  return `${cx}:${cz}`;
}

export function chunkRect(cx, cz) {
  const s = GRID.chunkSize;
  return { minX: cx * s, maxX: cx * s + s, minZ: cz * s, maxZ: cz * s + s };
}
