# Infinite Worlds

An explorable 3D website inspired by infinite-zoom art: every small thing holds a world, and you can step inside. It runs in a normal desktop browser and in virtual reality on a Meta Quest, through the browser, using WebXR. You don't need to install an app.

**Current status: Phase 3.5, "The Living City".** You start on a snowy New York street at blue hour. A few blocks are now one continuous place with **no loading screens**:

- **Two intersections** with working traffic lights, walk / don't-walk signals and zebra crossings. Cars stop at red lights (their brake lights come on), and pedestrians wait for the walk signal before crossing.
- **Café Lumen** is a real room behind a real door. Walk up and the door swings open, then step inside. Its windows look out on the actual street.
- **Six walk-in shops:** a deli, a bookshop, a diner, an office lobby, a laundromat and a gallery. **Shops with a glowing neon "OPEN" sign are open, so walk in.** Shops with their shutters down are closed for the night.
- **An apartment building** with a doorman, a real staircase you climb, an upstairs hallway, and a furnished flat (number 2B) whose window looks down on the street.
- **A park** with a fountain, benches, lamps, trees, a fence, people strolling or sitting, and pigeons that burst into the air when you get close.
- **A parking lot** and **a back alley** with dumpsters, a steaming vent and a single bulb.
- **People** walk a path network round the blocks and through the park. Some jog, some sit, they step round each other and round you, and they wait at crossings.

**The mug is hidden now.** Somewhere in Café Lumen, one cup of coffee among many is the way into **Coffee World**. Nothing glows and nothing is labelled. If you find it, you find it. Click it (or point and pull the trigger in VR) and you shrink into the coffee, as before.

**MMO foundations:** player and entity IDs, zones, server-authoritative message design, inventory, persistent discoveries and a pretend local server. This is the groundwork for multiplayer, not multiplayer itself. See **[docs/ARCHITECTURE-MMO.md](docs/ARCHITECTURE-MMO.md)**.

**Earlier phases:**

- **Coffee World:** an ocean of coffee inside the mug, with marshmallow islands, biscotti bridges, and a cottage for Phase 4. Leave by touching the rising bubble or pressing B.
- **The visual upgrade:** PBR materials, HDRI reflections, shadows, and Low / Medium / High graphics.

Real 3D models (cars, people, avatars) can be dropped in later; see **[ASSETS.md](ASSETS.md)**.

There is no music for now; add your own tracks in `public/audio/music/` (see the README there).

The Phase 1 engine is still underneath, along with its procedural test worlds. Look for *a stray light* hovering at the street corner.

**Try it live:** https://damontaywilliams.github.io/infinite-worlds/ (works on a Meta Quest too: open it in the Quest Browser and press **Enter VR**)

Source code: https://github.com/DamontayWilliams/infinite-worlds

---

## 1. Install

You need **Node.js 20 or newer** (https://nodejs.org, the "LTS" version).

Open this folder in Visual Studio Code, then open a terminal (**Terminal → New Terminal**) and run:

```bash
npm install
```

This downloads Three.js and Vite into a `node_modules` folder. It takes about a minute the first time.

> **OneDrive note:** this folder is inside OneDrive, which will try to sync `node_modules` (thousands of small files). Everything still works. If syncing gets slow, right-click `node_modules` in File Explorer and choose **Free up space**, or move the project to a non-synced folder such as `C:\Projects\`.

## 2. Run it on your computer

```bash
npm run dev
```

Open **http://localhost:5173** in Chrome or Edge. Click **Begin**.

To stop the server, click in the terminal and press **Ctrl + C**.

### Desktop controls

| Input | Action |
|---|---|
| Click the page | Capture the mouse (look around) |
| Mouse | Look |
| W A S D / arrow keys | Walk |
| Double-tap W, or hold Shift | Run |
| Space | Jump |
| Walk up to a door | It swings open by itself; walk through |
| Walk onto stairs | You climb them; no button needed |
| Scroll up while looking at a portal (an orb, or something hidden…) | Lock on and glide into it |
| Scroll down | Cancel the glide / drift backwards |
| Click while looking at a portal | Step straight in |
| B or Backspace | Go back to the previous world |
| H | Return to the first world |
| M | Sound on/off |
| ⚙ button | Settings: graphics quality, VR comfort, volume |
| Esc | Release the mouse (pause) |

## 3. Run it on your Meta Quest

WebXR only works on **secure** pages, meaning `https://` or `localhost`. The Quest isn't your computer, so for it `http://192.168…` is not secure and the **Enter VR** button will stay disabled. There are two ways to fix this.

### Option A: Wi-Fi with HTTPS (easiest)

1. Put the Quest and your computer on the **same Wi-Fi network**.
2. On the computer, run:
   ```bash
   npm run dev:quest
   ```
   The terminal prints two addresses. Use the **Network** one, for example `https://192.168.1.23:5173/`.
3. If Windows asks whether Node.js may use the network, allow it on **Private networks**.
4. In the Quest, open the **Browser** and type that `https://…` address.
5. You'll see a warning that the connection is not private. This happens because the certificate is self-made, not issued by a certificate authority, and it's expected for local development. Choose **Advanced → Proceed to … (unsafe)**.
6. Press **Enter VR**.

### Option B: USB cable (no certificate warning)

This option requires Developer Mode on the Quest (set it up in the Meta Horizon phone app) and `adb` (Android Platform Tools) on your computer.

```bash
npm run dev
adb reverse tcp:5173 tcp:5173
```

Then open `http://localhost:5173` in the Quest browser. The `adb reverse` command forwards the Quest's own `localhost:5173` to your computer, and browsers treat `localhost` as secure.

### VR controls

| Input | Action |
|---|---|
| Left stick | Walk smoothly in the direction you're looking |
| Left stick up twice, quickly | Run (until you let go of the stick) |
| Click the left stick | Comfort vignette (narrowed vision while moving) on/off; **off by default** |
| Click the right stick | Graphics quality: Low → Medium → High |
| Walk up to a door / onto stairs | Doors open themselves; stairs carry you up and down |
| Point + trigger at a portal (an orb, the bubble, or something hidden…) | Go through it |
| Hold trigger at the floor | Show the teleport arc; release to go there (walls stop the arc) |
| Right stick forward (hold) | Teleport arc; release to go there |
| A button | Jump (works while walking or running too) |
| Right stick left / right | Snap turn 30° |
| X button | Switch smooth walking off/on (teleport-only mode) |
| B or Y button | Go back to the previous world |

You can glide with the stick and teleport whenever you like; both work at once. If you'd like, switch on the **comfort vignette**, which softly dims the edges of your view only while you're moving. Some people find it reduces motion sickness; others prefer an unrestricted view, so it's off by default. Turning uses snaps rather than smooth rotation, because smooth turning is the biggest single cause of VR discomfort. Your settings are remembered on each device.

## 4. Build for publishing

```bash
npm run build      # makes an optimized copy of the site in /dist
npm run preview    # serves /dist so you can check it
```

The `dist` folder is a static website. You can upload it to any host that serves HTTPS, such as Netlify, Vercel, GitHub Pages or Cloudflare Pages, and then open that URL on your Quest.

**This project publishes itself automatically.** The file `.github/workflows/deploy.yml` tells GitHub that every push to `main` should install, build and publish the site to https://damontaywilliams.github.io/infinite-worlds/. It takes about a minute. You can watch it, or re-run it by hand, in the repository's **Actions** tab. GitHub Pages serves HTTPS, so the live site works on the Quest without any certificate warnings.

### Linking this folder to GitHub (one time)

The code is on GitHub, but your Desktop folder isn't a Git repository yet. To connect the two, so you can save changes with `git commit` and upload them with `git push`, run this once in the VS Code terminal, inside this folder. You need Git installed (https://git-scm.com).

```bash
git init -b main
git remote add origin https://github.com/DamontayWilliams/infinite-worlds.git
git fetch origin
git reset origin/main
git checkout origin/main -- .github
git branch --set-upstream-to=origin/main
git status
```

The `git checkout … -- .github` line brings down the publishing workflow (see section 4), which exists only on GitHub so far.

`git status` should report nothing to commit, which means your folder and GitHub match. From then on, saving your work to GitHub takes three commands:

```bash
git add .
git commit -m "Describe what you changed"
git push
```

The first time you push, Git opens a browser window so you can sign in to GitHub.

---

## 5. How the code is organized

```
index.html                  The single web page; loads src/main.js
vite.config.js              Dev server settings (incl. HTTPS for Quest)
src/
  main.js                   Entry point: creates the App
  core/
    App.js                  The conductor: renderer, scene, camera, frame loop
    Player.js               The camera "rig" (body + head), teleport, snap turn
    WorldManager.js         Loads / unloads worlds, keeps the travel history
    TransitionManager.js    Fades, plus the animation helpers for the shrinking zoom
    ComfortVignette.js      Optional: dims the edges of your view while you glide in VR
    Settings.js             Saved preferences (graphics, comfort, volume)
  graphics/
    Graphics.js             Quality presets, HDRI lighting, shadows, desktop glow (bloom)
    ProceduralPBR.js        Generated PBR textures: asphalt, concrete, brick, wood…
  assets/
    AssetManager.js         Loads the GLB models listed in public/assets/manifest.json
    modelPrep.js            Gets imported models ready: real car sizes, one-draw-call characters
  city/                     World One streaming (see docs/CITY-MASTER-PLAN.md)
    CityPlan.js             The street grid, districts and repeatable building plots
    ChunkManager.js         Builds / simplifies / removes 128 m chunks as you move
    InstancePool.js         Draws many copies of a model cheaply (instancing + culling)
  controls/
    DesktopControls.js      WASD, mouse look, scroll-to-portal, click
    VRControls.js           Controllers, laser pointers, teleport arc, turning
  interaction/
    Portal.js               Anything you can enter (orb now; mug later)
    PortalSystem.js         Raycasting: "what is each pointer aimed at?"
  procedural/
    SeededRandom.js         Repeatable random numbers from a seed
    WorldSeeds.js           Seed → world name, colour palette, musical note
  worlds/
    index.js                List of world types + the starting world
    BaseWorld.js            The template every world follows (incl. walls/collisions)
    nyc/
      NewYorkWorld.js       The neighbourhood: layout, walk areas, rooms, streaming, snow
      buildings.js          City blocks (in chunks), fire escapes, open ground floors, skyline
      interiors.js          Walk-in shops: deli, books, diner, office lobby, laundromat, gallery
      apartment.js          The apartment building: lobby, stairs, hallway, flat 2B
      park.js               The park: lawns, paths, fountain, benches, fence
      birds.js              Pigeons that take off when you come close
      trafficLights.js      Signals + walk/don't-walk lights for one intersection
      streetProps.js        Streetlights, trees, benches, snow
      vehicles.js           Parked cars + traffic with signals & brake lights (or GLB models)
      pedestrians.js        People on a path network: walk, jog, sit, wait at crossings
    common/Door.js          Doors that swing open as you approach; room placement helper
    coffeeshop/
      CoffeeShopWorld.js    Café Lumen's interior (built inside the street, or on its own);
                            one of its mugs is the hidden portal
    coffee/
      CoffeeWorld.js        Inside the mug: coffee ocean, marshmallow islands
    props/
      CoffeeMug.js          The mug (lathe geometry) and rising steam
      Marshmallow.js        Rounded marshmallow shape, optional toasted top
    ThresholdWorld.js       Phase 1 plaza (reached via the stray light)
    ChamberWorld.js         Seeded placeholder worlds (endlessly nested)
    common/environment.js   Shared builders: ground, sky, lights, merging
    common/textures.js      Procedural textures: facades, brick, wood, signs
  net/                      MMO foundations (see docs/ARCHITECTURE-MMO.md)
    NetSession.js           Wires the pieces below into the game
    ids.js, protocol.js     Player/entity/zone IDs; the message types
    EntityRegistry.js       Everything that exists, as plain data
    NetworkAdapter.js       The door to "the server" (LocalAdapter: offline stand-in, bots)
    RemoteAvatars.js        Draws other players from snapshots (smoothly interpolated)
    NpcManager.js, Interactions.js, Inventory.js, WorldState.js, Combat.js
  audio/
    AudioManager.js         Synthesised ambience + 3D (positional) sounds, birdsong
  ui/
    UI.js                   Title card, HUD, buttons
    VRSupport.js            Checks for VR support, starts/ends VR sessions
    VRToast.js              Short messages that float in front of you in the headset
public/
  assets/manifest.json      The real 3D models to use (see ASSETS.md)
  assets/models/            Imported CC0 models: city kit, cars, characters
  audio/music/              Your music tracks (see the README inside)
  styles/
    main.css                All the styling
```

### How one frame works

About 60 times a second on desktop (72–120 on Quest), `App` runs the steps below in order:

1. **DesktopControls / VRControls** read input and move the player.
2. **WorldManager** animates the current world and its portals.
3. **TransitionManager** advances any fade.
4. The renderer draws the scene.

### How travelling works

1. You aim at a portal. **PortalSystem** raycasts from your camera or controller and reports the hit.
2. You click, scroll in or pull the trigger, and `App.enterPortal()` runs.
3. `App.enterPortal()` remembers where you were standing, then calls `WorldManager.go(portal.target)`.
4. The view fades out. The old world's 3D content and sounds are **destroyed**, and the new world is **built** from its descriptor `{ type, seed, params }`. Then the view fades in.
5. The *descriptor* of the world you left goes on the **history** stack. Going back rebuilds that world from its seed, so it's identical to before, and puts you where you left.

---

## 6. Why it's built this way (beginner notes)

**Why Vite?** Vite runs a local development server that reloads the page instantly when you save a file. It also bundles everything into a fast site with `npm run build`.

**Why a "camera rig"?** In VR the headset moves the camera by itself, as your real head moves. If we also moved the camera ourselves, the two would conflict. So the camera lives inside a parent object (the *rig*). We only ever move the rig, for walking, teleporting and turning, and the headset moves the camera inside it.

**Why fades instead of flying into the portal?** In VR, seeing motion that your inner ear doesn't feel causes nausea. A short fade is the standard comfortable alternative. Desktop users still get a cinematic glide toward the portal when they scroll, because that motion is under their control.

**How does the "shrinking" work without moving the camera?** Being shrunk and having the world grow around you look the same. Diving into the mug makes the whole café grow 60 times bigger around the surface of the coffee (`scaleAbout` in TransitionManager.js), while your view stays exactly where your head is. Then Coffee World grows up around your feet from tiny to full size. Nothing pushes or turns your head, which is what keeps it comfortable in VR. Going back plays the same thing in reverse.

**How do you stop people walking into the coffee?** `CoffeeWorld.constrain` only lets you stand on the island tops (circles) and bridges (thin rectangles). If a step would take you off the edge, you're moved to the nearest point that's still solid, so you slide along the edge instead of falling. The same check rejects teleporting into the coffee.

**Why seeds?** A seed is a number that produces the same "random" choices every time. Because of that, a world can be fully thrown away when you leave and rebuilt identically when you return. The history only needs to store a few numbers per world, which is what makes an *infinite* universe possible on a headset with limited memory.

**Why dispose()?** Three.js keeps geometry and textures in the graphics card's memory until you explicitly free them. `BaseWorld.dispose()` frees everything a world created, so memory stays flat no matter how deep you go. In testing, 12 worlds deep used the same memory as 1 world deep.

**Why InstancedMesh?** Each separate object costs the GPU a "draw call". Fourteen pillars drawn as one InstancedMesh cost one call instead of fourteen. The New York street renders in about 50 draw calls and the café in about 17, comfortably under the few hundred a Quest can handle.

**Why are whole streets merged into one mesh?** The street has roughly 300 small parts: lamp posts, branches, wheels, benches. Drawn one by one, that's 300 draw calls. Merging every part that shares a material into a single geometry, with a colour stored per vertex, brings the whole street down to about 50 draw calls. The trade-off is that merged parts can't move on their own, which is fine for things that stand still.

**Why are building windows a texture, not geometry?** Each facade is a canvas painting of 64 windows, some lit, repeated across the wall. A second "emissive" copy, black except for the lit windows, makes them glow at night without any real lights. Thousands of windows cost two textures.

**How do walls work without a physics engine?** Each world lists simple shapes you can't walk into: a rectangle for the room, circles for tables and lamp posts, boxes for the counter and cars. Every frame the player is pushed back out of any shape they've stepped into (`BaseWorld.constrain`). That's all a calm, walking-pace experience needs, and it costs almost nothing.

**What are PBR materials?** "Physically based rendering" describes each surface with several images instead of one: its plain colour, a *normal map* (tiny bumps and grooves), and a *roughness map* (shiny or matte, pixel by pixel). The lighting then behaves the way real light does. That's why the puddles on the street mirror the lamps while the dry asphalt around them stays dull, and why the windows look set back into the walls. The images are generated in code (`ProceduralPBR.js`), so there's nothing to download and no licence to worry about.

**What's an HDRI?** It's a 360° photo of a real place that stores real brightness values. Three.js turns it into lighting and reflections, so car paint, glass and wet surfaces reflect a believable night sky.

**Shadows, carefully.** Shadows are one of the most expensive effects on a headset. So only the moon casts them, only inside a box about 50 m wide that follows you around, and only on Medium and High quality. Low turns them off.

**Glow (bloom) is desktop-only.** Bloom makes lamps and windows bleed light softly, like a camera lens does. It needs several extra full-screen passes, which a headset can't afford at 72–90 frames per second for two eyes, so it's switched off automatically in VR.

**Graphics presets.** Low, Medium and High change resolution, shadow quality, glow, and how many cars and people there are. Auto picks High on a computer and Medium on a headset. If the Quest ever stutters, click the right stick to drop to Low.

**How do 20 moving cars and 20 walking people stay fast?** Instancing again: every car body is one shared mesh, every wheel another, every coat another, and each frame we only update a list of positions. The whole crowd and all the traffic take about a dozen draw calls.

**Why synthesised audio?** It keeps the project free of downloads, and browsers only allow sound after a click, which is why nothing plays until you press **Begin** or **Enter VR**.

## 7. Adding your own world

1. Create `src/worlds/MyWorld.js`:
   ```js
   import { BaseWorld } from './BaseWorld.js';
   export class MyWorld extends BaseWorld {
     static displayName = 'My World';
     async build() {
       // add meshes to this.root, call this.addTeleportSurface(floor),
       // and this.addPortal(new Portal({ target: { type: 'chamber', seed: 7 } }))
     }
   }
   ```
2. Register it in `src/worlds/index.js`: `manager.register('my-world', MyWorld);`
3. Point a portal at `{ type: 'my-world', seed: 123 }`.

## 8. Debugging tips

- To start directly in a given world, add `?world=` to the address: `http://localhost:5173/?world=coffeeshop`. Other values are `nyc`, `coffee`, `threshold` and `chamber`.
- Press **F12** in the browser to open the developer tools. Errors appear in the **Console** tab.
- The app is available as `app` in the console. Try `app.worlds.history`, `app.worlds.current.name` or `app.renderer.info.render.calls`.
- To debug on a Quest, connect it by USB with Developer Mode on and open `chrome://inspect` in Chrome on your computer.
- To test VR without a headset, install the **Immersive Web Emulator** extension for Chrome or Edge, made by Meta.
- Add `?bots=3` to the address to see three pretend remote players, which tests the multiplayer drawing code.
- `app.net.state.discoveries` lists the secrets you've found. To start fresh, clear the site's data, or run `localStorage.removeItem('infinite-worlds:state')`.

## Roadmap

- [x] Phase 1: Three.js engine, desktop navigation, WebXR, portals, world manager, history
- [x] Phase 2: New York street + coffee shop
- [x] Phase 3: Coffee mug portal → miniature world (+ smooth VR movement)
- [x] Visual upgrade, part 1: New York street + Café Lumen (PBR, HDRI, shadows, traffic, people, presets)
- [x] Phase 3.5: The Living City: seamless café, hidden mug, shops, apartment, park, signals, smarter crowds, MMO foundations
- [x] World One, W1-1: chunk streaming, real CC0 buildings, cars and characters (docs/WORLD-ONE-W1-1.md)
- [ ] World One, W1-2…W1-9: New York grows district by district (docs/CITY-MASTER-PLAN.md)
- [ ] Phase 4: Marshmallow civilization
- [ ] Phase 5: Recursive procedural world generation
- [ ] Phase 6: Visual quality, performance, audio, VR comfort polish
