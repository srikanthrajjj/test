// Football 3D: prototype scene
// Stadium pitch + goals + ball physics + animated GLB player with joystick and shoot controls.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ---------------------------------------------------------------- constants
const PITCH_W = 64, PITCH_L = 100, HW = PITCH_W / 2, HL = PITCH_L / 2;
const GOAL_W = 7.32, GOAL_H = 2.44, GOAL_D = 2.2, POST_R = 0.06;
const BALL_R = 0.13; // slightly bigger than a real ball (0.11) so it reads well on a phone
const BOARD_X = HW + 4, BOARD_Z = HL + 5;
const GRAVITY = 9.81;
const LINE_W = 0.12;
const GROUND_W = 150, GROUND_L = 190;

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- renderer
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x16305c, 160, 430);
const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 700);
const maxAniso = renderer.capabilities.getMaxAnisotropy();

// ---------------------------------------------------------------- sky
{
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x050f2b) },
      mid: { value: new THREE.Color(0x2a5fae) },
      bottom: { value: new THREE.Color(0x0a1830) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, pow(clamp(h * 1.6, 0.0, 1.0), 0.55)) : mix(mid, bottom, clamp(-h * 5.0, 0.0, 1.0));
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), mat));
}

// ---------------------------------------------------------------- lights
const hemi = new THREE.HemisphereLight(0xd6e6ff, 0x24461a, 1.15);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff3dd, 2.3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 140 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const SUN_OFFSET = new THREE.Vector3(-22, 42, 18);

// ---------------------------------------------------------------- textures (all generated, no downloads)
function canvasTex(cv, repeat = false) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function grassTexture() {
  const W = 1024, H = 1296;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  for (let py = 0; py < H; py++) {
    const z = ((py + 0.5) / H) * GROUND_L - GROUND_L / 2;
    for (let px = 0; px < W; px++) {
      const x = ((px + 0.5) / W) * GROUND_W - GROUND_W / 2;
      let r, g, b;
      if (Math.abs(x) < HW + 2.5 && Math.abs(z) < HL + 3) {
        if (Math.floor((z + HL) / 6.25) & 1) { r = 64; g = 142; b = 48; } else { r = 52; g = 124; b = 40; }
      } else { r = 42; g = 98; b = 35; }
      const n = (Math.random() - 0.5) * 16;
      const i = (py * W + px) * 4;
      d[i] = r + n; d[i + 1] = g + n * 1.25; d[i + 2] = b + n * 0.6; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvasTex(cv);
}

function ballTexture() {
  // Classic 32-panel ball. Each pixel is assigned to the truncated-icosahedron face its ray hits first.
  const W = 512, H = 256;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const p = (1 + Math.sqrt(5)) / 2;
  const ico = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]]
    .map((v) => new THREE.Vector3(...v));
  const faces = [];
  for (const v of ico) faces.push({ n: v.clone().normalize(), k: 1 / 2.32744, pent: true });
  for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let c = b + 1; c < 12; c++) {
    if (Math.abs(ico[a].distanceTo(ico[b]) - 2) < 1e-3 && Math.abs(ico[b].distanceTo(ico[c]) - 2) < 1e-3 && Math.abs(ico[a].distanceTo(ico[c]) - 2) < 1e-3)
      faces.push({ n: ico[a].clone().add(ico[b]).add(ico[c]).normalize(), k: 1 / 2.26728, pent: false });
  }
  const dir = new THREE.Vector3();
  for (let py = 0; py < H; py++) {
    const th = ((py + 0.5) / H) * Math.PI;
    for (let px = 0; px < W; px++) {
      const ph = ((px + 0.5) / W) * Math.PI * 2;
      dir.set(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th));
      let best = -1, second = -1, bf = null;
      for (const f of faces) {
        const s = dir.dot(f.n) * f.k;
        if (s > best) { second = best; best = s; bf = f; } else if (s > second) second = s;
      }
      let c = bf.pent ? 22 : 244;
      if ((best - second) / best < 0.011) c = bf.pent ? 40 : 120; // stitching seam
      const i = (py * W + px) * 4;
      d[i] = c; d[i + 1] = c; d[i + 2] = bf.pent ? c : c - 2; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvasTex(cv);
}

function netTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(64, 2); ctx.moveTo(2, 0); ctx.lineTo(2, 64); ctx.stroke();
  return canvasTex(cv, true);
}

function boardTexture() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 64;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, '#0c2f9c'); g.addColorStop(1, '#0a1f63');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 64);
  ctx.textBaseline = 'middle';
  let x = 20;
  while (x < 1024) {
    ctx.font = '900 italic 38px sans-serif'; ctx.fillStyle = '#ffd83a'; ctx.fillText('FOOTBALL 3D', x, 34); x += ctx.measureText('FOOTBALL 3D').width + 34;
    ctx.font = '700 26px sans-serif'; ctx.fillStyle = '#ffffff'; ctx.fillText('PLAY • SCORE • WIN', x, 34); x += ctx.measureText('PLAY • SCORE • WIN').width + 46;
  }
  return canvasTex(cv, true);
}

function crowdTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#121829'; ctx.fillRect(0, 0, 512, 512);
  const shirts = ['#d4202f', '#d4202f', '#ffd21f', '#ffd21f', '#f2f2f2', '#1f4fd1', '#1b2a6b', '#2b2b2b', '#e8762a'];
  const skins = ['#e0b08a', '#c68a5e', '#8d5a3b', '#f1c9a5', '#5e3a26'];
  for (let row = 0; row < 32; row++) {
    const y = row * 16;
    ctx.fillStyle = '#1d2438'; ctx.fillRect(0, y + 13, 512, 3); // seat row
    for (let x = 2 + (row % 2) * 4; x < 512; x += 8 + Math.random() * 3) {
      if (Math.random() < 0.08) continue; // empty seat
      ctx.fillStyle = shirts[(Math.random() * shirts.length) | 0];
      ctx.fillRect(x - 3, y + 7, 7, 7);
      ctx.fillStyle = skins[(Math.random() * skins.length) | 0];
      ctx.beginPath(); ctx.arc(x + 0.5, y + 5, 2.6, 0, Math.PI * 2); ctx.fill();
      if (Math.random() < 0.12) { ctx.fillStyle = Math.random() < 0.5 ? '#ffd21f' : '#d4202f'; ctx.fillRect(x - 1, y - 2, 3, 6); } // scarf / flag
    }
  }
  return canvasTex(cv, true);
}

function glowTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,250,235,0.8)');
  g.addColorStop(0.45, 'rgba(180,210,255,0.18)'); g.addColorStop(1, 'rgba(120,160,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return canvasTex(cv);
}

// ---------------------------------------------------------------- pitch
{
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_W, GROUND_L),
    new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 0.96 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const lineMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const flat = (geo, x, z) => { const m = new THREE.Mesh(geo, lineMat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.012, z); m.receiveShadow = true; scene.add(m); };
  const rect = (x, z, w, d) => flat(new THREE.PlaneGeometry(w, d), x, z);
  const arc = (x, z, r, start, len) => flat(new THREE.RingGeometry(r - LINE_W / 2, r + LINE_W / 2, 96, 1, start, len), x, z);
  const spot = (x, z, r = 0.16) => flat(new THREE.CircleGeometry(r, 24), x, z);
  // a world direction (dx, dz) on a flat ring is angle atan2(-dz, dx)
  rect(-HW, 0, LINE_W, PITCH_L + LINE_W); rect(HW, 0, LINE_W, PITCH_L + LINE_W);
  rect(0, -HL, PITCH_W + LINE_W, LINE_W); rect(0, HL, PITCH_W + LINE_W, LINE_W);
  rect(0, 0, PITCH_W, LINE_W);
  arc(0, 0, 9.15, 0, Math.PI * 2); spot(0, 0, 0.22);
  for (const s of [-1, 1]) {
    const zg = s * HL;
    rect(-20.16, zg - s * 8.25, LINE_W, 16.5); rect(20.16, zg - s * 8.25, LINE_W, 16.5); rect(0, zg - s * 16.5, 40.32 + LINE_W, LINE_W);
    rect(-9.16, zg - s * 2.75, LINE_W, 5.5); rect(9.16, zg - s * 2.75, LINE_W, 5.5); rect(0, zg - s * 5.5, 18.32 + LINE_W, LINE_W);
    const sz = zg - s * 11; spot(0, sz);
    const a = Math.acos(5.5 / 9.15), th = Math.atan2(s, 0);
    arc(0, sz, 9.15, th - a, 2 * a);
    for (const sx of [-1, 1]) { const c = Math.atan2(s, -sx); arc(sx * HW, zg, 1, c - Math.PI / 4, Math.PI / 2); }
  }
}

// ---------------------------------------------------------------- goals
{
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x8f98a3, roughness: 0.6 });
  const netBase = netTexture();
  const netMat = (w, h) => {
    const t = netBase.clone(); t.repeat.set(w / 0.13, h / 0.13); t.needsUpdate = true;
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide, opacity: 0.9, depthWrite: false });
  };
  const bar = (r, len) => new THREE.CylinderGeometry(r, r, len, 12);
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.z = s * HL; g.rotation.y = s < 0 ? 0 : Math.PI; // local -z points out of the pitch
    const ph = GOAL_H + POST_R;
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(bar(POST_R, ph), postMat); post.position.set(sx * (GOAL_W / 2 + POST_R), ph / 2, 0); post.castShadow = true; g.add(post);
      const back = new THREE.Mesh(bar(0.03, GOAL_H), frameMat); back.position.set(sx * GOAL_W / 2, GOAL_H / 2, -GOAL_D); g.add(back);
      const topSide = new THREE.Mesh(bar(0.03, GOAL_D), frameMat); topSide.rotation.x = Math.PI / 2; topSide.position.set(sx * GOAL_W / 2, GOAL_H, -GOAL_D / 2); g.add(topSide);
      const net = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_D, GOAL_H), netMat(GOAL_D, GOAL_H)); net.rotation.y = Math.PI / 2; net.position.set(sx * GOAL_W / 2, GOAL_H / 2, -GOAL_D / 2); g.add(net);
    }
    const cross = new THREE.Mesh(bar(POST_R, GOAL_W + POST_R * 4), postMat); cross.rotation.z = Math.PI / 2; cross.position.set(0, GOAL_H + POST_R, 0); cross.castShadow = true; g.add(cross);
    const backTop = new THREE.Mesh(bar(0.03, GOAL_W), frameMat); backTop.rotation.z = Math.PI / 2; backTop.position.set(0, GOAL_H, -GOAL_D); g.add(backTop);
    const backNet = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_W, GOAL_H), netMat(GOAL_W, GOAL_H)); backNet.position.set(0, GOAL_H / 2, -GOAL_D); g.add(backNet);
    const topNet = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_W, GOAL_D), netMat(GOAL_W, GOAL_D)); topNet.rotation.x = -Math.PI / 2; topNet.position.set(0, GOAL_H, -GOAL_D / 2); g.add(topNet);
    scene.add(g);
  }
}

// ---------------------------------------------------------------- advertising boards
{
  const base = boardTexture();
  const board = (w, d, x, z, len) => {
    const t = base.clone(); t.repeat.set(len / 18, 1); t.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, d), new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.75, roughness: 0.5 }));
    m.position.set(x, 0.45, z); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  };
  board(0.15, 2 * BOARD_Z, BOARD_X, 0, 2 * BOARD_Z);
  board(0.15, 2 * BOARD_Z, -BOARD_X, 0, 2 * BOARD_Z);
  board(2 * BOARD_X, 0.15, 0, BOARD_Z, 2 * BOARD_X);
  board(2 * BOARD_X, 0.15, 0, -BOARD_Z, 2 * BOARD_X);
}

// ---------------------------------------------------------------- stands, roofs, floodlights
{
  const crowd = crowdTexture();
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2b3442, roughness: 0.7, metalness: 0.3 });
  const wallMat = new THREE.MeshLambertMaterial({ color: 0x1a2236 });
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xfff6e0 });
  const stand = (dist, len, rotY) => {
    const grp = new THREE.Group(); grp.rotation.y = rotY;
    const depth = 32, rise = 20, y0 = 1.2, L = Math.hypot(depth, rise);
    const t = crowd.clone(); t.repeat.set(len / 26, L / 17); t.needsUpdate = true;
    const slope = new THREE.Mesh(new THREE.PlaneGeometry(len, L), new THREE.MeshLambertMaterial({ map: t, emissive: 0x0c1222 }));
    slope.rotation.x = Math.atan2(-depth, rise);
    slope.position.set(0, y0 + rise / 2, -(dist + depth / 2));
    grp.add(slope);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(len, y0), wallMat); front.position.set(0, y0 / 2, -dist); grp.add(front);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(len, rise + 8), wallMat); back.position.set(0, (rise + 8) / 2 + y0, -(dist + depth)); grp.add(back);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(len, 0.6, 18), roofMat); roof.position.set(0, y0 + rise + 7, -(dist + depth - 8)); grp.add(roof);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(len, 0.25, 0.4), stripMat); strip.position.set(0, y0 + rise + 6.6, -(dist + depth - 17)); grp.add(strip);
    scene.add(grp);
  };
  stand(BOARD_Z + 4, 2 * (BOARD_X + 4), 0);
  stand(BOARD_Z + 4, 2 * (BOARD_X + 4), Math.PI);
  stand(BOARD_X + 4, 2 * (BOARD_Z + 4), -Math.PI / 2);
  stand(BOARD_X + 4, 2 * (BOARD_Z + 4), Math.PI / 2);

  const glow = glowTexture();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a4250, roughness: 0.6, metalness: 0.4 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfffbea });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (BOARD_X + 16), z = sz * (BOARD_Z + 16), h = 44;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.0, h, 10), poleMat); pole.position.set(x, h / 2, z); scene.add(pole);
    const head = new THREE.Group(); head.position.set(x, h + 2, z); head.lookAt(0, 0, 0);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(9, 5, 0.8), poleMat); head.add(frame);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), lampMat); lamp.position.set(-3.3 + i * 2.2, -1.1 + j * 2.2, 0.45); head.add(lamp);
    }
    scene.add(head);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0.9 }));
    sp.scale.set(34, 34, 1); sp.position.set(x, h + 2, z); scene.add(sp);
  }
}

// ---------------------------------------------------------------- ball
const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 40, 28), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.42 }));
ballMesh.castShadow = true;
scene.add(ballMesh);
const ball = { pos: new THREE.Vector3(0, BALL_R, 0), vel: new THREE.Vector3(), spin: new THREE.Vector3(), inGoal: 0 };

// player marker ring
const marker = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 40), new THREE.MeshBasicMaterial({ color: 0xffd83a, transparent: true, opacity: 0.85, depthWrite: false }));
marker.rotation.x = -Math.PI / 2;
scene.add(marker);

// ---------------------------------------------------------------- player
const player = {
  pos: new THREE.Vector3(0, 0, 1.25), vel: new THREE.Vector3(), yaw: Math.PI,
  hasBall: false, cooldown: 0, kickT: -1, kickPower: 0, kicked: false, celebrateT: -1,
};
const playerRoot = new THREE.Group();
scene.add(playerRoot);
let mixer = null;
const actions = {};
const bones = {};
let playerReady = false;

// Kit colours are painted in the shader from the model's bind-pose height, so any Mixamo-style GLB gets a football kit.
const KIT_GLSL = `
varying vec3 vBind;
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
vec3 kitColor(vec3 p){
  float y = p.y; float ax = abs(p.x);
  vec3 skin = lin(vec3(0.80, 0.60, 0.46));
  vec3 hair = lin(vec3(0.42, 0.16, 0.08));
  vec3 red = lin(vec3(0.74, 0.07, 0.13));
  vec3 dark = lin(vec3(0.16, 0.03, 0.06));
  vec3 yellow = lin(vec3(1.0, 0.80, 0.10));
  vec3 navy = lin(vec3(0.10, 0.14, 0.42));
  vec3 white = lin(vec3(0.95, 0.95, 0.96));
  vec3 boot = lin(vec3(0.05, 0.05, 0.06));
  if (y < 0.085) return boot;
  if (y < 0.47) return (y > 0.405 && y < 0.43) ? navy : white;
  if (y < 0.60) return skin;
  if (y < 0.97 && ax < 0.30) return (y > 0.93 ? white : navy);
  if (ax > 0.43) return skin;
  if (ax > 0.385) return yellow;
  if (y > 1.74) return hair;
  if (y > 1.53) return skin;
  vec3 col = mix(dark, red, smoothstep(0.97, 1.28, y));
  if (y > 1.27 && y < 1.33) col = yellow;
  if ((y > 1.355 && y < 1.37) || (y > 1.39 && y < 1.405)) col = yellow;
  if (y > 1.47 && ax < 0.11) col = yellow;
  return col;
}
`;
function applyKit(mat) {
  mat.color.set(0xffffff);
  mat.metalness = 0; mat.roughness = 0.62;
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + KIT_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = kitColor(vBind);');
  };
  mat.customProgramCacheKey = () => 'kit';
}

function buildFallbackPlayer() {
  // Used only if the GLB fails to load, so the game still runs.
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.1, 6, 12), new THREE.MeshStandardMaterial({ color: 0xbc1630 }));
  body.position.y = 0.95; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), new THREE.MeshStandardMaterial({ color: 0xcc9a75 }));
  head.position.y = 1.72; head.castShadow = true; g.add(head);
  playerRoot.add(g);
  playerReady = true;
}

function loadPlayer() {
  return new Promise((resolve) => {
    new GLTFLoader().load('player.glb', (gltf) => {
      const model = gltf.scene;
      model.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
          o.material = o.material.clone(); applyKit(o.material);
        }
        if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] = o;
      });
      playerRoot.add(model);
      mixer = new THREE.AnimationMixer(model);
      for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
      for (const n of ['idle', 'walk', 'run']) if (actions[n]) { actions[n].play(); actions[n].setEffectiveWeight(n === 'idle' ? 1 : 0); }
      playerReady = true;
      resolve(true);
    }, undefined, (err) => { console.warn('GLB load failed, using fallback', err); buildFallbackPlayer(); resolve(false); });
  });
}

const fwd = (yaw, out = new THREE.Vector3()) => out.set(Math.sin(yaw), 0, Math.cos(yaw));

// ---------------------------------------------------------------- audio (synthesised, no files)
const sfx = (() => {
  let ctx = null, crowdGain = null, noise = null;
  const mkNoise = () => {
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  };
  const env = (g, t, a, peak, dec) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); };
  return {
    init() {
      if (ctx) { ctx.resume(); return; }
      try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
      noise = mkNoise();
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.6;
      crowdGain = ctx.createGain(); crowdGain.gain.value = 0.05;
      src.connect(bp).connect(crowdGain).connect(ctx.destination); src.start();
    },
    suspend() { if (ctx) ctx.suspend(); },
    resume() { if (ctx) ctx.resume(); },
    kick(power) {
      if (!ctx) return; const t = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.13);
      env(g, t, 0.004, 0.5 + power * 0.4, 0.16); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.25);
      const n = ctx.createBufferSource(); n.buffer = noise; const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
      const ng = ctx.createGain(); env(ng, t, 0.002, 0.25, 0.05); n.connect(hp).connect(ng).connect(ctx.destination); n.start(t); n.stop(t + 0.1);
    },
    post() {
      if (!ctx) return; const t = ctx.currentTime;
      for (const f of [620, 1380, 2210]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; env(g, t, 0.003, 0.18, 0.6); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.7); }
    },
    whistle() {
      if (!ctx) return; const t = ctx.currentTime;
      const o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
      o.frequency.value = 2900; lfo.frequency.value = 28; lg.gain.value = 120; lfo.connect(lg).connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.02); g.gain.setValueAtTime(0.12, t + 0.38); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(g).connect(ctx.destination); o.start(t); lfo.start(t); o.stop(t + 0.5); lfo.stop(t + 0.5);
    },
    roar() {
      if (!ctx) return; const t = ctx.currentTime;
      const n = ctx.createBufferSource(); n.buffer = noise; n.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.5;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
      n.connect(bp).connect(g).connect(ctx.destination); n.start(t); n.stop(t + 3.5);
    },
  };
})();

// ---------------------------------------------------------------- input
const input = { x: 0, y: 0, sprint: false, charging: false, chargeT: 0 };
const joy = $('joy'), knob = $('knob');
const JOY_R = 56;
let joyId = null, joyCx = 0, joyCy = 0;
const hud = $('hud');
function setKnob(dx, dy) { knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`; }
function joyHome() { joy.classList.remove('active'); joy.style.left = ''; joy.style.top = ''; joy.style.bottom = ''; setKnob(0, 0); input.x = input.y = 0; }
hud.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  if (joyId !== null || e.clientX > window.innerWidth * 0.6) return;
  joyId = e.pointerId; joyCx = e.clientX; joyCy = e.clientY;
  joy.classList.add('active');
  joy.style.left = joyCx - 65 + 'px'; joy.style.top = joyCy - 65 + 'px'; joy.style.bottom = 'auto';
  hud.setPointerCapture(e.pointerId);
  hideHint();
});
hud.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyId) return;
  const dx = e.clientX - joyCx, dy = e.clientY - joyCy;
  const d = Math.hypot(dx, dy);
  if (d < 1e-3) { setKnob(0, 0); input.x = input.y = 0; return; }
  const nx = dx / d, ny = dy / d, r = Math.min(d, JOY_R);
  setKnob(nx * r, ny * r);
  const m = r / JOY_R;
  const amt = m < 0.12 ? 0 : (m - 0.12) / 0.88;
  input.x = nx * amt;
  input.y = -ny * amt;
});
const joyEnd = (e) => { if (e.pointerId === joyId) { joyId = null; joyHome(); } };
hud.addEventListener('pointerup', joyEnd);
hud.addEventListener('pointercancel', joyEnd);

const shootBtn = $('shoot'), sprintBtn = $('sprint');
shootBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); shootBtn.setPointerCapture(e.pointerId); startCharge(); });
shootBtn.addEventListener('pointerup', () => releaseCharge());
shootBtn.addEventListener('pointercancel', () => releaseCharge());
sprintBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); sprintBtn.setPointerCapture(e.pointerId); input.sprint = true; sprintBtn.classList.add('on'); });
const sprintOff = () => { input.sprint = false; sprintBtn.classList.remove('on'); };
sprintBtn.addEventListener('pointerup', sprintOff);
sprintBtn.addEventListener('pointercancel', sprintOff);
window.addEventListener('contextmenu', (e) => e.preventDefault());

function startCharge() { if (state !== 'play') return; input.charging = true; input.chargeT = 0; shootBtn.classList.add('charging'); hideHint(); }
function releaseCharge() {
  if (!input.charging) return;
  input.charging = false; shootBtn.classList.remove('charging'); shootBtn.style.setProperty('--p', 0);
  startKick(clamp(input.chargeT / 0.85, 0.14, 1));
}

// keyboard (desktop testing)
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.repeat) return; keys.add(e.code);
  if (e.code === 'Space') startCharge();
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') input.sprint = true;
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Space') releaseCharge();
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') input.sprint = false;
});
function keyboardVector() {
  let x = 0, y = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) y += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) y -= 1;
  const l = Math.hypot(x, y) || 1; return [x / l, y / l, x !== 0 || y !== 0];
}

// ---------------------------------------------------------------- game state + HUD
let state = 'loading'; // loading | menu | play | goal
let goals = 0, shots = 0, stateT = 0;
const goalsEl = $('goals'), shotsEl = $('shots'), banner = $('banner'), hint = $('hint');
let hintTimer = null;
function hideHint() { hint.classList.add('hide'); }
function showBanner(text) { banner.textContent = text; banner.classList.remove('show'); void banner.offsetWidth; banner.classList.add('show'); }

function kickoff() {
  ball.pos.set(0, BALL_R, 0); ball.vel.set(0, 0, 0); ball.spin.set(0, 0, 0); ball.inGoal = 0;
  ballMesh.quaternion.identity();
  player.pos.set(0, 0, 1.25); player.vel.set(0, 0, 0); player.yaw = Math.PI;
  player.hasBall = false; player.cooldown = 0; player.kickT = -1; player.celebrateT = -1;
  banner.classList.remove('show');
}

function startGame() {
  sfx.init();
  $('menu').classList.add('hide');
  hud.classList.remove('hide');
  goals = 0; shots = 0; goalsEl.textContent = '0'; shotsEl.textContent = '0';
  kickoff();
  state = 'play';
  sfx.whistle();
  clearTimeout(hintTimer); hint.classList.remove('hide'); hintTimer = setTimeout(hideHint, 7000);
}
$('play').addEventListener('click', () => { if (state === 'menu') startGame(); });

function onGoal() {
  if (state !== 'play') return;
  goals++; goalsEl.textContent = goals;
  state = 'goal'; stateT = 0;
  player.hasBall = false; player.celebrateT = 0;
  showBanner('GOAL!');
  sfx.roar(); sfx.whistle();
  burstConfetti(ball.pos);
}

// ---------------------------------------------------------------- confetti
const CONF_N = 260;
const confGeo = new THREE.BufferGeometry();
const confPos = new Float32Array(CONF_N * 3), confCol = new Float32Array(CONF_N * 3), confVel = new Float32Array(CONF_N * 3);
confGeo.setAttribute('position', new THREE.BufferAttribute(confPos, 3));
confGeo.setAttribute('color', new THREE.BufferAttribute(confCol, 3));
const confetti = new THREE.Points(confGeo, new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, opacity: 1 }));
confetti.visible = false; confetti.frustumCulled = false;
scene.add(confetti);
let confT = -1;
function burstConfetti(at) {
  const palette = [new THREE.Color(0xffd83a), new THREE.Color(0xe8233a), new THREE.Color(0xffffff), new THREE.Color(0x2f6bff)];
  for (let i = 0; i < CONF_N; i++) {
    confPos[i * 3] = at.x; confPos[i * 3 + 1] = 2.5; confPos[i * 3 + 2] = at.z;
    const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 7;
    confVel[i * 3] = Math.cos(a) * s; confVel[i * 3 + 1] = 4 + Math.random() * 8; confVel[i * 3 + 2] = Math.sin(a) * s;
    const c = palette[i % 4]; confCol[i * 3] = c.r; confCol[i * 3 + 1] = c.g; confCol[i * 3 + 2] = c.b;
  }
  confGeo.attributes.color.needsUpdate = true;
  confT = 0; confetti.visible = true;
}
function updateConfetti(dt) {
  if (confT < 0) return;
  confT += dt;
  for (let i = 0; i < CONF_N; i++) {
    confVel[i * 3 + 1] -= 6 * dt;
    confVel[i * 3] *= 1 - 1.2 * dt; confVel[i * 3 + 2] *= 1 - 1.2 * dt;
    confPos[i * 3] += confVel[i * 3] * dt; confPos[i * 3 + 1] = Math.max(0.02, confPos[i * 3 + 1] + confVel[i * 3 + 1] * dt); confPos[i * 3 + 2] += confVel[i * 3 + 2] * dt;
  }
  confGeo.attributes.position.needsUpdate = true;
  confetti.material.opacity = clamp(3 - confT, 0, 1);
  if (confT > 3) { confT = -1; confetti.visible = false; }
}

// ---------------------------------------------------------------- kicking
const tmpV = new THREE.Vector3(), tmpF = new THREE.Vector3();
function startKick(power) {
  if (state !== 'play' || player.kickT >= 0) return;
  player.kickT = 0; player.kickPower = power; player.kicked = false;
}
function ballInReach() {
  fwd(player.yaw, tmpF);
  tmpV.copy(ball.pos).sub(player.pos); tmpV.y = 0;
  const along = tmpV.dot(tmpF), side = Math.abs(tmpV.x * tmpF.z - tmpV.z * tmpF.x);
  return player.hasBall || (along > -0.2 && along < 1.6 && side < 0.9 && ball.pos.y < 0.9);
}
function doContact() {
  player.kicked = true;
  if (!ballInReach()) return;
  const p = player.kickPower;
  const dir = fwd(player.yaw, new THREE.Vector3());
  // light aim assist toward the goal you are facing
  for (const s of [-1, 1]) {
    const to = new THREE.Vector3(clamp(ball.pos.x, -2.6, 2.6) * 0.5, 0, s * HL).sub(ball.pos); to.y = 0;
    const dist = to.length(); to.normalize();
    if (dist < 42 && dir.dot(to) > Math.cos(THREE.MathUtils.degToRad(32))) { dir.lerp(to, 0.55).normalize(); break; }
  }
  const speed = 13 + 19 * p, lift = 1.2 + 7.5 * Math.pow(p, 1.4);
  player.hasBall = false; player.cooldown = 0.45;
  ball.pos.y = Math.max(ball.pos.y, BALL_R + 0.01);
  ball.vel.set(dir.x * speed, lift, dir.z * speed);
  ball.spin.set(dir.z, 0, -dir.x).multiplyScalar(-speed / BALL_R * 0.6); // a little backspin look
  shots++; shotsEl.textContent = shots;
  sfx.kick(p);
}

// ---------------------------------------------------------------- physics
const prevBall = new THREE.Vector3();
const qTmp = new THREE.Quaternion(), axisTmp = new THREE.Vector3();
function rollBall(vx, vz, dt) {
  const h = Math.hypot(vx, vz); if (h < 1e-4) return;
  axisTmp.set(vz / h, 0, -vx / h);
  qTmp.setFromAxisAngle(axisTmp, (h * dt) / BALL_R);
  ballMesh.quaternion.premultiply(qTmp);
}
function collideCylinder(b, cx, cy, cz, axis) {
  // axis 'y' = vertical post, 'x' = crossbar
  let d1, d2;
  if (axis === 'y') { d1 = b.pos.x - cx; d2 = b.pos.z - cz; } else { d1 = b.pos.y - cy; d2 = b.pos.z - cz; }
  const d = Math.hypot(d1, d2), min = BALL_R + POST_R;
  if (d >= min || d < 1e-6) return;
  const n1 = d1 / d, n2 = d2 / d;
  if (axis === 'y') { b.pos.x = cx + n1 * min; b.pos.z = cz + n2 * min; } else { b.pos.y = cy + n1 * min; b.pos.z = cz + n2 * min; }
  const vn = axis === 'y' ? b.vel.x * n1 + b.vel.z * n2 : b.vel.y * n1 + b.vel.z * n2;
  if (vn < 0) {
    if (axis === 'y') { b.vel.x -= 1.65 * vn * n1; b.vel.z -= 1.65 * vn * n2; } else { b.vel.y -= 1.65 * vn * n1; b.vel.z -= 1.65 * vn * n2; }
    if (vn < -3) sfx.post();
  }
}
function goalCollide(b) {
  for (const s of [-1, 1]) {
    const zg = s * HL;
    const depth = (b.pos.z - zg) * s, prevDepth = (prevBall.z - zg) * s;
    if (Math.abs(depth) < 3 && Math.abs(b.pos.x) < GOAL_W / 2 + 1) {
      if (b.pos.y < GOAL_H + POST_R * 2) for (const sx of [-1, 1]) collideCylinder(b, sx * (GOAL_W / 2 + POST_R), 0, zg, 'y');
      if (Math.abs(b.pos.x) < GOAL_W / 2 + POST_R * 2) collideCylinder(b, 0, GOAL_H + POST_R, zg, 'x');
    }
    if (b.inGoal === s) {
      if (depth > GOAL_D - BALL_R) { b.pos.z = zg + s * (GOAL_D - BALL_R); if (b.vel.z * s > 0) b.vel.z *= -0.12; b.vel.x *= 0.6; b.vel.y *= 0.7; }
      const lim = GOAL_W / 2 - BALL_R;
      if (Math.abs(b.pos.x) > lim) { b.pos.x = Math.sign(b.pos.x) * lim; b.vel.x *= -0.2; }
      if (b.pos.y > GOAL_H - BALL_R) { b.pos.y = GOAL_H - BALL_R; if (b.vel.y > 0) b.vel.y *= -0.2; }
    } else if (prevDepth <= BALL_R && depth > BALL_R && Math.abs(b.pos.x) < GOAL_W / 2 && b.pos.y < GOAL_H) {
      b.inGoal = s; onGoal();
    } else if (depth > 0 && depth < GOAL_D + 0.4) {
      // hitting the goal from outside: side nets, back net, roof net
      if (b.pos.y < GOAL_H + BALL_R && depth < GOAL_D) for (const sx of [-1, 1]) {
        const nx = sx * GOAL_W / 2;
        if (Math.abs(b.pos.x - nx) < BALL_R) { b.pos.x = nx + sx * BALL_R; if (b.vel.x * sx < 0) b.vel.x *= -0.25; }
      }
      if (Math.abs(b.pos.x) < GOAL_W / 2 && b.pos.y < GOAL_H && Math.abs(depth - GOAL_D) < BALL_R) { b.pos.z = zg + s * (GOAL_D + BALL_R); if (b.vel.z * s < 0) b.vel.z *= -0.25; }
      if (Math.abs(b.pos.x) < GOAL_W / 2 && depth < GOAL_D && b.pos.y < GOAL_H + BALL_R && b.pos.y > GOAL_H - 0.15) { b.pos.y = GOAL_H + BALL_R; if (b.vel.y < 0) b.vel.y *= -0.3; }
    }
  }
}
function stepBall(dt) {
  const b = ball;
  if (player.hasBall) return;
  prevBall.copy(b.pos);
  b.vel.y -= GRAVITY * dt;
  const sp = b.vel.length();
  b.vel.multiplyScalar(1 - Math.min(0.5, 0.011 * sp * dt));
  b.pos.addScaledVector(b.vel, dt);
  if (b.pos.y < BALL_R) {
    b.pos.y = BALL_R;
    if (b.vel.y < -1.2) { b.vel.y = -b.vel.y * 0.55; b.vel.x *= 0.88; b.vel.z *= 0.88; b.spin.multiplyScalar(0.5); } else b.vel.y = 0;
  }
  const onGround = b.pos.y <= BALL_R + 1e-3 && b.vel.y === 0;
  if (onGround) {
    const h = Math.hypot(b.vel.x, b.vel.z);
    if (h > 0) { const nh = Math.max(0, h - 1.5 * dt) * (1 - 0.3 * dt); b.vel.x *= nh / h; b.vel.z *= nh / h; }
  }
  goalCollide(b);
  const bx = BOARD_X - 0.08 - BALL_R, bz = BOARD_Z - 0.08 - BALL_R;
  if (Math.abs(b.pos.x) > bx && b.pos.y < 1) { b.pos.x = Math.sign(b.pos.x) * bx; b.vel.x *= -0.45; }
  if (Math.abs(b.pos.z) > bz && b.pos.y < 1) { b.pos.z = Math.sign(b.pos.z) * bz; b.vel.z *= -0.45; }
  if (onGround) rollBall(b.vel.x, b.vel.z, dt);
  else if (b.spin.lengthSq() > 0) { const w = b.spin.length(); qTmp.setFromAxisAngle(axisTmp.copy(b.spin).divideScalar(w), w * dt * 0.3); ballMesh.quaternion.premultiply(qTmp); }
}

let dribbleClock = 0;
function stepPlayer(dt, mx, my) {
  const kicking = player.kickT >= 0;
  const maxSp = (input.sprint ? 8.4 : 5.8) * (player.hasBall ? 0.9 : 1);
  const want = tmpV.set(mx, 0, -my).multiplyScalar(maxSp * (kicking ? 0.3 : 1));
  if (state !== 'play') want.set(0, 0, 0);
  player.vel.lerp(want, damp(kicking ? 10 : 7, dt));
  player.pos.addScaledVector(player.vel, dt);
  player.pos.x = clamp(player.pos.x, -BOARD_X + 0.6, BOARD_X - 0.6);
  player.pos.z = clamp(player.pos.z, -BOARD_Z + 0.6, BOARD_Z - 0.6);
  const sp = Math.hypot(player.vel.x, player.vel.z);
  let targetYaw = null;
  if (sp > 0.35) targetYaw = Math.atan2(player.vel.x, player.vel.z);
  else if (Math.hypot(mx, my) > 0.2) targetYaw = Math.atan2(mx, -my);
  if (targetYaw !== null && !kicking) {
    let d = targetYaw - player.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    player.yaw += d * damp(11, dt);
  }
  if (player.cooldown > 0) player.cooldown -= dt;

  // pick up / trap the ball
  if (!player.hasBall && player.cooldown <= 0 && state === 'play' && ball.pos.y < 0.6 && !ball.inGoal) {
    fwd(player.yaw, tmpF);
    const px = player.pos.x + tmpF.x * 0.4, pz = player.pos.z + tmpF.z * 0.4;
    if (Math.hypot(ball.pos.x - px, ball.pos.z - pz) < 0.75) { player.hasBall = true; ball.vel.y = 0; }
  }
  // dribble: the ball stays just ahead, with a light touch rhythm while running
  if (player.hasBall) {
    fwd(player.yaw, tmpF);
    dribbleClock += dt * (1.2 + sp * 0.55);
    const touch = sp > 0.5 ? 0.16 * Math.pow(Math.max(0, Math.sin(dribbleClock * Math.PI)), 2) : 0;
    const lead = 0.5 + sp * 0.05 + touch;
    const tx = player.pos.x + tmpF.x * lead, tz = player.pos.z + tmpF.z * lead;
    const ox = ball.pos.x, oz = ball.pos.z;
    const k = damp(16, dt);
    ball.pos.x += (tx - ball.pos.x) * k; ball.pos.z += (tz - ball.pos.z) * k; ball.pos.y = BALL_R;
    ball.vel.set((ball.pos.x - ox) / dt, 0, (ball.pos.z - oz) / dt);
    rollBall(ball.vel.x, ball.vel.z, dt);
  }
}

// ---------------------------------------------------------------- animation
const KICK_DUR = 0.5, KICK_CONTACT = 0.2;
function kickPose(t) {
  // returns [hip swing, knee bend] in radians
  if (t < 0.14) { const k = ease(t / 0.14); return [-0.75 * k, 1.25 * k]; }
  if (t < 0.26) { const k = ease((t - 0.14) / 0.12); return [lerp(-0.75, 1.05, k), lerp(1.25, 0.1, k)]; }
  const k = ease(clamp((t - 0.26) / 0.24, 0, 1)); return [lerp(1.05, 0, k), lerp(0.1, 0, k)];
}
function animatePlayer(dt) {
  playerRoot.position.copy(player.pos);
  playerRoot.rotation.y = player.yaw;
  marker.position.set(player.pos.x, 0.02, player.pos.z);
  if (!mixer) return;
  const sp = Math.hypot(player.vel.x, player.vel.z);
  let wIdle = clamp(1 - sp / 1.0, 0, 1);
  let wRun = clamp((sp - 2.6) / 1.6, 0, 1);
  let wWalk = clamp(1 - wIdle - wRun, 0, 1);
  const sum = wIdle + wWalk + wRun || 1;
  actions.idle?.setEffectiveWeight(wIdle / sum);
  actions.walk?.setEffectiveWeight(wWalk / sum);
  actions.run?.setEffectiveWeight(wRun / sum);
  if (actions.walk) actions.walk.timeScale = clamp(sp / 1.6, 0.6, 1.8);
  if (actions.run) actions.run.timeScale = clamp(sp / 5.6, 0.75, 1.45);
  mixer.update(dt);

  if (player.kickT >= 0 && bones.RightUpLeg) {
    const [hip, knee] = kickPose(player.kickT);
    bones.RightUpLeg.rotateX(-hip);
    if (bones.RightLeg) bones.RightLeg.rotateX(knee);
    if (bones.Spine) bones.Spine.rotateX(0.12 * Math.max(0, hip));
    if (bones.LeftArm) bones.LeftArm.rotateZ(-0.35 * Math.abs(hip));
  }
  if (player.celebrateT >= 0 && bones.LeftArm && bones.RightArm) {
    const k = ease(clamp(player.celebrateT / 0.35, 0, 1)) * (player.celebrateT > 2.4 ? clamp((2.8 - player.celebrateT) / 0.4, 0, 1) : 1);
    bones.LeftArm.rotateZ(2.3 * k);
    bones.RightArm.rotateZ(-2.3 * k);
  }
}

// ---------------------------------------------------------------- camera
const camFocus = new THREE.Vector3(0, 0, 0), camLook = new THREE.Vector3(0, 1, -5);
let ballFocus = 0.25, portrait = false, menuAngle = 0.6;
function updateCamera(dt) {
  if (window.__debugCam) { camera.position.fromArray(window.__debugCam.pos); camera.lookAt(...window.__debugCam.look); return; }
  if (state === 'menu' || state === 'loading') {
    // hero shot: slow orbit in front of the player, like a game home screen
    menuAngle += dt * 0.12;
    const a = Math.PI + Math.sin(menuAngle) * 0.5, r = portrait ? 4.4 : 3.6;
    const side = portrait ? 0 : 1.05; // landscape: push the player to the right of the menu text
    camera.position.set(player.pos.x + Math.sin(a) * r, 1.15, player.pos.z + Math.cos(a) * r);
    camLook.set(player.pos.x - Math.cos(a) * side, portrait ? 1.0 : 0.95, player.pos.z + Math.sin(a) * side);
    camera.lookAt(camLook);
    return;
  }
  const bd = Math.hypot(ball.pos.x - player.pos.x, ball.pos.z - player.pos.z);
  const wantBF = player.hasBall ? 0.1 : clamp(0.15 + bd / 50, 0.15, 0.45);
  ballFocus = lerp(ballFocus, wantBF, damp(2.5, dt));
  const fx = lerp(player.pos.x, ball.pos.x, ballFocus), fz = lerp(player.pos.z, ball.pos.z, ballFocus);
  camFocus.x = lerp(camFocus.x, fx, damp(5, dt)); camFocus.z = lerp(camFocus.z, fz, damp(5, dt));
  const H = portrait ? 5.0 : 3.5, D = portrait ? 7.6 : 6.0, ahead = portrait ? 6 : 4.5;
  camera.position.lerp(tmpV.set(camFocus.x * 0.92, H, camFocus.z + D), damp(4, dt));
  camLook.lerp(tmpF.set(camFocus.x, 0.9, camFocus.z - ahead), damp(5, dt));
  camera.lookAt(camLook);
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  portrait = h > w;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = portrait ? 64 : 50;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- main loop
const STEP = 1 / 120;
let acc = 0, last = performance.now(), paused = false;
document.addEventListener('visibilitychange', () => {
  paused = document.hidden;
  if (paused) sfx.suspend(); else { sfx.resume(); last = performance.now(); }
});

function frame(now) {
  requestAnimationFrame(frame);
  if (paused || window.__pause) return;
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  tick(dt);
  renderer.render(scene, camera);
}
function tick(dt) {
  // input vector
  let mx = input.x, my = input.y;
  const [kx, ky, kOn] = keyboardVector();
  if (kOn) { mx = kx; my = ky; }
  if (input.charging) { input.chargeT += dt; shootBtn.style.setProperty('--p', clamp(input.chargeT / 0.85, 0, 1).toFixed(3)); }

  // kick timeline
  if (player.kickT >= 0) {
    player.kickT += dt;
    if (!player.kicked && player.kickT >= KICK_CONTACT) doContact();
    if (player.kickT >= KICK_DUR) player.kickT = -1;
  }
  if (player.celebrateT >= 0) player.celebrateT += dt;

  acc += dt;
  while (acc >= STEP) { stepPlayer(STEP, mx, my); stepBall(STEP); acc -= STEP; }
  ballMesh.position.copy(ball.pos);

  if (state === 'goal') { stateT += dt; if (stateT > 2.9) { kickoff(); state = 'play'; sfx.whistle(); } }
  updateConfetti(dt);
  if (playerReady) animatePlayer(dt);
  updateCamera(dt);
  sun.target.position.set(camFocus.x, 0, camFocus.z);
  sun.position.copy(sun.target.position).add(SUN_OFFSET);
}

// ---------------------------------------------------------------- boot
requestAnimationFrame(frame);
loadPlayer().then(() => {
  state = 'menu';
  const btn = $('play'); btn.disabled = false; btn.textContent = 'Play';
  document.body.classList.add('ready');
});

// test hooks
window.__game = { render: () => renderer.render(scene, camera), player, ball, input, keys, get state() { return state; }, startGame, startKick, tick, camera, bones, actions };
