import { getPlayerId, zoneId, stableId } from './ids.js';
import { MSG, packTransform, unpackTransform } from './protocol.js';
import { EntityRegistry } from './EntityRegistry.js';
import { LocalAdapter } from './NetworkAdapter.js';
import { Interactions } from './Interactions.js';
import { WorldState } from './WorldState.js';
import { NpcManager } from './NpcManager.js';
import { RemoteAvatars } from './RemoteAvatars.js';
import { createStats } from './Combat.js';

/**
 * NetSession — the MMO foundation, wired into the game.
 *
 * What it does today (offline, single player):
 *   • gives you a persistent player ID and an avatar description
 *   • registers you, every NPC and every interactable thing as entities,
 *     each world being a "zone" ("nyc:1")
 *   • sends your movement as INTENTS 10× a second to the (local) server,
 *     which checks them and replies — exactly the flow a real server uses
 *   • routes portal use (e.g. the hidden mug) through INTERACT, and records
 *     discoveries in your persistent WorldState
 *   • draws other players from snapshots (try ?bots=3 in the address bar)
 *
 * What it does NOT do yet: talk to a real server. That's one new adapter.
 */
export class NetSession {
  constructor(app, { bots = 0 } = {}) {
    this.app = app;
    this.playerId = getPlayerId();
    this.avatar = { kind: 'procedural', color: '#2c3a52', name: 'Traveller' };
    this.registry = new EntityRegistry();
    this.interactions = new Interactions();
    this.state = new WorldState(this.playerId);
    this.npcs = new NpcManager(this.registry);
    this.adapter = new LocalAdapter({ bots, interactions: this.interactions });
    this.remote = new RemoteAvatars(app.scene);
    this.zone = null;
    this.seq = 0;
    this.sendTimer = 0;
    this.npcTimer = 0;
    this.corrections = 0;
    this.stats = createStats(); // health etc. — unused until combat exists

    const a = this.adapter;
    a.on(MSG.WELCOME, () => (this.connected = true));
    a.on(MSG.SPAWN, ({ entity }) => {
      this.registry.add(entity);
      this.remote.spawn(entity);
    });
    a.on(MSG.DESPAWN, ({ id }) => {
      this.registry.remove(id);
      this.remote.despawn(id);
    });
    a.on(MSG.SNAPSHOT, (snap) => {
      if (snap.zone !== this.zone) return;
      this.remote.snapshot(snap.entities);
      for (const e of snap.entities) this.registry.update(e.id, unpackTransform(e.p));
    });
    a.on(MSG.RESULT, (r) => {
      if (r.correct) {
        // The server said no: put the player back where it says they are.
        const c = unpackTransform(r.correct);
        this.app.player.rig.position.set(c.x, c.y, c.z);
        this.corrections++;
      }
    });
    a.on(MSG.EVENT, (ev) => {
      if (ev.kind === 'discovery') this.state.discover(ev.data.key); // quietly: secrets stay secret
    });
  }

  async start() {
    await this.adapter.connect();
    this.adapter.send(MSG.HELLO, { protocol: 1, playerId: this.playerId, avatar: this.avatar });
    this.app.worlds.onChange(({ world }) => world && this.#enterZone(world));
  }

  #enterZone(world) {
    const zone = zoneId(this.app.worlds.currentDescriptor);
    if (this.zone) {
      this.adapter.send(MSG.LEAVE_ZONE, { zone: this.zone });
      this.registry.clearZone(this.zone);
      this.remote.clear();
    }
    this.zone = zone;
    this.state.visit(zone);
    const p = this.app.player.rig.position;
    this.registry.add({ id: this.playerId, kind: 'player', zone, x: p.x, y: p.y, z: p.z, owner: this.playerId, state: { avatar: this.avatar } });
    this.npcs.registerWorld(world, zone);
    // Every portal is an interactable entity; the hidden ones are discoveries.
    world.portals.forEach((portal, i) => {
      portal.netId = stableId(zone, portal.netName || (portal.label ? `portal:${portal.label}` : `portal:${i}`));
      const hidden = !portal.label;
      this.interactions.register(portal.netId, { verb: 'use', range: 40, discovery: hidden ? portal.netId : null }); // 40 m = the VR pointer's reach
      this.registry.add({ id: portal.netId, kind: 'object', zone, x: 0, y: 0, z: 0, state: { portal: true } });
    });
    this.adapter.send(MSG.JOIN_ZONE, { zone, spawn: { x: p.x, y: p.y, z: p.z } });
    this.#sendInput(true); // a world change is a legitimate jump
  }

  /** Ask the server to use something (today: a portal). */
  interact(portal) {
    if (!portal.netId) return;
    const head = this.app.player.getHeadPosition();
    const at = portal.getWorldPosition();
    this.adapter.send(MSG.INTERACT, { seq: ++this.seq, target: portal.netId, verb: 'use', distance: Math.hypot(head.x - at.x, head.z - at.z) });
  }

  #sendInput(teleport = false) {
    const p = this.app.player.rig.position;
    this.adapter.send(MSG.INPUT, { seq: ++this.seq, t: this.adapter.time, pos: packTransform(p, this.app.player.yaw), teleport });
    this.registry.update(this.playerId, { x: p.x, y: p.y, z: p.z, yaw: this.app.player.yaw });
  }

  update(dt) {
    this.adapter.update(dt);
    this.remote.update(dt);
    if (!this.zone) return;
    this.sendTimer -= dt;
    if (this.sendTimer <= 0) {
      this.sendTimer = 0.1;
      // Teleports, transitions and VR teleport blinks are legitimate jumps.
      this.#sendInput(this.app.transitions.busy || this.app.player.justTeleported);
      this.app.player.justTeleported = false;
    }
    this.npcTimer -= dt;
    if (this.npcTimer <= 0) {
      this.npcTimer = 0.25;
      this.npcs.sync();
    }
  }
}
