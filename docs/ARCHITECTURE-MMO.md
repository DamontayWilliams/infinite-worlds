# MMO architecture (foundations)

Infinite Worlds is single-player today, but its code is now organised the way an online game has to be. This page explains how it's set up, what already works, and what's still missing. Nothing here talks to a real server yet.

## The one big rule: the server decides

In an online game, players can't be trusted to report their own results. If the game simply believed "I'm now at the treasure" or "I hit for 9,999", cheating would be trivial. So:

1. **Clients send intents.** For example "I'm moving this way", "I'd like to use the mug" or "I swing at that monster".
2. **The server checks each intent.** Is it physically possible, allowed, and within range?
3. **The server updates the one true world state**, then sends everyone **snapshots** (where everything is) and **results** (yes or no, and what changed).
4. **Clients predict and correct.** Your own movement shows instantly, so it feels responsive, and the client quietly corrects itself if the server disagrees.

There is no server yet, so `LocalAdapter` plays the server's part inside your browser and applies these checks. For example, try `app.player.rig.position.x += 30` in the console. The local server sees an impossible jump and snaps you back.

## The pieces (`src/net/`)

| File | What it is |
|---|---|
| `ids.js` | The **player ID**, created once per browser and remembered. **Entity IDs** for things made at runtime. **Stable IDs** for things generated from a seed: `nyc:1/person-12` names the same NPC on every computer, with no negotiation. **Zone IDs**, one per world instance (`nyc:1`, `coffee:1397519120`). |
| `protocol.js` | Every message type: `HELLO`, `JOIN_ZONE`, `INPUT`, `INTERACT`, `ATTACK`, `SNAPSHOT`, `SPAWN`, `DESPAWN`, `RESULT`, `EVENT`. Positions are packed as whole centimetres. |
| `EntityRegistry.js` | The list of everything that exists, as plain data `{ id, kind, zone, x, y, z, yaw, state }`. 3D meshes are only *views* of entities. |
| `NetworkAdapter.js` | The single gateway to "the server". `LocalAdapter` is the offline stand-in, and it can also spawn **bots** (pretend remote players). A future `WebSocketAdapter` would send the same messages over the internet. |
| `RemoteAvatars.js` | Draws other players from snapshots. It renders them about 100 ms in the past and blends between snapshots (interpolation), so movement stays smooth even when packets arrive unevenly. |
| `NpcManager.js` | Gives every NPC an entity ID and keeps the registry up to date. |
| `Interactions.js` | The rule book for using things, e.g. `register(id, { verb, range, once, discovery })`. The server decides the outcome. |
| `Inventory.js` | Item stacks and slots, stored as plain JSON. **There is no currency and nothing can be bought.** Items come only from the world. |
| `WorldState.js` | Your persistent progress: discoveries (for example `nyc:1/cafe-lumen/the-mug` once you find the hidden portal), places visited, flags, and your inventory. It's saved in this browser for now. |
| `Combat.js` | Stats, abilities and a pure `resolveAttack()` function that the server would run, plus `plausibleMove()`, the anti-teleport check. **Not switched on.** |
| `NetSession.js` | Connects all of the above to the game: it sends movement intents 10 times a second, routes portal use through `INTERACT`, registers zones, NPCs and portals, and draws bots. |

### Try it

- Add `?bots=3` to the address, for example `…/infinite-worlds/?bots=3`. Three pretend remote players will walk in circles near you. Their movement arrives only through snapshots, exactly as other players' would.
- In the console, these are worth a look:
  - `app.net.playerId` shows your player ID.
  - `app.net.zone` shows which zone you're in.
  - `app.net.registry.entities` lists every entity.
  - `app.net.state.discoveries` shows the secrets you've found.

## What a real server will need (the next steps)

1. **A server program.** Node.js is a good fit, since it shares JavaScript with the client. You'd use a WebSocket library (`ws`), or a framework built for this such as **Colyseus** (MIT, room-based, server-authoritative). Each zone becomes a "room".
2. **A `WebSocketAdapter`** that implements `send()` and `receive()` over a socket. Nothing else in the game changes.
3. **Accounts and sign-in**, so the player ID comes from the server rather than `localStorage`.
4. **A database** (e.g. PostgreSQL) for `WorldState` and `Inventory`. The server saves them; the client only asks.
5. **Server-side NPCs.** The server runs the crowd simulation (`pedestrians.js` is already plain data plus an update loop) and sends NPC positions in snapshots.
6. **Interest management.** Only send each player what's near them. Zones are the first level of this; chunks within a zone would be the next.
7. **Hosting** that runs long-lived processes, such as Fly.io, Railway, Render or a VPS. GitHub Pages can only host the static website, not the server.

## Planned gameplay on this foundation (not built)

- **Avatars:** procedural figures now, VRM avatars later (see the recommendations in ASSETS.md).
- **PvP** only in clearly marked zones (`pvpAllowed` in `resolveAttack`).
- **Monsters** as server-run NPCs with `Combat.js` stats.
- **Hidden treasure:** discoveries and items, with secrets kept server-side so they can't be datamined.
- **Two-minute survival challenge:** a server-timed event in its own zone instance.
- **Rewards are in-game items only.** No real-money purchases, payments or cash-out of any kind.
