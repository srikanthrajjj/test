// Floppy FC: one-button floppy football. Crazy rule after every goal, slow-mo replays, shareable clips.
import * as THREE from 'three';
import { Match, MUTATORS, TEAM_DIR, FIELD } from './physics.js';
import { createStage, ballTexture, canvasTex } from './stage.js';
import { createActor, randomLook, KITS, toon } from './actors.js';
import { sfx } from './audio.js';
import { encodeClip, deliverClip, CLIP_W, CLIP_H, CLIP_FPS } from './clip.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const WIN_SCORE = 5;

// ---------------------------------------------------------------- renderer + stage
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const { scene, setGoals, setTheme } = createStage(renderer.capabilities.getMaxAnisotropy());
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 700);
const ballTex = ballTexture();
const ballMat = new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.4 });

// ball fire trail for perfect kicks
const glowCv = document.createElement('canvas'); glowCv.width = glowCv.height = 64;
{ const g = glowCv.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,220,1)'); r.addColorStop(0.35, 'rgba(255,170,40,0.8)'); r.addColorStop(1, 'rgba(255,60,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }
const trailTex = canvasTex(glowCv);
const TRAIL_N = 12;
const trail = Array.from({ length: TRAIL_N }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: trailTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.visible = false; scene.add(s); return s; });
const trailHist = [];

// confetti
const CONF_N = 240;
const confGeo = new THREE.BufferGeometry();
const confPos = new Float32Array(CONF_N * 3), confCol = new Float32Array(CONF_N * 3), confVel = new Float32Array(CONF_N * 3);
confGeo.setAttribute('position', new THREE.BufferAttribute(confPos, 3));
confGeo.setAttribute('color', new THREE.BufferAttribute(confCol, 3));
const confetti = new THREE.Points(confGeo, new THREE.PointsMaterial({ size: 0.22, vertexColors: true, transparent: true }));
confetti.visible = false; confetti.frustumCulled = false; scene.add(confetti);
let confT = -1;
function burstConfetti(x, y) {
  const pal = [0xffd83a, 0xe8233a, 0xffffff, 0x2f6bff, 0x2bd18e].map((c) => new THREE.Color(c));
  for (let i = 0; i < CONF_N; i++) {
    confPos.set([x, y, (Math.random() - 0.5) * 3], i * 3);
    const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 7;
    confVel.set([Math.cos(a) * s, 5 + Math.random() * 9, Math.sin(a) * s * 0.4], i * 3);
    const c = pal[i % pal.length]; confCol.set([c.r, c.g, c.b], i * 3);
  }
  confGeo.attributes.color.needsUpdate = true; confT = 0; confetti.visible = true;
}
function updateConfetti(dt) {
  if (confT < 0) return;
  confT += dt;
  for (let i = 0; i < CONF_N; i++) {
    confVel[i * 3 + 1] -= 7 * dt; confVel[i * 3] *= 1 - dt; confVel[i * 3 + 2] *= 1 - dt;
    confPos[i * 3] += confVel[i * 3] * dt; confPos[i * 3 + 1] = Math.max(0.03, confPos[i * 3 + 1] + confVel[i * 3 + 1] * dt); confPos[i * 3 + 2] += confVel[i * 3 + 2] * dt;
  }
  confGeo.attributes.position.needsUpdate = true;
  confetti.material.opacity = clamp(3 - confT, 0, 1);
  if (confT > 3) { confT = -1; confetti.visible = false; }
}

// ---------------------------------------------------------------- match state
let mode = 'menu'; // menu | kickoff | play | goal | replay | paused | win | clip
let pausedFrom = null;
let twoP = false;
let score = [0, 0];
let match = null, actors = [], ballMeshes = [];
let looks = [];
let mut = MUTATORS[0];
let attract = true;
let stateT = 0, slowmo = 1, acc = 0, shake = 0;
let lastGoal = null; // { team, info, x, y }

function newLooks() { looks = [0, 1].map(() => [randomLook(), randomLook()]); }
newLooks();

const events = {
  goal(team, ball, info) {
    const q = ball.body.getPosition();
    if (attract) { stateT = 0; mode = 'menu-reset'; return; }
    if (mode !== 'play') return;
    score[team]++;
    lastGoal = { team, info, x: q.x, y: q.y, ballIndex: match.balls.indexOf(ball) };
    onGoal();
  },
  kick(i) {
    if (attract) return;
    sfx.kick(i.perfect);
    if (i.perfect) { shake = 0.35; if (!match.cpu[i.team]) popup('PERFECT KICK! 🚀', KITS[i.team].css); }
  },
  jump(team, jumped) { if (jumped && !attract) sfx.boing(); },
  header() { if (!attract) { sfx.bonk(); popup('BONK! 🤕', '#fff'); } },
  post() { if (!attract && mode === 'play') { sfx.post(); popup('POST! 😱', '#fff'); } },
  bump(s) { if (!attract) sfx.bump(s); },
};

function clearRound() {
  for (const a of actors) a.dispose(scene);
  for (const m of ballMeshes) { scene.remove(m); m.geometry.dispose(); }
  actors = []; ballMeshes = [];
}

function newRound(mutator, isAttract = false) {
  clearRound();
  attract = isAttract;
  mut = mutator;
  match = new Match({ mutator, cpu: isAttract ? [true, true] : [false, !twoP], cpuSkill: isAttract ? 0.7 : 0.55, events });
  setGoals(match.goalH);
  setTheme(mutator.id);
  for (const p of match.players) {
    const a = createActor(p.team, p.dir, looks[p.team][p.slot], mutator.headScale || 1);
    for (const g of a.all) scene.add(g);
    actors.push(a);
  }
  for (const b of match.balls) { const m = new THREE.Mesh(new THREE.SphereGeometry(b.r, 32, 20), ballMat); m.castShadow = true; scene.add(m); ballMeshes.push(m); }
  frames.length = 0; recordTick = 0;
  trailHist.length = 0;
  applyLive();
}

// ---------------------------------------------------------------- replay recording (30 samples per second)
const REC_HZ = 30, REC_MAX = 150;
const frames = [];
let recordTick = 0;
function record() {
  if (++recordTick % 2) return;
  const n = match.bodies().length;
  const f = frames.length >= REC_MAX ? frames.shift() : new Float32Array(n * 3);
  frames.push(match.sample(f.length === n * 3 ? f : new Float32Array(n * 3)));
}
let replay = null; // { frames, t, meta }

function applyTransforms(get) {
  let k = 0;
  for (const a of actors) for (const g of [a.torso, a.leg, a.arms[0], a.arms[1]]) { const [x, y, r] = get(k++); g.position.set(x, y, g.position.z); g.rotation.z = r; }
  for (const m of ballMeshes) { const [x, y, r] = get(k++); m.position.set(x, y, 0); m.rotation.z = r; }
}
function applyLive() {
  const bs = match.bodies();
  applyTransforms((k) => { const q = bs[k].getPosition(); return [q.x, q.y, bs[k].getAngle()]; });
}
function applySample(fr, t) {
  const i = clamp(Math.floor(t), 0, fr.length - 1), j = Math.min(fr.length - 1, i + 1), u = clamp(t - i, 0, 1);
  const A = fr[i], B = fr[j];
  applyTransforms((k) => {
    let da = B[k * 3 + 2] - A[k * 3 + 2]; da = Math.atan2(Math.sin(da), Math.cos(da));
    return [lerp(A[k * 3], B[k * 3], u), lerp(A[k * 3 + 1], B[k * 3 + 1], u), A[k * 3 + 2] + da * u];
  });
}
function updateFaces(goalTeam = -1) {
  actors.forEach((a, i) => {
    const t = (torsoTeam(i));
    let best = ballMeshes[0];
    if (ballMeshes.length > 1) { const d0 = a.torso.position.distanceToSquared(ballMeshes[0].position), d1 = a.torso.position.distanceToSquared(ballMeshes[1].position); best = d1 < d0 ? ballMeshes[1] : ballMeshes[0]; }
    a.lookAt(best.position.x, best.position.y);
    a.setMouth(goalTeam < 0 ? 'smile' : t === goalTeam ? 'open' : 'sad');
  });
}
const torsoTeam = (i) => (i < 2 ? 0 : 1);

// ---------------------------------------------------------------- UI helpers
const hud = $('hud'), menu = $('menu');
function show(el, on = true) { (typeof el === 'string' ? $(el) : el).classList.toggle('hide', !on); }
let popupTimer = 0;
function popup(text, color) {
  const el = $('popup'); el.textContent = text; el.style.color = color;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(popupTimer); popupTimer = setTimeout(() => el.classList.remove('show'), 1100);
}
function updateScore() {
  $('s0').textContent = score[0]; $('s1').textContent = score[1];
  $('n0').textContent = twoP ? 'RED' : 'YOU'; $('n1').textContent = twoP ? 'BLUE' : 'CPU';
}
function showRule() {
  const el = $('rule');
  $('ruleEmoji').textContent = mut.emoji; $('ruleName').textContent = mut.name; $('ruleTip').textContent = mut.tip;
  $('ruleChip').textContent = `${mut.emoji} ${mut.name}`;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}

// ---------------------------------------------------------------- flow
function startMatch(two) {
  sfx.init();
  twoP = two; score = [0, 0]; newLooks();
  show(menu, false); show(hud); show('win', false);
  $('padR').classList.toggle('hide', !twoP);
  $('padL').querySelector('small').textContent = twoP ? 'RED' : 'TAP ANYWHERE';
  updateScore();
  usedRules = new Set(['classic']);
  newRound(MUTATORS[0]);
  kickoff();
}
let usedRules = new Set();
function nextRule() {
  let pool = MUTATORS.filter((m) => !usedRules.has(m.id));
  if (!pool.length) { usedRules = new Set([mut.id]); pool = MUTATORS.filter((m) => m.id !== mut.id); }
  const m = pool[(Math.random() * pool.length) | 0];
  usedRules.add(m.id);
  return m;
}
function kickoff() {
  mode = 'kickoff'; stateT = 0; slowmo = 1; acc = 0;
  showRule();
  $('count').textContent = ''; $('count').classList.remove('show');
}
function onGoal() {
  mode = 'goal'; stateT = 0;
  updateScore();
  const { team, info } = lastGoal;
  $('banner').textContent = info.own ? 'OWN GOAL!' : 'GOAL!';
  $('banner').style.color = info.own ? '#ff6b6b' : '#ffe94a';
  $('banner').classList.remove('show'); void $('banner').offsetWidth; $('banner').classList.add('show');
  sfx.roar(); sfx.whistle(); if (info.own) setTimeout(() => sfx.laugh(), 500);
  burstConfetti(TEAM_DIR[team] * 10, Math.min(lastGoal.y, 2.5));
  for (const t of [0, 1]) match.press(t, false);
  pointers.clear(); updatePads();
}
const CAPTIONS = ['NO WAY THAT WENT IN 😭', 'PHYSICS SAID NO 💀', 'WAIT FOR IT… 😂', 'HE TRIED HIS BEST 😂', 'WORLD CLASS?? ⚽', 'NOBODY KNEW WHAT HAPPENED 😂'];
function buildReplay() {
  const fr = frames.slice(-108).map((f) => f.slice());
  const { team, info } = lastGoal;
  const caption = info.own ? 'OWN GOAL 💀' : info.rocket ? 'ROCKET KICK 🚀' : info.header ? 'HEADER?! 🤯' : CAPTIONS[(Math.random() * CAPTIONS.length) | 0];
  replay = { frames: fr, t: 0, team, caption, score: [...score], mut, twoP };
}
function startReplay() {
  buildReplay();
  mode = 'replay'; stateT = 0;
  $('banner').classList.remove('show');
  show('replayUI'); document.body.classList.add('replaying');
}
function endReplay() {
  show('replayUI', false); document.body.classList.remove('replaying');
  if (score[0] >= WIN_SCORE || score[1] >= WIN_SCORE) return showWin();
  newRound(nextRule());
  kickoff();
}
function showWin() {
  mode = 'win';
  const w = score[0] >= WIN_SCORE ? 0 : 1;
  $('winTitle').textContent = twoP ? `${KITS[w].name} WINS! 🏆` : w === 0 ? 'YOU WIN! 🏆' : 'CPU WINS 😭';
  $('winTitle').style.color = KITS[w].css;
  $('winScore').textContent = `${score[0]} - ${score[1]}`;
  show('win');
  sfx.roar();
}
function toMenu() {
  show(hud, false); show('win', false); show('pause', false); show('replayUI', false); document.body.classList.remove('replaying'); show(menu);
  newRound(MUTATORS[0], true); mode = 'menu';
}

// ---------------------------------------------------------------- input: one button per team
const pointers = new Map();
const keyHeld = [false, false];
function teamFor(x) { return twoP ? (x < window.innerWidth / 2 ? 0 : 1) : 0; }
function updatePads() {
  for (const t of [0, 1]) {
    const held = keyHeld[t] || [...pointers.values()].includes(t);
    $(t ? 'padR' : 'padL').classList.toggle('down', held);
    if (match && !attract && mode === 'play' && !match.cpu[t]) match.press(t, held);
  }
}
window.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, .ui')) return;
  if (mode === 'replay') { endReplay(); return; }
  if (mode !== 'play' && mode !== 'kickoff') return;
  pointers.set(e.pointerId, teamFor(e.clientX));
  updatePads();
});
const lift = (e) => { if (pointers.delete(e.pointerId)) updatePads(); };
window.addEventListener('pointerup', lift);
window.addEventListener('pointercancel', lift);
window.addEventListener('contextmenu', (e) => e.preventDefault());
const KEYS0 = ['Space', 'KeyA', 'KeyW'], KEYS1 = ['Enter', 'KeyL', 'ArrowUp'];
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (KEYS0.includes(e.code)) keyHeld[0] = true; else if (KEYS1.includes(e.code)) keyHeld[twoP ? 1 : 0] = true; else return;
  if (mode === 'replay') return endReplay();
  updatePads();
});
window.addEventListener('keyup', (e) => {
  if (KEYS0.includes(e.code)) keyHeld[0] = false; else if (KEYS1.includes(e.code)) keyHeld[twoP ? 1 : 0] = false; else return;
  updatePads();
});

$('btn1p').addEventListener('click', () => startMatch(false));
$('btn2p').addEventListener('click', () => startMatch(true));
$('pauseBtn').addEventListener('click', () => { if (mode === 'play' || mode === 'kickoff') { pausedFrom = mode; mode = 'paused'; show('pause'); } });
$('resumeBtn').addEventListener('click', () => { show('pause', false); mode = pausedFrom || 'play'; pointers.clear(); updatePads(); });
$('quitBtn').addEventListener('click', toMenu);
$('skipBtn').addEventListener('click', endReplay);
$('rematchBtn').addEventListener('click', () => startMatch(twoP));
$('menuBtn').addEventListener('click', toMenu);
$('clipBtn').addEventListener('click', () => makeClip('replay'));
$('winClipBtn').addEventListener('click', () => makeClip('win'));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { sfx.suspend(); if (mode === 'play' || mode === 'kickoff') { pausedFrom = mode; mode = 'paused'; show('pause'); } }
  else { sfx.resume(); last = performance.now(); }
});

// ---------------------------------------------------------------- camera
function frameCam(cam, aspect, cx, cy, width, tilt = 0.2) {
  const half = THREE.MathUtils.degToRad(cam.fov / 2);
  const d = width / 2 / (Math.tan(half) * aspect);
  cam.position.set(cx, cy + d * tilt, d);
  cam.lookAt(cx, cy, 0);
}
let camX = 0, camY = 4.2, camW = 23;
function updateCamera(dt) {
  const aspect = camera.aspect;
  let tx = 0, ty = 4.3, tw = Math.max(23, 12 * aspect);
  if (mode === 'replay' && replay) {
    const bm = ballMeshes[clamp(lastGoal.ballIndex, 0, ballMeshes.length - 1)];
    tw = Math.max(12, 6.4 * aspect); tx = clamp(bm.position.x, -11 + tw / 2 - 0.6, 11 - tw / 2 + 0.6); ty = clamp(bm.position.y + 0.4, tw / aspect / 2 - 0.6, 7);
  } else if (mode === 'goal' && lastGoal) {
    tw = Math.max(16, 8.5 * aspect); tx = clamp(lastGoal.x, -11 + tw / 2 - 0.6, 11 - tw / 2 + 0.6); ty = tw / aspect / 2 - 0.6;
  } else if (match && ballMeshes[0]) {
    tx = clamp(ballMeshes[0].position.x * 0.12, -1.2, 1.2);
    if (mode === 'menu') tx = Math.sin(performance.now() / 6000) * 1.5;
  }
  const k = 1 - Math.exp(-dt * (mode === 'replay' ? 6 : 3));
  camX = lerp(camX, tx, k); camY = lerp(camY, ty, k); camW = lerp(camW, tw, k);
  frameCam(camera, aspect, camX, camY, camW);
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 1.2); }
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- trail
function updateTrail() {
  const b = match?.balls[0], m = ballMeshes[0];
  if (!b || !m) return;
  const v = b.body.getLinearVelocity();
  const hot = b.perfect && Math.hypot(v.x, v.y) > 7 && mode !== 'replay';
  if (!hot && b.perfect && Math.hypot(v.x, v.y) < 4) b.perfect = false;
  trailHist.unshift([m.position.x, m.position.y]);
  if (trailHist.length > TRAIL_N) trailHist.length = TRAIL_N;
  trail.forEach((s, i) => {
    const p = trailHist[i];
    s.visible = !!(hot && p);
    if (s.visible) { s.position.set(p[0], p[1], 0.1); const k = 1 - i / TRAIL_N; s.scale.setScalar(b.r * 4 * k + 0.2); s.material.opacity = k * 0.9; }
  });
}

// ---------------------------------------------------------------- main loop
const DT = 1 / 60;
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (mode === 'clip' || mode === 'paused' || window.__pause) return;
  tick(dt);
  renderer.render(scene, camera);
}
function stepPhysics(dt) {
  acc += dt * slowmo;
  let n = 0;
  while (acc >= DT && n < 5) { match.step(DT); record(); acc -= DT; n++; }
  if (n >= 5) acc = 0;
  applyLive();
}
function tick(dt) {
  stateT += dt;
  if (mode === 'menu' || mode === 'menu-reset') {
    stepPhysics(dt);
    if (mode === 'menu-reset' && stateT > 1.2) { newRound(MUTATORS[0], true); mode = 'menu'; }
    updateFaces();
  } else if (mode === 'kickoff') {
    const c = $('count');
    if (stateT > 1.25 && c.textContent === '') { c.textContent = 'READY'; c.classList.remove('show'); void c.offsetWidth; c.classList.add('show'); sfx.beep(false); }
    if (stateT > 1.95 && c.textContent === 'READY') { c.textContent = 'GO!'; c.classList.remove('show'); void c.offsetWidth; c.classList.add('show'); sfx.beep(true); }
    if (stateT > 2.3) { mode = 'play'; stateT = 0; $('count').classList.remove('show'); sfx.whistle(); updatePads(); }
    updateFaces();
  } else if (mode === 'play') {
    stepPhysics(dt);
    updateFaces();
  } else if (mode === 'goal') {
    slowmo = stateT < 1.1 ? 0.3 : lerp(0.3, 1, clamp((stateT - 1.1) / 0.4, 0, 1));
    stepPhysics(dt);
    updateFaces(lastGoal.team);
    if (stateT > 1.9) startReplay();
  } else if (mode === 'replay') {
    replay.t += dt * REC_HZ * 0.5;
    applySample(replay.frames, replay.t);
    updateFaces(replay.t > replay.frames.length * 0.72 ? replay.team : -1);
    $('replayBar').style.width = `${clamp(replay.t / (replay.frames.length - 1), 0, 1) * 100}%`;
    if (replay.t >= replay.frames.length - 1) endReplay();
  }
  updateTrail();
  updateConfetti(dt);
  updateCamera(dt);
}

// ---------------------------------------------------------------- shareable clip
let clipRenderer = null, clipCam = null, lastClip = null, clipFrom = null;
function outline(g, text, x, y, size, fill, stroke = '#120a00', lw = 0.16) {
  g.font = `900 italic ${size}px sans-serif`;
  g.lineJoin = 'round'; g.lineWidth = size * lw; g.strokeStyle = stroke; g.strokeText(text, x, y);
  g.fillStyle = fill; g.fillText(text, x, y);
}
function pill(g, x, y, w, h, color) { g.fillStyle = color; g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fill(); }
async function makeClip(from) {
  if (!replay) return;
  clipFrom = from;
  mode = 'clip';
  show('clipModal'); show('clipMaking'); show('clipReady', false);
  $('clipPct').textContent = '0%'; $('clipFill').style.width = '0%';
  if (!clipRenderer) {
    clipRenderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    clipRenderer.setPixelRatio(1); clipRenderer.setSize(720, 720, false);
    clipRenderer.shadowMap.enabled = true; clipRenderer.shadowMap.type = THREE.PCFShadowMap;
    clipRenderer.toneMapping = THREE.ACESFilmicToneMapping; clipRenderer.toneMappingExposure = 1.05;
    clipCam = new THREE.PerspectiveCamera(30, 1, 0.1, 700);
  }
  const comp = document.createElement('canvas'); comp.width = CLIP_W; comp.height = CLIP_H;
  const g = comp.getContext('2d');
  const R = replay, N = R.frames.length;
  const speedAt = (i) => (i < 40 ? 1 : 0.42); // a beat of real speed, then slow-mo
  const times = []; { let t = 0; for (let i = 0; t < N - 1; i++) { times.push(t); t += speedAt(i); } times.push(N - 1); }
  const END = 42, total = times.length + END;
  const bg = g.createLinearGradient(0, 0, 0, CLIP_H); bg.addColorStop(0, '#0a1a4a'); bg.addColorStop(1, '#050b22');
  const names = R.twoP ? ['RED', 'BLUE'] : ['YOU', 'CPU'];
  let cx = 0, cy = 3;
  const drawFrame = async (i) => {
    g.fillStyle = bg; g.fillRect(0, 0, CLIP_W, CLIP_H);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (i < times.length) {
      applySample(R.frames, times[i]);
      updateFaces(times[i] > N * 0.72 ? R.team : -1);
      const bm = ballMeshes[clamp(lastGoal.ballIndex, 0, ballMeshes.length - 1)];
      const tx = clamp(bm.position.x, -6.4, 6.4), ty = clamp(bm.position.y + 0.3, 3.0, 6.5);
      if (i === 0) { cx = tx; cy = ty; } else { cx = lerp(cx, tx, 0.18); cy = lerp(cy, ty, 0.18); }
      frameCam(clipCam, 1, cx, cy, 9.5, 0.24);
      clipRenderer.render(scene, clipCam);
      g.drawImage(clipRenderer.domElement, 0, 300, 720, 720);
      // header
      outline(g, 'FLOPPY FC', 360, 70, 52, '#ffd83a', '#0a1f4d', 0.2);
      const cap = R.caption;
      outline(g, cap, 360, 190, cap.length > 18 ? 52 : 64, '#ffffff', '#000', 0.2);
      // slow-mo tag
      if (speedAt(i) < 1) { pill(g, 24, 324, 190, 46, 'rgba(0,0,0,0.6)'); g.fillStyle = '#ff3b3b'; g.beginPath(); g.arc(50, 347, 9, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '800 26px sans-serif'; g.textAlign = 'left'; g.fillText('SLOW-MO', 68, 348); g.textAlign = 'center'; }
      // footer: score + rule
      pill(g, 120, 1060, 200, 70, KITS[0].css); pill(g, 400, 1060, 200, 70, KITS[1].css);
      g.fillStyle = '#fff'; g.font = '900 34px sans-serif'; g.fillText(`${names[0]} ${R.score[0]}`, 220, 1096); g.fillText(`${R.score[1]} ${names[1]}`, 500, 1096);
      g.font = '900 40px sans-serif'; g.fillText('-', 360, 1094);
      g.font = '800 30px sans-serif'; g.fillStyle = '#cfe0ff'; g.fillText(`${R.mut.emoji} ${R.mut.name}`, 360, 1170);
      g.font = '700 26px sans-serif'; g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillText('Play FLOPPY FC • free on Android', 360, 1232);
    } else {
      const k = Math.min(1, (i - times.length) / 10);
      g.globalAlpha = k;
      outline(g, 'FLOPPY FC', 360, 520, 120, '#ffd83a', '#0a1f4d', 0.18);
      outline(g, 'Can you score this? ⚽', 360, 680, 50, '#ffffff', '#000', 0.18);
      g.font = '800 34px sans-serif'; g.fillStyle = '#cfe0ff'; g.fillText('Free on Android', 360, 790);
      g.globalAlpha = 1;
    }
  };
  try {
    lastClip = await encodeClip(comp, total, drawFrame, (p) => { const s = `${Math.round(p * 100)}%`; $('clipPct').textContent = s; $('clipFill').style.width = s; });
    const v = $('clipVideo'); if (v.src) URL.revokeObjectURL(v.src);
    v.src = URL.createObjectURL(lastClip.blob); v.play().catch(() => {});
    show('clipMaking', false); show('clipReady');
  } catch (e) {
    console.warn(e);
    $('clipPct').textContent = 'Sorry, this phone could not make the video.';
    setTimeout(() => $('closeClipBtn').click(), 1800);
  }
}
$('shareBtn').addEventListener('click', async () => { if (lastClip) toast(await deliverClip(lastClip, 'share') === 'downloaded' ? 'Downloaded' : ''); });
$('saveBtn').addEventListener('click', async () => { if (lastClip) { const r = await deliverClip(lastClip, 'save'); if (r !== 'android') toast('Downloaded'); } });
$('closeClipBtn').addEventListener('click', () => {
  show('clipModal', false);
  const v = $('clipVideo'); v.pause();
  last = performance.now();
  if (clipFrom === 'replay') endReplay(); else mode = 'win';
});
function toast(msg) { if (!msg) return; const el = $('toast'); el.textContent = msg; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 1800); }
window.__toast = toast; // called by the Android app after sharing/saving

// ---------------------------------------------------------------- boot
newRound(MUTATORS[0], true);
document.body.classList.add('ready');
requestAnimationFrame(frame);
window.__game = { THREE, scene, createActor, get actors() { return actors; }, get mode() { return mode; }, get match() { return match; }, get score() { return score; }, get replay() { return replay; }, startMatch, tick, render: () => renderer.render(scene, camera), makeClip, endReplay, camera };
