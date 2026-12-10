# Infinite Worlds

An explorable 3D website inspired by infinite-zoom art: every small thing holds a world, and you can step inside. It runs in a normal desktop browser and in virtual reality on a Meta Quest, through the browser, using WebXR. You don't need to install an app.

**Current status: Phase 3.** You start on a snowy New York street at blue hour: brownstones with lit windows, streetlights, bare trees strung with fairy lights, parked cabs and steam rising from a manhole. Halfway down the block is **Café Lumen**. Walk through its door to go inside: brick walls, pendant lamps, a chalkboard menu, and by the window a table with a single steaming mug.

**Dive into the mug.** The café swells to an enormous size around you as you shrink into the coffee, and you arrive in **Coffee World**: an ocean of coffee inside the mug's ceramic walls, with the café lamp blazing overhead like a sun through the opening. Giant marshmallows float everywhere. The nearest ones are islands, linked by bridges of biscotti, that you can walk across. On the biggest island stands a small marshmallow cottage with a lit door and a smoking chimney (Phase 4). To leave, touch the rising bubble or press B, and you grow back up into the café.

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
| W A S D / arrow keys | Walk (hold Shift to walk faster) |
| Scroll up while looking at a door or orb | Lock on and glide into it |
| Scroll down | Cancel the glide / drift backwards |
| Click while looking at a door or orb | Step straight in |
| B or Backspace | Go back to the previous world |
| H | Return to the first world |
| M | Sound on/off |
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
| Point + trigger at a door, mug or bubble | Go through it |
| Hold trigger at the floor | Show the teleport arc; release to jump |
| Right stick forward (hold) | Teleport arc; release to jump |
| Right stick left / right | Snap turn 30° |
| X button | Switch smooth walking off/on (teleport-only mode) |
| B or Y button | Go back to the previous world |

You can glide with the stick and teleport whenever you like; both work at once. While you glide, the edges of your view softly dim (a "comfort vignette"). It reduces motion sickness and disappears the moment you stop. Turning uses snaps rather than smooth rotation, because smooth turning is the biggest single cause of VR discomfort.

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
    ComfortVignette.js      Dims the edges of your view while you glide in VR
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
      NewYorkWorld.js       The street: layout, lights, café front, snow
      buildings.js          City blocks + distant skyline (merged meshes)
      streetProps.js        Streetlights, trees, cars, benches, snow
    coffeeshop/
      CoffeeShopWorld.js    Café Lumen's interior; the mug is a portal
    coffee/
      CoffeeWorld.js        Inside the mug: coffee ocean, marshmallow islands
    props/
      CoffeeMug.js          The mug (lathe geometry) and rising steam
      Marshmallow.js        Rounded marshmallow shape, optional toasted top
    ThresholdWorld.js       Phase 1 plaza (reached via the stray light)
    ChamberWorld.js         Seeded placeholder worlds (endlessly nested)
    common/environment.js   Shared builders: ground, sky, lights, merging
    common/textures.js      Procedural textures: facades, brick, wood, signs
  audio/
    AudioManager.js         Synthesised ambience + 3D (positional) sounds
  ui/
    UI.js                   Title card, HUD, buttons
    VRSupport.js            Checks for VR support, starts/ends VR sessions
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

**Why no shadows?** Real-time shadows are one of the most expensive effects on a mobile GPU like the Quest's. Warm lighting, fog and colour gradients give mood at a fraction of the cost.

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

## Roadmap

- [x] Phase 1: Three.js engine, desktop navigation, WebXR, portals, world manager, history
- [x] Phase 2: New York street + coffee shop
- [x] Phase 3: Coffee mug portal → miniature world (+ smooth VR movement)
- [ ] Phase 4: Marshmallow civilization
- [ ] Phase 5: Recursive procedural world generation
- [ ] Phase 6: Visual quality, performance, audio, VR comfort polish
