/**
 * SeededRandom — a tiny, deterministic random number generator.
 *
 * Why not Math.random()? Because Math.random() gives different numbers every
 * time. With a *seed*, the same seed always produces the same sequence, so a
 * world generated from seed 1234 looks identical every time you visit it.
 * That is what lets us "unload" a world to save memory and rebuild it later
 * exactly as it was — we only have to remember its seed, not its contents.
 *
 * The algorithm is "mulberry32": fast, small, and good enough for visuals.
 */
export class SeededRandom {
  constructor(seed = 1) {
    this.seed = seed >>> 0;
    this.state = this.seed;
  }

  /** Float in [0, 1). */
  next() {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Float in [min, max). */
  range(min, max) {
    return min + (max - min) * this.next();
  }

  /** Integer in [min, max] (inclusive). */
  int(min, max) {
    return Math.floor(this.range(min, max + 1));
  }

  /** Random element of an array. */
  pick(array) {
    return array[Math.floor(this.next() * array.length)];
  }

  /** True with the given probability. */
  chance(probability = 0.5) {
    return this.next() < probability;
  }

  /** A shuffled copy of an array (Fisher–Yates), same order for the same seed. */
  shuffle(array) {
    const out = array.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** A new independent generator derived from this one plus a label. */
  fork(label = '') {
    return new SeededRandom(deriveSeed(this.seed, label));
  }
}

/** Turn any string into a 32-bit seed (FNV-1a hash). */
export function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Child seeds: the world inside object "mug-3" of world 1234 always gets the
 * same seed, so nested worlds are stable no matter how you reached them.
 */
export function deriveSeed(parentSeed, label) {
  return hashString(`${parentSeed >>> 0}:${label}`);
}
