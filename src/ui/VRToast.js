import * as THREE from 'three';

/**
 * VRToast — a short message that floats in front of you inside the headset.
 *
 * HTML is invisible in VR (the headset only shows the 3D scene), so messages
 * like "Comfort vignette: off" are drawn onto a canvas and shown on a small
 * panel attached to the camera, slightly below your line of sight.
 */
export class VRToast {
  constructor(camera) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 160;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.64, 0.1),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false })
    );
    this.mesh.position.set(0, -0.2, -0.9);
    this.mesh.renderOrder = 9_500;
    this.mesh.visible = false;
    camera.add(this.mesh);
    this.timer = 0;
  }

  show(text, seconds = 2.2) {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(24,16,22,0.78)';
    const r = 70;
    ctx.beginPath();
    ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, r);
    ctx.fill();
    ctx.fillStyle = '#fbeee0';
    ctx.font = '54px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
    this.texture.needsUpdate = true;
    this.timer = seconds;
    this.mesh.visible = true;
  }

  update(dt) {
    if (this.timer <= 0) return;
    this.timer -= dt;
    this.mesh.material.opacity = Math.min(1, this.timer * 3, (2.2 - this.timer) * 6 + 0.2);
    if (this.timer <= 0) this.mesh.visible = false;
  }
}
