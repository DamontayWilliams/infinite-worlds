import * as THREE from 'three';

/**
 * Portal — any object you can "go into".
 *
 * In Phase 1 a portal is a glowing orb. In later phases the very same class
 * wraps the coffee shop door, the coffee mug, a marshmallow... — you just pass
 * your own `visual` mesh instead of using the default orb.
 *
 * `target` describes the world on the other side:
 *   { type: 'chamber', seed: 1234, params: { name: 'Echo Chamber' } }
 * It is a plain description, not a loaded world, so creating a portal costs
 * nothing until someone actually walks through it.
 */
export class Portal {
  constructor({
    target,
    label = 'Unknown world',
    position = new THREE.Vector3(),
    color = 0xffc98a,
    radius = 0.35,
    visual = null,
    enterDistance = 1.2,
    exit = false,
    float = !visual,
    onHover = null,
    hitSize = null,
    hint = 'click or scroll to enter',
    zoom = false,
    zoomPoint = null,
  }) {
    this.target = target;
    this.label = label;
    this.color = new THREE.Color(color);
    this.radius = radius;
    this.enterDistance = enterDistance;
    this.exit = exit; // true = "go back out" (see App.enterPortal)
    this.float = float; // orbs bob and breathe; doors stay put
    this.onHover = onHover; // custom highlight for custom visuals
    this.hint = hint;
    this.zoom = zoom; // true = shrink into it with the scaling transition
    this.zoomPoint = zoomPoint; // local point to shrink toward (defaults to the centre)
    this.hovered = false;
    this.hoverAmount = 0; // eased 0..1 so highlights fade smoothly
    this.phase = Math.random() * Math.PI * 2;

    this.object = new THREE.Group();
    this.object.name = `Portal:${label}`;
    this.object.position.copy(position);

    this.visual = visual || this.#createOrb();
    this.object.add(this.visual);

    // An invisible, slightly larger sphere makes the portal easy to point at,
    // which matters a lot with a wobbly VR controller.
    // Doors pass `hitSize` [w, h, d] for a box-shaped target instead.
    this.hitTarget = new THREE.Mesh(
      hitSize ? new THREE.BoxGeometry(...hitSize) : new THREE.SphereGeometry(radius * 1.6, 12, 8),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.hitTarget.userData.portal = this;
    this.object.add(this.hitTarget);
  }

  #createOrb() {
    const group = new THREE.Group();

    this.core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(this.radius, 3),
      new THREE.MeshBasicMaterial({ color: this.color })
    );
    group.add(this.core);

    // Soft glow: a camera-facing sprite with a radial gradient drawn on a canvas.
    // Drawing it in code means no image files to download.
    this.halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeGlowTexture(),
        color: this.color,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.55,
      })
    );
    this.halo.scale.setScalar(this.radius * 6);
    group.add(this.halo);

    // A thin ring that slowly turns, hinting "this is special".
    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(this.radius * 1.7, 0.012, 6, 64),
      new THREE.MeshBasicMaterial({ color: this.color, transparent: true, opacity: 0.6 })
    );
    this.ring.rotation.x = Math.PI / 2.4;
    group.add(this.ring);

    return group;
  }

  setHovered(value) {
    this.hovered = value;
  }

  getWorldPosition(target = new THREE.Vector3()) {
    return this.object.getWorldPosition(target);
  }

  update(dt, elapsed) {
    const goal = this.hovered ? 1 : 0;
    this.hoverAmount += (goal - this.hoverAmount) * Math.min(1, dt * 8);
    const t = elapsed + this.phase;

    this.onHover?.(this.hoverAmount, t);
    if (!this.float) return;

    // Gentle bobbing and breathing — subtle motion makes the scene feel alive.
    this.visual.position.y = Math.sin(t * 0.9) * 0.06;
    const breathe = 1 + Math.sin(t * 1.7) * 0.04 + this.hoverAmount * 0.18;
    this.visual.scale.setScalar(breathe);

    if (this.ring) {
      this.ring.rotation.z += dt * 0.4;
      this.ring.material.opacity = 0.45 + this.hoverAmount * 0.5;
    }
    if (this.halo) this.halo.material.opacity = 0.45 + this.hoverAmount * 0.45;
  }

  dispose() {
    this.hitTarget.geometry.dispose();
    this.hitTarget.material.dispose();
  }
}

function makeGlowTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
