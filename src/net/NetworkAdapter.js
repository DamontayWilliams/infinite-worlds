import { MSG, packTransform, unpackTransform } from './protocol.js';
import { plausibleMove } from './Combat.js';
import { stableId } from './ids.js';

/**
 * NetworkAdapter — the one door between the game and "the server".
 *
 * The game only ever calls send(type, data) and listens with on(type, fn).
 * Swap the adapter and nothing else changes:
 *   • LocalAdapter (below)  — offline: a pretend server inside your browser.
 *   • a WebSocket adapter   — later: the same messages to a real server.
 */
export class NetworkAdapter {
  constructor() {
    this.handlers = new Map();
    this.connected = false;
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type).delete(fn);
  }

  /** Deliver an incoming message to whoever is listening. */
  receive(type, data) {
    for (const fn of this.handlers.get(type) || []) fn(data);
  }

  async connect() {
    this.connected = true;
  }

  send(/* type, data */) {
    throw new Error('send() not implemented');
  }

  update(/* dt */) {}
}

/**
 * LocalAdapter — plays the server's part, in-process, with the real rules:
 * it checks every movement intent for speed, decides every interaction, and
 * answers with snapshots and results, exactly like a server would. It can
 * also add "bots": pretend remote players walking about, so the code that
 * draws other people gets exercised long before there's a real server.
 */
export class LocalAdapter extends NetworkAdapter {
  constructor({ maxSpeed = 15, bots = 0, interactions = null } = {}) {
    super();
    this.maxSpeed = maxSpeed; // m/s: running is 4.8, the desktop mouse-wheel glide up to ~13
    this.interactions = interactions; // the interaction rule book (see Interactions.js)
    this.players = new Map(); // id → { zone, x, y, z, yaw, t }
    this.botCount = bots;
    this.bots = [];
    this.time = 0;
    this.snapTimer = 0;
  }

  send(type, data) {
    // Messages "arrive" on the next tick, like a (very fast) network would.
    queueMicrotask(() => this.#handle(type, data));
  }

  #handle(type, data) {
    switch (type) {
      case MSG.HELLO:
        this.players.set(data.playerId, { id: data.playerId, zone: null, x: 0, y: 0, z: 0, yaw: 0, t: this.time, avatar: data.avatar });
        this.me = data.playerId;
        this.receive(MSG.WELCOME, { playerId: data.playerId, serverTime: this.time });
        break;
      case MSG.JOIN_ZONE: {
        const p = this.players.get(this.me);
        if (!p) return;
        p.zone = data.zone;
        Object.assign(p, data.spawn || {});
        this.#spawnBots(data.zone, data.spawn);
        break;
      }
      case MSG.INPUT: {
        // Authority: accept the client's position only if it could really
        // have got there since the last one. Otherwise, snap it back.
        const p = this.players.get(this.me);
        if (!p) return;
        const to = unpackTransform(data.pos);
        const dt = Math.max(0.001, this.time - p.t);
        if (data.teleport || plausibleMove(p, to, dt, this.maxSpeed)) {
          Object.assign(p, { x: to.x, y: to.y, z: to.z, yaw: to.yaw, t: this.time });
          this.receive(MSG.RESULT, { seq: data.seq, ok: true });
        } else {
          p.t = this.time;
          this.receive(MSG.RESULT, { seq: data.seq, ok: false, reason: 'too-fast', correct: packTransform(p, p.yaw) });
        }
        break;
      }
      case MSG.INTERACT: {
        const verdict = this.interactions ? this.interactions.resolve(this.me, data) : { ok: true };
        this.receive(MSG.RESULT, { seq: data.seq, ...verdict });
        if (verdict.ok && verdict.event) this.receive(MSG.EVENT, verdict.event);
        break;
      }
      case MSG.ATTACK:
        this.receive(MSG.RESULT, { seq: data.seq, ok: false, reason: 'combat-disabled' });
        break;
      default:
        break;
    }
  }

  #spawnBots(zone, spawn) {
    for (const b of this.bots) this.receive(MSG.DESPAWN, { id: b.id });
    this.bots = [];
    for (let i = 0; i < this.botCount; i++) {
      const bot = { id: stableId(zone, `bot-${i}`), kind: 'player', zone, x: (spawn?.x || 0) + 2 + i, y: 0, z: (spawn?.z || 0) - 3 - i * 2, yaw: 0, phase: i * 1.7, avatar: { kind: 'procedural', color: ['#c23b3b', '#2a6aa0', '#3a8a4a', '#8a4ab0'][i % 4], name: `Bot ${i + 1}` } };
      bot.home = { x: bot.x, z: bot.z };
      this.bots.push(bot);
      this.receive(MSG.SPAWN, { entity: { ...bot } });
    }
  }

  update(dt) {
    this.time += dt;
    // Bots stroll in slow circles near where you joined.
    for (const b of this.bots) {
      b.phase += dt * 0.25;
      const nx = b.home.x + Math.cos(b.phase) * 2.5;
      const nz = b.home.z + Math.sin(b.phase) * 2.5;
      b.yaw = Math.atan2(nx - b.x, nz - b.z);
      b.x = nx;
      b.z = nz;
    }
    // ~10 snapshots a second, like a real game server's "tick rate".
    this.snapTimer -= dt;
    if (this.snapTimer <= 0 && this.bots.length) {
      this.snapTimer = 0.1;
      const zone = this.bots[0].zone;
      this.receive(MSG.SNAPSHOT, { zone, t: this.time, entities: this.bots.map((b) => ({ id: b.id, p: packTransform(b, b.yaw) })) });
    }
  }
}
