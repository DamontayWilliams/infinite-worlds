/**
 * Interactions — the rule book for "using" things in the world.
 *
 * Each interactable thing has a stable ID (see ids.js) and a rule:
 *   register(id, { verb, range, once, reward, discovery })
 * When you click / trigger something, the client sends an INTERACT intent;
 * the server (today: LocalAdapter) looks the rule up, checks it, and replies
 * with the result — e.g. "ok, and you discovered the hidden mug".
 */
export class Interactions {
  constructor() {
    this.rules = new Map();
    this.done = new Map(); // `${player}|${id}` → true, for once-only things
  }

  register(id, rule) {
    this.rules.set(id, { verb: 'use', range: 3, once: false, ...rule });
  }

  /** Server side: decide whether `player` may do this, and what happens. */
  resolve(player, { target, verb, distance = 0 }) {
    const rule = this.rules.get(target);
    if (!rule) return { ok: true }; // unknown things are harmless to use (portals, decor)
    if (rule.verb !== verb) return { ok: false, reason: 'wrong-verb' };
    if (distance > rule.range) return { ok: false, reason: 'too-far' };
    const key = `${player}|${target}`;
    if (rule.once && this.done.get(key)) return { ok: false, reason: 'already-done' };
    this.done.set(key, true);
    const event = rule.discovery ? { kind: 'discovery', data: { key: rule.discovery, target } } : null;
    return { ok: true, reward: rule.reward || null, event };
  }
}
