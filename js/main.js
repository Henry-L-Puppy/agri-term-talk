import * as THREE from "three";
import { EffectComposer } from "../vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../vendor/addons/postprocessing/OutputPass.js";
import { DATA, STEPS, NET, HUD, RELAY } from "./data.js";

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const REMOTE = qs.get("remote");
const isRemote = !!REMOTE;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const pad2 = (n) => String(n).padStart(2, "0");

// ---------------- 房间号 & 同步 ----------------
function makeCode() { const a = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; let s = ""; for (let i = 0; i < 4; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
let room = (REMOTE || qs.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
if (!room) { try { room = sessionStorage.getItem("room") || makeCode(); sessionStorage.setItem("room", room); } catch { room = makeCode(); } }
const TOPIC = "agri-term-talk/" + room;

let step = 0, trx = 0.12, try_ = 0, rx = trx, ry = try_;
let client = null, connected = false;
function setStatus(ok, text) {
  connected = ok;
  for (const id of ["rdot", "sdot"]) $(id)?.classList.toggle("ok", ok);
  if ($("rstat")) $("rstat").textContent = text;
}
function connect() {
  if (!window.mqtt) { setStatus(false, "中继脚本未加载，只能本机操作"); return; }
  try {
    client = mqtt.connect(RELAY, { clientId: "agri-" + Math.random().toString(16).slice(2, 10), reconnectPeriod: 3000, connectTimeout: 8000, clean: true });
  } catch { setStatus(false, "无法连接中继，只能本机操作"); return; }
  client.on("connect", () => {
    setStatus(true, isRemote ? "已连接 · 房间 " + room : "遥控就绪");
    if (!isRemote) client.subscribe(TOPIC);
    else send();
  });
  client.on("reconnect", () => setStatus(false, "重新连接中…"));
  client.on("offline", () => setStatus(false, "离线，只能本机操作"));
  client.on("error", () => setStatus(false, "中继连接失败，只能本机操作"));
  client.on("message", (_t, buf) => {
    if (isRemote) return;
    let d; try { d = JSON.parse(buf.toString()); } catch { return; }
    hideQR();
    const s = Number(d.step);
    if (Number.isInteger(s) && s >= 0 && s < STEPS.length && s !== step) go(s, true);
    if (Number.isFinite(d.rx)) trx = Math.max(-1.2, Math.min(1.2, d.rx));
    if (Number.isFinite(d.ry)) try_ = d.ry;
  });
}
let lastSend = 0;
function send(force) {
  if (!client || !connected) return;
  const t = performance.now(); if (!force && t - lastSend < 45) return; lastSend = t;
  client.publish(TOPIC, JSON.stringify({ step, rx: trx, ry: try_ }), { qos: 0, retain: true });
}

// ---------------- 文案 / 翻页 ----------------
function go(s, fromNet) {
  step = Math.max(0, Math.min(STEPS.length - 1, s));
  const S = STEPS[step];
  if ($("cnt")) $("cnt").textContent = pad2(step + 1) + " / " + pad2(STEPS.length);
  if ($("bars")) $("bars").innerHTML = STEPS.map((_, i) => `<i class="${i <= step ? "on" : ""}"></i>`).join("");
  if (isRemote) {
    $("rnum").textContent = pad2(step + 1) + " / " + pad2(STEPS.length);
    $("rtitle").textContent = S.title.replace(/\n/g, " ");
    $("rnotes").textContent = S.notes;
    $("prev").disabled = step === 0; $("next").disabled = step === STEPS.length - 1;
    if (!fromNet) send(true);
    return;
  }
  const st = $("story"); st.classList.add("out");
  setTimeout(() => {
    $("kick").textContent = S.kick; $("title").textContent = S.title; $("sub").textContent = S.sub;
    const nm = $("num"); nm.hidden = !S.num; if (S.num) countUp(nm, S.num);
    st.classList.remove("out");
  }, 380);
  if (step > 0) hideQR();
  if (scene) morph(S.shape);
}
function countUp(el, to) { const t0 = performance.now(); const f = (t) => { const k = Math.min(1, (t - t0) / 1400); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }

function bindDrag(el) {
  let p = null;
  el.addEventListener("pointerdown", (e) => { p = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); });
  el.addEventListener("pointermove", (e) => {
    if (!p) return;
    try_ += (e.clientX - p[0]) * 0.008; trx = Math.max(-1.2, Math.min(1.2, trx + (e.clientY - p[1]) * 0.006));
    p = [e.clientX, e.clientY]; send();
  });
  const end = () => { if (p) send(true); p = null; };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
}

// ---------------- 遥控端 ----------------
if (isRemote) {
  document.body.classList.add("rm");
  $("prev").onclick = () => go(step - 1);
  $("next").onclick = () => go(step + 1);
  bindDrag($("pad"));
  let sx = null;
  $("rnotes").addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; }, { passive: true });
  $("rnotes").addEventListener("touchend", (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 60) go(step + (dx < 0 ? 1 : -1)); sx = null; });
  go(0, true); connect();
}

// ---------------- 大屏：二维码 ----------------
function remoteURL() { return location.origin + location.pathname + "?remote=" + room; }
function showQR() {
  const box = $("qr"); if (!box || !window.qrcode) return;
  const q = qrcode(0, "M"); q.addData(remoteURL()); q.make();
  $("qrimg").innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  $("qrcode").textContent = "房间 " + room;
  box.hidden = false;
}
function hideQR() { const b = $("qr"); if (b) b.hidden = true; }

// ---------------- 3D ----------------
let scene, camera, renderer, composer, world, hero, field, flies, awns, scanRing, orbit, sat, grid;
let geo, cur, ccur, scur, tgt, ctgt, stgt, labelSet = [], labelEls = [], shapeNow = 0;
const N = 2600;
const C = { lime: [0.78, 0.9, 0.35], teal: [0.25, 0.7, 0.56], gold: [0.91, 0.72, 0.36], wheat: [0.95, 0.8, 0.45], dim: [0.12, 0.2, 0.17], leaf: [0.22, 0.48, 0.34] };
const rnd = (a, b) => a + Math.random() * (b - a);
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const GROUND = -3.2;

function stars(P, K, Z, from) {
  for (let i = from; i < N; i++) {
    const r = rnd(9, 15), th = rnd(0, 6.283), ph = Math.acos(rnd(-1, 1));
    P.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.6 + 2, r * Math.sin(ph) * Math.sin(th)], i * 3);
    K.set(C.dim.map((v) => v * rnd(0.6, 1.4)), i * 3); Z[i] = rnd(0.3, 0.7);
  }
}

// 真实感麦穗：穗轴 + 两侧互生小穗（每个 3 粒）+ 麦芒；茎秆带节；两片下垂叶片
const awnSeg = [];
function buildWheat() {
  const P = new Float32Array(N * 3), K = new Float32Array(N * 3), Z = new Float32Array(N); let i = 0;
  const rach = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.15, 0), new THREE.Vector3(0.05, 1.5, 0), new THREE.Vector3(0.38, 2.75, 0.02));
  const stem = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.1, GROUND, 0), new THREE.Vector3(-0.12, -1.4, 0), new THREE.Vector3(0, 0.15, 0));
  for (let k = 0; k < 360; k++, i++) {
    const t = k / 360, p = stem.getPoint(t), a = rnd(0, 6.283), r = 0.028 * (1 - t * 0.4);
    const node = [0.25, 0.5, 0.72].some((n) => Math.abs(t - n) < 0.008);
    P.set([p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r], i * 3);
    K.set(node ? C.wheat : mix(C.teal, C.gold, t * 0.8).map((v) => v * 0.75), i * 3); Z[i] = node ? 1.1 : 0.7;
  }
  const S = 22;
  for (let j = 0; j < S; j++) {
    const t = (j + 0.5) / S, p = rach.getPoint(t), tn = rach.getTangent(t).normalize();
    const side = j % 2 ? 1 : -1, sc = 0.72 + 0.32 * Math.sin(Math.PI * Math.min(1, t * 1.15));
    const ang = side * 0.62, d = new THREE.Vector3(tn.x * Math.cos(ang) - tn.y * Math.sin(ang), tn.x * Math.sin(ang) + tn.y * Math.cos(ang), 0).normalize();
    for (let g = 0; g < 3; g++) {
      const zf = (g - 1) * 0.075 * sc, along = 0.06 + g * 0.018;
      const c = p.clone().add(d.clone().multiplyScalar(along * sc)).add(new THREE.Vector3(0, 0, zf)).add(tn.clone().multiplyScalar(g * 0.02));
      for (let k = 0; k < 17 && i < N; k++, i++) {
        const u = rnd(-1, 1), th = rnd(0, 6.283), rr = Math.sqrt(1 - u * u) * Math.pow(Math.random(), 0.35);
        const q = c.clone().add(d.clone().multiplyScalar(u * 0.085 * sc));
        P.set([q.x + Math.cos(th) * rr * 0.045 * sc, q.y + Math.sin(th) * rr * 0.03 * sc, q.z + Math.sin(th + 1) * rr * 0.045 * sc], i * 3);
        K.set(mix(C.wheat, C.lime, t * 0.5).map((v) => v * rnd(0.38, 0.62)), i * 3); Z[i] = rnd(0.7, 1.0);
      }
      const tip = c.clone().add(d.clone().multiplyScalar(0.09 * sc));
      const ad = d.clone().lerp(tn, 0.78).normalize().add(new THREE.Vector3(rnd(-0.06, 0.06), 0, rnd(-0.08, 0.08))).normalize();
      awnSeg.push(tip, tip.clone().add(ad.multiplyScalar(rnd(0.55, 0.85) * (0.8 + t * 0.3))));
    }
  }
  for (const [y0, sd, len] of [[-1.9, 1, 2.3], [-0.85, -1, 2.0]]) {
    const s0 = stem.getPoint((y0 - GROUND) / (0.15 - GROUND));
    const dir = new THREE.Vector3(0.62 * sd, 0.7, 0.3 * sd).normalize();
    for (let k = 0; k < 300 && i < N; k++, i++) {
      const t = k / 300, w = 0.1 * Math.sin(Math.PI * Math.pow(t, 0.6)), side = rnd(-1, 1);
      const p = s0.clone().add(dir.clone().multiplyScalar(t * len)).add(new THREE.Vector3(0, -1.05 * t * t, 0));
      const tw = t * 2.2;
      P.set([p.x + side * w * Math.cos(tw) * 0.4, p.y + side * w * 0.3, p.z + side * w * Math.sin(tw)], i * 3);
      K.set(mix(C.leaf, C.teal, Math.abs(side) * 0.5).map((v) => v * rnd(0.7, 1.0)), i * 3); Z[i] = 0.6;
    }
  }
  stars(P, K, Z, i); return [P, K, Z];
}

function buildCloud() {
  const P = new Float32Array(N * 3), K = new Float32Array(N * 3), Z = new Float32Array(N); let i = 0;
  for (; i < DATA.pool; i++) {
    const y = 1 - 2 * (i + 0.5) / DATA.pool, r = Math.sqrt(1 - y * y), th = i * 2.39996, R = rnd(1.5, 2.5);
    P.set([Math.cos(th) * r * R, y * R + 0.2, Math.sin(th) * r * R], i * 3);
    const m = Math.random(); K.set(m < 0.1 ? C.wheat : m < 0.55 ? C.lime : C.teal, i * 3); Z[i] = rnd(1.1, 1.8);
  }
  for (; i < 1700; i++) {
    const a = rnd(0, 6.283), R = rnd(3.2, 5.5);
    P.set([Math.cos(a) * R, rnd(-0.12, 0.12) + 0.2 + Math.cos(a) * 0.5, Math.sin(a) * R], i * 3);
    K.set(mix(C.dim, C.teal, rnd(0, 0.5)), i * 3); Z[i] = rnd(0.4, 0.8);
  }
  stars(P, K, Z, i); return [P, K, Z];
}

let pillarLabels = [];
function buildPillars() {
  const P = new Float32Array(N * 3), K = new Float32Array(N * 3), Z = new Float32Array(N); let i = 0;
  pillarLabels = [];
  const L = DATA.f1Loose, base = -2.0, best = Math.max(...L.map((d) => d.v));
  L.forEach((d, j) => {
    const a = j / L.length * 6.283 + 0.25, R = 2.6, cx = Math.cos(a) * R, cz = Math.sin(a) * R, H = d.v * 4.6;
    const col = d.v === best ? C.lime : d.kind === "llm" ? C.teal : mix(C.gold, C.dim, 0.35);
    for (let k = 0; k < 190; k++, i++) {
      const top = k >= 160, y = top ? base + H + rnd(-0.03, 0.03) : base + Math.pow(Math.random(), 0.8) * H;
      P.set([cx + rnd(-0.15, 0.15), y, cz + rnd(-0.15, 0.15)], i * 3);
      K.set(top ? col.map((v) => Math.min(1, v * 1.25)) : col.map((v) => v * (0.45 + 0.5 * (y - base) / H)), i * 3); Z[i] = top ? 1.5 : 0.85;
    }
    pillarLabels.push({ text: d.name + "  " + d.v.toFixed(3), pos: new THREE.Vector3(cx, base + H + 0.35, cz), cls: d.v === best ? "hub" : d.kind });
  });
  for (; i < 1900; i++) {
    const a = rnd(0, 6.283), R = rnd(0.5, 3.6);
    P.set([Math.cos(a) * R, base - 0.02, Math.sin(a) * R], i * 3);
    K.set(mix(C.dim, C.teal, Math.random() * 0.35), i * 3); Z[i] = 0.45;
  }
  stars(P, K, Z, i); return [P, K, Z];
}

let netLabels = [];
function buildNet() {
  const P = new Float32Array(N * 3), K = new Float32Array(N * 3), Z = new Float32Array(N); let i = 0;
  const nodes = [{ n: NET.hub, c: "hub" }].concat(NET.tech.map((n) => ({ n, c: "tech" })), NET.agri.map((n) => ({ n, c: "agri" })), NET.scen.map((n) => ({ n, c: "agri" })));
  const pos = [new THREE.Vector3(0, 0.2, 0)];
  const ring = (arr, R, y0, off) => arr.forEach((_, j) => { const a = j / arr.length * 6.283 + off; pos.push(new THREE.Vector3(Math.cos(a) * R, y0 + Math.sin(j * 1.7) * 0.35, Math.sin(a) * R)); });
  ring(NET.tech, 2.3, 1.5, 0); ring(NET.agri, 2.5, -1.1, 0.4); ring(NET.scen, 3.6, 0.2, 0.8);
  const idx = (n) => nodes.findIndex((o) => o.n === n);
  const E = []; for (let j = 1; j <= NET.tech.length + NET.agri.length; j++) E.push([0, j]); NET.cross.forEach(([a, b]) => E.push([idx(a), idx(b)]));
  nodes.forEach((o, j) => {
    const cnt = o.c === "hub" ? 60 : 22, r = o.c === "hub" ? 0.17 : 0.075;
    for (let k = 0; k < cnt; k++, i++) {
      P.set([pos[j].x + rnd(-r, r), pos[j].y + rnd(-r, r), pos[j].z + rnd(-r, r)], i * 3);
      K.set(o.c === "hub" ? C.lime : o.c === "tech" ? C.teal : C.wheat, i * 3); Z[i] = o.c === "hub" ? 1.9 : 1.4;
    }
  });
  const per = Math.floor((N - i - 500) / E.length);
  E.forEach(([a, b]) => { for (let k = 0; k < per; k++, i++) { const p = pos[a].clone().lerp(pos[b], (k + 0.5) / per); P.set([p.x, p.y, p.z], i * 3); K.set((a === 0 ? C.lime : C.teal).map((v) => v * 0.62), i * 3); Z[i] = 0.62; } });
  netLabels = nodes.map((o, j) => ({ text: o.n, pos: pos[j].clone().add(new THREE.Vector3(0, 0.28, 0)), cls: o.c }));
  stars(P, K, Z, i); return [P, K, Z];
}

const pointVS = `attribute float size; attribute vec3 color; varying vec3 vC; uniform float uPR; uniform float uScan; uniform float uScanOn;
void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size*uPR*42.0/max(0.1,-mv.z);
 float s = uScanOn*smoothstep(0.22,0.0,abs(position.y-uScan)); vC = color*(1.0+s*1.6); gl_Position = projectionMatrix*mv; }`;
const pointFS = `varying vec3 vC; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; float a = pow(smoothstep(0.5,0.0,d),1.6); gl_FragColor = vec4(vC*a, a); }`;

const shapes = [];
function initGL() {
  renderer = new THREE.WebGLRenderer({ canvas: $("gl"), antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setClearColor(0x000000, 1);
  scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0x000000, 0.045);
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120); camera.position.set(0, 0.6, 9.6); camera.lookAt(0, 0.1, 0);
  world = new THREE.Group(); scene.add(world);
  hero = new THREE.Group(); hero.position.y = -0.35; world.add(hero);

  shapes.push(buildWheat(), buildCloud(), buildPillars(), buildNet());
  cur = shapes[0][0].slice(); ccur = shapes[0][1].slice(); scur = shapes[0][2].slice();
  [tgt, ctgt, stgt] = shapes[0];
  geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(cur, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(ccur, 3));
  geo.setAttribute("size", new THREE.BufferAttribute(scur, 1));
  const pm = new THREE.ShaderMaterial({ vertexShader: pointVS, fragmentShader: pointFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uPR: { value: renderer.getPixelRatio() }, uScan: { value: 0 }, uScanOn: { value: 1 } } });
  hero.add(new THREE.Points(geo, pm));

  // 麦芒
  const ag = new THREE.BufferGeometry().setFromPoints(awnSeg);
  awns = new THREE.LineSegments(ag, new THREE.LineBasicMaterial({ color: 0xe9c46a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  hero.add(awns);

  // 扫描环
  scanRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 0.985, 96), new THREE.MeshBasicMaterial({ color: 0xc8e65a, transparent: true, opacity: 0.7, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  scanRing.rotation.x = -Math.PI / 2; hero.add(scanRing);

  // 卫星轨道
  orbit = new THREE.Group(); orbit.position.y = 0.6; orbit.rotation.set(1.15, 0, 0.35); world.add(orbit);
  const oc = new THREE.EllipseCurve(0, 0, 3.4, 3.0, 0, 6.283).getPoints(160).map((p) => new THREE.Vector3(p.x, p.y, 0));
  orbit.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(oc), new THREE.LineDashedMaterial({ color: 0x3fb28f, transparent: true, opacity: 0.4, dashSize: 0.12, gapSize: 0.08 })));
  orbit.children[0].computeLineDistances();
  const oc2 = new THREE.EllipseCurve(0, 0, 4.3, 3.8, 0, 6.283).getPoints(160).map((p) => new THREE.Vector3(p.x, p.y, 0));
  const o2 = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(oc2), new THREE.LineBasicMaterial({ color: 0x3fb28f, transparent: true, opacity: 0.16 }));
  o2.rotation.z = 0.8; orbit.add(o2);
  sat = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 12), new THREE.MeshBasicMaterial({ color: 0xd8f07a })); orbit.add(sat);

  // 地面网格
  grid = new THREE.GridHelper(70, 70, 0x3fb28f, 0x1a2a23); grid.position.y = GROUND; grid.material.transparent = true; grid.material.opacity = 0.22; world.add(grid);

  // 麦田（随风摆动）
  const fp = [], fh = [];
  for (let s = 0; s < 420; s++) {
    const a = rnd(0, 6.283), R = rnd(3.6, 22), x = Math.cos(a) * R, z = Math.sin(a) * R - 2, H = rnd(2.2, 3.6), bend = rnd(-0.25, 0.25);
    let prev = [x, GROUND, z, 0];
    for (let k = 1; k <= 7; k++) { const t = k / 7, p = [x + bend * t * t, GROUND + H * t, z + bend * 0.4 * t * t, t]; fp.push(...prev.slice(0, 3), ...p.slice(0, 3)); fh.push(prev[3], t); prev = p; }
    for (let k = 0; k < 4; k++) { const t0 = 0.82 + k * 0.045, y = GROUND + H * t0, ox = x + bend * t0 * t0; fp.push(ox, y, z, ox + rnd(0.05, 0.12) * (k % 2 ? 1 : -1), y + 0.18, z); fh.push(t0, 1); }
  }
  const fg = new THREE.BufferGeometry(); fg.setAttribute("position", new THREE.Float32BufferAttribute(fp, 3)); fg.setAttribute("h", new THREE.Float32BufferAttribute(fh, 1));
  field = new THREE.LineSegments(fg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 } },
    vertexShader: `attribute float h; uniform float uTime; varying float vH; varying float vD; void main(){ vec3 p = position; float w = h*h; p.x += sin(uTime*1.1 + position.x*0.35 + position.z*0.2)*0.22*w; p.z += cos(uTime*0.8 + position.x*0.2)*0.1*w; vH = h; vec4 mv = modelViewMatrix*vec4(p,1.0); vD = -mv.z; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uFade; varying float vH; varying float vD; void main(){ vec3 c = mix(vec3(0.12,0.35,0.27), vec3(0.85,0.72,0.35), smoothstep(0.6,1.0,vH)); float f = exp(-vD*0.07) * smoothstep(4.0, 10.0, vD); gl_FragColor = vec4(c*(0.08+0.55*vH*vH)*f*uFade, 1.0); }` }));
  world.add(field);

  // 萤火 / 数据微粒
  const fl = 380, fpos = new Float32Array(fl * 3), fsp = new Float32Array(fl);
  for (let k = 0; k < fl; k++) { fpos.set([rnd(-14, 14), rnd(0, 9), rnd(-14, 8)], k * 3); fsp[k] = rnd(0.15, 0.55); }
  const flg = new THREE.BufferGeometry(); flg.setAttribute("position", new THREE.BufferAttribute(fpos, 3)); flg.setAttribute("sp", new THREE.BufferAttribute(fsp, 1));
  flies = new THREE.Points(flg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() } },
    vertexShader: `attribute float sp; uniform float uTime; uniform float uPR; varying float vA; void main(){ vec3 p = position; p.y = mod(position.y + uTime*sp, 9.0) - 3.2; p.x += sin(uTime*sp*2.0 + position.z)*0.3; vec4 mv = modelViewMatrix*vec4(p,1.0); gl_PointSize = uPR*(1.5+sp*4.0)*6.0/max(0.5,-mv.z)*4.0; vA = (0.4+0.6*sin(uTime*3.0*sp + position.x*5.0)) * smoothstep(-3.2,-2.0,p.y) * smoothstep(5.8,3.0,p.y); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; float a = smoothstep(0.5,0.0,d)*vA; gl_FragColor = vec4(vec3(0.78,0.9,0.35)*a, a); }` }));
  world.add(flies);

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.32, 0.28); composer.addPass(bloom);
  composer.addPass(new OutputPass());
  if (qs.has('nobloom')) bloom.enabled = false;
  if (qs.has('nofield')) field.visible = false;
  if (qs.has('noflies')) flies.visible = false;
  if (qs.has('nogrid')) grid.visible = false;

  const L = $("labels");
  labelEls = Array.from({ length: 24 }, () => { const d = document.createElement("div"); d.className = "lb"; L.append(d); return d; });

  const size = () => {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h;
    if (w > 900) camera.setViewOffset(w, h, -w * 0.17, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    world.scale.setScalar(w < 600 ? 0.72 : 1);
  };
  new ResizeObserver(size).observe(document.body); size();
  renderer.setAnimationLoop(frame);
}

function morph(s) {
  shapeNow = s; [tgt, ctgt, stgt] = shapes[s];
  labelSet = s === 2 ? pillarLabels : s === 3 ? netLabels : [];
  labelEls.forEach((d, j) => { const L = labelSet[j]; d.style.opacity = L ? 1 : 0; if (L) { d.textContent = L.text; d.className = "lb " + L.cls; } });
}

const v = new THREE.Vector3(), clock = new THREE.Clock();
let fade = { awn: 1, scan: 1, orbit: 1, field: 1 };
function frame() {
  const t = clock.getElapsedTime(), k = reduce ? 1 : 0.05;
  for (let j = 0; j < cur.length; j++) { cur[j] += (tgt[j] - cur[j]) * k; ccur[j] += (ctgt[j] - ccur[j]) * k; }
  for (let j = 0; j < scur.length; j++) scur[j] += (stgt[j] - scur[j]) * k;
  geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = geo.attributes.size.needsUpdate = true;

  const want = { awn: shapeNow === 0 ? 1 : 0, scan: shapeNow === 0 ? 1 : 0, orbit: shapeNow === 0 || shapeNow === 3 ? 1 : 0, field: shapeNow === 2 ? 0.35 : 1 };
  for (const key in fade) fade[key] += (want[key] - fade[key]) * 0.06;
  awns.material.opacity = 0.32 * fade.awn; awns.visible = fade.awn > 0.02;
  const sy = -3.0 + ((t * 0.32) % 1) * 6.2; scanRing.position.y = sy; scanRing.material.opacity = 0.7 * fade.scan; scanRing.visible = fade.scan > 0.02;
  const sr = 0.35 + 0.65 * Math.max(0, 1 - Math.abs(sy - 1.5) / 3); scanRing.scale.setScalar(sr);
  hero.children[0].material.uniforms.uScan.value = sy; hero.children[0].material.uniforms.uScanOn.value = fade.scan;
  orbit.visible = fade.orbit > 0.02; orbit.children.forEach((c) => { if (c.material.opacity !== undefined && c !== sat) c.material.opacity = (c === orbit.children[0] ? 0.4 : 0.16) * fade.orbit; });
  const sa = t * 0.35; sat.position.set(Math.cos(sa) * 3.4, Math.sin(sa) * 3.0, 0); sat.visible = orbit.visible;
  field.material.uniforms.uTime.value = t; field.material.uniforms.uFade.value = fade.field;
  flies.material.uniforms.uTime.value = t;

  // 主角麦穗随风轻摆
  hero.rotation.z = shapeNow === 0 && !reduce ? Math.sin(t * 0.9) * 0.025 : hero.rotation.z * 0.95;
  if (!reduce) try_ += 0.0012;
  rx += (trx - rx) * 0.1; ry += (try_ - ry) * 0.1;
  world.rotation.set(rx * 0.6, ry, 0);

  composer.render();

  if (labelSet.length) {
    const w = innerWidth, h = innerHeight; hero.updateMatrixWorld();
    labelSet.forEach((L, j) => {
      v.copy(L.pos).applyMatrix4(hero.matrixWorld).project(camera);
      const d = labelEls[j]; d.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px,${((1 - v.y) / 2 * h).toFixed(1)}px) translate(-50%,-100%)`;
      d.style.zIndex = String(Math.round((1 - v.z) * 1000));
    });
  }
}

// ---------------- 大屏启动 ----------------
if (!isRemote) {
  $("hud").innerHTML = HUD.map((s) => `<span>${s}</span>`).join("");
  addEventListener("keydown", (e) => {
    if (["ArrowRight", "PageDown", " ", "ArrowDown", "Enter"].includes(e.key)) { e.preventDefault(); go(step + 1); }
    if (["ArrowLeft", "PageUp", "ArrowUp"].includes(e.key)) { e.preventDefault(); go(step - 1); }
    if (e.key === "q" || e.key === "Q") { $("qr").hidden ? showQR() : hideQR(); }
    if (e.key === "f" || e.key === "F") { document.documentElement.requestFullscreen?.().catch(() => {}); }
  });
  bindDrag($("gl"));
  try { initGL(); } catch (err) { document.body.classList.add("nogl"); console.error(err); }
  go(0, true); showQR(); connect();
}
