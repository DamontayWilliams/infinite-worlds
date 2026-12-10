/**
 * Identity: every thing that could ever be shared between players needs a
 * stable, unique name ("ID").
 *
 *   player  — you. Created once per browser and remembered (localStorage), so
 *             you're the same player next time. A real server would hand this
 *             out after you sign in; this is the offline stand-in.
 *   entity  — anything in a world: a player's avatar, an NPC, a door, a mug.
 *   zone    — one world instance, from its descriptor: e.g. "nyc:1".
 */
const PLAYER_KEY = 'infinite-worlds:player-id';

export function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  // Fallback for very old browsers: random hex in the UUID v4 shape.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Your player ID: made once, then remembered on this device. */
export function getPlayerId() {
  try {
    let id = localStorage.getItem(PLAYER_KEY);
    if (!id) {
      id = uuid();
      localStorage.setItem(PLAYER_KEY, id);
    }
    return id;
  } catch {
    return uuid(); // storage blocked (private mode): a fresh ID per visit
  }
}

let counter = 0;
/** A new ID for something created at runtime: "npc-3f2a…". */
export function newEntityId(kind = 'ent') {
  counter = (counter + 1) % 1e6;
  return `${kind}-${uuid().slice(0, 8)}${counter.toString(36)}`;
}

/**
 * IDs for things the world generates from its seed (NPCs, doors, the mug).
 * Same seed + same label = same ID on every computer, with no server needed
 * to agree on it. That's what makes deterministic worlds MMO-friendly.
 */
export function stableId(zone, label) {
  return `${zone}/${label}`;
}

/** The zone a world descriptor belongs to: "nyc:1", "coffee:123456". */
export function zoneId(descriptor) {
  return descriptor ? `${descriptor.type}:${descriptor.seed >>> 0}` : 'nowhere';
}
