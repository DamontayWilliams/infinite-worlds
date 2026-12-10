# Assets, sources and licences

Everything this project ships is either **made in code by this project** or comes from a source whose licence allows **commercial use**. This file records every third-party asset. Keep it updated whenever you add one.

## Currently used

| What | Where it's used | Source | Licence |
|---|---|---|---|
| Three.js (3D engine) | everywhere | https://threejs.org (npm `three`) | MIT |
| HDRI lighting: `night`, `apartment` (plus `city`, `lobby`, `sunset` available) | Reflections and ambient light in New York and Café Lumen | Poly Haven HDRIs, resized and packaged by pmndrs in the npm package [`@pmndrs/assets`](https://www.npmjs.com/package/@pmndrs/assets) | CC0 1.0 (public domain) |
| Procedural textures: asphalt, concrete, brick, wood, plaster, facades, signs | All worlds | Generated in code (`src/graphics/ProceduralPBR.js`, `src/worlds/common/textures.js`) | This project |
| Procedural models: buildings, cars, people, lamps, trees, furniture, mug, marshmallows | All worlds | Generated in code (`src/worlds/…`) | This project |
| Sound effects: wind, traffic, steam, café murmur, clinks | All worlds | Synthesised in code (`src/audio/AudioManager.js`) | This project |

## Recommended downloads

These need a normal web browser, which is why they can't be fetched automatically. Each one is optional: the site works without them and uses its procedural stand-ins until the files are present.

### 1. Cars: Kenney "Car Kit" (CC0)

1. Download it from https://kenney.nl/assets/car-kit. It's free; the donation is optional.
2. Unzip it and open the folder of **GLB** models.
3. Copy the street vehicles you want (for example `sedan.glb`, `taxi.glb`, `suv.glb`, `van.glb`, `hatchback-sports.glb`) into `public/assets/models/vehicles/`.
4. List them in `public/assets/manifest.json`:

   ```json
   "vehicles": [
     { "file": "models/vehicles/sedan.glb" },
     { "file": "models/vehicles/taxi.glb" },
     { "file": "models/vehicles/suv.glb" },
     { "file": "models/vehicles/van.glb" }
   ]
   ```

The cars are scaled and oriented automatically. Kenney's style is clean and low-poly rather than photoreal. If you want photoreal cars later, check each model's licence individually (e.g. on Sketchfab, filter by "Downloadable" + CC0 or CC-BY). CC-BY models are allowed, but you must credit them here.

### 2. Walking people: Quaternius characters (CC0)

1. Go to https://quaternius.com and download **"Ultimate Modular Men"** and/or **"Ultimate Modular Women"**. These are rigged and animated, and all Quaternius packs are CC0.
2. Copy a few of the **glTF/GLB** character files into `public/assets/models/characters/`.
3. List them:

   ```json
   "characters": [
     { "file": "models/characters/Man_Casual.glb" },
     { "file": "models/characters/Woman_Coat.glb" }
   ]
   ```

The game picks each file's animation whose name contains **"Walk"** for walkers and **"Idle"** for people standing still, and scales every character to a realistic height (1.6–1.9 m).

### 3. Photo-scanned textures (optional, a later upgrade)

CC0 PBR sets from https://ambientcg.com or https://polyhaven.com/textures would push surfaces closer to photoreal: Asphalt, PavingStones/Concrete, Bricks, WoodFloor, Plaster. Download the **1K JPG** versions, because larger ones are too heavy for a Quest. When you have them, put them in `public/assets/textures/<name>/` and ask to have them wired in.

### 4. Music

See `public/audio/music/README.md`. Only use tracks you own, or ones licensed for use on a public website.

## Compressing models (recommended for the Quest)

Large GLB files load slowly and use a lot of memory. Before adding a model, shrink it with gltf-transform (the first run downloads the tool automatically):

```bash
npx @gltf-transform/cli optimize input.glb public/assets/models/vehicles/output.glb --compress meshopt --texture-compress webp --texture-size 1024
```

The site already includes the decoder for "meshopt" compression, so compressed files load directly.
