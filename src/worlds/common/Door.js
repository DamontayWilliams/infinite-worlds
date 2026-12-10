import * as THREE from 'three';
import { mergeAll, colorize } from './environment.js';

/**
 * Door — a hinged door that swings open by itself as you walk up to it, and
 * closes again after you've gone. No loading, no fade: the room behind it is
 * already there, so stepping inside is seamless (in VR too).
 *
 * The door is built "closed" across an opening of `width` × `height`; the
 * hinge is on its left edge (as seen from `facing`, the side it opens toward).
 */
export class Door {
  /**
   * @param position  centre of the doorway, on the floor (world space)
   * @param rotationY which way the doorway faces (0 = the door's front faces +z)
   * @param options   { width, height, color, glass, glassMap }
   */
  constructor(position, rotationY = 0, { width = 1.1, height = 2.3, color = 0x2a1d14, glass = true, glassMap = null, openAngle = 1.5 } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'Door';
    this.group.position.copy(position);
    this.group.rotation.y = rotationY;
    this.center = position.clone();
    this.openAngle = openAngle;
    this.amount = 0; // 0 closed … 1 open

    // The hinge sits at the left edge; the slab hangs off it.
    this.hinge = new THREE.Group();
    this.hinge.position.set(-width / 2, 0, 0);
    this.group.add(this.hinge);

    // Slab + both handles are one mesh (coloured per part), the glass another:
    // 2 draw calls per door, which matters with a dozen doors in a street.
    const parts = [];
    const piece = (x0, x1, y0, y1) => {
      const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, 0.05);
      g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
      parts.push(colorize(g, color));
    };
    // With glass, the slab is a frame round a real opening you can see through.
    const gw = width * 0.66;
    const gh = height * 0.5;
    const gy = height * 0.62;
    if (glass) {
      piece(0, (width - gw) / 2, 0, height);
      piece((width + gw) / 2, width, 0, height);
      piece((width - gw) / 2, (width + gw) / 2, 0, gy - gh / 2);
      piece((width - gw) / 2, (width + gw) / 2, gy + gh / 2, height);
    } else piece(0, width, 0, height);
    for (const z of [0.05, -0.05]) {
      const handle = new THREE.CylinderGeometry(0.015, 0.015, 0.3, 8);
      handle.translate(width - 0.12, 1.05, z);
      parts.push(colorize(handle, 0xc9a24a));
    }
    const body = new THREE.Mesh(mergeAll(parts, { uv: false }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 }));
    body.castShadow = true;
    this.hinge.add(body);
    if (glass) {
      const mat = new THREE.MeshStandardMaterial({ map: glassMap, color: glassMap ? 0xffffff : 0x8aa0b8, transparent: true, opacity: glassMap ? 0.9 : 0.28, roughness: 0.05, metalness: 0.3, side: THREE.DoubleSide, depthWrite: false });
      mat.forceSinglePass = true;
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh), mat);
      pane.position.set(width / 2, gy, 0);
      this.hinge.add(pane);
    }
  }

  /** Swing open when someone is within `reach` metres; ease shut otherwise. */
  update(dt, playerPosition, reach = 2.4) {
    const d = Math.hypot(playerPosition.x - this.center.x, playerPosition.z - this.center.z);
    const sameFloor = Math.abs(playerPosition.y - this.center.y) < 1.5; // not a door on another storey
    const target = d < reach && sameFloor ? 1 : 0;
    this.amount += (target - this.amount) * Math.min(1, dt * (target ? 4 : 2));
    const e = this.amount * this.amount * (3 - 2 * this.amount);
    this.hinge.rotation.y = this.openAngle * e; // swings inward (toward -z), away from the street
  }
}

/**
 * Convert a room's local layout (walk box, obstacles) into world coordinates,
 * for a room placed with a 90°-multiple rotation — so boxes stay axis-aligned.
 */
export function roomTransform(position, rotationY) {
  const c = Math.round(Math.cos(rotationY));
  const s = Math.round(Math.sin(rotationY));
  const point = (x, z) => [position.x + x * c + z * s, position.z - x * s + z * c];
  const box = (b) => {
    const [ax, az] = point(b.minX, b.minZ);
    const [bx, bz] = point(b.maxX, b.maxZ);
    const out = { minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz) };
    if (b.y !== undefined) out.y = b.y;
    if (b.ramp) {
      // A ramp along local x or z becomes a ramp along world x or z.
      const r = b.ramp;
      const pa = r.axis === 'x' ? point(r.a, 0) : point(0, r.a);
      const pb = r.axis === 'x' ? point(r.b, 0) : point(0, r.b);
      const axis = Math.abs(pa[0] - pb[0]) > 1e-6 ? 'x' : 'z';
      const i = axis === 'x' ? 0 : 1;
      out.ramp = { axis, a: pa[i], b: pb[i], y0: r.y0, y1: r.y1 };
    }
    return out;
  };
  const obstacle = (o) => {
    if (o.r !== undefined) {
      const [x, z] = point(o.x, o.z);
      const out = { x, z, r: o.r };
      if (o.y !== undefined) out.y = o.y;
      return out;
    }
    return box(o);
  };
  return { point, box, obstacle };
}
