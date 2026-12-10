import * as THREE from 'three';
import { softDotTexture } from '../common/environment.js';

/**
 * The coffee mug — the heart of the first zoom. Built from a "lathe": we draw
 * half of the mug's side profile as a list of points, and three.js spins it
 * around the vertical axis to make a smooth round shape (like a pottery wheel).
 *
 * Real-world size: about 9 cm tall. Phase 3 will turn it into a portal.
 */
export function createCoffeeMug({ color = 0xf3e9dc, coffee = 0x3b2214 } = {}) {
  const group = new THREE.Group();
  group.name = 'CoffeeMug';

  // Outer wall up to the rim, then back down the inside.
  const profile = [
    [0.0, 0.0],
    [0.034, 0.0],
    [0.04, 0.004],
    [0.042, 0.02],
    [0.044, 0.07],
    [0.045, 0.09], // rim
    [0.041, 0.09],
    [0.04, 0.07],
    [0.038, 0.012],
    [0.0, 0.01],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const ceramic = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0 });
  const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 40), ceramic);
  group.add(body);

  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0065, 10, 24, Math.PI * 1.15), ceramic);
  handle.position.set(0.046, 0.048, 0);
  handle.rotation.z = -Math.PI * 0.575;
  group.add(handle);

  // The coffee: a dark disc with a lighter swirl of crema painted on a canvas.
  const surface = new THREE.Mesh(
    new THREE.CircleGeometry(0.0395, 32).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: cremaTexture(), color: 0xffffff, roughness: 0.15, emissive: coffee, emissiveIntensity: 0.15 })
  );
  surface.position.y = 0.078;
  surface.name = 'CoffeeSurface';
  group.add(surface);
  group.userData.surface = surface;

  const saucer = new THREE.Mesh(
    new THREE.LatheGeometry(
      [[0, 0], [0.07, 0.0], [0.078, 0.006], [0.074, 0.008], [0.05, 0.004], [0, 0.004]].map(([x, y]) => new THREE.Vector2(x, y)),
      40
    ),
    ceramic
  );
  saucer.position.y = -0.004;
  group.add(saucer);

  return group;
}

function cremaTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, '#6b3f22');
  g.addColorStop(0.7, '#8a5a34');
  g.addColorStop(1, '#4a2a16');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // latte-art-ish swirl
  ctx.strokeStyle = 'rgba(240,220,190,0.75)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let a = 0; a < Math.PI * 5; a += 0.1) {
    const r = 4 + a * 3.2;
    ctx.lineTo(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r * 0.85);
  }
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Wisps of steam: a handful of soft sprites that rise, drift and fade, then
 * start again. Call steam.userData.update(dt, t) every frame.
 */
export function createSteam({ count = 6, height = 0.22, width = 0.03, opacity = 0.22, size = 1, color = 0xfff4e6, rate = 0.25 } = {}) {
  // All the puffs are ONE "Points" object (one draw call), each point with
  // its own size and transparency. PointsMaterial can't do per-point size or
  // fade by itself, so we add two attributes and patch its shader slightly.
  const group = new THREE.Group();
  group.name = 'Steam';
  const pos = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const alphas = new Float32Array(count);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  const material = new THREE.PointsMaterial({ map: softDotTexture(64), color, transparent: true, opacity, depthWrite: false, size: 1 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute float aSize;\nattribute float aAlpha;\nvarying float vAlpha;\nvoid main() {\n  vAlpha = aAlpha;')
      .replace('gl_PointSize = size;', 'gl_PointSize = size * aSize;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float vAlpha;\nvoid main() {')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity * vAlpha );');
  };
  material.customProgramCacheKey = () => 'steam-points';
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  group.add(points);
  const phases = Array.from({ length: count }, (_, i) => i / count);
  const drifts = Array.from({ length: count }, () => (Math.random() - 0.5) * 0.02);
  group.userData.update = (dt, t) => {
    for (let i = 0; i < count; i++) {
      const p = (t * rate + phases[i]) % 1; // 0 → 1 over 1/rate seconds
      pos[i * 3] = Math.sin(t * 0.8 + phases[i] * 6) * width * p + drifts[i] * p;
      pos[i * 3 + 1] = p * height;
      pos[i * 3 + 2] = 0;
      sizes[i] = (0.03 + p * 0.07) * size * 1.2; // world-size puffs (×1.2 ≈ the old sprites)
      alphas[i] = Math.sin(p * Math.PI);
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
  };
  group.userData.update(0, 0);
  return group;
}
