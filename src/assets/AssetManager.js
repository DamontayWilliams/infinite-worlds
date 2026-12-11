import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { prepareCharacter, prepareCars, prepareKit, measureFootLift } from './modelPrep.js';

/**
 * AssetManager — loads optional 3D models (GLB files) listed in
 * public/assets/manifest.json, in the background, with caching.
 *
 * Nothing here is required: if the manifest is empty or a file is missing,
 * worlds use their procedural stand-ins. That keeps the site working while
 * you collect real assets (see ASSETS.md for what to download and where).
 *
 * GLB files may be compressed with "meshopt" (via gltf-transform), which
 * shrinks geometry 3–5×; the decoder below unpacks it in the browser.
 */
export class AssetManager {
  constructor() {
    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.cache = new Map();
    this.manifest = null;
    this.listeners = new Set();
  }

  /** Read the manifest once. Missing or invalid → empty lists. */
  async getManifest() {
    if (this.manifest) return this.manifest;
    try {
      const res = await fetch(new URL('assets/manifest.json', document.baseURI));
      this.manifest = res.ok ? await res.json() : {};
    } catch {
      this.manifest = {};
    }
    return this.manifest;
  }

  /** Load one GLB (cached). Resolves to null on failure instead of throwing. */
  load(path) {
    if (!this.cache.has(path)) {
      const url = new URL(`assets/${path}`, document.baseURI).href;
      this.cache.set(
        path,
        this.loader.loadAsync(url).catch((err) => {
          console.warn(`[assets] Could not load ${path} — using procedural fallback.`, err?.message || err);
          return null;
        })
      );
    }
    return this.cache.get(path);
  }

  /**
   * The game-ready versions of the manifest's models (see modelPrep.js),
   * prepared once and shared by every world that needs them:
   *   { kit, cars, characters: [{ template, height }], clips: { walk, run, idle } }
   * Anything missing is simply left out (worlds fall back to procedural).
   */
  prepared() {
    if (!this._prepared) {
      this._prepared = (async () => {
        const manifest = await this.getManifest();
        const out = { kit: null, cars: null, characters: null, clips: null };
        const [kitGltf, kitMidGltf, carGltfs, charGltfs, animGltf] = await Promise.all([
          manifest.city?.kit ? this.load(manifest.city.kit) : null,
          manifest.city?.mid ? this.load(manifest.city.mid) : null,
          this.group('vehicles'),
          this.group('characters'),
          manifest.characterAnimations ? this.load(manifest.characterAnimations) : null,
        ]);
        try {
          if (kitGltf) out.kit = prepareKit(kitGltf);
          // Mid-distance versions (about half the triangles), sharing the full kit's materials.
          if (kitMidGltf && out.kit) out.kitMid = prepareKit(kitMidGltf, { reuseMaterials: out.kit.materialsByName });
        } catch (err) {
          console.warn('[assets] city kit could not be prepared', err);
        }
        try {
          for (const g of carGltfs) out.cars = { ...(out.cars || {}), ...prepareCars(g) };
        } catch (err) {
          console.warn('[assets] cars could not be prepared', err);
        }
        try {
          const chars = charGltfs.map((g) => prepareCharacter(g)).filter(Boolean);
          const clips = animGltf?.animations || [];
          const find = (n) => clips.find((c) => c.name === n) || null;
          if (chars.length && clips.length) {
            out.characters = chars;
            out.clips = { walk: find('Walk'), run: find('Run'), idle: find('Idle_Neutral') || find('Idle') };
            for (const c of chars) c.footLift = measureFootLift(c.template, [out.clips.walk, out.clips.idle]);
          }
        } catch (err) {
          console.warn('[assets] characters could not be prepared', err);
        }
        return out;
      })();
    }
    return this._prepared;
  }

  /** Load every model in a manifest group, e.g. 'vehicles'. */
  async group(name) {
    const manifest = await this.getManifest();
    const entries = (manifest[name] || []).filter((e) => e && e.file);
    const loaded = await Promise.all(entries.map((e) => this.load(e.file)));
    return loaded.filter(Boolean);
  }
}
