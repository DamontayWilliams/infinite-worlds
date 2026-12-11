import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

/**
 * Pedestrians: people walking, jogging, sitting and standing around the city.
 *
 * HOW THEY FIND THEIR WAY — a "path graph":
 *   The world gives us a list of points ("nodes": street corners, park gates,
 *   path junctions) and the straight walkways between them ("edges"). Each
 *   walker is always on one edge, heading to its end node; when they arrive
 *   they pick another edge leading on from there. That's real pathfinding
 *   in its simplest form — the same idea big games use, just with fewer nodes.
 *
 *   Edges that cross a road are marked `cross: 'z'` (crossing a road whose
 *   cars drive along z) with the intersection's `signal`. Walkers wait at the
 *   kerb until the "walk" light is on, then cross.
 *
 * AVOIDANCE: walkers look a couple of metres ahead; if another person (or
 * you) is in the way they slow down and drift to one side to pass.
 *
 * DRAWING: procedural figures — a long winter coat, head, hair or a hat,
 * arms and legs that swing. Every body part is one InstancedMesh shared by
 * the whole crowd, so 50 people cost ~6 draw calls. If CC0 rigged characters
 * are listed in public/assets/manifest.json (see ASSETS.md) they're used
 * instead, playing their own Walk / Run / Idle / Sit animations.
 */
const COATS = [0x2a2e38, 0x4a2c24, 0x1e2a24, 0x5a5048, 0x6b1e22, 0x22252b, 0x7a6a52, 0x2c3a52, 0x3a3030];
const JOGGER = [0x2a6aa0, 0xc23b3b, 0x3a8a4a, 0x1a1c22, 0x8a4ab0];
const SKIN = [0xf1c8a8, 0xd9a882, 0xb07a55, 0x8a5a3a, 0x5e3b26];
const HAIR = [0x1a1410, 0x3a2618, 0x6a4a2a, 0xb89a6a, 0x2a2a2a];
const AXIS_X = new THREE.Vector3(1, 0, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const RESPAWN_DISTANCE = 28; // people only vanish / appear this far from you

export class Pedestrians {
  /**
   * @param graph    { nodes: [{x, z}], edges: [[a, b, { cross, signal }?]] } — may be null
   * @param count    how many people walk the graph (a share of them jog)
   * @param idlers   [{ x, z, y?, facing }]            people standing still
   * @param sitters  [{ x, z, y?, facing }]            people sitting (benches, stools)
   */
  constructor({ graph = null, count = 0, joggerShare = 0.12, idlers = [], sitters = [], rng, glbs = [], rigged = null, castShadow, groundAt = null }) {
    this.group = new THREE.Group();
    this.group.name = 'Pedestrians';
    this.rng = rng;
    this.people = [];
    // groundAt(x, z) → height of the ground there (sidewalks are 15 cm above
    // the road). Without it everyone walks at road level and sinks into curbs.
    this.groundAt = groundAt || (() => 0);
    this.graph = graph ? prepareGraph(graph) : null;

    const person = (extra) => ({
      x: 0, y: 0, z: 0, facing: 0, speed: 0, phase: rng.range(0, 6),
      height: rng.range(1.6, 1.88), build: rng.range(0.9, 1.12),
      coat: rng.pick(COATS), skin: rng.pick(SKIN), hair: rng.pick(HAIR), hat: rng.chance(0.35),
      gait: 'stand', offset: 0, ...extra,
    });

    if (this.graph && this.graph.walkable.length) {
      for (let i = 0; i < count; i++) {
        const jogger = rng.chance(joggerShare);
        const p = person({
          gait: jogger ? 'run' : 'walk',
          cruise: jogger ? rng.range(2.6, 3.2) : rng.range(1.0, 1.5),
          keepRight: rng.range(0.2, 0.45),
        });
        if (jogger) {
          p.coat = rng.pick(JOGGER);
          p.hat = false;
        }
        this.#placeOnRandomEdge(p, null);
        this.people.push(p);
      }
    }
    for (const it of idlers) this.people.push(person({ x: it.x, y: it.y ?? this.groundAt(it.x, it.z), z: it.z, facing: it.facing, gait: 'stand', hat: rng.chance(0.3) }));
    for (const it of sitters) this.people.push(person({ x: it.x, y: it.y || 0, z: it.z, facing: it.facing, gait: 'sit' }));

    if (glbs.length) this.#buildFromGLB(glbs, rng, castShadow);
    else this.#buildProcedural(castShadow);
    if (rigged && rigged.characters.length && this.meshes) this.#buildRigged(rigged, castShadow);
    this.update(0, 0, null);
  }

  // ------------------------------------------------------------ path graph

  /** Put a walker somewhere along a random (non-crossing) edge, optionally far from the player. */
  #placeOnRandomEdge(p, player) {
    const g = this.graph;
    let edge = this.rng.pick(g.walkable);
    for (let tries = 0; player && tries < 12; tries++) {
      const mid = g.nodes[edge.a];
      const mid2 = g.nodes[edge.b];
      const mx = (mid.x + mid2.x) / 2 - player.x;
      const mz = (mid.z + mid2.z) / 2 - player.z;
      if (Math.hypot(mx, mz) > RESPAWN_DISTANCE) break;
      edge = this.rng.pick(g.walkable);
    }
    const forward = this.rng.chance(0.5);
    this.#startEdge(p, forward ? edge.a : edge.b, edge);
    p.t = this.rng.range(0, edge.len);
    p.offset = p.keepRight;
  }

  #startEdge(p, fromNode, edge) {
    const g = this.graph;
    p.from = fromNode;
    p.to = edge.a === fromNode ? edge.b : edge.a;
    p.edge = edge;
    p.t = 0;
    const A = g.nodes[p.from];
    const B = g.nodes[p.to];
    p.hx = (B.x - A.x) / edge.len;
    p.hz = (B.z - A.z) / edge.len;
    p.waiting = !!edge.cross; // crossings: check the light before stepping off the kerb
  }

  /** Arrived at a node: choose where to go next. */
  #arrive(p, player) {
    const g = this.graph;
    const options = g.adj[p.to].filter((e) => e !== p.edge);
    if (options.length === 0) {
      // A dead end (the edge of the map). If you can't see it, the person
      // "leaves" and someone new arrives elsewhere; otherwise they turn round.
      const here = g.nodes[p.to];
      if (player && Math.hypot(here.x - player.x, here.z - player.z) > RESPAWN_DISTANCE) {
        this.#placeOnRandomEdge(p, player);
        p.t = 0;
        return;
      }
      this.#startEdge(p, p.to, p.edge);
      return;
    }
    // Joggers avoid stopping at crossings when they can.
    let pick = this.rng.pick(options);
    if (p.gait === 'run' && pick.cross && options.length > 1 && this.rng.chance(0.7)) pick = this.rng.pick(options.filter((e) => !e.cross)) || pick;
    this.#startEdge(p, p.to, pick);
  }

  // ---------------------------------------------------------------- update

  update(dt, t, player) {
    const g = this.graph;
    const walkers = this.people.filter((p) => p.edge);
    for (const p of walkers) {
      if (p.waiting) {
        const sig = p.edge.signal;
        if (!sig || sig.canWalk(p.edge.cross)) p.waiting = false;
        else {
          p.speed = 0;
          p.phase += dt * 0.8;
          continue;
        }
      }
      // ---- look ahead: slow down and drift aside for people in the way
      let slow = 1;
      let push = 0;
      const look = p.gait === 'run' ? 3.2 : 2.2;
      const check = (ox, oz, radius) => {
        const dx = ox - p.x;
        const dz = oz - p.z;
        const ahead = dx * p.hx + dz * p.hz;
        if (ahead < -0.3 || ahead > look) return;
        const side = dx * -p.hz + dz * p.hx; // + = to my right
        if (Math.abs(side) > radius) return;
        slow = Math.min(slow, ahead < 0.9 ? 0.25 : 0.6);
        push += side > 0 ? -0.9 : 0.9; // step to the other side
      };
      for (const q of this.people) if (q !== p && Math.abs(q.x - p.x) < look && Math.abs(q.z - p.z) < look) check(q.x, q.z, 0.75);
      if (player) check(player.x, player.z, 0.95);

      const goal = THREE.MathUtils.clamp(p.keepRight + push, -1.1, 1.1);
      p.offset += (goal - p.offset) * Math.min(1, dt * 2.2);
      const want = p.cruise * slow;
      p.speed += (want - p.speed) * Math.min(1, dt * 3);
      p.t += p.speed * dt;
      if (p.t >= p.edge.len) {
        const over = p.t - p.edge.len;
        this.#arrive(p, player);
        if (!p.waiting) p.t = Math.min(over, p.edge.len);
      }
      const A = g.nodes[p.from];
      // Keep right = offset to the walker's right-hand side ((-hz, hx) is "right" here).
      p.x = A.x + p.hx * p.t - p.hz * p.offset;
      p.z = A.z + p.hz * p.t + p.hx * p.offset;
      p.facing = Math.atan2(p.hx, p.hz);
      // Step up onto / down off the curb quickly but not instantly.
      const ground = this.groundAt(p.x, p.z);
      p.y += (ground - p.y) * Math.min(1, dt * 14);
      p.phase += dt * p.speed * (p.gait === 'run' ? 3.4 : 5.2);
    }
    for (const p of this.people) if (!p.edge) p.phase += dt * 0.8; // gentle idle sway

    if (this.slots) this.#updateRigged(dt, player);
    if (this.meshes) this.#writeInstances();
    else this.#updateGLB(dt);
  }

  // ------------------------------------------------------ rigged (near) LOD

  /**
   * Level of detail for people: the nearest few (rigged.max, set by the
   * graphics preset) are drawn as real animated characters (CC0 Quaternius
   * models). Everyone further away stays a cheap instanced figure. Animated
   * skinned characters are the most expensive thing in a crowd, so we keep a
   * fixed pool of them and hand them to whoever is closest.
   */
  #buildRigged({ characters, clips, max = 10, distance = 26 }, castShadow) {
    this.rigDistance = distance;
    const looks = Math.max(1, Math.min(characters.length, Math.ceil(max / 2)));
    this.people.forEach((p, i) => (p.look = i % looks));
    this.slots = [];
    for (let k = 0; k < max; k++) {
      const c = characters[k % looks];
      const obj = SkeletonUtils.clone(c.template);
      obj.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = castShadow;
          o.frustumCulled = false;
        }
      });
      const holder = new THREE.Group();
      holder.add(obj);
      holder.visible = false;
      this.group.add(holder);
      const mixer = new THREE.AnimationMixer(obj);
      const actions = {};
      for (const [gait, clip] of Object.entries(clips)) if (clip) actions[gait] = mixer.clipAction(clip);
      this.slots.push({ look: k % looks, holder, mixer, actions, current: null, person: null, height: c.height, footLift: c.footLift || 0 });
    }
    this.assignTimer = 0;
  }

  #assignRigged(player) {
    const slots = this.slots;
    for (const s of slots) s.wanted = null;
    if (player) {
      // Nearest people first (not sitters: their pose is drawn by the simple figures).
      const near = this.people
        .filter((p) => p.gait !== 'sit')
        .map((p) => ({ p, d: Math.hypot(p.x - player.x, p.z - player.z) + Math.abs((p.y || 0) - player.y) * 3 }))
        .filter((e) => e.d < this.rigDistance)
        .sort((a, b) => a.d - b.d);
      for (const { p } of near) {
        // Keep the slot a person already has; otherwise take a free one with their look.
        const own = slots.find((s) => s.person === p && !s.wanted);
        const slot = own || slots.find((s) => !s.wanted && s.look === p.look && (!s.person || !near.some((e) => e.p === s.person)));
        if (slot) slot.wanted = p;
      }
    }
    for (const p of this.people) p.rigged = null;
    for (const s of slots) {
      if (s.person !== s.wanted) {
        s.person = s.wanted;
        s.current?.stop();
        s.current = null;
      }
      s.holder.visible = !!s.person;
      if (s.person) s.person.rigged = s;
    }
  }

  #updateRigged(dt, player) {
    this.assignTimer -= dt;
    if (this.assignTimer <= 0) {
      this.assignTimer = 0.4;
      this.#assignRigged(player);
    }
    for (const s of this.slots) {
      const p = s.person;
      if (!p) continue;
      const gait = p.waiting || !p.edge ? 'idle' : p.gait === 'run' ? 'run' : 'walk';
      const action = s.actions[gait] || s.actions.idle;
      if (action && s.current !== action) {
        action.reset().fadeIn(s.current ? 0.25 : 0).play();
        s.current?.fadeOut(0.25);
        s.current = action;
      }
      // Match the stride to the walking speed so feet don't slide.
      if (action) action.timeScale = gait === 'walk' ? Math.max(0.3, p.speed / 1.25) : gait === 'run' ? Math.max(0.5, p.speed / 3.0) : 1;
      const scale = p.height / s.height;
      // footLift: this character's walk cycle dips its soles below its origin.
      s.holder.position.set(p.x, (p.y || 0) + s.footLift * scale, p.z);
      s.holder.rotation.y = p.facing;
      s.holder.scale.setScalar(scale);
      s.mixer.update(dt);
    }
  }

  // --------------------------------------------------------------- drawing

  #buildProcedural(castShadow) {
    const n = this.people.length;
    // A coat: a lathe (spun profile) that flares slightly towards the hem.
    const coatGeo = new THREE.LatheGeometry(
      [[0, 0], [0.2, 0.02], [0.215, 0.3], [0.2, 0.62], [0.205, 0.72], [0.15, 0.8], [0.07, 0.83], [0, 0.83]].map(([x, y]) => new THREE.Vector2(x, y)),
      14
    );
    coatGeo.scale(1, 1, 0.72); // people are narrower front-to-back
    const headGeo = new THREE.SphereGeometry(0.105, 14, 10);
    headGeo.scale(0.9, 1.08, 0.95);
    const hairGeo = new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const hatGeo = new THREE.CylinderGeometry(0.1, 0.12, 0.12, 14);
    hatGeo.translate(0, 0.08, 0);
    const legGeo = new THREE.CapsuleGeometry(0.065, 0.62, 4, 8);
    legGeo.translate(0, -0.37, 0); // pivot at the hip
    const armGeo = new THREE.CapsuleGeometry(0.055, 0.5, 4, 8);
    armGeo.translate(0, -0.3, 0); // pivot at the shoulder

    const mat = (rough) => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: rough });
    this.meshes = {
      coat: new THREE.InstancedMesh(coatGeo, mat(0.9), n),
      head: new THREE.InstancedMesh(headGeo, mat(0.6), n),
      hair: new THREE.InstancedMesh(hairGeo, mat(0.8), n),
      hat: new THREE.InstancedMesh(hatGeo, mat(0.8), n),
      legs: new THREE.InstancedMesh(legGeo, mat(0.85), n * 2),
      arms: new THREE.InstancedMesh(armGeo, mat(0.9), n * 2),
    };
    const c = new THREE.Color();
    this.people.forEach((p, i) => {
      this.meshes.coat.setColorAt(i, c.set(p.coat));
      this.meshes.head.setColorAt(i, c.set(p.skin));
      this.meshes.hair.setColorAt(i, c.set(p.hair));
      this.meshes.hat.setColorAt(i, c.set(p.hat ? 0x1a1a1e : p.hair));
      const legs = p.gait === 'run' ? 0x2a2c34 : 0x1a1c22;
      this.meshes.legs.setColorAt(i * 2, c.set(legs));
      this.meshes.legs.setColorAt(i * 2 + 1, c.set(legs));
      this.meshes.arms.setColorAt(i * 2, c.set(p.coat).multiplyScalar(0.9));
      this.meshes.arms.setColorAt(i * 2 + 1, c.set(p.coat).multiplyScalar(0.9));
    });
    for (const mesh of Object.values(this.meshes)) {
      mesh.castShadow = castShadow;
      mesh.frustumCulled = false;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.group.add(mesh);
    }
    // Scratch objects reused every frame (no garbage for the collector).
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._qLimb = new THREE.Quaternion();
    this._qa = new THREE.Quaternion();
    this._qLean = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._base = new THREE.Vector3();
  }

  #buildFromGLB(glbs, rng, castShadow) {
    for (const p of this.people) {
      const src = rng.pick(glbs);
      const obj = SkeletonUtils.clone(src.scene);
      const box = new THREE.Box3().setFromObject(obj);
      const s = p.height / Math.max(0.01, box.getSize(new THREE.Vector3()).y);
      obj.scale.setScalar(s);
      obj.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = castShadow;
          o.frustumCulled = false;
        }
      });
      const holder = new THREE.Group();
      holder.add(obj);
      this.group.add(holder);
      p.object = holder;
      p.mixer = new THREE.AnimationMixer(obj);
      const clips = src.animations;
      const find = (re) => clips.find((a) => re.test(a.name));
      p.actions = {};
      for (const [gait, re] of [['walk', /walk/i], ['run', /run|jog/i], ['stand', /idle|stand/i], ['sit', /sit/i]]) {
        const clip = find(re) || (gait === 'run' ? find(/walk/i) : null) || clips[0];
        if (clip) p.actions[gait] = p.mixer.clipAction(clip);
      }
      p.current = null;
    }
  }

  #updateGLB(dt) {
    for (const p of this.people) {
      const gait = p.waiting ? 'stand' : p.gait;
      const action = p.actions[gait];
      if (action && p.current !== action) {
        action.reset().fadeIn(0.3).play();
        p.current?.fadeOut(0.3);
        p.current = action;
      }
      p.object.position.set(p.x, p.y, p.z);
      p.object.rotation.y = p.facing;
      p.mixer.update(dt);
    }
  }

  #writeInstances() {
    const { _m: m, _q: q, _qLimb: qLimb, _qa: qa, _qLean: qLean, _v: v, _s: sc, _base: base } = this;
    const X = AXIS_X;
    const Y = THREE.Object3D.DEFAULT_UP;
    this.people.forEach((p, i) => {
      if (p.rigged) {
        // Drawn as a real character right now: hide the simple figure.
        for (const mesh of [this.meshes.coat, this.meshes.head, this.meshes.hair, this.meshes.hat]) mesh.setMatrixAt(i, ZERO);
        for (const k of [i * 2, i * 2 + 1]) {
          this.meshes.legs.setMatrixAt(k, ZERO);
          this.meshes.arms.setMatrixAt(k, ZERO);
        }
        return;
      }
      const h = p.height / 1.75; // scale everything to this person's height
      const gait = p.waiting ? 'stand' : p.gait;
      const moving = gait === 'walk' || gait === 'run';
      const run = gait === 'run';
      const sit = gait === 'sit';
      q.setFromAxisAngle(Y, p.facing);
      if (run) q.multiply(qLean.setFromAxisAngle(X, 0.12)); // lean into the run
      const swing = moving ? Math.sin(p.phase) : 0;
      const bob = moving ? Math.abs(Math.cos(p.phase)) * (run ? 0.07 : 0.03) : Math.sin(p.phase) * 0.005;
      base.set(p.x, p.y, p.z);
      const local = (x, y, z) => v.set(x, y, z).applyQuaternion(q).add(base);

      // Sitting: hips at seat height, the coat only covers the body.
      const hip = sit ? 0.5 : 0.78 * h + bob; // a bench seat is ~0.5 m high
      // Joggers wear a short jacket instead of a long coat.
      const coatBase = sit ? hip - 0.03 : run ? hip - 0.02 : hip - 0.16 * h;
      const coatH = sit ? 0.86 : run ? 0.8 : 1;
      sc.set(p.build * h, h * coatH, p.build * h);
      m.compose(local(0, coatBase, 0), q, sc);
      this.meshes.coat.setMatrixAt(i, m);
      sc.setScalar(h);
      const headY = coatBase + 0.83 * h * coatH + 0.11 * h;
      m.compose(local(0, headY, 0), q, sc);
      this.meshes.head.setMatrixAt(i, m);
      m.compose(local(0, headY + 0.015 * h, -0.006), q, sc);
      this.meshes.hair.setMatrixAt(i, m);
      m.compose(local(0, p.hat ? headY + 0.06 * h : headY - 50, 0), q, sc);
      this.meshes.hat.setMatrixAt(i, m);

      for (const side of [-1, 1]) {
        const k = i * 2 + (side > 0 ? 1 : 0);
        // Legs swing opposite each other; arms opposite the legs. Seated:
        // legs angled forward to the floor, hands resting on the lap.
        const legAngle = sit ? -1.05 + side * 0.04 : swing * (run ? 0.8 : 0.45) * side;
        qLimb.copy(q).multiply(qa.setFromAxisAngle(X, legAngle));
        m.compose(local(side * 0.09 * p.build * h, hip, sit ? 0.06 : 0), qLimb, sc.setScalar(h));
        this.meshes.legs.setMatrixAt(k, m);
        const armAngle = sit ? -0.55 : -swing * (run ? 0.9 : 0.38) * side + (moving ? (run ? -0.35 : 0) : 0.05);
        qLimb.copy(q).multiply(qa.setFromAxisAngle(X, armAngle));
        m.compose(local(side * 0.23 * p.build * h, coatBase + 0.7 * h * coatH, 0), qLimb, sc.setScalar(h));
        this.meshes.arms.setMatrixAt(k, m);
      }
    });
    for (const mesh of Object.values(this.meshes)) mesh.instanceMatrix.needsUpdate = true;
  }

  /** People standing still are obstacles; walkers step around you instead. */
  idleObstacles() {
    return this.people.filter((p) => p.gait === 'stand').map((p) => ({ x: p.x, z: p.z, r: 0.35, y: p.y }));
  }
}

/** Measure edges and build the "who connects to whom" lists. */
function prepareGraph({ nodes, edges }) {
  const adj = nodes.map(() => []);
  const list = edges.map(([a, b, opts = {}]) => {
    const e = { a, b, len: Math.max(0.01, Math.hypot(nodes[b].x - nodes[a].x, nodes[b].z - nodes[a].z)), cross: opts.cross || null, signal: opts.signal || null };
    adj[a].push(e);
    adj[b].push(e);
    return e;
  });
  return { nodes, adj, edges: list, walkable: list.filter((e) => !e.cross) };
}
