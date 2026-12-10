import * as THREE from 'three';

/**
 * Marshmallow geometry: a short cylinder with soft, rounded edges, made with
 * a lathe (a 2D side profile spun around the vertical axis).
 *
 *   radius ─┐   ╭──────╮  ← rounded top edge (corner radius)
 *           │   │      │
 *           └   ╰──────╯
 *
 * Colours are stored per vertex so many marshmallows can be merged into one
 * mesh: creamy white sides, with an optional toasted golden-brown top.
 */
export function marshmallowGeometry({ radius = 1, height = 1.2, corner = 0.3, segments = 40, toast = 0, tint = 0xf4e9db }) {
  const c = Math.min(corner, radius * 0.5, height * 0.5);
  const points = [new THREE.Vector2(0, -height / 2)];
  const arc = (cx, cy, from, to) => {
    for (let i = 0; i <= 6; i++) {
      const a = from + ((to - from) * i) / 6;
      points.push(new THREE.Vector2(cx + Math.cos(a) * c, cy + Math.sin(a) * c));
    }
  };
  arc(radius - c, -height / 2 + c, -Math.PI / 2, 0); // bottom edge
  arc(radius - c, height / 2 - c, 0, Math.PI / 2); // top edge
  points.push(new THREE.Vector2(0, height / 2));

  const geometry = new THREE.LatheGeometry(points, segments);
  const base = new THREE.Color(tint);
  const toasted = new THREE.Color(0xc98a46);
  const pos = geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / (height / 2); // -1 bottom … 1 top
    const r = Math.hypot(pos.getX(i), pos.getZ(i)) / radius;
    col.copy(base);
    // Slightly darker, "denser" looking towards the bottom (it sits in coffee),
    // plus a faint powdery speckle so big surfaces don't look like plastic.
    const speck = Math.sin(i * 12.9898) * 43758.5453;
    col.multiplyScalar(0.82 + 0.16 * (y * 0.5 + 0.5) + (speck - Math.floor(speck) - 0.5) * 0.05);
    if (toast > 0 && y > 0.55) {
      // A toasted crust: strongest in the middle of the top face.
      const amount = toast * Math.min(1, (y - 0.55) / 0.45) * (0.6 + 0.4 * (1 - r));
      col.lerp(toasted, amount);
    }
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** A soft, slightly glowing material that suits marshmallow. */
export function marshmallowMaterial() {
  return new THREE.MeshLambertMaterial({
    vertexColors: true,
    emissive: 0x1c120c, // lifts the shadows a little, like light passing through
  });
}
