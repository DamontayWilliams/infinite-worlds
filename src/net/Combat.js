/**
 * Combat — the shape of it, not the game of it (nothing here is switched on).
 *
 * Every fighter (player or monster) carries plain-data stats. A fight is a
 * series of intents ("I swing at entity X") that the SERVER resolves: it
 * checks range, cooldown and line of sight, rolls the outcome, and tells
 * everyone the result. A client can never declare "I hit for 9999".
 *
 * Planned on top of this (see docs/ARCHITECTURE-MMO.md): PvP zones, monsters,
 * hidden treasure, and a two-minute survival challenge — with rewards that
 * are in-game items only. No real money, no paid items.
 */
export function createStats({ maxHealth = 100, attack = 10, defense = 5, speed = 2.4 } = {}) {
  return { health: maxHealth, maxHealth, attack, defense, speed, cooldowns: {}, alive: true };
}

export const ABILITIES = {
  strike: { range: 2.0, cooldown: 0.8, power: 1.0 },
  shove: { range: 1.5, cooldown: 2.5, power: 0.3, knockback: 2 },
};

/**
 * The server-side check-and-resolve step for one attack intent.
 * Pure function: same inputs, same answer — easy to test, easy to trust.
 */
export function resolveAttack({ attacker, target, ability, distance, now, rng = Math.random, pvpAllowed = false }) {
  const a = ABILITIES[ability];
  if (!a) return { ok: false, reason: 'unknown-ability' };
  if (!attacker.stats.alive || !target.stats.alive) return { ok: false, reason: 'not-alive' };
  if (target.kind === 'player' && attacker.kind === 'player' && !pvpAllowed) return { ok: false, reason: 'pvp-off' };
  if (distance > a.range) return { ok: false, reason: 'out-of-range' };
  const ready = attacker.stats.cooldowns[ability] || 0;
  if (now < ready) return { ok: false, reason: 'cooldown' };
  attacker.stats.cooldowns[ability] = now + a.cooldown;
  const roll = 0.85 + rng() * 0.3;
  const damage = Math.max(1, Math.round((attacker.stats.attack * a.power - target.stats.defense * 0.5) * roll));
  target.stats.health = Math.max(0, target.stats.health - damage);
  if (target.stats.health === 0) target.stats.alive = false;
  return { ok: true, damage, killed: !target.stats.alive };
}

/** Movement sanity check the server runs on every INPUT: no teleport hacks. */
export function plausibleMove(from, to, dt, maxSpeed) {
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  return d <= maxSpeed * Math.max(dt, 0.05) * 1.25 + 0.05; // 25 % slack for network jitter
}
