# Phase 3.5: The Living City (change log and test report)

## What changed

### Seamless café entry and the hidden mug
- Café Lumen is now built **inside** the New York world, behind its own shop front, instead of being a separate world you load into. Its door swings open as you approach (`src/worlds/common/Door.js`), and both the door's window and the shop windows show the real street. Position and scale never change as you cross the threshold.
- The café is the same `CoffeeShopWorld` code as before, run in an "embedded" mode. It can still run on its own (`?world=coffeeshop`).
- **The mug has no label, glow or hint.** Every table has the same mug (some steaming), so the right one doesn't stand out. Hovering over the real one gives only a barely visible shimmer. Clicking it, or the VR trigger, still shrinks you into Coffee World, and leaving brings you back into the café inside the street.
- Finding the mug is quietly recorded as a discovery (`app.net.state.discoveries`).

### A bigger New York
- A **second cross street** at z = 48. Both intersections have **traffic lights** that cycle green, yellow, all-red, plus **walk / don't-walk signals**, zebra crossings and stop lines.
- **Six walk-in shops** in randomly chosen ground floors: deli, bookshop, diner, office lobby, laundromat and gallery. Each is furnished and has a shopkeeper or customers.
- **Café Lumen** sits between them.
- **An apartment building** ("The Alder · 118") with a doorman, mailboxes, a 21-step staircase you actually climb, an upstairs hallway with neighbours' doors (closed), and flat 2B. The flat has a sofa, TV, bed, kitchenette and a window onto the street.
- **Open vs. closed:** every enterable place has a glowing neon **OPEN** sign. Every other shop front has its shutters down.
- **A parking lot** (bollards, stalls, pay machine, parked cars) and **a back alley** (dumpsters, crates, steam vent, a bulb over a back door).
- Snow stops falling while you're indoors.

### The park
- The park has lawns, a cross of paths, a round plaza with a fountain (falling water and its sound), eight benches, lamps, trees with fairy lights, and an iron fence with two gates.
- **Pigeons** peck about, then burst into the air, with a wing-flutter sound, when you come within about 2.5 m. They land somewhere else.
- Birdsong plays near the fountain.
- **Hidden-world candidates** (decorative for now, marked in code with `userData.hiddenWorldCandidate`): a coin at the bottom of the fountain, a birdhouse in the park's corner, and a snow globe in flat 2B.

### People and cars
- **Pathfinding:** pedestrians walk a graph of sidewalks, corners, crossings and park paths, choosing a new route at every junction.
- **Crossings:** pedestrians wait at the kerb until the walk signal is lit.
- **Avoidance:** they slow down and side-step around each other and around you.
- **Joggers, and people sitting** on benches, booth seats, stools and a sofa.
- Cars **stop at red lights**, keep their distance, stop for you, and show **brake lights** whenever they slow or stand.
- **Rigged GLB characters** (when you add them; see ASSETS.md) automatically use their Walk, Run, Idle and Sit animations.

### Walking: floors, stairs, walls
- Walkable areas can now be at different heights, and **ramps** make stairs work (`floorOf()` in `BaseWorld.js`). This works on desktop and with VR smooth locomotion.
- The VR teleport arc now stops at walls, so you can't teleport through a building into a room.

### MMO foundations
- See [ARCHITECTURE-MMO.md](ARCHITECTURE-MMO.md): IDs, zones, protocol, entity registry, network adapter (offline), remote avatars, NPC IDs, interactions, inventory, persistent world state and combat stubs.
- There are **no payments, no currency, and nothing for sale.**

### Performance work
- **Spatial partitioning:** the city is built in ~40 m chunks, so whole chunks are culled when they're out of view.
- **Distance activation:** rooms more than 60 m away are hidden and not updated.
- **Fewer draw calls:**
  - steam: 1 draw call per plume (was 1 per puff)
  - decoy mugs: merged into 2 meshes
  - doors: 2 draw calls each
  - each intersection's lamps: 1 mesh, recoloured as lights change
  - sidewalks and cross streets: merged
  - the café's people join the street crowd
- **Memory:** a NYC → Coffee World → NYC round trip shows a flat GPU memory count (231 geometries / 102 textures each time).

## How it was tested

**All testing so far is simulated. Nothing has been tested on a real headset yet.**

| Test | How | Result |
|---|---|---|
| Builds | `vite build` | ✅ |
| Desktop: no console errors | Headless Chrome (software GPU), New York, café, Coffee World | ✅ none |
| Walking into every room | A scripted walker steps 5 cm at a time through the collision system: sidewalk → door → inside → back out, for the café, all six shops, the apartment (up the stairs → hallway → flat 2B → back down), the park gates, the lot and the alley | ✅ all reachable |
| Keyboard walk into the café | Holding W in the browser | ✅ the door swings open (0.92 after ~1 s) |
| Hidden mug | The portal has no label/hint; enter it → Coffee World → bubble → back in the café | ✅ |
| VR (simulated) | Meta's IWER emulator pretending to be a **Quest 3**, in headless Chrome: left stick walks through the café door, and up the apartment stairs (height rises 0 → 1.9 m in the test window) | ✅ |
| Network authority | `?bots=3`: three remote avatars drawn from snapshots. A 30 m cheat-jump is corrected by the local server. The mug discovery is saved to localStorage. | ✅ |
| Memory leaks | 3 round trips NYC ⇄ Coffee World | ✅ flat |

**Draw calls at the starting spot** (from the renderer's own counter, software GPU):

| Preset | Draw calls per frame | Includes |
|---|---|---|
| Low | ~200 | no shadows |
| Medium (VR default) | ~290 | the moon's shadow pass |

Frame rates in the software-GPU test machine are meaningless (about 2 fps) and say nothing about a Quest. **Please test on the headset:** walk in and out of the café, climb the apartment stairs, visit the park, and see whether it holds a smooth frame rate. If it struggles, choose **Low** (right-stick click).

## Known limitations
- Pedestrians don't enter the shops; shopkeepers and customers inside stand or sit still.
- Cars drive straight through each junction; they don't turn.
- In the apartment, only flat 2B opens; 2A and 2C are closed doors. The office lobby is a single ground-floor room (no lift ride).
- External GLB models are supported but **none have been imported or tested yet**; see ASSETS.md for the exact downloads.
