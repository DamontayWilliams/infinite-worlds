import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Turning downloaded models into game-ready ones.
 *
 * Each function takes a loaded glTF (from AssetManager) and returns plain,
 * reusable pieces, built ONCE and shared by every copy in the world.
 *
 *   prepareCharacter  Quaternius people: their 9 separate coloured parts are
 *                     merged into ONE skinned mesh (colours baked into the
 *                     vertices), so each person is 1 draw call instead of 9.
 *   prepareCars       Kenney cars: toy proportions → real-car proportions
 *                     (stretched to real length/width, wheels kept round),
 *                     and each car's parts merged into one mesh for instancing.
 *   prepareKit        Downtown City MegaKit pieces: each model becomes a list
 *                     of { geometry, material } (one per material), ready for
 *                     the InstancePool; fixes the kit's materials for night.
 */

/**
 * Compressed (meshopt/quantized) models store positions as small integers
 * scaled by their node's transform. Before we bake transforms into the
 * geometry, convert every attribute back to plain 32-bit floats — otherwise
 * values outside −1…1 get clipped (buildings shrink to 2 m cubes).
 */
export function toFloatGeometry(g) {
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name];
    if (name === 'skinIndex') continue;
    if (a.array instanceof Float32Array && !a.normalized && !a.isInterleavedBufferAttribute) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent ? a.getComponent(i, k) : [a.getX, a.getY, a.getZ, a.getW][k].call(a, i);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  return g;
}

// ---------------------------------------------------------------- people

/** Returns { template, height } — clone `template` with SkeletonUtils.clone. */
/**
 * How far a character's lowest point dips below its origin while animated.
 * Some walk cycles push the feet a few centimetres below the model's "floor";
 * lifting the character by this much keeps the soles on the ground.
 * (Measured once per character; samples each clip across its whole cycle.)
 */
export function measureFootLift(template, clips, samples = 16) {
  const root = template.clone(true);
  // A plain clone shares the skeleton; rebind a private one so we don't disturb the template.
  const meshes = [];
  root.traverse((o) => o.isSkinnedMesh && meshes.push(o));
  const src = [];
  template.traverse((o) => o.isSkinnedMesh && src.push(o));
  meshes.forEach((m, i) => {
    const bones = src[i].skeleton.bones.map((b) => root.getObjectByName(b.name));
    if (bones.every(Boolean)) m.bind(new THREE.Skeleton(bones, src[i].skeleton.boneInverses), m.bindMatrix);
  });
  const mixer = new THREE.AnimationMixer(root);
  const box = new THREE.Box3();
  let lowest = 0;
  for (const clip of clips) {
    if (!clip) continue;
    mixer.stopAllAction();
    mixer.clipAction(clip).reset().play();
    for (let i = 0; i <= samples; i++) {
      mixer.setTime((clip.duration * i) / samples);
      root.updateMatrixWorld(true);
      for (const m of meshes) {
        m.skeleton.update();
        m.computeBoundingBox();
        box.copy(m.boundingBox).applyMatrix4(m.matrixWorld);
        lowest = Math.min(lowest, box.min.y);
      }
    }
  }
  mixer.stopAllAction();
  for (const m of meshes) m.skeleton.dispose();
  return -lowest; // e.g. 0.056 → raise by 5.6 cm
}

export function prepareCharacter(gltf) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const parts = [];
  let skeleton = null;
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    skeleton ||= o.skeleton;
    const g = toFloatGeometry(o.geometry.clone());
    // Compressed files can give each part its own scale, folded into that
    // part's bone matrices. Bring this part into the first part's space:
    // T = (first part's inverse bind)⁻¹ × (this part's inverse bind), for any shared bone.
    if (o.skeleton !== skeleton) {
      const b0 = o.skeleton.bones[0];
      const m0 = skeleton.bones.indexOf(b0);
      if (m0 >= 0) {
        const T = skeleton.boneInverses[m0].clone().invert().multiply(o.skeleton.boneInverses[0]);
        g.applyMatrix4(T);
      }
    }
    // Each part may list its bones in a different order: renumber its bone
    // indices to match the one skeleton the merged mesh will use.
    if (o.skeleton !== skeleton) {
      const map = o.skeleton.bones.map((b) => skeleton.bones.indexOf(b));
      const si = g.attributes.skinIndex;
      const arr = new Uint16Array(si.count * 4);
      for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) arr[i * 4 + k] = Math.max(0, map[si.getComponent(i, k)]);
      g.setAttribute('skinIndex', new THREE.BufferAttribute(arr, 4));
    } else {
      const si = g.attributes.skinIndex;
      g.setAttribute('skinIndex', new THREE.BufferAttribute(Uint16Array.from(si.array), 4));
    }
    // Keep only what a skinned, vertex-coloured mesh needs.
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'skinIndex', 'skinWeight'].includes(name)) g.deleteAttribute(name);
    const c = new THREE.Color(o.material.color);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    parts.push(g);
  });
  if (!parts.length) return null;
  const merged = mergeGeometries(parts, false);
  const oldMeshes = [];
  scene.traverse((o) => o.isSkinnedMesh && oldMeshes.push(o));
  for (const o of oldMeshes) o.removeFromParent();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 });
  // Build a fresh, minimal scene: the armature (bones) + one skinned mesh.
  let armature = null;
  scene.traverse((o) => {
    if (!armature && o.isBone) armature = o;
  });
  const root = new THREE.Group();
  root.name = 'Character';
  const rig = armature.parent && armature.parent !== scene ? armature.parent : armature; // e.g. "CharacterArmature"
  root.add(rig);
  const mesh = new THREE.SkinnedMesh(merged, material);
  mesh.frustumCulled = false;
  rig.add(mesh);
  mesh.bind(skeleton, new THREE.Matrix4());
  // Measure the real height in its rest pose (positions are only meaningful through the bones).
  root.updateMatrixWorld(true);
  skeleton.update();
  mesh.computeBoundingBox();
  const box = mesh.boundingBox;
  return { template: root, height: box.max.y - box.min.y || 1.8 };
}

// ---------------------------------------------------------------- vehicles

/** Real-world sizes (metres) the toy-proportioned Kenney cars are stretched to. */
const CAR_SIZES = {
  sedan: [1.82, 4.6],
  'sedan-sports': [1.85, 4.5],
  'hatchback-sports': [1.78, 4.1],
  suv: [1.95, 4.8],
  'suv-luxury': [1.98, 4.95],
  taxi: [1.85, 4.75],
  police: [1.88, 4.9],
  van: [2.0, 5.2],
  delivery: [2.2, 6.4],
  ambulance: [2.2, 6.2],
  'garbage-truck': [2.5, 7.6],
  truck: [2.4, 6.8],
};

/**
 * Returns a map name → { geometry, material, length, width, height } with
 * the car's front facing +z and its wheels on y = 0.
 */
export function prepareCars(gltf) {
  const out = {};
  for (const scene of gltf.scenes) {
    const name = scene.name;
    const size = CAR_SIZES[name];
    if (!size) continue;
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    const dim = box.getSize(new THREE.Vector3());
    const sx = size[0] / dim.x;
    const sz = size[1] / dim.z;
    const sy = sx * 0.97; // height follows the width: no "toy" tall cabins
    const stretch = new THREE.Matrix4().makeScale(sx, sy, sz);
    const geos = [];
    let material = null;
    scene.traverse((o) => {
      if (!o.isMesh) return;
      material ||= o.material;
      const g = toFloatGeometry(o.geometry.clone());
      g.applyMatrix4(o.matrixWorld);
      if (/wheel/i.test(o.name)) {
        // Wheels: squash back along the car's length so they stay round.
        const c = new THREE.Box3().setFromBufferAttribute(g.attributes.position).getCenter(new THREE.Vector3());
        g.translate(-c.x, -c.y, -c.z);
        g.scale(1, 1, sy / sz);
        g.translate(c.x, c.y, c.z);
      }
      for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
      geos.push(g.index ? g.toNonIndexed() : g);
    });
    const geometry = mergeGeometries(geos, false);
    geometry.applyMatrix4(stretch);
    geometry.translate(0, -box.min.y * sy, 0);
    geometry.computeBoundingSphere();
    const mat = material.clone();
    mat.roughness = 0.35;
    mat.metalness = 0.25;
    out[name] = { geometry, material: mat, width: size[0], length: size[1], height: dim.y * sy };
  }
  return out;
}

// ---------------------------------------------------------------- city kit

/**
 * Returns a map name → { parts: [{ geometry, material }], box } for every
 * scene in the kit file. Geometry is in the model's own space (front = +z).
 */
export function prepareKit(gltf, { nightWindows = true, reuseMaterials = null } = {}) {
  const models = {};
  const materials = new Map();
  const fixMaterial = (m) => {
    if (materials.has(m)) return materials.get(m);
    // A lower-detail copy of the kit shares the full kit's materials (and so its textures).
    if (reuseMaterials?.has(m.name)) {
      materials.set(m, reuseMaterials.get(m.name));
      return reuseMaterials.get(m.name);
    }
    const mat = m.clone();
    // The kit stores "wear" masks in vertex colours for its engine shaders;
    // three.js would multiply them into the colour (a red smear). Turn off.
    mat.vertexColors = false;
    if (/FakeInterior/i.test(mat.name) && nightWindows) {
      // Fake interiors behind the windows glow, so the blocks read as lived-in at night.
      mat.emissiveMap = mat.map;
      mat.emissive = new THREE.Color(0xffffff);
      mat.emissiveIntensity = 0.55;
    }
    if (/Glass/i.test(mat.name)) {
      mat.transparent = true;
      mat.opacity = 0.35;
      mat.depthWrite = false;
    }
    // Keep the kit's own setting: it's authored double-sided, because many of
    // its walls are single sheets meant to be seen from both sides. Forcing
    // one-sided made walls vanish from behind (you could see into buildings).
    materials.set(m, mat);
    return mat;
  };
  for (const scene of gltf.scenes) {
    const rootNode = scene.children[0];
    if (!rootNode) continue;
    const name = rootNode.name.replace(/\.\d+$/, '').replace(/_\d{3}$/, '');
    scene.updateMatrixWorld(true);
    const byMat = new Map();
    scene.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.length > 1) return; // the kit uses one material per primitive
      const mat = fixMaterial(mats[0]);
      // (MI_InteriorWall / MI_InteriorFloor are kept: they're the backing walls
      // that close the building behind its windows.)
      const g = toFloatGeometry(o.geometry.clone());
      g.applyMatrix4(o.matrixWorld);
      for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat).push(g);
    });
    const parts = [];
    for (const [material, geos] of byMat) {
      const geometry = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
      if (!geometry) continue;
      geometry.computeBoundingSphere();
      parts.push({ geometry, material });
    }
    const box = new THREE.Box3().setFromObject(scene);
    models[name] = { parts, box, size: box.getSize(new THREE.Vector3()) };
  }
  // Remember the materials by name so a lower-detail file can reuse them.
  Object.defineProperty(models, 'materialsByName', { value: new Map([...materials.values()].map((m) => [m.name, m])), enumerable: false });
  return models;
}
