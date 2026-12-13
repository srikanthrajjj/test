// Side-view stadium: sky, crowd, pitch, LED boards, floodlights and goals.
import * as THREE from 'three';
import { FIELD } from './physics.js';

export function canvasTex(cv, repeat = false, aniso = 4) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function ballTexture() {
  // 32-panel ball: each pixel takes the colour of the truncated-icosahedron face its ray hits first
  const W = 512, H = 256;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const p = (1 + Math.sqrt(5)) / 2;
  const ico = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]].map((v) => new THREE.Vector3(...v));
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
      for (const f of faces) { const s = dir.dot(f.n) * f.k; if (s > best) { second = best; best = s; bf = f; } else if (s > second) second = s; }
      let c = bf.pent ? 24 : 245;
      if ((best - second) / best < 0.011) c = bf.pent ? 40 : 120;
      const i = (py * W + px) * 4; d[i] = c; d[i + 1] = c; d[i + 2] = c; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvasTex(cv);
}

function grassTexture(ice) {
  const W = 1024, H = 512;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const band = Math.floor(px / 64) & 1;
    let r, g, b;
    if (ice) { r = band ? 214 : 196; g = band ? 236 : 224; b = 250; }
    else { r = band ? 70 : 56; g = band ? 152 : 132; b = band ? 52 : 42; }
    const n = (Math.random() - 0.5) * (ice ? 10 : 18);
    const i = (py * W + px) * 4; d[i] = r + n; d[i + 1] = g + n; d[i + 2] = b + n * 0.5; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // pitch lines (texture spans x -16..16, z -8..8)
  ctx.strokeStyle = ice ? 'rgba(80,140,220,0.9)' : 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 5;
  const X = (x) => ((x + 16) / 32) * W, Z = (z) => ((z + 8) / 16) * H;
  const gx = FIELD.goalX;
  ctx.strokeRect(X(-gx), Z(-5.5), X(gx) - X(-gx), Z(5.5) - Z(-5.5));
  ctx.beginPath(); ctx.moveTo(X(0), Z(-5.5)); ctx.lineTo(X(0), Z(5.5)); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(X(0), Z(0), (2.6 / 32) * W, (2.6 / 16) * H, 0, 0, Math.PI * 2); ctx.stroke();
  for (const s of [-1, 1]) ctx.strokeRect(Math.min(X(s * gx), X(s * (gx - 3))), Z(-3.6), Math.abs(X(s * gx) - X(s * (gx - 3))), Z(3.6) - Z(-3.6));
  const t = canvasTex(cv, false, 8);
  return t;
}

function crowdTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#141a2c'; ctx.fillRect(0, 0, 512, 512);
  const shirts = ['#b8283a', '#c22a3d', '#d9b03a', '#c9a336', '#c8ccd4', '#2a56c2', '#2550b0', '#1b2a6b', '#2a2f40', '#3a4256'];
  const skins = ['#f1c9a5', '#e0b08a', '#c68a5e', '#8d5a3b', '#5e3a26'];
  for (let row = 0; row < 32; row++) {
    const y = row * 16;
    ctx.fillStyle = '#1e2640'; ctx.fillRect(0, y + 13, 512, 3);
    for (let x = 2 + (row % 2) * 4; x < 512; x += 8 + Math.random() * 3) {
      if (Math.random() < 0.06) continue;
      ctx.fillStyle = shirts[(Math.random() * shirts.length) | 0]; ctx.fillRect(x - 3, y + 7, 7, 7);
      ctx.fillStyle = skins[(Math.random() * skins.length) | 0]; ctx.beginPath(); ctx.arc(x + 0.5, y + 5, 2.6, 0, Math.PI * 2); ctx.fill();
      if (Math.random() < 0.1) { ctx.fillStyle = Math.random() < 0.5 ? '#ffd23f' : '#e23345'; ctx.fillRect(x - 1, y - 3, 3, 7); }
    }
  }
  return canvasTex(cv, true);
}

function boardTexture() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 64;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, '#162c9a'); g.addColorStop(1, '#0b1a5e');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 64);
  ctx.textBaseline = 'middle';
  let x = 16;
  const items = [['FLOPPY FC', '#ffd83a', '900 italic 40px sans-serif'], ['JUMP • KICK • GOAL', '#ffffff', '800 26px sans-serif']];
  for (let k = 0; x < 1024; k++) {
    const [txt, col, font] = items[k % 2];
    ctx.font = font; ctx.fillStyle = col; ctx.fillText(txt, x, 34); x += ctx.measureText(txt).width + 40;
  }
  return canvasTex(cv, true);
}

function glowTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,250,235,0.8)'); g.addColorStop(0.45, 'rgba(180,210,255,0.18)'); g.addColorStop(1, 'rgba(120,160,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return canvasTex(cv);
}

function moonTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(110, 100, 10, 128, 128, 120);
  g.addColorStop(0, '#fffbe8'); g.addColorStop(0.8, '#e8dcb8'); g.addColorStop(0.97, 'rgba(232,220,184,0.6)'); g.addColorStop(1, 'rgba(232,220,184,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(128, 128, 120, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(170,155,120,0.45)';
  for (const [x, y, r] of [[90, 90, 22], [160, 120, 14], [120, 170, 26], [175, 75, 10], [70, 150, 12]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  return canvasTex(cv);
}

const SKY = {
  night: [0x050f2b, 0x2a5fae, 0x0a1830],
  moon: [0x02010a, 0x2b1a5a, 0x080416],
  ice: [0x0b2a4f, 0x7fb6e6, 0x0d2238],
  bouncy: [0x2a0838, 0xd2558f, 0x1c0624],
};

export function createStage(maxAniso) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x16305c, 70, 220);

  // sky
  const skyU = { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bottom: { value: new THREE.Color() } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, pow(clamp(h * 1.6, 0.0, 1.0), 0.55)) : mix(mid, bottom, clamp(-h * 5.0, 0.0, 1.0));
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  }));
  scene.add(sky);

  // stars (moon night)
  const starGeo = new THREE.BufferGeometry();
  const sp = [];
  for (let i = 0; i < 500; i++) { const a = Math.random() * Math.PI - Math.PI, e = 0.12 + Math.random() * 1.2; sp.push(Math.cos(e) * Math.cos(a) * 280, Math.sin(e) * 280, Math.cos(e) * Math.sin(a) * 280); }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, fog: false }));
  scene.add(stars);
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTexture(), fog: false, depthWrite: false }));
  moon.scale.set(26, 26, 1); moon.position.set(-38, 44, -150);
  scene.add(moon);

  // lights
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x2c4a22, 1.25));
  const sun = new THREE.DirectionalLight(0xfff3dd, 2.2);
  sun.position.set(6, 22, 16); sun.target.position.set(0, 0, 0);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 1024);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 12, bottom: -8, near: 2, far: 60 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  // pitch
  const grass = { normal: grassTexture(false), ice: grassTexture(true) };
  const groundMat = new THREE.MeshStandardMaterial({ map: grass.normal, roughness: 0.95 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(32, 16), groundMat);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(ground);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(140, 60), new THREE.MeshStandardMaterial({ color: 0x2a6122, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.position.set(0, -0.02, -22); outer.receiveShadow = true;
  scene.add(outer);

  // LED boards behind the pitch and at both ends
  const bt = boardTexture();
  const boardMat = (len) => { const t = bt.clone(); t.repeat.set(len / 16, 1); t.needsUpdate = true; return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.8, roughness: 0.5 }); };
  const back = new THREE.Mesh(new THREE.BoxGeometry(32, 1, 0.2), boardMat(32)); back.position.set(0, 0.5, -6.5); back.castShadow = true; scene.add(back);

  // stands
  const crowd = crowdTexture();
  const wallMat = new THREE.MeshLambertMaterial({ color: 0x1a2236 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2b3442, roughness: 0.7, metalness: 0.3 });
  const stand = (len, dist, rotY, cx = 0) => {
    const grp = new THREE.Group(); grp.rotation.y = rotY; grp.position.x = cx;
    const depth = 30, rise = 22, y0 = 1.3, L = Math.hypot(depth, rise);
    const t = crowd.clone(); t.repeat.set(len / 34, L / 22); t.needsUpdate = true;
    const slope = new THREE.Mesh(new THREE.PlaneGeometry(len, L), new THREE.MeshLambertMaterial({ map: t, emissive: 0x0c1222 }));
    slope.rotation.x = Math.atan2(-depth, rise); slope.position.set(0, y0 + rise / 2, -(dist + depth / 2)); grp.add(slope);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(len, y0), wallMat); front.position.set(0, y0 / 2, -dist); grp.add(front);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(len, 0.6, 16), roofMat); roof.position.set(0, y0 + rise + 7, -(dist + depth - 8)); grp.add(roof);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(len, 0.25, 0.4), new THREE.MeshBasicMaterial({ color: 0xfff6e0 })); strip.position.set(0, y0 + rise + 6.6, -(dist + depth - 16)); grp.add(strip);
    scene.add(grp);
  };
  stand(90, 8, 0);
  stand(50, 16, -Math.PI / 2.6, 6);
  stand(50, 16, Math.PI / 2.6, -6);

  // floodlights
  const glow = glowTexture();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a4250, roughness: 0.6, metalness: 0.4 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfffbea });
  for (const sx of [-1, 1]) {
    const x = sx * 34, z = -30, h = 40;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1, h, 10), poleMat); pole.position.set(x, h / 2, z); scene.add(pole);
    const head = new THREE.Group(); head.position.set(x, h + 2, z); head.lookAt(0, 0, 0);
    head.add(new THREE.Mesh(new THREE.BoxGeometry(9, 5, 0.8), poleMat));
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const l = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), lampMat); l.position.set(-3.3 + i * 2.2, -1.1 + j * 2.2, 0.45); head.add(l); }
    scene.add(head);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    s.scale.set(30, 30, 1); s.position.set(x, h + 2, z); scene.add(s);
  }

  // goals (rebuilt when the goal height changes)
  const goalGroup = new THREE.Group(); scene.add(goalGroup);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
  const netCv = document.createElement('canvas'); netCv.width = netCv.height = 64;
  { const c = netCv.getContext('2d'); c.strokeStyle = '#fff'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 2); c.lineTo(64, 2); c.moveTo(2, 0); c.lineTo(2, 64); c.stroke(); }
  const netBase = canvasTex(netCv, true);
  const netMat = (w, h) => { const t = netBase.clone(); t.repeat.set(w / 0.16, h / 0.16); t.needsUpdate = true; return new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, depthWrite: false }); };
  function setGoals(gh) {
    goalGroup.clear();
    const { goalX, halfW } = FIELD, depth = halfW - goalX, zw = 2.6;
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); goalGroup.add(g);
      for (const z of [-zw, zw]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, gh + 0.2, 12), postMat); post.position.set(s * goalX, (gh + 0.2) / 2, z); post.castShadow = true; g.add(post);
        const side = new THREE.Mesh(new THREE.PlaneGeometry(depth, gh), netMat(depth, gh)); side.position.set(s * (goalX + depth / 2), gh / 2, z); g.add(side);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, zw * 2 + 0.2, 12), postMat); bar.rotation.x = Math.PI / 2; bar.position.set(s * goalX, gh + 0.1, 0); bar.castShadow = true; g.add(bar);
      const backNet = new THREE.Mesh(new THREE.PlaneGeometry(zw * 2, gh + 0.5), netMat(zw * 2, gh + 0.5)); backNet.rotation.y = Math.PI / 2; backNet.position.set(s * halfW, (gh + 0.5) / 2, 0); g.add(backNet);
      const roofLen = Math.hypot(depth, 0.35);
      const roofTilt = new THREE.Group(); roofTilt.position.set(s * (goalX + depth / 2), gh + 0.2 + 0.175, 0); roofTilt.rotation.z = s * Math.atan2(0.35, depth); g.add(roofTilt);
      const roof = new THREE.Mesh(new THREE.PlaneGeometry(roofLen, zw * 2), netMat(roofLen, zw * 2)); roof.rotation.x = -Math.PI / 2; roofTilt.add(roof);
    }
  }
  setGoals(3.1);

  function setTheme(mutId) {
    const key = mutId === 'moon' ? 'moon' : mutId === 'ice' ? 'ice' : mutId === 'bouncy' ? 'bouncy' : 'night';
    const [t, m, b] = SKY[key];
    skyU.top.value.setHex(t); skyU.mid.value.setHex(m); skyU.bottom.value.setHex(b);
    scene.fog.color.setHex(m).multiplyScalar(0.55);
    stars.visible = key === 'moon'; moon.visible = key === 'moon';
    groundMat.map = key === 'ice' ? grass.ice : grass.normal;
    groundMat.roughness = key === 'ice' ? 0.25 : 0.95; groundMat.metalness = key === 'ice' ? 0.1 : 0;
    groundMat.needsUpdate = true;
  }
  setTheme('classic');

  return { scene, sun, setGoals, setTheme };
}
