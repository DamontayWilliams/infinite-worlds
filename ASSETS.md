# Assets, sources and licences

Everything this project ships is either **made in code by this project** or comes from a source whose licence allows **commercial use**. This file records every third-party asset. Keep it updated whenever you add one.

## Currently used

| What | Where it's used | Source | Licence |
|---|---|---|---|
| Three.js (3D engine) | everywhere | https://threejs.org (npm `three`) | MIT |
| HDRI lighting: `night`, `apartment` (plus `city`, `lobby`, `sunset` available) | Reflections and ambient light in New York and Café Lumen | Poly Haven HDRIs, resized and packaged by pmndrs in the npm package [`@pmndrs/assets`](https://www.npmjs.com/package/@pmndrs/assets) | CC0 1.0 (public domain) |
| Procedural textures: asphalt, concrete, brick, wood, plaster, facades, signs | All worlds | Generated in code (`src/graphics/ProceduralPBR.js`, `src/worlds/common/textures.js`) | This project |
| Procedural models: buildings, shop interiors, the apartment, park, cars, people, pigeons, doors, traffic lights, furniture, mug, marshmallows | All worlds | Generated in code (`src/worlds/…`) | This project |
| Sound effects: wind, traffic, steam, fountain, birdsong, wing-flutter, café murmur, clinks | All worlds | Synthesised in code (`src/audio/AudioManager.js`) | This project |

## Status of external models (Phase 3.5)

**No external 3D models have been imported or tested yet.** Every car, person, pigeon, piece of furniture and room is still generated in code. The site is ready for real models: drop files in the folders below, list them in `public/assets/manifest.json`, and they replace the procedural stand-ins. Downloading needs a normal web browser and, for some sites, an account, which is why it isn't automatic.

## Recommended downloads

These are optional. The site works without them and keeps using the procedural stand-ins until the files are present.

### 1. Cars: Kenney "Car Kit" (CC0)

- **Link:** https://kenney.nl/assets/car-kit (free; the donation is optional). It contains 45 files, including sedans, taxis, vans, trucks and police cars.
- **Format:** GLB (there are also FBX and OBJ; use the GLB versions)
- **Licence:** CC0, so commercial use is fine and no credit is required
- **Folder:** `public/assets/models/vehicles/`
- **Manifest entries:**

  ```json
  "vehicles": [
    { "file": "models/vehicles/sedan.glb" },
    { "file": "models/vehicles/taxi.glb" },
    { "file": "models/vehicles/suv.glb" },
    { "file": "models/vehicles/van.glb" }
  ]
  ```

The cars are scaled to real size and turned the right way automatically, and the headlights, brake lights and traffic behaviour still apply. Kenney's style is clean and low-poly. For photoreal cars, check each model's licence individually on Sketchfab (see 5).

### 2. People: Quaternius characters + the Universal Animation Library (CC0)

- **Characters:** https://quaternius.com. Look for the rigged, animated character packs (for example "Ultimate Modular Men" / "Ultimate Modular Women").
- **Animations:** https://quaternius.com/packs/universalanimationlibrary.html has 120+ animations, including walk, jog/run, idle and sitting, in glTF. Part 2 is at https://quaternius.com/packs/universalanimationlibrary2.html.
- **Format:** glTF / GLB
- **Licence:** CC0, so commercial use is fine and no credit is required
- **Folder:** `public/assets/models/characters/`
- **Manifest entries:**

  ```json
  "characters": [
    { "file": "models/characters/Man_Casual.glb" },
    { "file": "models/characters/Woman_Coat.glb" }
  ]
  ```

**How animations are picked.** For each character, the game looks for an animation whose name contains:

- **Walk** for walkers
- **Run** or **Jog** for joggers
- **Idle** or **Stand** for people standing still
- **Sit** for people on benches, stools and sofas

It fades smoothly between them.

If a character file has no sitting or running clip, copy those clips in from the Universal Animation Library. In Blender: import both, retarget the animation onto the character's rig, then export a GLB. Retargeting means making an animation recorded on one skeleton drive another.

**Alternative:** KayKit Character Animations (CC0), https://opengameart.org/content/kaykit-character-animations. It includes Idle, Walk, Run and more, and works with KayKit's own CC0 characters.

### 3. Avatars for players (the VRChat look): VRM

VRChat-style avatars are mostly **VRM** files: an open format, built on glTF, designed for humanoid avatars.

- **Make one:** VRoid Studio (free), https://vroid.com/en/studio. It exports `.vrm`. You choose the licence of avatars you make.
- **Load it in three.js:** `@pixiv/three-vrm` (MIT licence), https://github.com/pixiv/three-vrm. You register `VRMLoaderPlugin` with the `GLTFLoader` this project already uses.
- **Where it would plug in:** the avatar descriptor in `src/net/NetSession.js` already has `kind: 'procedural'`. A `kind: 'vrm'` avatar with a file URL would be drawn by `RemoteAvatars.js`.
- **Don't use Ready Player Me.** It was bought by Netflix and its avatar services shut down on 31 January 2026.

### 4. AI-generated models: Meshy

- **Link:** https://www.meshy.ai
- **Licence:**
  - **Free plan:** models are CC BY 4.0. Commercial use is allowed, but you must credit Meshy (e.g. "Model created with Meshy – CC BY 4.0"), and add that credit to this file.
  - **Paid plans:** you own the output, with no credit needed.
- **Use it for:** one-off props, such as a special mug, statues or shop goods. Generated characters usually need cleanup in Blender, plus rigging and a polygon reduction, before they're Quest-friendly.

### 5. Sketchfab (per-model licences)

- **Link:** https://sketchfab.com. Filter by **Downloadable** and check each model's licence.
- **CC0:** fine as is.
- **CC-BY:** fine, but you must credit the author here.
- **Avoid:** NC (non-commercial), ND (no derivatives) and "Editorial" licences.
- **Download format:** glTF/GLB. Then compress it (see below).

### 6. Your own models: Blender

Blender (https://www.blender.org) is free. Export **glTF 2.0 (.glb)**, keep the scale at 1 unit = 1 metre, and make +Y up (Blender's exporter does this by default).

### 7. Photo-scanned textures (optional, a later upgrade)

CC0 PBR sets from https://ambientcg.com or https://polyhaven.com/textures would push surfaces closer to photoreal: Asphalt, PavingStones/Concrete, Bricks, WoodFloor, Plaster. Download the **1K JPG** versions, because larger ones are too heavy for a Quest. When you have them, put them in `public/assets/textures/<name>/` and ask to have them wired in.

### 8. Music

See `public/audio/music/README.md`. Only use tracks you own, or ones licensed for use on a public website.

## Compressing models (recommended for the Quest)

Large GLB files load slowly and use a lot of memory. Before adding a model, shrink it with gltf-transform (the first run downloads the tool automatically):

```bash
npx @gltf-transform/cli optimize input.glb public/assets/models/vehicles/output.glb --compress meshopt --texture-compress webp --texture-size 1024
```

The site already includes the decoder for "meshopt" compression, so compressed files load directly.
