import * as THREE from "three";
import { EffectComposer } from "../vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../vendor/addons/postprocessing/OutputPass.js";
import { DATA, STEPS, NET, HUD, RELAY, SOURCES, TERMS, SOP } from "./data.js";

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const REMOTE = qs.get("remote");
const isRemote = !!REMOTE;
const isThumb = qs.has("thumb");
const reduce = qs.has("still") || matchMedia("(prefers-reduced-motion: reduce)").matches;
const pad2 = (n) => String(n).padStart(2, "0");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
if (isThumb) document.body.classList.add("thumb");

// ================= 房间号 & 同步（公共 MQTT 中继） =================
function makeCode() { const a = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; let s = ""; for (let i = 0; i < 4; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
let room = (REMOTE || qs.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
if (!room) { try { room = sessionStorage.getItem("room") || makeCode(); sessionStorage.setItem("room", room); } catch { room = makeCode(); } }
const TOPIC = "agri-term-talk/" + room;

let lastDrag = 0;
let step = 0, trx = 0.1, try_ = 0, rx = trx, ry = try_;
let client = null, connected = false;
function setStatus(ok, text) {
  connected = ok;
  for (const id of ["rdot", "sdot"]) $(id)?.classList.toggle("ok", ok);
  if ($("rstat")) $("rstat").textContent = text;
}
function connect() {
  if (isThumb) return;
  if (!window.mqtt) { setStatus(false, "中继脚本未加载，只能本机操作"); return; }
  try { client = mqtt.connect(RELAY, { clientId: "agri-" + Math.random().toString(16).slice(2, 10), reconnectPeriod: 3000, connectTimeout: 8000, clean: true }); }
  catch { setStatus(false, "无法连接中继，只能本机操作"); return; }
  client.on("connect", () => { setStatus(true, isRemote ? "已连接 · 房间 " + room : "遥控就绪"); if (!isRemote) client.subscribe(TOPIC); else send(true); });
  client.on("reconnect", () => setStatus(false, "重新连接中…"));
  client.on("offline", () => setStatus(false, "离线，只能本机操作"));
  client.on("error", () => setStatus(false, "中继连接失败，只能本机操作"));
  client.on("message", (_t, buf) => {
    if (isRemote) return;
    let d; try { d = JSON.parse(buf.toString()); } catch { return; }
    hideQR();
    const s = Number(d.step);
    if (Number.isInteger(s) && s >= 0 && s < STEPS.length && s !== step) go(s, true);
  });
}
function send(force) {
  if (!client || !connected) return;
  client.publish(TOPIC, JSON.stringify({ step }), { qos: 0, retain: false });
}

// ================= 文案 / 翻页 =================
const thumb = (i) => `assets/thumbs/${pad2(i + 1)}.jpg`;
function go(s, fromNet) {
  step = Math.max(0, Math.min(STEPS.length - 1, s));
  const S = STEPS[step];
  if ($("cnt")) $("cnt").textContent = pad2(step + 1) + " / " + pad2(STEPS.length);
  if ($("bars")) $("bars").innerHTML = STEPS.map((_, i) => `<i class="${i <= step ? "on" : ""}"></i>`).join("");
  if (isRemote) {
    $("rnum").textContent = pad2(step + 1) + " / " + pad2(STEPS.length) + "　" + S.kick;
    $("rtitle").textContent = S.title.replace(/\n/g, " ");
    $("rnotes").textContent = S.notes;
    $("rnotesBox").scrollTop = 0;
    const cue = $("rcue"); cue.hidden = !S.cue; cue.textContent = S.cue ? "▶ " + S.cue : "";
    $("th0").src = thumb(step); $("thn0").textContent = pad2(step + 1);
    const nx = step + 1 < STEPS.length;
    $("th1box").classList.toggle("end", !nx);
    if (nx) { $("th1").src = thumb(step + 1); $("thn1").textContent = pad2(step + 2); } else { $("th1").removeAttribute("src"); $("thn1").textContent = "结束"; }
    $("prev").disabled = step === 0; $("next").disabled = step === STEPS.length - 1;
    if (!fromNet) send(true);
    return;
  }
  document.body.classList.toggle("final", !!S.shot);
  const st = $("story"); st.classList.add("out");
  setTimeout(() => {
    { const m = S.kick.match(/^(问题[一二三])\s*·?\s*(.*)$/); $("kick").innerHTML = m ? `<b class="q">${m[1]}</b><span>${esc(m[2])}</span>` : esc(S.kick); $("kick").classList.toggle("hasq", !!m); } $("title").textContent = S.title; $("sub").textContent = S.sub || ""; $("sub").hidden = !S.sub;
    const nm = $("num"); nm.hidden = !(S.num || S.numText);
    if (S.num) countUp(nm, S.num); else if (S.numText) nm.textContent = S.numText;
    $("pts").innerHTML = (S.pts || []).map((p, i) => `<li style="--d:${i}">${frac(esc(p))}</li>`).join("");
    const th = $("thanks"); if (th) th.hidden = !S.thanks;
    const cd = $("card"); cd.hidden = !S.card;
    if (S.card) cd.innerHTML = S.card.map(([k, t, c]) => `<div class="row ${c}"><b>${esc(k)}</b><span>${esc(t)}</span></div>`).join("");
    const cue = $("cue"); cue.hidden = !S.cue; cue.textContent = S.cue || "";
    st.classList.remove("out");
  }, reduce ? 0 : 420);
  const sh = $("shot");
  if (S.shot) {
    const img = sh.querySelector("img"); sh.querySelector("figcaption").textContent = S.shot.cap;
    if (img.getAttribute("src") !== S.shot.src) { sh.classList.remove("ok"); img.onload = () => sh.classList.add("ok"); img.onerror = () => sh.classList.remove("ok"); img.src = S.shot.src; }
    sh.hidden = false; requestAnimationFrame(() => sh.classList.add("on"));
  } else { sh.classList.remove("on"); setTimeout(() => { if (!STEPS[step].shot) sh.hidden = true; }, 500); }
  if (step > 0) hideQR();
  if (scene) morph(S);
}
// {分子|分母} 写成上下分式
function frac(h) { return h.replace(/\{([^{}|]+)\|([^{}]+)\}/g, '<span class="frac"><span>$1</span><span>$2</span></span>'); }
function countUp(el, to) { const t0 = performance.now(); const f = (t) => { const k = Math.min(1, (t - t0) / 1500); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }

function bindDrag(el) {
  let p = null;
  el.addEventListener("pointerdown", (e) => { p = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); });
  el.addEventListener("pointermove", (e) => {
    if (!p) return;
    try_ += (e.clientX - p[0]) * 0.008; trx = Math.max(-1.2, Math.min(1.2, trx + (e.clientY - p[1]) * 0.006));
    p = [e.clientX, e.clientY]; lastDrag = performance.now();
  });
  const end = () => { p = null; };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
}

// ================= 遥控端 =================
if (isRemote) {
  document.body.classList.add("rm");
  $("prev").onclick = () => go(step - 1);
  $("next").onclick = () => go(step + 1);
  let sx = null, sy = null;
  const box = $("rnotesBox");
  box.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  box.addEventListener("touchend", (e) => {
    if (sx == null) return; const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) go(step + (dx < 0 ? 1 : -1)); sx = null;
  });
  go(0, true); connect();
}

// ================= 大屏：二维码 =================
function remoteURL() { return location.origin + location.pathname + "?remote=" + room; }
function showQR() {
  const box = $("qr"); if (!box || !window.qrcode || isThumb) return;
  const q = qrcode(0, "M"); q.addData(remoteURL()); q.make();
  $("qrimg").innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  $("qrcode").textContent = "房间 " + room;
  box.hidden = false;
}
function hideQR() { const b = $("qr"); if (b) b.hidden = true; }

// ================= 3D =================
let scene, camera, renderer, composer, world, hero, flies, awns, scanRing, orbit, sat, grid, sky, drone, streams, scanLine, scanTrail, streamSets = {};
let ears, water, greenhouse;
let geo, cur, ccur, scur, tgt, ctgt, stgt, labelSet = [], labelEls = [], shapeNow = "wheat", landNow = "wheat", orbitWant = 1, orbitBi = false;
let orbitEls = [];
const N = 3200;
// 配色只用 #0A594E #46AA8F #70D75C #D0ED35 #FFB003、黑、白及过渡色
const C = {
  lime: [0.44, 0.84, 0.36], teal: [0.27, 0.67, 0.56], gold: [0.35, 0.76, 0.46], wheat: [0.82, 0.93, 0.21],
  amber: [1.0, 0.69, 0.01], dim: [0.02, 0.16, 0.14], leaf: [0.04, 0.35, 0.31], ink: [0.95, 0.98, 0.94], deep: [0.035, 0.31, 0.27],
  plain: [0.72, 0.88, 0.84],
};
const rnd = (a, b) => a + Math.random() * (b - a);
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const mul = (a, k) => a.map((v) => v * k);
const GROUND = -3.2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function blank() { return [new Float32Array(N * 3), new Float32Array(N * 3), new Float32Array(N)]; }
function stars(P, K, Z, from) {
  for (let i = from; i < N; i++) {
    const r = rnd(10, 16), th = rnd(0, 6.283), ph = Math.acos(rnd(-1, 1));
    P.set([r * Math.sin(ph) * Math.cos(th), Math.abs(r * Math.cos(ph)) * 0.55 + 0.5, r * Math.sin(ph) * Math.sin(th) - 3], i * 3);
    K.set(mix(C.dim, C.teal, Math.random() * 0.3).map((v) => v * rnd(0.6, 1.3)), i * 3); Z[i] = rnd(0.3, 0.7);
  }
}
function put(P, K, Z, i, p, c, z) { P.set([p.x, p.y, p.z], i * 3); K.set(c, i * 3); Z[i] = z; }

// ---- 0 真实感麦穗：穗轴 + 两侧互生小穗（每个 3 粒）+ 麦芒；茎节；两片下垂叶 ----
const awnSeg = [];
function buildWheat() {
  const [P, K, Z] = blank(); let i = 0;
  const rach = new THREE.QuadraticBezierCurve3(V(0, 0.15, 0), V(0.05, 1.5, 0), V(0.38, 2.75, 0.02));
  const stem = new THREE.QuadraticBezierCurve3(V(-0.1, GROUND, 0), V(-0.12, -1.4, 0), V(0, 0.15, 0));
  for (let k = 0; k < 380; k++, i++) {
    const t = k / 380, p = stem.getPoint(t), a = rnd(0, 6.283), r = 0.03 * (1 - t * 0.4);
    const node = [0.25, 0.5, 0.72].some((n) => Math.abs(t - n) < 0.008);
    put(P, K, Z, i, V(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r), node ? C.wheat : mul(mix(C.leaf, C.gold, t * 0.85), 0.8), node ? 1.1 : 0.7);
  }
  const S = 22;
  for (let j = 0; j < S; j++) {
    const t = (j + 0.5) / S, p = rach.getPoint(t), tn = rach.getTangent(t).normalize();
    const side = j % 2 ? 1 : -1, sc = 0.72 + 0.32 * Math.sin(Math.PI * Math.min(1, t * 1.15));
    const ang = side * 0.62, d = V(tn.x * Math.cos(ang) - tn.y * Math.sin(ang), tn.x * Math.sin(ang) + tn.y * Math.cos(ang), 0).normalize();
    for (let g = 0; g < 3; g++) {
      const c = p.clone().add(d.clone().multiplyScalar((0.06 + g * 0.018) * sc)).add(V(0, 0, (g - 1) * 0.075 * sc)).add(tn.clone().multiplyScalar(g * 0.02));
      for (let k = 0; k < 18 && i < N; k++, i++) {
        const u = rnd(-1, 1), th = rnd(0, 6.283), rr = Math.sqrt(1 - u * u) * Math.pow(Math.random(), 0.35);
        const q = c.clone().add(d.clone().multiplyScalar(u * 0.085 * sc));
        put(P, K, Z, i, V(q.x + Math.cos(th) * rr * 0.045 * sc, q.y + Math.sin(th) * rr * 0.03 * sc, q.z + Math.sin(th + 1) * rr * 0.045 * sc),
          mul(mix(C.gold, C.wheat, 0.3 + t * 0.5), rnd(0.42, 0.66)), rnd(0.7, 1.0));
      }
      const tip = c.clone().add(d.clone().multiplyScalar(0.09 * sc));
      const ad = d.clone().lerp(tn, 0.78).normalize().add(V(rnd(-0.06, 0.06), 0, rnd(-0.08, 0.08))).normalize();
      awnSeg.push(tip, tip.clone().add(ad.multiplyScalar(rnd(0.55, 0.85) * (0.8 + t * 0.3))));
    }
  }
  for (const [y0, sd, len] of [[-1.9, 1, 2.3], [-0.85, -1, 2.0]]) {
    const s0 = stem.getPoint((y0 - GROUND) / (0.15 - GROUND));
    const dir = V(0.62 * sd, 0.7, 0.3 * sd).normalize();
    for (let k = 0; k < 300 && i < N; k++, i++) {
      const t = k / 300, w = 0.1 * Math.sin(Math.PI * Math.pow(t, 0.6)), side = rnd(-1, 1);
      const p = s0.clone().add(dir.clone().multiplyScalar(t * len)).add(V(0, -1.05 * t * t, 0)), tw = t * 2.2;
      put(P, K, Z, i, V(p.x + side * w * Math.cos(tw) * 0.4, p.y + side * w * 0.3, p.z + side * w * Math.sin(tw)), mul(mix(C.leaf, C.gold, t * 0.4), rnd(0.65, 0.95)), 0.6);
    }
  }
  stars(P, K, Z, i); return [P, K, Z, []];
}

// ---- 1 原文页：11 段文字化作光点，术语处发光 ----
function buildPage() {
  const [P, K, Z] = blank(); let i = 0;
  const lens = [3, 4, 5, 6, 7, 4, 5, 6, 3, 5, 4]; // 每段行数（示意）
  let y = 2.6; const x0 = -1.9, W = 3.8;
  lens.forEach((rows, pi) => {
    for (let r = 0; r < rows; r++) {
      const last = r === rows - 1, len = last ? rnd(0.3, 0.8) : 1, cnt = Math.round(34 * len);
      let term = 0;
      for (let c = 0; c < cnt && i < 1900; c++, i++) {
        if (term <= 0 && Math.random() < 0.05) term = Math.floor(rnd(3, 6));
        const isT = term-- > 0;
        put(P, K, Z, i, V(x0 + (c / 34) * W + (r === 0 ? 0.16 : 0), y, rnd(-0.02, 0.02)), isT ? (Math.random() < 0.5 ? C.wheat : C.lime) : mul(C.ink, 0.22), isT ? 1.25 : 0.6);
      }
      y -= 0.105;
    }
    y -= 0.07;
  });
  stars(P, K, Z, i);
  return [P, K, Z, [{ text: "原文 · 2386 字 · 11 段", pos: V(-1.9, 2.95, 0), cls: "agri", left: true }]];
}

// ---- 2 语帆 222 条：分类圆环，噪音部分向外散开 ----
function buildDonut() {
  const [P, K, Z] = blank(); let i = 0;
  const total = DATA.yufan.reduce((a, b) => a + b.n, 0); let a0 = -Math.PI / 2; const labels = [];
  DATA.yufan.forEach((seg) => {
    const span = seg.n / total * 6.283, col = C[seg.c];
    for (let k = 0; k < seg.n; k++) {
      const a = a0 + (k + 0.5) / seg.n * span, push = seg.bad ? rnd(0.15, 0.6) : 0;
      for (let q = 0; q < 6 && i < N; q++, i++) {
        const R = 1.8 + rnd(-0.2, 0.2) + push;
        put(P, K, Z, i, V(Math.cos(a) * R, Math.sin(a) * R * 0.98 + 0.2, rnd(-0.18, 0.18) - (seg.bad ? push * 0.6 : 0)), col, seg.bad ? 0.95 : 1.05);
      }
    }
    const am = a0 + span / 2;
    labels.push({ text: `${seg.name} ${seg.n}`, pos: V(Math.cos(am) * 2.75, Math.sin(am) * 2.75 + 0.2, 0), left: Math.cos(am) > 0.3, right: Math.cos(am) < -0.3, cls: seg.bad ? "bad" : seg.c === "lime" ? "hub" : "agri" });
    a0 += span;
  });
  labels.push({ text: "222", pos: V(0, 0.45, 0), cls: "big" });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 10 同一模型问三次：三个圆的重合（163 / 189 / 142） ----
function buildRuns() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const R = DATA.runs.map((n) => 1.45 * Math.sqrt(n / 189));
  const ctr = [V(-0.62, 0.55, 0), V(0.62, 0.55, 0), V(0, -0.5, 0)];
  const inside = (p, j) => Math.hypot(p.x - ctr[j].x, p.y - ctr[j].y) < R[j];
  DATA.runs.forEach((n, j) => {
    const cnt = n * 5;
    for (let k = 0; k < cnt && i < N - 900; k++, i++) {
      const a = rnd(0, 6.283), r = R[j] * Math.sqrt(Math.random()), p = V(ctr[j].x + Math.cos(a) * r, ctr[j].y + Math.sin(a) * r, rnd(-0.12, 0.12) + (j - 1) * 0.06);
      const m = [0, 1, 2].filter((q) => inside(p, q)).length;
      put(P, K, Z, i, p, m === 3 ? C.lime : m === 2 ? mul(C.teal, 0.85) : mul(C.deep, 1.5), m === 3 ? 1.0 : m === 2 ? 0.75 : 0.6);
    }
    for (let k = 0; k < 140; k++, i++) { const a = k / 140 * 6.283; put(P, K, Z, i, V(ctr[j].x + Math.cos(a) * R[j], ctr[j].y + Math.sin(a) * R[j], 0), mul(C.teal, 0.9), 0.8); }
    const dir = ctr[j].clone().normalize();
    labels.push({ text: `第${j + 1}次 ${n}条`, pos: ctr[j].clone().add(dir.multiplyScalar(R[j] + 0.35)).add(V(0, j === 2 ? -0.25 : 0.2, 0)), cls: "agri", under: j === 2 });
  });
  labels.push({ text: "重合度 " + DATA.jaccard.toFixed(2), pos: V(0, 0.35, 0.3), cls: "hub" });
  labels.push({ text: "Deepseek · 同一提示词问三次", pos: V(0, 2.75, 0), cls: "axis" });
  stars(P, K, Z, i); return [P, K, Z, labels];
}
// ---- 着色器 ----
const pointVS = `attribute float size; attribute vec3 color; varying vec3 vC; uniform float uPR; uniform float uScan; uniform float uScanOn; uniform float uTime;
void main(){ vec3 p = position; p += 0.012*vec3(sin(uTime*1.3+position.y*3.0), cos(uTime*1.1+position.x*3.0), sin(uTime*0.9+position.z*3.0));
 vec4 mv = modelViewMatrix*vec4(p,1.0); gl_PointSize = size*uPR*44.0/max(0.1,-mv.z);
 float s = uScanOn*smoothstep(0.22,0.0,abs(position.y-uScan)); vC = color*(1.0+s*1.6); gl_Position = projectionMatrix*mv; }`;
const pointFS = `varying vec3 vC; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; float a = pow(smoothstep(0.5,0.0,d),1.6); gl_FragColor = vec4(vC*a, a); }`;


// ---- 3 判定规范：两个维度 × 四个类别（ACTER） ----
function buildQuad() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  // 横轴：领域相关性（右 = 属于本领域）；纵轴：词汇专门性（上 = 专业）
  const cells = [
    { x: 1, y: 1, name: "专业术语", en: "Specific Term", ex: "例：测土配方", c: C.lime, n: 230, cls: "hub" },
    { x: 1, y: -1, name: "领域常用词", en: "Common Term", ex: "例：播种", c: C.teal, n: 170, cls: "tech" },
    { x: -1, y: 1, name: "领域外术语", en: "Out-of-Domain Term", ex: "本文很少", c: C.amber, n: 110, cls: "bad" },
    { x: -1, y: -1, name: "非术语", en: "Not a Term", ex: "例：具体而言", c: mul(C.ink, 0.32), n: 110, cls: "name" },
  ];
  cells.forEach((cell) => {
    const cx = cell.x * 1.3 + 0.15, cy = cell.y * 1.05 + 0.1;
    for (let k = 0; k < cell.n * 2; k++, i++) put(P, K, Z, i, V(cx + rnd(-0.9, 0.9) * Math.random(), cy + rnd(-0.75, 0.75) * Math.random(), rnd(-0.3, 0.3)), mul(cell.c, rnd(0.55, 1.0)), rnd(0.7, 1.1));
    labels.push({ html: `${esc(cell.name)}<small>${esc(cell.en)}<br>${esc(cell.ex)}</small>`, pos: V(cx, cy + (cell.y > 0 ? 0.5 : -0.35), 0.35), cls: cell.cls, under: cell.y < 0 });
  });
  // 两条亮色坐标轴：横轴青绿、纵轴黄绿，带箭头
  const ax = [0.49, 0.77, 0.69], ay = C.wheat, ox = 0.15, oy = 0.1;
  for (let k = 0; k < 520; k++, i++) { const t = -2.45 + k / 519 * 4.95; put(P, K, Z, i, V(t + ox, oy + rnd(-0.015, 0.015), 0), ax, 1.05); }
  for (let k = 0; k < 440; k++, i++) { const t = -2.05 + k / 439 * 4.25; put(P, K, Z, i, V(ox + rnd(-0.015, 0.015), t + oy, 0), ay, 1.05); }
  for (let k = 0; k < 60; k++, i++) { const u = k / 59, s = (k % 2 ? 1 : -1) * u * 0.16; put(P, K, Z, i, V(2.5 + ox - u * 0.24, oy + s, 0), ax, 1.2); }
  for (let k = 0; k < 60; k++, i++) { const u = k / 59, s = (k % 2 ? 1 : -1) * u * 0.16; put(P, K, Z, i, V(ox + s, 2.2 + oy - u * 0.24, 0), ay, 1.2); }
  labels.push({ text: "属于本领域吗？→", en: "领域相关性 domain-specific", pos: V(2.55 + ox, oy + 0.12, 0), cls: "axisx", right: true });
  labels.push({ text: "↑ 专业吗？", en: "词汇专门性 lexicon-specific", pos: V(ox, 2.35 + oy, 0), cls: "axisy" });
  for (let k = 0; k < 70; k++, i++) put(P, K, Z, i, V(-2.45 + rnd(-0.1, 0.1), -2.5 + rnd(-0.1, 0.1), rnd(-0.1, 0.1)), C.wheat, 1.1);
  labels.push({ text: "另有专名 Named Entity，例：中央一号文件", pos: V(-2.25, -2.3, 0), cls: "legend", left: true, under: true });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 6 七个来源汇成候选池：扇形排开，中间留空 ----
const srcPos = [V(-2.4, 0.6, 0), V(-2.2, 1.65, 0.2), V(-1.45, 2.45, 0), V(-0.62, 2.85, -0.2), V(0.62, 2.85, -0.2), V(1.45, 2.45, 0), V(2.2, 1.65, 0.2)];
const poolC = V(0, -0.5, 0);
function buildConverge() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  srcPos.forEach((p, j) => {
    const tool = j < 2;
    for (let k = 0; k < 40; k++, i++) put(P, K, Z, i, V(p.x + rnd(-0.13, 0.13), p.y + rnd(-0.13, 0.13), p.z + rnd(-0.13, 0.13)), tool ? C.amber : C.teal, 1.3);
    labels.push({ text: SOURCES[j], pos: p.clone().add(V(0, 0.3, 0)), cls: tool ? "bad" : "tech" });
  });
  for (let k = 0; k < DATA.pool; k++, i++) {
    const y = 1 - 2 * (k + 0.5) / DATA.pool, r = Math.sqrt(1 - y * y), th = k * 2.39996, R = rnd(0.8, 1.35);
    put(P, K, Z, i, V(poolC.x + Math.cos(th) * r * R, poolC.y + y * R, poolC.z + Math.sin(th) * r * R), Math.random() < 0.6 ? C.lime : C.wheat, rnd(1.0, 1.5));
  }
  TERMS.slice(0, 6).forEach(([zh], j) => labels.push({ text: zh, pos: V(1.55, poolC.y + 0.95 - j * 0.42, 0.4), cls: "term", left: true }));
  labels.push({ text: "465个候选（只看中文）", pos: V(0, -2.2, 0), cls: "axis", under: true });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 5 术语关系网：信息技术术语归入本领域 ----
function buildNet() {
  const [P, K, Z] = blank(); let i = 0;
  const nodes = [{ n: NET.hub, c: "hub" }].concat(NET.tech.map((n) => ({ n, c: "tech" })), NET.agri.map((n) => ({ n, c: "agri" })));
  const pos = [V(0, 0.2, 0)];
  const ring = (arr, R, y0, off) => arr.forEach((_, j) => { const a = j / arr.length * 6.283 + off; pos.push(V(Math.cos(a) * R, y0 + Math.sin(j * 1.7) * 0.25, Math.sin(a) * R)); });
  ring(NET.tech, 2.1, 1.5, 0); ring(NET.agri, 2.3, -1.15, 0.4);
  const idx = (n) => nodes.findIndex((o) => o.n === n);
  const E = []; for (let j = 1; j < nodes.length; j++) E.push([0, j]); NET.cross.forEach(([a, b]) => E.push([idx(a), idx(b)]));
  nodes.forEach((o, j) => {
    const cnt = o.c === "hub" ? 90 : 26, r = o.c === "hub" ? 0.2 : 0.08;
    for (let k = 0; k < cnt; k++, i++) put(P, K, Z, i, V(pos[j].x + rnd(-r, r), pos[j].y + rnd(-r, r), pos[j].z + rnd(-r, r)), o.c === "hub" ? C.wheat : o.c === "tech" ? C.teal : C.lime, o.c === "hub" ? 1.9 : 1.4);
  });
  const per = Math.floor((N - i - 600) / E.length);
  E.forEach(([a, b]) => { for (let k = 0; k < per; k++, i++) { const p = pos[a].clone().lerp(pos[b], (k + 0.5) / per); put(P, K, Z, i, p, mul(a === 0 ? C.wheat : C.gold, 0.5), 0.6); } });
  const labels = nodes.map((o, j) => ({ text: o.n, pos: pos[j].clone().add(V(0, 0.3, 0)), cls: o.c, ...(o.c === "hub" ? { en: "本次划定的领域" } : {}) }));
  labels.push({ text: "上圈（蓝）：信息技术术语 → 修订后归入本领域", pos: V(0, 2.55, 0), cls: "legend" });
  labels.push({ text: "下圈（青）：农业术语　连线：概念相关", pos: V(0, -2.0, 0), cls: "legend", under: true });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 12 宽松 F1 柱状图 ----
function buildPillars() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const L = DATA.f1Loose, base = -1.9, Y = (v) => base + (v - 0.5) * 8.0, best = Math.max(...L.map((d) => d.v));
  const X = (j) => (j - 3) * 0.78 - 0.1;
  [0.5, 0.6, 0.7, 0.8, 0.9].forEach((g) => {
    for (let k = 0; k < 90; k++, i++) put(P, K, Z, i, V(-2.6 + k / 89 * 5.0, Y(g), -0.3), mul(g === 0.9 ? C.lime : C.teal, g === 0.9 ? 0.5 : 0.2), g === 0.9 ? 0.6 : 0.42);
    labels.push({ text: g.toFixed(1), pos: V(2.5, Y(g) + 0.12, -0.3), cls: g === 0.9 ? "hubs" : "axis", left: true });
  });
  L.forEach((d, j) => {
    const x = X(j), H = Y(d.v) - base, col = d.v === best ? C.lime : d.kind === "llm" ? C.teal : C.amber;
    for (let k = 0; k < 330; k++, i++) {
      const top = k >= 280, y = top ? base + H + rnd(-0.02, 0.02) : base + Math.random() * H, f = (y - base) / H;
      const edge = Math.random() < 0.35, px = edge ? (Math.random() < 0.5 ? -0.22 : 0.22) : rnd(-0.22, 0.22);
      put(P, K, Z, i, V(x + px, y, rnd(-0.12, 0.12)), top ? col.map((v) => Math.min(1, v * 1.15)) : mul(mix(C.deep, col, 0.35 + 0.65 * f), edge ? 0.95 : 0.7), top ? 1.4 : edge ? 0.95 : 0.8);
    }
    labels.push({ text: d.v.toFixed(3), pos: V(x, base + H + 0.2, 0), cls: d.v === best ? "hub" : d.kind === "llm" ? "val" : "valw" });
    labels.push({ text: d.name, pos: V(x, base - 0.18, 0), cls: d.v === best ? "hubs" : "name", under: true });
  });
  labels.push({ text: "宽松F1 · 以250条标准答案为准", pos: V(-0.1, Y(0.9) + 0.95, -0.3), cls: "axis" });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 14 六步 SOP ----
const sopPos = SOP.map((_, j) => V(-2.0 + j * 0.84, -1.6 + j * 0.6, Math.sin(j * 1.3) * 0.2));
function buildSop() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  sopPos.forEach((p, j) => {
    const col = j === 3 ? C.amber : j === 5 ? C.lime : C.teal;
    for (let k = 0; k < 240; k++, i++) { const a = rnd(0, 6.283), r = Math.pow(Math.random(), 0.5) * 0.28; put(P, K, Z, i, V(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.z + rnd(-0.08, 0.08)), mul(col, rnd(0.6, 1.0)), 0.85); }
    for (let k = 0; k < 6; k++) { const a0 = k / 6 * 6.283 + 0.52, a1 = (k + 1) / 6 * 6.283 + 0.52; for (let q = 0; q < 18; q++, i++) { const t = q / 18, a = a0 + (a1 - a0) * t; put(P, K, Z, i, V(p.x + Math.cos(a) * 0.42, p.y + Math.sin(a) * 0.42, p.z), mul(col, 0.8), 0.7); } }
    // 左上方写名字，右下方留给连线
    if (j === 5) labels.push({ text: SOP[j], pos: p.clone().add(V(0, 0.55, 0)), cls: "hub" });
    else labels.push({ text: SOP[j], pos: p.clone().add(V(j % 2 ? 0.5 : -0.5, j % 2 ? -0.1 : 0.15, 0)), cls: j === 3 ? "warn" : "agri", right: !(j % 2), left: !!(j % 2), under: !!(j % 2) });
  });
  for (let k = 0; k < 520; k++, i++) { const t = k / 519, seg = Math.min(4, Math.floor(t * 5)), u = t * 5 - seg; put(P, K, Z, i, sopPos[seg].clone().lerp(sopPos[seg + 1], u), mul(C.teal, 0.3), 0.4); }
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 16 持续维护：三层结构（触发 → 应对 → 术语库） ----
const cycTop = V(0, 2.0, 0), cycMid = [V(-1.9, 0.35, 0), V(0, 0.35, 0), V(1.9, 0.35, 0)], cycBot = [V(-1.9, -1.45, 0), V(0, -1.45, 0), V(1.9, -1.45, 0)];
const cycR = 0, cycIn = [];
function buildCycle() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  // 顶层：MultiTerm 术语库（叠起来的四层圆盘）
  for (let d = 0; d < 4; d++) for (let k = 0; k < 170; k++, i++) { const a = rnd(0, 6.283), r = Math.sqrt(Math.random()) * 0.75; put(P, K, Z, i, V(cycTop.x + Math.cos(a) * r, cycTop.y - 0.45 + d * 0.2, Math.sin(a) * r * 0.45), mul(C.lime, d === 3 ? 0.95 : 0.5), d === 3 ? 0.95 : 0.7); }
  for (let k = 0; k < 200; k++, i++) { const a = k / 200 * 6.283; for (const y of [-0.45, 0.15]) put(P, K, Z, i, V(Math.cos(a) * 0.75, cycTop.y + y, Math.sin(a) * 0.34), C.lime, 0.9); }
  labels.push({ text: "MultiTerm 术语库", pos: V(0, cycTop.y + 0.45, 0.2), cls: "hub" });
  // 三层横带
  const tier = (y, col) => { for (let k = 0; k < 220; k++, i++) put(P, K, Z, i, V(-2.6 + k / 219 * 5.2, y, -0.4), mul(col, 0.25), 0.45); };
  tier(cycMid[0].y - 0.62, C.teal); tier(cycBot[0].y - 0.55, C.amber);
  const node = (p, col, n, r) => { for (let k = 0; k < n; k++, i++) { const a = rnd(0, 6.283), rr = Math.sqrt(Math.random()) * r; put(P, K, Z, i, V(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr, p.z + rnd(-0.05, 0.05)), col, 1.2); } };
  const mid = [["250条重测", "F1高0.03才换"], ["导入平台", "按SOP执行"], ["补充规范", "判定标准v1.x"]], bot = ["新模型发布", "新文本", "新情况"];
  cycMid.forEach((p, j) => { node(p, C.teal, 110, 0.16); labels.push({ text: mid[j][0], en: mid[j][1], pos: p.clone().add(V(0, -0.22, 0.1)), cls: "tech", under: true }); });
  cycBot.forEach((p, j) => { node(p, C.amber, 80, 0.13); labels.push({ text: bot[j], pos: p.clone().add(V(0, -0.2, 0.1)), cls: "bad", under: true }); });
  // 连线：下 → 中 → 上
  const link = (a, b, col) => { for (let k = 0; k < 70; k++, i++) put(P, K, Z, i, a.clone().lerp(b, (k + 0.5) / 70), mul(col, 0.45), 0.55); };
  cycBot.forEach((p, j) => link(p.clone().add(V(0, 0.18, 0)), cycMid[j].clone().add(V(0, -0.2, 0)), C.amber));
  cycMid.forEach((p) => link(p.clone().add(V(0, 0.2, 0)), cycTop.clone().add(V(p.x * 0.3, -0.5, 0)), C.teal));
  labels.push({ text: "触发", pos: V(-2.6, cycBot[0].y + 0.25, 0), cls: "legend", left: true });
  labels.push({ text: "应对", pos: V(-2.6, cycMid[0].y + 0.3, 0), cls: "legend", left: true });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 4 κ：主审与抽审背靠背判定 + 0–1 刻度 ----
function buildKappa() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const n = 22, x0 = -2.45, W = 5.0, yA = 2.1, yB = 1.1;
  const cats = [C.lime, C.teal, C.amber, mul(C.ink, 0.45)];
  for (let j = 0; j < n; j++) {
    const x = x0 + (j + 0.5) / n * W, a = Math.floor(Math.random() * 4), agree = Math.random() < 0.7, b = agree ? a : (a + 1 + Math.floor(Math.random() * 3)) % 4;
    for (const [y, c] of [[yA, a], [yB, b]]) for (let q = 0; q < 28; q++, i++) { const r = Math.sqrt(Math.random()) * 0.085, t = rnd(0, 6.283); put(P, K, Z, i, V(x + Math.cos(t) * r, y + Math.sin(t) * r, rnd(-0.04, 0.04)), cats[c], 1.25); }
    if (agree) for (let q = 0; q < 24; q++, i++) put(P, K, Z, i, V(x, yB + 0.14 + (yA - yB - 0.28) * (q + 0.5) / 24, 0), mul(C.wheat, 0.6), 0.75);
    else for (const s of [1, -1]) for (let q = 0; q < 5; q++, i++) put(P, K, Z, i, V(x, (s > 0 ? yA - 0.14 : yB + 0.14) - s * q * 0.035, 0), mul(C.amber, 0.6), 0.55);
  }
  labels.push({ text: "主审：判完全部465条", pos: V(x0, yA + 0.16, 0), cls: "legendb", left: true });
  labels.push({ text: "抽审：独立复判其中30%", pos: V(x0, yB - 0.16, 0), cls: "legendb", left: true, under: true });
  labels.push({ text: "竖线连上 = 两人判得一样；断开 = 判得不一样", pos: V(x0, yB - 0.6, 0), cls: "legend", left: true, under: true });
  const yS = -1.25, X = (k) => -2.45 + k * 5.0;
  for (let q = 0; q < 900; q++, i++) { const k = q / 899; put(P, K, Z, i, V(X(k), yS + rnd(-0.06, 0.06), rnd(-0.06, 0.06)), mix(mul(C.deep, 1.2), C.lime, Math.pow(k, 0.9)), 0.95); }
  [0, 0.2, 0.4, 0.6, 0.8, 1].forEach((k) => { for (let q = 0; q < 24; q++, i++) put(P, K, Z, i, V(X(k), yS - 0.12 - q * 0.012, 0), mul(C.ink, 0.5), 0.5); labels.push({ text: k.toFixed(1), pos: V(X(k), yS - 0.45, 0), cls: "axis", under: true }); });
  [["微弱", 0.1], ["一般", 0.3], ["中等", 0.5], ["较强", 0.7], ["几乎完全", 0.9]].forEach(([s, k]) => labels.push({ text: s, pos: V(X(k), yS + 0.3, 0), cls: k === 0.5 ? "hub" : "agri" }));
  labels.push({ text: "← 0 = 随手猜", pos: V(X(0), yS - 0.95, 0), cls: "axis", under: true, left: true }, { text: "1 = 完全一致 →", pos: V(X(1), yS - 0.95, 0), cls: "axis", under: true, right: true });
  labels.push({ text: "κ系数：扣除碰巧一致之后的一致程度", pos: V(X(0), yS + 0.85, 0), cls: "legendb", left: true });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 7 同心圆：250 条标准答案在中心，离中心越近越契合 ----
const tgtR = (v) => Math.min(2.45, 0.7 + (1 - v) * 5.6), tgtA = (j) => 1.05 + j / 7 * 6.283;
function buildTarget() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const cy = 0.15, R = 2.55;
  for (let r = 1; r <= 5; r++) { const rr = r / 5 * R, n = 120 + r * 40; for (let q = 0; q < n; q++, i++) { const a = q / n * 6.283; put(P, K, Z, i, V(Math.cos(a) * rr, cy + Math.sin(a) * rr, 0), mul(r % 2 ? C.teal : C.deep, r % 2 ? 0.5 : 1.2), 0.6); } }
  for (let q = 0; q < 250; q++, i++) { const r = Math.sqrt(q / 250) * 0.42, a = q * 2.39996; put(P, K, Z, i, V(Math.cos(a) * r, cy + Math.sin(a) * r, rnd(-0.05, 0.05)), q % 3 ? C.lime : C.wheat, 1.35); }
  labels.push({ text: "中心：250条标准答案", pos: V(0, cy + R + 0.25, 0.1), cls: "hub" });
  DATA.f1Loose.forEach((d, j) => {
    const a = tgtA(j), r = tgtR(d.v), p = V(Math.cos(a) * r, cy + Math.sin(a) * r, 0.15);
    const col = d.kind === "llm" ? C.wheat : C.amber;
    for (let q = 0; q < 60; q++, i++) { const rr = Math.sqrt(Math.random()) * 0.11, t = rnd(0, 6.283); put(P, K, Z, i, V(p.x + Math.cos(t) * rr, p.y + Math.sin(t) * rr, p.z), col, 1.5); }
    const c = Math.cos(a), s = Math.sin(a);
    labels.push({ text: d.name, pos: p.clone().add(V(c * 0.2, s * 0.2 + (s < 0 ? -0.05 : 0.05), 0)), cls: d.kind === "llm" ? "tech" : "bad", left: c > 0.25, right: c < -0.25, under: s < 0 });
  });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 10 F1：两个圈的重合 ----
function buildVenn() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const A = V(-0.75, 0.55, 0), B = V(0.75, 0.55, 0), R = 1.5;
  for (let q = 0; q < 2300; q++) {
    const c = q % 2 ? A : B, r = R * Math.sqrt(Math.random()), a = rnd(0, 6.283), p = V(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, rnd(-0.15, 0.15));
    const inA = p.distanceTo(A) < R, inB = p.distanceTo(B) < R;
    if (q % 2 && inB) continue;
    put(P, K, Z, i++, p, inA && inB ? C.lime : inA ? mul(C.teal, 0.75) : mul(C.amber, 0.65), inA && inB ? 1.15 : 0.8);
  }
  for (const c of [A, B]) for (let q = 0; q < 220; q++, i++) { const a = q / 220 * 6.283; put(P, K, Z, i, V(c.x + Math.cos(a) * R, c.y + Math.sin(a) * R, 0), c === A ? C.teal : C.amber, 0.85); }
  labels.push({ text: "抽出的词", pos: V(A.x - 0.75, A.y + R + 0.15, 0), cls: "tech" }, { text: "标准答案", pos: V(B.x + 0.75, B.y + R + 0.15, 0), cls: "bad" });
  labels.push({ text: "抽对的", pos: V(0, A.y + 0.15, 0.3), cls: "hub" });
  labels.push({ text: "抽错的", pos: V(A.x - 0.8, A.y, 0.2), cls: "name" }, { text: "漏掉的", pos: V(B.x + 0.8, B.y, 0.2), cls: "name" });
  labels.push({ html: 'F1 = <span class="frac"><span>2 · 重合部分</span><span>两个圈之和</span></span>', pos: V(0, A.y - R - 0.2, 0), cls: "formula", under: true });
  labels.push({ text: "两个圈重合得越多，F1越高；只看一边都不行", pos: V(0, A.y - R - 1.15, 0), cls: "legend", under: true });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 11 普通平均 vs 调和平均 ----
function buildMean() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const base = -1.55, Y = (v) => base + v * 3.0;
  const bars = [["准确率", 1.0, C.teal, "100%"], ["召回率", 0.012, C.teal, "≈0"], ["普通平均", 0.506, C.amber, "≈50分"], ["调和平均", 0.024, C.lime, "≈0"],
    null, ["准确率", 0.959, C.teal, "0.959"], ["召回率", 0.865, C.teal, "0.865"], ["F1", 0.910, C.lime, "0.910"]];
  const X = (j) => -2.6 + j * 0.76;
  for (let k = 0; k < 140; k++, i++) put(P, K, Z, i, V(-2.75 + k / 139 * 5.5, base, -0.2), mul(C.teal, 0.3), 0.5);
  bars.forEach((b, j) => {
    if (!b) return;
    const [name, v, col, txt] = b, x = X(j), H = Math.max(0.03, Y(v) - base);
    for (let k = 0; k < 230; k++, i++) {
      const top = k >= 195, y = top ? base + H + rnd(-0.02, 0.02) : base + Math.random() * H, edge = Math.random() < 0.35;
      put(P, K, Z, i, V(x + (edge ? (Math.random() < 0.5 ? -0.2 : 0.2) : rnd(-0.2, 0.2)), y, rnd(-0.12, 0.12)), top ? col : mul(col, edge ? 0.85 : 0.55), top ? 1.35 : 0.85);
    }
    labels.push({ text: txt, pos: V(x, base + H + 0.2, 0), cls: name === "调和平均" || name === "F1" ? "hub" : name === "普通平均" ? "valw" : "val" });
    labels.push({ text: name, pos: V(x, base - 0.15, 0), cls: "names", under: true });
  });
  // 左组上方的小示意：标准答案是大圈，只抽出 1 个词（小点），而且在圈里
  const mc = V((X(0) + X(3)) / 2, 2.25, 0), mr = 0.45;
  for (let q = 0; q < 160; q++, i++) { const a = q / 160 * 6.283; put(P, K, Z, i, V(mc.x + Math.cos(a) * mr, mc.y + Math.sin(a) * mr, 0), C.amber, 0.8); }
  for (let q = 0; q < 30; q++, i++) { const a = rnd(0, 6.283), r = Math.sqrt(Math.random()) * 0.05; put(P, K, Z, i, V(mc.x + 0.12 + Math.cos(a) * r, mc.y + Math.sin(a) * r, 0.1), C.teal, 1.4); }
  labels.push({ text: "标准答案", pos: V(mc.x - mr - 0.12, mc.y + 0.12, 0), cls: "bad", right: true });
  labels.push({ text: "抽出1个，对的", pos: V(mc.x + mr + 0.12, mc.y + 0.12, 0), cls: "tech", left: true });
  labels.push({ text: "例：只抽出1个词，而且是对的", pos: V((X(0) + X(3)) / 2, base - 0.8, 0), cls: "legend", under: true });
  labels.push({ text: "Gemini跑3次取多数", pos: V((X(5) + X(7)) / 2, base - 0.8, 0), cls: "legend", under: true });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 13 痛点：缠在一起的线 ----
function buildTangle() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  for (let c = 0; c < 7; c++) {
    const pts = Array.from({ length: 7 }, () => V(rnd(-1.9, 1.9), rnd(-1.5, 2.0), rnd(-1.1, 1.1)));
    const cv = new THREE.CatmullRomCurve3(pts, true);
    const col = c % 3 === 0 ? C.amber : c % 3 === 1 ? C.teal : mul(C.ink, 0.5);
    for (let k = 0; k < 300; k++, i++) put(P, K, Z, i, cv.getPoint(k / 300).add(V(rnd(-0.03, 0.03), rnd(-0.03, 0.03), rnd(-0.03, 0.03))), mul(col, rnd(0.5, 0.9)), 0.75);
  }
  [["标注难", V(-1.7, 1.9, 0.6)], ["核对难", V(1.6, 2.0, 0.4)], ["重复劳动", V(-1.5, -1.4, 0.8)], ["难以复用", V(1.6, -1.2, 0.5)]].forEach(([t, p]) => labels.push({ text: t, pos: p, cls: "warn" }));
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 15 成效 ----
function buildCost() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const orb = (p, col, n, r) => { for (let q = 0; q < n; q++, i++) { const rr = Math.sqrt(Math.random()) * r, a = rnd(0, 6.283); put(P, K, Z, i, V(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr, p.z + rnd(-0.03, 0.03)), col, 1.3); } };
  const xL = -2.45;
  for (let j = 0; j < 3; j++) orb(V(xL + 0.1 + j * 0.3, 2.35, 0), C.lime, 40, 0.11);
  for (let j = 0; j < 17; j++) orb(V(xL + 0.1 + j * 0.29, 1.5, 0), mul(C.teal, 0.85), 26, 0.09);
  labels.push({ text: "选定方案：3次", pos: V(xL, 2.55, 0), cls: "hub", left: true }, { text: "7个来源投票：17次", pos: V(xL, 1.7, 0), cls: "tech", left: true });
  const cols = 31, rows = 15, gx = 0.16, gy = 0.13, y0 = 0.75;
  for (let k = 0; k < DATA.pool; k++) {
    const c = k % cols, r = Math.floor(k / cols), p = V(xL + 0.05 + c * gx, y0 - r * gy, 0), on = k < 172;
    for (let q = 0; q < 4; q++, i++) put(P, K, Z, i, V(p.x + rnd(-0.025, 0.025), p.y + rnd(-0.025, 0.025), rnd(-0.02, 0.02)), on ? C.lime : mul(C.deep, 1.4), on ? 1.05 : 0.6);
  }
  labels.push({ text: "465个候选；亮的172条：人工只审这些", pos: V(xL, y0 - rows * gy - 0.02, 0), cls: "hubs", under: true, left: true });
  for (let k = 0; k < 20; k++) orb(V(xL + 0.1 + k * 0.2, -2.35, 0.1), C.amber, 14, 0.06);
  labels.push({ text: "20条各工具都没抽到：人工补漏", pos: V(xL, -2.1, 0), cls: "bad", left: true });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

function buildCalm() { const [P, K, Z] = blank(); stars(P, K, Z, 0); return [P, K, Z, []]; }

const builders = { wheat: buildWheat, page: buildPage, donut: buildDonut, quad: buildQuad, converge: buildConverge, net: buildNet, pillars: buildPillars, runs: buildRuns, sop: buildSop, cycle: buildCycle,
  kappa: buildKappa, target: buildTarget, venn: buildVenn, mean: buildMean, tangle: buildTangle, cost: buildCost, calm: buildCalm };
const shapes = {};
// 图表类画面：背景压暗，镜头正对
const FLAT = ["page", "donut", "quad", "pillars", "runs", "sop", "kappa", "target", "venn", "mean", "cost", "calm", "converge", "cycle"];
const AIRY = ["wheat", "converge", "tangle", "net", "cycle", "calm", "quad", "donut"];

const farXZ = (r0, r1) => { const a = rnd(0, 6.283), R = rnd(r0, r1); return [Math.cos(a) * R, Math.sin(a) * R - 3]; };

function buildWater() {
  const n = 2600, p = new Float32Array(n * 3), s = new Float32Array(n);
  for (let k = 0; k < n; k++) { const [x, z] = farXZ(3.5, 26); p.set([x, GROUND + 0.01, z], k * 3); s[k] = Math.random(); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("s", new THREE.BufferAttribute(s, 1));
  return new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uFade: { value: 0 }, uPR: { value: 1 } },
    vertexShader: `attribute float s; uniform float uTime; uniform float uPR; varying float vA; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = uPR*(1.0+2.0*s)*20.0/max(0.5,-mv.z); vA = pow(0.5+0.5*sin(uTime*(0.8+s*1.5)+s*40.0),3.0)*exp(-(-mv.z)*0.05); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uFade; varying float vA; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; float a = smoothstep(0.5,0.0,d)*vA*uFade; gl_FragColor = vec4(vec3(0.63,0.89,0.29)*a*0.7, a); }` }));
}
function buildGreenhouse() {
  const lp = [], lc = [], pp = [];
  const tunnels = [[-9.5, -9, 0.3], [-14, -15, 0.15], [8.5, -10, -0.3], [13.5, -16, -0.1], [-2, -20, 1.4], [4.5, -22, 1.5]];
  tunnels.forEach(([cx, cz, rot]) => {
    const L = 9, R = 1.7, ribs = 12, seg = 16;
    const T = (x, y, z) => { const c = Math.cos(rot), s = Math.sin(rot); return [cx + x * c - z * s, GROUND + y, cz + x * s + z * c]; };
    const col = (y) => { const k = y / R; return [0.14 + 0.35 * k, 0.45 + 0.4 * k, 0.4 + 0.2 * k]; };
    for (let r = 0; r <= ribs; r++) { const x = -L / 2 + r / ribs * L; for (let k = 0; k < seg; k++) { const a0 = k / seg * Math.PI, a1 = (k + 1) / seg * Math.PI; const y0 = Math.sin(a0) * R, y1 = Math.sin(a1) * R; lp.push(...T(x, y0, Math.cos(a0) * R), ...T(x, y1, Math.cos(a1) * R)); lc.push(...col(y0), ...col(y1)); } }
    for (let k = 0; k <= 6; k++) { const a = k / 6 * Math.PI, y = Math.sin(a) * R, z = Math.cos(a) * R; lp.push(...T(-L / 2, y, z), ...T(L / 2, y, z)); lc.push(...col(y), ...col(y)); }
    for (let q = 0; q < 260; q++) { const x = rnd(-L / 2 + 0.3, L / 2 - 0.3), row = Math.floor(rnd(0, 3)) - 1; pp.push(...T(x, rnd(0.05, 0.5), row * 0.55 + rnd(-0.08, 0.08))); }
  });
  const g = new THREE.Group();
  const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3)); lg.setAttribute("color", new THREE.Float32BufferAttribute(lc, 3));
  const lm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uFade: { value: 0 } },
    vertexShader: `attribute vec3 color; varying vec3 vC; varying float vD; void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uFade; varying vec3 vC; varying float vD; void main(){ float f = exp(-vD*0.05)*smoothstep(4.0,9.0,vD); gl_FragColor = vec4(vC*0.55*f*uFade, 1.0); }` });
  const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.Float32BufferAttribute(pp, 3));
  const pm = new THREE.PointsMaterial({ size: 0.07, color: 0x70d75c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  g.add(new THREE.LineSegments(lg, lm), new THREE.Points(pg, pm)); g.userData = { lm, pm };
  return g;
}

// ---- 背景稻穗：用第一页那种穗子，散在远处随风摇 ----
function buildEars() {
  const pos = [], col = [], sz = [], hh = [], ph = [];
  const spots = [[-6.5, -9, 1.5], [-3.8, -13, 1.9], [3.6, -6.5, 1.25], [5.6, -10, 1.7], [7.8, -14, 2.0], [1.2, -16, 2.2], [-9, -17, 2.3], [9.5, -7.5, 1.3], [-1.8, -8.5, 1.1], [11, -19, 2.4]];
  spots.forEach(([bx, bz, sc], e) => {
    const lean = (e % 2 ? 1 : -1) * rnd(0.15, 0.4), p0 = rnd(0, 6.283);
    const stem = new THREE.QuadraticBezierCurve3(V(0, 0, 0), V(lean * 0.2, 1.6, 0), V(lean * 0.6, 3.2, 0));
    const rach = new THREE.QuadraticBezierCurve3(V(lean * 0.6, 3.2, 0), V(lean * 0.9 + 0.1, 4.2, 0), V(lean * 1.6 + 0.45, 4.9, 0.02));
    const push = (p, c, s, h) => { pos.push(bx + p.x * sc, GROUND + p.y * sc, bz + p.z * sc); col.push(...c); sz.push(s); hh.push(h); ph.push(p0); };
    for (let k = 0; k < 120; k++) { const t = k / 120, p = stem.getPoint(t); push(p, mul(mix(C.leaf, C.gold, t), 0.55), 0.6, t * 0.65); }
    for (let j = 0; j < 18; j++) {
      const t = (j + 0.5) / 18, p = rach.getPoint(t), tn = rach.getTangent(t).normalize(), side = j % 2 ? 1 : -1;
      const d = V(tn.x * Math.cos(side * 0.6) - tn.y * Math.sin(side * 0.6), tn.x * Math.sin(side * 0.6) + tn.y * Math.cos(side * 0.6), 0).normalize();
      for (let g = 0; g < 2; g++) {
        const c = p.clone().add(d.clone().multiplyScalar(0.07 + g * 0.02)).add(V(0, 0, (g - 0.5) * 0.08));
        for (let k = 0; k < 9; k++) { const u = rnd(-1, 1); const q = c.clone().add(d.clone().multiplyScalar(u * 0.07)); push(V(q.x + rnd(-0.03, 0.03), q.y + rnd(-0.025, 0.025), q.z + rnd(-0.03, 0.03)), mul(mix(C.gold, C.wheat, 0.3 + t * 0.6), rnd(0.5, 0.8)), rnd(0.8, 1.1), 0.65 + t * 0.35); }
        const tip = c.clone().add(d.clone().multiplyScalar(0.08)), ad = d.clone().lerp(tn, 0.78).normalize();
        for (let k = 1; k <= 8; k++) push(tip.clone().add(ad.clone().multiplyScalar(k * 0.075)), mul(C.wheat, 0.35), 0.45, 0.65 + t * 0.35);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("size", new THREE.Float32BufferAttribute(sz, 1)); g.setAttribute("h", new THREE.Float32BufferAttribute(hh, 1)); g.setAttribute("ph", new THREE.Float32BufferAttribute(ph, 1));
  return new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 }, uPR: { value: 1 } },
    vertexShader: `attribute float size; attribute vec3 color; attribute float h; attribute float ph; uniform float uTime; uniform float uPR; varying vec3 vC; varying float vF;
      void main(){ vec3 p = position; float w = h*h; p.x += sin(uTime*0.8 + ph)*0.35*w; p.z += cos(uTime*0.6 + ph)*0.15*w;
        vec4 mv = modelViewMatrix*vec4(p,1.0); float d = -mv.z; gl_PointSize = size*uPR*52.0/max(0.5,d); vC = color*1.9; vF = exp(-max(0.0,d-12.0)*0.05); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uFade; varying vec3 vC; varying float vF; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; float a = pow(smoothstep(0.5,0.0,d),1.5)*vF*uFade; gl_FragColor = vec4(vC*a, a); }` }));
}

function initGL() {
  renderer = new THREE.WebGLRenderer({ canvas: $("gl"), antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: isThumb });
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
  renderer.setClearColor(0x02120f, 1);
  scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0x02120f, 0.04);
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 140); camera.position.set(0, 0.6, 9.6); camera.lookAt(0, 0.1, 0);

  sky = new THREE.Mesh(new THREE.PlaneGeometry(240, 110), new THREE.ShaderMaterial({ depthWrite: false, fog: false, uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vU; uniform float uTime; void main(){ float h = vU.y; vec2 q = vec2(vU.x*9.0, h*4.0); float t = uTime*0.12;
      float n = sin(q.x*1.3 + sin(q.y*2.1 + t)*1.6 + t) * sin(q.y*2.7 + sin(q.x*0.9 - t*0.8)*1.4 - t*0.7);
      float n2 = sin(q.x*2.9 - q.y*1.7 + t*1.3 + sin(q.y*3.3)*0.8) * sin(q.y*4.1 + q.x*0.6 - t);
      float dap = smoothstep(0.35, 0.95, n*0.6 + n2*0.5);
      vec3 base = mix(vec3(0.0,0.004,0.0035), vec3(0.0008,0.011,0.009), smoothstep(0.15,0.75,h));
      base += vec3(0.002,0.03,0.025)*exp(-pow(length(vec2((vU.x-0.66)*2.0,(h-0.5)*2.6)),2.0))*0.5;
      vec3 c = base + mix(vec3(0.03,0.25,0.21), vec3(0.2,0.38,0.16), smoothstep(0.6,1.0,dap))*dap*0.035;
      gl_FragColor = vec4(c,1.0); }` }));
  sky.position.set(0, 4, -42); scene.add(sky);

  world = new THREE.Group(); scene.add(world);
  hero = new THREE.Group(); hero.position.y = -0.35; world.add(hero);

  for (const k in builders) shapes[k] = builders[k]();
  cur = shapes.wheat[0].slice(); ccur = shapes.wheat[1].slice(); scur = shapes.wheat[2].slice();
  [tgt, ctgt, stgt] = shapes.wheat;
  geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(cur, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(ccur, 3));
  geo.setAttribute("size", new THREE.BufferAttribute(scur, 1));
  const pm = new THREE.ShaderMaterial({ vertexShader: pointVS, fragmentShader: pointFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uPR: { value: renderer.getPixelRatio() }, uScan: { value: 0 }, uScanOn: { value: 1 }, uTime: { value: 0 } } });
  hero.add(new THREE.Points(geo, pm));

  awns = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(awnSeg), new THREE.LineBasicMaterial({ color: 0x70d75c, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
  hero.add(awns);

  scanRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 0.985, 96), new THREE.MeshBasicMaterial({ color: 0x70d75c, transparent: true, opacity: 0.7, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  scanRing.rotation.x = -Math.PI / 2; hero.add(scanRing);

  orbit = new THREE.Group(); orbit.position.y = 0.6; orbit.rotation.set(1.15, 0, 0.35); world.add(orbit);
  const oc = new THREE.EllipseCurve(0, 0, 3.4, 3.0, 0, 6.283).getPoints(160).map((p) => V(p.x, p.y, 0));
  const o1 = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(oc), new THREE.LineDashedMaterial({ color: 0x70d75c, transparent: true, opacity: 0.35, dashSize: 0.12, gapSize: 0.08 }));
  o1.computeLineDistances(); orbit.add(o1);
  const oc2 = new THREE.EllipseCurve(0, 0, 4.3, 3.8, 0, 6.283).getPoints(160).map((p) => V(p.x, p.y, 0));
  const o2 = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(oc2), new THREE.LineBasicMaterial({ color: 0x46aa8f, transparent: true, opacity: 0.16 }));
  o2.rotation.z = 0.8; orbit.add(o2);
  sat = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 12), new THREE.MeshBasicMaterial({ color: 0xd0ed35 })); orbit.add(sat);

  grid = new THREE.GridHelper(80, 80, 0x46aa8f, 0x0a594e); grid.position.y = GROUND; grid.material.transparent = true; grid.material.opacity = 0.16; world.add(grid);

  // 丝绸般的光带：每一部分换一组颜色和波形（开场 / 问题一 / 问题二 / 问题三）
  ears = buildEars(); ears.material.uniforms.uPR.value = renderer.getPixelRatio(); world.add(ears);
  water = buildWater(); water.material.uniforms.uPR.value = renderer.getPixelRatio(); world.add(water);
  greenhouse = buildGreenhouse(); world.add(greenhouse);

  // 萤火
  const fl = 520, fpos = new Float32Array(fl * 3), fsp = new Float32Array(fl);
  for (let k = 0; k < fl; k++) { fpos.set([rnd(-15, 15), rnd(0, 9), rnd(-15, 8)], k * 3); fsp[k] = rnd(0.12, 0.5); }
  const flg = new THREE.BufferGeometry(); flg.setAttribute("position", new THREE.BufferAttribute(fpos, 3)); flg.setAttribute("sp", new THREE.BufferAttribute(fsp, 1));
  flies = new THREE.Points(flg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() }, uBoost: { value: 1 } },
    vertexShader: `attribute float sp; uniform float uTime; uniform float uPR; uniform float uBoost; varying float vA; varying float vS; void main(){ vec3 p = position; p.y = mod(position.y + uTime*sp, 9.0) - 3.2; p.x += sin(uTime*sp*2.0 + position.z)*0.3; vec4 mv = modelViewMatrix*vec4(p,1.0); gl_PointSize = uPR*(1.5+sp*4.0)*24.0*(0.6+0.4*uBoost)/max(0.5,-mv.z); vS = sp; vA = (0.4+0.6*sin(uTime*3.0*sp + position.x*5.0)) * smoothstep(-3.2,-2.0,p.y) * smoothstep(5.8,3.0,p.y) * min(1.0, 0.5+0.5*uBoost); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying float vA; varying float vS; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; float a = smoothstep(0.5,0.0,d)*vA; vec3 c = mix(vec3(0.44,0.84,0.36), vec3(0.82,0.93,0.21), step(0.36,vS)); gl_FragColor = vec4(c*a, a); }` }));
  world.add(flies);

  // 无人机
  drone = new THREE.Group();
  const dk = (c) => new THREE.MeshBasicMaterial({ color: c });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.42), dk(0x052c27)); drone.add(body);
  const shell = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.3), dk(0x094c42)); shell.position.y = 0.05; drone.add(shell);
  const rotors = [];
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.035), dk(0x073e37)); arm.position.set(a * 0.17, 0.01, b * 0.17); arm.rotation.y = -Math.atan2(b, a); drone.add(arm);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 12), dk(0x0a594e)); motor.position.set(a * 0.34, 0.035, b * 0.34); drone.add(motor);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.2, 32), new THREE.MeshBasicMaterial({ color: 0xacd8cc, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2; disc.position.set(a * 0.34, 0.065, b * 0.34); drone.add(disc);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.006, 0.025), dk(0x47837a)); blade.position.set(a * 0.34, 0.066, b * 0.34); drone.add(blade); rotors.push(blade);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.12, 0.012), dk(0x073e37)); leg.position.set(a * 0.11, -0.08, b * 0.15); drone.add(leg);
  });
  const cam = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), dk(0x031b17)); cam.position.set(0, -0.07, 0.16); drone.add(cam);
  const lensDot = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), dk(0x46aa8f)); lensDot.position.set(0, -0.08, 0.2); drone.add(lensDot);
  const navG = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), new THREE.MeshBasicMaterial({ color: 0x70d75c, transparent: true })); navG.position.set(0.34, 0.0, 0.34);
  const navR = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffb003, transparent: true })); navR.position.set(-0.34, 0.0, 0.34);
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true })); strobe.position.set(0, -0.04, -0.2);
  drone.add(navG, navR, strobe);
  drone.userData = { rotors, navG, navR, strobe };
  drone.scale.setScalar(1.25); world.add(drone);
  scanLine = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.035), new THREE.MeshBasicMaterial({ color: 0x70d75c, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  scanLine.rotation.x = -Math.PI / 2; world.add(scanLine);
  scanTrail = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uFade: { value: 1 } },
    vertexShader: `varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float uFade; varying vec2 vU; void main(){ float a = pow(vU.y,3.0)*0.018*smoothstep(0.0,0.15,vU.x)*smoothstep(1.0,0.85,vU.x); gl_FragColor = vec4(vec3(0.44,0.84,0.36)*a*uFade, 1.0); }` }));
  scanTrail.rotation.x = -Math.PI / 2; world.add(scanTrail);

  // 数据流
  const SN = 7 * 90, spos = new Float32Array(SN * 3), sseed = new Float32Array(SN);
  for (let k = 0; k < SN; k++) sseed[k] = Math.random();
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(spos, 3));
  streams = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.07, color: 0xd0ed35, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  streamSets = {
    converge: srcPos.map((p) => new THREE.QuadraticBezierCurve3(p, V(p.x * 0.3, p.y + 0.6, p.z * 0.3), poolC.clone())),
    sop: [new THREE.CatmullRomCurve3(sopPos.map((p) => p.clone()))],
    cycle: cycBot.map((p, j) => new THREE.CatmullRomCurve3([p.clone(), cycMid[j].clone(), cycTop.clone().add(V(cycMid[j].x * 0.3, -0.5, 0))])),
    target: DATA.f1Loose.map((d, j) => { const a = tgtA(j), r = tgtR(d.v); return new THREE.QuadraticBezierCurve3(V(Math.cos(a) * 3.2, 0.15 + Math.sin(a) * 3.2, 0.15), V(Math.cos(a + 0.35) * 2.6, 0.15 + Math.sin(a + 0.35) * 2.6, 0.4), V(Math.cos(a) * r, 0.15 + Math.sin(a) * r, 0.15)); }),
  };
  streams.userData = { seed: sseed, curves: streamSets.converge };
  hero.add(streams);

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.72, 0.38, 0.4));
  composer.addPass(new OutputPass());

  const L = $("labels");
  labelEls = Array.from({ length: 40 }, () => { const d = document.createElement("div"); d.className = "lb"; L.append(d); return d; });
  const O = $("orbitTerms");
  orbitEls = TERMS.map(([zh, en], j) => { const d = document.createElement("div"); d.className = "ob"; d.innerHTML = `<b>${esc(zh)}</b><small>${esc(en)}</small>`; O.append(d);
    return { el: d, a: j / TERMS.length * 6.283, y: -1.2 + ((j * 0.6180339) % 1) * 3.6, r: 1 + 0.12 * Math.sin(j * 2.3), op: 0 }; });

  const size = () => {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h;
    if (w > 900) camera.setViewOffset(w, h, -w * 0.23, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    world.scale.setScalar(w < 600 ? 0.7 : 1);
    sizeFx();
  };
  new ResizeObserver(size).observe(document.body); size();
  renderer.setAnimationLoop(frame);
}

function morph(S) {
  shapeNow = S.shape; landNow = S.land || "wheat"; orbitWant = S.orbit || 0; orbitBi = !!S.bi;
  [tgt, ctgt, stgt, labelSet] = shapes[shapeNow];
  labelEls.forEach((d, j) => { const L = labelSet[j]; d.style.opacity = L ? 1 : 0; if (L) { d.innerHTML = (L.html || esc(L.text)) + (L.en ? `<small>${esc(L.en)}</small>` : ""); d.className = "lb " + L.cls; } });
  if (streamSets[shapeNow]) streams.userData.curves = streamSets[shapeNow];
  $("orbitTerms").classList.toggle("bi", orbitBi);
  if (!reduce) burst = 1;
}

// ---- 术语库截图四周：稻穗 + 萤火（2D 画布，叠在截图上） ----
let fx, fxc, fxW = 0, fxH = 0, fxFlies = [], fxDirty = false, glowA, glowB;
function sprite(rgb) {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, `rgba(${rgb},1)`); rg.addColorStop(0.18, `rgba(${rgb},0.55)`); rg.addColorStop(0.5, `rgba(${rgb},0.12)`); rg.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = rg; g.fillRect(0, 0, 64, 64); return c;
}
function sizeFx() {
  fx = $("shotfx"); if (!fx) return; fxc = fx.getContext("2d");
  fxW = innerWidth; fxH = innerHeight; fx.width = Math.max(1, fxW); fx.height = Math.max(1, fxH); // 1 倍分辨率就够，省性能
  if (!glowA) { glowA = sprite("208,237,53"); glowB = sprite("112,215,92"); }
  if (!fxFlies.length) fxFlies = Array.from({ length: 42 }, () => ({ u: Math.random(), sp: rnd(0.012, 0.035) * (Math.random() < 0.5 ? -1 : 1), off: rnd(-1, 1), ph: rnd(0, 6.28), s: rnd(2.2, 4.2), bl: rnd(1.5, 3.5) }));
}
// 稻穗：从截图左右两侧下方长出，穗头向外弯垂，不压住截图内容
const RICE = [[-1, 0.0, 0.78, 0.10], [-1, 1, 0.64, 0.16], [-1, 2, 0.9, 0.06], [-1, 3, 0.55, 0.22], [1, 0.0, 0.82, 0.08], [1, 1, 0.66, 0.15], [1, 2, 0.92, 0.04], [1, 3, 0.58, 0.2]];
function drawRice(t, cx0, cy0, cw, ch, alpha) {
  const g = fxc, B = cy0 + ch + 36;
  RICE.forEach(([sd, k, hk, lean], j) => {
    const edge = sd < 0 ? cx0 - 18 : cx0 + cw + 18, x0 = edge + sd * k * 20, H = ch * hk * 1.05;
    const sway = Math.sin(t * 0.8 + j * 1.3) * 0.035, a = -Math.PI / 2 + sd * (lean + sway);
    const tx = x0 + Math.cos(a) * H, ty = B + Math.sin(a) * H;
    g.strokeStyle = `rgba(112,215,92,${0.5 * alpha})`; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x0, B); g.quadraticCurveTo(x0 + sd * H * 0.03, B - H * 0.55, tx, ty); g.stroke();
    g.strokeStyle = `rgba(70,170,143,${0.4 * alpha})`; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(x0 + sd * 2, B - H * 0.25); g.quadraticCurveTo(x0 + sd * H * 0.28, B - H * 0.5, x0 + sd * H * 0.42, B - H * 0.38); g.stroke();
    const L = H * 0.42, P = (u) => [tx + sd * L * (0.62 * u), ty - L * 0.16 * u + L * 0.82 * u * u];
    g.strokeStyle = `rgba(208,237,53,${0.55 * alpha})`; g.lineWidth = 1.3; g.beginPath(); g.moveTo(tx, ty);
    for (let q = 1; q <= 14; q++) { const [x, y] = P(q / 14); g.lineTo(x, y); } g.stroke();
    for (let q = 1; q <= 16; q++) {
      const u = q / 16, [x, y] = P(u), side = q % 2 ? 1 : -1, glow = 0.5 + 0.5 * Math.sin(t * 1.6 + j + q * 0.6);
      const gx = x + side * 4.5, gy = y + 5;
      g.globalAlpha = (0.25 + 0.35 * glow) * alpha; g.drawImage(glowA, gx - 9, gy - 9, 18, 18);
      g.globalAlpha = 1; g.fillStyle = `rgba(208,237,53,${(0.45 + 0.3 * glow) * alpha})`;
      g.save(); g.translate(gx, gy); g.rotate(Math.PI / 2 - sd * 0.5 + side * 0.35); g.beginPath(); g.ellipse(0, 0, 5, 2.2, 0, 0, 6.283); g.fill(); g.restore();
    }
  });
  g.globalAlpha = 1;
}
function drawFx(t, alpha) {
  if (!fxc || !fxW) return;
  const g = fxc;
  if (alpha < 0.01) { if (fxDirty) { g.clearRect(0, 0, fxW, fxH); fxDirty = false; } return; }
  g.clearRect(0, 0, fxW, fxH); fxDirty = true;
  const r = $("shot").querySelector(".shotbox").getBoundingClientRect(); if (!r.width) return;
  const cx0 = r.left, cy0 = r.top, cw = r.width, ch = r.height;
  g.globalCompositeOperation = "lighter";
  drawRice(t, cx0, cy0, cw, ch, alpha);
  fxFlies.forEach((f, j) => {
    const u = (f.u + t * f.sp) % 1, a = u * 6.283, rx = cw / 2 + 60 + f.off * 55 + Math.sin(t * 0.7 + f.ph) * 18, ry = ch / 2 + 50 + f.off * 45 + Math.cos(t * 0.6 + f.ph) * 16;
    const x = cx0 + cw / 2 + Math.cos(a) * rx, y = cy0 + ch / 2 + Math.sin(a) * ry, b = Math.pow(0.5 + 0.5 * Math.sin(t * f.bl + f.ph), 2), sz = f.s * 12;
    g.globalAlpha = (0.9 * b + 0.1) * alpha; g.drawImage(j % 3 ? glowA : glowB, x - sz / 2, y - sz / 2, sz, sz);
  });
  g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
}

const v = new THREE.Vector3(), clock = new THREE.Clock();
const fade = { awn: 1, scan: 1, orbit: 1, silk: 1, water: 0, greenhouse: 0, drone: 1, stream: 0, terms: 1, fx: 0, boost: 1 };
let burst = 0;
function frame() {
  const dt = Math.min(0.1, clock.getDelta()), t = clock.elapsedTime, k = reduce ? 1 : 1 - Math.exp(-dt * 3.2), kf = reduce ? 1 : 1 - Math.exp(-dt * 2.4);
  for (let j = 0; j < cur.length; j++) { cur[j] += (tgt[j] - cur[j]) * k; ccur[j] += (ctgt[j] - ccur[j]) * k; }
  for (let j = 0; j < scur.length; j++) scur[j] += (stgt[j] - scur[j]) * k;
  geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = geo.attributes.size.needsUpdate = true;

  const fin = shapeNow === "calm", s0 = shapeNow === "wheat", bright = fin ? 0.6 : AIRY.includes(shapeNow) ? 1 : 0.38;
  const want = { awn: s0 ? 1 : 0, scan: s0 || shapeNow === "page" ? 1 : 0, orbit: s0 || shapeNow === "net" || shapeNow === "cycle" ? 1 : 0,
    silk: bright, water: landNow === "paddy" ? bright : 0, greenhouse: landNow === "greenhouse" ? bright : 0,
    drone: s0 || shapeNow === "sop" || shapeNow === "converge" ? 1 : 0, stream: streamSets[shapeNow] ? 1 : 0, terms: orbitWant, fx: fin ? 1 : 0, boost: fin ? 2.2 : 1.45 };
  for (const key in fade) fade[key] += (want[key] - fade[key]) * kf;
  awns.material.opacity = 0.32 * fade.awn; awns.visible = fade.awn > 0.02;
  const sy = -3.0 + ((t * 0.3) % 1) * 6.2; scanRing.position.y = sy; scanRing.material.opacity = 0.7 * fade.awn; scanRing.visible = fade.awn > 0.02;
  scanRing.scale.setScalar(0.35 + 0.65 * Math.max(0, 1 - Math.abs(sy - 1.5) / 3));
  const pu = hero.children[0].material.uniforms; pu.uScan.value = sy; pu.uScanOn.value = fade.scan; pu.uTime.value = t;
  orbit.visible = fade.orbit > 0.02; orbit.children[0].material.opacity = 0.35 * fade.orbit; orbit.children[1].material.opacity = 0.16 * fade.orbit;
  const sa = t * 0.3; sat.position.set(Math.cos(sa) * 3.4, Math.sin(sa) * 3.0, 0); sat.visible = orbit.visible;
  ears.material.uniforms.uTime.value = t; ears.material.uniforms.uFade.value = 0.35 + 0.65 * fade.silk;
  water.visible = fade.water > 0.01; water.material.uniforms.uTime.value = t; water.material.uniforms.uFade.value = fade.water;
  greenhouse.visible = fade.greenhouse > 0.01; greenhouse.userData.lm.uniforms.uFade.value = fade.greenhouse; greenhouse.userData.pm.opacity = 0.55 * fade.greenhouse;
  grid.material.opacity = 0.12;
  flies.material.uniforms.uTime.value = t; flies.material.uniforms.uBoost.value = fade.boost; sky.material.uniforms.uTime.value = t;

  // 无人机航线：田野上空来回巡航
  drone.visible = fade.drone > 0.02; scanLine.visible = scanTrail.visible = drone.visible;
  if (drone.visible) {
    const dtt = t * 0.09, lane = Math.floor(dtt) % 4, u = dtt % 1, dir = lane % 2 ? -1 : 1;
    const x = (u - 0.5) * 9 * dir + 2.8, z = -5.5 + lane * 1.1;
    drone.position.set(x, 1.4 + Math.sin(t * 1.7) * 0.05, z);
    drone.rotation.set(0, dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0); drone.rotateX(0.12);
    const ud = drone.userData; ud.rotors.forEach((b, j) => { b.rotation.y = t * 38 * (j % 2 ? 1 : -1); });
    ud.navG.material.opacity = ud.navR.material.opacity = fade.drone; ud.strobe.material.opacity = (Math.sin(t * 9) > 0.92 ? 1 : 0.1) * fade.drone;
    drone.scale.setScalar(1.25 * Math.max(0.001, fade.drone));
    scanLine.position.set(x, GROUND + 0.03, z); scanLine.rotation.z = Math.PI / 2; scanLine.material.opacity = (0.45 + 0.15 * Math.sin(t * 6)) * fade.drone;
    scanTrail.position.set(x - dir * 1.6, GROUND + 0.02, z); scanTrail.rotation.z = dir > 0 ? Math.PI / 2 : -Math.PI / 2; scanTrail.material.uniforms.uFade.value = fade.drone;
  }

  streams.material.opacity = 0.9 * fade.stream; streams.visible = fade.stream > 0.02;
  if (streams.visible) {
    const arr = streams.geometry.attributes.position.array, { seed, curves } = streams.userData;
    for (let q = 0; q < seed.length; q++) { const c = curves[q % curves.length], u = (seed[q] + t * 0.22) % 1, p = c.getPoint(u); arr[q * 3] = p.x; arr[q * 3 + 1] = p.y; arr[q * 3 + 2] = p.z; }
    streams.geometry.attributes.position.needsUpdate = true;
  }

  hero.rotation.z = s0 && !reduce ? Math.sin(t * 0.9) * 0.025 : hero.rotation.z * 0.95;
  burst *= 0.96;
  if (FLAT.includes(shapeNow)) { const face = Math.round(try_ / 6.2832) * 6.2832 + (reduce ? 0 : Math.sin(t * 0.35) * 0.22); if (performance.now() - lastDrag > 2500) try_ += (face - try_) * 0.02; }
  else if (!reduce) try_ += 0.0011 + burst * 0.01;
  rx += (trx - rx) * 0.1; ry += (try_ - ry) * 0.1;
  if (reduce) { rx = trx; ry = try_; }
  world.rotation.set(rx * 0.6, ry, 0);
  camera.position.z = 9.6 - burst * 0.9;

  composer.render();

  const w = innerWidth, h = innerHeight; hero.updateMatrixWorld();
  if (labelSet.length) {
    labelSet.forEach((L, j) => {
      v.copy(L.pos).applyMatrix4(hero.matrixWorld).project(camera);
      const d = labelEls[j]; d.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px,${((1 - v.y) / 2 * h).toFixed(1)}px) translate(${L.left ? "0" : L.right ? "-100%" : "-50%"},${L.under ? "0" : "-100%"})`;
      d.style.zIndex = String(Math.round((1 - v.z) * 1000));
    });
  }

  // 环绕的术语：沿椭圆轨道慢慢绕主体转，前亮后暗；左侧文字区淡出
  const ot = fade.terms;
  if (ot > 0.01) {
    const wide = orbitBi ? 1.12 : 1, spin = reduce ? 0 : t * 0.05;
    orbitEls.forEach((o, j) => {
      const a = o.a + spin, Rx = 4.6 * o.r * wide, Rz = 3.0 * o.r;
      v.set(Math.cos(a) * Rx, o.y + Math.sin(t * 0.4 + j) * 0.12, Math.sin(a) * Rz).applyMatrix4(hero.matrixWorld);
      const front = Math.max(0, Math.min(1, (v.z + 3.2) / 6.4));
      v.project(camera);
      const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h, left = Math.max(0, Math.min(1, (x / w - 0.44) / 0.1)), sc = 0.72 + 0.5 * front;
      const op = ot * left * (0.18 + 0.72 * front) * (orbitBi ? 1 : 0.85);
      o.el.style.opacity = op.toFixed(3);
      o.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${sc.toFixed(3)})`;
      o.el.style.zIndex = front > 0.55 && !orbitBi ? "7" : "3";
    });
  } else if (orbitEls.length && orbitEls[0].el.style.opacity !== "0") orbitEls.forEach((o) => { o.el.style.opacity = "0"; });

  drawFx(t, fade.fx);
}

// ================= 大屏启动 =================
// 结尾截图提前加载，翻到最后一页时直接显示
if (!isRemote) STEPS.forEach((S) => { if (S.shot) { const im = new Image(); im.decoding = "async"; im.src = S.shot.src; } });
if (!isRemote) {
  $("hud").innerHTML = HUD.map((s) => `<span>${esc(s)}</span>`).join("");
  addEventListener("keydown", (e) => {
    if (["ArrowRight", "PageDown", " ", "ArrowDown", "Enter"].includes(e.key)) { e.preventDefault(); go(step + 1); }
    if (["ArrowLeft", "PageUp", "ArrowUp"].includes(e.key)) { e.preventDefault(); go(step - 1); }
    if (e.key === "q" || e.key === "Q") { $("qr").hidden ? showQR() : hideQR(); }
    if (e.key === "f" || e.key === "F") { document.documentElement.requestFullscreen?.().catch(() => {}); }
    if (e.key === "Home") go(0);
    if (e.key === "End") go(STEPS.length - 1);
  });
  bindDrag($("gl"));
  try { initGL(); } catch (err) { document.body.classList.add("nogl"); console.error(err); }
  const start = Number(qs.get("s")); go(Number.isInteger(start) ? start : 0, true); if (step === 0) showQR(); connect();
}
// 生成缩略图用：把 3D 画面和稻穗萤火冻结成图片，便于无界面浏览器截图
if (isThumb && !isRemote) setTimeout(() => {
  for (const id of ["gl", "shotfx"]) { const c = $(id); if (!c) continue; try { const im = new Image(); im.src = c.toDataURL("image/png"); im.style.cssText = getComputedStyle(c).cssText; im.className = "frozen"; im.id = id + "_img"; c.replaceWith(im); } catch (e) { console.error(e); } }
}, Number(qs.get("t")) || 2500);
