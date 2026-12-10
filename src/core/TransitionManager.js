import * as THREE from 'three';

/**
 * TransitionManager — soft fades between worlds.
 *
 * VR comfort rule: never move or rotate the player's view for them. Motion the
 * eyes see but the inner ear doesn't feel is the main cause of VR sickness.
 * So instead of flying the camera into the mug, we:
 *   1. fade the view to a colour,
 *   2. swap the world while the view is hidden,
 *   3. fade back in.
 *
 * The fade is a small sphere wrapped around the camera (drawn on top of
 * everything). A sphere works in VR too, where an HTML overlay would be
 * invisible because the headset only shows the 3D scene.
 */
export class TransitionManager {
  constructor(camera) {
    this.material = new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.veil = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), this.material);
    this.veil.renderOrder = 10_000; // draw last, on top of everything
    this.veil.frustumCulled = false;
    this.veil.visible = false;
    camera.add(this.veil);

    this.tween = null;
    this.animations = [];
    this.busy = false;
  }

  /**
   * Run `onUpdate(t)` every frame for `duration` seconds, with t going 0 → 1.
   * Resolves when finished. The building block for custom transitions.
   */
  animate(duration, onUpdate) {
    return new Promise((resolve) => {
      this.animations.push({ duration: Math.max(0.001, duration), t: 0, onUpdate, resolve });
    });
  }

  /** Set the veil (fade) directly: 0 = clear, 1 = fully covered. */
  setVeil(opacity, color) {
    if (color !== undefined) this.material.color.set(color);
    this.material.opacity = opacity;
    this.veil.visible = opacity > 0.001;
  }

  /** Like run(), but the whole sequence is up to you. Blocks other trips meanwhile. */
  async runCustom(sequence) {
    if (this.busy) return false;
    this.busy = true;
    try {
      await sequence(this);
    } finally {
      this.busy = false;
      this.setVeil(0);
    }
    return true;
  }

  /** Animate opacity to `to` over `duration` seconds. Resolves when done. */
  fadeTo(to, duration = 0.6, color) {
    if (color !== undefined) this.material.color.set(color);
    this.veil.visible = true;
    return new Promise((resolve) => {
      this.tween = { from: this.material.opacity, to, duration: Math.max(0.001, duration), t: 0, resolve };
    });
  }

  /**
   * Fade out, run `swap` (which loads the new world), fade back in.
   * `busy` stops the player from triggering a second trip mid-fade.
   */
  async run(swap, { color = 0x000000, outDuration = 0.7, inDuration = 0.9 } = {}) {
    if (this.busy) return false;
    this.busy = true;
    try {
      await this.fadeTo(1, outDuration, color);
      await swap();
      // Wait a frame so the new world renders once before we reveal it.
      await new Promise((r) => setTimeout(r, 50));
      await this.fadeTo(0, inDuration);
    } finally {
      this.busy = false;
    }
    return true;
  }

  /** Called every frame by the App's render loop. */
  update(dt) {
    if (this.animations.length) {
      for (const a of [...this.animations]) {
        a.t = Math.min(1, a.t + dt / a.duration);
        a.onUpdate(a.t);
        if (a.t >= 1) {
          this.animations.splice(this.animations.indexOf(a), 1);
          a.resolve();
        }
      }
    }
    if (!this.tween) return;
    const tw = this.tween;
    tw.t = Math.min(1, tw.t + dt / tw.duration);
    const eased = tw.t * tw.t * (3 - 2 * tw.t); // smoothstep: slow start, slow end
    this.material.opacity = tw.from + (tw.to - tw.from) * eased;
    if (tw.t >= 1) {
      this.tween = null;
      if (this.material.opacity <= 0.001) this.veil.visible = false;
      tw.resolve();
    }
  }
}

/** Smoothstep between edges a and b. Handy for fades inside animations. */
export function smoothstep(a, b, t) {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
}

/**
 * Scale an object about a fixed point in the world. Used for the "shrinking"
 * effect: grow the whole world around the mug and it looks exactly as if you
 * were shrinking into it — without moving the camera at all, which is what
 * keeps it comfortable in VR.
 */
export function scaleAbout(object, point, scale) {
  object.scale.setScalar(scale);
  object.position.copy(point).multiplyScalar(1 - scale);
}
