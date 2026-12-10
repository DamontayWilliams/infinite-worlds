import * as THREE from 'three';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * Graphics — quality presets, environment lighting (HDRI), shadows and glow.
 *
 * PRESETS trade beauty for speed. A standalone headset like the Quest has a
 * phone-class GPU that must draw two eyes at 72–90 frames per second, so it
 * gets "medium" by default; a desktop PC gets "high".
 *
 *   low     no shadows, fewer cars/people, lower resolution — older headsets
 *   medium  soft shadows near you, full traffic — Quest 3 / most laptops
 *   high    sharper shadows, more people, glow on lights (desktop only)
 *
 * "Glow" (bloom) is a post-processing effect: it renders the frame, finds the
 * brightest pixels and blurs them outward. It looks lovely on lamps and windows
 * but costs several full-screen passes, and WebXR can't run it efficiently, so
 * it's only ever used on desktop.
 */
export const PRESETS = {
  low: {
    label: 'Low',
    pixelRatio: 1,
    shadows: false,
    shadowMapSize: 0,
    bloom: false,
    xrScale: 0.9,
    foveation: 1,
    anisotropy: 2,
    traffic: 8,
    pedestrians: 14,
    birds: 10,
    rigged: 6,
    envIntensity: 0.8,
  },
  medium: {
    label: 'Medium',
    pixelRatio: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    bloom: false,
    xrScale: 1.0,
    foveation: 1,
    anisotropy: 4,
    traffic: 14,
    pedestrians: 28,
    birds: 20,
    rigged: 12,
    envIntensity: 1,
  },
  high: {
    label: 'High',
    pixelRatio: 2,
    shadows: true,
    shadowMapSize: 2048,
    bloom: true,
    xrScale: 1.2,
    foveation: 0.6,
    anisotropy: 8,
    traffic: 20,
    pedestrians: 42,
    birds: 28,
    rigged: 20,
    envIntensity: 1,
  },
};

/** CC0 HDRIs from Poly Haven, packaged in the @pmndrs/assets npm module. */
const HDRI = {
  night: () => import('@pmndrs/assets/hdri/night.exr.js'),
  city: () => import('@pmndrs/assets/hdri/city.exr.js'),
  apartment: () => import('@pmndrs/assets/hdri/apartment.exr.js'),
  lobby: () => import('@pmndrs/assets/hdri/lobby.exr.js'),
  sunset: () => import('@pmndrs/assets/hdri/sunset.exr.js'),
};

export class Graphics {
  constructor(app) {
    this.app = app;
    this.renderer = app.renderer;
    this.settings = app.settings;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envCache = new Map();
    this.composer = null;
    this.listeners = new Set();
    this.apply();
    this.settings.onChange((key) => {
      if (key === 'graphics') this.apply();
    });
  }

  /** The preset name actually in use ('auto' resolved). */
  get presetName() {
    const chosen = this.settings.get('graphics');
    if (chosen && chosen !== 'auto') return chosen;
    return this.renderer.xr.isPresenting ? 'medium' : 'high';
  }

  get preset() {
    return PRESETS[this.presetName];
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  /** Push the current preset's settings into the renderer. */
  apply() {
    const p = this.preset;
    const r = this.renderer;
    if (!r.xr.isPresenting) r.setPixelRatio(Math.min(window.devicePixelRatio, p.pixelRatio));
    r.shadowMap.enabled = p.shadows;
    r.shadowMap.type = THREE.PCFShadowMap; // (soft edges come from shadow.radius)
    r.shadowMap.needsUpdate = true;
    // Only takes effect for the next VR session (the browser fixes it at start),
    // so use the preset VR will actually get ('auto' = medium in a headset).
    const chosen = this.settings.get('graphics');
    const vrPreset = PRESETS[chosen && chosen !== 'auto' ? chosen : 'medium'];
    if (!r.xr.isPresenting) r.xr.setFramebufferScaleFactor(vrPreset.xrScale);
    r.xr.setFoveation(p.foveation);
    this.#updateComposer();
    // Materials compiled without shadows must be rebuilt to pick them up.
    this.app.scene?.traverse((o) => {
      if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true;
    });
    for (const fn of this.listeners) fn(p);
  }

  /**
   * Set up the main shadow-casting light. Shadows are only computed in a box
   * around the player (`size` metres), which follows you as you move — that's
   * how big worlds can have crisp shadows cheaply.
   */
  configureShadowLight(light, { size = 40, bias = -0.0004 } = {}) {
    const p = this.preset;
    light.castShadow = p.shadows;
    if (!p.shadows) return;
    light.shadow.mapSize.set(p.shadowMapSize, p.shadowMapSize);
    const cam = light.shadow.camera;
    cam.left = cam.bottom = -size / 2;
    cam.right = cam.top = size / 2;
    cam.near = 1;
    cam.far = 400;
    cam.updateProjectionMatrix();
    light.shadow.bias = bias;
    light.shadow.normalBias = 0.02;
    light.shadow.radius = 3;
  }

  /** Keep a directional light's shadow box centred on the player. */
  followPlayer(light, offset) {
    const p = this.app.player.rig.position;
    light.target.position.set(p.x, 0, p.z);
    light.position.set(p.x + offset.x, offset.y, p.z + offset.z);
    light.target.updateMatrixWorld();
  }

  /**
   * Load an HDRI and turn it into lighting + reflections for PBR materials.
   * PMREM pre-blurs it at several roughness levels so rough and shiny
   * surfaces can both look up a correct reflection quickly.
   */
  async environment(name) {
    if (this.envCache.has(name)) return this.envCache.get(name);
    try {
      const mod = await HDRI[name]();
      const hdr = await new EXRLoader().loadAsync(mod.default);
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      const env = this.pmrem.fromEquirectangular(hdr).texture;
      hdr.dispose();
      this.envCache.set(name, env);
      return env;
    } catch (err) {
      console.warn(`[graphics] Could not load HDRI "${name}"`, err);
      return null;
    }
  }

  // ------------------------------------------------------------- bloom

  #updateComposer() {
    const want = this.preset.bloom;
    if (!want) {
      this.composer?.dispose();
      this.composer = null;
      return;
    }
    if (this.composer) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.app.scene, this.app.camera));
    // strength, radius, threshold: only the brightest things (lamps, lit windows) glow.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.55, 0.6, 0.82);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  setSize(w, h) {
    this.composer?.setSize(w, h);
  }

  /** Draw one frame: with glow on desktop if enabled, plain in VR. */
  render(scene, camera) {
    if (this.composer && !this.renderer.xr.isPresenting) this.composer.render();
    else this.renderer.render(scene, camera);
  }
}
