import * as THREE from 'three';

/**
 * ComfortVignette — softly darkens the edges of your view while you glide
 * around with the thumbstick in VR.
 *
 * Why: smooth movement in VR shows your eyes motion that your inner ear
 * doesn't feel, and most of that "fake motion" is picked up by your
 * peripheral (side) vision. Dimming the edges while moving — and only while
 * moving — removes most of the queasy feeling without blocking what's in
 * front of you. Quest apps commonly call this a "tunnelling" comfort option.
 *
 * It's a small square in front of the camera with a hole painted in the
 * middle (a radial gradient: transparent centre → dark edges).
 */
export class ComfortVignette {
  constructor(camera) {
    this.enabled = true;
    this.strength = 0; // 0 = invisible, 1 = full vignette
    this.target = 0;

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    // Clear out to roughly 35° from the centre of your view, fully dark by ~50°
    // (a Quest shows about 50° to each side of centre, per eye).
    const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.17, size / 2, size / 2, size * 0.38);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.6)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const texture = new THREE.CanvasTexture(canvas);

    this.material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    // 0.2 m in front of the eyes, 0.6 m across: its edge sits ~56° off-centre,
    // just past the edge of what a Quest shows, so the dark rim fills the borders.
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), this.material);
    this.mesh.position.z = -0.2;
    this.mesh.renderOrder = 9_000;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    camera.add(this.mesh);
  }

  /** Call every frame with how fast the player is being moved (m/s). */
  update(dt, speed) {
    this.target = this.enabled ? Math.min(1, speed / 1.5) : 0;
    // Fade in quickly, fade out a bit more slowly — feels natural.
    const rate = this.target > this.strength ? 8 : 4;
    this.strength += (this.target - this.strength) * Math.min(1, dt * rate);
    this.material.opacity = this.strength * 0.85;
    this.mesh.visible = this.strength > 0.01;
  }
}
