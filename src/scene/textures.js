// Procedural canvas textures for the ramen bowl. No image files needed.
import * as THREE from 'three';

export const BRAND = {
  red: '#ed1b24',
  redDeep: '#b81d23',
  white: '#fafafa',
  gray: '#646464',
  grayDark: '#333333',
  black: '#000000',
};

// Small seeded random so the bowl looks the same on every visit.
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(c, { color = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// Black lacquer bowl with a red seigaiha (wave) band. v = 0 is the foot, v = 1 the rim.
export function bowlOuterTexture() {
  const W = 2048;
  const H = 1024;
  const [c, g] = makeCanvas(W, H);
  g.fillStyle = '#0c0c0c';
  g.fillRect(0, 0, W, H);

  const band = (v0, v1) => [(1 - v1) * H, (1 - v0) * H];
  const [y0, y1] = band(0.5, 0.8);

  g.save();
  g.beginPath();
  g.rect(0, y0, W, y1 - y0);
  g.clip();
  const r = 64; // W / (2r) is a whole number, so the pattern wraps seamlessly
  let row = 0;
  for (let y = y0 - r; y <= y1 + r; y += r / 2, row++) {
    const off = (row % 2) * r;
    for (let x = -2 * r + off; x <= W + 2 * r; x += 2 * r) {
      g.fillStyle = '#0c0c0c';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      for (let k = 4; k >= 1; k--) {
        g.strokeStyle = k % 2 ? BRAND.red : '#7d1015';
        g.lineWidth = 6;
        g.beginPath();
        g.arc(x, y, (r * k) / 4 - 4, 0, Math.PI * 2);
        g.stroke();
      }
    }
  }
  g.restore();

  g.fillStyle = BRAND.red;
  g.fillRect(0, y0 - 20, W, 8);
  g.fillRect(0, y1 + 12, W, 8);
  const [rimY] = band(0.9, 0.93);
  g.fillRect(0, rimY, W, 12);
  return toTexture(c);
}

// Clear amber chicken broth with golden fat droplets. Planar UVs.
export function brothTexture() {
  const S = 1024;
  const [c, g] = makeCanvas(S);
  const R = rng(7);
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, '#c9853a');
  grd.addColorStop(0.6, '#b06a26');
  grd.addColorStop(1, '#7a3f12');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);

  // soft darker soy swirls
  g.filter = 'blur(14px)';
  for (let i = 0; i < 18; i++) {
    g.strokeStyle = `rgba(96,46,10,${0.15 + R() * 0.2})`;
    g.lineWidth = 20 + R() * 40;
    g.beginPath();
    const a0 = R() * Math.PI * 2;
    g.arc(R() * S, R() * S, 80 + R() * 200, a0, a0 + 1 + R() * 2);
    g.stroke();
  }
  g.filter = 'none';

  // fat droplets
  for (let i = 0; i < 520; i++) {
    const x = R() * S;
    const y = R() * S;
    const r = 1.5 + R() * R() * 18;
    g.fillStyle = `rgba(255,${(196 + R() * 40) | 0},110,${0.2 + R() * 0.3})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(120,60,15,0.3)';
    g.lineWidth = 1.2;
    g.stroke();
    if (r > 7) {
      g.fillStyle = 'rgba(255,246,220,0.6)';
      g.beginPath();
      g.arc(x - r * 0.35, y - r * 0.35, r * 0.22, 0, Math.PI * 2);
      g.fill();
    }
  }
  return toTexture(c);
}

// Cut face of a soft-boiled egg: bright white with a jammy, glossy yolk.
export function eggTexture() {
  const S = 256;
  const [c, g] = makeCanvas(S);
  g.fillStyle = '#fdfbf6';
  g.fillRect(0, 0, S, S);
  const grd = g.createRadialGradient(S * 0.5, S * 0.52, 0, S * 0.5, S * 0.52, S * 0.37);
  grd.addColorStop(0, '#f07c00');
  grd.addColorStop(0.45, '#f99200');
  grd.addColorStop(0.8, '#ffad14');
  grd.addColorStop(0.93, '#ffcf5a');
  grd.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = grd;
  g.beginPath();
  g.arc(S * 0.5, S * 0.52, S * 0.37, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,236,190,0.35)';
  g.beginPath();
  g.ellipse(S * 0.42, S * 0.43, 18, 8, -0.5, 0, Math.PI * 2);
  g.fill();
  return toTexture(c);
}

// Pulled chicken: tan base with fibres running along U.
export function fibreTexture() {
  const W = 256;
  const H = 128;
  const [c, g] = makeCanvas(W, H);
  const R = rng(31);
  g.fillStyle = '#d29a62';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 160; i++) {
    const y = R() * H;
    g.strokeStyle = R() > 0.5 ? `rgba(240,200,150,${0.3 + R() * 0.4})` : `rgba(140,80,35,${0.25 + R() * 0.35})`;
    g.lineWidth = 0.8 + R() * 2.4;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(W * 0.33, y + (R() - 0.5) * 10, W * 0.66, y + (R() - 0.5) * 10, W, y + (R() - 0.5) * 6);
    g.stroke();
  }
  return toTexture(c);
}

// Jalapeño ring: dark skin, green flesh, pale membrane with seeds.
export function jalapenoTexture() {
  const S = 256;
  const [c, g] = makeCanvas(S);
  const m = S / 2;
  const ring = (r, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(m, m, r, 0, Math.PI * 2);
    g.fill();
  };
  ring(m, '#1d4f17');
  const flesh = g.createRadialGradient(m, m, m * 0.5, m, m, m * 0.9);
  flesh.addColorStop(0, '#9fd067');
  flesh.addColorStop(1, '#4f9a2e');
  ring(m * 0.9, flesh);
  ring(m * 0.58, '#e9f1cf');
  // membrane spokes and seeds
  g.strokeStyle = 'rgba(190,215,140,0.9)';
  g.lineWidth = 6;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4;
    g.beginPath();
    g.moveTo(m, m);
    g.lineTo(m + Math.cos(a) * m * 0.58, m + Math.sin(a) * m * 0.58);
    g.stroke();
  }
  const R = rng(4);
  for (let i = 0; i < 12; i++) {
    const a = R() * Math.PI * 2;
    const d = m * (0.12 + R() * 0.3);
    g.fillStyle = '#fbf4d8';
    g.strokeStyle = 'rgba(170,150,90,0.6)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(m + Math.cos(a) * d, m + Math.sin(a) * d, 9, 6, a, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  return toTexture(c);
}

// Bok choy leaf (with alpha). U runs from the stem (left) to the tip (right).
export function bokLeafTexture() {
  const W = 512;
  const H = 320;
  const [c, g] = makeCanvas(W, H);
  const R = rng(12);
  g.beginPath();
  g.moveTo(0, H * 0.5);
  g.bezierCurveTo(W * 0.15, H * 0.12, W * 0.6, -H * 0.04, W * 0.96, H * 0.36);
  g.quadraticCurveTo(W * 1.02, H * 0.5, W * 0.96, H * 0.64);
  g.bezierCurveTo(W * 0.6, H * 1.04, W * 0.15, H * 0.88, 0, H * 0.5);
  g.closePath();
  const leaf = g.createLinearGradient(0, 0, W, 0);
  leaf.addColorStop(0, '#5d9e36');
  leaf.addColorStop(0.35, '#3f8a2a');
  leaf.addColorStop(1, '#2c6f22');
  g.fillStyle = leaf;
  g.fill();
  g.save();
  g.clip();
  // veins
  g.strokeStyle = 'rgba(200,232,150,0.55)';
  for (let i = 0; i < 9; i++) {
    const x0 = W * (0.12 + i * 0.09);
    for (const side of [-1, 1]) {
      g.lineWidth = 2 + R() * 2;
      g.beginPath();
      g.moveTo(x0, H * 0.5);
      g.quadraticCurveTo(x0 + W * 0.08, H * (0.5 + side * 0.22), x0 + W * 0.16, H * (0.5 + side * 0.46));
      g.stroke();
    }
  }
  // blotchy tone
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(${R() > 0.5 ? '120,180,70' : '20,60,15'},${0.08 + R() * 0.1})`;
    g.beginPath();
    g.arc(R() * W, R() * H, 8 + R() * 30, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
  // pale midrib running out of the stem
  const rib = g.createLinearGradient(0, 0, W * 0.75, 0);
  rib.addColorStop(0, '#eef4d2');
  rib.addColorStop(1, 'rgba(210,235,160,0.3)');
  g.strokeStyle = rib;
  g.lineCap = 'round';
  g.lineWidth = 26;
  g.beginPath();
  g.moveTo(0, H * 0.5);
  g.quadraticCurveTo(W * 0.4, H * 0.48, W * 0.78, H * 0.5);
  g.stroke();
  return toTexture(c);
}

// Cut face of a halved bok choy stem: pale layered rings.
export function bokFaceTexture() {
  const S = 256;
  const [c, g] = makeCanvas(S);
  g.fillStyle = '#eef3d8';
  g.fillRect(0, 0, S, S);
  for (let k = 7; k >= 1; k--) {
    const t = k / 7;
    g.strokeStyle = `rgba(170,205,120,${0.35 + (1 - t) * 0.3})`;
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(S * 0.5, S * (0.5 + (1 - t) * 0.12), S * 0.48 * t, S * 0.46 * t, 0, 0, Math.PI * 2);
    g.stroke();
  }
  const edge = g.createRadialGradient(S / 2, S / 2, S * 0.36, S / 2, S / 2, S * 0.5);
  edge.addColorStop(0, 'rgba(160,205,100,0)');
  edge.addColorStop(1, 'rgba(130,190,80,0.7)');
  g.fillStyle = edge;
  g.fillRect(0, 0, S, S);
  return toTexture(c);
}

// Cilantro leaf (with alpha): three toothed lobes.
export function cilantroTexture() {
  const S = 128;
  const [c, g] = makeCanvas(S);
  const lobe = (cx, cy, r) => {
    g.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const rr = r * (i % 2 ? 0.82 : 1);
      g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
  };
  g.fillStyle = '#3f9a2f';
  lobe(S * 0.5, S * 0.34, S * 0.22);
  lobe(S * 0.3, S * 0.6, S * 0.2);
  lobe(S * 0.7, S * 0.6, S * 0.2);
  g.strokeStyle = 'rgba(190,235,150,0.8)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(S * 0.5, S * 0.95);
  g.lineTo(S * 0.5, S * 0.55);
  g.moveTo(S * 0.5, S * 0.55);
  g.lineTo(S * 0.5, S * 0.22);
  g.moveTo(S * 0.5, S * 0.55);
  g.lineTo(S * 0.26, S * 0.66);
  g.moveTo(S * 0.5, S * 0.55);
  g.lineTo(S * 0.74, S * 0.66);
  g.stroke();
  return toTexture(c);
}

// Soft round sprite for steam.
export function steamTexture() {
  const S = 128;
  const [c, g] = makeCanvas(S);
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  return toTexture(c);
}

// Tiny round dot for floating particles.
export function dotTexture() {
  const S = 64;
  const [c, g] = makeCanvas(S);
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  return toTexture(c);
}
