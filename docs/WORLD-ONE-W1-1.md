# World One, milestone W1-1: streaming + real models

**Status:** done, waiting for approval. Expanding toward 1 km² (W1-2) starts only after approval.

## What was built

1. **Checkpoint.** Before any change, the code was saved as:
   - the git tag `checkpoint-before-world-one` (local)
   - the branch `checkpoint-before-world-one` on GitHub
2. **City master plan.** See `docs/CITY-MASTER-PLAN.md`. It covers:
   - the 5 km × 5 km layout with 9 districts
   - coordinates and IDs
   - the streaming design
   - budgets, asset sources, build order and risks
3. **Chunk streaming** (`src/city/`):
   - `CityPlan.js`: the street grid (avenues every 160 m, streets every 78 m), districts, and repeatable building plots. The same seed always gives the same city.
   - `ChunkManager.js`: splits the city into 128 m squares ("chunks"). Near chunks get full detail, far ones get box silhouettes, and distant ones are removed. Building happens a little each frame (4 ms at most), so walking never stutters.
   - `InstancePool.js`: draws every copy of a model with one draw call per material. It skips copies behind you or too far away, and swaps far copies to the simplified model.
4. **Neighbourhood ring.** Lumen Core (the café block, shops, apartment and park) is unchanged. A ring of connected blocks now surrounds it, about 0.66 km × 0.63 km. It has:
   - traffic on every avenue and both cross streets
   - signals where the cross streets meet each avenue
5. **Real 3D models:**
   - Quaternius MegaKit buildings and street props
   - 12 Kenney vehicles
   - 10 rigged Quaternius characters that walk, run and stand idle

   Licences and file sizes are in `ASSETS.md`.

## How it was tested

**All of this testing is simulated.** It used headless Chrome with a software renderer (no graphics card) and Meta's IWER WebXR emulator posing as a Quest 3. **Nothing has been run on a real headset yet.** Frame rates from the software renderer (1–2 fps) say nothing about Quest speed. Draw calls and triangle counts do carry over.

| Check | Result |
|---|---|
| Chunks load, switch detail level and unload while walking | ✅ e.g. 39 built, 22 unloaded, queue drains to 0 |
| Simulated VR (IWER): thumbstick walking across chunk edges, the avenue and the far corner | ✅ no errors; pool culling uses the headset camera |
| Memory: 3 round trips New York ⇄ Coffee World | ✅ flat: textures 132 → 132 → 132, geometries 290 every time. A leak of +12 to +20 textures per trip was found and fixed: unloaded chunks' glow textures and skeleton bone textures were never freed |
| Café door, stairs, shops (simulated VR) | ✅ the door opens, you walk in, "in cafe" is detected; climbing the stairs works |
| Hidden mug → Coffee World, discovery saved | ✅ |
| Café Lumen, Coffee World, Threshold as standalone worlds | ✅ |
| Console errors | none |

### Performance (Medium preset, desktop view, software renderer)

| | Draw calls | Triangles |
|---|---|---|
| Before the simplified building models | 153–324 | 0.65–1.07 M |
| Now | 153–324 | 0.61–0.88 M |
| In simulated VR (both eyes) | 280–570 | — |

The budget is 300 draw calls and 750k triangles per eye. **The busiest views are slightly over the triangle budget.** The real Quest test will decide whether the Medium near ring (85 m) or the crowd size should shrink.

## Known limitations

- **Real-headset performance is unknown.** Please try it on the Quest; the numbers above are from simulation.
- **Corner walls.** The MegaKit buildings are row houses, so a building on a corner shows a plain side wall (a "party wall").
- **The city edge is visible.** Beyond the ring (≈330 m from the café) there is empty ground under the painted skyline. W1-2 pushes this edge outward.
- **Signals.** Only the two cross streets have traffic lights. At the other intersections, cars pass through each other.
- **Sitters** (on benches and stools) are still procedural figures. The character pack has no sitting animation.
- **Textures** are WebP, not KTX2, so video memory use is higher than it could be.
- **Variety.** The free MegaKit has only 3 building models; most other plots are procedural brick and stone boxes.

## Next (after approval): W1-2

Grow the café neighbourhood toward 1 km², one district at a time, starting with the **Café District**. That means:

- more MegaKit variety and rotations
- corner buildings with proper side facades
- signals at every intersection
- KTX2 textures
- a re-check of the budgets on a real Quest

## Fixes after the first real Quest test (10 Dec 2026)

The headset test found that the city ran smoothly. It also turned up the problems below, now fixed (and tested again in simulation):

| Problem seen in the headset | Cause | Fix |
|---|---|---|
| Buildings missing while walking around | Two culling bugs. In VR, culling (skipping things you can't see) used the headset camera without the player rig it rides on, so it acted as if you were near the café. It also used only the left eye's view | `InstancePool.update()` now reads the true head position from `matrixWorld` and keeps anything either eye can see |
| Half-built buildings / seeing inside | `prepareKit` forced every wall one-sided and threw away the kit's `MI_InteriorWall` / `MI_InteriorFloor` pieces. Those are the backing walls behind the windows and the closed backs of each building | Walls stay double-sided (as the kit was authored) and the interior pieces are kept. Cost: +2–8 % triangles, +10–18 draw calls |
| People's feet sinking into the ground | Sidewalks are 15 cm above the road, but walkers moved at road level. On top of that, the Quaternius walk cycles dip the soles 1.5–6 cm below the model's origin | `NewYorkWorld.groundAt()` gives the curb height and walkers step up onto it. Each character's dip is measured once (`measureFootLift`) and the character is lifted by it |

**Also added:** jumping (Space on desktop, the A button in VR). It's about 0.66 m high and lasts about 0.7 s, kept low for comfort.
