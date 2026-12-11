import * as THREE from 'three';

/**
 * InstancePool — draws every copy of a model with as few draw calls as possible.
 *
 * "Instancing": instead of one mesh per building (12 materials × 40 buildings
 * = 480 draw calls), there's one InstancedMesh per material of each model,
 * holding a list of positions. The GPU draws all copies in one go.
 *
 * Chunks add() copies as they stream in and remove() them as they stream out.
 * Each frame, update() keeps only the copies that are (a) in front of the
 * camera and (b) within `maxDistance` — so off-screen buildings cost nothing.
 */
export class InstancePool {
  constructor({ maxDistance = 140, castShadow = false, receiveShadow = true } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'InstancePool';
    this.models = new Map(); // key → { parts, radius, center, meshes, items, capacity }
    this.maxDistance = maxDistance;
    this.castShadow = castShadow;
    this.receiveShadow = receiveShadow;
    this.nextId = 1;
    this.handles = new Map(); // id → { model, item }
    this._frustums = [new THREE.Frustum(), new THREE.Frustum()];
    this._m = new THREE.Matrix4();
    this._sphere = new THREE.Sphere();
    this._cam = new THREE.Vector3();
  }

  /**
   * Register a model: parts = [{ geometry, material }] in model space.
   * Optional `mid`: a lower-detail version drawn for copies further than `midDistance`.
   */
  define(key, parts, { mid = null, midDistance = 45 } = {}) {
    if (this.models.has(key)) return;
    const box = new THREE.Box3();
    for (const p of parts) {
      p.geometry.computeBoundingBox();
      box.union(p.geometry.boundingBox);
    }
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    this.models.set(key, {
      parts,
      center: sphere.center,
      radius: sphere.radius,
      meshes: [],
      items: [],
      capacity: 0,
      dirty: true,
      mid: mid ? { parts: mid, meshes: [], capacity: 0 } : null,
      midDistance,
    });
  }

  /** Add one copy; returns a handle id for remove(). */
  add(key, matrix) {
    const model = this.models.get(key);
    if (!model) return null;
    const id = this.nextId++;
    const item = { id, matrix: matrix.clone(), center: model.center.clone().applyMatrix4(matrix), radius: model.radius * matrix.getMaxScaleOnAxis() };
    model.items.push(item);
    model.dirty = true;
    this.handles.set(id, { model, item });
    return id;
  }

  remove(id) {
    const h = this.handles.get(id);
    if (!h) return;
    const list = h.model.items;
    const i = list.indexOf(h.item);
    if (i >= 0) {
      list[i] = list[list.length - 1];
      list.pop();
    }
    h.model.dirty = true;
    this.handles.delete(id);
  }

  #ensureCapacity(model, n) {
    if (model.mid) this.#grow(model.mid, n);
    this.#grow(model, n);
  }

  #grow(model, n) {
    if (n <= model.capacity) return;
    const capacity = Math.max(8, Math.ceil(n * 1.5));
    for (const mesh of model.meshes) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    model.meshes = model.parts.map((p) => {
      const mesh = new THREE.InstancedMesh(p.geometry, p.material, capacity);
      mesh.count = 0;
      mesh.frustumCulled = false; // we cull per instance ourselves, below
      mesh.castShadow = this.castShadow;
      mesh.receiveShadow = this.receiveShadow;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      return mesh;
    });
    model.capacity = capacity;
  }

  /**
   * Cull against the camera and rewrite the visible instance lists.
   * In VR, pass the headset camera: each eye has its own view, and a copy is
   * kept if EITHER eye can see it. (The headset camera's own projection is the
   * left eye's only — testing just that made buildings vanish from the right eye.)
   */
  update(camera) {
    const eyes = camera.isArrayCamera && camera.cameras.length ? camera.cameras : [camera];
    if (!camera.isArrayCamera) camera.updateMatrixWorld();
    const frustums = eyes.slice(0, 2).map((eye, i) =>
      this._frustums[i].setFromProjectionMatrix(this._m.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse)),
    );
    // Read the position straight from matrixWorld. (getWorldPosition() would
    // recompute the headset camera's matrix WITHOUT the player rig it rides on,
    // as if you were standing at the world's origin.)
    this._cam.setFromMatrixPosition(camera.matrixWorld);
    const seen = (sphere) => frustums.some((f) => f.intersectsSphere(sphere));
    const maxD = this.maxDistance;
    for (const model of this.models.values()) {
      this.#ensureCapacity(model, model.items.length);
      let n = 0;
      let nm = 0;
      for (const it of model.items) {
        const d = it.center.distanceTo(this._cam) - it.radius;
        if (d > maxD) continue;
        this._sphere.set(it.center, it.radius * 1.15); // a little slack for head turns between frames
        if (!seen(this._sphere)) continue;
        if (model.mid && d > model.midDistance) {
          for (const mesh of model.mid.meshes) mesh.setMatrixAt(nm, it.matrix);
          nm++;
        } else {
          for (const mesh of model.meshes) mesh.setMatrixAt(n, it.matrix);
          n++;
        }
      }
      for (const [list, count] of [[model.meshes, n], [model.mid?.meshes || [], nm]]) {
        for (const mesh of list) {
          mesh.count = count;
          mesh.instanceMatrix.needsUpdate = true;
          mesh.visible = count > 0;
        }
      }
    }
  }

  get stats() {
    let copies = 0;
    let drawn = 0;
    for (const m of this.models.values()) {
      copies += m.items.length;
      drawn += m.meshes[0]?.count || 0;
    }
    return { copies, drawn };
  }

  dispose() {
    for (const model of this.models.values()) for (const mesh of [...model.meshes, ...(model.mid?.meshes || [])]) mesh.dispose();
    this.models.clear();
    this.handles.clear();
    this.group.removeFromParent();
  }
}
