// Every 3D model in Street King is built here in code: Indian traffic, the player's scooter and rider, obstacles.
// Parts are merged per material, so a whole vehicle costs only a few draw calls.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DECAL } from './textures.js';

export const MAT = {};
export function initMaterials({ decal, stripes, breaker, coin }) {
  MAT.paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.32 });
  MAT.matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  MAT.cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  MAT.chrome = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 1 });
  MAT.glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, metalness: 0.92 });
  MAT.light = new THREE.MeshBasicMaterial({ vertexColors: true });
  MAT.decal = new THREE.MeshStandardMaterial({ map: decal, roughness: 0.5 });
  MAT.stripes = new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.7 });
  MAT.breaker = new THREE.MeshStandardMaterial({ map: breaker, roughness: 0.8 });
  MAT.puddle = new THREE.MeshStandardMaterial({ color: 0x3b4a5c, roughness: 0.03, metalness: 0.7 });
  MAT.coinSide = new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.25, metalness: 1 });
  MAT.coinFace = new THREE.MeshStandardMaterial({ map: coin, roughness: 0.3, metalness: 0.65, emissive: 0x4a3000, emissiveIntensity: 0.6 });
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (c) => new THREE.Color(c);

export class Builder {
  constructor() { this.parts = {}; }
  /** colour: hex, or fn(x, y, z) -> hex, evaluated per vertex after placement. */
  add(geo, mat, colour = 0xffffff, { pos = V(), rot = [0, 0, 0], scale = V(1, 1, 1), worldUV = 0 } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.clearGroups();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), scale));
    if (worldUV) { // texture scale in metres, projected by face direction
      const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
      for (let i = 0; i < P.count; i++) {
        const nx = Math.abs(N.getX(i)), ny = Math.abs(N.getY(i)), nz = Math.abs(N.getZ(i));
        const x = P.getX(i) / worldUV, y = P.getY(i) / worldUV, z = P.getZ(i) / worldUV;
        if (ny > nx && ny > nz) U.setXY(i, x, z); else if (nx > nz) U.setXY(i, z, y); else U.setXY(i, x, y);
      }
    }
    const n = g.attributes.position.count, p = g.attributes.position.array, col = new Float32Array(n * 3);
    const fixed = typeof colour === 'function' ? null : C(colour), tmp = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const c = fixed || tmp.set(colour(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]));
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    (this.parts[mat] ||= []).push(g);
    return this;
  }
  build({ cast = true, receive = false } = {}) {
    const group = new THREE.Group();
    for (const [mat, list] of Object.entries(this.parts)) {
      const m = new THREE.Mesh(mergeGeometries(list, false), MAT[mat]);
      m.castShadow = cast && mat !== 'light' && mat !== 'decal'; m.receiveShadow = receive;
      group.add(m);
    }
    return group;
  }
}

// ---------------------------------------------------------------- geometry helpers
/** side profile in (length x, height y); front of vehicle is -x; extruded across the width. */
export function profile(pts, width, { bevel = 0.05, arches = [] } = {}) {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  // bottom edge back to the front, cutting wheel arches (centres given rear to front)
  for (const [cx, cy, r] of arches) { s.lineTo(cx + r, cy); s.absarc(cx, cy, r, 0, Math.PI, false); }
  s.closePath();
  const depth = Math.max(0.01, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 14 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2); // shape x -> world z, extrusion -> world x
  return g;
}
export function quad(a, b, c, d, uv = [0, 0, 1, 1]) {
  const g = new THREE.BufferGeometry();
  const pos = [a, b, c, a, c, d].flatMap((v) => [v.x, v.y, v.z]);
  const [u0, v0, u1, v1] = uv;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1], 2));
  g.computeVertexNormals();
  return g;
}
/** flat rectangle facing +z (rear of a vehicle) or -z, centred at (x, y, z). */
function face(b, mat, colour, x, y, z, w, h, facing = 1, uv) {
  const hw = w / 2, hh = h / 2;
  const q = facing > 0
    ? quad(V(x - hw, y - hh, z), V(x + hw, y - hh, z), V(x + hw, y + hh, z), V(x - hw, y + hh, z), uv)
    : quad(V(x + hw, y - hh, z), V(x - hw, y - hh, z), V(x - hw, y + hh, z), V(x + hw, y + hh, z), uv);
  b.add(q, mat, colour);
}
export function rbox(w, h, d, r = 0.05, seg = 2) { return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)); }
function cyl(rt, rb, h, seg = 16) { return new THREE.CylinderGeometry(rt, rb, h, seg); }
export function capsuleBetween(b, mat, colour, a, c, r) {
  const dir = c.clone().sub(a), len = dir.length();
  const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len), 4, 10);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize());
  const e = new THREE.Euler().setFromQuaternion(q);
  b.add(g, mat, colour, { pos: a.clone().add(c).multiplyScalar(0.5), rot: [e.x, e.y, e.z] });
}
function wheel(b, x, y, z, r, w, rimColour = 0xb9bec6) {
  b.add(cyl(r, r, w, 20), 'matte', 0x141416, { pos: V(x, y, z), rot: [0, 0, Math.PI / 2] });
  b.add(cyl(r * 0.6, r * 0.6, w + 0.01, 12), 'chrome', rimColour, { pos: V(x, y, z), rot: [0, 0, Math.PI / 2] });
  b.add(cyl(r * 0.18, r * 0.18, w + 0.02, 8), 'matte', 0x2a2a2a, { pos: V(x, y, z), rot: [0, 0, Math.PI / 2] });
}
const decal = (name) => DECAL[name];

// ---------------------------------------------------------------- traffic
export function hatchback(colour) {
  const b = new Builder(), W = 1.66;
  const body = profile([[-1.9, 0.32], [-1.96, 0.56], [-1.92, 0.78], [-1.62, 0.9], [-0.74, 1.02], [-0.14, 1.47], [1.22, 1.49], [1.7, 1.3], [1.9, 0.96], [1.93, 0.56], [1.88, 0.32]], W,
    { arches: [[1.2, 0.3, 0.41], [-1.2, 0.3, 0.41]] });
  b.add(body, 'paint', colour);
  b.add(profile([[-0.62, 1.07], [-0.12, 1.41], [1.17, 1.43], [1.58, 1.09]], W + 0.012, { bevel: 0 }), 'glass', 0x161d27);
  b.add(rbox(W + 0.03, 0.36, 0.08, 0.02), 'paint', colour, { pos: V(0, 1.24, 0.52) });
  // windscreen + rear glass
  b.add(quad(V(-0.7, 1.07, -0.7), V(0.7, 1.07, -0.7), V(0.62, 1.43, -0.16), V(-0.62, 1.43, -0.16)), 'glass', 0x161d27);
  b.add(quad(V(0.66, 1.08, 1.6), V(-0.66, 1.08, 1.6), V(-0.6, 1.42, 1.25), V(0.6, 1.42, 1.25)), 'glass', 0x161d27);
  b.add(rbox(W + 0.04, 0.2, 0.18, 0.06), 'matte', 0x222326, { pos: V(0, 0.42, 1.85) });
  b.add(rbox(W + 0.04, 0.2, 0.18, 0.06), 'matte', 0x222326, { pos: V(0, 0.42, -1.87) });
  for (const s of [-1, 1]) {
    face(b, 'light', 0xd8141c, s * 0.63, 0.98, 1.915, 0.28, 0.13, 1);
    face(b, 'light', 0xfff3d2, s * 0.6, 0.76, -1.94, 0.3, 0.12, -1);
    b.add(rbox(0.1, 0.09, 0.16, 0.03), 'paint', colour, { pos: V(s * 0.9, 1.09, -0.62) });
    wheel(b, s * 0.72, 0.3, 1.2, 0.3, 0.21); wheel(b, s * 0.72, 0.3, -1.2, 0.3, 0.21);
  }
  face(b, 'matte', 0x111214, 0, 0.66, -1.955, 0.7, 0.14, -1);
  face(b, 'decal', 0xffffff, 0, 0.6, 1.945, 0.5, 0.125, 1, decal('plate'));
  return { group: b.build(), halfW: 0.86, halfL: 1.96, height: 1.5, kind: 'car' };
}

export function taxi() {
  const b = new Builder(), W = 1.62;
  const tone = (x, y) => (y > 0.97 ? 0xffc81e : 0x15161a);
  b.add(profile([[-2.0, 0.32], [-2.04, 0.56], [-2.0, 0.84], [-0.86, 0.93], [-0.36, 1.41], [0.76, 1.42], [1.16, 0.98], [1.96, 0.95], [2.02, 0.56], [1.98, 0.32]], W,
    { arches: [[1.28, 0.3, 0.4], [-1.28, 0.3, 0.4]] }), 'paint', tone);
  b.add(profile([[-0.74, 0.99], [-0.34, 1.36], [0.72, 1.37], [1.06, 1.0]], W + 0.012, { bevel: 0 }), 'glass', 0x161d27);
  b.add(rbox(W + 0.03, 0.4, 0.07, 0.02), 'paint', 0xffc81e, { pos: V(0, 1.18, 0.2) });
  b.add(quad(V(-0.68, 0.98, -0.84), V(0.68, 0.98, -0.84), V(0.62, 1.37, -0.38), V(-0.62, 1.37, -0.38)), 'glass', 0x161d27);
  b.add(quad(V(0.66, 0.99, 1.13), V(-0.66, 0.99, 1.13), V(-0.6, 1.37, 0.78), V(0.6, 1.37, 0.78)), 'glass', 0x161d27);
  b.add(rbox(0.62, 0.2, 0.3, 0.04), 'matte', 0xffd22e, { pos: V(0, 1.55, 0.1) });
  face(b, 'decal', 0xffffff, 0, 1.55, 0.252, 0.6, 0.16, 1, decal('taxiSign'));
  b.add(rbox(W + 0.06, 0.14, 0.12, 0.04), 'chrome', 0xcfd3d8, { pos: V(0, 0.44, 1.98) });
  b.add(rbox(W + 0.06, 0.14, 0.12, 0.04), 'chrome', 0xcfd3d8, { pos: V(0, 0.44, -2.0) });
  for (const s of [-1, 1]) {
    face(b, 'light', 0xd8141c, s * 0.62, 0.8, 2.0, 0.18, 0.2, 1);
    b.add(cyl(0.11, 0.11, 0.04, 14), 'light', 0xfff3d2, { pos: V(s * 0.58, 0.72, -2.03), rot: [Math.PI / 2, 0, 0] });
    wheel(b, s * 0.7, 0.3, 1.28, 0.29, 0.2); wheel(b, s * 0.7, 0.3, -1.28, 0.29, 0.2);
  }
  face(b, 'decal', 0xffffff, 0, 0.62, 2.025, 0.5, 0.125, 1, decal('plateYellow'));
  return { group: b.build(), halfW: 0.84, halfL: 2.04, height: 1.6, kind: 'taxi' };
}

export function autoRickshaw() {
  const b = new Builder(), W = 1.34;
  const green = 0x1f8f3e, yellow = 0xffcd1c;
  b.add(profile([[-1.32, 0.3], [-1.4, 0.56], [-1.36, 0.92], [-1.16, 1.04], [-0.86, 0.66], [0.58, 0.64], [0.74, 0.94], [1.3, 0.95], [1.35, 0.3]], W,
    { arches: [[0.95, 0.27, 0.33], [-1.05, 0.27, 0.3]] }), 'paint', (x, y, z) => (y > 0.86 && z > 0.6 ? yellow : green));
  b.add(rbox(W + 0.06, 0.1, 2.34, 0.05), 'paint', yellow, { pos: V(0, 1.74, 0.08) });
  b.add(rbox(W + 0.04, 0.06, 2.3, 0.03), 'matte', 0x141414, { pos: V(0, 1.68, 0.08) });
  b.add(rbox(W, 0.8, 0.07, 0.03), 'paint', yellow, { pos: V(0, 1.33, 1.22) });
  face(b, 'glass', 0x161d27, 0, 1.38, 1.262, 0.7, 0.28, 1);
  face(b, 'decal', 0xffffff, 0, 1.62, 1.262, 0.9, 0.17, 1, decal('autoBack'));
  b.add(quad(V(-0.56, 1.02, -1.2), V(0.56, 1.02, -1.2), V(0.54, 1.66, -1.06), V(-0.54, 1.66, -1.06)), 'glass', 0x1a2430);
  for (const s of [-1, 1]) {
    b.add(cyl(0.025, 0.025, 0.72, 6), 'matte', 0x141414, { pos: V(s * 0.6, 1.34, -1.12) });
    b.add(cyl(0.025, 0.025, 0.78, 6), 'matte', 0x141414, { pos: V(s * 0.64, 1.32, 0.18) });
    b.add(rbox(0.04, 0.16, 2.0, 0.02), 'cloth', 0x232323, { pos: V(s * 0.68, 1.62, 0.15) }); // rolled curtains
    face(b, 'light', 0xd8141c, s * 0.5, 0.82, 1.36, 0.13, 0.13, 1);
    wheel(b, s * 0.6, 0.27, 0.95, 0.27, 0.16);
  }
  wheel(b, 0, 0.27, -1.05, 0.25, 0.14);
  b.add(rbox(1.1, 0.14, 0.5, 0.05), 'cloth', 0x1b1b1b, { pos: V(0, 0.86, 0.75) }); // passenger seat
  b.add(rbox(1.1, 0.5, 0.1, 0.04), 'cloth', 0x1b1b1b, { pos: V(0, 1.1, 1.05) });
  b.add(rbox(0.5, 0.12, 0.4, 0.04), 'cloth', 0x1b1b1b, { pos: V(0, 0.88, -0.45) });
  // driver in khaki
  capsuleBetween(b, 'cloth', 0xb59a62, V(0, 0.98, -0.45), V(0, 1.32, -0.5), 0.17);
  b.add(new THREE.SphereGeometry(0.12, 14, 10), 'matte', 0x8d5a3b, { pos: V(0, 1.6, -0.55) });
  b.add(new THREE.SphereGeometry(0.125, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), 'matte', 0x161210, { pos: V(0, 1.62, -0.53) });
  for (const s of [-1, 1]) capsuleBetween(b, 'cloth', 0xb59a62, V(s * 0.2, 1.4, -0.5), V(s * 0.3, 1.12, -0.95), 0.06);
  b.add(cyl(0.02, 0.02, 0.7, 6), 'chrome', 0xc9cdd2, { pos: V(0, 1.12, -0.98), rot: [0, 0, Math.PI / 2] });
  face(b, 'decal', 0xffffff, 0, 0.56, 1.362, 0.36, 0.09, 1, decal('plateYellow'));
  return { group: b.build(), halfW: 0.7, halfL: 1.4, height: 1.8, kind: 'auto' };
}

export function bus() {
  const b = new Builder(), W = 2.5, L = 11;
  b.add(rbox(W, 1.1, L, 0.14, 3), 'paint', 0x1f57c3, { pos: V(0, 0.92, 0) });
  b.add(rbox(W, 1.72, L, 0.18, 3), 'paint', 0xf2f0ea, { pos: V(0, 2.32, 0) });
  b.add(rbox(W + 0.012, 0.88, L - 1.4, 0.03), 'glass', 0x18222e, { pos: V(0, 2.0, 0.2) });
  for (let z = -4.3; z <= 4.9; z += 1.15) b.add(new THREE.BoxGeometry(W + 0.03, 0.9, 0.1), 'paint', 0xf2f0ea, { pos: V(0, 2.0, z) });
  b.add(new THREE.BoxGeometry(W + 0.02, 0.1, L - 0.4), 'paint', 0xff8f1f, { pos: V(0, 1.45, 0) });
  b.add(rbox(1.5, 0.3, 3.2, 0.1), 'matte', 0x7c8590, { pos: V(0, 3.32, 0.5) }); // roof AC pod
  face(b, 'glass', 0x18222e, 0, 2.15, -5.51, 2.2, 1.1, -1);
  face(b, 'glass', 0x18222e, 0, 2.05, 5.51, 1.9, 0.75, 1);
  face(b, 'decal', 0xffffff, 0, 2.72, 5.512, 1.6, 0.2, 1, decal('busBoard'));
  face(b, 'decal', 0xffffff, 0, 2.86, -5.512, 2.0, 0.25, -1, decal('busBoard'));
  b.add(rbox(W + 0.04, 0.28, 0.16, 0.05), 'matte', 0x1b1c1f, { pos: V(0, 0.5, 5.5) });
  for (const s of [-1, 1]) {
    face(b, 'light', 0xd8141c, s * 1.0, 1.0, 5.52, 0.22, 0.3, 1);
    face(b, 'light', 0xffb300, s * 1.0, 1.25, 5.52, 0.22, 0.12, 1);
    face(b, 'light', 0xfff3d2, s * 0.95, 0.85, -5.52, 0.34, 0.14, -1);
    wheel(b, s * 1.08, 0.5, 3.7, 0.5, 0.34); wheel(b, s * 1.08, 0.5, -3.6, 0.5, 0.34);
  }
  face(b, 'decal', 0xffffff, 0, 0.78, 5.53, 0.5, 0.125, 1, decal('plate'));
  return { group: b.build(), halfW: 1.28, halfL: 5.55, height: 3.4, kind: 'bus' };
}

export function truck() {
  const b = new Builder(), W = 2.42;
  b.add(rbox(W, 1.95, 1.8, 0.16, 3), 'paint', 0xff9f1a, { pos: V(0, 1.55, -2.7) });
  b.add(new THREE.BoxGeometry(W + 0.01, 0.12, 1.6), 'paint', 0xd32f2f, { pos: V(0, 1.05, -2.7) });
  b.add(rbox(W - 0.2, 0.75, 0.05, 0.02), 'glass', 0x18222e, { pos: V(0, 2.0, -3.6) });
  b.add(rbox(W + 0.02, 0.6, 1.0, 0.04), 'glass', 0x18222e, { pos: V(0, 2.0, -2.75) });
  b.add(new THREE.BoxGeometry(1.8, 0.5, 6.6), 'matte', 0x1a1a1c, { pos: V(0, 0.62, 0.1) }); // chassis
  b.add(rbox(W + 0.04, 1.45, 5.3, 0.05), 'paint', (x, y) => (y > 1.82 || y < 0.98 ? 0xc62828 : 0x2a8a62), { pos: V(0, 1.38, 0.95) });
  b.add(rbox(W - 0.06, 0.95, 5.2, 0.35, 3), 'cloth', 0x2b4f99, { pos: V(0, 2.42, 0.95), scale: V(1, 1, 1) }); // tarpaulin load
  face(b, 'decal', 0xffffff, 0, 1.4, 3.612, 2.2, 1.5, 1, decal('truckArt'));
  for (const s of [-1, 1]) {
    face(b, 'light', 0xd8141c, s * 1.05, 0.72, 3.62, 0.22, 0.16, 1);
    face(b, 'light', 0xfff3d2, s * 0.95, 1.0, -3.61, 0.3, 0.16, -1);
    b.add(new THREE.BoxGeometry(0.4, 0.45, 0.03), 'matte', 0x111111, { pos: V(s * 1.0, 0.48, 3.4) });
    wheel(b, s * 1.04, 0.52, -2.9, 0.5, 0.32); wheel(b, s * 1.04, 0.52, 1.9, 0.5, 0.36); wheel(b, s * 1.04, 0.52, 2.95, 0.5, 0.36);
  }
  face(b, 'decal', 0xffffff, 0, 0.45, 3.63, 0.5, 0.125, 1, decal('plateYellow'));
  return { group: b.build(), halfW: 1.25, halfL: 3.65, height: 3.0, kind: 'truck' };
}

// ---------------------------------------------------------------- player: scooter + rider
export function scooter(colour = 0xc81e2c, jacket = 0x23355e) {
  const s = new Builder();
  s.add(profile([[-0.8, 0.36], [-0.88, 0.58], [-0.84, 1.0], [-0.64, 1.08], [-0.5, 0.94], [-0.54, 0.44], [-0.44, 0.3]], 0.44, { bevel: 0.06 }), 'paint', colour);
  s.add(rbox(0.38, 0.08, 0.72, 0.03), 'matte', 0x1c1c1f, { pos: V(0, 0.34, -0.1) });
  s.add(profile([[-0.22, 0.3], [-0.26, 0.56], [0.08, 0.74], [0.76, 0.76], [0.94, 0.6], [0.92, 0.42], [0.56, 0.28]], 0.5, { bevel: 0.07 }), 'paint', colour);
  s.add(rbox(0.36, 0.12, 0.8, 0.05), 'cloth', 0x151515, { pos: V(0, 0.84, 0.38) });
  s.add(rbox(0.16, 0.05, 0.34, 0.02), 'chrome', 0xc9cdd2, { pos: V(0, 0.81, 0.86) }); // grab rail
  face(s, 'light', 0xe01822, 0, 0.62, 0.975, 0.2, 0.07, 1);
  face(s, 'decal', 0xffffff, 0, 0.47, 0.965, 0.26, 0.065, 1, DECAL.plateScooter);
  s.add(rbox(0.14, 0.2, 0.3, 0.05), 'paint', colour, { pos: V(0, 0.4, -0.7) }); // front mudguard
  s.add(cyl(0.022, 0.022, 0.72, 8), 'chrome', 0xc9cdd2, { pos: V(0, 1.1, -0.6), rot: [0, 0, Math.PI / 2] });
  s.add(rbox(0.26, 0.14, 0.18, 0.05), 'paint', colour, { pos: V(0, 1.12, -0.66) }); // handlebar cowl
  face(s, 'light', 0xfff6d8, 0, 1.12, -0.755, 0.14, 0.08, -1);
  for (const k of [-1, 1]) {
    s.add(cyl(0.03, 0.03, 0.12, 8), 'matte', 0x111111, { pos: V(k * 0.33, 1.1, -0.6), rot: [0, 0, Math.PI / 2] });
    capsuleBetween(s, 'chrome', 0xc9cdd2, V(k * 0.18, 1.14, -0.6), V(k * 0.26, 1.36, -0.62), 0.008);
    s.add(new THREE.SphereGeometry(0.05, 10, 8), 'matte', 0x111111, { pos: V(k * 0.27, 1.38, -0.62), scale: V(1.2, 0.8, 0.4) });
  }
  wheel(s, 0, 0.26, -0.68, 0.26, 0.1, 0x9aa0a8);
  wheel(s, 0, 0.26, 0.62, 0.26, 0.11, 0x9aa0a8);
  const scooterGroup = s.build();

  const r = new Builder();
  const jeans = 0x2c3e66, skin = 0xb57a52;
  for (const k of [-1, 1]) {
    capsuleBetween(r, 'cloth', jeans, V(k * 0.13, 0.94, 0.34), V(k * 0.17, 0.97, -0.1), 0.085);
    capsuleBetween(r, 'cloth', jeans, V(k * 0.17, 0.97, -0.1), V(k * 0.16, 0.48, -0.18), 0.07);
    r.add(rbox(0.11, 0.09, 0.24, 0.035), 'matte', 0xe9e9e6, { pos: V(k * 0.16, 0.42, -0.24) });
    capsuleBetween(r, 'cloth', jacket, V(k * 0.19, 1.43, 0.3), V(k * 0.27, 1.2, 0.0), 0.065);
    capsuleBetween(r, 'cloth', jacket, V(k * 0.27, 1.2, 0.0), V(k * 0.31, 1.12, -0.52), 0.055);
    r.add(new THREE.SphereGeometry(0.055, 10, 8), 'matte', 0x1a1a1a, { pos: V(k * 0.31, 1.11, -0.57) });
  }
  capsuleBetween(r, 'cloth', jacket, V(0, 1.0, 0.36), V(0, 1.42, 0.26), 0.19);
  r.add(rbox(0.32, 0.4, 0.16, 0.06), 'cloth', 0x2b2b2e, { pos: V(0, 1.27, 0.53), rot: [-0.18, 0, 0] }); // backpack
  r.add(rbox(0.26, 0.08, 0.17, 0.03), 'cloth', 0xff8f1f, { pos: V(0, 1.38, 0.535), rot: [-0.18, 0, 0] });
  r.add(cyl(0.06, 0.07, 0.12, 10), 'matte', skin, { pos: V(0, 1.56, 0.25) });
  r.add(new THREE.SphereGeometry(0.165, 20, 14), 'paint', 0xf4f4f2, { pos: V(0, 1.7, 0.24), scale: V(1, 1, 1.12) });
  r.add(new THREE.SphereGeometry(0.168, 20, 8, 0, Math.PI * 2, 0, 0.5), 'paint', colour, { pos: V(0, 1.7, 0.24), scale: V(1, 1, 1.12), rot: [0.35, 0, 0] });
  r.add(new THREE.SphereGeometry(0.15, 16, 10, -Math.PI * 0.85, Math.PI * 0.7, Math.PI * 0.32, Math.PI * 0.32), 'glass', 0x10161e, { pos: V(0, 1.7, 0.2), scale: V(1.12, 1, 1.22) });
  const riderGroup = r.build();
  return { scooter: scooterGroup, rider: riderGroup };
}

// ---------------------------------------------------------------- obstacles
export function barricade() {
  const b = new Builder();
  for (const s of [-1, 1]) {
    b.add(new THREE.BoxGeometry(0.07, 1.1, 0.07), 'matte', 0x2a2a2a, { pos: V(s * 1.15, 0.55, 0.18), rot: [0.18, 0, 0] });
    b.add(new THREE.BoxGeometry(0.07, 1.1, 0.07), 'matte', 0x2a2a2a, { pos: V(s * 1.15, 0.55, -0.18), rot: [-0.18, 0, 0] });
    // traffic cones
    b.add(new THREE.ConeGeometry(0.17, 0.62, 14), 'matte', (x, y) => (y > 0.34 && y < 0.44 ? 0xffffff : 0xff6a13), { pos: V(s * 1.75, 0.31, 0.3) });
    b.add(new THREE.BoxGeometry(0.4, 0.04, 0.4), 'matte', 0x222222, { pos: V(s * 1.75, 0.02, 0.3) });
  }
  const board = (y, h) => { const g = new THREE.BoxGeometry(2.5, h, 0.05); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 5); return g; };
  b.add(board(0.95, 0.3), 'stripes', 0xffffff, { pos: V(0, 0.95, 0) });
  b.add(board(0.5, 0.22), 'stripes', 0xffffff, { pos: V(0, 0.5, 0) });
  b.add(new THREE.BoxGeometry(0.05, 0.6, 0.05), 'matte', 0x2a2a2a, { pos: V(0, 1.35, 0) });
  face(b, 'decal', 0xffffff, 0, 1.55, 0.04, 0.62, 0.62, 1, DECAL.signWork);
  return { group: b.build(), halfW: 1.3, halfL: 0.35, height: 1.2, kind: 'barricade' };
}

export function cow() {
  const b = new Builder(), cream = 0xeee7da, grey = 0xc9c1b4;
  b.add(rbox(0.56, 0.62, 1.45, 0.22, 3), 'matte', cream, { pos: V(0, 1.0, 0) });
  b.add(new THREE.SphereGeometry(0.22, 14, 10), 'matte', cream, { pos: V(0, 1.33, -0.42), scale: V(1, 0.9, 1.1) }); // zebu hump
  capsuleBetween(b, 'matte', cream, V(0, 1.12, -0.62), V(0, 1.15, -0.86), 0.17);
  b.add(rbox(0.3, 0.3, 0.46, 0.1), 'matte', cream, { pos: V(0, 1.12, -1.02), rot: [0.5, 0, 0] });
  b.add(rbox(0.22, 0.14, 0.14, 0.05), 'matte', 0x3a2c26, { pos: V(0, 0.96, -1.2), rot: [0.5, 0, 0] });
  for (const s of [-1, 1]) {
    capsuleBetween(b, 'paint', s < 0 ? 0xff7a1a : 0x2f6bff, V(s * 0.1, 1.32, -0.98), V(s * 0.22, 1.56, -0.92), 0.035); // painted horns
    b.add(rbox(0.16, 0.06, 0.1, 0.02), 'matte', grey, { pos: V(s * 0.22, 1.25, -0.98), rot: [0, 0, s * 0.4] });
    b.add(new THREE.SphereGeometry(0.035, 8, 6), 'matte', 0x111111, { pos: V(s * 0.14, 1.2, -1.14) });
    for (const z of [-0.48, 0.5]) capsuleBetween(b, 'matte', grey, V(s * 0.17, 0.78, z), V(s * 0.17, 0.08, z), 0.065);
  }
  capsuleBetween(b, 'matte', grey, V(0, 1.15, 0.72), V(0, 0.55, 0.82), 0.025);
  b.add(new THREE.SphereGeometry(0.06, 8, 6), 'matte', 0x3a2c26, { pos: V(0, 0.5, 0.83) });
  b.add(cyl(0.2, 0.2, 0.05, 12), 'cloth', 0xff9800, { pos: V(0, 1.02, -0.72), rot: [Math.PI / 2 - 0.3, 0, 0] }); // marigold garland
  return { group: b.build(), halfW: 0.75, halfL: 0.35, height: 1.6, kind: 'cow', crossRot: true };
}

export function fruitCart() {
  const b = new Builder();
  b.add(rbox(1.05, 0.1, 1.9, 0.03), 'matte', 0x8a5a33, { pos: V(0, 0.86, 0) });
  b.add(rbox(1.05, 0.18, 0.06, 0.02), 'matte', 0x6d4426, { pos: V(0, 0.98, 0.93) });
  b.add(rbox(1.05, 0.18, 0.06, 0.02), 'matte', 0x6d4426, { pos: V(0, 0.98, -0.93) });
  for (const s of [-1, 1]) {
    b.add(new THREE.TorusGeometry(0.36, 0.03, 8, 24), 'matte', 0x1b1b1b, { pos: V(s * 0.56, 0.4, 0.1), rot: [0, Math.PI / 2, 0] });
    b.add(cyl(0.03, 0.03, 0.02, 6), 'chrome', 0xaaaaaa, { pos: V(s * 0.56, 0.4, 0.1), rot: [0, 0, Math.PI / 2] });
    b.add(cyl(0.025, 0.025, 0.5, 6), 'matte', 0x5a3a20, { pos: V(s * 0.45, 0.62, -0.75) });
  }
  b.add(cyl(0.02, 0.02, 0.9, 6), 'chrome', 0xbbbbbb, { pos: V(0, 0.6, 0.1), rot: [0, 0, Math.PI / 2] });
  const fruit = [0xff8c00, 0xff9f1a, 0x7cb342, 0xd32f2f, 0xffd54f];
  for (let i = 0; i < 70; i++) {
    const x = (Math.random() - 0.5) * 0.85, z = (Math.random() - 0.5) * 1.7, h = 0.95 + (0.25 - Math.abs(x) * 0.25) * Math.random() + 0.05;
    b.add(new THREE.SphereGeometry(0.07 + Math.random() * 0.03, 8, 6), 'matte', fruit[i % fruit.length], { pos: V(x, h, z) });
  }
  b.add(cyl(0.02, 0.02, 1.3, 6), 'matte', 0x444444, { pos: V(0.3, 1.55, 0.6) });
  const umb = new THREE.ConeGeometry(0.95, 0.4, 12, 1, true);
  b.add(umb, 'cloth', (x, y, z) => (Math.floor((Math.atan2(z - 0.6, x - 0.3) + Math.PI) / (Math.PI / 3)) % 2 ? 0xff3d00 : 0xffeb3b), { pos: V(0.3, 2.3, 0.6) });
  return { group: b.build(), halfW: 0.75, halfL: 1.05, height: 2.5, kind: 'cart' };
}

export function speedBreaker(width = 11) {
  const b = new Builder();
  const g = new THREE.CylinderGeometry(1, 1, width, 28, 1, false, 0, Math.PI);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 1); // stripes run along the bump
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * width / 1.2);
  b.add(g, 'breaker', 0xffffff, { pos: V(0, 0, 0), rot: [0, 0, Math.PI / 2], scale: V(0.16, 1, 0.55) });
  return { group: b.build({ cast: false, receive: true }), halfW: width / 2, halfL: 0.55, height: 0.16, kind: 'breaker' };
}

export function pothole() {
  const b = new Builder();
  const shape = new THREE.Shape(); const N = 14;
  for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 2, r = 0.78 + (Math.random() - 0.5) * 0.28; const x = Math.cos(a) * r * 1.15, y = Math.sin(a) * r * 0.8; i ? shape.lineTo(x, y) : shape.moveTo(x, y); }
  b.add(new THREE.ShapeGeometry(shape), 'matte', 0x2b2a28, { pos: V(0, 0.014, 0), rot: [-Math.PI / 2, 0, 0] });
  b.add(new THREE.ShapeGeometry(shape), 'matte', 0x6b6a66, { pos: V(0, 0.012, 0), rot: [-Math.PI / 2, 0, 0], scale: V(1.12, 1.15, 1) });
  for (let i = 0; i < 10; i++) b.add(new THREE.DodecahedronGeometry(0.05 + Math.random() * 0.05), 'matte', 0x55534f, { pos: V((Math.random() - 0.5) * 2.2, 0.03, (Math.random() - 0.5) * 1.6) });
  const grp = b.build({ cast: false, receive: true });
  // the white disc becomes a muddy rain puddle that reflects the sky
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.55, 18), MAT.puddle); puddle.rotation.x = -Math.PI / 2; puddle.position.y = 0.018; puddle.scale.set(1.2, 0.8, 1);
  grp.add(puddle);
  return { group: grp, halfW: 0.85, halfL: 0.62, height: 0.05, kind: 'pothole' };
}

export function coinGeometry() { return new THREE.CylinderGeometry(0.34, 0.34, 0.07, 28); }
