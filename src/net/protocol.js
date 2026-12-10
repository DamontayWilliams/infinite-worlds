/**
 * The network "language" — every message a client and a server would send.
 *
 * SERVER-AUTHORITATIVE DESIGN (the rule that keeps an MMO fair):
 *   • Clients never say "I am at x" or "I picked up the coin". They send
 *     INTENTS: "I pressed forward", "I'd like to use this".
 *   • The server checks each intent (is it possible? is it allowed? is it
 *     too fast?), updates the one true world state, and sends everyone a
 *     SNAPSHOT of what actually happened.
 *   • Clients show their own movement immediately ("prediction") and quietly
 *     correct themselves if the server disagrees ("reconciliation").
 *
 * Today there is no server: LocalAdapter (NetworkAdapter.js) plays its part
 * inside your browser, running the same checks, so the game is already
 * written the way it will need to be.
 */
export const PROTOCOL_VERSION = 1;

export const MSG = {
  // client → server
  HELLO: 'hello', // { protocol, playerId, avatar }
  JOIN_ZONE: 'join', // { zone, spawn }
  LEAVE_ZONE: 'leave', // { zone }
  INPUT: 'input', // { seq, t, pos, yaw, move } — movement intent (+ where the client thinks it is)
  INTERACT: 'interact', // { seq, target, verb } — "use this", "pick that up"
  ATTACK: 'attack', // { seq, target, ability } — reserved for combat (not enabled yet)
  // server → client
  WELCOME: 'welcome', // { playerId, serverTime }
  SNAPSHOT: 'snap', // { zone, t, ack, entities: [packed entity] }
  SPAWN: 'spawn', // { entity }
  DESPAWN: 'despawn', // { id }
  RESULT: 'result', // { seq, ok, reason, changes } — the verdict on an intent
  EVENT: 'event', // { kind, data } — world events (a door opened, a secret found…)
};

/**
 * Positions are sent as whole centimetres and yaw as 1/100 radian: smaller
 * messages, and every machine rounds the same way.
 */
export function packTransform(pos, yaw) {
  return [Math.round(pos.x * 100), Math.round(pos.y * 100), Math.round(pos.z * 100), Math.round(yaw * 100)];
}

export function unpackTransform(p) {
  return { x: p[0] / 100, y: p[1] / 100, z: p[2] / 100, yaw: p[3] / 100 };
}

export function encode(type, data) {
  return JSON.stringify({ v: PROTOCOL_VERSION, type, ...data });
}

export function decode(text) {
  const msg = JSON.parse(text);
  if (msg.v !== PROTOCOL_VERSION) throw new Error(`protocol mismatch: ${msg.v}`);
  return msg;
}
