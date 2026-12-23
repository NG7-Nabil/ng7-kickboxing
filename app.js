'use strict';
/* NG7 KICKBOXING — 3D kickboxing. Three.js vendored, logic in logic.js. */
const L = window.NG7Logic;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = t => 1 - (1 - t) * (1 - t);
const easeInOut = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const easeOutCubic = t => 1 - Math.pow(1 - t, 3); /* explosive extension */

/* ---------------- save ---------------- */
const SAVE_KEY = 'ng7-kickboxing-save-v1';
let save = L.parseSave(localStorage.getItem(SAVE_KEY));
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }

/* ---------------- audio (synthesized, off by default) ---------------- */
const AudioSys = {
  ctx: null, master: null, crowdGain: null,
  ensure() {
    if (this.ctx || !save.sound) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.8;
      this.master.connect(this.ctx.destination);
      this.startCrowd();
    } catch (e) {}
  },
  noiseBuf() {
    if (this._nb) return this._nb;
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return this._nb = b;
  },
  burst(freq, dur, gain, type) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf();
    const f = this.ctx.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t); src.stop(t + dur);
  },
  thump(freq, dur, gain) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.4), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur);
  },
  startCrowd() {
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf(); src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 600; f.Q.value = 0.4;
    this.crowdGain = this.ctx.createGain(); this.crowdGain.gain.value = 0.035;
    src.connect(f); f.connect(this.crowdGain); this.crowdGain.connect(this.master); src.start();
  },
  roar(big) {
    if (!this.ctx || !this.crowdGain) return;
    const t = this.ctx.currentTime, g = this.crowdGain.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(big ? 0.30 : 0.16, t + 0.25);
    g.exponentialRampToValueAtTime(0.035, t + (big ? 3.2 : 1.6));
  },
  bell() {
    if (!this.ctx) return;
    [1568, 2093, 2637].forEach((fr, i) => {
      const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = fr;
      g.gain.setValueAtTime(0.12 / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 1.15);
    });
  },
  hit(heavy, power) { /* layered: skin slap + deep body thud, scaled by power */
    const k = clamp(power || (heavy ? 1 : 0.55), 0.25, 1.3);
    this.burst(heavy ? 620 : 1150, heavy ? 0.20 : 0.10, 0.55 * k);
    this.burst(2600, 0.045, 0.20 * k, 'highpass');
    this.thump(heavy ? 78 : 118, heavy ? 0.24 : 0.15, 0.65 * k);
  },
  blockSnd() { /* glove-on-guard slap */
    this.burst(1500, 0.07, 0.32, 'bandpass'); this.burst(420, 0.09, 0.26); this.thump(105, 0.09, 0.28);
  },
  checkSnd() { /* shin-on-shin crack */
    this.burst(3200, 0.05, 0.42, 'highpass'); this.burst(900, 0.08, 0.34, 'bandpass'); this.thump(150, 0.08, 0.3);
  },
  whiff(big) { this.burst(big ? 950 : 1900, big ? 0.20 : 0.12, big ? 0.16 : 0.09, 'bandpass'); },
  swell() { /* crowd rises on a big moment without full roar */
    if (!this.ctx || !this.crowdGain) return;
    const t = this.ctx.currentTime, g = this.crowdGain.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(Math.max(g.value, 0.05), t);
    g.linearRampToValueAtTime(0.13, t + 0.18);
    g.exponentialRampToValueAtTime(0.035, t + 1.4);
  },
  countBeep() { this.thump(880, 0.12, 0.15); }
};
function vibrate(p) { if (save.vibration && navigator.vibrate) { try { navigator.vibrate(p); } catch (e) {} } }

/* ---------------- three setup ---------------- */
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let pixelRatioCap = 1.6;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.Fog(0x000000, 14, 30);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 60);

scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x140e08, 0.32));
const keyLight = new THREE.DirectionalLight(0xffffff, 0.88);
keyLight.position.set(3.5, 8, 3);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.left = -5; keyLight.shadow.camera.right = 5;
keyLight.shadow.camera.top = 5; keyLight.shadow.camera.bottom = -5;
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);
const spot = new THREE.SpotLight(0xfff2d9, 1.25, 30, 0.54, 0.5); /* tight pool on canvas */
spot.position.set(0, 10.5, 0.5);
scene.add(spot); scene.add(spot.target);
const rim = new THREE.DirectionalLight(0x9db8ff, 0.7); /* rim light carves fighters from dark arena */
rim.position.set(-4, 4, -6); scene.add(rim);

const CANVAS_Y = 0.9;

function canvasTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#c9d1d9'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = 'rgba(90,100,110,' + (Math.random() * 0.08) + ')';
    x.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 22, 1.5);
  }
  x.strokeStyle = '#b91c1c'; x.lineWidth = 7;
  x.beginPath(); x.arc(256, 256, 118, 0, Math.PI * 2); x.stroke();
  x.strokeStyle = '#1e40af'; x.lineWidth = 3;
  x.beginPath(); x.arc(256, 256, 104, 0, Math.PI * 2); x.stroke();
  x.fillStyle = 'rgba(30,41,59,.85)'; x.textAlign = 'center';
  x.font = '900 64px system-ui,sans-serif'; x.fillText('NG7', 256, 252);
  x.font = '800 21px system-ui,sans-serif'; x.fillStyle = '#b91c1c';
  x.fillText('K I C K B O X I N G', 256, 296);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  return t;
}
function apronTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#172554'; x.fillRect(0, 0, 1024, 128);
  x.fillStyle = '#dc2626'; x.fillRect(0, 0, 1024, 10); x.fillRect(0, 118, 1024, 10);
  x.fillStyle = '#f8fafc'; x.textAlign = 'center';
  x.font = '900 46px system-ui,sans-serif';
  x.fillText('NG7  KICKBOXING', 256, 86); x.fillText('NG7  KICKBOXING', 768, 86);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
  return t;
}

function buildRing() {
  const g = new THREE.Group();
  const apron = new THREE.MeshStandardMaterial({ map: apronTexture(), roughness: 0.85 });
  const platform = new THREE.Mesh(new THREE.BoxGeometry(7.6, CANVAS_Y, 7.6),
    [apron, apron, new THREE.MeshStandardMaterial({ color: 0x9aa5b1, roughness: 1 }),
     new THREE.MeshStandardMaterial({ color: 0x111111 }), apron, apron]);
  platform.position.y = CANVAS_Y / 2; platform.receiveShadow = true; g.add(platform);
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(6.9, 6.9),
    new THREE.MeshStandardMaterial({ map: canvasTexture(), roughness: 0.95 }));
  mat.rotation.x = -Math.PI / 2; mat.position.y = CANVAS_Y + 0.005;
  mat.receiveShadow = true; g.add(mat);

  const R = 3.05; /* rope square half-size */
  const corners = [[-R, -R], [R, -R], [R, R], [-R, R]];
  const padColors = [0x1d4ed8, 0xf8fafc, 0xdc2626, 0xf8fafc]; /* blue, white, red, white */
  corners.forEach((c, i) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.62, 10),
      new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.6, roughness: 0.35 }));
    post.position.set(c[0] * 1.04, CANVAS_Y + 0.81, c[1] * 1.04); g.add(post);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.25, 0.24),
      new THREE.MeshStandardMaterial({ color: padColors[i], roughness: 0.6 }));
    pad.position.set(c[0], CANVAS_Y + 0.78, c[1]);
    pad.rotation.y = Math.atan2(c[0], c[1]); pad.castShadow = true; g.add(pad);
  });
  const ropeColors = [0xdc2626, 0xf8fafc, 0x1d4ed8, 0xf8fafc];
  const ropeHeights = [1.32, 1.02, 0.72, 0.42];
  ropeHeights.forEach((h, lvl) => {
    const m = new THREE.MeshStandardMaterial({ color: ropeColors[lvl], roughness: 0.55 });
    for (let s = 0; s < 4; s++) {
      const a = corners[s], b = corners[(s + 1) % 4];
      const mid = new THREE.Vector3((a[0] + b[0]) / 2, CANVAS_Y + h - 0.035, (a[1] + b[1]) / 2);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(a[0], CANVAS_Y + h, a[1]), mid,
        new THREE.Vector3(b[0], CANVAS_Y + h, b[1])]);
      const ropeMat = (s === 2 || s === 3) ? m.clone() : m;
      if (s === 2 || s === 3) { ropeMat.transparent = true; ropeMat.opacity = 0.13; }
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.028, 7), ropeMat));
    }
  });
  /* rope spacers */
  const tieMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.8 });
  for (let s = 0; s < 4; s++) {
    const a = corners[s], b = corners[(s + 1) % 4];
    [0.33, 0.66].forEach(f => {
      const tie = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.95, 0.012), tieMat);
      tie.position.set(lerp(a[0], b[0], f), CANVAS_Y + 0.87, lerp(a[1], b[1], f));
      tie.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]) + Math.PI / 2;
      if (s === 2 || s === 3) tie.visible = false;
      g.add(tie);
    });
  }
  /* spotlight cone */
  const cone = new THREE.Mesh(new THREE.ConeGeometry(4.4, 9.6, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xfff3d6, transparent: true, opacity: 0.045,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  cone.material.opacity = 0.07; cone.position.y = CANVAS_Y + 4.8; g.add(cone);
  /* overhead rig */
  const rig = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.06, 8, 40),
    new THREE.MeshStandardMaterial({ color: 0x27272a, metalness: 0.5, roughness: 0.5 }));
  rig.rotation.x = Math.PI / 2; rig.position.y = 9.4; g.add(rig);
  for (let i = 0; i < 8; i++) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xfff7e0 }));
    const a = i / 8 * Math.PI * 2;
    lamp.position.set(Math.cos(a) * 2.6, 9.32, Math.sin(a) * 2.6); g.add(lamp);
  }
  return g;
}
scene.add(buildRing());

/* crowd + stars */
function makePoints(n, gen, size, opacity) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const p = gen(i); pos.set([p[0], p[1], p[2]], i * 3); col.set(p[3], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    size, vertexColors: true, transparent: true, opacity, depthWrite: false }));
  scene.add(pts); return pts;
}
const crowd = makePoints(850, () => {
  const a = Math.random() * Math.PI * 2, r = 9.5 + Math.random() * 6;
  const y = 0.6 + (r - 9.5) * 0.55 + Math.random() * 0.5;
  const tone = 0.10 + Math.random() * 0.22, warm = Math.random() * 0.08;
  return [Math.cos(a) * r, y, Math.sin(a) * r, [tone + warm, tone, tone + 0.05]];
}, 0.14, 0.9);
makePoints(260, () => {
  const a = Math.random() * Math.PI * 2, e = 0.35 + Math.random() * 1.1, r = 26;
  const b = 0.35 + Math.random() * 0.65;
  return [Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r, [b, b, b]];
}, 0.09, 0.8);
const flashes = makePoints(60, () => {
  const a = Math.random() * Math.PI * 2, r = 10 + Math.random() * 5;
  return [Math.cos(a) * r, 1 + (r - 10) * 0.55 + Math.random(), Math.sin(a) * r, [1, 1, 1]];
}, 0.16, 0);

/* dust motes drifting in the spotlight cone */
const dust = makePoints(170, () => {
  const y = CANVAS_Y + 0.3 + Math.random() * 5.2;
  const r = (0.5 + (y - CANVAS_Y) * 0.34) * Math.sqrt(Math.random());
  const a = Math.random() * Math.PI * 2;
  return [Math.cos(a) * r, y, Math.sin(a) * r, [0.55, 0.5, 0.42]];
}, 0.035, 0.5);

/* impact particles */
const PMAX = 320;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(PMAX * 3), pVel = new Float32Array(PMAX * 3), pLife = new Float32Array(PMAX);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
const particles = new THREE.Points(pGeo, new THREE.PointsMaterial({
  color: 0xffffff, size: 0.045, transparent: true, opacity: 0.9, depthWrite: false }));
particles.frustumCulled = false; scene.add(particles);
let pCursor = 0;
function spawnBurst(origin, n, speed, color, dir) {
  particles.material.color.setHex(color || 0xffffff);
  for (let k = 0; k < n; k++) {
    const i = pCursor; pCursor = (pCursor + 1) % PMAX;
    pPos.set([origin.x, origin.y, origin.z], i * 3);
    const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    const s = speed * (0.4 + Math.random() * 0.9);
    let vx = Math.sin(ph) * Math.cos(th) * s, vz = Math.sin(ph) * Math.sin(th) * s;
    if (dir) { vx += dir.x * speed * 0.85; vz += dir.z * speed * 0.85; } /* sweat flies off the target */
    pVel.set([vx, Math.abs(Math.cos(ph)) * s * 0.75, vz], i * 3);
    pLife[i] = 0.32 + Math.random() * 0.38;
  }
}
function updateParticles(dt) {
  for (let i = 0; i < PMAX; i++) {
    if (pLife[i] <= 0) { pPos[i * 3 + 1] = -10; continue; }
    pLife[i] -= dt;
    pVel[i * 3 + 1] -= 5.5 * dt;
    pPos[i * 3] += pVel[i * 3] * dt;
    pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
    pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
  }
  pGeo.attributes.position.needsUpdate = true;
}

/* ---------------- boxer builder ---------------- */
function mat(color, rough) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough == null ? 0.62 : rough, flatShading: true });
}
function limb(r1, r2, len, material) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, 9), material);
  m.position.y = -len / 2; m.castShadow = true; return m;
}
function buildBoxer(cfg) {
  const skin = mat(cfg.skin, 0.55), shortsM = mat(cfg.shorts, 0.8),
        gloveM = mat(cfg.gloves, 0.42), hairM = mat(cfg.hair, 0.9),
        trimM = mat(0xf8fafc, 0.7);
  const root = new THREE.Group();          /* position on ring */
  const tilt = new THREE.Group(); root.add(tilt);       /* screen-space lean/fall */
  const facing = new THREE.Group(); tilt.add(facing);   /* rotation.y */
  const body = new THREE.Group(); facing.add(body);     /* lunge offset */
  const hips = new THREE.Group(); hips.position.y = 0.98; body.add(hips);

  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.205, 0.30, 11), shortsM);
  pelvis.position.y = -0.05; pelvis.scale.z = 0.78; pelvis.castShadow = true; hips.add(pelvis);
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.07, 11), trimM);
  waist.position.y = 0.115; waist.scale.z = 0.78; hips.add(waist);

  const torso = new THREE.Group(); torso.position.y = 0.10; hips.add(torso);
  const abs = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.145, 0.30, 11), skin);
  abs.position.y = 0.15; abs.scale.z = 0.72; abs.castShadow = true; torso.add(abs);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.215, 13, 11), skin);
  chest.position.y = 0.40; chest.scale.set(1.18, 0.92, 0.74); chest.castShadow = true; torso.add(chest);
  [-1, 1].forEach(s => { /* pecs */
    const pec = new THREE.Mesh(new THREE.SphereGeometry(0.085, 9, 8), skin);
    pec.position.set(s * 0.095, 0.44, 0.115); pec.scale.set(1.15, 0.62, 0.34); torso.add(pec);
    const delt = new THREE.Mesh(new THREE.SphereGeometry(0.095, 9, 8), skin);
    delt.position.set(s * 0.255, 0.50, 0); delt.castShadow = true; torso.add(delt);
  });
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.12, 8), skin);
  neck.position.y = 0.60; torso.add(neck);
  const head = new THREE.Group(); head.position.y = 0.66; torso.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), skin);
  skull.position.y = 0.09; skull.scale.set(0.92, 1.08, 0.98); skull.castShadow = true; head.add(skull);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), skin);
  jaw.position.set(0, -0.005, 0.035); jaw.scale.set(0.9, 0.75, 0.9); head.add(jaw);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM);
  hair.position.set(0, 0.105, -0.012); hair.scale.set(0.94, 1.05, 1.0); head.add(hair);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.055, 6), skin);
  nose.position.set(0, 0.075, 0.125); nose.rotation.x = Math.PI / 2.3; head.add(nose);
  [-1, 1].forEach(s => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.013, 6, 6), mat(0x14100c, 0.4));
    eye.position.set(s * 0.045, 0.115, 0.112); head.add(eye);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.011, 0.012), hairM);
    brow.position.set(s * 0.047, 0.145, 0.115); brow.rotation.z = -s * 0.25; head.add(brow);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.028, 7, 6), skin);
    ear.position.set(s * 0.115, 0.09, 0); ear.scale.set(0.45, 1, 0.7); head.add(ear);
  });
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.014, 0.012), mat(0x7f1d1d, 0.6));
  mouth.position.set(0, 0.018, 0.108); head.add(mouth);

  function arm(side) { /* side -1 left, +1 right */
    const sh = new THREE.Group(); sh.position.set(side * 0.255, 0.50, 0); torso.add(sh);
    sh.add(limb(0.062, 0.05, 0.30, skin));
    const el = new THREE.Group(); el.position.y = -0.30; sh.add(el);
    el.add(limb(0.048, 0.04, 0.27, skin));
    const glove = new THREE.Group(); glove.position.y = -0.30; el.add(glove);
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), gloveM);
    fist.scale.set(0.92, 1.12, 1.05); fist.position.y = -0.05; fist.castShadow = true; glove.add(fist);
    const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 7), gloveM);
    thumb.position.set(-side * 0.07, -0.02, 0.045); glove.add(thumb);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.062, 0.09, 9), trimM);
    cuff.position.y = 0.055; glove.add(cuff);
    return { sh, el, glove, fist };
  }
  function leg(side) {
    const hip = new THREE.Group(); hip.position.set(side * 0.105, -0.10, 0); hips.add(hip);
    const thigh = limb(0.095, 0.068, 0.44, skin); hip.add(thigh);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.17, 10), shortsM);
    sleeve.position.y = -0.10; sleeve.castShadow = true; hip.add(sleeve);
    const knee = new THREE.Group(); knee.position.y = -0.44; hip.add(knee);
    knee.add(limb(0.062, 0.044, 0.42, skin));
    const ankle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.048, 0.09, 8), trimM);
    ankle.position.y = -0.38; knee.add(ankle);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.045, 0.23), skin);
    foot.position.set(0, -0.445, 0.055); foot.castShadow = true; knee.add(foot);
    return { hip, knee, foot };
  }
  const aL = arm(-1), aR = arm(1), lL = leg(-1), lR = leg(1);
  /* blob shadow */
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.36, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.26, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.012; root.add(blob);
  root.scale.setScalar(cfg.build || 1);
  return { root, tilt, facing, body, hips, torso, head, chest,
           shL: aL.sh, elL: aL.el, gloveL: aL.glove, fistL: aL.fist,
           shR: aR.sh, elR: aR.el, gloveR: aR.glove, fistR: aR.fist,
           hipL: lL.hip, kneeL: lL.knee, footL: lL.foot, hipR: lR.hip, kneeR: lR.knee, footR: lR.foot,
           gloveMat: gloveM, blob };
}
const PLAYER_CFG = { skin: 0xb57a52, shorts: 0xc81e1e, gloves: 0xdc2626, hair: 0x171310, build: 1.0 };
let playerMesh = buildBoxer(PLAYER_CFG); scene.add(playerMesh.root);
let oppMesh = buildBoxer(L.OPPONENTS[0]); scene.add(oppMesh.root);
/* telegraph ring under opponent */
const teleRing = new THREE.Mesh(new THREE.RingGeometry(0.48, 0.62, 32),
  new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
teleRing.rotation.x = -Math.PI / 2; scene.add(teleRing);

/* ---------------- poses ---------------- */
/* pose = flat map of joint angles; blended every frame, direct motion */
function basePose() {
  return { hipsY: 0.98, hipsZ: 0, torsoX: 0.16, torsoY: 0.34, torsoZ: 0, headX: 0.20,
    shLX: -0.95, shLZ: 0.15, elLX: -2.18, shRX: -0.95, shRZ: -0.15, elRX: -2.28,
    hipLX: -0.28, hipLZ: 0.06, kneeL: 0.34, hipRX: 0.18, hipRZ: -0.06, kneeR: 0.38,
    pivotY: 0, leanZ: 0, fallX: 0 };
}
function movePose(move, e, p) {
  /* e: extension 0..1 (negative = wind-up), p: raw phase 0..1.
     x = clamped e for elbows/knees: negative e would fold them through the body. */
  const x = clamp(e, 0, 1);
  switch (move) {
    case 'jab': /* step + shoulder roll, rear hand glued to chin */
      p.shLX = lerp(-0.95, -1.88, e); p.elLX = lerp(-2.18, -0.04, x);
      p.shRX = lerp(-0.95, -1.05, e); p.elRX = lerp(-2.28, -2.4, x);
      p.torsoY = lerp(0.34, 0.64, e); p.torsoX += 0.16 * e; p.hipsZ = 0.16 * e;
      p.hipsY -= 0.02 * e; p.headX = 0.20 + 0.06 * e; break;
    case 'cross': /* full hip + shoulder rotation, rear heel pivots */
      p.shRX = lerp(-0.95, -1.90, e); p.elRX = lerp(-2.28, -0.04, x);
      p.shLX = lerp(-0.95, -1.08, e); p.elLX = lerp(-2.18, -2.38, x);
      p.torsoY = lerp(0.34, -0.38, e); p.torsoX += 0.18 * e; p.hipsZ = 0.18 * e;
      p.pivotY = -0.14 * e; p.hipsY -= 0.03 * e; break;
    case 'lowkick':
      p.hipRX = lerp(0.18, -1.02, e); p.hipRZ = lerp(-0.06, -0.14, e);
      p.kneeR = lerp(0.38, 0.10, x); p.torsoY = lerp(0.34, -0.62, e);
      p.torsoZ = -0.20 * e; p.pivotY = -0.34 * e; p.hipsY -= 0.04 * e;
      p.shRX = lerp(-0.95, -0.2, e); p.elRX = lerp(-2.28, -0.65, x); /* arm swings back */
      p.shLX = lerp(-0.95, -1.3, e); p.elLX = lerp(-2.18, -2.35, x); break;                            /* lead guard stays up */
    case 'bodykick':
      p.hipRX = lerp(0.18, -1.95, e); p.hipRZ = lerp(-0.06, -0.12, e);
      p.kneeR = lerp(0.38, 0.08, x); p.torsoY = lerp(0.34, -0.70, e);
      p.torsoZ = -0.38 * e; p.pivotY = -0.44 * e; p.hipsY += 0.04 * e;
      p.shRX = lerp(-0.95, -0.1, e); p.elRX = lerp(-2.28, -0.55, x);
      p.shLX = lerp(-0.95, -1.32, e); p.elLX = lerp(-2.18, -2.35, x); break;
    case 'headkick':
      p.hipRX = lerp(0.18, -2.52, e); p.hipRZ = lerp(-0.06, -0.10, e);
      p.kneeR = lerp(0.38, 0.16, x); p.torsoY = lerp(0.34, -0.78, e);
      p.torsoZ = -0.54 * e; p.pivotY = -0.54 * e; p.hipsY += 0.07 * e;
      p.shRX = lerp(-0.95, 0.0, e); p.elRX = lerp(-2.28, -0.45, x);
      p.shLX = lerp(-0.95, -1.35, e); p.elLX = lerp(-2.18, -2.35, x); p.headX = 0.20 - 0.18 * e; break;
    case 'teep': {
      const chamber = Math.sin(clamp(e, 0, 1) * Math.PI); /* knee lifts, then hip thrusts through */
      p.hipLX = lerp(-0.28, -1.42, e); p.kneeL = lerp(0.34, 0.05, x) + chamber * (1 - x) * 1.25;
      p.torsoX = lerp(0.16, -0.16, e); p.torsoY = lerp(0.34, 0.10, e);
      p.hipsZ = 0.12 * e; p.hipsY += 0.03 * e;
      p.shLX = lerp(-0.95, -0.35, e); p.elLX = lerp(-2.18, -1.1, x);
      p.shRX = lerp(-0.95, -1.15, e); p.elRX = lerp(-2.28, -2.4, x);
      break;
    }
  }
  return p;
}
function applyPose(m, p) {
  m.hips.position.y = p.hipsY; m.body.position.z = p.hipsZ;
  m.torso.rotation.set(p.torsoX, p.torsoY, p.torsoZ);
  m.head.rotation.x = p.headX;
  m.shL.rotation.set(p.shLX, 0, p.shLZ); m.elL.rotation.x = p.elLX;
  m.shR.rotation.set(p.shRX, 0, p.shRZ); m.elR.rotation.x = p.elRX;
  m.hipL.rotation.set(p.hipLX, 0, p.hipLZ); m.kneeL.rotation.x = p.kneeL;
  m.hipR.rotation.set(p.hipRX, 0, p.hipRZ); m.kneeR.rotation.x = p.kneeR;
  m.facing.rotation.y = m.baseFacingY + p.pivotY;
  m.tilt.rotation.z = p.leanZ; m.tilt.rotation.x = p.fallX;
}

/* ---------------- fighters & fight state ---------------- */
function makeFighter(isPlayer, cfg) {
  return { isPlayer, cfg, hp: 100, maxHp: 100, stamina: 100, leg: 100,
    action: null, buffered: [], bufferedEvade: null, blocking: false, blockHeld: false, blockStart: -9,
    dodgeT: 0, dodgeDir: 0, duckT: 0, hitT: 0, staggerT: 0, downT: 0,
    knockdowns: 0, score: 0, combo: 0, comboT: 0, history: [],
    counterT: 0, rising: false, fallP: 0, aiT: 0.55, aiState: 'idle', teleT: 0, teleMove: null, feinting: false,
    hitMove: null, hitMax: 0.3, guardBreakT: 0, breathPhase: Math.random() * 6, circleDir: 1,
    defenseCd: 0, parryT: 0,
    x: 0, baseX: 0, recoil: 0, dead: false, won: false, lastDodgeDir: 0, sameDodge: 0 };
}
let P = makeFighter(true, PLAYER_CFG);
let O = makeFighter(false, L.OPPONENTS[0]);

const G = {
  screen: 'menu', paused: false, oppIndex: 0, oppCfg: L.OPPONENTS[0],
  endless: false, streak: 0, round: 1, timer: 60, phase: 'idle',
  phaseT: 0, distance: 2.0, time: 0, timeScale: 1, slowmoT: 0,
  shake: 0, camPush: 0, hitStopT: 0, fovKick: 0, flashBoost: 0, faceoff: false, camArcT: 0, baseFov: 60,
  count: 0, countT: 0, downFighter: null,
  mash: 0, result: null, hintStep: 0, frameAvg: 16, qualityLevel: 0,
  stats: { landed: 0, taken: 0, bestCombo: 0, counters: 0 }, playerMoves: [], lastPlayerMoveT: -9
};

function fighterMesh(f) { return f.isPlayer ? playerMesh : oppMesh; }
function opponentOf(f) { return f.isPlayer ? O : P; }

function resetFighter(f, cfg, hp) {
  const keep = f.isPlayer;
  Object.assign(f, makeFighter(keep, cfg));
  f.hp = f.maxHp = hp;
}
function startFight(oppCfg, oppIndex, endless, streak) {
  G.oppCfg = oppCfg; G.oppIndex = oppIndex; G.endless = !!endless; G.streak = streak || 0;
  scene.remove(oppMesh.root);
  oppMesh = buildBoxer(oppCfg); oppMesh.baseFacingY = 0; scene.add(oppMesh.root);
  playerMesh.baseFacingY = Math.PI;
  resetFighter(P, PLAYER_CFG, 100);
  resetFighter(O, oppCfg, oppCfg.hp);
  P.baseX = -0.30; O.baseX = 0.08; P.x = P.baseX; O.x = O.baseX;
  G.round = 1; G.timer = 60; G.distance = 2.05; G.phase = 'banner'; G.phaseT = 2.3;
  G.faceoff = true; G.hitStopT = 0; G.fovKick = 0; G.flashBoost = 0.7;
  G.result = null; G.downFighter = null; G.timeScale = 1; G.slowmoT = 0;
  G.stats = { landed: 0, taken: 0, bestCombo: 0, counters: 0 }; G.playerMoves = [];
  G.hintStep = save.seenHelp ? 99 : 0;
  showScreen(null);
  $('hud').classList.remove('hidden'); $('controls').classList.remove('hidden');
  $('o-name').textContent = oppCfg.name;
  banner('وجهًا لوجه… الجولة 1', 1900); AudioSys.ensure(); AudioSys.swell();
  updateHUD();
}

/* extension curve: fast out, brief hold, direct return (no rebound) */
function extensionAt(action) {
  const total = action.startup + action.active + action.recover;
  const p = clamp(action.t / total, 0, 1);
  const outEnd = action.startup / total, holdEnd = (action.startup + action.active) / total;
  if (p < outEnd) {
    const u = p / outEnd; /* wind-up dip, then snap out to impact.
       Starts from the telegraph pose (-0.42) or guard (0): no pop. */
    const startE = action.fromTele ? -0.42 : 0;
    return u < 0.22 ? lerp(startE, -0.42, Math.sin(u / 0.22 * Math.PI / 2))
                    : lerp(-0.42, 1, easeOutCubic((u - 0.22) / 0.78)); /* snap out */
  }
  if (p < holdEnd) return 1;
  const r = (p - holdEnd) / (1 - holdEnd);
  return 1 - (r < 0.45 ? easeOut(r / 0.45) * 0.72 : 0.72 + easeInOut((r - 0.45) / 0.55) * 0.28);
}
function startMove(f, move) {
  const m = L.MOVES[move];
  const speedMul = (f.isPlayer ? 1 : f.cfg.speed) *
    L.legSpeedFactor(f.leg) * L.staminaSpeedFactor(f.stamina);
  const flow = L.flowRecoverMul(f.history, move);
  f.action = { move, t: 0, struck: false, fromTele: !!f.fromTele,
    startup: m.startup / speedMul, active: m.active / speedMul,
    recover: m.recover * flow / speedMul };
  f.stamina = clamp(f.stamina - m.stamina, 0, 100);
  f.history.push(move); if (f.history.length > 4) f.history.shift();
  f.blocking = false;
  if (move === 'jab' || move === 'cross') G.distance = Math.max(0.95, G.distance - 0.09);
  else if (move !== 'teep') G.distance = Math.max(1.05, G.distance - 0.05);
  if (!f.isPlayer) { /* player may react-block/check */
    maybePlayerAutoReact(move);
  } else {
    maybeOpponentReact(move);
  }
}
function tryMove(f, move) {
  if (G.phase !== 'fight' || G.paused || f.dead || f.downT > 0 || f.staggerT > 0) return false;
  if (f.action) { if (f.buffered.length < 3) f.buffered.push(move); return true; } /* input queue: combos chain as pressed */
  if (f.dodgeT > 0 || f.duckT > 0) { if (f.buffered.length < 3) f.buffered.push(move); return true; }
  startMove(f, move); return true;
}
function doDodge(f, dir) { /* dir -1 screen-left, +1 screen-right */
  if (G.phase !== 'fight' || G.paused || f.dead || f.downT > 0) return;
  if (f.action) { f.bufferedEvade = { type: 'dodge', dir }; return; }
  const dur = 0.34 / (L.legSpeedFactor(f.leg) * L.staminaSpeedFactor(f.stamina));
  f.dodgeT = dur; f.dodgeDur = dur; f.dodgeDir = dir;
  f.stamina = clamp(f.stamina - 4, 0, 100); f.blocking = false;
  if (f.isPlayer) {
    if (dir === f.lastDodgeDir) f.sameDodge++; else { f.sameDodge = 0; f.lastDodgeDir = dir; }
  }
}
function doDuck(f) {
  if (G.phase !== 'fight' || G.paused || f.dead || f.downT > 0) return;
  if (f.action) { f.bufferedEvade = { type: 'duck' }; return; }
  f.duckT = f.duckDur = 0.34; f.blocking = false; f.stamina = clamp(f.stamina - 3, 0, 100);
}
function setBlock(f, on) {
  f.blockHeld = on;
  if (!on) { f.blocking = false; return; }
  if (f.dead || f.downT > 0 || G.paused) { f.blocking = false; return; }
  if (!f.blocking && !f.action && f.dodgeT <= 0 && f.duckT <= 0) {
    f.blocking = true; f.blockStart = G.time;
  }
}
function clearTransient(f) {
  f.action = null; f.buffered = []; f.bufferedEvade = null; f.pendingDefense = null;
  f.blocking = false; f.teleMove = null; f.teleT = 0; f.feinting = false; f.defenseCd = 0; f.parryT = 0;
}

/* Defensive AI: reads the player's strike and answers like a fighter —
   slip, duck, parry, block, check, step out — with human delay and
   imperfection. Spamming one button teaches him; feints (strikes thrown
   from out of range) can draw his defense and leave him open. */
function maybeOpponentReact(move) {
  if (G.phase !== 'fight' || O.cfg.noReact) return;
  G.playerMoves.push(move); if (G.playerMoves.length > 8) G.playerMoves.shift();
  let streak = 0;
  for (let i = G.playerMoves.length - 1; i >= 0 && G.playerMoves[i] === move; i--) streak++;
  if (O.teleMove && O.counterT > 0) { O.teleMove = null; O.counterT = 0; } /* abandons counter to defend */
  if (O.action || O.teleMove || O.downT > 0 || O.staggerT > 0 || O.dodgeT > 0 || O.duckT > 0) return;
  const m = L.MOVES[move];
  const inRange = G.distance <= m.range + 0.22;
  const comboPressure = G.time - G.lastPlayerMoveT < 0.55 && streak <= 1;
  G.lastPlayerMoveT = G.time;
  const chance = L.defenseChance(O.cfg, move, {
    sameMoveStreak: streak - 1, stamina: O.stamina, hpFrac: O.hp / O.maxHp,
    onCooldown: O.defenseCd > 0, comboPressure });
  /* out-of-range strikes are feints: he bites sometimes, then he's open.
     Defense is scheduled in GAME time (not setTimeout) so the reaction
     delay is honest relative to the strike's startup at any frame rate. */
  if (!inRange) {
    if (Math.random() < chance * 0.55)
      O.pendingDefense = { t: 0.09 + Math.random() * 0.14, move, feint: true };
    return;
  }
  if (Math.random() >= chance) return; /* didn't read it — eats the shot */
  const tiredMul = O.stamina < 30 ? 1.45 : 1;
  O.pendingDefense = { t: m.startup * (0.25 + Math.random() * 0.5) * tiredMul, move, feint: false };
}
function executeDefense(pd) {
  const m = L.MOVES[pd.move];
  if (G.phase !== 'fight' || O.action || O.teleMove || O.downT > 0 || O.staggerT > 0 ||
      O.dodgeT > 0 || O.duckT > 0) return;
  if (pd.feint) {
    O.defenseCd = 0.75; /* drawn defense = punish window */
    if (m.height === 'low') { setBlock(O, true); O.aiHoldBlock = 0.4; }
    else doDodge(O, Math.random() < 0.5 ? -1 : 1);
    return;
  }
  O.defenseCd = 0.55 + Math.random() * 0.4; /* can't defend everything: combos get through */
  O.stamina = clamp(O.stamina - 3, 0, 100);
  const skill = O.cfg.defense || 0.3;
  const wrong = Math.random() < (1 - skill) * 0.28; /* wrong read sometimes */
  const r = Math.random();
  if (wrong) { /* e.g. ducks into a low kick, checks a cross */
    if (m.height === 'low') doDuck(O);
    else { setBlock(O, true); O.aiHoldBlock = 0.35; }
    return;
  }
  if (m.height === 'low') {
    if (r < 0.55) { setBlock(O, true); O.aiHoldBlock = 0.26; }        /* check */
    else if (r < 0.82) { G.distance = clamp(G.distance + 0.36, 0.95, 2.6); O.x += (Math.random() < 0.5 ? -0.16 : 0.16); } /* step out */
    else doDodge(O, Math.random() < 0.5 ? -1 : 1);
  } else if (pd.move === 'teep') {
    if (r < 0.6) doDodge(O, Math.random() < 0.5 ? -1 : 1);            /* sidestep the push */
    else { setBlock(O, true); O.aiHoldBlock = 0.2; O.parryT = 0.4; }
  } else if (m.height === 'body') {
    if (r < 0.5) { setBlock(O, true); O.aiHoldBlock = 0.24; }
    else if (r < 0.8) { G.distance = clamp(G.distance + 0.34, 0.95, 2.6); }
    else doDodge(O, Math.random() < 0.5 ? -1 : 1);
  } else { /* high: slip / duck / parry / step back */
    if (r < 0.42) doDodge(O, Math.random() < 0.5 ? -1 : 1);           /* slip */
    else if (r < 0.66) doDuck(O);
    else if (r < 0.88) { setBlock(O, true); O.aiHoldBlock = 0.2; O.parryT = 0.45; } /* parry */
    else G.distance = clamp(G.distance + 0.34, 0.95, 2.6);
  }
}
function maybePlayerAutoReact() { /* player reacts manually — skill */ }

function strikeImpact(att, move) {
  const def = opponentOf(att), m = L.MOVES[move];
  if (G.phase !== 'fight' || def.downT > 0 || def.dead) return; /* no hitting a downed fighter */
  let dodging = def.dodgeT > 0.01;
  /* later opponents read repeated same-direction dodges */
  if (!att.isPlayer && dodging && P.sameDodge >= 2 && Math.random() < (O.cfg.feint || 0)) {
    dodging = false; banner('قرأ مراوغتك!', 700);
  }
  const out = L.resolveStrike(move,
    { stamina: att.stamina, counter: att.counterT > 0 },
    { blocking: def.blocking, blockAge: G.time - def.blockStart,
      dodging, ducking: def.duckT > 0.01 },
    G.distance, att.isPlayer ? 1 : att.cfg.power);
  const defMesh = fighterMesh(def), attMesh = fighterMesh(att);
  const hitPos = new THREE.Vector3();
  const limbObj = move === 'jab' ? attMesh.fistL : move === 'cross' ? attMesh.fistR
    : move === 'teep' ? attMesh.footL : attMesh.footR;
  limbObj.getWorldPosition(hitPos);

  if (out.result === 'whiff' || out.result === 'dodged' || out.result === 'ducked') {
    AudioSys.whiff(move === 'headkick' || move === 'bodykick');
    if (!att.isPlayer && (out.result === 'dodged' || out.result === 'ducked') && G.phase === 'fight') {
      P.counterT = 1.25; flashCounter();
    }
    if (att.isPlayer && (out.result === 'dodged' || out.result === 'ducked') && G.phase === 'fight') {
      /* he slipped it — now he counters, like a real fighter */
      O.counterT = 1.1;
      if (!O.action && !O.teleMove && Math.random() < 0.35 + (O.cfg.defense || 0.3) * 0.55) {
        O.teleMove = Math.random() < 0.6 ? 'cross' : 'lowkick';
        O.teleT = 0.13; O.feinting = false;
      }
    }
    if (att.isPlayer) P.combo = 0;
    return;
  }
  if (out.checked) {
    att.leg = clamp(att.leg - out.attLegDmg, 0, 100);
    att.staggerT = Math.max(att.staggerT, 0.35); att.recoil = 0.6;
    spawnBurst(hitPos, 12, 1.9, 0xfde68a); AudioSys.checkSnd();
    G.hitStopT = Math.max(G.hitStopT, 0.045); G.flashBoost = Math.max(G.flashBoost, 0.5);
    if (def.isPlayer) { banner('تشيك! 🦵', 800); G.stats.counters++; }
    if (att.isPlayer) { banner('صدّ ركلتك!', 800); vibrate(40); }
    updateHUD(); return;
  }
  if (out.result === 'blocked' && def.parryT > 0) def.aiHoldBlock = Math.min(def.aiHoldBlock || 0, 0.06); /* parry drops: follow-up can land */
  def.hp = clamp(def.hp - out.dmg, 0, def.maxHp);
  def.leg = clamp(def.leg - out.legDmg, 0, 100);
  def.stamina = clamp(def.stamina - out.defStaminaDrain, 0, 100);
  G.distance = clamp(G.distance + out.push, 0.95, 2.6);
  const heavy = move === 'headkick' || move === 'bodykick' || out.counter;
  const dir = new THREE.Vector3(def.x - att.x, 0, (def.isPlayer ? 1 : -1)).normalize();
  if (out.result === 'hit') {
    def.hitT = def.hitMax = heavy ? 0.46 : 0.28; def.hitMove = move;
    def.recoil = heavy ? 1 : 0.6;
    if (def.action && (heavy || move === 'teep')) def.action = null; /* interrupted */
    if (def.teleMove) { def.teleMove = null; def.teleT = 0; }
    /* sweat spray off the struck part, hit-stop freeze, FOV kick */
    spawnBurst(hitPos, heavy ? 34 : 18, heavy ? 3.1 : 2.1, 0xdbeafe, dir);
    AudioSys.hit(heavy, clamp(out.dmg / 14, 0.3, 1.25));
    G.hitStopT = Math.max(G.hitStopT, heavy ? 0.065 : 0.028);
    G.fovKick = Math.max(G.fovKick, heavy ? 3.2 : 1.2);
    G.shake = Math.max(G.shake, heavy ? 0.17 : 0.07);
    if (heavy) { G.flashBoost = Math.max(G.flashBoost, 0.8); AudioSys.swell(); }
    if (out.counter) { G.camPush = 1; if (heavy) G.slowmoT = Math.max(G.slowmoT, 0.22); }
    att.combo++; att.comboT = 2.5;
    att.score += out.dmg + (out.counter ? 6 : 0);
    if (att.isPlayer) {
      G.stats.landed++; G.stats.bestCombo = Math.max(G.stats.bestCombo, att.combo);
      if (out.counter) G.stats.counters++;
      showCombo(att.combo); vibrate(heavy ? [35, 25, 55] : 18);
      hintAdvance(move);
    } else { G.stats.taken++; vibrate(heavy ? [70, 30, 110] : 45); flashScreen(heavy ? 0.22 : 0.10); }
    if (move === 'teep') AudioSys.roar(false);
  } else { /* blocked: guard absorbs, heavy shots knock it aside */
    spawnBurst(hitPos, 9, 1.5, 0xfde68a, dir); AudioSys.blockSnd();
    def.recoil = Math.max(def.recoil, heavy ? 0.55 : 0.28);
    if (heavy) { def.guardBreakT = 0.32; G.hitStopT = Math.max(G.hitStopT, 0.04); }
    if (!def.isPlayer && def.parryT > 0 && G.phase === 'fight') { /* parried: counter */
      def.parryT = 0; O.counterT = 1.0;
      if (!O.action && !O.teleMove && Math.random() < 0.7) {
        O.teleMove = 'jab'; O.teleT = 0.12; O.feinting = false;
      }
    }
    if (att.isPlayer) vibrate(heavy ? 22 : 10);
  }
  att.counterT = 0;
  updateHUD();
  if (def.hp <= 0 && G.phase === 'fight') knockdown(def);
}

function knockdown(f) {
  f.knockdowns++; clearTransient(f); clearTransient(opponentOf(f)); f.fallP = 0; f.rising = false;
  opponentOf(f).score += 15;
  G.downFighter = f; G.phase = 'count'; G.count = 0; G.countT = 0; G.mash = 0;
  f.downT = 999;
  G.slowmoT = 0.95; G.camPush = 1.4; G.shake = 0.22; G.camArcT = 1.9; G.flashBoost = 1;
  AudioSys.roar(true); AudioSys.hit(true);
  banner('سقوط! 💥', 1100);
  flashScreen(0.3); vibrate([80, 40, 120]);
  updateHUD();
}
function endFight(winner, reason) {
  G.phase = 'over'; G.result = { winner, reason };
  P.won = winner === 'player'; O.won = winner === 'opponent';
  if (winner === 'player') { AudioSys.roar(true); }
  setTimeout(() => showResult(winner, reason), 1600);
}

/* ---------------- opponent AI ---------------- */
function pickWeighted(weights) {
  let total = 0; for (const k in weights) total += weights[k];
  let r = Math.random() * total;
  for (const k in weights) { r -= weights[k]; if (r <= 0) return k; }
  return 'jab';
}
function updateAI(dt) {
  if (G.phase !== 'fight' || O.downT > 0 || O.dead) return;
  if (O.aiHoldBlock > 0) { O.aiHoldBlock -= dt; if (O.aiHoldBlock <= 0) O.blocking = false; }
  if (O.teleMove) {
    O.teleT -= dt;
    if (O.teleT <= 0) {
      const mv = O.teleMove; O.teleMove = null;
      if (O.feinting) {
        O.feinting = false;
        O.teleMove = pickWeighted(O.cfg.weights);
        O.teleT = O.cfg.telegraph * 0.55;
      } else if (!O.action && O.staggerT <= 0) { O.fromTele = true; startMove(O, mv); O.fromTele = false; }
    }
    return;
  }
  if (O.action || O.staggerT > 0 || O.dodgeT > 0 || O.duckT > 0) return;
  O.aiT -= dt;
  /* distance management */
  const hurt = O.hp < O.maxHp * 0.3, playerHurt = P.hp < 38 || P.stamina < 25;
  let desired = O.cfg.style.includes('ساق') ? 1.7 : 1.4;
  if (playerHurt) desired -= 0.12;            /* smells blood: presses in */
  if (hurt && O.stamina < 35) desired += 0.25; /* hurt + tired: buys space */
  if (G.distance > desired + 0.18) G.distance = Math.max(desired, G.distance - dt * 0.95 * O.cfg.speed);
  else if (G.distance < desired - 0.4) G.distance += dt * 0.55;
  /* circle for angles instead of standing on a rail */
  if (Math.random() < dt * 0.25) O.circleDir *= -1;
  const circle = Math.sin(G.time * 0.65) * 0.16 * O.circleDir;
  O.x += (P.x + 0.38 + circle - O.x) * Math.min(1, dt * 2.6);
  if (O.aiT > 0) return;
  const tired = O.stamina < 25;
  O.aiT = (tired ? 0.55 : L.AI_IDLE_BASE) / O.cfg.aggression * (0.65 + Math.random() * 0.7);
  if (playerHurt) O.aiT *= 0.62; /* pressure after hurting the player */
  const roll = Math.random();
  if (G.distance > 2.1) { /* too far: close in or long kick */
    if (roll < 0.4) { O.teleMove = roll < 0.2 ? 'teep' : 'lowkick'; O.teleT = O.cfg.telegraph; }
    return;
  }
  if (hurt && roll < 0.16) { doDodge(O, Math.random() < 0.5 ? -1 : 1); G.distance += 0.18; return; }
  if (roll < 0.08 && O.stamina > 30) { doDodge(O, Math.random() < 0.5 ? -1 : 1); return; }
  if (roll < 0.14) { setBlock(O, true); O.aiHoldBlock = 0.45; return; }
  let mv = pickWeighted(O.cfg.weights);
  if (G.distance > L.MOVES[mv].range) mv = G.distance > 2.0 ? 'teep' : 'lowkick';
  if (O.stamina < L.MOVES[mv].stamina + 8) mv = 'jab';
  O.feinting = Math.random() < (O.cfg.feint || 0);
  O.teleMove = mv; O.teleT = O.cfg.telegraph * (0.9 + Math.random() * 0.3);
  /* combo follow-up */
  O.comboLeft = Math.max(0, (O.cfg.combo || 1) - 1);
}
function aiComboFollow() {
  if (O.comboLeft > 0 && G.phase === 'fight' && O.hp > 0 && Math.random() < 0.75) {
    O.comboLeft--;
    O.teleMove = pickWeighted(O.cfg.weights);
    O.teleT = Math.max(0.10, O.cfg.telegraph * 0.28); /* combo flows, no reset pause */
    O.feinting = false;
  }
}

/* ---------------- per-fighter update + pose ---------------- */
function updateFighter(f, dt) {
  const m = fighterMesh(f);
  /* timers */
  if (f.dodgeT > 0) f.dodgeT -= dt;
  if (f.duckT > 0) f.duckT -= dt;
  if (f.hitT > 0) f.hitT -= dt;
  if (f.staggerT > 0) f.staggerT -= dt;
  if (f.counterT > 0) f.counterT -= dt;
  if (f.guardBreakT > 0) f.guardBreakT -= dt;
  if (f.defenseCd > 0) f.defenseCd -= dt;
  if (f.parryT > 0) f.parryT -= dt;
  if (f.comboT > 0) { f.comboT -= dt; if (f.comboT <= 0) f.combo = 0; }
  f.recoil = Math.max(0, f.recoil - dt * 3.2);
  /* stamina regen (not while blocking/attacking) */
  if (!f.action && !f.blocking && f.downT <= 0)
    f.stamina = clamp(f.stamina + dt * (f.dodgeT > 0 || f.duckT > 0 ? 4 : 11), 0, 100);
  if (f.blockHeld && !f.blocking && !f.action && f.dodgeT <= 0 && f.duckT <= 0 &&
      f.downT <= 0 && !f.dead && G.phase === 'fight') {
    f.blocking = true; f.blockStart = G.time;
  }
  if (f.blocking) f.stamina = clamp(f.stamina - dt * 5, 0, 100);
  if (f.blocking && f.stamina <= 0) f.blocking = false;

  /* action progression */
  if (f.action) {
    const a = f.action; a.t += dt;
    if (!a.struck && a.t >= a.startup) { a.struck = true; strikeImpact(f, a.move); }
    /* cancel window: a buffered follow-up interrupts the tail of recovery,
       early for flow combinations — chains feel like one combination */
    if (f.action && a.struck && (f.buffered.length || f.bufferedEvade)) {
      const frac = f.buffered.length ? L.cancelFrac(f.history, f.buffered[0]) : 0.45;
      if (a.t >= a.startup + a.active + a.recover * frac) a.t = a.startup + a.active + a.recover;
    }
    if (f.action && a.t >= a.startup + a.active + a.recover) {
      f.action = null;
      if (f.bufferedEvade && G.phase === 'fight') {
        const ev = f.bufferedEvade; f.bufferedEvade = null;
        if (ev.type === 'dodge') doDodge(f, ev.dir); else doDuck(f);
      } else if (f.buffered.length && G.phase === 'fight') { startMove(f, f.buffered.shift()); }
      else if (!f.isPlayer) aiComboFollow();
    }
  } else if (f.buffered.length && f.dodgeT <= 0 && f.duckT <= 0 && G.phase === 'fight') {
    startMove(f, f.buffered.shift());
  }

  /* ---- pose ---- */
  /* face the opponent exactly, so strikes travel straight at the target */
  const opp = opponentOf(f);
  m.baseFacingY = Math.atan2(opp.x - f.x, (f.isPlayer ? -1 : 1) * Math.max(0.6, G.distance));
  const p = basePose();
  const fatigue = clamp(1 - f.stamina / 100, 0, 1);
  const bounceAmp = f.downT > 0 ? 0 : 0.036 * L.legSpeedFactor(f.leg) * (1 - fatigue * 0.55);
  const bounceFreq = 7.4 - fatigue * 2.4; /* fresh fighters spring, tired ones plod */
  const bounce = Math.abs(Math.sin(G.time * bounceFreq + (f.isPlayer ? 0 : 1.7))) * bounceAmp;
  p.hipsY += bounce;
  const limp = (100 - f.leg) / 100;
  if (limp > 0.35 && f.downT <= 0) { /* visible limp */
    p.hipsY -= Math.max(0, Math.sin(G.time * bounceFreq)) * 0.045 * limp;
    p.leanZ += 0.06 * limp; p.kneeR += 0.15 * limp;
  }
  if (f.won) {
    p.shLX = -2.95; p.shRX = -2.95; p.elLX = -0.25; p.elRX = -0.25;
    p.hipsY += Math.abs(Math.sin(G.time * 6)) * 0.07; p.headX = -0.25;
  } else if (f.downT > 0) {
    const fall = clamp((f.fallP || 0), 0, 1);
    p.fallX = (f.isPlayer ? 1 : -1) * fall * Math.PI / 2 * 0.96;
    p.hipsY = lerp(0.98, 0.22, fall);
    p.shLX = lerp(-0.92, -2.4, fall); p.shRX = lerp(-0.92, -0.4, fall);
    p.elLX = -0.4; p.elRX = -0.3; p.kneeL = 0.5; p.kneeR = 0.25;
    p.torsoX = lerp(0.14, 0, fall);
  } else if (f.action) {
    const total = f.action.startup + f.action.active + f.action.recover;
    movePose(f.action.move, extensionAt(f.action), p);
    p._phase = f.action.t / total;
  } else if (f.teleMove) {
    const w = clamp(1 - f.teleT / Math.max(0.01, f.cfg.telegraph || 0.45), 0, 1);
    movePose(f.teleMove, -0.42 * easeOut(w), p);
  } else if (f.blocking) {
    p.shLX = -1.08; p.shLZ = 0.38; p.elLX = -2.35;
    p.shRX = -1.08; p.shRZ = -0.38; p.elRX = -2.4;
    p.headX = 0.28; p.hipsY -= 0.05; p.torsoX = 0.22;
    if (G.time - f.blockStart < 0.3) p.kneeL += 0.85, p.hipLX = -0.75; /* check-ready leg raise */
  } else if (f.duckT > 0) {
    const d = Math.sin(clamp(1 - f.duckT / (f.duckDur || 0.34), 0, 1) * Math.PI);
    p.hipsY -= 0.36 * d; p.torsoX += 0.5 * d; p.kneeL += 0.8 * d; p.kneeR += 0.8 * d;
    p.headX += 0.2 * d;
  } else if (f.staggerT > 0) {
    p.leanZ += Math.sin(G.time * 13) * 0.13; p.shLX = -0.35; p.shRX = -0.3;
    p.elLX = -0.8; p.elRX = -0.7; p.headX = 0.35;
  }
  if (f.dodgeT > 0 && f.downT <= 0) {
    const d = Math.sin(clamp(1 - f.dodgeT / (f.dodgeDur || 0.42), 0, 1) * Math.PI);
    p.leanZ += (f.isPlayer ? 1 : -1) * f.dodgeDir * 0.34 * d;
    p.hipsY -= 0.09 * d; p.torsoZ += f.dodgeDir * 0.2 * d;
  }
  if (f.recoil > 0 && f.downT <= 0) {
    p.torsoX -= 0.34 * f.recoil; p.headX -= 0.45 * f.recoil; p.hipsZ -= 0.08 * f.recoil;
  }
  /* impact reaction by target: head snap / body fold / leg buckle */
  if (f.hitT > 0 && f.downT <= 0 && f.hitMove) {
    const hp2 = clamp(f.hitT / (f.hitMax || 0.3), 0, 1), h = L.MOVES[f.hitMove].height;
    if (h === 'high') { p.headX -= 0.62 * hp2; p.torsoY += 0.34 * hp2; p.torsoX -= 0.22 * hp2; }
    else if (h === 'body') { p.torsoX += 0.52 * hp2; p.hipsY -= 0.10 * hp2; p.headX += 0.3 * hp2; p.elLX -= 0.5 * hp2; p.elRX -= 0.5 * hp2; }
    else { p.kneeL += 0.85 * hp2; p.hipsY -= 0.14 * hp2; p.leanZ += 0.16 * hp2; p.torsoX += 0.2 * hp2; }
  }
  if (f.guardBreakT > 0 && f.downT <= 0) { /* guard knocked aside */
    const gb = clamp(f.guardBreakT / 0.32, 0, 1);
    p.shLX += 0.75 * gb; p.shLZ += 0.55 * gb; p.shRX += 0.75 * gb; p.shRZ -= 0.55 * gb;
    p.elLX += 0.9 * gb; p.elRX += 0.9 * gb; p.headX -= 0.25 * gb;
  }
  /* fatigue truth: guard sinks, chin rises, chest heaves as stamina falls */
  if (!f.action && f.downT <= 0 && !f.won) {
    const drop = clamp((55 - f.stamina) / 55, 0, 1) * 0.38;
    p.shLX += drop; p.shRX += drop; p.elLX += drop * 0.7; p.elRX += drop * 0.7;
    p.headX -= drop * 0.35; p.torsoX += drop * 0.12;
  }
  const breath = Math.sin(G.time * (2.1 + fatigue * 3.4) + f.breathPhase);
  if (m.chest) { const bs = 1 + breath * (0.012 + fatigue * 0.035); m.chest.scale.set(1.18 * bs, 0.92, 0.74 * bs); }
  if (!f.action && f.downT <= 0) p.torsoX += breath * (0.008 + fatigue * 0.03);
  applyPose(m, p);

  /* ---- placement ---- */
  const dist = G.phase === 'corner'
    ? lerp(G.distance, 2.55, easeInOut(clamp((5 - G.phaseT) / 1.6, 0, 1))) : G.distance;
  let x = f.x, z = f.isPlayer ? 0.62 : 0.62 - dist;
  if (f.action) { /* step in with the strike so the limb visibly connects */
    const STEP = { jab: 0.50, cross: 0.54, lowkick: 0.62, bodykick: 0.62, headkick: 0.62, teep: 0.52 };
    const ext = clamp(extensionAt(f.action), 0, 1);
    z += (f.isPlayer ? -1 : 1) * ext * (STEP[f.action.move] || 0.3);
    x += (opp.x - f.x) * ext * 0.38; /* step onto the facing axis: limb meets target */
  }
  if (f.dodgeT > 0) {
    const d = Math.sin(clamp(1 - f.dodgeT / (f.dodgeDur || 0.34), 0, 1) * Math.PI);
    x += f.dodgeDir * 0.52 * d;
  }
  if (f.recoil > 0 && f.downT <= 0) z += (f.isPlayer ? 1 : -1) * f.recoil * 0.16; /* stagger step */
  m.root.position.set(x, CANVAS_Y, z);
  m.blob.material.opacity = f.downT > 0 ? 0.16 : 0.26;
  /* telegraph glow */
  if (!f.isPlayer) {
    const on = !!f.teleMove && G.phase === 'fight';
    teleRing.position.set(x, CANVAS_Y + 0.02, z);
    teleRing.material.opacity += ((on ? 0.95 : 0) - teleRing.material.opacity) * Math.min(1, dt * 14);
    const s = on ? 1 + Math.sin(G.time * 18) * 0.08 : 1;
    teleRing.scale.set(s, s, 1);
    m.gloveMat.emissive = m.gloveMat.emissive || new THREE.Color(0);
    m.gloveMat.emissive.setHex(on ? 0xb45309 : 0x000000);
  }
}

/* ---------------- HUD / banners ---------------- */
function updateHUD() {
  $('p-hp').style.width = clamp(P.hp / P.maxHp * 100, 0, 100) + '%';
  $('o-hp').style.width = clamp(O.hp / O.maxHp * 100, 0, 100) + '%';
  $('p-st').style.width = P.stamina + '%'; $('o-st').style.width = O.stamina + '%';
  $('p-leg').style.width = P.leg + '%'; $('o-leg').style.width = O.leg + '%';
  $('p-kd').textContent = P.knockdowns ? 'سقوط ×' + P.knockdowns : '';
  $('o-kd').textContent = O.knockdowns ? 'سقوط ×' + O.knockdowns : '';
  $('round-label').textContent = 'الجولة ' + G.round + (G.endless ? ' · سلسلة ' + (G.streak + 1) : '');
  document.querySelectorAll('#round-pips i').forEach((el, i) =>
    el.classList.toggle('on', i < G.round));
}
let bannerTimer = null;
function banner(text, ms) {
  const b = $('banner'); b.textContent = text; b.classList.remove('hidden');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.add('hidden'), ms || 1000);
}
let comboTimer = null;
function showCombo(n) {
  if (n < 3) return;
  const c = $('combo');
  c.textContent = n >= 8 ? 'وحش! كومبو ×' + n + ' 🔥' : n >= 5 ? 'رائع! كومبو ×' + n : 'كومبو ×' + n + '!';
  c.classList.remove('hidden');
  clearTimeout(comboTimer); comboTimer = setTimeout(() => c.classList.add('hidden'), 1100);
  if (n >= 5) AudioSys.roar(false);
}
let counterTimer = null;
function flashCounter() {
  const c = $('counter-flash'); c.classList.remove('hidden');
  clearTimeout(counterTimer); counterTimer = setTimeout(() => c.classList.add('hidden'), 650);
}
function flashScreen(a) {
  const f = $('flash'); f.style.transition = 'none'; f.style.opacity = a;
  requestAnimationFrame(() => { f.style.transition = 'opacity .35s'; f.style.opacity = 0; });
}
const HINTS = ['اضغط «لكمة يسار» ثم «لكمة يمين» 👊', 'الحين «ركلة ساق» — كومبو كيك بوكسينغ كامل 🦵',
  'لما يلمع الخصم بيضرب — راوغ ◀ ▶ أو اصدّ!', 'بعد المراوغة اضرب بسرعة = كونتر!'];
function hintAdvance() {
  if (G.hintStep >= HINTS.length) { $('hint').classList.add('hidden'); return; }
  G.hintStep++;
  if (G.hintStep >= HINTS.length) {
    $('hint').classList.add('hidden'); save.seenHelp = true; persist();
  } else { $('hint').textContent = HINTS[G.hintStep]; $('hint').classList.remove('hidden'); }
}
function showHint() {
  if (G.hintStep < HINTS.length) {
    $('hint').textContent = HINTS[G.hintStep]; $('hint').classList.remove('hidden');
  }
}

/* ---------------- screens ---------------- */
const SCREENS = ['menu', 'select', 'intro', 'help', 'settings', 'pause', 'result'];
function showScreen(name) {
  G.screen = name || 'fight';
  SCREENS.forEach(s => $('screen-' + s).classList.toggle('hidden', s !== name));
  if (name) { $('hud').classList.add('hidden'); $('controls').classList.add('hidden'); }
  if (name === 'menu') refreshMenu();
  if (name === 'select') refreshSelect();
  if (name === 'settings') refreshSettings();
}
function refreshMenu() {
  $('menu-stats').textContent = 'فوز ' + save.wins + ' · خسارة ' + save.losses +
    (save.endlessBest ? ' · أفضل سلسلة لانهائية: ' + save.endlessBest : '');
  const eb = $('btn-endless');
  eb.disabled = !save.endlessUnlocked;
  $('endless-note').textContent = save.endlessUnlocked ? '' : '(اهزم السبعة أولًا 🔒)';
  const next = Math.min(6, save.beaten.length);
  $('btn-start').textContent = save.beaten.length >= 7 ? 'العب ضد الملك 👑' :
    'ابدأ القتال — ضد ' + L.OPPONENTS[next].name;
}
function refreshSelect() {
  const grid = $('opp-grid'); grid.innerHTML = '';
  L.OPPONENTS.forEach((o, i) => {
    const locked = i + 1 > save.unlocked;
    const card = document.createElement('button');
    card.className = 'opp-card' + (locked ? ' locked' : '');
    const hex = '#' + o.shorts.toString(16).padStart(6, '0');
    card.innerHTML = '<div class="opp-swatch" style="background:' + hex + '"></div>' +
      '<div class="nm">' + (locked ? '؟؟؟' : o.name) + '</div>' +
      '<div class="st">' + (locked ? 'اهزم اللي قبله عشان يفتح' : o.style) + '</div>' +
      '<div class="meta">' + (locked ? '🔒 مقفل' : o.record) +
      (save.beaten.includes(i) ? ' · <span class="done">مهزوم ✓</span>' : '') + '</div>';
    if (!locked) card.addEventListener('click', () => showIntro(i));
    grid.appendChild(card);
  });
}
let pendingOpp = 0;
function showIntro(i) {
  pendingOpp = i;
  const o = L.OPPONENTS[i];
  $('intro-name').textContent = o.name;
  $('intro-style').textContent = o.style;
  $('intro-record').textContent = 'سجله: ' + o.record;
  const bars = v => '▰'.repeat(Math.round(clamp(v, 0, 5))) + '▱'.repeat(5 - Math.round(clamp(v, 0, 5)));
  $('intro-stats').innerHTML =
    '<div>القوة<b>' + bars(o.power * 3.4) + '</b></div>' +
    '<div>السرعة<b>' + bars(o.speed * 3.2) + '</b></div>' +
    '<div>التحمل<b>' + bars(o.hp / 32) + '</b></div>' +
    '<div>الدفاع<b>' + bars((o.block + o.check) * 4.5) + '</b></div>';
  showScreen('intro');
}
function refreshSettings() {
  $('tgl-sound').setAttribute('aria-pressed', String(save.sound));
  $('tgl-vibration').setAttribute('aria-pressed', String(save.vibration));
}
function showResult(winner, reason) {
  if (G.phase !== 'over') return;
  const won = winner === 'player';
  $('result-title').textContent = won ? 'فوز! 🏆' : winner === 'draw' ? 'تعادل' : 'خسارة';
  $('result-title').style.color = won ? '#fbbf24' : '#f4f4f5';
  let sub = reason === 'ko' ? 'بالضربة القاضية!' : reason === 'decision' ? 'بقرار الحكام بالنقاط' : '';
  if (G.endless) sub += (sub ? ' · ' : '') + 'السلسلة: ' + (won ? G.streak + 1 : G.streak) +
    ' · الأفضل: ' + save.endlessBest;
  else if (won && G.oppIndex < 6) sub += ' — فتحت خصم جديد: ' + L.OPPONENTS[G.oppIndex + 1].name;
  else if (won && G.oppIndex === 6) sub += ' — أنت البطل! فتح الوضع اللانهائي 🔥';
  $('result-sub').textContent = sub;
  $('result-stats').innerHTML = 'ضربات وصلت: ' + G.stats.landed + ' · تلقيت: ' + G.stats.taken +
    '<br>أفضل كومبو: ×' + Math.max(1, G.stats.bestCombo) + ' · كونترات: ' + G.stats.counters +
    '<br>نقاطك ' + Math.round(P.score) + ' — نقاطه ' + Math.round(O.score);
  $('btn-next').textContent = G.endless ? (won ? 'الخصم التالي في السلسلة' : 'حاول من جديد') :
    won && G.oppIndex < 6 ? 'الخصم التالي: ' + L.OPPONENTS[G.oppIndex + 1].name : 'العب مرة ثانية';
  $('controls').classList.add('hidden');
  showScreen('result');
  /* keep HUD visible behind result */
  $('hud').classList.remove('hidden');
}
function recordResult(winner) {
  if (winner === 'player') {
    save = L.applyWin(save, G.endless ? null : G.oppIndex, G.endless ? G.streak + 1 : null);
  } else if (winner === 'opponent') {
    save.losses++;
    if (G.endless) save.endlessBest = Math.max(save.endlessBest, G.streak);
  }
  persist();
}

/* ---------------- input ---------------- */
const ctlButtons = Array.from(document.querySelectorAll('.ctl'));
const ACTIONS = {
  jab: () => tryMove(P, 'jab'), cross: () => tryMove(P, 'cross'),
  lowkick: () => tryMove(P, 'lowkick'), bodykick: () => tryMove(P, 'bodykick'),
  headkick: () => tryMove(P, 'headkick'), teep: () => tryMove(P, 'teep'),
  dodgeL: () => doDodge(P, -1), dodgeR: () => doDodge(P, 1),
  duck: () => doDuck(P)
};
ctlButtons.forEach(btn => {
  const act = btn.dataset.act;
  const down = e => {
    e.preventDefault(); AudioSys.ensure();
    try { btn.setPointerCapture(e.pointerId); } catch (err) {}
    btn.classList.add('pressed');
    if (G.phase === 'count' && G.downFighter === P) G.mash++;
    if (act === 'block') setBlock(P, true);
    else if (ACTIONS[act]) ACTIONS[act]();
  };
  const up = e => {
    e.preventDefault(); btn.classList.remove('pressed');
    if (act === 'block') setBlock(P, false);
  };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('contextmenu', e => e.preventDefault());
});
/* gestures on canvas: tap sides punch, swipe dodge/duck/teep, hold block */
let gesture = null;
canvas.addEventListener('pointerdown', e => {
  AudioSys.ensure();
  gesture = { x: e.clientX, y: e.clientY, t: performance.now(), hold: null };
  gesture.hold = setTimeout(() => { if (gesture) { setBlock(P, true); gesture.blocked = true; } }, 260);
  if (G.phase === 'corner') skipCorner();
  if (G.phase === 'count' && G.downFighter === P) G.mash++;
});
canvas.addEventListener('pointermove', e => {
  if (!gesture || gesture.done) return;
  const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
  if (Math.abs(dx) > 42 || Math.abs(dy) > 42) {
    clearTimeout(gesture.hold); gesture.done = true;
    if (gesture.blocked) { setBlock(P, false); gesture.blocked = false; }
    if (Math.abs(dx) > Math.abs(dy)) doDodge(P, dx > 0 ? 1 : -1);
    else if (dy > 0) doDuck(P);
    else tryMove(P, 'teep');
  }
});
canvas.addEventListener('pointerup', e => {
  if (!gesture) return;
  clearTimeout(gesture.hold);
  if (gesture.blocked) setBlock(P, false);
  else if (!gesture.done && performance.now() - gesture.t < 250 && G.phase === 'fight')
    tryMove(P, e.clientX < innerWidth / 2 ? 'jab' : 'cross');
  gesture = null;
});
canvas.addEventListener('pointercancel', () => {
  if (gesture) { clearTimeout(gesture.hold); if (gesture.blocked) setBlock(P, false); gesture = null; }
});
const KEYS = { j: 'jab', k: 'cross', u: 'lowkick', i: 'bodykick', o: 'headkick', l: 'teep' };
addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'p' || k === 'escape') { togglePause(); return; }
  if (G.phase === 'count' && G.downFighter === P) G.mash++;
  if (KEYS[k]) tryMove(P, KEYS[k]);
  else if (k === 'a' || k === 'arrowleft') doDodge(P, -1);
  else if (k === 'd' || k === 'arrowright') doDodge(P, 1);
  else if (k === 's' || k === 'arrowdown') doDuck(P);
  else if (k === 'w' || k === 'arrowup') tryMove(P, 'teep');
  else if (k === ' ') { e.preventDefault(); setBlock(P, true); }
});
addEventListener('keyup', e => { if (e.key === ' ') setBlock(P, false); });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

/* UI wiring */
function togglePause() {
  if (!['fight', 'banner', 'corner'].includes(G.phase)) return;
  G.paused = !G.paused;
  if (G.paused) { $('screen-pause').classList.remove('hidden'); }
  else { $('screen-pause').classList.add('hidden'); }
}
$('btn-pause').addEventListener('click', togglePause);
$('btn-resume').addEventListener('click', togglePause);
$('btn-restart').addEventListener('click', () => {
  G.paused = false; $('screen-pause').classList.add('hidden');
  startFight(G.oppCfg, G.oppIndex, G.endless, G.streak);
});
$('btn-quit').addEventListener('click', () => {
  G.paused = false; G.phase = 'idle'; $('screen-pause').classList.add('hidden');
  setupAttract(); showScreen('menu');
});
$('btn-start').addEventListener('click', () => {
  AudioSys.ensure();
  showIntro(save.beaten.length >= 7 ? 6 : Math.min(6, save.beaten.length));
});
$('btn-select').addEventListener('click', () => showScreen('select'));
$('btn-endless').addEventListener('click', () => {
  if (!save.endlessUnlocked) return;
  startFight(L.endlessOpponent(0), -1, true, 0);
});
$('btn-help').addEventListener('click', () => showScreen('help'));
$('btn-settings').addEventListener('click', () => showScreen('settings'));
$('btn-fight').addEventListener('click', () => startFight(L.OPPONENTS[pendingOpp], pendingOpp, false, 0));
document.querySelectorAll('[data-back]').forEach(b =>
  b.addEventListener('click', () => showScreen('menu')));
$('tgl-sound').addEventListener('click', () => {
  save.sound = !save.sound; persist(); refreshSettings();
  if (save.sound) { AudioSys.ensure(); AudioSys.bell(); }
  else if (AudioSys.ctx) { AudioSys.ctx.close(); AudioSys.ctx = null; AudioSys.crowdGain = null; }
});
$('tgl-vibration').addEventListener('click', () => {
  save.vibration = !save.vibration; persist(); refreshSettings(); vibrate(30);
});
$('btn-reset').addEventListener('click', () => {
  if (confirm('متأكد؟ بينمسح كل تقدمك.')) {
    save = L.parseSave(null); persist(); refreshSettings(); banner('انمسح التقدم', 900);
  }
});
$('btn-rematch').addEventListener('click', () =>
  startFight(G.oppCfg, G.oppIndex, G.endless, G.endless ? 0 : G.streak));
$('btn-result-menu').addEventListener('click', () => { G.phase = 'idle'; setupAttract(); showScreen('menu'); });
$('btn-next').addEventListener('click', () => {
  if (G.endless) {
    const s = G.result && G.result.winner === 'player' ? G.streak + 1 : 0;
    startFight(L.endlessOpponent(s), -1, true, s);
  } else if (G.result && G.result.winner === 'player' && G.oppIndex < 6) {
    showIntro(G.oppIndex + 1);
  } else startFight(G.oppCfg, G.oppIndex, false, 0);
});
function skipCorner() { if (G.phase === 'corner') G.phaseT = Math.min(G.phaseT, 0.01); }
function setupAttract() {
  scene.remove(oppMesh.root);
  oppMesh = buildBoxer(L.OPPONENTS[Math.min(6, save.beaten.length)]);
  oppMesh.baseFacingY = 0; scene.add(oppMesh.root);
  playerMesh.baseFacingY = Math.PI;
  resetFighter(P, PLAYER_CFG, 100);
  resetFighter(O, L.OPPONENTS[0], 100);
  P.baseX = -0.30; O.baseX = 0.08; P.x = P.baseX; O.x = O.baseX;
  G.distance = 2.3;
}

/* ---------------- fight flow update ---------------- */
function updateFlow(dt) {
  if (O.pendingDefense && G.phase === 'fight') {
    O.pendingDefense.t -= dt;
    if (O.pendingDefense.t <= 0) { const pd = O.pendingDefense; O.pendingDefense = null; executeDefense(pd); }
  }
  if (G.phase === 'banner') {
    G.phaseT -= dt;
    if (G.faceoff) /* fighters walk to striking range during the stare-down */
      G.distance = lerp(G.distance, 1.5, Math.min(1, dt * 1.4));
    if (G.phaseT <= 0) {
      G.phase = 'fight'; G.faceoff = false; G.distance = 1.5;
      banner('قاتل! 🥊', 700); AudioSys.bell(); showHint();
    }
  } else if (G.phase === 'fight') {
    G.timer -= dt;
    if (G.timer <= 0) {
      G.timer = 0; AudioSys.bell();
      if (G.round >= 3) {
        const w = L.decisionWinner(P.score, O.score);
        recordResult(w); endFight(w, 'decision');
      } else {
        G.phase = 'corner'; G.phaseT = 5;
        banner('نهاية الجولة ' + G.round + ' — استراحة', 1600);
        clearTransient(P); clearTransient(O);
        P.stamina = clamp(P.stamina + 45, 0, 100); O.stamina = clamp(O.stamina + 45, 0, 100);
        P.leg = clamp(P.leg + 12, 0, 100); O.leg = clamp(O.leg + 12, 0, 100);
        P.hp = clamp(P.hp + 6, 0, P.maxHp); O.hp = clamp(O.hp + 6, 0, O.maxHp);
        updateHUD();
      }
    }
    /* player steps in if too far and idle */
    if (G.distance > 1.9 && !P.action) G.distance = Math.max(1.5, G.distance - dt * 1.05);
    updateAI(dt);
  } else if (G.phase === 'corner') {
    G.phaseT -= dt;
    if (G.phaseT <= 0) {
      G.round++; G.timer = 60; G.distance = 1.5; G.phase = 'banner'; G.phaseT = 1.2;
      P.x = P.baseX; O.x = O.baseX;
      banner('الجولة ' + G.round, 1100); updateHUD();
    }
  } else if (G.phase === 'count') {
    const f = G.downFighter;
    if (f.rising) {
      f.fallP = clamp(f.fallP - dt * 1.9, 0, 1);
      if (f.fallP <= 0) {
        const outcome = L.knockdownOutcome(f.knockdowns);
        f.hp = outcome.getUpHp; f.downT = 0; f.rising = false; f.staggerT = 0.6;
        f.stamina = clamp(f.stamina + 25, 0, 100);
        G.phase = 'fight'; G.distance = 1.65; G.downFighter = null;
        banner(f.isPlayer ? 'قمت! كمّل يا بطل 💪' : 'قام! انتبه', 1000);
        AudioSys.roar(false); updateHUD();
      }
    } else f.fallP = clamp((f.fallP || 0) + dt * 1.6, 0, 1);
    G.countT += dt;
    const interval = f.isPlayer ? Math.max(0.32, 0.58 - G.mash * 0.02) : 0.58;
    if (G.countT >= interval) {
      G.countT = 0; G.count++;
      const cn = $('count-num');
      cn.textContent = G.count; cn.classList.remove('hidden');
      AudioSys.countBeep();
      const outcome = L.knockdownOutcome(f.knockdowns);
      const riseAt = outcome.ko ? 10 : 6 + (f.knockdowns - 1);
      if (G.count >= riseAt) {
        cn.classList.add('hidden');
        if (outcome.ko) {
          f.dead = true;
          const winner = f.isPlayer ? 'opponent' : 'player';
          recordResult(winner); endFight(winner, 'ko');
        } else if (!f.rising) {
          f.rising = true; /* stand up over ~0.55s, no teleport */
        }
      }
    }
  }
  const t = Math.max(0, Math.ceil(G.timer));
  $('timer').textContent = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  $('timer').style.color = G.timer < 10 && G.phase === 'fight' ? '#f87171' : '#fff';
  /* button cooldown states (only touch DOM when it changes) */
  const busy = !!P.action || P.downT > 0 || G.phase !== 'fight';
  if (busy !== G._busyShown) {
    G._busyShown = busy;
    ctlButtons.forEach(btn => btn.classList.toggle('cooling', busy && btn.dataset.act !== 'block'));
  }
}

/* ---------------- resize / quality ---------------- */
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, pixelRatioCap));
  renderer.setSize(w, h);
  camera.aspect = w / h;
  G.baseFov = camera.aspect < 0.9 ? 60 : camera.aspect > 1.6 ? 64 : 52;
  camera.fov = G.baseFov + (G.fovKick || 0);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
function autoQuality(frameMs) {
  G.frameAvg = G.frameAvg * 0.95 + frameMs * 0.05;
  if (G.frameAvg > 24 && G.qualityLevel < 2) {
    G.qualityLevel++;
    pixelRatioCap = G.qualityLevel === 1 ? 1.35 : 1.1;
    if (G.qualityLevel === 2) keyLight.castShadow = false;
    resize(); G.frameAvg = 16;
  }
}

/* ---------------- main loop ---------------- */
let lastT = performance.now(), running = true;
document.addEventListener('visibilitychange', () => {
  running = !document.hidden;
  if (running) lastT = performance.now();
});
function frame(now) {
  requestAnimationFrame(frame);
  if (!running) return;
  const frameMs = now - lastT;
  let dt = Math.min(0.1, frameMs / 1000); lastT = now;
  autoQuality(frameMs);
  if (G.slowmoT > 0) G.slowmoT -= dt;
  const targetScale = G.slowmoT > 0 ? 0.26 : 1;
  G.timeScale += (targetScale - G.timeScale) * Math.min(1, dt * 7); /* smooth ramp, no jump */
  let sdt = (G.paused || G.qaFreeze) ? 0 : dt * G.timeScale;
  if (G.hitStopT > 0 && !G.paused) { G.hitStopT -= dt; sdt *= 0.07; } /* impact freeze */
  G.time += sdt;
  if (!G.paused) {
    updateFlow(sdt);
    updateFighter(P, sdt); updateFighter(O, sdt);
    updateParticles(sdt);
    crowd.material.opacity = 0.72 + Math.sin(G.time * 2.3) * 0.10 + G.flashBoost * 0.18;
    G.flashBoost = Math.max(0, G.flashBoost - dt * 0.55);
    flashes.material.opacity = Math.random() < 0.05 + G.flashBoost * 0.35 ? 0.95
      : Math.max(0, flashes.material.opacity - dt * 6);
    dust.rotation.y += dt * 0.016; dust.position.y = Math.sin(G.time * 0.22) * 0.08;
    G._hudT = (G._hudT || 0) + dt;
    if (G._hudT > 0.08 && ['fight', 'banner', 'corner', 'count'].includes(G.phase)) {
      G._hudT = 0; updateHUD();
    }
  }
  /* camera: over player's shoulder, offset right; menu = slow drift */
  const portrait = camera.aspect < 0.9;
  let camPos, look;
  if (G.screen === 'fight' || G.phase !== 'idle') {
    const push = G.camPush; G.camPush = Math.max(0, G.camPush - dt * 1.6);
    /* living camera: gentle drift following the exchange, never hiding buttons */
    const driftX = Math.sin(G.time * 0.42) * 0.07 + (O.x - 0.08) * 0.35;
    const driftY = Math.sin(G.time * 0.58) * 0.035;
    /* base angle: LEFT of the player's character, pushed further left so
       both fighters, the gap and incoming strikes read clearly */
    camPos = new THREE.Vector3((portrait ? -3.72 : -3.95) + push * 0.5 + driftX, (portrait ? 2.04 : 2.02) + driftY,
      (portrait ? 2.02 : 2.62) - push * 0.4);
    look = new THREE.Vector3(0.28 + (O.x - 0.08) * 0.4, portrait ? 1.22 : 1.16, -0.38);
    if (G.faceoff && G.phase === 'banner') { /* intro sweep: side profile -> over-shoulder */
      const u = easeInOut(clamp(1 - G.phaseT / 2.3, 0, 1));
      camPos.set(lerp(-4.15, camPos.x, u), lerp(1.8, camPos.y, u), lerp(1.35, camPos.z, u));
      look.set(lerp(-0.1, look.x, u), lerp(1.55, look.y, u), lerp(-0.3, look.z, u));
    } else if (G.phase === 'corner') { /* corner shot between rounds */
      camPos.set(-2.5, 2.05, 3.5); look.set(0.1, 1.25, -0.4);
    } else if (G.camArcT > 0) { /* knockdown/KO arc around the fallen fighter */
      G.camArcT -= dt;
      const u = easeInOut(clamp(1 - G.camArcT / 1.9, 0, 1));
      const cx = G.downFighter ? G.downFighter.x : 0;
      /* arc stays on the player's left, clear of the apron geometry */
      camPos.set(cx - 3.15 + u * 1.15, 2.0 - u * 0.3, 2.35 - u * 0.55);
      look.set(cx, 1.0, G.downFighter && G.downFighter.isPlayer ? 0.62 : 0.62 - G.distance);
    } else if (G.phase === 'over' && P.won) { /* low dramatic victory angle */
      camPos.set(-1.35, 1.42, 3.55); look.set(P.x, 1.75, 0.62);
    }
  } else {
    const a = Math.sin(G.time * 0.07) * 0.35;
    camPos = new THREE.Vector3(Math.sin(a) * 7.8, 3.6, Math.cos(a) * 7.8);
    look = new THREE.Vector3(0, 1.35, 0);
  }
  if (G.shake > 0.001) {
    camPos.x += (Math.random() - 0.5) * G.shake;
    camPos.y += (Math.random() - 0.5) * G.shake;
    G.shake *= Math.pow(0.0018, dt); /* fast direct decay, no rebound */
  }
  if (G.qaCam) { camPos.set(G.qaCam.x, G.qaCam.y, G.qaCam.z); look.set(G.qaCam.lx, G.qaCam.ly, G.qaCam.lz); }
  camera.position.lerp(camPos, Math.min(1, dt * (G.qaCam ? 20 : G.faceoff || G.camArcT > 0 ? 3.2 : 5)));
  camera.lookAt(look);
  if (G.fovKick > 0.01) { /* heavy-impact FOV punch, direct decay */
    G.fovKick *= Math.pow(0.0001, dt);
    camera.fov = G.baseFov + G.fovKick; camera.updateProjectionMatrix();
  } else if (camera.fov !== G.baseFov) { camera.fov = G.baseFov; camera.updateProjectionMatrix(); }
  renderer.render(scene, camera);
}
setupAttract();
showScreen('menu');
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* QA hooks (used by tests/screenshots; harmless in production) */
window.NG7B_QA = {
  state: () => ({ screen: G.screen, phase: G.phase, round: G.round, timer: G.timer,
    distance: G.distance, pHp: P.hp, oHp: O.hp, pSt: P.stamina, oSt: O.stamina,
    pLeg: P.leg, oLeg: O.leg, pAction: P.action && P.action.move,
    oAction: O.action && O.action.move, oTele: O.teleMove, oTeleT: O.teleT, pBlocking: P.blocking,
    pDodge: P.dodgeT > 0, pDuck: P.duckT > 0, counter: P.counterT > 0,
    pCombo: P.combo, pKD: P.knockdowns, oKD: O.knockdowns, count: G.count,
    result: G.result, unlocked: save.unlocked, endlessUnlocked: save.endlessUnlocked,
    timeScale: G.timeScale, hitStop: G.hitStopT, fov: camera.fov, faceoff: G.faceoff }),
  startFight: i => startFight(L.OPPONENTS[i || 0], i || 0, false, 0),
  startEndless: s => startFight(L.endlessOpponent(s || 0), -1, true, s || 0),
  skipBanner: () => { if (G.phase === 'banner') { G.phaseT = 0; } },
  move: m => tryMove(P, m),
  dodge: d => doDodge(P, d), duck: () => doDuck(P), block: on => setBlock(P, on),
  oppMove: m => { O.teleMove = null; startMove(O, m); },
  oppTelegraph: (m, t) => { O.teleMove = m; O.teleT = t || 0.5; },
  setHp: (p, o) => { if (p != null) { P.hp = p; P.maxHp = Math.max(P.maxHp, p); } if (o != null) { O.hp = o; O.maxHp = Math.max(O.maxHp, o); } updateHUD(); },
  setDistance: d => { G.distance = d; },
  setTimer: t => { G.timer = t; },
  setStamina: (p, o) => { if (p != null) P.stamina = p; if (o != null) O.stamina = o; },
  freezeAI: v => { O.aiT = v ? 9999 : 0.5; },
  noReact: () => { O.cfg = Object.assign({}, O.cfg, { block: 0, check: 0, feint: 0, noReact: true }); },
  setLeg: (p, o) => { if (p != null) P.leg = p; if (o != null) O.leg = o; updateHUD(); },
  screenPos: () => {
    const proj = obj => { const v = new THREE.Vector3(); obj.getWorldPosition(v); v.project(camera);
      return { x: +v.x.toFixed(3), y: +v.y.toFixed(3) }; };
    return { oppHead: proj(oppMesh.head), oppRoot: proj(oppMesh.root),
             playerHead: proj(playerMesh.head), playerRoot: proj(playerMesh.root) };
  },
  limbGap: () => { /* striking limb -> target part distance, world units */
    const f = P.action ? P : O.action ? O : null;
    if (!f) return null;
    const att = fighterMesh(f), def = fighterMesh(opponentOf(f)), mv = f.action.move;
    const limb = mv === 'jab' ? att.fistL : mv === 'cross' ? att.fistR
      : mv === 'teep' ? att.footL : att.footR;
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    limb.getWorldPosition(a);
    if (mv.endsWith('kick')) { const k = new THREE.Vector3();
      att.kneeR.getWorldPosition(k); a.lerp(k, 0.45); }
    (L.MOVES[mv].height === 'low' ? def.hipL : L.MOVES[mv].height === 'body' ? def.torso : def.head)
      .getWorldPosition(b);
    if (L.MOVES[mv].height === 'low') { const k2 = new THREE.Vector3();
      def.kneeL.getWorldPosition(k2); b.lerp(k2, 0.5); }
    if (mv === 'bodykick') b.y += 0.32;
    return { move: mv, gap: +a.distanceTo(b).toFixed(3) };
  },
  impactPose: (move, who) => { /* freeze at full extension for screenshots */
    const f = who === 'opp' ? O : P;
    f.action = null; startMove(f, move);
    f.action.t = f.action.startup; f.action.struck = true;
    G.qaFreeze = true;
  },
  setCam: (x, y, z, lx, ly, lz) => { G.qaCam = x == null ? null : { x, y, z, lx, ly, lz }; },
  defLog: () => G.defLog || [],
  world: () => { const v = o => { const t = new THREE.Vector3(); o.getWorldPosition(t);
      return [+t.x.toFixed(2), +t.y.toFixed(2), +t.z.toFixed(2)]; };
    return { pRoot: v(playerMesh.root), pFistL: v(playerMesh.fistL), pFistR: v(playerMesh.fistR),
      pHead: v(playerMesh.head), oRoot: v(oppMesh.root), oHead: v(oppMesh.head),
      pYaw: +playerMesh.facing.rotation.y.toFixed(2), oYaw: +oppMesh.facing.rotation.y.toFixed(2) }; },
  timings: () => ({ jab: L.moveTotal('jab'), cross: L.moveTotal('cross'),
    lowkick: L.moveTotal('lowkick'), headkick: L.moveTotal('headkick'),
    chain3: L.chainTime(['jab', 'cross', 'lowkick']),
    aiPer10: L.aiAttacksPer10(G.oppCfg) }),
  comboPose: () => { /* mid-combination freeze: cross landing, opponent snapping */
    P.action = null; startMove(P, 'cross');
    P.action.t = P.action.startup; P.action.struck = true;
    O.hitT = O.hitMax = 0.28; O.hitMove = 'cross'; O.recoil = 0.85; P.combo = 2;
    const hp = new THREE.Vector3(); oppMesh.head.getWorldPosition(hp);
    spawnBurst(hp, 26, 2.8, 0xdbeafe, new THREE.Vector3(0.2, 0, -1).normalize());
    G.qaFreeze = true;
  },
  poseFreeze: (kind) => {
    if (kind === 'telegraph') { O.teleMove = 'cross'; O.teleT = 0.12; }
    if (kind === 'dodgeL') { P.dodgeT = P.dodgeDur = 0.42; P.dodgeDir = -1; P.dodgeT = 0.21; }
    if (kind === 'dodgeR') { P.dodgeT = P.dodgeDur = 0.42; P.dodgeDir = 1; P.dodgeT = 0.21; }
    if (kind === 'block') { P.blocking = true; P.blockStart = G.time; }
    if (kind === 'counter') { P.action = null; startMove(P, 'headkick');
      P.action.t = P.action.startup; P.action.struck = true;
      O.hitT = O.hitMax = 0.46; O.hitMove = 'headkick'; O.recoil = 1; P.counterT = 1; }
    if (kind === 'knockdown') { O.downT = 999; O.fallP = 0.92; G.downFighter = O;
      G.phase = 'count'; G.camArcT = 0.95; G.slowmoT = 1.4; }
    if (kind === 'victory') { P.won = true; G.phase = 'over'; }
    G.qaFreeze = true;
  },
  unfreeze: () => { G.qaFreeze = false; },
  save: () => JSON.parse(JSON.stringify(save)),
  setSave: s => { save = L.parseSave(s); persist(); refreshMenu(); }
};
const qaParam = new URLSearchParams(location.search).get('qa');
if (qaParam === 'fight') { startFight(L.OPPONENTS[0], 0, false, 0); }
