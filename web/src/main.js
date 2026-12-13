// Street King: Fix My City. Ride a real Bengaluru street, report potholes, expose a (fictional) corrupt contractor.
import * as THREE from 'three';
import * as TX from './textures.js';
import * as M from './models.js';
import { createEnvironment, createGround, City, initWorldMaterials, LANES } from './world.js';
import { loadAll, A, TRAFFIC, buildPlayerRig } from './assets.js';
import { sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];
const store = {
  get(k, d) { try { const v = localStorage.getItem('sk_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sk_' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const fmt = (n) => Math.round(n).toLocaleString('en-IN');

// ---------------------------------------------------------------- renderer
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
TX.setAniso(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 900);

let scene, env, ground, city, P; // P = player rig
const TRAFFIC_SPEED = 7.5; // m/s, Bengaluru rush hour
const PLAYER_HW = 0.36, PLAYER_HL = 1.0;
const EVIDENCE_GOAL = 8, FILES_GOAL = 5;

// ---------------------------------------------------------------- game state
const S = {
  mode: 'loading', // loading | menu | ride | crash | over | news | paused
  t: 0, z: 0, x: 0, lane: 1, y: 0, vy: 0, v: 16, brakeT: 0, wobbleT: 0,
  dist: 0, coins: 0, evidence: 0, files: 0, health: 3, nearMiss: 0, combo: 0, comboT: 0, overtakes: 0, reported: 0,
  boss: null, bossDone: 0, slow: 1, shake: 0, crashT: 0, reason: '', level: 1,
};
const ents = [];
let tut = store.get('tut', { lane: false, report: false, jump: false });
let hintWait = null; // gesture that resumes the game during a tutorial step

// ---------------------------------------------------------------- pools
const pools = {};
function take(key, make) {
  const pool = (pools[key] ||= []);
  let o = pool.find((p) => !p.used);
  if (!o) { o = { obj: make(), used: false }; scene.add(o.obj); pool.push(o); }
  o.used = true; o.obj.visible = true;
  return o;
}
function give(o) { o.used = false; o.obj.visible = false; }

let coinMesh, COIN_MAX = 140;
const coinFree = [];
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpV = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
let potholeProto, breakerProto, fileProto, coneProto;

function makeFile() {
  const b = new M.Builder();
  b.add(new THREE.BoxGeometry(0.5, 0.18, 0.36), 'matte', 0xf3efe4, { pos: new THREE.Vector3(0, 0.09, 0) });
  b.add(new THREE.BoxGeometry(0.52, 0.04, 0.38), 'matte', 0xc49a5a, { pos: new THREE.Vector3(0, 0.2, 0) });
  b.add(new THREE.BoxGeometry(0.06, 0.21, 0.385), 'matte', 0xc62828, { pos: new THREE.Vector3(0, 0.11, 0) });
  const g = b.build(); g.scale.setScalar(1.4);
  const glow = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 32), new THREE.MeshBasicMaterial({ color: 0xffb300, transparent: true, opacity: 0.8, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = 0.03; g.add(glow);
  return g;
}
function makeCone() {
  const b = new M.Builder();
  b.add(new THREE.ConeGeometry(0.18, 0.7, 16), 'matte', (x, y) => (y > 0.38 && y < 0.5 ? 0xffffff : 0xff5a14), { pos: new THREE.Vector3(0, 0.37, 0) });
  b.add(new THREE.BoxGeometry(0.42, 0.04, 0.42), 'matte', 0x1d1d1d, { pos: new THREE.Vector3(0, 0.02, 0) });
  return b.build();
}

function makeBoss() {
  const g = A.protos.savanna.group.clone(true);
  g.traverse((o) => { if (o.isMesh) { o.material = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => { const c = m.clone(); if (c.color && c.color.getHSL({}).l > 0.25 && !/glass|window/i.test(c.name)) c.color.multiplyScalar(0.25); return c; }); if (o.material.length === 1) o.material = o.material[0]; } });
  // roof board
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const x = cv.getContext('2d');
  x.fillStyle = '#ff8f00'; x.fillRect(0, 0, 512, 128);
  for (let i = -4; i < 20; i++) { x.fillStyle = '#111'; x.beginPath(); x.moveTo(i * 40, 128); x.lineTo(i * 40 + 18, 128); x.lineTo(i * 40 + 58, 0); x.lineTo(i * 40 + 40, 0); x.fill(); }
  x.fillStyle = 'rgba(0,0,0,0.72)'; x.fillRect(16, 18, 480, 92);
  x.fillStyle = '#ffb300'; x.font = '900 54px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('TENDER TIGER', 256, 52);
  x.fillStyle = '#fff'; x.font = '800 26px sans-serif'; x.fillText('INFRA PVT LTD  •  "QUALITY ROADS"', 256, 92);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const proto = A.protos.savanna;
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.42, 0.06), [0, 0, 0, 0, 0, 0].map((_, i) => (i === 4 || i === 5 ? new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.25 }) : new THREE.MeshStandardMaterial({ color: 0x222222 }))));
  board.position.set(0, proto.height + 0.3, proto.maxZ - 1.2); g.add(board);
  const back = board.clone(); back.position.z = proto.minZ + 1.2; g.add(back);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff8f00 }));
  beacon.position.set(0, proto.height + 0.6, 0); g.add(beacon);
  g.userData.beacon = beacon;
  scene.add(g); g.visible = false;
  return g;
}
let bossObj;

// ---------------------------------------------------------------- entities
function spawnCar(lane, z, id = null) {
  if (!id) { const tot = TRAFFIC.reduce((s, t) => s + t.weight, 0); let r = Math.random() * tot; for (const t of TRAFFIC) { r -= t.weight; if (r <= 0) { id = t.id; break; } } }
  const proto = A.protos[id];
  const o = take('car_' + id, () => proto.group.clone(true));
  o.obj.position.set(LANES[lane], 0, z); o.obj.rotation.set(0, 0, 0);
  const e = { kind: 'car', id, o, lane, x: LANES[lane], z, hw: proto.halfW * 0.9, hl: proto.halfL * 0.95, h: proto.height, speed: TRAFFIC_SPEED, passed: false, auto: id === 'tuk-tuk', lc: null, lcT: rnd(2, 5), honkT: rnd(0, 3) };
  ents.push(e); return e;
}
function spawnStatic(kind, lane, z, x = null) {
  let o, hw, hl, h;
  if (kind === 'pothole') { o = take('pothole', () => potholeProto.group.clone(true)); hw = 0.8; hl = 0.55; h = 0.05; o.obj.rotation.y = rnd(-0.3, 0.3); }
  else if (kind === 'breaker') { o = take('breaker', () => breakerProto.group.clone(true)); hw = 6; hl = 0.55; h = 0.16; }
  else if (kind === 'works') { o = take('works', () => A.protos.works.group.clone(true)); hw = 1.55; hl = 0.4; h = 1.4; }
  else if (kind === 'concrete') { o = take('concrete', () => A.protos.concrete.group.clone(true)); o.obj.rotation.y = Math.PI / 2; hw = 0.45; hl = 3; h = 0.8; }
  else if (kind === 'cone') { o = take('cone', () => coneProto.clone(true)); hw = 0.22; hl = 0.22; h = 0.7; }
  else if (kind === 'file') { o = take('file', () => fileProto.clone(true)); hw = 0.7; hl = 0.7; h = 0.6; }
  const px = x ?? (lane == null ? 0 : LANES[lane]);
  o.obj.position.set(px, 0, z);
  const e = { kind, o, lane, x: px, z, hw, hl, h, speed: 0, passed: false };
  ents.push(e); return e;
}
function coin(x, z, y = 0.9) {
  const i = coinFree.pop(); if (i == null) return;
  ents.push({ kind: 'coin', i, x, z, y, hw: 0.6, hl: 0.6, h: 1, speed: 0 });
}
function coinLine(lane, z, n = 6, arc = false) {
  for (let k = 0; k < n; k++) coin(LANES[lane], z - k * 2.6, arc ? 0.9 + Math.sin((k / (n - 1)) * Math.PI) * 1.4 : 0.9);
}
function removeEnt(i) {
  const e = ents[i];
  if (e.kind === 'coin') { coinMesh.setMatrixAt(e.i, tmpM.makeScale(0, 0, 0)); coinFree.push(e.i); }
  else if (e.kind === 'boss') { /* kept */ }
  else give(e.o);
  ents.splice(i, 1);
}

// ---------------------------------------------------------------- level generator (always leaves a way through)
const G = { z: -50, mode: 'traffic', left: 6, lastCarZ: 0, zoneEnd: 0, rowN: 0, lastBreaker: 0, script: null };
const difficulty = () => clamp(S.dist / 3000, 0, 1);
const rowGap = () => lerp(30, 17, difficulty()) * (S.boss ? 1.25 : 1);
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }

function trafficRow(z) {
  const d = difficulty();
  G.rowN++;
  if (G.rowN - G.lastBreaker > 7 && Math.random() < 0.12 && !S.boss) {
    G.lastBreaker = G.rowN;
    spawnStatic('breaker', null, z); coinLine(1, z + 4, 4, true);
    return;
  }
  const two = !S.boss && Math.random() < 0.22 + d * 0.45;
  const lanes = shuffle([0, 1, 2]);
  const cars = lanes.slice(0, two ? 2 : 1), open = lanes.slice(two ? 2 : 1);
  for (const l of cars) { spawnCar(l, z + rnd(-2.5, 2.5)); G.lastCarZ = Math.min(G.lastCarZ, z); }
  if (Math.random() < (S.boss ? 0.15 : 0.55)) spawnStatic('pothole', pick([0, 1, 2]), z - rnd(8, 12));
  if (Math.random() < 0.55) coinLine(pick(open), z + 7, 5);
}
function workZone(zStart) {
  // a short road-works chicane: lanes closed one after another
  const order = shuffle([0, 2]).concat([1]).slice(0, 2 + (difficulty() > 0.4 ? 1 : 0));
  let z = zStart;
  for (const lane of order) {
    spawnStatic('works', lane, z);
    for (const dz of [-1.6, -3.2]) for (const ox of [-1.2, 1.2]) spawnStatic('cone', lane, z + dz, LANES[lane] + ox);
    spawnStatic('concrete', lane, z - 7);
    const free = [0, 1, 2].filter((l) => l !== lane);
    coinLine(pick(free), z + 2, 4);
    if (Math.random() < 0.6) spawnStatic('pothole', pick(free), z - 15);
    z -= 26;
  }
  return z;
}
function generate() {
  const horizon = S.z - 165;
  while (G.z > horizon) {
    if (G.script && G.script.length) { G.script.shift()(G.z); G.z -= 34; continue; }
    if (G.mode === 'traffic') {
      trafficRow(G.z); G.z -= rowGap();
      if (--G.left <= 0) {
        if (!S.boss && Math.random() < 0.55) {
          // empty-of-cars gap so no car can reach the road works before the player has passed them
          const need = (TRAFFIC_SPEED / Math.max(12, S.v)) * (165 + 80) + 14;
          G.zoneStart = Math.min(G.z, G.lastCarZ - need);
          G.mode = 'calm';
        } else G.left = 5 + ((Math.random() * 5) | 0);
      }
    } else if (G.mode === 'calm') {
      if (Math.random() < 0.6) spawnStatic('pothole', pick([0, 1, 2]), G.z);
      if (Math.random() < 0.6) coinLine(pick([0, 1, 2]), G.z - 4, 5);
      G.z -= 15;
      if (G.z <= G.zoneStart) { G.z = workZone(G.z) - 20; G.mode = 'traffic'; G.left = 5 + ((Math.random() * 4) | 0); G.lastCarZ = G.z; }
    }
  }
}
function tutorialScript() {
  return [
    (z) => { spawnCar(1, z, 'comet'); coinLine(0, z + 8, 5); },
    (z) => { spawnStatic('pothole', 0, z); coinLine(2, z + 6, 5); },
    (z) => { spawnCar(2, z, 'tuk-tuk'); spawnStatic('pothole', 1, z - 12); },
    (z) => { G.lastBreaker = G.rowN; spawnStatic('breaker', null, z); coinLine(1, z + 4, 4, true); },
  ];
}

// ---------------------------------------------------------------- boss: the contractor's SUV
function startBoss() {
  const lane = pick([0, 1, 2]);
  S.boss = { lane, x: LANES[lane], z: S.z - 70, v: 0, dropT: 1.2, lcT: 3, files: 0, t: 0, done: false, stopT: 0 };
  bossObj.visible = true; bossObj.position.set(S.boss.x, 0, S.boss.z);
  S.files = 0;
  banner('RTI FILED! 📄', "Tender Tiger is escaping. Chase his SUV and grab the files!", '#ff8f00', 3200);
  sfx.siren();
  updateHud();
}
function updateBoss(dt) {
  const B = S.boss; if (!B) return;
  B.t += dt;
  if (B.done) {
    B.stopT += dt; B.v = Math.max(0, B.v - 9 * dt); B.z -= B.v * dt;
    B.x = lerp(B.x, 6.2, damp(2.5, dt));
    bossObj.position.set(B.x, 0, B.z); bossObj.rotation.y = lerp(bossObj.rotation.y, -0.25, damp(3, dt));
    if (B.stopT > 1.4 && S.mode === 'ride') showNews();
    return;
  }
  // keeps a teasing gap ahead of you: closes in fast, then surges away now and then
  const gap = S.z - B.z, wantGap = 17 + Math.sin(B.t * 0.45) * 6;
  B.v = Math.max(4, S.v + clamp((wantGap - gap) * 0.7, -9, 7));
  B.z -= B.v * dt;
  B.lcT -= dt;
  if (B.lcT <= 0) {
    const options = [B.lane - 1, B.lane + 1].filter((l) => l >= 0 && l <= 2 && laneFree(l, B.z - 9, B.z + 9) && !(l === S.lane && gap < 14));
    if (options.length) B.lane = pick(options);
    B.lcT = rnd(2.2, 3.4);
  }
  B.x = lerp(B.x, LANES[B.lane], damp(2.4, dt));
  bossObj.position.set(B.x, 0, B.z); bossObj.rotation.y = (LANES[B.lane] - B.x) * -0.06;
  bossObj.userData.beacon.visible = (B.t * 4) % 2 < 1;
  B.dropT -= dt;
  if (B.dropT <= 0 && S.z - B.z < 90) { spawnStatic('file', B.lane, B.z + A.protos.savanna.halfL + 3); B.dropT = rnd(1.1, 1.6); }
  if (B.t > 45 && !B.done) { // he got away
    banner('HE ESCAPED 😤', 'Report more potholes to file another RTI', '#ff5252', 2600);
    S.boss = null; bossObj.visible = false; S.evidence = Math.floor(EVIDENCE_GOAL / 2); updateHud();
  }
}
function bossCaught() {
  S.boss.done = true; S.bossDone++;
  banner('BUSTED! 🚨', 'Files handed to the anti-corruption bureau', '#00e676', 2000);
  sfx.siren(); sfx.cheer();
  S.coins += 300; updateHud();
}

// ---------------------------------------------------------------- input: swipes
let touch = null;
const SWIPE = 26;
function act(dir) {
  if (S.mode !== 'ride') return;
  if (hintWait && hintWait !== dir && !(hintWait === 'lr' && (dir === 'left' || dir === 'right'))) return;
  if (hintWait) { hideHint(); hintWait = null; S.slow = 1; }
  if (dir === 'left') S.lane = Math.max(0, S.lane - 1);
  else if (dir === 'right') S.lane = Math.min(2, S.lane + 1);
  else if (dir === 'up' && S.y <= 0.001) { S.vy = 5.6; sfx.jump(); }
  else if (dir === 'down') { S.brakeT = 0.7; }
}
canvas.addEventListener('pointerdown', (e) => { touch = { x: e.clientX, y: e.clientY, done: false }; });
window.addEventListener('pointermove', (e) => {
  if (!touch || touch.done) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  if (Math.hypot(dx, dy) < SWIPE) return;
  touch.done = true;
  act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
});
window.addEventListener('pointerup', () => { touch = null; });
window.addEventListener('keydown', (e) => {
  const k = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', Space: 'up', ArrowDown: 'down', KeyS: 'down' }[e.code];
  if (k) { e.preventDefault(); act(k); }
});
window.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------------------------------------------------------- UI helpers
const show = (id, on = true) => $(id).classList.toggle('hide', !on);
let popT = 0;
function popup(text, color = '#fff') {
  const el = $('popup'); el.textContent = text; el.style.color = color;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(popT); popT = setTimeout(() => el.classList.remove('show'), 1000);
}
let banT = 0;
function banner(title, sub, color, ms = 2400) {
  $('banTitle').textContent = title; $('banTitle').style.color = color; $('banSub').textContent = sub;
  const el = $('banner'); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(banT); banT = setTimeout(() => el.classList.remove('show'), ms);
}
function showHint(text, icon, wait = null, ms = 0) {
  $('hintText').textContent = text; $('hintIcon').className = 'hand ' + icon; show('hint');
  hintWait = wait; if (wait) S.slow = 0.18;
  if (ms) setTimeout(() => { if (!hintWait) hideHint(); }, ms);
}
function hideHint() { show('hint', false); }
function flash() { const el = $('flash'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }
function updateHud() {
  $('hudDist').textContent = fmt(S.dist) + ' m';
  $('hudCoins').textContent = fmt(S.coins);
  const boss = !!S.boss && !S.boss.done;
  $('eviLabel').textContent = boss ? 'FILES' : 'EVIDENCE';
  $('eviCount').textContent = boss ? `${S.files}/${FILES_GOAL}` : `${S.evidence}/${EVIDENCE_GOAL}`;
  $('eviFill').style.width = `${(boss ? S.files / FILES_GOAL : S.evidence / EVIDENCE_GOAL) * 100}%`;
  $('evi').classList.toggle('boss', boss);
  $('hearts').innerHTML = [0, 1, 2].map((i) => `<i class="${i < S.health ? 'on' : ''}"></i>`).join('');
}

// ---------------------------------------------------------------- flow
function resetRun() {
  for (let i = ents.length - 1; i >= 0; i--) removeEnt(i);
  Object.assign(S, { t: 0, z: 0, x: 0, lane: 1, y: 0, vy: 0, v: 15, brakeT: 0, wobbleT: 0, dist: 0, coins: 0, evidence: 0, files: 0, health: 3, nearMiss: 0, combo: 0, comboT: 0, overtakes: 0, reported: 0, boss: null, bossDone: 0, slow: 1, shake: 0, crashT: 0 });
  bossObj.visible = false;
  Object.assign(G, { z: -55, mode: 'traffic', left: 6, lastCarZ: 0, rowN: 0, lastBreaker: 0, script: tut.jump ? null : tutorialScript() });
  city.reset(); city.update(0);
  P.rig.position.set(0, 0, 0); P.lean.rotation.set(0, 0, 0); P.body.position.set(0, 0, 0); P.body.rotation.set(0, 0, 0);
}
function startRide() {
  sfx.init();
  resetRun();
  show('menu', false); show('over', false); show('news', false); show('hud');
  S.mode = 'ride';
  updateHud();
  if (!tut.lane) setTimeout(() => { if (S.mode === 'ride' && !tut.lane) { tut.lane = true; store.set('tut', tut); showHint('Swipe left or right to change lane', 'lr', 'lr'); } }, 2600);
}
function gameOver(reason) {
  if (window.__god) return; // test hook
  S.mode = 'crash'; S.crashT = 0; S.reason = reason;
  sfx.crash(); S.shake = 0.6;
}
function showOver() {
  S.mode = 'over';
  const best = Math.max(store.get('best', 0), Math.round(S.dist));
  store.set('best', best);
  store.set('wallet', store.get('wallet', 0) + S.coins);
  $('overReason').textContent = S.reason;
  $('oDist').textContent = fmt(S.dist) + ' m'; $('oCoins').textContent = '₹' + fmt(S.coins);
  $('oEvi').textContent = S.reported; $('oNear').textContent = S.nearMiss;
  $('oBest').textContent = fmt(best) + ' m';
  $('oBusted').classList.toggle('hide', !S.bossDone);
  show('hud', false); show('over');
}
function showNews() {
  S.mode = 'news';
  renderer.render(scene, camera);
  try { $('newsPhoto').src = canvas.toDataURL('image/jpeg', 0.7); } catch { /* ignore */ }
  const d = new Date();
  $('newsDate').textContent = d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  show('news');
}
function continueAfterNews() {
  show('news', false);
  S.boss = null; bossObj.visible = false; S.evidence = 0; S.files = 0;
  S.mode = 'ride'; last = performance.now();
  banner('ROAD RELAID ✅', 'Next: the Ghost Doctor Gang (hospitals). Keep riding!', '#00e676', 2600);
  updateHud();
}
function toMenu() {
  show('over', false); show('news', false); show('hud', false); show('pause', false); show('menu');
  resetRun(); S.mode = 'menu';
  $('menuBest').textContent = fmt(store.get('best', 0)) + ' m';
  $('menuWallet').textContent = fmt(store.get('wallet', 0));
}

// ---------------------------------------------------------------- ride update
function laneFree(lane, z0, z1, except = null) {
  for (const e of ents) {
    if (e === except || (e.kind !== 'car')) continue;
    if (Math.abs(e.x - LANES[lane]) < 2 && e.z + e.hl > z0 && e.z - e.hl < z1) return false;
  }
  if (S.boss && !S.boss.done && Math.abs(S.boss.x - LANES[lane]) < 2 && S.boss.z + 2.2 > z0 && S.boss.z - 2.2 < z1) return false;
  return true;
}
function hurt(text) {
  S.health--; S.wobbleT = 0.6; S.v *= 0.7; S.combo = 0; S.shake = 0.35;
  sfx.bump(); popup(text, '#ff5252'); updateHud();
  if (S.health <= 0) gameOver('Your bike broke down on the potholes');
}
function ride(dt) {
  const d = difficulty();
  S.t += dt;
  const vTarget = (15 + 14 * (1 - Math.exp(-S.t / 75))) * (S.brakeT > 0 ? 0.55 : 1) * (S.wobbleT > 0 ? 0.8 : 1);
  S.v = lerp(S.v, vTarget, damp(S.brakeT > 0 ? 4 : 0.8, dt));
  S.brakeT -= dt; S.wobbleT -= dt;
  S.z -= S.v * dt; S.dist += S.v * dt;
  const px = S.x; S.x = lerp(S.x, LANES[S.lane], damp(11, dt));
  const lat = (S.x - px) / dt;
  if (S.y > 0 || S.vy > 0) { S.vy -= 20 * dt; S.y = Math.max(0, S.y + S.vy * dt); if (S.y === 0) { S.vy = 0; sfx.bump(); } }

  // traffic and objects
  for (let i = ents.length - 1; i >= 0; i--) {
    const e = ents[i];
    if (e.kind === 'car') {
      e.z -= e.speed * dt;
      if (e.auto) { // autos weave
        e.lcT -= dt;
        if (e.lcT <= 0 && !e.lc) {
          const to = e.lane + pick([-1, 1]);
          if (to >= 0 && to <= 2 && laneFree(to, e.z - 13, e.z + 13, e)) {
            const before = e.lane; e.lane = to;
            // keep at least one lane fully open around it
            const ok = [0, 1, 2].some((l) => laneFree(l, e.z - 16, e.z + 16));
            if (ok) e.lc = 1; else e.lane = before;
          }
          e.lcT = rnd(3, 7);
        }
        const tx = LANES[e.lane];
        e.x = lerp(e.x, tx, damp(1.6, dt));
        if (Math.abs(e.x - tx) < 0.05) e.lc = null;
        e.o.obj.rotation.y = (tx - e.x) * -0.08;
      }
      e.o.obj.position.set(e.x, 0, e.z);
      // passing: overtakes and near misses
      if (!e.passed && e.z - e.hl > S.z + PLAYER_HL) {
        e.passed = true; S.overtakes++;
        const gap = Math.abs(S.x - e.x) - (e.hw + PLAYER_HW);
        if (gap < 0.85) {
          S.nearMiss++; S.combo = Math.min(5, S.combo + 1); S.comboT = 3;
          S.coins += 2 * S.combo; sfx.whoosh(); if (Math.random() < 0.5) sfx.honk(e.auto ? 1 : e.id === 'brt_bus' ? 2 : 0);
          const words = ['NEAR MISS!', 'CLOSE SHAVE!', 'BAAP RE!', 'JUGAAD!', 'STREET KING!'];
          popup(`${words[S.combo - 1]} x${S.combo}`, '#ffd54f');
        }
      }
      e.honkT -= dt;
      if (e.honkT <= 0) { e.honkT = rnd(4, 9); if (Math.abs(e.z - S.z) < 25 && Math.random() < 0.35) sfx.honk(e.auto ? 1 : 0); }
    } else if (e.kind === 'coin') {
      tmpE.set(Math.PI / 2, 0, S.t * 3 + e.z * 0.3); tmpQ.setFromEuler(tmpE);
      coinMesh.setMatrixAt(e.i, tmpM.compose(tmpV.set(e.x, e.y, e.z), tmpQ, ONE));
    } else if (e.kind === 'file') {
      e.o.obj.rotation.y += dt * 2; e.o.obj.position.y = 0.25 + Math.sin(S.t * 4 + e.z) * 0.08;
    }

    // collisions with the player
    if (Math.abs(e.z - S.z) < e.hl + PLAYER_HL && Math.abs(e.x - S.x) < e.hw + PLAYER_HW) {
      if (e.kind === 'coin') { if (Math.abs(e.y - (S.y + 0.9)) < 1.1) { S.coins++; sfx.coin(); removeEnt(i); continue; } }
      else if (e.kind === 'file') { S.files++; sfx.shutter(); popup(`📄 FILE ${S.files}/${FILES_GOAL}`, '#ffb300'); removeEnt(i); updateHud(); if (S.files >= FILES_GOAL && S.boss) bossCaught(); continue; }
      else if (e.kind === 'pothole') { if (S.y < 0.15 && !e.hit) { e.hit = true; hurt('OUCH! POTHOLE 🕳️'); } }
      else if (e.kind === 'breaker') {
        if (!e.hit) { e.hit = true; if (S.y > 0.1) { popup('NICE HOP! +10', '#69f0ae'); S.coins += 10; } else if (S.brakeT > 0) popup('Smooth 👍', '#fff'); else hurt('SPEED BREAKER! 💥'); }
      } else if (S.y < e.h - 0.1) {
        return gameOver(e.kind === 'car' ? (e.auto ? 'You crashed into an auto' : e.id === 'brt_bus' ? 'You crashed into a bus' : 'You crashed into a car') : 'You hit the road works');
      }
    }
    // potholes reported when you ride past them in the next lane
    if (e.kind === 'pothole' && !e.passed && e.z > S.z + 0.8) {
      e.passed = true;
      const dx = Math.abs(e.x - S.x);
      if (!e.hit && dx > 1.4 && dx < 4.6 && !(S.boss && !S.boss.done)) {
        S.evidence = Math.min(EVIDENCE_GOAL, S.evidence + 1); S.reported++; sfx.shutter(); flash();
        popup('📸 POTHOLE REPORTED', '#4fc3f7'); updateHud();
        if (S.evidence >= EVIDENCE_GOAL && !S.boss) startBoss();
      }
    }
    if (e.z > S.z + 25) removeEnt(i);
  }
  if (S.mode !== 'ride') return;
  coinMesh.instanceMatrix.needsUpdate = true;

  // boss collision
  if (S.boss && !S.boss.done) {
    const B = S.boss, hw = A.protos.savanna.halfW * 0.9, hl = A.protos.savanna.halfL * 0.95;
    if (Math.abs(B.z - S.z) < hl + PLAYER_HL && Math.abs(B.x - S.x) < hw + PLAYER_HW) return gameOver("You crashed into Tender Tiger's SUV");
  }
  updateBoss(dt);
  if (S.comboT > 0) { S.comboT -= dt; if (S.comboT <= 0) S.combo = 0; }

  // tutorial moments
  if (!tut.report) { const p = ents.find((e) => e.kind === 'pothole' && e.z < S.z && S.z - e.z < 38 && Math.abs(e.x - S.x) > 1.4); if (p) { tut.report = true; store.set('tut', tut); showHint('Ride NEXT to potholes to report them 📸 Don\'t ride into them!', 'cam', null, 3800); } }
  if (!tut.jump) { const b = ents.find((e) => e.kind === 'breaker' && e.z < S.z && S.z - e.z < 24); if (b) { tut.jump = true; store.set('tut', tut); showHint('Swipe up to hop the speed breaker', 'up', 'up'); } }

  generate();
  city.update(S.z);
  updateHud();

  // bike pose
  P.rig.position.set(S.x, S.y, S.z);
  const leanZ = clamp(-lat * 0.055, -0.38, 0.38) + (S.wobbleT > 0 ? Math.sin(S.t * 40) * 0.08 : 0);
  P.lean.rotation.z = lerp(P.lean.rotation.z, leanZ, damp(10, dt));
  P.lean.rotation.x = lerp(P.lean.rotation.x, S.vy > 0 ? -0.12 : S.brakeT > 0 ? 0.04 : 0, damp(8, dt));
  for (const w of P.wheels) w.rotation.x -= (S.v * dt) / 0.33;
  sfx.engine(clamp((S.v - 12) / 20, 0, 1), true);
}

function crashUpdate(dt) {
  S.crashT += dt;
  S.slow = S.crashT < 0.9 ? 0.35 : 1;
  const k = Math.min(1, S.crashT * 1.6);
  S.v = Math.max(0, S.v - 18 * dt); S.z -= S.v * dt;
  P.rig.position.set(S.x, 0, S.z);
  P.lean.rotation.z = lerp(P.lean.rotation.z, 1.45, damp(5, dt));
  P.body.position.set(0, Math.max(-0.9, 1.6 * Math.sin(Math.min(Math.PI, S.crashT * 2.6)) - k * 0.6), -S.crashT * 5.5);
  P.body.rotation.x = -S.crashT * 6;
  sfx.engine(0, false);
  if (S.crashT > 1.9) showOver();
}

// ---------------------------------------------------------------- camera
const camPos = new THREE.Vector3(0, 3, 6), camLook = new THREE.Vector3();
let menuA = 0;
function updateCamera(dt) {
  const portrait = camera.aspect < 1;
  if (S.mode === 'menu' || S.mode === 'loading') {
    menuA += dt * 0.12;
    const a = 0.65 + Math.sin(menuA) * 0.55, r = portrait ? 5.6 : 4.6;
    camera.position.set(Math.sin(a) * r, 1.45, Math.cos(a) * r - 0.2);
    camera.lookAt(0, portrait ? 1.0 : 0.95, -0.3);
    return;
  }
  const back = portrait ? 5.2 : 4.6, up = portrait ? 2.55 : 2.1;
  tmpV.set(S.x * 0.6, up + S.y * 0.4, S.z + back);
  camPos.lerp(tmpV, damp(S.mode === 'crash' ? 2 : 8, dt));
  camera.position.copy(camPos);
  camLook.set(S.x * 0.8, 1.1 + S.y * 0.3, S.z - 9);
  if (S.shake > 0) { camera.position.x += (Math.random() - 0.5) * S.shake; camera.position.y += (Math.random() - 0.5) * S.shake * 0.6; S.shake = Math.max(0, S.shake - dt * 1.4); }
  camera.lookAt(camLook);
  const fovT = (portrait ? 62 : 50) + clamp((S.v - 15) * 0.35, 0, 7);
  camera.fov = lerp(camera.fov, fovT, damp(2, dt)); camera.updateProjectionMatrix();
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.fov = w < h ? 62 : 50; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------- main loop
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const raw = Math.min(0.05, (now - last) / 1000); last = now;
  if (window.__pause || S.mode === 'loading' || S.mode === 'paused' || S.mode === 'news' || S.mode === 'over') return;
  tick(raw);
  renderer.render(scene, camera);
}
function tick(raw) {
  const dt = raw * S.slow;
  if (S.mode === 'ride') ride(dt);
  else if (S.mode === 'crash') crashUpdate(dt);
  else if (S.mode === 'menu') { city.update(0); P.lean.rotation.z = lerp(P.lean.rotation.z, -0.18, damp(2, raw)); }
  updateCamera(raw);
  env.follow(S.x, S.z); ground.follow(S.z);
}

// ---------------------------------------------------------------- buttons
$('rideBtn').addEventListener('click', startRide);
$('againBtn').addEventListener('click', startRide);
$('menuBtn').addEventListener('click', toMenu);
$('newsBtn').addEventListener('click', continueAfterNews);
$('pauseBtn').addEventListener('click', () => { if (S.mode === 'ride') { S.mode = 'paused'; sfx.engine(0, false); show('pause'); } });
$('resumeBtn').addEventListener('click', () => { show('pause', false); S.mode = 'ride'; last = performance.now(); });
$('quitBtn').addEventListener('click', toMenu);
$('creditsBtn').addEventListener('click', () => show('credits'));
$('creditsClose').addEventListener('click', () => show('credits', false));
$('soundBtn').addEventListener('click', () => { sfx.setMuted(!sfx.isMuted()); store.set('muted', sfx.isMuted()); $('soundBtn').textContent = sfx.isMuted() ? '🔇' : '🔊'; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { sfx.suspend(); if (S.mode === 'ride') { S.mode = 'paused'; show('pause'); } }
  else { sfx.resume(); last = performance.now(); }
});

// ---------------------------------------------------------------- boot
(async function boot() {
  resize();
  await loadAll((p) => { $('loadFill').style.width = `${Math.round(p * 100)}%`; });
  M.initMaterials({ decal: TX.decalAtlas(), stripes: TX.stripes(), breaker: TX.stripes('#f4f4f0', '#141414', false), coin: TX.coinFace() });
  initWorldMaterials();
  env = createEnvironment(renderer); scene = env.scene;
  ground = createGround(scene);
  city = new City(scene, 11); city.update(0);
  P = buildPlayerRig(); scene.add(P.rig);
  potholeProto = M.pothole(); breakerProto = M.speedBreaker(); fileProto = makeFile(); coneProto = makeCone();
  bossObj = makeBoss();
  coinMesh = new THREE.InstancedMesh(M.coinGeometry(), [M.MAT.coinSide, M.MAT.coinFace, M.MAT.coinFace], COIN_MAX);
  coinMesh.frustumCulled = false; coinMesh.castShadow = true;
  for (let i = 0; i < COIN_MAX; i++) { coinMesh.setMatrixAt(i, tmpM.makeScale(0, 0, 0)); coinFree.push(i); }
  scene.add(coinMesh);
  // a few parked vehicles for the menu shot
  sfx.setMuted(store.get('muted', false)); $('soundBtn').textContent = sfx.isMuted() ? '🔇' : '🔊';
  renderer.compile(scene, camera);
  show('loading', false); toMenu();
  document.body.classList.add('ready');
})().catch((e) => { $('loadText').textContent = 'Could not load: ' + e.message; console.error(e); });
requestAnimationFrame(frame);

window.__sk = { S, ents, startRide, act, tick, render: () => renderer.render(scene, camera), get P() { return P; }, camera, startBoss, showNews, spawnCar, spawnStatic, get boss() { return bossObj; }, get city() { return city; }, renderer };
