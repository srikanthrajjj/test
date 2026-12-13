// All textures are painted in code at load time: small, sharp, no downloads.
import * as THREE from 'three';

let ANISO = 4;
export function setAniso(a) { ANISO = a; }

function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, { repeat = false, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = ANISO;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];
function noise(g, w, h, amt, alpha = 1) {
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; d[i + 3] = d[i + 3] * alpha; }
  g.putImageData(img, 0, 0);
}
function blotches(g, w, h, n, color, rmin, rmax, a) {
  for (let i = 0; i < n; i++) {
    const x = rnd(0, w), y = rnd(0, h), r = rnd(rmin, rmax);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, color.replace('A', a)); gr.addColorStop(1, color.replace('A', 0));
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

// ---------------------------------------------------------------- road
// 11 m wide x 12 m long tile, Indian city markings baked in
export const ROAD_W = 11, ROAD_TILE = 12;
export function asphalt() {
  const W = 512, H = 1024, [c, g] = cv(W, H);
  g.fillStyle = '#55555a'; g.fillRect(0, 0, W, H);
  noise(g, W, H, 34);
  blotches(g, W, H, 40, 'rgba(30,30,34,A)', 20, 90, 0.25);
  blotches(g, W, H, 25, 'rgba(120,118,110,A)', 15, 60, 0.18);
  // tyre polish in each lane
  const X = (m) => ((m + ROAD_W / 2) / ROAD_W) * W;
  for (const lx of [-3.5, 0, 3.5]) for (const o of [-0.75, 0.75]) {
    const gr = g.createLinearGradient(X(lx + o - 0.35), 0, X(lx + o + 0.35), 0);
    gr.addColorStop(0, 'rgba(20,20,24,0)'); gr.addColorStop(0.5, 'rgba(20,20,24,0.18)'); gr.addColorStop(1, 'rgba(20,20,24,0)');
    g.fillStyle = gr; g.fillRect(X(lx + o - 0.35), 0, X(0.7) - X(0), H);
  }
  // oil drops in lane centres
  for (const lx of [-3.5, 0, 3.5]) for (let i = 0; i < 5; i++) { g.fillStyle = 'rgba(15,15,18,0.25)'; g.beginPath(); g.ellipse(X(lx + rnd(-0.3, 0.3)), rnd(0, H), rnd(3, 9), rnd(5, 14), 0, 0, 7); g.fill(); }
  // repaired patch
  g.fillStyle = 'rgba(40,40,44,0.55)'; g.fillRect(X(rnd(-4, 2)), rnd(100, 800), rnd(60, 120), rnd(60, 160));
  // markings: dashed white lane dividers, solid yellow edges
  const Y = (m) => (m / ROAD_TILE) * H;
  g.fillStyle = 'rgba(240,240,232,0.92)';
  for (const dx of [-1.75, 1.75]) for (let z = 0; z < ROAD_TILE; z += 6) g.fillRect(X(dx) - 4, Y(z + 1), 8, Y(3));
  g.fillStyle = 'rgba(245,200,40,0.95)';
  for (const ex of [-5.25, 5.25]) g.fillRect(X(ex) - 5, 0, 10, H);
  noise(g, W, H, 18);
  const t = tex(c, { repeat: true });
  return t;
}
export function asphaltNormal() {
  const W = 256, [c, g] = cv(W, W);
  const h = new Float32Array(W * W);
  for (let i = 0; i < h.length; i++) h[i] = Math.random();
  for (let pass = 0; pass < 2; pass++) for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; h[i] = (h[i] * 2 + h[y * W + ((x + 1) % W)] + h[((y + 1) % W) * W + x]) / 4;
  }
  const img = g.createImageData(W, W), d = img.data;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const dx = (h[y * W + ((x + 1) % W)] - h[y * W + ((x + W - 1) % W)]) * 3, dy = (h[((y + 1) % W) * W + x] - h[((y + W - 1) % W) * W + x]) * 3;
    const n = new THREE.Vector3(-dx, -dy, 1).normalize();
    d[i * 4] = (n.x * 0.5 + 0.5) * 255; d[i * 4 + 1] = (n.y * 0.5 + 0.5) * 255; d[i * 4 + 2] = (n.z * 0.5 + 0.5) * 255; d[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, { repeat: true, srgb: false });
}
export function pavers() {
  const W = 256, [c, g] = cv(W, W);
  g.fillStyle = '#8d8a84'; g.fillRect(0, 0, W, W);
  const cols = ['#9c9890', '#8a857d', '#a39f97', '#7d7870', '#a08f84'];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
    const ox = (y % 2) * 32;
    g.fillStyle = pick(cols); g.fillRect(x * 64 + ox - 64 + 2, y * 32 + 2, 60, 28);
    g.fillRect(x * 64 + ox + 2, y * 32 + 2, 60, 28);
  }
  noise(g, W, W, 26);
  blotches(g, W, W, 8, 'rgba(60,55,50,A)', 8, 30, 0.25);
  return tex(c, { repeat: true });
}
export function kerb() {
  const [c, g] = cv(128, 32);
  g.fillStyle = '#f2c230'; g.fillRect(0, 0, 64, 32);
  g.fillStyle = '#1b1b1d'; g.fillRect(64, 0, 64, 32);
  noise(g, 128, 32, 30);
  g.fillStyle = 'rgba(80,70,60,0.35)'; g.fillRect(0, 24, 128, 8);
  return tex(c, { repeat: true });
}

// ---------------------------------------------------------------- buildings
// one bay (3 m) x one floor (3 m); walls are white so vertex colour tints them pastel
export function facade(style) {
  const W = 256, [c, g] = cv(W, W);
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, W, W);
  noise(g, W, W, 16);
  const dark = '#1d2430', frame = '#e8e4dc';
  const stain = (x, y, w, h) => { const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, 'rgba(70,60,50,0.28)'); gr.addColorStop(1, 'rgba(70,60,50,0)'); g.fillStyle = gr; g.fillRect(x, y, w, h); };
  // floor slab line
  g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(0, 0, W, 10);
  if (style === 0) { // balcony with railing and plants
    g.fillStyle = dark; g.fillRect(40, 40, 176, 190);
    g.fillStyle = '#3b3530'; g.fillRect(60, 60, 60, 170); // door
    g.fillStyle = 'rgba(140,170,200,0.35)'; g.fillRect(130, 70, 70, 80);
    g.fillStyle = '#d8d3c8'; g.fillRect(28, 30, 200, 14); // chajja
    g.fillStyle = '#eae6de'; g.fillRect(32, 160, 192, 10);
    g.strokeStyle = '#2b2b2e'; g.lineWidth = 4;
    for (let x = 40; x <= 216; x += 16) { g.beginPath(); g.moveTo(x, 170); g.lineTo(x, 236); g.stroke(); }
    g.fillRect(32, 228, 192, 10);
    for (const px of [56, 104, 190]) { g.fillStyle = '#8a4b2a'; g.fillRect(px - 10, 204, 20, 22); g.fillStyle = pick(['#2f7d32', '#3f8f3a', '#5aa043']); g.beginPath(); g.arc(px, 196, 18, 0, 7); g.fill(); }
    stain(30, 238, 200, 18);
  } else if (style === 1) { // window with grill and AC unit
    g.fillStyle = '#d6d0c4'; g.fillRect(36, 48, 184, 12);
    g.fillStyle = dark; g.fillRect(50, 62, 156, 120);
    g.fillStyle = 'rgba(150,180,210,0.35)'; g.fillRect(56, 68, 70, 108); g.fillRect(132, 68, 68, 108);
    g.strokeStyle = '#1a1a1a'; g.lineWidth = 3;
    for (let x = 60; x < 206; x += 14) { g.beginPath(); g.moveTo(x, 62); g.lineTo(x, 182); g.stroke(); }
    for (let y = 80; y < 182; y += 30) { g.beginPath(); g.moveTo(50, y); g.lineTo(206, y); g.stroke(); }
    g.fillStyle = '#e9e9e6'; g.fillRect(150, 196, 70, 44); g.fillStyle = '#9a9a96'; g.beginPath(); g.arc(178, 218, 16, 0, 7); g.fill();
    stain(50, 182, 156, 40);
  } else if (style === 2) { // two sliding windows, blue glass
    for (const x of [30, 140]) {
      g.fillStyle = '#d4cec2'; g.fillRect(x - 8, 52, 102, 12);
      g.fillStyle = frame; g.fillRect(x, 66, 86, 120);
      g.fillStyle = '#5d86a8'; g.fillRect(x + 6, 72, 36, 108); g.fillStyle = '#4b7091'; g.fillRect(x + 44, 72, 36, 108);
      g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x + 8, 74, 10, 60);
      stain(x, 186, 86, 30);
    }
  } else { // window with clothes line
    g.fillStyle = '#d4cec2'; g.fillRect(40, 46, 176, 12);
    g.fillStyle = dark; g.fillRect(54, 60, 148, 110);
    g.fillStyle = 'rgba(150,180,210,0.3)'; g.fillRect(60, 66, 136, 98);
    g.strokeStyle = '#444'; g.lineWidth = 2; g.beginPath(); g.moveTo(20, 190); g.lineTo(236, 196); g.stroke();
    let x = 28;
    while (x < 220) { const w = rnd(14, 30), h = rnd(26, 48); g.fillStyle = pick(['#d23b3b', '#2f6bd8', '#f2c230', '#ffffff', '#3aa35a', '#b04aa5', '#ff8a2a']); g.fillRect(x, 191, w, h); x += w + rnd(4, 10); }
    stain(54, 170, 148, 20);
  }
  return tex(c, { repeat: true });
}

const SHOPS = ['SRI LAKSHMI STORES', 'NAMMA BAKERY', 'CITY MOBILES', 'AMMA TIFFINS', 'RAJ MEDICALS', 'TEA STALL', 'GANESH HARDWARE', 'NEW STYLE TAILORS',
  'KUMAR FANCY STORE', 'CYCLE WORKS', 'DARSHINI HOTEL', 'VEG MEALS', 'XEROX & PRINT', 'SURYA ELECTRICALS', 'FLOUR MILL', 'SAI JUICE CENTRE'];
// 4 x 4 atlas of shop fronts, each 4 m wide x 3.2 m tall
export function shopAtlas() {
  const S = 256, [c, g] = cv(S * 4, S * 4);
  const signCols = [['#c62828', '#fff'], ['#1565c0', '#fff'], ['#f9a825', '#3b1d00'], ['#2e7d32', '#fff'], ['#ef6c00', '#fff'], ['#6a1b9a', '#ffe14d'], ['#ffffff', '#c62828'], ['#00838f', '#fff']];
  SHOPS.forEach((name, i) => {
    const ox = (i % 4) * S, oy = Math.floor(i / 4) * S;
    g.save(); g.translate(ox, oy);
    g.fillStyle = '#e9e4da'; g.fillRect(0, 0, S, S);
    const [bg, fg] = signCols[i % signCols.length];
    g.fillStyle = bg; g.fillRect(6, 8, S - 12, 62);
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3; g.strokeRect(6, 8, S - 12, 62);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 30; g.font = `900 ${fs}px sans-serif`;
    while (g.measureText(name).width > S - 30 && fs > 12) { fs -= 2; g.font = `900 ${fs}px sans-serif`; }
    g.fillText(name, S / 2, 40);
    const kind = i % 3;
    if (kind === 0) { // rolling shutter
      g.fillStyle = '#8e9196'; g.fillRect(10, 78, S - 20, 178);
      for (let y = 80; y < 256; y += 8) { g.fillStyle = y % 16 ? '#7b7e83' : '#a2a5aa'; g.fillRect(10, y, S - 20, 3); }
      g.fillStyle = 'rgba(40,40,40,0.5)'; g.fillRect(S / 2 - 14, 236, 28, 8);
    } else { // open shop with shelves
      g.fillStyle = '#2c2520'; g.fillRect(10, 78, S - 20, 178);
      for (let y = 96; y < 240; y += 34) {
        g.fillStyle = '#6d5643'; g.fillRect(16, y + 24, S - 32, 5);
        for (let x = 20; x < S - 24; x += rnd(9, 16)) { g.fillStyle = pick(['#e53935', '#fdd835', '#43a047', '#1e88e5', '#fb8c00', '#f5f5f5', '#8e24aa']); g.fillRect(x, y + rnd(2, 10), rnd(6, 12), 24 - rnd(0, 8)); }
      }
      if (kind === 2) { g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(10, 78, S - 20, 178); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(30, 90, 14, 150); }
      // hanging snack packets / garlands
      for (let x = 14; x < S - 14; x += 10) { g.fillStyle = pick(['#ff7043', '#ffca28', '#66bb6a', '#ef5350']); g.fillRect(x, 74, 7, rnd(10, 22)); }
    }
    g.restore();
  });
  noise(g, S * 4, S * 4, 12);
  return tex(c);
}

// ---------------------------------------------------------------- vehicles decal atlas
export const DECAL = {};
export function decalAtlas() {
  const W = 1024, H = 512, [c, g] = cv(W, H);
  const reg = (name, x, y, w, h) => { DECAL[name] = [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H]; };
  const plate = (x, y, bg, text) => {
    g.fillStyle = bg; g.fillRect(x, y, 256, 64); g.strokeStyle = '#111'; g.lineWidth = 5; g.strokeRect(x + 3, y + 3, 250, 58);
    g.fillStyle = '#111'; g.font = '900 34px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x + 128, y + 34);
  };
  plate(0, 0, '#f4f4f0', 'KA 01 MN 4521'); reg('plate', 0, 0, 256, 64);
  plate(256, 0, '#ffd22e', 'KA 05 C 7788'); reg('plateYellow', 256, 0, 256, 64);
  plate(512, 0, '#f4f4f0', 'KA 51 HX 2025'); reg('plateScooter', 512, 0, 256, 64);
  // bus route board (LED)
  g.fillStyle = '#0b0b0b'; g.fillRect(0, 64, 512, 64);
  g.fillStyle = '#ffb300'; g.font = '900 40px monospace'; g.textAlign = 'left'; g.fillText('500D', 18, 98); g.font = '800 30px monospace'; g.fillText('MAJESTIC', 170, 98);
  reg('busBoard', 0, 64, 512, 64);
  // taxi roof sign
  g.fillStyle = '#ffd22e'; g.fillRect(512, 64, 256, 64); g.fillStyle = '#111'; g.font = '900 44px sans-serif'; g.textAlign = 'center'; g.fillText('TAXI', 640, 98);
  reg('taxiSign', 512, 64, 256, 64);
  // truck back art: HORN OK PLEASE
  {
    const x = 0, y = 128, w = 512, h = 384;
    const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#ffcf33'); gr.addColorStop(1, '#ff8f1f');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.strokeStyle = '#c2185b'; g.lineWidth = 14; g.strokeRect(x + 10, y + 10, w - 20, h - 20);
    g.strokeStyle = '#1565c0'; g.lineWidth = 6; g.strokeRect(x + 26, y + 26, w - 52, h - 52);
    for (let i = 0; i < 14; i++) { g.fillStyle = ['#e53935', '#43a047', '#1e88e5', '#8e24aa'][i % 4]; g.beginPath(); g.arc(x + 40 + i * 33, y + 52, 9, 0, 7); g.fill(); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 italic 74px sans-serif'; g.lineWidth = 8; g.strokeStyle = '#fff'; g.strokeText('HORN', x + w / 2, y + 140); g.fillStyle = '#c62828'; g.fillText('HORN', x + w / 2, y + 140);
    g.font = '900 54px sans-serif'; g.fillStyle = '#1b5e20'; g.fillText('OK', x + w / 2, y + 210);
    g.font = '900 italic 66px sans-serif'; g.strokeText('PLEASE', x + w / 2, y + 280); g.fillStyle = '#1565c0'; g.fillText('PLEASE', x + w / 2, y + 280);
    g.font = '800 24px sans-serif'; g.fillStyle = '#4a148c'; g.fillText('USE DIPPER AT NIGHT', x + w / 2, y + 340);
    reg('truckArt', x, y, w, h);
  }
  // auto rear panel text
  g.fillStyle = '#1d1d1d'; g.fillRect(512, 128, 512, 96); g.fillStyle = '#ffd22e'; g.font = '900 34px sans-serif'; g.textAlign = 'center';
  g.fillText('NAMMA AUTO', 768, 166); g.font = '700 22px sans-serif'; g.fillStyle = '#fff'; g.fillText('Meter Fare Only', 768, 200);
  reg('autoBack', 512, 128, 512, 96);
  // speed breaker sign + road work sign
  g.fillStyle = '#ffffff'; g.fillRect(512, 224, 256, 256);
  g.fillStyle = '#d32f2f'; g.beginPath(); g.moveTo(640, 236); g.lineTo(756, 460); g.lineTo(524, 460); g.closePath(); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(640, 280); g.lineTo(718, 434); g.lineTo(562, 434); g.closePath(); g.fill();
  g.fillStyle = '#111'; g.beginPath(); g.ellipse(640, 410, 50, 16, 0, Math.PI, 0); g.fill(); g.fillRect(586, 408, 108, 6);
  reg('signBreaker', 512, 224, 256, 256);
  g.fillStyle = '#ffd22e'; g.fillRect(768, 224, 256, 256); g.strokeStyle = '#111'; g.lineWidth = 10; g.strokeRect(776, 232, 240, 240);
  g.fillStyle = '#111'; g.font = '900 44px sans-serif'; g.fillText('ROAD', 896, 300); g.fillText('WORK', 896, 352); g.font = '800 30px sans-serif'; g.fillText('AHEAD', 896, 404);
  reg('signWork', 768, 224, 256, 256);
  return tex(c);
}

export function stripes(a = '#f2c230', b = '#151515', diagonal = true) {
  const [c, g] = cv(128, 32);
  g.fillStyle = a; g.fillRect(0, 0, 128, 32);
  g.fillStyle = b;
  for (let x = -32; x < 160; x += 32) { g.beginPath(); if (diagonal) { g.moveTo(x, 32); g.lineTo(x + 16, 32); g.lineTo(x + 32, 0); g.lineTo(x + 16, 0); } else { g.rect(x, 0, 16, 32); } g.fill(); }
  noise(g, 128, 32, 20);
  return tex(c, { repeat: true });
}

export function coinFace() {
  const [c, g] = cv(128, 128);
  const gr = g.createRadialGradient(50, 44, 6, 64, 64, 64);
  gr.addColorStop(0, '#fff2a8'); gr.addColorStop(0.6, '#ffc928'); gr.addColorStop(1, '#c98b00');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#a86f00'; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.stroke();
  g.fillStyle = '#9a6400'; g.font = '900 78px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('₹', 66, 70);
  g.fillStyle = '#fff3b0'; g.fillText('₹', 62, 66);
  return tex(c);
}

export function skyline() {
  const [c, g] = cv(1024, 256);
  g.clearRect(0, 0, 1024, 256);
  let x = 0;
  while (x < 1024) {
    const w = rnd(30, 90), h = rnd(40, 200);
    g.fillStyle = `rgba(${150 + rnd(-10, 10)},${120 + rnd(-10, 10)},${130 + rnd(-10, 10)},0.85)`;
    g.fillRect(x, 256 - h, w, h);
    g.fillStyle = 'rgba(255,230,180,0.25)';
    for (let yy = 256 - h + 8; yy < 250; yy += 12) for (let xx = x + 5; xx < x + w - 6; xx += 10) if (Math.random() < 0.3) g.fillRect(xx, yy, 4, 5);
    x += w + rnd(0, 10);
  }
  return tex(c, { repeat: true });
}

// ---------------------------------------------------------------- realistic additions
export function leafCard() {
  const S = 256, [c, g] = cv(S, S);
  g.clearRect(0, 0, S, S);
  // a few twigs
  g.strokeStyle = 'rgba(70,52,36,0.9)'; g.lineWidth = 3;
  for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(S / 2, S); g.quadraticCurveTo(rnd(40, 216), rnd(120, 200), rnd(20, 236), rnd(20, 160)); g.stroke(); }
  const greens = ['#2f5d1f', '#3b6e26', '#4a7f2d', '#567f2a', '#2a4f1a', '#61892f', '#3f6a22'];
  for (let i = 0; i < 520; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.pow(Math.random(), 0.6) * S * 0.47;
    const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r * 0.9;
    g.save(); g.translate(x, y); g.rotate(rnd(0, Math.PI * 2));
    g.fillStyle = pick(greens); g.globalAlpha = rnd(0.85, 1);
    g.beginPath(); g.ellipse(0, 0, rnd(5, 9), rnd(2.5, 4.5), 0, 0, Math.PI * 2); g.fill();
    if (Math.random() < 0.3) { g.fillStyle = 'rgba(190,210,120,0.35)'; g.beginPath(); g.ellipse(-1, -1, 3, 1.5, 0, 0, 7); g.fill(); }
    g.restore();
  }
  const t = tex(c); t.premultiplyAlpha = false;
  return t;
}

const SIGN_NAMES = [['SRI LAKSHMI', 'GENERAL STORES'], ['NAMMA', 'BAKERY & SWEETS'], ['CITY MOBILES', 'Repair • Recharge'], ['AMMA', 'TIFFIN CENTRE'], ['RAJ', 'MEDICALS'], ['UDUPI', 'DARSHINI'],
  ['GANESH', 'HARDWARES'], ['NEW STYLE', 'TAILORS'], ['KUMAR', 'FANCY STORE'], ['SURYA', 'ELECTRICALS'], ['SAI', 'JUICE CENTRE'], ['XEROX', '& PRINTOUTS'],
  ['VINAYAKA', 'TRADERS'], ['BENGALURU', 'OPTICALS'], ['FRESH', 'CHICKEN CENTRE'], ['MAHALAKSHMI', 'SILKS']];
// 4 x 4 atlas of flex signboards, each 4 m x 0.9 m
export function signAtlas() {
  const W = 512, H = 128, [c, g] = cv(W * 4, H * 4);
  const bgs = [['#b71c1c', '#ffeb3b', '#fff'], ['#0d47a1', '#fff', '#ffeb3b'], ['#f9a825', '#3e2723', '#b71c1c'], ['#1b5e20', '#fff', '#ffeb3b'], ['#e65100', '#fff', '#fff'], ['#4a148c', '#ffeb3b', '#fff'], ['#fafafa', '#c62828', '#1a237e'], ['#006064', '#fff', '#ffeb3b']];
  SIGN_NAMES.forEach(([a, b], i) => {
    const ox = (i % 4) * W, oy = Math.floor(i / 4) * H;
    const [bg, c1, c2] = bgs[i % bgs.length];
    const gr = g.createLinearGradient(0, oy, 0, oy + H); gr.addColorStop(0, bg); gr.addColorStop(1, bg);
    g.fillStyle = gr; g.fillRect(ox, oy, W, H);
    const sh = g.createLinearGradient(0, oy, 0, oy + H); sh.addColorStop(0, 'rgba(255,255,255,0.18)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.2)');
    g.fillStyle = sh; g.fillRect(ox, oy, W, H);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowOffsetY = 3; g.shadowBlur = 3;
    let fs = 54; g.font = `900 ${fs}px sans-serif`; while (g.measureText(a).width > W - 40) { fs -= 2; g.font = `900 ${fs}px sans-serif`; }
    g.fillStyle = c1; g.fillText(a, ox + W / 2, oy + 46);
    g.font = '800 30px sans-serif'; g.fillStyle = c2; g.fillText(b, ox + W / 2, oy + 98);
    g.shadowColor = 'transparent';
    g.fillStyle = 'rgba(0,0,0,0.12)'; for (let k = 0; k < 6; k++) g.fillRect(ox + rnd(0, W), oy + H - rnd(4, 20), rnd(2, 5), rnd(10, 24)); // weathering streaks
  });
  noise(g, W * 4, H * 4, 10);
  return tex(c);
}

// dark interiors for open shops (shelves seen from the street)
export function interiorAtlas() {
  const S = 256, [c, g] = cv(S * 4, S);
  for (let k = 0; k < 4; k++) {
    const ox = k * S;
    g.fillStyle = '#1b1714'; g.fillRect(ox, 0, S, S);
    const light = g.createRadialGradient(ox + S / 2, 10, 5, ox + S / 2, 40, 200); light.addColorStop(0, 'rgba(255,236,200,0.35)'); light.addColorStop(1, 'rgba(0,0,0,0)');
    for (let y = 40; y < S - 10; y += 46) {
      g.fillStyle = '#4b3a2c'; g.fillRect(ox + 8, y + 36, S - 16, 5);
      for (let x = ox + 10; x < ox + S - 14; x += rnd(8, 14)) { g.fillStyle = pick(['#8d2f2f', '#c9a227', '#2f6d3a', '#2a4d8f', '#b86a24', '#d8d2c4', '#6b3a7a']); g.globalAlpha = 0.75; g.fillRect(x, y + rnd(6, 16), rnd(6, 11), 34 - rnd(4, 14)); }
      g.globalAlpha = 1;
    }
    g.fillStyle = light; g.fillRect(ox, 0, S, S);
    g.fillStyle = '#3a2d22'; g.fillRect(ox, S - 30, S, 30); // counter
  }
  noise(g, S * 4, S, 14);
  return tex(c);
}
