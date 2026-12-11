import * as THREE from 'three';

/**
 * DesktopControls — WASD to walk, mouse to look, scroll wheel to drift toward
 * a portal, click to step straight through.
 *
 * Mouse look uses the browser's Pointer Lock API: after you click the page the
 * cursor is hidden and every mouse movement turns your view, like in a game.
 * Press Esc to get the cursor back.
 */
export class DesktopControls {
  constructor({ app, domElement }) {
    this.app = app;
    this.player = app.player;
    this.dom = domElement;
    this.enabled = false;
    this.locked = false;

    this.lookSpeed = 0.0022;
    this.walkSpeed = 2.4; // metres per second — a relaxed stroll
    this.sprintMultiplier = 1.9;

    this.keys = new Set();
    this.velocity = new THREE.Vector3();
    this.zoom = { portal: null, speed: 0, boost: 1 };

    this.raycaster = new THREE.Raycaster();
    this.center = new THREE.Vector2(0, 0);
    this.mouse = new THREE.Vector2(0, 0);

    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._move = new THREE.Vector3();
    this._head = new THREE.Vector3();
    this._target = new THREE.Vector3();

    this.#bind();
  }

  /** Ask the browser to capture the mouse. Must be called from a click. */
  lock() {
    if (this.dom.requestPointerLock) this.dom.requestPointerLock();
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  #bind() {
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked) this.keys.clear();
      this.app.ui?.setLocked(this.locked);
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked) {
        this.player.setLook(
          this.player.yaw - e.movementX * this.lookSpeed,
          this.player.pitch - e.movementY * this.lookSpeed
        );
      } else {
        const rect = this.dom.getBoundingClientRect();
        this.mouse.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      }
    });

    this.dom.addEventListener('click', () => {
      if (!this.enabled) return;
      if (!this.locked) {
        this.lock();
        return;
      }
      const portal = this.app.portals.getHover('mouse');
      if (portal) this.app.enterPortal(portal);
    });

    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      this.keys.add(e.code);
      if (e.repeat) return;
      // Double-tap W (or ↑) to run, like double-pushing the stick in VR.
      if (e.code === 'KeyW' || e.code === 'ArrowUp') {
        const now = performance.now();
        if (now - (this.lastForwardTap || 0) < 350) this.running = true;
        this.lastForwardTap = now;
      }
      if (e.code === 'Backspace' || e.code === 'KeyB') {
        e.preventDefault();
        this.app.worlds.back();
      }
      if (e.code === 'Space') {
        e.preventDefault(); // (don't scroll the page)
        if (!this.app.transitions.busy) this.player.jump();
      }
      if (e.code === 'KeyH') this.app.worlds.home();
      if (e.code === 'KeyM') this.app.audio.toggleMute();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyW' || e.code === 'ArrowUp') this.running = false;
    });
    window.addEventListener('blur', () => this.keys.clear());

    // Scroll wheel. Scrolling up while looking at a portal "locks on": you
    // glide toward it at a gentle, easing pace and pass through when you
    // arrive. Scroll down or press a movement key to cancel. Scrolling with no
    // portal in sight just nudges you forward or back.
    this.dom.addEventListener(
      'wheel',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        const up = e.deltaY < 0;
        const portal = this.app.portals.getHover('mouse');
        if (up && portal) {
          if (this.zoom.portal !== portal) this.zoom.boost = 1;
          else this.zoom.boost = Math.min(this.zoom.boost + 0.25, 2.2);
          this.zoom.portal = portal;
          this.zoom.speed = 0;
        } else if (!up && this.zoom.portal) {
          this.zoom.portal = null;
        } else {
          this.zoom.speed = THREE.MathUtils.clamp(this.zoom.speed + (up ? 1.6 : -1.6), -6, 6);
        }
      },
      { passive: false }
    );
  }

  update(dt) {
    if (!this.enabled || this.player.inVR) return;

    this.#updateHover();
    // Hold still while travelling between worlds (looking around is still fine).
    if (this.app.transitions.busy) {
      this.velocity.set(0, 0, 0);
      return;
    }

    // ---- WASD walking, with a little easing so starts/stops feel soft.
    const fwd = this.player.getForward(this._fwd);
    const right = this._right.crossVectors(fwd, THREE.Object3D.DEFAULT_UP).normalize();
    const move = this._move.set(0, 0, 0);
    const k = this.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) move.add(fwd);
    if (k.has('KeyS') || k.has('ArrowDown')) move.sub(fwd);
    if (k.has('KeyD') || k.has('ArrowRight')) move.add(right);
    if (k.has('KeyA') || k.has('ArrowLeft')) move.sub(right);
    if (move.lengthSq() > 0) move.normalize();
    const fast = this.running || k.has('ShiftLeft') || k.has('ShiftRight');
    const speed = this.walkSpeed * (fast ? this.sprintMultiplier : 1);
    const ease = 1 - Math.exp(-dt * 10);
    this.velocity.lerp(move.multiplyScalar(speed), ease);
    this.player.rig.position.addScaledVector(this.velocity, dt);

    // ---- Wheel: glide toward a locked-on portal.
    if (this.zoom.portal) {
      if (move.lengthSq() > 0) {
        this.zoom.portal = null; // walking cancels the glide
      } else {
        const head = this.player.getHeadPosition(this._head);
        const dir = this.zoom.portal.getWorldPosition(this._target).sub(head);
        dir.y = 0;
        const dist = dir.length();
        if (dist < this.zoom.portal.enterDistance) {
          const portal = this.zoom.portal;
          this.zoom.portal = null;
          this.app.enterPortal(portal);
          return;
        }
        // Fast when far, slowing as you approach: feels like a camera zoom.
        const glide = THREE.MathUtils.clamp(dist * 0.8, 1.2, 6) * this.zoom.boost;
        this.player.rig.position.addScaledVector(dir.normalize(), glide * dt);
      }
    }

    // ---- Wheel: free nudge forward / back.
    if (Math.abs(this.zoom.speed) > 0.01) {
      this.player.rig.position.addScaledVector(fwd, this.zoom.speed * dt);
      this.zoom.speed *= Math.exp(-dt * 2.5);
    }

    this.#keepInside();
  }

  #updateHover() {
    // Locked: aim with the crosshair in the middle. Unlocked: aim with the cursor.
    const ndc = this.locked ? this.center : this.mouse;
    this.raycaster.setFromCamera(ndc, this.player.camera);
    this.raycaster.far = 40;
    const hit = this.app.portals.raycast(this.raycaster);
    this.app.portals.setHover('mouse', hit ? hit.portal : null);
  }

  #keepInside() {
    const world = this.app.worlds.current;
    if (!world) return;
    // Constrain where the head is (on desktop it sits right above the rig).
    const rig = this.player.rig.position;
    world.constrain(rig, 0.3, this.player.floorUnderY);
    rig.y = world.floorY + this.player.jumpY; // follow floors up and down stairs (plus any jump)
  }

  resetMotion() {
    this.velocity.set(0, 0, 0);
    this.zoom.portal = null;
    this.zoom.speed = 0;
    this.app.portals.setHover('mouse', null);
  }
}
