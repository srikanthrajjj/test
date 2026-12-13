// Loads the real 3D assets (see CREDITS.md) and prepares them for the game.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const load = (url) => new Promise((res, rej) => loader.load(url, res, undefined, rej));
const imgLoader = new THREE.ImageLoader();
const loadImg = (url) => new Promise((res, rej) => imgLoader.load(url, res, undefined, rej));

export const TRAFFIC = [
  { id: 'comet', weight: 3 }, { id: 'kite', weight: 3 }, { id: 'mula_van', weight: 2 }, { id: 'harmony', weight: 2 },
  { id: 'taxi_corolla', weight: 2 }, { id: 'savanna', weight: 2 }, { id: 'tuk-tuk', weight: 4, flip: true }, { id: 'brt_bus', weight: 1.4 },
];
export const A = { protos: {}, images: {} };

function prep(scene, { flip = false, shadow = true } = {}) {
  const root = new THREE.Group();
  if (flip) scene.rotation.y = Math.PI;
  root.add(scene);
  scene.traverse((o) => { if (o.isMesh) { o.castShadow = shadow; o.receiveShadow = false; } });
  root.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(root);
  const size = bb.getSize(new THREE.Vector3());
  return { group: root, halfW: size.x / 2, halfL: size.z / 2, height: size.y, minZ: bb.min.z, maxZ: bb.max.z };
}

export async function loadAll(onProgress = () => {}) {
  const models = [...TRAFFIC.map((t) => t.id), 'concrete-barrier', 'construction-barrier', 'motorcycle', 'rider', 'ride_pose'];
  const tex = ['asphalt_road', 'concrete_pavement', 'plaster_wall', 'painted_plaster_wall', 'bare_concrete_wall', 'brick_wall', 'metal_security_door', 'glass_facade_a', 'concrete_wall'];
  let done = 0; const total = models.length + tex.length;
  const tick = () => onProgress(++done / total);
  await Promise.all([
    ...models.map(async (id) => { A[id] = await load(`assets/${id}.glb`); tick(); }),
    ...tex.map(async (id) => { A.images[id] = await loadImg(`assets/tex/${id}.jpg`); tick(); }),
  ]);
  for (const t of TRAFFIC) A.protos[t.id] = { ...prep(A[t.id].scene, { flip: t.flip }), id: t.id, weight: t.weight };
  // auto rickshaw in Bengaluru colours: green body, yellow hood
  A.protos['tuk-tuk'].group.traverse((o) => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => recolour(m, autoRule)); });
  A.protos.concrete = { ...prep(A['concrete-barrier'].scene), id: 'concrete' };
  A.protos.works = { ...prep(A['construction-barrier'].scene), id: 'works' };
  return A;
}

/** The player's bike with a helmeted rider sitting on it. */
export function buildPlayerRig() {
  const rig = new THREE.Group();
  const lean = new THREE.Group(); rig.add(lean);
  const bike = A.motorcycle.scene; bike.rotation.y = Math.PI; // the model faces +z
  bike.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => recolour(m, bikeRule));
  });
  lean.add(bike);
  const wheels = [];
  bike.traverse((o) => { if (/wheel/i.test(o.name) && !o.isMesh) wheels.push(o); });
  if (!wheels.length) bike.traverse((o) => { if (/wheel/i.test(o.name)) wheels.push(o); });

  const rider = A.rider.scene;
  rider.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  const mixer = new THREE.AnimationMixer(rider);
  const clip = A.ride_pose.animations[0];
  mixer.clipAction(clip).play(); mixer.update(0.4);
  rider.rotation.y = Math.PI; // the avatar faces +z
  rig.add(rider);
  const bones = {};
  rider.traverse((o) => { if (o.isBone) bones[o.name.replace('Bip01_', '')] = o; });
  const pelvis = bones.Pelvis, head = bones.Head;
  const pp = new THREE.Vector3();
  const seat = (y, z) => {
    rider.position.set(0, 0, 0); rider.updateMatrixWorld(true);
    pelvis.getWorldPosition(pp); rig.worldToLocal(pp);
    rider.position.set(-pp.x, y - pp.y, z - pp.z); rider.updateMatrixWorld(true);
  };
  seat(0.93, 0.18);
  // two-bone IK: put both hands on the handlebar grips, elbows out
  const wp = (o) => o.getWorldPosition(new THREE.Vector3());
  const aim = (bone, from, to) => {
    const B = wp(bone);
    const qw = new THREE.Quaternion().setFromUnitVectors(from.clone().sub(B).normalize(), to.clone().sub(B).normalize());
    const bq = bone.getWorldQuaternion(new THREE.Quaternion()), pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(pq.invert().multiply(qw.multiply(bq))); bone.updateMatrixWorld(true);
  };
  const arm = (side, target, pole) => {
    const up = bones[side + '_UpperArm'], fo = bones[side + '_Forearm'], ha = bones[side + '_Hand'];
    if (!up || !fo || !ha) return;
    const S = wp(up), E = wp(fo), H = wp(ha), a = S.distanceTo(E), b = E.distanceTo(H);
    const d = Math.min(S.distanceTo(target), a + b - 0.002);
    const n = target.clone().sub(S).normalize();
    const x = (a * a - b * b + d * d) / (2 * d), r = Math.sqrt(Math.max(0, a * a - x * x));
    const p = pole.clone().sub(S); p.sub(n.clone().multiplyScalar(p.dot(n))).normalize();
    aim(up, E, S.clone().addScaledVector(n, x).addScaledVector(p, r));
    aim(fo, wp(ha), S.clone().addScaledVector(n, d));
  };
  for (const [side, sx] of [['L', -1], ['R', 1]]) arm(side, new THREE.Vector3(sx * 0.31, 1.16, -0.08), new THREE.Vector3(sx * 0.6, 1.1, 0.4));
  // helmet (ISI-style full face) around the head
  const hp = new THREE.Vector3(); head.getWorldPosition(hp); lean.worldToLocal(hp);
  const helmet = new THREE.Group(); helmet.position.copy(hp).add(new THREE.Vector3(0, 0.07, 0.0));
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.155, 28, 20), new THREE.MeshStandardMaterial({ color: 0xe4e5e8, roughness: 0.22, metalness: 0.1 }));
  shell.scale.set(1, 1.02, 1.12); shell.castShadow = true; helmet.add(shell);
  const stripe = new THREE.Mesh(new THREE.SphereGeometry(0.157, 28, 8, 0, Math.PI * 2, 0.15, 0.32), new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.25, metalness: 0.3 }));
  stripe.scale.copy(shell.scale); stripe.rotation.x = 0.4; helmet.add(stripe);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 12, -Math.PI * 0.82, Math.PI * 0.64, Math.PI * 0.36, Math.PI * 0.3), new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.04, metalness: 0.9 }));
  visor.scale.set(1.04, 1.02, 1.14); helmet.add(visor);
  const body = new THREE.Group(); lean.add(body); body.add(rider); body.add(helmet);
  const bb = new THREE.Box3().setFromObject(bike);
  return { rig, lean, bike, rider, body, helmet, wheels, mixer, seat, length: bb.max.z - bb.min.z, bones };
}

// ---- recolour the pastel source textures into real paint, chrome and rubber, with a matching metal/rough map
function hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
const tint = (rgb, f) => rgb.map((v) => Math.min(255, v * f));
const done = new WeakSet();
function bikeRule(r, g, b) {
  const [h, s, l] = hsl(r, g, b);
  if (h > 125 && h < 190 && s > 0.18 && l > 0.3) return [tint([92, 14, 20], l / 0.66), 0.28, 0.5]; // paint: deep maroon
  if (l > 0.8 && s < 0.65) return [tint([196, 198, 202], l / 0.93), 0.18, 1]; // chrome
  if (h > 8 && h < 42 && s > 0.22 && l < 0.55 && l > 0.12) return [tint([52, 34, 26], l / 0.36), 0.55, 0]; // leather seat
  if (h > 38 && h < 62 && s > 0.5 && l > 0.45) return [[r, g, b], 0.2, 0.2]; // lamps
  if (h > 195 && h < 250 && s > 0.15) return [tint([58, 62, 70], l / 0.45), 0.35, 0.7]; // steel
  return [[r * 0.8, g * 0.8, b * 0.8], 0.62, 0.15]; // rubber, engine
}
function autoRule(r, g, b) {
  const [h, s, l] = hsl(r, g, b);
  if (h > 125 && h < 190 && s > 0.18 && l > 0.3) return [tint([236, 184, 24], l / 0.66), 0.55, 0.05]; // yellow hood
  if (h > 35 && h < 62 && s > 0.45 && l > 0.45) return [tint([22, 98, 44], l / 0.68), 0.3, 0.3]; // green body
  if (l > 0.78 && s < 0.65) return [tint([40, 40, 42], l / 0.93), 0.85, 0]; // canvas hood
  if (h > 195 && h < 250 && s > 0.15) return [tint([150, 175, 190], l / 0.7), 0.1, 0.2]; // glass
  return [[r * 0.85, g * 0.85, b * 0.85], 0.7, 0.1];
}
function recolour(m, rule) {
  const t = m.map; if (!t || !t.image || done.has(m)) return;
  done.add(m);
  const img = t.image, w = img.width, h = img.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h), p = d.data;
  const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
  const g2 = c2.getContext('2d'); const d2 = g2.createImageData(w, h), q = d2.data;
  for (let i = 0; i < p.length; i += 4) {
    const [rgb, rough, metal] = rule(p[i], p[i + 1], p[i + 2]);
    p[i] = rgb[0]; p[i + 1] = rgb[1]; p[i + 2] = rgb[2];
    q[i] = 255; q[i + 1] = rough * 255; q[i + 2] = metal * 255; q[i + 3] = 255;
  }
  g.putImageData(d, 0, 0); g2.putImageData(d2, 0, 0);
  const nt = new THREE.CanvasTexture(c);
  const ot = new THREE.CanvasTexture(c2);
  for (const k of ['flipY', 'wrapS', 'wrapT', 'channel', 'magFilter', 'minFilter']) { nt[k] = t[k]; ot[k] = t[k]; }
  nt.colorSpace = t.colorSpace; nt.offset.copy(t.offset); nt.repeat.copy(t.repeat); ot.offset.copy(t.offset); ot.repeat.copy(t.repeat);
  m.map = nt; m.roughnessMap = ot; m.metalnessMap = ot; m.roughness = 1; m.metalness = 1; m.color.setHex(0xffffff); m.needsUpdate = true;
}

export function asphaltComposite(markings) {
  // real asphalt photo tiled, with Indian road markings painted on top
  const W = 1024, H = 2048, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = A.images.asphalt_road;
  const tile = W / 3; // ~3.7 m per photo tile across the 11 m road
  for (let y = 0; y < H; y += tile) for (let x = 0; x < W; x += tile) g.drawImage(img, x, y, tile, tile);
  g.fillStyle = 'rgba(40,40,44,0.18)'; g.fillRect(0, 0, W, H);
  markings(g, W, H);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

export function photoTexture(id, repeat = true) {
  const t = new THREE.Texture(A.images[id]); t.needsUpdate = true; t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
