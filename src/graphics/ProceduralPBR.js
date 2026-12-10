import * as THREE from 'three';

/**
 * Procedural PBR texture sets — realistic surfaces generated in code.
 *
 * "PBR" (physically based rendering) materials describe a surface with
 * several images ("maps") instead of one:
 *
 *   map (albedo)    the surface's own colour, with no lighting baked in
 *   normalMap       tiny bumps and grooves; the light reacts as if the surface
 *                   had real relief, without any extra triangles
 *   roughnessMap    shiny (dark) vs matte (bright) per pixel — wet puddles on
 *                   asphalt and glass windows are shiny, bricks are matte
 *   aoMap           "ambient occlusion": darkening in cracks and corners
 *
 * Each set below is painted onto canvases from a height field (bright = raised),
 * and the normal map is computed from that height field. Results are cached and
 * every map tiles seamlessly.
 *
 * Photo-scanned CC0 texture sets (ambientCG, Poly Haven) can replace these in
 * a later step; ASSETS.md lists which ones and where they would go.
 */
const cache = new Map();

export function clearPBRCache() {
  for (const set of cache.values()) for (const t of Object.values(set)) t?.dispose?.();
  cache.clear();
}

function cached(key, make) {
  if (!cache.has(key)) {
    const set = make();
    for (const t of Object.values(set)) if (t?.isTexture) t.userData.cached = true;
    cache.set(key, set);
  }
  return cache.get(key);
}

// ------------------------------------------------------------ helpers

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Smooth tileable value noise in [0,1], sampled on a size×size grid. */
function noiseField(size, cells, seed) {
  const r = rng(seed);
  const grid = new Float32Array(cells * cells).map(() => r());
  const out = new Float32Array(size * size);
  const at = (x, y) => grid[((y % cells) + cells) % cells * cells + (((x % cells) + cells) % cells)];
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cells;
    const y0 = Math.floor(gy);
    const fy = gy - y0;
    const sy = fy * fy * (3 - 2 * fy);
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells;
      const x0 = Math.floor(gx);
      const fx = gx - x0;
      const sx = fx * fx * (3 - 2 * fx);
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      out[y * size + x] = a + (b - a) * sy;
    }
  }
  return out;
}

/** Several octaves of noise added together: fine detail on top of broad shapes. */
function fbm(size, seed, octaves = [[4, 0.5], [16, 0.3], [64, 0.2]]) {
  const out = new Float32Array(size * size);
  octaves.forEach(([cells, weight], i) => {
    const n = noiseField(size, cells, seed + i * 101);
    for (let k = 0; k < out.length; k++) out[k] += n[k] * weight;
  });
  return out;
}

function makeTexture(size, fill, { color = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  fill(img.data);
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Turn a height field into a tangent-space normal map (Sobel slopes). */
function normalFromHeight(height, size, strength) {
  return makeTexture(
    size,
    (d) => {
      const h = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = (h(x + 1, y - 1) + 2 * h(x + 1, y) + h(x + 1, y + 1) - h(x - 1, y - 1) - 2 * h(x - 1, y) - h(x - 1, y + 1)) * strength;
          const dy = (h(x - 1, y + 1) + 2 * h(x, y + 1) + h(x + 1, y + 1) - h(x - 1, y - 1) - 2 * h(x, y - 1) - h(x + 1, y - 1)) * strength;
          const len = Math.hypot(dx, dy, 1);
          const i = (y * size + x) * 4;
          d[i] = (-dx / len * 0.5 + 0.5) * 255;
          d[i + 1] = (dy / len * 0.5 + 0.5) * 255;
          d[i + 2] = (1 / len * 0.5 + 0.5) * 255;
          d[i + 3] = 255;
        }
      }
    },
    { color: false }
  );
}

function grayTexture(values, size, map = (v) => v) {
  return makeTexture(
    size,
    (d) => {
      for (let k = 0; k < values.length; k++) {
        const v = Math.max(0, Math.min(255, map(values[k]) * 255));
        d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = v;
        d[k * 4 + 3] = 255;
      }
    },
    { color: false }
  );
}

function colorTexture(size, colorAt) {
  return makeTexture(size, (d) => {
    const c = [0, 0, 0];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        colorAt(x, y, c);
        const i = (y * size + x) * 4;
        d[i] = c[0];
        d[i + 1] = c[1];
        d[i + 2] = c[2];
        d[i + 3] = 255;
      }
    }
  });
}

// ------------------------------------------------------------ surfaces

/**
 * Wet night asphalt: coarse grain, a few cracks, and shiny puddles that
 * mirror the streetlights. Tile = 4 m.
 */
export function asphaltPBR() {
  return cached('asphalt', () => {
    const S = 512;
    const grain = fbm(S, 11, [[8, 0.35], [64, 0.35], [256, 0.3]]);
    const wet = fbm(S, 23, [[3, 0.6], [9, 0.4]]);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    for (let k = 0; k < S * S; k++) {
      const puddle = THREE.MathUtils.smoothstep(wet[k], 0.6, 0.72); // 0 dry .. 1 puddle
      height[k] = grain[k] * (1 - puddle * 0.9);
      rough[k] = 0.7 - puddle * 0.5 - grain[k] * 0.1; // the whole street is damp; puddles are glossy
    }
    const map = colorTexture(S, (x, y, c) => {
      const k = y * S + x;
      const puddle = THREE.MathUtils.smoothstep(wet[k], 0.6, 0.72);
      const v = 30 + grain[k] * 24 - puddle * 18; // water darkens the asphalt
      c[0] = v;
      c[1] = v;
      c[2] = v + 3;
    });
    return { map, normalMap: normalFromHeight(height, S, 2.2), roughnessMap: grayTexture(rough, S) };
  });
}

/** Concrete sidewalk slabs (1.5 m) with joints, grit and a few stains. Tile = 3 m. */
export function concretePBR() {
  return cached('concrete', () => {
    const S = 512;
    const grit = fbm(S, 31, [[6, 0.4], [48, 0.3], [192, 0.3]]);
    const stain = fbm(S, 37, [[4, 1]]);
    const height = new Float32Array(S * S);
    const ao = new Float32Array(S * S);
    const slab = S / 2;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const k = y * S + x;
        const jx = Math.min(x % slab, slab - (x % slab));
        const jy = Math.min(y % slab, slab - (y % slab));
        const joint = Math.min(jx, jy) < 3 ? 1 : 0;
        height[k] = grit[k] * 0.4 + (joint ? -0.6 : 0.4);
        ao[k] = joint ? 0.55 : 1;
      }
    }
    const map = colorTexture(S, (x, y, c) => {
      const k = y * S + x;
      const v = (128 + grit[k] * 40 - Math.max(0, stain[k] - 0.55) * 120) * ao[k];
      c[0] = v + 4;
      c[1] = v + 2;
      c[2] = v;
    });
    const rough = new Float32Array(S * S).map((_, k) => 0.88 - Math.max(0, stain[k] - 0.6) * 0.8);
    return { map, normalMap: normalFromHeight(height, S, 1.6), roughnessMap: grayTexture(rough, S), aoMap: grayTexture(ao, S) };
  });
}

/** Red brick with recessed mortar. Tile = 2 m wide. */
export function brickPBR(tone = 'red') {
  return cached('brick:' + tone, () => {
    const S = 512;
    const r = rng(tone.length * 7 + 3);
    const grit = fbm(S, 41, [[32, 0.5], [128, 0.5]]);
    const bw = 64;
    const bh = 24;
    const height = new Float32Array(S * S);
    const tint = new Float32Array(S * S * 3);
    const base = tone === 'red' ? [118, 52, 38] : tone === 'brown' ? [96, 62, 46] : [150, 128, 104];
    const brickColors = new Map();
    for (let y = 0; y < S; y++) {
      const row = Math.floor(y / bh);
      const offset = row % 2 ? bw / 2 : 0;
      for (let x = 0; x < S; x++) {
        const k = y * S + x;
        const col = Math.floor((x + offset) / bw);
        const inX = (x + offset) % bw;
        const inY = y % bh;
        const mortar = inX < 3 || inY < 3;
        height[k] = mortar ? 0 : 0.7 + grit[k] * 0.3;
        const id = row * 100 + (col % (S / bw));
        if (!brickColors.has(id)) brickColors.set(id, 0.78 + r() * 0.4);
        const f = brickColors.get(id);
        if (mortar) {
          tint[k * 3] = 150;
          tint[k * 3 + 1] = 140;
          tint[k * 3 + 2] = 128;
        } else {
          tint[k * 3] = base[0] * f + grit[k] * 20;
          tint[k * 3 + 1] = base[1] * f + grit[k] * 14;
          tint[k * 3 + 2] = base[2] * f + grit[k] * 10;
        }
      }
    }
    const map = colorTexture(S, (x, y, c) => {
      const k = (y * S + x) * 3;
      c[0] = tint[k];
      c[1] = tint[k + 1];
      c[2] = tint[k + 2];
    });
    const rough = new Float32Array(S * S).map((_, k) => (height[k] === 0 ? 0.95 : 0.78 + grit[k] * 0.12));
    const ao = new Float32Array(S * S).map((_, k) => (height[k] === 0 ? 0.6 : 1));
    return { map, normalMap: normalFromHeight(height, S, 3), roughnessMap: grayTexture(rough, S), aoMap: grayTexture(ao, S) };
  });
}

/** Varnished wooden floorboards. Tile = 4 m. */
export function woodFloorPBR() {
  return cached('woodfloor', () => {
    const S = 512;
    const r = rng(77);
    const grainN = fbm(S, 53, [[2, 0.3], [6, 0.3], [40, 0.4]]);
    const plank = 64;
    const height = new Float32Array(S * S);
    const tone = [];
    for (let i = 0; i < S / plank; i++) tone.push([0.8 + r() * 0.35, Math.floor(r() * S)]);
    const map = colorTexture(S, (x, y, c) => {
      const row = Math.floor(y / plank);
      const [f, seam] = tone[row];
      const k = y * S + x;
      // stretched noise along the board makes wood grain
      const g = grainN[(y % S) * S + ((x * 1 + row * 37) % S)];
      const stripes = 0.5 + 0.5 * Math.sin((y * 0.35 + g * 18) * 0.9);
      const edge = y % plank < 2 || Math.abs(x - seam) < 2;
      height[k] = edge ? 0 : 0.6 + stripes * 0.1;
      const v = edge ? 0.45 : f * (0.9 + stripes * 0.06 + g * 0.1);
      c[0] = 120 * v;
      c[1] = 72 * v;
      c[2] = 42 * v;
    });
    const rough = new Float32Array(S * S).map((_, k) => (height[k] === 0 ? 0.9 : 0.38 + grainN[k] * 0.25));
    return { map, normalMap: normalFromHeight(height, S, 0.8), roughnessMap: grayTexture(rough, S) };
  });
}

/** Painted plaster: almost flat, a faint trowel texture. */
export function plasterPBR(color = [217, 195, 162]) {
  return cached('plaster:' + color.join(','), () => {
    const S = 256;
    const n = fbm(S, 61, [[8, 0.6], [32, 0.4]]);
    const map = colorTexture(S, (x, y, c) => {
      const v = 0.92 + n[y * S + x] * 0.12;
      c[0] = color[0] * v;
      c[1] = color[1] * v;
      c[2] = color[2] * v;
    });
    return { map, normalMap: normalFromHeight(n, S, 0.18), roughnessMap: grayTexture(n, S, (v) => 0.85 + v * 0.1) };
  });
}

/**
 * Building facade: windows set back into the wall (so their frames catch the
 * light), shiny reflective glass, matte wall. Uses the same window layout as
 * textures.facadeTextures so the lit windows (emissive map) line up.
 */
export function facadePBR(style, layout) {
  return cached('facade:' + style, () => {
    const S = 512;
    const cell = S / 8;
    const grit = fbm(S, style.length * 13, [[16, 0.5], [128, 0.5]]);
    const height = new Float32Array(S * S);
    const rough = new Float32Array(S * S);
    for (let k = 0; k < S * S; k++) {
      height[k] = 0.75 + grit[k] * 0.1;
      rough[k] = 0.86 + grit[k] * 0.1;
    }
    if (style === 'brick') {
      for (let y = 0; y < S; y++) {
        if (y % 6 === 0) for (let x = 0; x < S; x++) height[y * S + x] -= 0.12; // brick courses
      }
    }
    // Windows: frame raised, glass recessed and glossy; a floor band between storeys.
    for (let row = 0; row < 8; row++) {
      for (let x = 0; x < S; x++) for (let y = row * cell + cell - 4; y < row * cell + cell; y++) height[y * S + x] = 0.6;
      for (let col = 0; col < 8; col++) {
        const x0 = Math.round(col * cell + (cell - cell * layout.w) / 2);
        const y0 = Math.round(row * cell + (cell - cell * layout.h) / 2 + cell * 0.05);
        const w = Math.round(cell * layout.w);
        const h = Math.round(cell * layout.h);
        for (let y = y0 - 3; y < y0 + h + 5; y++) {
          for (let x = x0 - 3; x < x0 + w + 3; x++) {
            const k = y * S + x;
            const inside = x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;
            height[k] = inside ? 0.05 : 0.95; // recessed glass, raised frame/sill
            rough[k] = inside ? 0.06 : 0.6;
          }
        }
      }
    }
    return { normalMap: normalFromHeight(height, S, 2.4), roughnessMap: grayTexture(rough, S) };
  });
}

/** Apply a texture set to a material, with shared repeat. */
export function applyPBR(material, set, repeatX = 1, repeatY = repeatX) {
  for (const key of ['map', 'normalMap', 'roughnessMap', 'aoMap']) {
    if (!set[key]) continue;
    const tex = set[key].clone();
    tex.repeat.set(repeatX, repeatY);
    tex.needsUpdate = true;
    material[key] = tex;
  }
  if (set.roughnessMap) material.roughness = 1;
  material.needsUpdate = true;
  return material;
}
