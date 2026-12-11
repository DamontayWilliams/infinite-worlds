import * as THREE from 'three';

/**
 * VRControls — Meta Quest (and other WebXR) controller input.
 *
 *   Trigger at a portal ......... enter it
 *   Trigger elsewhere (hold) .... aim a teleport arc; release to jump
 *   Right stick forward (hold) .. same teleport arc, release to jump
 *   Right stick left / right .... snap turn 30°
 *   Left stick .................. walk smoothly in the direction you're looking
 *   Left stick up, up again ..... (double push) run — until you let go of the stick
 *   X ........................... switch smooth walking off/on (teleport-only mode)
 *   Click left stick ............ comfort vignette on/off (narrows vision while moving)
 *   Click right stick ........... graphics quality: low → medium → high
 *   B or Y ...................... go back to the previous world
 *
 * Both styles are available at once: glide with the stick, or teleport when
 * you want to cover distance quickly. While you glide, a soft vignette dims the
 * edges of your view (see core/ComfortVignette.js) to keep it comfortable.
 * Snap turning stays the default for turning, because smooth *turning* is the
 * single biggest cause of VR discomfort.
 */
const SNAP_ANGLE = THREE.MathUtils.degToRad(30);
const ARC_SEGMENTS = 32;

export class VRControls {
  constructor({ app }) {
    this.app = app;
    this.renderer = app.renderer;
    this.player = app.player;
    this.smoothLocomotion = true; // fluent thumbstick movement, on by default
    this.smoothSpeed = 2.0; // metres per second — a brisk walk
    this.runMultiplier = 2.4; // double-push the stick to run (~4.8 m/s)
    this.running = false;
    this.lastPushUp = -1; // time of the previous "push up" on the left stick
    this.stickWasUp = false;
    this.clock = 0;
    this.currentSpeed = 0; // how fast the stick is moving you (drives the vignette)

    this.controllers = [];
    this.raycaster = new THREE.Raycaster();
    this._m = new THREE.Matrix4();
    this._o = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();

    this.marker = this.#createMarker();
    app.scene.add(this.marker);

    for (let i = 0; i < 2; i++) this.#setupController(i);
  }

  #setupController(index) {
    const controller = this.renderer.xr.getController(index);
    const grip = this.renderer.xr.getControllerGrip(index);
    this.player.rig.add(controller);
    this.player.rig.add(grip);

    const state = {
      index,
      controller,
      grip,
      handedness: 'none',
      gamepad: null,
      ray: this.#createRay(),
      arc: this.#createArc(),
      aiming: false, // teleport arc visible
      aimSource: null, // 'trigger' | 'stick'
      teleportPoint: null,
      snapReady: true,
      prevButtons: [],
    };
    controller.add(state.ray);
    this.app.scene.add(state.arc);
    grip.add(this.#createControllerModel());
    controller.visible = false;
    grip.visible = false;

    controller.addEventListener('connected', (e) => {
      state.handedness = e.data.handedness || 'none';
      state.gamepad = e.data.gamepad || null;
      controller.visible = true;
      grip.visible = true;
    });
    controller.addEventListener('disconnected', () => {
      state.gamepad = null;
      controller.visible = false;
      grip.visible = false;
      this.app.portals.setHover(this.#pointerId(state), null);
      this.#stopAim(state, false);
    });

    controller.addEventListener('selectstart', () => {
      const portal = this.app.portals.getHover(this.#pointerId(state));
      if (portal) {
        this.app.enterPortal(portal);
      } else {
        state.aiming = true;
        state.aimSource = 'trigger';
      }
    });
    controller.addEventListener('selectend', () => {
      if (state.aimSource === 'trigger') this.#stopAim(state, true);
    });

    this.controllers.push(state);
  }

  #pointerId(state) {
    return state.handedness === 'left' ? 'left' : state.handedness === 'right' ? 'right' : `c${state.index}`;
  }

  update(dt) {
    if (!this.player.inVR) return;
    this.clock += dt;
    this.currentSpeed = 0;
    for (const state of this.controllers) {
      if (!state.controller.visible) continue;
      this.#updatePointer(state);
      this.#updateGamepad(state, dt);
      if (state.aiming) this.#updateArc(state);
    }
    this.app.vignette?.update(dt, this.currentSpeed);
  }

  /** Point the laser and highlight any portal it touches. */
  #updatePointer(state) {
    const { controller } = state;
    this._m.identity().extractRotation(controller.matrixWorld);
    this._o.setFromMatrixPosition(controller.matrixWorld);
    this._d.set(0, 0, -1).applyMatrix4(this._m);

    const hit = this.app.portals.raycastFrom(this._o, this._d, 40);
    const portal = state.aiming ? null : hit?.portal || null;
    this.app.portals.setHover(this.#pointerId(state), portal);

    const length = portal ? hit.distance : 4;
    state.ray.scale.z = length;
    state.ray.material.color.set(portal ? 0xffe2b0 : 0xffffff);
    state.ray.material.opacity = portal ? 0.9 : 0.35;
    state.ray.visible = !state.aiming;
  }

  #updateGamepad(state, dt) {
    const gp = state.gamepad;
    if (!gp) return;
    // xr-standard mapping: axes[2], axes[3] = thumbstick; buttons[4] = A/X; buttons[5] = B/Y.
    const sx = gp.axes[2] ?? 0;
    const sy = gp.axes[3] ?? 0;
    const pressed = (i) => !!gp.buttons[i]?.pressed;
    const justPressed = (i) => pressed(i) && !state.prevButtons[i];

    if (state.handedness === 'right') {
      // Snap turn: flick left/right, then return to centre before the next turn.
      if (state.snapReady && Math.abs(sx) > 0.7) {
        this.player.snapTurn(sx > 0 ? -SNAP_ANGLE : SNAP_ANGLE);
        state.snapReady = false;
      } else if (Math.abs(sx) < 0.3) {
        state.snapReady = true;
      }
      // Stick forward = aim teleport, release = go.
      if (sy < -0.6 && Math.abs(sx) < 0.5 && !state.aiming) {
        state.aiming = true;
        state.aimSource = 'stick';
      } else if (state.aimSource === 'stick' && sy > -0.3) {
        this.#stopAim(state, true);
      }
    }

    if (state.handedness === 'right' && justPressed(4) && !this.app.transitions.busy) {
      // A button: jump.
      this.player.jump();
    }

    if (state.handedness === 'right' && justPressed(3)) {
      // Right stick click: cycle graphics quality.
      const order = ['low', 'medium', 'high'];
      const next = order[(order.indexOf(this.app.graphics.presetName) + 1) % order.length];
      this.app.setGraphics(next);
      this.app.notify(`Graphics: ${next}`);
    }

    if (state.handedness === 'left') {
      if (justPressed(4)) {
        this.smoothLocomotion = !this.smoothLocomotion;
        this.app.settings.set('smoothLocomotion', this.smoothLocomotion);
        this.app.notify(this.smoothLocomotion ? 'Smooth walking on' : 'Teleport only');
        this.#flashHint(state, this.smoothLocomotion ? 0x9fe0a8 : 0xffd9a0);
      }
      if (justPressed(3)) {
        // Left stick click: comfort vignette (narrowed vision while moving).
        const on = !this.app.settings.get('vignette');
        this.app.settings.set('vignette', on);
        this.app.notify(on ? 'Comfort vignette on' : 'Comfort vignette off');
      }
      // Double push-up to run: two pushes forward within 0.45 s. Running stops
      // when you let the stick return to the middle.
      const up = sy < -0.75;
      if (up && !this.stickWasUp) {
        if (this.clock - this.lastPushUp < 0.45) {
          if (!this.running) this.app.notify('Running');
          this.running = true;
        }
        this.lastPushUp = this.clock;
      }
      this.stickWasUp = up;
      if (Math.hypot(sx, sy) < 0.2) this.running = false;
      // While a world transition is playing, hold still (it'd feel odd to drift).
      const travelling = this.app.transitions.busy;
      if (this.smoothLocomotion && !travelling && (Math.abs(sx) > 0.15 || Math.abs(sy) > 0.15)) {
        // Ease in from the dead zone so small pushes give slow, precise steps.
        const mag = Math.min(1, (Math.hypot(sx, sy) - 0.15) / 0.85);
        const k = (mag * mag) / Math.max(1e-3, Math.hypot(sx, sy));
        const mx = sx * k;
        const my = sy * k;
        const speed = this.smoothSpeed * (this.running ? this.runMultiplier : 1);
        this.currentSpeed = Math.hypot(mx, my) * speed;
        const fwd = this.player.getForward(this._fwd);
        const right = this._right.crossVectors(fwd, THREE.Object3D.DEFAULT_UP);
        const rig = this.player.rig.position;
        rig.addScaledVector(fwd, -my * speed * dt);
        rig.addScaledVector(right, mx * speed * dt);
        // Keep the *head* out of walls: constrain it, then move the rig by the correction.
        const world = this.app.worlds.current;
        if (world) {
          const head = this.player.getHeadPosition(new THREE.Vector3());
          const fixed = world.constrain(head.clone(), 0.3, this.player.floorUnderY);
          rig.x += fixed.x - head.x;
          rig.z += fixed.z - head.z;
          rig.y = world.floorY + this.player.jumpY; // follow floors up and down stairs (plus any jump)
        }
      }
    }

    if (justPressed(5)) this.app.worlds.back();

    state.prevButtons = gp.buttons.map((b) => b.pressed);
  }

  /** Throw a curved arc from the controller and see where it lands. */
  #updateArc(state) {
    const surfaces = this.app.worlds.current?.teleportSurfaces || [];
    const { controller, arc } = state;
    this._m.identity().extractRotation(controller.matrixWorld);
    const pos = new THREE.Vector3().setFromMatrixPosition(controller.matrixWorld);
    const vel = new THREE.Vector3(0, 0, -1).applyMatrix4(this._m).multiplyScalar(7);
    const gravity = -9.8;
    const step = 0.05;
    const positions = arc.geometry.attributes.position;

    let landed = null;
    let count = 0;
    const next = new THREE.Vector3();
    const seg = new THREE.Vector3();
    positions.setXYZ(count++, pos.x, pos.y, pos.z);

    for (let i = 1; i < ARC_SEGMENTS && !landed; i++) {
      vel.y += gravity * step;
      next.copy(pos).addScaledVector(vel, step);
      seg.subVectors(next, pos);
      const len = seg.length();
      this.raycaster.set(pos, seg.normalize());
      this.raycaster.far = len;
      const blockers = this.app.worlds.current?.occluders || [];
      const hit = this.raycaster.intersectObjects(blockers.length ? surfaces.concat(blockers) : surfaces, false)[0];
      if (hit && !surfaces.includes(hit.object)) {
        // The arc hit a wall: it stops there (no teleporting through buildings).
        positions.setXYZ(count++, hit.point.x, hit.point.y, hit.point.z);
        break;
      }
      if (hit) {
        const normalY = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).y : 1;
        if (normalY > 0.6) {
          // Only accept spots inside the walkable area (not inside a wall or table).
          const world = this.app.worlds.current;
          const probe = hit.point.clone();
          if (!world || world.constrain(probe.clone()).distanceTo(probe) < 0.01) landed = probe;
        }
        next.copy(hit.point);
      }
      positions.setXYZ(count++, next.x, next.y, next.z);
      pos.copy(next);
    }
    positions.needsUpdate = true;
    arc.geometry.setDrawRange(0, count);
    arc.visible = true;
    arc.material.color.set(landed ? 0xffd9a0 : 0xff7a6a);

    state.teleportPoint = landed;
    this.marker.visible = !!landed;
    if (landed) this.marker.position.copy(landed).add(new THREE.Vector3(0, 0.01, 0));
  }

  async #stopAim(state, commit) {
    const point = state.teleportPoint;
    state.aiming = false;
    state.aimSource = null;
    state.teleportPoint = null;
    state.arc.visible = false;
    this.marker.visible = this.controllers.some((c) => c.aiming && c.teleportPoint);
    if (commit && point) {
      // A very quick blink hides the jump — far more comfortable than sliding.
      await this.app.transitions.run(() => this.player.teleportTo(point), {
        outDuration: 0.1,
        inDuration: 0.15,
      });
    }
  }

  /** Toasts are invisible in a headset, so blink the controller tip instead. */
  #flashHint(state, color) {
    const tip = state.grip.children[0]?.children[1];
    if (!tip) return;
    tip.material.color.set(color);
    clearTimeout(state.hintTimer);
    state.hintTimer = setTimeout(() => tip.material.color.set(0xffd9a0), 900);
  }

  // ------------------------------------------------------------------ visuals

  #createRay() {
    const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
    const material = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, fog: false });
    const line = new THREE.Line(geometry, material);
    line.name = 'ControllerRay';
    return line;
  }

  #createArc() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_SEGMENTS * 3), 3));
    const material = new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.85, fog: false });
    const arc = new THREE.Line(geometry, material);
    arc.frustumCulled = false;
    arc.visible = false;
    return arc;
  }

  #createMarker() {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.28, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.8, fog: false })
    );
    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.06, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.6, fog: false })
    );
    group.add(ring, dot);
    group.visible = false;
    return group;
  }

  /** A simple stand-in controller shape, so we don't need to download models. */
  #createControllerModel() {
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: 0x2b2530, roughness: 0.6, metalness: 0.1 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.08, 4, 10), material);
    body.rotation.x = Math.PI / 2.6;
    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.008, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0 })
    );
    tip.position.set(0, 0.02, -0.05);
    group.add(body, tip);
    return group;
  }
}
