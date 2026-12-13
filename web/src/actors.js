// Cartoon floppy players built from simple shapes (fast on phones, readable when tiny).
import * as THREE from 'three';

const toonGrad = (() => {
  const t = new THREE.DataTexture(new Uint8Array([110, 190, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
})();
const mats = new Map();
export function toon(color) {
  if (!mats.has(color)) mats.set(color, new THREE.MeshToonMaterial({ color, gradientMap: toonGrad }));
  return mats.get(color);
}

export const KITS = [
  { name: 'RED', css: '#e2263f', shirt: 0xd7263d, trim: 0xffd23f, shorts: 0x1b2a6b, socks: 0xffd23f },
  { name: 'BLUE', css: '#2f6bff', shirt: 0x2f6bff, trim: 0xffffff, shorts: 0xf2f2f2, socks: 0x2f6bff },
];
const SKINS = [0xf1c9a5, 0xe0b08a, 0xc68a5e, 0x8d5a3b, 0x5e3a26];
const HAIRS = ['afro', 'mohawk', 'cap', 'bald', 'spiky', 'long', 'bun', 'flat'];
const HAIR_COLORS = [0x1b1210, 0x3a2416, 0x7a4a24, 0xd9b25a, 0xb8402a, 0x141414];
const pick = (a) => a[(Math.random() * a.length) | 0];

export function randomLook() {
  return { skin: pick(SKINS), hair: pick(HAIRS), hairColor: pick(HAIR_COLORS), mustache: Math.random() < 0.35, headband: Math.random() < 0.2 };
}

function mesh(geo, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, toon(color));
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}

function legGroup(kit, skin, dir) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.135, 0.13, 0.22, 12), kit.shorts, 0, 0.34));
  g.add(mesh(new THREE.CapsuleGeometry(0.1, 0.42, 4, 10), skin, 0, 0.04));
  g.add(mesh(new THREE.CylinderGeometry(0.118, 0.11, 0.34, 12), kit.socks, 0, -0.22));
  const boot = mesh(new THREE.CapsuleGeometry(0.08, 0.27, 4, 10), 0x15151a, dir * 0.08, -0.41);
  boot.rotation.z = Math.PI / 2; g.add(boot);
  return g;
}

function armGroup(kit, skin) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.105, 0.1, 0.2, 10), kit.shirt, 0, 0.25));
  g.add(mesh(new THREE.CapsuleGeometry(0.075, 0.44, 4, 8), skin, 0, -0.04));
  g.add(mesh(new THREE.SphereGeometry(0.1, 12, 10), skin, 0, -0.34));
  return g;
}

function hair(look, kit, dir) {
  const g = new THREE.Group();
  const c = look.hairColor;
  const capGeo = (r, t = 0.5) => new THREE.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, Math.PI * t);
  switch (look.hair) {
    case 'afro': { const m = mesh(new THREE.SphereGeometry(0.47, 18, 14), c, -dir * 0.05, 0.17, -0.06); m.scale.set(1, 0.88, 0.95); g.add(m); break; }
    case 'mohawk': {
      g.add(mesh(capGeo(0.392, 0.22), c, 0, 0, 0));
      for (let i = -2; i <= 2; i++) { const s = mesh(new THREE.ConeGeometry(0.075, 0.3, 8), c, i * 0.12, 0.43 - Math.abs(i) * 0.05, 0); s.rotation.z = -i * 0.32; s.scale.z = 0.5; g.add(s); }
      break;
    }
    case 'cap': g.add(mesh(capGeo(0.405), kit.shirt, 0, 0.04, 0)); g.add(mesh(new THREE.BoxGeometry(0.34, 0.035, 0.46), kit.shirt, dir * 0.36, 0.07, 0)); g.add(mesh(new THREE.SphereGeometry(0.05, 8, 6), kit.trim, 0, 0.45, 0)); break;
    case 'spiky': {
      g.add(mesh(capGeo(0.395, 0.35), c, 0, 0, 0));
      for (let i = -2; i <= 2; i++) { const s = mesh(new THREE.ConeGeometry(0.08, 0.26, 8), c, i * 0.13, 0.4 - Math.abs(i) * 0.04, 0); s.rotation.z = -i * 0.3; g.add(s); }
      break;
    }
    case 'long': g.add(mesh(capGeo(0.405, 0.4), c, 0, 0.01, 0)); { const b = mesh(new THREE.CapsuleGeometry(0.16, 0.36, 4, 10), c, -dir * 0.26, -0.12, 0); b.scale.z = 1.6; g.add(b); } break;
    case 'bun': g.add(mesh(capGeo(0.4, 0.45), c, 0, 0.01, 0)); g.add(mesh(new THREE.SphereGeometry(0.15, 12, 10), c, -dir * 0.2, 0.38, 0)); break;
    case 'flat': { const m = mesh(capGeo(0.41, 0.42), c, dir * 0.03, 0.02, 0); m.rotation.z = dir * 0.25; g.add(m); break; }
    default: break; // bald
  }
  if (look.headband && look.hair !== 'cap') { const hb = mesh(new THREE.TorusGeometry(0.385, 0.045, 8, 24), kit.trim, 0, 0.13, 0); hb.rotation.x = Math.PI / 2; g.add(hb); }
  return g;
}

export function createActor(team, dir, look, headScale = 1) {
  const kit = KITS[team], skin = look.skin;
  const torso = new THREE.Group();
  const shirt = mesh(new THREE.CapsuleGeometry(0.28, 0.36, 6, 16), kit.shirt); shirt.scale.z = 0.82; torso.add(shirt);
  const band = mesh(new THREE.CylinderGeometry(0.292, 0.292, 0.1, 16, 1, true), kit.trim, 0, 0.12); band.scale.z = 0.82; torso.add(band);
  const shorts = mesh(new THREE.CylinderGeometry(0.29, 0.31, 0.26, 16), kit.shorts, 0, -0.33); shorts.scale.z = 0.82; torso.add(shorts);

  const head = new THREE.Group(); head.position.set(0, 0.47 + 0.38 * headScale, 0); head.scale.setScalar(headScale); torso.add(head);
  head.add(mesh(new THREE.SphereGeometry(0.38, 24, 18), skin));
  const eyes = [], pupils = [];
  for (const k of [-1, 1]) {
    const e = mesh(new THREE.SphereGeometry(0.11, 14, 10), 0xffffff, dir * 0.1 + k * 0.125, 0.07, 0.29); head.add(e); eyes.push(e);
    const p = mesh(new THREE.SphereGeometry(0.056, 10, 8), 0x101014, e.position.x, e.position.y, e.position.z + 0.085); head.add(p); pupils.push(p);
  }
  head.add(mesh(new THREE.SphereGeometry(0.075, 10, 8), new THREE.Color(skin).multiplyScalar(0.85).getHex(), dir * 0.355, -0.02, 0.12));
  const mouth = mesh(new THREE.SphereGeometry(0.075, 12, 8), 0x5a0d14, dir * 0.15, -0.2, 0.3); mouth.scale.set(1.5, 0.45, 0.6); head.add(mouth);
  if (look.mustache) { const m = mesh(new THREE.CapsuleGeometry(0.035, 0.17, 4, 8), look.hairColor, dir * 0.17, -0.11, 0.31); m.rotation.z = Math.PI / 2; head.add(m); }
  head.add(hair(look, kit, dir));

  const standLeg = legGroup(kit, skin, dir); standLeg.position.set(-dir * 0.06, -0.9, -0.14); torso.add(standLeg);
  const leg = legGroup(kit, skin, dir); leg.position.z = 0.14;
  const arms = [armGroup(kit, skin), armGroup(kit, skin)];
  arms[0].position.z = 0.34; arms[1].position.z = -0.34;

  const headY = 0.47 + 0.38 * headScale;
  const eyeBase = eyes.map((e) => e.position.clone());
  let mouthMode = 'smile';
  return {
    torso, leg, arms, all: [torso, leg, ...arms],
    lookAt(bx, by) {
      const a = torso.rotation.z;
      const hx = torso.position.x - Math.sin(a) * headY, hy = torso.position.y + Math.cos(a) * headY;
      let dx = bx - hx, dy = by - hy; const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
      const lx = dx * Math.cos(-a) - dy * Math.sin(-a), ly = dx * Math.sin(-a) + dy * Math.cos(-a);
      pupils.forEach((p, i) => p.position.set(eyeBase[i].x + lx * 0.045, eyeBase[i].y + ly * 0.045, eyeBase[i].z + 0.085));
    },
    setMouth(mode) {
      if (mode === mouthMode) return; mouthMode = mode;
      if (mode === 'open') mouth.scale.set(1.0, 1.25, 0.6); else if (mode === 'sad') mouth.scale.set(1.3, 0.3, 0.6); else mouth.scale.set(1.5, 0.45, 0.6);
    },
    dispose(scene) { for (const g of this.all) { scene.remove(g); g.traverse((o) => o.geometry?.dispose()); } },
  };
}
