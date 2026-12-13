// Golden-hour Bengaluru street: sky, light, road, footpaths and recycled city blocks.
import * as THREE from 'three';
import { Builder, MAT, rbox } from './models.js';
import * as TX from './textures.js';
import { asphaltComposite, photoTexture } from './assets.js';

export const LANES = [-3.5, 0, 3.5];
export const CHUNK = 48;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const SUN_DIR = new THREE.Vector3(-0.5, 0.42, -0.76).normalize();

export function createEnvironment(renderer) {
  const scene = new THREE.Scene();
  const skyU = {
    top: { value: new THREE.Color(0x3d78c4) }, horizon: { value: new THREE.Color(0xffc796) }, ground: { value: new THREE.Color(0xc9a184) },
    sunDir: { value: SUN_DIR }, sunCol: { value: new THREE.Color(0xfff0c8) },
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: `uniform vec3 top, horizon, ground, sunCol; uniform vec3 sunDir; varying vec3 vD;
      void main(){ vec3 d = normalize(vD); float h = d.y;
        vec3 c = h > 0.0 ? mix(horizon, top, pow(clamp(h * 1.25, 0.0, 1.0), 0.6)) : mix(horizon, ground, clamp(-h * 4.0, 0.0, 1.0));
        float s = max(dot(d, sunDir), 0.0);
        c += sunCol * (pow(s, 900.0) * 6.0 + pow(s, 14.0) * 0.45 + pow(s, 3.0) * 0.12);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), skyMat);
  sky.frustumCulled = false;
  scene.add(sky);
  // reflections for car paint and glass come from the same sky
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat));
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.85;
  scene.fog = new THREE.Fog(0xe8bf9c, 70, 250);

  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x7a6248, 0.85));
  const sun = new THREE.DirectionalLight(0xffd6a6, 2.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 40, bottom: -40, near: 1, far: 220 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const follow = (x, z) => { sun.target.position.set(x * 0.5, 0, z - 22); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 110); sky.position.set(0, 0, z); };
  return { scene, sun, follow };
}

// ---------------------------------------------------------------- endless ground: road, footpaths, kerbs (one mesh each, re-snapped)
const ROAD_TILE = 24;
export function createGround(scene) {
  const LEN = 480;
  const roadTex = asphaltComposite((g, W, H) => {
    const X = (m) => ((m + TX.ROAD_W / 2) / TX.ROAD_W) * W, Y = (m) => (m / ROAD_TILE) * H;
    // worn white dashed lane lines and yellow edge lines (thermoplastic paint, a bit faded)
    g.fillStyle = 'rgba(236,236,226,0.86)';
    for (const dx of [-1.75, 1.75]) for (let z = 0; z < ROAD_TILE; z += 6) g.fillRect(X(dx) - 6, Y(z + 0.5), 12, Y(3));
    g.fillStyle = 'rgba(232,186,40,0.9)';
    for (const ex of [-5.25, 5.25]) g.fillRect(X(ex) - 8, 0, 16, H);
    // tyre-worn patches and tar seams
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(20,20,22,${0.06 + Math.random() * 0.1})`; g.beginPath(); g.ellipse(Math.random() * W, Math.random() * H, 30 + Math.random() * 90, 50 + Math.random() * 160, 0, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(15,15,15,0.45)'; g.lineWidth = 3; for (let i = 0; i < 3; i++) { g.beginPath(); let x = Math.random() * W, y = 0; g.moveTo(x, y); while (y < H) { x += (Math.random() - 0.5) * 30; y += 30; g.lineTo(x, y); } g.stroke(); }
  });
  roadTex.repeat.set(1, LEN / ROAD_TILE);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(TX.ROAD_W, LEN), new THREE.MeshStandardMaterial({ map: roadTex, normalMap: TX.asphaltNormal(), normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.9 }));
  road.material.normalMap.repeat.set(4, LEN / 3);
  road.rotation.x = -Math.PI / 2; road.receiveShadow = true;
  scene.add(road);
  const pav = photoTexture('concrete_pavement'); pav.repeat.set(2.2, LEN / 2);
  const paverMat = new THREE.MeshStandardMaterial({ map: pav, roughness: 0.95 });
  const kerbTex = TX.kerb(); kerbTex.repeat.set(1, LEN);
  const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.85 });
  const parts = [road];
  const backTex = photoTexture('concrete_wall'); backTex.repeat.set(10, LEN / 4);
  for (const s of [-1, 1]) {
    const fp = new THREE.Mesh(new THREE.PlaneGeometry(4.6, LEN), paverMat); fp.rotation.x = -Math.PI / 2; fp.position.set(s * 8.05, 0.2, 0); fp.receiveShadow = true; scene.add(fp); parts.push(fp);
    const kerbMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, LEN), kerbMat); kerbMesh.position.set(s * 5.62, 0.1, 0); kerbMesh.receiveShadow = true; scene.add(kerbMesh); parts.push(kerbMesh);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(40, LEN), new THREE.MeshStandardMaterial({ map: backTex, color: 0x9a9286, roughness: 1 })); back.rotation.x = -Math.PI / 2; back.position.set(s * 30, 0.19, 0); back.receiveShadow = true; scene.add(back); parts.push(back);
  }
  for (const p of parts) if (p.geometry.type === 'BoxGeometry') {
    const uv = p.geometry.attributes.uv, pos = p.geometry.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getZ(i) + LEN / 2) / LEN, pos.getY(i) > 0 ? 1 : 0);
    uv.needsUpdate = true;
  }
  return { follow(z) { const snap = Math.round(z / ROAD_TILE) * ROAD_TILE - LEN / 2 + 40; for (const p of parts) p.position.z = snap; } };
}

// ---------------------------------------------------------------- city blocks
// real Indian house paints: muted, sun-faded
const PAINTS = [0xefe6d2, 0xe9d7a8, 0xd9c6a0, 0xcfd8c4, 0xbfd3dc, 0xe8c4b0, 0xd7d2c8, 0xc9b8a0, 0xe5dcc5, 0xb9c7b5, 0xd9a98e, 0xf0e2bc];
export function initWorldMaterials() {
  ['plaster_wall', 'painted_plaster_wall', 'bare_concrete_wall', 'brick_wall'].forEach((id, i) => { MAT['wall' + i] = new THREE.MeshStandardMaterial({ map: photoTexture(id), vertexColors: true, roughness: 0.92 }); });
  MAT.shutter = new THREE.MeshStandardMaterial({ map: photoTexture('metal_security_door'), vertexColors: true, roughness: 0.6, metalness: 0.4 });
  MAT.office = new THREE.MeshStandardMaterial({ map: photoTexture('glass_facade_a'), vertexColors: true, roughness: 0.25, metalness: 0.5 });
  MAT.sign = new THREE.MeshStandardMaterial({ map: TX.signAtlas(), roughness: 0.55, emissive: 0xffffff, emissiveIntensity: 0.08 });
  MAT.sign.emissiveMap = MAT.sign.map;
  MAT.interior = new THREE.MeshBasicMaterial({ map: TX.interiorAtlas(), vertexColors: true });
  MAT.leafcard = new THREE.MeshStandardMaterial({ map: TX.leafCard(), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 });
  MAT.leaf = MAT.leafcard;
}

function plane(w, h, uv0 = null) {
  const g = new THREE.PlaneGeometry(w, h);
  if (uv0) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv0[0] + uv.getX(i) * (uv0[2] - uv0[0]), uv0[1] + uv.getY(i) * (uv0[3] - uv0[1])); }
  return g;
}

/** A window with frame, glass, sunshade and (often) an iron grill. Local x runs along the facade. */
function windowUnit(b, at, out, along, y, w, h, opts) {
  const P = (u, yy, o) => V(at.x + out.x * o + along.x * u, yy, at.z + out.z * o + along.z * u);
  const rotY = Math.atan2(out.x, out.z);
  b.add(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.1), 'matte', 0xd8d4cc, { pos: P(0, y, 0.03), rot: [0, rotY, 0] });
  b.add(new THREE.BoxGeometry(w, h, 0.04), 'glass', opts.tint, { pos: P(0, y, 0.07), rot: [0, rotY, 0] });
  b.add(new THREE.BoxGeometry(0.05, h, 0.06), 'matte', 0xcfcac0, { pos: P(0, y, 0.09), rot: [0, rotY, 0] });
  if (opts.grill) for (let k = 1; k < 6; k++) b.add(new THREE.BoxGeometry(0.025, h, 0.025), 'matte', 0x2b2b2b, { pos: P(-w / 2 + (w * k) / 6, y, 0.14), rot: [0, rotY, 0] });
  b.add(new THREE.BoxGeometry(w + 0.6, 0.07, 0.5), 'matte', 0xd4d0c7, { pos: P(0, y + h / 2 + 0.22, 0.25), rot: [0, rotY, 0] }); // chajja
  if (opts.ac) { b.add(new THREE.BoxGeometry(0.8, 0.55, 0.32), 'matte', 0xe8e8e4, { pos: P(w / 2 + 0.25, y - h / 2 - 0.45, 0.2), rot: [0, rotY, 0] }); }
}
function balcony(b, at, out, along, y, w, col) {
  const P = (u, yy, o) => V(at.x + out.x * o + along.x * u, yy, at.z + out.z * o + along.z * u);
  const rotY = Math.atan2(out.x, out.z);
  b.add(new THREE.BoxGeometry(w, 2.3, 0.05), 'glass', 0x26313a, { pos: P(0, y + 1.15, 0.02), rot: [0, rotY, 0] });
  b.add(new THREE.BoxGeometry(w + 0.3, 0.14, 1.1), 'matte', 0xd9d5cc, { pos: P(0, y + 0.05, 0.55), rot: [0, rotY, 0] });
  b.add(new THREE.BoxGeometry(w + 0.3, 0.06, 0.06), 'chrome', 0x9aa0a6, { pos: P(0, y + 1.05, 1.08), rot: [0, rotY, 0] });
  for (let k = 0; k <= 8; k++) b.add(new THREE.BoxGeometry(0.03, 0.95, 0.03), 'chrome', 0x9aa0a6, { pos: P(-w / 2 - 0.1 + ((w + 0.2) * k) / 8, y + 0.6, 1.08), rot: [0, rotY, 0] });
  if (Math.random() < 0.5) b.add(new THREE.CylinderGeometry(0.16, 0.12, 0.3, 10), 'matte', 0x8a4b2a, { pos: P(-w / 2 + 0.3, y + 0.28, 0.85) });
  b.add(new THREE.BoxGeometry(w + 0.6, 0.07, 1.2), 'matte', 0xd4d0c7, { pos: P(0, y + 2.55, 0.55), rot: [0, rotY, 0] });
}

function building(b, s, z0, w) {
  const office = Math.random() < 0.12;
  const floors = office ? 4 + ((Math.random() * 3) | 0) : 1 + ((Math.random() * 4) | 0);
  const gH = 3.3, fH = 3.0;
  const h = gH + (floors - 1) * fH + 0.2;
  const d = rnd(9, 13);
  const xf = s * (10.4 + rnd(0, 1.0));
  const zc = z0 - w / 2;
  const col = office ? 0xdfe6ea : pick(PAINTS);
  const wallMat = office ? 'office' : 'wall' + (Math.random() < 0.12 ? 3 : (Math.random() * 3) | 0);
  const out = V(-s, 0, 0), along = V(0, 0, s < 0 ? -1 : 1);
  b.add(new THREE.BoxGeometry(d, h, w), wallMat, col, { pos: V(xf + s * d / 2, h / 2, zc), worldUV: office ? 6 : 2.5 });
  // upper floors: windows / balconies
  if (!office && floors > 1) {
    const bays = Math.max(1, Math.round(w / 3));
    const bw = w / bays;
    const tint = pick([0x1b2530, 0x22313d, 0x203026, 0x2c2c30]);
    for (let f = 1; f < floors; f++) {
      const y = gH + (f - 1) * fH;
      for (let k = 0; k < bays; k++) {
        const u = -w / 2 + bw * (k + 0.5);
        const at = V(xf, 0, zc + along.z * u);
        if (Math.random() < 0.28 && bw >= 2.9) balcony(b, at, out, along, y, bw - 0.9, col);
        else windowUnit(b, at, out, along, y + 1.45, Math.min(1.6, bw - 0.9), 1.3, { tint, grill: Math.random() < 0.55, ac: Math.random() < 0.15 });
      }
      b.add(new THREE.BoxGeometry(0.16, 0.22, w), 'matte', new THREE.Color(col).multiplyScalar(0.85).getHex(), { pos: V(xf - s * 0.06, y - 0.05, zc) }); // floor band
    }
  }
  // ground floor: shops with shutters / open interiors and flex signboards
  const n = Math.max(1, Math.round(w / 4));
  for (let i = 0; i < n; i++) {
    const sw = w / n, zz = z0 - sw * (i + 0.5);
    const open = Math.random() < 0.6;
    const k = (Math.random() * 4) | 0;
    if (open) b.add(plane(sw - 0.3, 2.6, [k / 4, 0, (k + 1) / 4, 1]), 'interior', 0xffffff, { pos: V(xf - s * 0.02, 1.3 + 0.0, zz), rot: [0, s < 0 ? Math.PI / 2 : -Math.PI / 2, 0] });
    else b.add(new THREE.BoxGeometry(0.06, 2.6, sw - 0.3), 'shutter', pick([0xcfd3d6, 0x9fb7c9, 0xb9c6a6, 0xd7c08a]), { pos: V(xf - s * 0.03, 1.3, zz), worldUV: 2.6 });
    const si = (Math.random() * 16) | 0, ax = si % 4, ay = (si / 4) | 0;
    b.add(new THREE.BoxGeometry(0.12, 0.85, sw - 0.15), 'matte', 0x2a2a2a, { pos: V(xf - s * 0.08, 2.95, zz) });
    b.add(plane(sw - 0.2, 0.8, [ax / 4, 1 - (ay + 1) / 4, (ax + 1) / 4, 1 - ay / 4]), 'sign', 0xffffff, { pos: V(xf - s * 0.15, 2.95, zz), rot: [0, s < 0 ? Math.PI / 2 : -Math.PI / 2, 0] });
    if (Math.random() < 0.35) b.add(new THREE.BoxGeometry(1.4, 0.05, sw - 0.4), 'cloth', pick([0x2f5fa8, 0x8a2b2b, 0x3c6b3a, 0x7a6a55]), { pos: V(xf - s * 0.75, 2.4, zz), rot: [0, 0, s * 0.3] });
  }
  b.add(new THREE.BoxGeometry(0.4, 0.25, w), 'matte', 0xcfcac0, { pos: V(xf - s * 0.15, gH + 0.0, zc) });
  // parapet + rooftop water tanks
  b.add(new THREE.BoxGeometry(0.22, 0.9, w), wallMat, col, { pos: V(xf + s * 0.1, h + 0.45, zc), worldUV: 2.5 });
  const tanks = 1 + (Math.random() < 0.5);
  for (let t = 0; t < tanks; t++) {
    const tz = zc + rnd(-w / 3, w / 3), tx = xf + s * rnd(2, d - 2);
    b.add(new THREE.CylinderGeometry(0.62, 0.66, 1.25, 16), 'matte', 0x1b1c1e, { pos: V(tx, h + 0.75, tz) });
    b.add(new THREE.CylinderGeometry(0.3, 0.62, 0.22, 16), 'matte', 0x1b1c1e, { pos: V(tx, h + 1.48, tz) });
    b.add(new THREE.BoxGeometry(1.1, 0.12, 1.1), 'matte', 0x9a958c, { pos: V(tx, h + 0.06, tz) });
  }
  return h;
}

function tree(b, x, z) {
  const th = rnd(3.4, 4.6);
  b.add(new THREE.CylinderGeometry(0.15, 0.24, th + 0.6, 9), 'matte', 0x5d5046, { pos: V(x, (th + 0.6) / 2 + 0.2, z) });
  for (let i = 0; i < 4; i++) { const a = rnd(0, Math.PI * 2); b.add(new THREE.CylinderGeometry(0.05, 0.09, 1.8, 6), 'matte', 0x5d5046, { pos: V(x + Math.cos(a) * 0.5, th + 0.3, z + Math.sin(a) * 0.5), rot: [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6] }); }
  const cx = x, cy = th + rnd(1.4, 2.0), cz = z, R = rnd(2.0, 2.8);
  for (let i = 0; i < 16; i++) {
    const a = rnd(0, Math.PI * 2), e = rnd(-0.5, 0.9), r = R * rnd(0.25, 0.75);
    const size = rnd(2.0, 2.8);
    const tint = new THREE.Color(0xffffff).multiplyScalar(rnd(0.75, 1.05)).getHex();
    b.add(new THREE.PlaneGeometry(size, size), 'leafcard', tint, { pos: V(cx + Math.cos(a) * r, cy + e * R * 0.45, cz + Math.sin(a) * r), rot: [rnd(-1.2, 1.2), rnd(0, Math.PI), rnd(-0.6, 0.6)] });
  }
}

function catenary(b, a, c, sag, r = 0.014, colour = 0x1a1a1a) {
  const pts = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; const p = a.clone().lerp(c, t); p.y -= sag * 4 * t * (1 - t); pts.push(p); }
  b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, r, 4, false), 'matte', colour);
}

function pole(b, x, z, s) {
  b.add(new THREE.CylinderGeometry(0.09, 0.15, 8.6, 6), 'matte', 0x9e9a92, { pos: V(x, 4.5, z) });
  b.add(new THREE.BoxGeometry(1.5, 0.1, 0.1), 'matte', 0x8a867e, { pos: V(x, 8.2, z) });
  for (const o of [-0.65, 0, 0.65]) b.add(new THREE.CylinderGeometry(0.04, 0.05, 0.14, 6), 'matte', 0xe9e9e9, { pos: V(x + o, 8.32, z) });
  if (Math.random() < 0.35) b.add(rbox(0.7, 0.9, 0.55, 0.05), 'matte', 0x8f9290, { pos: V(x - s * 0.3, 5.6, z) }); // transformer box
  // street light arm reaching over the road
  b.add(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 6), 'matte', 0x8a867e, { pos: V(x - s * 1.0, 7.6, z), rot: [0, 0, s * 1.2] });
  b.add(rbox(0.55, 0.14, 0.26, 0.05), 'matte', 0x55585c, { pos: V(x - s * 2.0, 7.95, z) });
}

/** One 48 m block of city. Built once at load and recycled. */
export function buildChunk(variant) {
  const b = new Builder();
  const metro = variant % 5 === 3;
  for (const s of [-1, 1]) {
    let z = 0;
    while (z > -CHUNK + 2) {
      const w = pick([6, 6, 9, 9, 12]);
      if (z - w < -CHUNK) break;
      building(b, s, z, w);
      z -= w + (Math.random() < 0.3 ? rnd(0.4, 1.2) : 0.05);
    }
    for (let tz = -rnd(3, 8); tz > -CHUNK + 2; tz -= rnd(10, 17)) if (Math.random() < 0.8) tree(b, s * 8.6, tz);
    for (const pz of [0, -16, -32]) pole(b, s * 6.2, pz, s);
    for (const [pa, pb] of [[0, -16], [-16, -32], [-32, -48]]) for (const o of [-0.65, 0, 0.65]) catenary(b, V(s * 6.2 + o, 8.3, pa), V(s * 6.2 + o, 8.3, pb), rnd(0.35, 0.7));
    // bundled cable loops hanging from the poles
    for (const pz of [0, -16, -32]) if (Math.random() < 0.6) catenary(b, V(s * 6.2, 6.4, pz), V(s * 6.2, 6.0, pz - 3), 1.2, 0.03, 0x111111);
  }
  // cables across the road
  for (const pz of [0, -32]) if (Math.random() < 0.7) for (let i = 0; i < 2 + (Math.random() * 3 | 0); i++) catenary(b, V(-6.2, rnd(6.8, 8.2), pz), V(6.2, rnd(6.8, 8.2), pz - rnd(-2, 2)), rnd(0.8, 1.6), 0.012);
  if (metro) {
    // Namma-Metro-style viaduct crossing overhead
    const z = -24;
    for (const s of [-1, 1]) { b.add(rbox(1.6, 9.2, 1.6, 0.2), 'matte', 0xc8c3ba, { pos: V(s * 9.2, 4.8, z) }); b.add(rbox(3.2, 0.9, 3.0, 0.2), 'matte', 0xc8c3ba, { pos: V(s * 9.2, 9.6, z) }); }
    b.add(new THREE.BoxGeometry(60, 1.4, 8.5), 'matte', 0xd8d3ca, { pos: V(0, 10.6, z) });
    b.add(new THREE.BoxGeometry(60, 0.35, 8.6), 'matte', 0x6a3d9a, { pos: V(0, 10.1, z) });
    b.add(new THREE.BoxGeometry(60, 0.9, 0.2), 'matte', 0xd8d3ca, { pos: V(0, 11.7, z - 4.2) });
    b.add(new THREE.BoxGeometry(60, 0.9, 0.2), 'matte', 0xd8d3ca, { pos: V(0, 11.7, z + 4.2) });
  }
  const g = b.build({ cast: true, receive: true });
  g.children.forEach((m) => { if (m.material === MAT.leaf) m.castShadow = true; });
  return g;
}

export class City {
  constructor(scene, count = 11) {
    this.scene = scene;
    this.free = [];
    for (let i = 0; i < count; i++) { const c = buildChunk(i); c.visible = false; scene.add(c); this.free.push(c); }
    this.active = []; // { group, z }
    this.nextZ = 40;
  }
  update(playerZ) {
    while (this.nextZ > playerZ - 270 && this.free.length) {
      const i = (Math.random() * this.free.length) | 0;
      const g = this.free.splice(i, 1)[0];
      g.position.z = this.nextZ; g.visible = true;
      this.active.push({ g, z: this.nextZ });
      this.nextZ -= CHUNK;
    }
    while (this.active.length && this.active[0].z - CHUNK > playerZ + 30) {
      const c = this.active.shift(); c.g.visible = false; this.free.push(c.g);
    }
  }
  reset() { for (const c of this.active) { c.g.visible = false; this.free.push(c.g); } this.active = []; this.nextZ = 40; }
}
