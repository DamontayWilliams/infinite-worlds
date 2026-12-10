import * as THREE from 'three';

/**
 * Procedural textures, painted onto <canvas> elements with ordinary 2D drawing
 * commands. Nothing is downloaded: brick walls, wood floors, lit windows and
 * shop signs are all drawn here when a world loads.
 *
 * Every function caches its result by name, because the same brick texture
 * can be reused by many walls. BaseWorld.dispose() frees them when the world
 * unloads, so the cache is cleared at the same time (see clearTextureCache).
 */
const cache = new Map();

export function clearTextureCache() {
  // Free them too: with streaming, some cached textures may no longer be in
  // the scene when a world closes (their chunk unloaded earlier), so the
  // world's own clean-up wouldn't find them.
  for (const t of cache.values()) t?.dispose?.();
  cache.clear();
}

function cached(key, make) {
  const hit = cache.get(key);
  // A disposed texture has no image data on the GPU any more: rebuild it.
  if (hit && !hit.userData.disposed) return hit;
  const tex = make();
  tex.userData.cached = true; // shared: streaming chunks must not free it on unload
  tex.addEventListener('dispose', () => (tex.userData.disposed = true));
  cache.set(key, tex);
  return tex;
}

function canvasTexture(width, height, draw, { repeat = true, color = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(canvas);
  if (color) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4; // keeps floors and walls crisp at glancing angles
  return tex;
}

/** Tiny deterministic random for textures (so walls look the same each visit). */
function rand(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function speckle(ctx, w, h, r, amount, alpha = 0.06) {
  for (let i = 0; i < amount; i++) {
    ctx.fillStyle = r() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha * 0.7})`;
    ctx.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}

// ---------------------------------------------------------------- facades

/**
 * A building facade: 8 columns × 8 floors of windows on one 512px tile.
 * Returns { map, emissiveMap }: `map` is the wall in daylight colours,
 * `emissiveMap` is black except for the lit windows, which then glow at night.
 * One tile = 24 m × 24 m of wall (3 m per window bay / storey).
 */
/** Window sizes per facade style (fraction of a 3 m bay), shared with the PBR maps. */
export const FACADE_LAYOUT = {
  brick: { wall: '#7a4536', trim: '#5a3027', glass: '#1c2230', lit: 0.38, w: 0.42, h: 0.55 },
  stone: { wall: '#a08c74', trim: '#7e6c58', glass: '#1d2533', lit: 0.32, w: 0.4, h: 0.6 },
  modern: { wall: '#4b5462', trim: '#39404b', glass: '#1a2433', lit: 0.45, w: 0.78, h: 0.7 },
};

export function facadeTextures(style) {
  const key = `facade:${style}`;
  const st = FACADE_LAYOUT[style];
  const r = rand(style.length * 977);
  const litCells = [];
  for (let i = 0; i < 64; i++) {
    if (r() < st.lit) {
      const warm = r();
      litCells.push({
        i,
        color: warm < 0.7 ? `hsl(${32 + r() * 14},90%,${62 + r() * 14}%)` : warm < 0.9 ? 'hsl(45,60%,82%)' : 'hsl(210,40%,72%)',
        level: 0.55 + r() * 0.45,
      });
    }
  }
  const drawWindows = (ctx, size, emissive) => {
    const cell = size / 8;
    const ww = cell * st.w;
    const wh = cell * st.h;
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const i = row * 8 + col;
        const x = col * cell + (cell - ww) / 2;
        const y = row * cell + (cell - wh) / 2 + cell * 0.05;
        const lit = litCells.find((c) => c.i === i);
        if (emissive) {
          if (!lit) continue;
          ctx.globalAlpha = lit.level;
          ctx.fillStyle = lit.color;
          ctx.fillRect(x, y, ww, wh);
          // curtains / blinds: a darker band so lit windows aren't flat blocks
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = '#000';
          ctx.fillRect(x, y, ww, wh * (0.12 + ((i * 7) % 5) * 0.08));
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = st.trim;
          ctx.fillRect(x - 3, y - 3, ww + 6, wh + 8); // frame + sill
          ctx.fillStyle = lit ? '#e8c48a' : st.glass;
          ctx.fillRect(x, y, ww, wh);
          if (style !== 'modern') {
            ctx.fillStyle = st.trim;
            ctx.fillRect(x + ww / 2 - 1, y, 2, wh); // mullion
          }
        }
      }
    }
  };
  const map = cached(key + ':map', () =>
    canvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = st.wall;
      ctx.fillRect(0, 0, w, h);
      const rr = rand(7);
      if (style === 'brick') {
        for (let y = 0; y < h; y += 6) {
          ctx.fillStyle = 'rgba(0,0,0,0.08)';
          ctx.fillRect(0, y, w, 1);
        }
      }
      if (style === 'modern') {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        for (let x = 0; x < w; x += 64) ctx.fillRect(x, 0, 2, h);
      }
      for (let y = 0; y < h; y += 64) {
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(0, y + 60, w, 4); // floor bands
      }
      speckle(ctx, w, h, rr, 2500);
      drawWindows(ctx, 512, false);
    })
  );
  const emissiveMap = cached(key + ':emissive', () =>
    canvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      drawWindows(ctx, 512, true);
    })
  );
  return { map, emissiveMap };
}

/** Four ground-floor shopfront designs side by side (an "atlas"). */
export function shopfrontAtlas() {
  return cached('shopfronts', () =>
    canvasTexture(1024, 256, (ctx) => {
      const designs = [
        { frame: '#2b2a33', glow: '#f2c27c', sign: '#7a2e2e' },
        { frame: '#1f3a33', glow: '#ffe1a8', sign: '#1f3a33' },
        { frame: '#3a2a1f', glow: '#d8b07a', sign: '#c9a24a' },
        { frame: '#25262b', glow: null, sign: '#3c3f47' }, // closed, shutter down
      ];
      designs.forEach((d, i) => {
        const x0 = i * 256;
        ctx.fillStyle = d.frame;
        ctx.fillRect(x0, 0, 256, 256);
        ctx.fillStyle = d.sign;
        ctx.fillRect(x0 + 10, 14, 236, 44);
        ctx.fillStyle = 'rgba(255,240,220,0.55)';
        for (let k = 0; k < 6; k++) ctx.fillRect(x0 + 30 + k * 34, 30, 20, 10); // unreadable lettering
        if (d.glow) {
          const g = ctx.createLinearGradient(0, 70, 0, 246);
          g.addColorStop(0, d.glow);
          g.addColorStop(1, '#5a3a22');
          ctx.fillStyle = g;
          ctx.fillRect(x0 + 16, 74, 150, 170);
          ctx.fillStyle = 'rgba(30,20,15,0.6)';
          ctx.fillRect(x0 + 16, 180, 150, 64); // counter silhouette
          ctx.fillStyle = '#4a3b30';
          ctx.fillRect(x0 + 182, 74, 58, 170); // door
          ctx.fillStyle = d.glow;
          ctx.globalAlpha = 0.6;
          ctx.fillRect(x0 + 190, 84, 42, 90);
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = '#4a4c52';
          for (let y = 74; y < 246; y += 8) ctx.fillRect(x0 + 16, y, 224, 5);
        }
      });
    }, { repeat: false })
  );
}

// ---------------------------------------------------------------- surfaces

export function asphaltTexture() {
  return cached('asphalt', () =>
    canvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#2a2a2e';
      ctx.fillRect(0, 0, w, h);
      speckle(ctx, w, h, rand(3), 4000, 0.12);
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.moveTo(30, 0);
      ctx.bezierCurveTo(60, 80, 10, 150, 50, 256);
      ctx.stroke();
    })
  );
}

export function sidewalkTexture() {
  return cached('sidewalk', () =>
    canvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#77736e';
      ctx.fillRect(0, 0, w, h);
      speckle(ctx, w, h, rand(5), 2500, 0.08);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(0, 0, w, 3);
      ctx.fillRect(0, 0, 3, h);
    })
  );
}

export function brickTexture() {
  return cached('brick', () =>
    canvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#d9c7b0'; // mortar
      ctx.fillRect(0, 0, w, h);
      const r = rand(11);
      const bw = 64;
      const bh = 26;
      for (let row = 0; row * bh < h; row++) {
        const offset = row % 2 ? bw / 2 : 0;
        for (let x = -bw; x < w + bw; x += bw) {
          const l = 30 + r() * 14;
          ctx.fillStyle = `hsl(${10 + r() * 10},${38 + r() * 14}%,${l}%)`;
          ctx.fillRect(x + offset + 2, row * bh + 2, bw - 4, bh - 4);
        }
      }
      speckle(ctx, w, h, r, 3000, 0.07);
    })
  );
}

export function woodTexture(tone = 'warm') {
  return cached('wood:' + tone, () =>
    canvasTexture(512, 512, (ctx, w, h) => {
      const r = rand(tone.length * 31);
      const base = tone === 'dark' ? [22, 40, 18] : [28, 45, 34];
      const plank = 64;
      for (let y = 0; y < h; y += plank) {
        const l = base[2] + r() * 8 - 4;
        ctx.fillStyle = `hsl(${base[0] + r() * 6},${base[1]}%,${l}%)`;
        ctx.fillRect(0, y, w, plank);
        // grain lines
        for (let k = 0; k < 14; k++) {
          ctx.strokeStyle = `rgba(0,0,0,${0.05 + r() * 0.08})`;
          ctx.beginPath();
          const yy = y + r() * plank;
          ctx.moveTo(0, yy);
          ctx.bezierCurveTo(w * 0.3, yy + r() * 6 - 3, w * 0.6, yy + r() * 6 - 3, w, yy);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(0, y, w, 2);
        const seam = r() * w;
        ctx.fillRect(seam, y, 2, plank);
      }
    })
  );
}

export function plasterTexture(color = '#e6d4bb') {
  return cached('plaster:' + color, () =>
    canvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      speckle(ctx, w, h, rand(13), 3000, 0.04);
    })
  );
}

// ---------------------------------------------------------------- signs & art

/** A painted sign. Returns a texture sized to the text. */
export function signTexture(text, { width = 1024, height = 256, bg = '#1f3a33', fg = '#f6e3bf', font = 'Georgia, serif', italic = true, border = '#c9a24a' } = {}) {
  return cached(`sign:${text}:${bg}:${fg}`, () =>
    canvasTexture(width, height, (ctx, w, h) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      if (border) {
        ctx.strokeStyle = border;
        ctx.lineWidth = 8;
        ctx.strokeRect(14, 14, w - 28, h - 28);
      }
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `${italic ? 'italic ' : ''}${Math.floor(h * 0.48)}px ${font}`;
      ctx.fillText(text, w / 2, h / 2 + 4);
    }, { repeat: false })
  );
}

/** A glowing neon "OPEN" sign — hung in the window of every place you can walk into. */
export function neonOpenTexture() {
  return cached('neon:open', () =>
    canvasTexture(256, 112, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 64px Arial, sans-serif';
      ctx.lineJoin = 'round';
      // Soft halo, then the bright tube.
      ctx.shadowColor = '#ff3a5a';
      ctx.shadowBlur = 18;
      ctx.strokeStyle = '#ff5a78';
      ctx.lineWidth = 6;
      ctx.strokeText('OPEN', w / 2, h / 2 + 3);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffe0e8';
      ctx.fillText('OPEN', w / 2, h / 2 + 3);
      ctx.strokeStyle = '#3ad8ff';
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 8, w - 20, h - 16);
    }, { repeat: false })
  );
}

export function awningTexture(a = '#7a2e2e', b = '#efe2c8') {
  return cached(`awning:${a}:${b}`, () =>
    canvasTexture(256, 64, (ctx, w, h) => {
      const stripe = 32;
      for (let x = 0; x < w; x += stripe) {
        ctx.fillStyle = (x / stripe) % 2 ? b : a;
        ctx.fillRect(x, 0, stripe, h);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.15)';
      ctx.fillRect(0, h - 8, w, 8);
    })
  );
}

/** Chalkboard menu. */
export function chalkboardTexture(title, lines) {
  return cached('chalk:' + title, () =>
    canvasTexture(512, 384, (ctx, w, h) => {
      ctx.fillStyle = '#1e2420';
      ctx.fillRect(0, 0, w, h);
      speckle(ctx, w, h, rand(17), 2500, 0.05);
      ctx.strokeStyle = '#6b4a2e';
      ctx.lineWidth = 18;
      ctx.strokeRect(0, 0, w, h);
      ctx.fillStyle = '#f1ead8';
      ctx.textAlign = 'center';
      ctx.font = 'italic 44px Georgia, serif';
      ctx.fillText(title, w / 2, 66);
      ctx.font = '26px Georgia, serif';
      ctx.textAlign = 'left';
      lines.forEach(([item, price], i) => {
        const y = 128 + i * 42;
        ctx.fillStyle = 'rgba(241,234,216,0.9)';
        ctx.fillText(item, 46, y);
        ctx.textAlign = 'right';
        ctx.fillText(price, w - 46, y);
        ctx.textAlign = 'left';
      });
    }, { repeat: false })
  );
}

/**
 * The view through a window at night: soft blue dusk with out-of-focus
 * streetlights (bokeh). Used for the café windows and the shop interior.
 */
export function nightWindowTexture() {
  return cached('nightwindow', () =>
    canvasTexture(512, 512, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#1b2740');
      g.addColorStop(0.6, '#2e3550');
      g.addColorStop(1, '#4a3a3a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const r = rand(23);
      for (let i = 0; i < 40; i++) {
        const x = r() * w;
        const y = h * 0.35 + r() * h * 0.5;
        const rad = 6 + r() * 26;
        const b = ctx.createRadialGradient(x, y, 0, x, y, rad);
        const warm = r() < 0.75;
        b.addColorStop(0, warm ? 'rgba(255,200,130,0.85)' : 'rgba(170,200,255,0.7)');
        b.addColorStop(1, 'rgba(255,200,130,0)');
        ctx.fillStyle = b;
        ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      // window muntins
      ctx.fillStyle = 'rgba(20,14,10,0.85)';
      ctx.fillRect(w / 2 - 5, 0, 10, h);
      ctx.fillRect(0, h * 0.42, w, 10);
    }, { repeat: false })
  );
}

/** The café seen from the street: warm interior glow, pendant lights, silhouettes. */
export function cafeInteriorTexture() {
  return cached('cafeinterior', () =>
    canvasTexture(512, 512, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#5a3524');
      g.addColorStop(0.5, '#b8743e');
      g.addColorStop(1, '#3a2418');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) {
        const x = 70 + i * 120;
        ctx.strokeStyle = 'rgba(30,18,10,0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 120);
        ctx.stroke();
        const b = ctx.createRadialGradient(x, 130, 0, x, 130, 60);
        b.addColorStop(0, 'rgba(255,226,170,1)');
        b.addColorStop(1, 'rgba(255,200,120,0)');
        ctx.fillStyle = b;
        ctx.fillRect(x - 60, 70, 120, 120);
      }
      ctx.fillStyle = 'rgba(30,18,12,0.85)';
      ctx.fillRect(0, 360, w, 152); // counter
      ctx.fillRect(90, 300, 40, 60); // a customer
      ctx.beginPath();
      ctx.arc(110, 290, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(330, 310, 34, 50);
      ctx.beginPath();
      ctx.arc(347, 300, 15, 0, Math.PI * 2);
      ctx.fill();
    }, { repeat: false })
  );
}

/** A small abstract painting — warm colour fields, like a study for this world. */
export function paintingTexture(seed) {
  return cached('painting:' + seed, () =>
    canvasTexture(256, 320, (ctx, w, h) => {
      const r = rand(seed * 101 + 7);
      const hue = r() * 50;
      ctx.fillStyle = `hsl(${hue + 200},30%,18%)`;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 7; i++) {
        ctx.fillStyle = `hsla(${hue + r() * 60},${50 + r() * 30}%,${40 + r() * 30}%,0.55)`;
        const x = r() * w;
        const y = r() * h;
        const rad = 30 + r() * 90;
        ctx.beginPath();
        ctx.ellipse(x, y, rad, rad * (0.5 + r()), r() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      // a tiny glowing dot — the next world, always hidden somewhere
      const b = ctx.createRadialGradient(w * 0.62, h * 0.38, 0, w * 0.62, h * 0.38, 16);
      b.addColorStop(0, 'rgba(255,230,180,1)');
      b.addColorStop(1, 'rgba(255,230,180,0)');
      ctx.fillStyle = b;
      ctx.fillRect(0, 0, w, h);
    }, { repeat: false })
  );
}

// ---------------------------------------------------------------- coffee

/** Swirls of crema on dark coffee, for the surface of the coffee ocean. */
export function cremaSwirlTexture() {
  return cached('crema-swirl', () =>
    canvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#2c180c';
      ctx.fillRect(0, 0, w, h);
      const r = rand(41);
      // Big soft blotches of lighter crema...
      for (let i = 0; i < 26; i++) {
        const x = r() * w;
        const y = r() * h;
        const rad = 30 + r() * 110;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, `rgba(${110 + r() * 30},${70 + r() * 20},${42 + r() * 15},0.4)`);
        g.addColorStop(1, 'rgba(120,70,40,0)');
        ctx.fillStyle = g;
        // draw 9 times offset so the tile wraps seamlessly
        for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
          ctx.save();
          ctx.translate(dx, dy);
          ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
          ctx.restore();
        }
      }
      // ...and thin swirling ribbons of foam.
      ctx.lineCap = 'round';
      for (let i = 0; i < 18; i++) {
        ctx.strokeStyle = `rgba(${200 + r() * 25},${168 + r() * 25},${130 + r() * 25},${0.12 + r() * 0.18})`;
        ctx.lineWidth = 2 + r() * 7;
        let x = r() * w;
        let y = r() * h;
        let a = r() * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 40; k++) {
          a += (r() - 0.45) * 0.5;
          x += Math.cos(a) * 9;
          y += Math.sin(a) * 9;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    })
  );
}

/**
 * A ripple "normal map": colours that encode which way the surface tilts at
 * each pixel. The lighting reads it to fake tiny waves, so a flat disc looks
 * like rippling liquid with no extra geometry. Built from overlapping sine waves
 * that tile seamlessly.
 */
export function rippleNormalTexture() {
  return cached('ripples', () =>
    canvasTexture(256, 256, (ctx, w, h) => {
      const img = ctx.createImageData(w, h);
      const waves = [
        [3, 2, 0.0],
        [-2, 5, 1.3],
        [5, -3, 2.1],
        [1, 7, 0.7],
      ];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let dx = 0;
          let dy = 0;
          for (const [kx, ky, p] of waves) {
            const phase = ((kx * x) / w + (ky * y) / h) * Math.PI * 2 + p;
            const c = Math.cos(phase);
            dx += kx * c;
            dy += ky * c;
          }
          const s = 0.035;
          const nx = -dx * s;
          const ny = -dy * s;
          const len = Math.hypot(nx, ny, 1);
          const i = (y * w + x) * 4;
          img.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
          img.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
          img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
          img.data[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    }, { color: false })
  );
}
