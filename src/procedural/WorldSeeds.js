import { SeededRandom } from './SeededRandom.js';

/**
 * Small helpers that turn a seed into consistent "identity" for a world:
 * a name, a colour palette and a musical note. Because they only depend on
 * the seed, a portal can show the name of the world behind it before that
 * world has been built.
 */

const ADJECTIVES = [
  'Amber', 'Hushed', 'Gilded', 'Drowsy', 'Velvet', 'Lantern', 'Honeyed', 'Quiet',
  'Dusky', 'Sleeping', 'Copper', 'Rosewater', 'Murmuring', 'Candlelit', 'Hollow', 'Wandering',
];
const NOUNS = [
  'Hollow', 'Garden', 'Grotto', 'Reverie', 'Cradle', 'Orchard', 'Vault', 'Shore',
  'Lantern Field', 'Archive', 'Meadow', 'Sanctum', 'Tide', 'Atrium', 'Spire', 'Nook',
];

export function worldNameFor(seed) {
  const rng = new SeededRandom(seed).fork('name');
  let adjective = rng.pick(ADJECTIVES);
  let noun = rng.pick(NOUNS);
  if (adjective === noun) noun = 'Echo';
  return `The ${adjective} ${noun}`;
}

/** Warm, painterly palettes. Each: sky, fog, ground, accent, glow (hex numbers). */
export const PALETTES = [
  { sky: 0x2a1b2e, fog: 0x3a2433, ground: 0x4a3038, accent: 0xd98c6a, glow: 0xffc98a }, // plum dusk
  { sky: 0x14202b, fog: 0x1f3140, ground: 0x2a3a44, accent: 0x7fb7c9, glow: 0xffe2b0 }, // blue hour
  { sky: 0x2b2116, fog: 0x3d2e1c, ground: 0x4b3a26, accent: 0xe0a85c, glow: 0xfff0c2 }, // honey
  { sky: 0x1d1a2c, fog: 0x2c2640, ground: 0x383050, accent: 0xb59ee0, glow: 0xffd6f0 }, // lavender
  { sky: 0x162420, fog: 0x213630, ground: 0x2c4238, accent: 0x9cc9a0, glow: 0xfff4c8 }, // moss
];

export function paletteFor(seed) {
  return new SeededRandom(seed).fork('palette').pick(PALETTES);
}

/** A note from a calm pentatonic scale (Hz), for each world's ambient drone. */
export function rootNoteFor(seed) {
  return new SeededRandom(seed).fork('note').pick([98, 110, 123.5, 146.8, 164.8]);
}
