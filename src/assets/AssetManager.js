import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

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

  /** Load every model in a manifest group, e.g. 'vehicles'. */
  async group(name) {
    const manifest = await this.getManifest();
    const entries = (manifest[name] || []).filter((e) => e && e.file);
    const loaded = await Promise.all(entries.map((e) => this.load(e.file)));
    return loaded.filter(Boolean);
  }
}
