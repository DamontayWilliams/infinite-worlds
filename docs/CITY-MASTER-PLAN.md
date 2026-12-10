# World One: New York City master plan

**Goal:** a 5 km × 5 km (25 km²) fictional, New York–inspired open city that feels like a complete open-world game, playable in a browser and on a standalone Meta Quest.
**This document:** the layout, the streaming architecture that makes it possible, the budgets that keep it running in VR, and the order we'll build it in.
**Status:** milestone W1-1 (streaming architecture + first real models).

---

## 1. Where we start

The current world (Phase 3.5) is a hand-built neighbourhood of about 160 m × 190 m. It contains:

- two intersections with signals
- Café Lumen, with the hidden mug portal to Coffee World
- six walk-in shops and an apartment building
- a park, a parking lot and an alley
- traffic and crowds

All of it is built at once when New York loads.

That approach can't scale. A 25 km² city built at once would need gigabytes of memory and thousands of draw calls. A Quest has roughly 4–6 GB available to the browser, and a budget of about 200–300 draw calls per frame.

**So the city must stream:** only the part around the player exists at any moment.

The existing neighbourhood is kept exactly as it is, as the **"Lumen Core"**: the heart of the Café district. It's always loaded because it's small. Café Lumen and the hidden mug portal are untouched.

## 2. Coordinates and identifiers (never change these)

### Axes and the grid

- **Units:** metres. **+x** is east, **−z** is north, and **y** is up. The origin (0, 0) is the middle of Lumen Avenue (the current main street), in front of the hidden-mug café block.
- **City bounds:** x ∈ [−2500, 2500], z ∈ [−2500, 2500].
- **Avenues** run north–south every **160 m**: x = 160·k. Lumen Avenue is k = 0.
- **Streets** run east–west every **78 m**: z = 48 + 78·k. The two existing cross streets, at z = −30 and z = 48, sit on this grid.
- **Road and sidewalk widths:**
  - avenues: road ±4 m, sidewalks to ±8 m
  - streets: road ±4 m, sidewalks to ±6 m

### Blocks and chunks

- **A block** is the land between two avenues and two streets: about 144 m × 66 m of buildable frontage.
- **Chunks** are 128 m × 128 m squares. Chunk (cx, cz) covers x ∈ [128·cx, 128·cx + 128), z ∈ [128·cz, 128·cz + 128). That gives 40 × 40 = 1,600 chunks across the city.

### Stable IDs

IDs are built from the seed, so every computer and the future server agree on them without negotiation:

- zone: `nyc:1`
- chunk: `nyc:1/chunk:3:-2`
- building in a chunk: `nyc:1/chunk:3:-2/bldg:5`
- interior: `nyc:1/room:cafe`, `nyc:1/room:apartment`, …
- NPC: `nyc:1/person-12` (already in use)

Everything inside a chunk is generated deterministically from `(world seed, chunk x, chunk z)`. Unloading a chunk and loading it again rebuilds exactly the same place. Only *changes* (an opened door, a found secret, a future player's flat) need saving, in WorldState.

## 3. The nine districts

```
            x = −2500            −480        480              2500
  z = −2500 ┌───────────────────┬───────────┬────────────────────┐
            │                   │           │                    │
            │   RESIDENTIAL     │  CENTRAL  │   RESIDENTIAL      │
            │   (Upper West)    │   PARK    │   (Upper East)     │
  z = −900  ├──────┬────────────┼───────────┼────────────────────┤
            │      │            │           │                    │
            │ W    │   ARTS     │   CAFÉ    │   ENTERTAINMENT    │
            │ A    │  DISTRICT  │ DISTRICT  │   (theatres, big   │
            │ T    │            │ ★ Lumen   │    digital signs)  │
  z = +700  │ E    ├────────────┼───────────┼────────────────────┤
            │ R    │            │ SHOPPING  │                    │
            │ F    │            │ DISTRICT  │     DOWNTOWN       │
            │ R    │            │           │                    │
  z = +1700 │ O    ├────────────┴───────────┴────────────────────┤
            │ N    │          FINANCIAL DISTRICT                 │
            │ T    │      (towers, plazas, the southern tip)     │
  z = +2500 └──────┴─────────────────────────────────────────────┘
               ↑ river and piers along the west edge and the south shore
```

| # | District | Character | Signature places (planned) |
|---|---|---|---|
| 1 | **Downtown** | Dense mid-rise mixed use, busy avenues | Big transit hub, food halls |
| 2 | **Central Park** | 0.96 km × 1.4 km of calm | A lake with rowboats, the Ramble woods, bridges, the bandshell |
| 3 | **Residential** | Brownstones, walk-ups, corner bodegas | Enterable apartment buildings, stoops, rooftops you can reach |
| 4 | **Shopping** | Department stores, boutiques, arcades | Multi-floor stores with escalators, window displays |
| 5 | **Waterfront** | Piers, a promenade, warehouses | A ferry pier, a lighthouse, a fish market |
| 6 | **Entertainment** | A Times Square–style plaza, theatres | Animated digital billboards, a cinema, a jazz club |
| 7 | **Arts** | Converted lofts, galleries, cobbles | Gallery interiors, studios, street murals |
| 8 | **Café** (start) | Cosy blocks round Café Lumen | Lumen Core (existing), more cafés and restaurants |
| 9 | **Financial** | Glass towers, plazas, a stock exchange | Lobbies with elevators to observation decks |

**Hidden worlds** stay hidden. Each district will get a few curious, unlabelled objects, like the mug. The plan records them only in code and in the WorldState discovery list, never on a map.

## 4. Streaming architecture

```
CityPlan (pure data, deterministic)      "what is at (x, z)?" → streets, blocks, plots, district
      │
ChunkManager (per frame)                 which chunks should exist, at which detail?
      │  ├─ queue: build nearest first, a little each frame (time-sliced, no stalls)
      │  ├─ LOD 0 (near): real building models, props, collision
      │  ├─ LOD 1 (far): cheap box silhouettes with lit-window textures
      │  └─ unload: remove + dispose GPU memory, unregister collision
      │
ChunkBuilder                             builds one chunk's meshes from CityPlan
InstancePool (shared)                    every copy of a building/prop model across ALL
                                         loaded chunks is drawn by one InstancedMesh per
                                         material: 3 building models ≈ 30 draw calls total,
                                         however many copies are on screen
```

### Detail rings (fog ends at 120 m)

| Ring | Distance from the player to the chunk's edge | What's there |
|---|---|---|
The near ring depends on the graphics preset (Low / Medium / High):

| Ring | Distance from the player to the chunk's edge | What's there |
|---|---|---|
| LOD 0 | < 65 / 85 / 110 m | Real models, props, walkable sidewalks/streets |
| LOD 1 | up to 185 / 205 / 230 m | Box silhouettes only (2–3 draw calls per chunk) |
| Unloaded | beyond 245 / 265 / 290 m | Nothing (the painted skyline covers the horizon) |

Inside LOD 0, each MegaKit building also swaps to a simplified "mid" model (about 10% of the triangles, no textures) beyond 40 m.

**Hysteresis:** chunks unload 60 m further out than the far ring, so walking back and forth across a boundary doesn't cause flicker or constant rebuilding.

### Collision

Streets and sidewalks are long rectangles in the existing walk-area system. Interiors register their own walk areas when they're built. Rooms with stairs use ramps (already working in Phase 3.5).

### Interiors

Interiors are pre-built when their chunk reaches LOD 0, so they're ready before you reach the door. Rooms beyond 60 m are hidden (Phase 3.5 already does this).

### Multiplayer-ready

- Chunks and everything in them have stable IDs (§2).
- The future server will use the same chunks for *interest management*: it sends each player only the entities in their nearby chunks.
- NPCs move to server simulation per chunk.

## 5. Visual direction and assets

The target is **cinematic stylized realism**, using CC0 (free, no-credit-needed) assets, optimized for the Quest:

| Asset | Source | Licence | Used for |
|---|---|---|---|
| **Downtown City MegaKit** (free part) | quaternius.com | CC0 | NYC-style brick/stone buildings, props (bollards, AC units, planters, manholes) |
| **Ultimate Modular Men / Women** | quaternius.com | CC0 | Pedestrians (10 city outfits), 13 shared animations |
| **Car Kit** | kenney.nl | CC0 | 12 vehicle types (re-proportioned to real-car dimensions in code) |
| Procedural (this project) | — | own | Facades for variety, interiors, park, signals, sky |

### Optimization pipeline

The pipeline uses gltf-transform:

1. merge, dedup and prune
2. resize textures to 1024 px and convert them to WebP
3. compress meshes with meshopt

Results:

- Downtown kit: **79 MB → 2.9 MB**
- Each character: **3 MB → 0.17 MB**, plus one shared 0.4 MB animation file

**Next step for memory: KTX2 GPU textures.** WebP shrinks the download, but GPU memory still holds full RGBA images. KTX2 (Basis) textures stay compressed on the GPU, saving about 4–6× memory. That needs the `toktx` tool and is planned before the city passes ~0.5 km².

## 6. Performance budgets (Quest 3, Medium preset)

| Budget | Target | Phase 3.5 (measured, start spot, software renderer) |
|---|---|---|
| Draw calls per frame | ≤ 300 | ~290 |
| Triangles per frame | ≤ 750 k | ~1.0 M (desktop High) |
| Loaded chunks | ≤ 16 at LOD 0, ≤ 40 total | n/a |
| GPU texture memory | ≤ 400 MB | well below |
| Rigged (skinned) characters animating | ≤ 12 (Medium), 6 (Low), 20 (High) | 0 |
| Chunk build time per frame | ≤ 4 ms (time-sliced) | n/a |

**Character level of detail:** only the nearest N people (N per preset) are drawn as full rigged, animated models. Everyone further away uses the cheap instanced figures. Skinned characters are the most CPU-expensive thing in a crowd.

## 7. Build order (each milestone tested and approved before the next)

| Milestone | Scope |
|---|---|
| **W1-1 (now)** | Streaming architecture; a ring of new connected blocks around Lumen Core built from the MegaKit; real people and cars; this plan |
| W1-2 | Café district to ~1 km² (x −500…500, z −500…500): more restaurants and cafés, reusable interior templates, the first **subway station** (stairs down → platform → train), first **rooftop access** |
| W1-3 | **Central Park**: lake, paths, bridges, wildlife, park hidden spots |
| W1-4 | **Entertainment**: the plaza with **animated digital billboards** (content slots for future virtual businesses: data-driven, no payments), a theatre interior |
| W1-5 | **Shopping**: multi-floor stores, escalators/elevators, in-store advertising slots |
| W1-6 | **Arts** + **Residential**: lofts, galleries, brownstone interiors, more rooftops |
| W1-7 | **Downtown** + **Financial**: towers with elevators and observation decks |
| W1-8 | **Waterfront**: river, piers, ferry, promenade |
| W1-9 | Subway network linking districts (seamless trains between stations), traffic across the whole grid, polish |

**Systems that arrive along the way:**

- traffic signals at every intersection (pooled)
- per-chunk crowds
- a reusable interior "kit"
- doors, stairs and elevators
- hidden rooms
- ad/billboard slots

**Not in scope until approved later:** new universes, full multiplayer, combat, real-money rewards or payments.

## 8. Known limitations and risks

- **Content volume.** 25 km² can't be hand-made. Most blocks are generated from rules (CityPlan) using kit buildings. Signature places are hand-built.
- **Repetition.** The free MegaKit has 3 complete building models. Variety comes from mixing in procedural facades, rotation, signs, and (planned) assembling buildings from the kit's modular wall pieces. The paid Source kit (US$14.99) would add ~200 more pieces. That's optional and your call.
- **GPU memory** until KTX2 is in place (see §5).
- **Real headset testing.** All measurements so far come from a software renderer and Meta's IWER emulator. Real Quest numbers will decide the final ring distances and crowd sizes.
