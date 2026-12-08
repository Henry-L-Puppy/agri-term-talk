import * as THREE from "three";
import { EffectComposer } from "../vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../vendor/addons/postprocessing/OutputPass.js";
import { DATA, STEPS, NET, HUD, RELAY, SOURCES } from "./data.js";

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const REMOTE = qs.get("remote");
const isRemote = !!REMOTE;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const pad2 = (n) => String(n).padStart(2, "0");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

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
    if (Number.isFinite(d.rx)) trx = Math.max(-1.2, Math.min(1.2, d.rx));
    if (Number.isFinite(d.ry) && Math.abs(d.ry - try_) > 1e-4) { try_ = d.ry; lastDrag = performance.now(); }
  });
}
let lastSend = 0;
function send(force, rot) {
  if (!client || !connected) return;
  const t = performance.now(); if (!force && t - lastSend < 45) return; lastSend = t;
  client.publish(TOPIC, JSON.stringify(rot ? { step, rx: trx, ry: try_ } : { step }), { qos: 0, retain: false });
}

// ================= 文案 / 翻页 =================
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
    $("kick").textContent = S.kick; $("title").textContent = S.title; $("sub").textContent = S.sub || ""; $("sub").hidden = !S.sub;
    const nm = $("num"); nm.hidden = !(S.num || S.numText);
    if (S.num) countUp(nm, S.num); else if (S.numText) nm.textContent = S.numText;
    $("pts").innerHTML = (S.pts || []).map((p) => `<li>${esc(p).replace(/【([^】]*)】/g, '<mark>【$1】</mark>')}</li>`).join("");
    st.classList.remove("out");
  }, 420);
  if (step > 0) hideQR();
  if (scene) morph(S.shape);
}
function countUp(el, to) { const t0 = performance.now(); const f = (t) => { const k = Math.min(1, (t - t0) / 1500); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }

function bindDrag(el) {
  let p = null;
  el.addEventListener("pointerdown", (e) => { p = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); });
  el.addEventListener("pointermove", (e) => {
    if (!p) return;
    try_ += (e.clientX - p[0]) * 0.008; trx = Math.max(-1.2, Math.min(1.2, trx + (e.clientY - p[1]) * 0.006));
    p = [e.clientX, e.clientY]; lastDrag = performance.now(); send(false, true);
  });
  const end = () => { if (p) send(true, true); p = null; };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
}

// ================= 遥控端 =================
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

// ================= 大屏：二维码 =================
function remoteURL() { return location.origin + location.pathname + "?remote=" + room; }
function showQR() {
  const box = $("qr"); if (!box || !window.qrcode) return;
  const q = qrcode(0, "M"); q.addData(remoteURL()); q.make();
  $("qrimg").innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  $("qrcode").textContent = "房间 " + room;
  box.hidden = false;
}
function hideQR() { const b = $("qr"); if (b) b.hidden = true; }

// ================= 3D =================
let scene, camera, renderer, composer, world, hero, field, flies, awns, scanRing, orbit, sat, grid, sky, drone, streams;
let geo, cur, ccur, scur, tgt, ctgt, stgt, labelSet = [], labelEls = [], shapeNow = 0;
const N = 3200;
const C = {
  lime: [0.78, 0.9, 0.35], teal: [0.25, 0.7, 0.56], gold: [0.89, 0.69, 0.29], wheat: [0.95, 0.83, 0.54],
  amber: [0.85, 0.56, 0.23], dim: [0.12, 0.17, 0.14], leaf: [0.24, 0.46, 0.3], ink: [0.9, 0.88, 0.8],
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
    K.set(mix(C.dim, C.wheat, Math.random() * 0.25).map((v) => v * rnd(0.6, 1.3)), i * 3); Z[i] = rnd(0.3, 0.7);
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
        const R = 2.0 + rnd(-0.2, 0.2) + push;
        put(P, K, Z, i, V(Math.cos(a) * R, Math.sin(a) * R * 0.98 + 0.2, rnd(-0.18, 0.18) - (seg.bad ? push * 0.6 : 0)), seg.bad ? mul(col, 0.85) : col, seg.bad ? 0.75 : 1.05);
      }
    }
    const am = a0 + span / 2;
    labels.push({ text: `${seg.name} ${seg.n}`, pos: V(Math.cos(am) * 3.05, Math.sin(am) * 3.05 + 0.2, 0), cls: seg.bad ? "bad" : seg.c === "lime" ? "hub" : "agri" });
    a0 += span;
  });
  labels.push({ text: "222", pos: V(0, 0.45, 0), cls: "big" });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 3 判定规范：两个维度 × 四个类别 ----
function buildQuad() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const cells = [
    { x: 1, y: 1, name: "专业术语", c: C.lime, n: 230 }, { x: -1, y: 1, name: "领域常用词", c: C.wheat, n: 160 },
    { x: 1, y: -1, name: "领域外术语", c: C.teal, n: 110 }, { x: -1, y: -1, name: "非术语", c: mul(C.ink, 0.35), n: 120 },
  ];
  cells.forEach((cell) => {
    const cx = cell.x * 1.3, cy = cell.y * 1.15 + 0.2;
    for (let k = 0; k < cell.n * 2; k++, i++) put(P, K, Z, i, V(cx + rnd(-0.95, 0.95) * Math.random(), cy + rnd(-0.8, 0.8) * Math.random(), rnd(-0.3, 0.3)), mul(cell.c, rnd(0.6, 1.05)), rnd(0.7, 1.15));
    labels.push({ text: cell.name, pos: V(cx, cy + 0.05, 0.35), cls: cell.name === "专业术语" ? "hub" : "agri" });
  });
  for (let k = 0; k < 260; k++, i++) { const t = rnd(-2.7, 2.7); put(P, K, Z, i, V(t, 0.2, 0), mul(C.gold, 0.6), 0.5); }
  for (let k = 0; k < 230; k++, i++) { const t = rnd(-2.3, 2.3); put(P, K, Z, i, V(0, t + 0.2, 0), mul(C.gold, 0.6), 0.5); }
  for (let k = 0; k < 70; k++, i++) put(P, K, Z, i, V(3.0 + rnd(-0.18, 0.18), 1.9 + rnd(-0.18, 0.18), rnd(-0.18, 0.18)), C.amber, 1.1);
  labels.push({ text: "专名", pos: V(3.0, 2.15, 0), cls: "agri" }, { text: "领域相关性 →", pos: V(2.2, 0.0, 0), cls: "axis" }, { text: "词汇专门性 ↑", pos: V(0.15, 2.65, 0), cls: "axis" });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 4 七个来源汇成候选池 ----
const srcPos = SOURCES.map((_, j) => { const a = j / SOURCES.length * 6.283 + 0.4; return V(Math.cos(a) * 3.3, 2.1 + Math.sin(j * 2.1) * 0.25, Math.sin(a) * 2.2 - 0.4); });
const poolC = V(0, -0.4, 0);
function buildConverge() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  srcPos.forEach((p, j) => {
    for (let k = 0; k < 40; k++, i++) put(P, K, Z, i, V(p.x + rnd(-0.13, 0.13), p.y + rnd(-0.13, 0.13), p.z + rnd(-0.13, 0.13)), j < 2 ? C.wheat : C.teal, 1.3);
    labels.push({ text: SOURCES[j], pos: p.clone().add(V(0, 0.35, 0)), cls: j < 2 ? "agri" : "tech" });
  });
  for (let k = 0; k < DATA.pool; k++, i++) {
    const y = 1 - 2 * (k + 0.5) / DATA.pool, r = Math.sqrt(1 - y * y), th = k * 2.39996, R = rnd(0.9, 1.5);
    put(P, K, Z, i, V(poolC.x + Math.cos(th) * r * R, poolC.y + y * R, poolC.z + Math.sin(th) * r * R), Math.random() < 0.6 ? C.lime : C.wheat, rnd(1.0, 1.5));
  }
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 5 术语关系网：信息技术术语归入本领域 ----
function buildNet() {
  const [P, K, Z] = blank(); let i = 0;
  const nodes = [{ n: NET.hub, c: "hub" }].concat(NET.tech.map((n) => ({ n, c: "tech" })), NET.agri.map((n) => ({ n, c: "agri" })));
  const pos = [V(0, 0.2, 0)];
  const ring = (arr, R, y0, off) => arr.forEach((_, j) => { const a = j / arr.length * 6.283 + off; pos.push(V(Math.cos(a) * R, y0 + Math.sin(j * 1.7) * 0.35, Math.sin(a) * R)); });
  ring(NET.tech, 2.5, 1.45, 0); ring(NET.agri, 2.7, -1.15, 0.4);
  const idx = (n) => nodes.findIndex((o) => o.n === n);
  const E = []; for (let j = 1; j < nodes.length; j++) E.push([0, j]); NET.cross.forEach(([a, b]) => E.push([idx(a), idx(b)]));
  nodes.forEach((o, j) => {
    const cnt = o.c === "hub" ? 70 : 26, r = o.c === "hub" ? 0.18 : 0.08;
    for (let k = 0; k < cnt; k++, i++) put(P, K, Z, i, V(pos[j].x + rnd(-r, r), pos[j].y + rnd(-r, r), pos[j].z + rnd(-r, r)), o.c === "hub" ? C.wheat : o.c === "tech" ? C.lime : C.gold, o.c === "hub" ? 1.9 : 1.4);
  });
  const per = Math.floor((N - i - 600) / E.length);
  E.forEach(([a, b]) => { for (let k = 0; k < per; k++, i++) { const p = pos[a].clone().lerp(pos[b], (k + 0.5) / per); put(P, K, Z, i, p, mul(a === 0 ? C.wheat : C.teal, 0.55), 0.6); } });
  const labels = nodes.map((o, j) => ({ text: o.n, pos: pos[j].clone().add(V(0, 0.3, 0)), cls: o.c }));
  labels.push({ text: "信息技术术语 · 属于本领域（v1.1）", pos: V(0, 2.75, 0), cls: "axis" });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 6 七根光柱：宽松 F1 ----
function buildPillars() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const L = DATA.f1Loose, base = -2.0, best = Math.max(...L.map((d) => d.v));
  L.forEach((d, j) => {
    const a = j / L.length * 6.283 + 0.25, R = 2.6, cx = Math.cos(a) * R, cz = Math.sin(a) * R, H = d.v * 4.6;
    const col = d.v === best ? C.lime : d.kind === "llm" ? C.teal : C.gold;
    for (let k = 0; k < 200; k++, i++) {
      const top = k >= 168, y = top ? base + H + rnd(-0.03, 0.03) : base + Math.pow(Math.random(), 0.8) * H;
      put(P, K, Z, i, V(cx + rnd(-0.16, 0.16), y, cz + rnd(-0.16, 0.16)), top ? col.map((v) => Math.min(1, v * 1.25)) : mul(col, 0.45 + 0.5 * (y - base) / H), top ? 1.5 : 0.85);
    }
    labels.push({ text: d.name + "  " + d.v.toFixed(3), pos: V(cx, base + H + 0.4, cz), cls: d.v === best ? "hub" : d.kind === "llm" ? "tech" : "agri" });
  });
  for (let k = 0; k < 500; k++, i++) { const a = rnd(0, 6.283), R = rnd(0.5, 3.6); put(P, K, Z, i, V(Math.cos(a) * R, base - 0.02, Math.sin(a) * R), mul(mix(C.dim, C.gold, Math.random() * 0.4), 1), 0.45); }
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 7 投票集成曲线 ----
function buildCurve() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const X = (k) => (k - 4) * 0.85, Y = (v) => v * 3.6 - 1.7;
  const series = [["P", "准确率 P", C.teal], ["R", "召回率 R", C.wheat], ["F1", "F1", C.lime]];
  series.forEach(([key, name, col], si) => {
    const pts = DATA.vote[key].map((v, k) => V(X(k + 1), Y(v), si * 0.25 - 0.25));
    const cv = new THREE.CatmullRomCurve3(pts);
    for (let k = 0; k < 280; k++, i++) put(P, K, Z, i, cv.getPoint(k / 279), mul(col, 0.8), key === "F1" ? 1.0 : 0.75);
    pts.forEach((p) => { for (let q = 0; q < 14; q++, i++) put(P, K, Z, i, p.clone().add(V(rnd(-0.05, 0.05), rnd(-0.05, 0.05), rnd(-0.05, 0.05))), col, 1.4); });
    const last = pts[pts.length - 1];
    labels.push({ text: name, pos: last.clone().add(V(0.55, 0, 0)), cls: key === "F1" ? "hub" : key === "R" ? "agri" : "tech" });
  });
  for (let k = 0; k < 7; k++) { labels.push({ text: "≥" + (k + 1), pos: V(X(k + 1), -2.05, 0), cls: "axis" }); for (let q = 0; q < 30; q++, i++) put(P, K, Z, i, V(X(k + 1), rnd(-1.75, 1.95), 0), mul(C.dim, 2.2), 0.4); }
  for (let q = 0; q < 160; q++, i++) put(P, K, Z, i, V(X(2) + rnd(-0.04, 0.04), rnd(-1.75, 2.0), rnd(-0.3, 0.3)), mul(C.lime, 0.5), 0.7);
  labels.push({ text: "全量 F1 " + DATA.vote.F1[1].toFixed(3), pos: V(X(2) + 0.2, Y(DATA.vote.F1[1]) + 0.45, 0), cls: "hub" });
  labels.push({ text: "至少被 k 个来源抽到", pos: V(0, -2.45, 0), cls: "axis" });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 8 译名来源三级 ----
function buildTiers() {
  const [P, K, Z] = blank(); let i = 0; const labels = [];
  const tiers = [["L1 权威来源", 1.1, 1.3, C.lime, 380], ["L2 文献参考", 1.9, 0.2, C.wheat, 520], ["L3 AI 线索", 2.7, -0.9, mul(C.teal, 0.7), 700]];
  tiers.forEach(([name, R, y, col, n], ti) => {
    for (let k = 0; k < n; k++, i++) { const a = rnd(0, 6.283), r = R * Math.sqrt(rnd(0.75, 1)); put(P, K, Z, i, V(Math.cos(a) * r, y + rnd(-0.03, 0.03), Math.sin(a) * r), mul(col, rnd(0.7, 1.05)), ti === 0 ? 1.2 : 0.9); }
    for (let k = 0; k < 90; k++, i++) { const a = rnd(0, 6.283), r = rnd(0, R * 0.7); put(P, K, Z, i, V(Math.cos(a) * r, y, Math.sin(a) * r), mul(col, 0.3), 0.5); }
    labels.push({ text: name, pos: V(R + 0.25, y + 0.1, 0), cls: ti === 0 ? "hub" : ti === 1 ? "agri" : "tech", left: true });
  });
  for (let k = 0; k < 260; k++, i++) put(P, K, Z, i, V(rnd(-0.02, 0.02), rnd(-0.9, 2.4), rnd(-0.02, 0.02)), mul(C.lime, 0.5), 0.6);
  labels.push({ text: "术语库", pos: V(0, 2.65, 0), cls: "big" });
  stars(P, K, Z, i); return [P, K, Z, labels];
}

// ---- 着色器 ----
const pointVS = `attribute float size; attribute vec3 color; varying vec3 vC; uniform float uPR; uniform float uScan; uniform float uScanOn; uniform float uTime;
void main(){ vec3 p = position; p += 0.012*vec3(sin(uTime*1.3+position.y*3.0), cos(uTime*1.1+position.x*3.0), sin(uTime*0.9+position.z*3.0));
 vec4 mv = modelViewMatrix*vec4(p,1.0); gl_PointSize = size*uPR*44.0/max(0.1,-mv.z);
 float s = uScanOn*smoothstep(0.22,0.0,abs(position.y-uScan)); vC = color*(1.0+s*1.6); gl_Position = projectionMatrix*mv; }`;
const pointFS = `varying vec3 vC; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; float a = pow(smoothstep(0.5,0.0,d),1.6); gl_FragColor = vec4(vC*a, a); }`;

const shapes = [];
const builders = [buildWheat, buildPage, buildDonut, buildQuad, buildConverge, buildNet, buildPillars, buildCurve, buildTiers];

function initGL() {
  renderer = new THREE.WebGLRenderer({ canvas: $("gl"), antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setClearColor(0x000000, 1);
  scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0x050403, 0.04);
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 140); camera.position.set(0, 0.6, 9.6); camera.lookAt(0, 0.1, 0);

  // 天空：地平线一道暖金色的光（金色时刻）
  sky = new THREE.Mesh(new THREE.PlaneGeometry(160, 50), new THREE.ShaderMaterial({ depthWrite: false, fog: false, uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vU; uniform float uTime; void main(){ float h = vU.y; float band = exp(-pow((h-0.30)*7.5,2.0)); float glow = exp(-pow((h-0.30)*2.6,2.0));
      float sun = exp(-pow(length(vec2((vU.x-0.62)*3.2, (h-0.31)*6.0)),2.0)*3.0);
      vec3 c = vec3(0.85,0.52,0.18)*band*0.07 + vec3(0.55,0.33,0.12)*glow*0.06 + vec3(1.0,0.78,0.42)*sun*0.09*(0.92+0.08*sin(uTime*0.5));
      c *= smoothstep(0.12,0.3,h); gl_FragColor = vec4(c,1.0); }` }));
  sky.position.set(0, 7.5, -42); scene.add(sky);

  world = new THREE.Group(); scene.add(world);
  hero = new THREE.Group(); hero.position.y = -0.35; world.add(hero);

  builders.forEach((b) => shapes.push(b()));
  cur = shapes[0][0].slice(); ccur = shapes[0][1].slice(); scur = shapes[0][2].slice();
  [tgt, ctgt, stgt] = shapes[0];
  geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(cur, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(ccur, 3));
  geo.setAttribute("size", new THREE.BufferAttribute(scur, 1));
  const pm = new THREE.ShaderMaterial({ vertexShader: pointVS, fragmentShader: pointFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uPR: { value: renderer.getPixelRatio() }, uScan: { value: 0 }, uScanOn: { value: 1 }, uTime: { value: 0 } } });
  hero.add(new THREE.Points(geo, pm));

  awns = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(awnSeg), new THREE.LineBasicMaterial({ color: 0xe9c46a, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
  hero.add(awns);

  scanRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 0.985, 96), new THREE.MeshBasicMaterial({ color: 0xc8e65a, transparent: true, opacity: 0.7, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  scanRing.rotation.x = -Math.PI / 2; hero.add(scanRing);

  orbit = new THREE.Group(); orbit.position.y = 0.6; orbit.rotation.set(1.15, 0, 0.35); world.add(orbit);
  const oc = new THREE.EllipseCurve(0, 0, 3.4, 3.0, 0, 6.283).getPoints(160).map((p) => V(p.x, p.y, 0));
  const o1 = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(oc), new THREE.LineDashedMaterial({ color: 0xd9b25a, transparent: true, opacity: 0.35, dashSize: 0.12, gapSize: 0.08 }));
  o1.computeLineDistances(); orbit.add(o1);
  const oc2 = new THREE.EllipseCurve(0, 0, 4.3, 3.8, 0, 6.283).getPoints(160).map((p) => V(p.x, p.y, 0));
  const o2 = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(oc2), new THREE.LineBasicMaterial({ color: 0x3fb28f, transparent: true, opacity: 0.16 }));
  o2.rotation.z = 0.8; orbit.add(o2);
  sat = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 12), new THREE.MeshBasicMaterial({ color: 0xf2dc8a })); orbit.add(sat);

  grid = new THREE.GridHelper(80, 80, 0x8a6a2a, 0x2a2416); grid.position.y = GROUND; grid.material.transparent = true; grid.material.opacity = 0.2; world.add(grid);

  // 麦田（随风摆动，金色麦穗）
  const fp = [], fh = [];
  for (let s = 0; s < 520; s++) {
    const a = rnd(0, 6.283), R = rnd(3.8, 26), x = Math.cos(a) * R, z = Math.sin(a) * R - 3, H = rnd(2.2, 3.6), bend = rnd(-0.25, 0.25);
    let prev = [x, GROUND, z, 0];
    for (let k = 1; k <= 7; k++) { const t = k / 7, p = [x + bend * t * t, GROUND + H * t, z + bend * 0.4 * t * t, t]; fp.push(...prev.slice(0, 3), ...p.slice(0, 3)); fh.push(prev[3], t); prev = p; }
    for (let k = 0; k < 5; k++) { const t0 = 0.8 + k * 0.04, y = GROUND + H * t0, ox = x + bend * t0 * t0; fp.push(ox, y, z, ox + rnd(0.05, 0.13) * (k % 2 ? 1 : -1), y + 0.2, z); fh.push(t0, 1); }
  }
  const fg = new THREE.BufferGeometry(); fg.setAttribute("position", new THREE.Float32BufferAttribute(fp, 3)); fg.setAttribute("h", new THREE.Float32BufferAttribute(fh, 1));
  field = new THREE.LineSegments(fg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 } },
    vertexShader: `attribute float h; uniform float uTime; varying float vH; varying float vD; void main(){ vec3 p = position; float w = h*h; p.x += sin(uTime*1.0 + position.x*0.3 + position.z*0.2)*0.22*w; p.z += cos(uTime*0.7 + position.x*0.2)*0.1*w; vH = h; vec4 mv = modelViewMatrix*vec4(p,1.0); vD = -mv.z; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uFade; varying float vH; varying float vD; void main(){ vec3 c = mix(vec3(0.16,0.3,0.2), vec3(0.95,0.74,0.36), smoothstep(0.55,1.0,vH)); float f = exp(-vD*0.065) * smoothstep(4.0, 10.0, vD); gl_FragColor = vec4(c*(0.08+0.6*vH*vH)*f*uFade, 1.0); }` }));
  world.add(field);

  // 萤火 / 数据微粒
  const fl = 420, fpos = new Float32Array(fl * 3), fsp = new Float32Array(fl);
  for (let k = 0; k < fl; k++) { fpos.set([rnd(-15, 15), rnd(0, 9), rnd(-15, 8)], k * 3); fsp[k] = rnd(0.12, 0.5); }
  const flg = new THREE.BufferGeometry(); flg.setAttribute("position", new THREE.BufferAttribute(fpos, 3)); flg.setAttribute("sp", new THREE.BufferAttribute(fsp, 1));
  flies = new THREE.Points(flg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() } },
    vertexShader: `attribute float sp; uniform float uTime; uniform float uPR; varying float vA; varying float vS; void main(){ vec3 p = position; p.y = mod(position.y + uTime*sp, 9.0) - 3.2; p.x += sin(uTime*sp*2.0 + position.z)*0.3; vec4 mv = modelViewMatrix*vec4(p,1.0); gl_PointSize = uPR*(1.5+sp*4.0)*24.0/max(0.5,-mv.z); vS = sp; vA = (0.4+0.6*sin(uTime*3.0*sp + position.x*5.0)) * smoothstep(-3.2,-2.0,p.y) * smoothstep(5.8,3.0,p.y); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying float vA; varying float vS; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; float a = smoothstep(0.5,0.0,d)*vA; vec3 c = mix(vec3(0.95,0.78,0.42), vec3(0.78,0.9,0.35), step(0.36,vS)); gl_FragColor = vec4(c*a, a); }` }));
  world.add(flies);

  // 无人机：沿航线巡田，向下投扫描光锥
  drone = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.34), new THREE.MeshBasicMaterial({ color: 0x2a3a30 })); drone.add(body);
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.02, 0.03), new THREE.MeshBasicMaterial({ color: 0x3a4a40 })); arm.rotation.y = Math.atan2(b, a); drone.add(arm);
    const rotor = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.1, 24), new THREE.MeshBasicMaterial({ color: 0xc8e65a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    rotor.rotation.x = -Math.PI / 2; rotor.position.set(a * 0.25, 0.03, b * 0.25); drone.add(rotor);
  });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff9a4a })); led.position.set(0, -0.04, 0.17); drone.add(led);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.0, 3.4, 40, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uFade: { value: 1 } },
    vertexShader: `varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float uFade; varying float vY; void main(){ gl_FragColor = vec4(vec3(0.78,0.9,0.35)*0.16*pow(vY,1.5)*uFade, 1.0); }` }));
  cone.position.y = -1.72; drone.add(cone);
  const spot = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 48), new THREE.MeshBasicMaterial({ color: 0xc8e65a, transparent: true, opacity: 0.5, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  spot.rotation.x = -Math.PI / 2; spot.position.y = -3.4; drone.add(spot);
  drone.scale.setScalar(0.9); world.add(drone);

  // 数据流：7 个来源 → 候选池（第 5 屏）
  const SN = 7 * 90, spos = new Float32Array(SN * 3), sseed = new Float32Array(SN);
  for (let k = 0; k < SN; k++) sseed[k] = Math.random();
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(spos, 3));
  streams = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.07, color: 0xd9ef8f, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  streams.userData = { seed: sseed, curves: srcPos.map((p) => new THREE.QuadraticBezierCurve3(p, V(p.x * 0.3, p.y + 0.6, p.z * 0.3), poolC.clone())) };
  hero.add(streams);

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.72, 0.38, 0.26));
  composer.addPass(new OutputPass());

  const L = $("labels");
  labelEls = Array.from({ length: 32 }, () => { const d = document.createElement("div"); d.className = "lb"; L.append(d); return d; });

  const size = () => {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h;
    if (w > 900) camera.setViewOffset(w, h, -w * 0.19, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    world.scale.setScalar(w < 600 ? 0.7 : 1);
  };
  new ResizeObserver(size).observe(document.body); size();
  renderer.setAnimationLoop(frame);
}

function morph(s) {
  shapeNow = s; [tgt, ctgt, stgt, labelSet] = shapes[s];
  labelEls.forEach((d, j) => { const L = labelSet[j]; d.style.opacity = L ? 1 : 0; if (L) { d.textContent = L.text; d.className = "lb " + L.cls + (L.left ? " left" : ""); } });
  if (!reduce) burst = 1;
}

const v = new THREE.Vector3(), clock = new THREE.Clock();
const fade = { awn: 1, scan: 1, orbit: 1, field: 1, drone: 1, stream: 0 };
let burst = 0;
function frame() {
  const dt = Math.min(0.1, clock.getDelta()), t = clock.elapsedTime, k = reduce ? 1 : 1 - Math.exp(-dt * 3.2), kf = 1 - Math.exp(-dt * 3);
  for (let j = 0; j < cur.length; j++) { cur[j] += (tgt[j] - cur[j]) * k; ccur[j] += (ctgt[j] - ccur[j]) * k; }
  for (let j = 0; j < scur.length; j++) scur[j] += (stgt[j] - scur[j]) * k;
  geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = geo.attributes.size.needsUpdate = true;

  const s0 = shapeNow === 0;
  const want = { awn: s0 ? 1 : 0, scan: s0 ? 1 : 0, orbit: s0 || shapeNow === 5 ? 1 : 0, field: [0, 1, 4].includes(shapeNow) ? 1 : 0.4, drone: [0, 1, 8].includes(shapeNow) ? 1 : 0, stream: shapeNow === 4 ? 1 : 0 };
  for (const key in fade) fade[key] += (want[key] - fade[key]) * kf;
  awns.material.opacity = 0.32 * fade.awn; awns.visible = fade.awn > 0.02;
  const sy = -3.0 + ((t * 0.3) % 1) * 6.2; scanRing.position.y = sy; scanRing.material.opacity = 0.7 * fade.scan; scanRing.visible = fade.scan > 0.02;
  scanRing.scale.setScalar(0.35 + 0.65 * Math.max(0, 1 - Math.abs(sy - 1.5) / 3));
  const pu = hero.children[0].material.uniforms; pu.uScan.value = sy; pu.uScanOn.value = fade.scan; pu.uTime.value = t;
  orbit.visible = fade.orbit > 0.02; orbit.children[0].material.opacity = 0.35 * fade.orbit; orbit.children[1].material.opacity = 0.16 * fade.orbit;
  const sa = t * 0.3; sat.position.set(Math.cos(sa) * 3.4, Math.sin(sa) * 3.0, 0); sat.visible = orbit.visible;
  field.material.uniforms.uTime.value = t; field.material.uniforms.uFade.value = fade.field;
  flies.material.uniforms.uTime.value = t; sky.material.uniforms.uTime.value = t;

  // 无人机航线：麦田上空来回巡航
  drone.visible = fade.drone > 0.02;
  if (drone.visible) {
    const dt = t * 0.09, lane = Math.floor(dt) % 4, u = dt % 1, dir = lane % 2 ? -1 : 1;
    const x = (u - 0.5) * 9 * dir + 2.8, z = -5.5 + lane * 1.1;
    drone.position.set(x, 1.6 + Math.sin(t * 1.7) * 0.06, z);
    drone.rotation.set(0, dir > 0 ? 0 : Math.PI, Math.sin(t * 1.3) * 0.05 - dir * 0.08);
    drone.children.forEach((c) => { if (c.material) { if (c.material.uniforms) c.material.uniforms.uFade.value = fade.drone; else if (c.material.transparent) c.material.opacity = (c.geometry.type === "RingGeometry" && c.position.y < -1 ? 0.5 : 0.8) * fade.drone; } });
    drone.scale.setScalar(0.9 * Math.max(0.001, fade.drone));
  }

  // 数据流
  streams.material.opacity = 0.9 * fade.stream; streams.visible = fade.stream > 0.02;
  if (streams.visible) {
    const arr = streams.geometry.attributes.position.array, { seed, curves } = streams.userData;
    for (let q = 0; q < seed.length; q++) { const c = curves[q % 7], u = (seed[q] + t * 0.22) % 1, p = c.getPoint(u); arr[q * 3] = p.x; arr[q * 3 + 1] = p.y; arr[q * 3 + 2] = p.z; }
    streams.geometry.attributes.position.needsUpdate = true;
  }

  hero.rotation.z = s0 && !reduce ? Math.sin(t * 0.9) * 0.025 : hero.rotation.z * 0.95;
  burst *= 0.96;
  const flat = [1, 2, 3, 7].includes(shapeNow);
  if (flat) { const face = Math.round(try_ / 6.2832) * 6.2832 + (reduce ? 0 : Math.sin(t * 0.35) * 0.22); if (performance.now() - lastDrag > 2500) try_ += (face - try_) * 0.02; }
  else if (!reduce) try_ += 0.0011 + burst * 0.01;
  rx += (trx - rx) * 0.1; ry += (try_ - ry) * 0.1;
  world.rotation.set(rx * 0.6, ry, 0);
  camera.position.z = 9.6 - burst * 0.9; // 翻页时镜头轻推

  composer.render();

  if (labelSet.length) {
    const w = innerWidth, h = innerHeight; hero.updateMatrixWorld();
    labelSet.forEach((L, j) => {
      v.copy(L.pos).applyMatrix4(hero.matrixWorld).project(camera);
      const d = labelEls[j]; d.style.transform = `translate(${((v.x + 1) / 2 * w).toFixed(1)}px,${((1 - v.y) / 2 * h).toFixed(1)}px) translate(${L.left ? "0" : "-50%"},-100%)`;
      d.style.zIndex = String(Math.round((1 - v.z) * 1000));
    });
  }
}

// ================= 大屏启动 =================
if (!isRemote) {
  $("hud").innerHTML = HUD.map((s) => `<span>${esc(s)}</span>`).join("");
  addEventListener("keydown", (e) => {
    if (["ArrowRight", "PageDown", " ", "ArrowDown", "Enter"].includes(e.key)) { e.preventDefault(); go(step + 1); }
    if (["ArrowLeft", "PageUp", "ArrowUp"].includes(e.key)) { e.preventDefault(); go(step - 1); }
    if (e.key === "q" || e.key === "Q") { $("qr").hidden ? showQR() : hideQR(); }
    if (e.key === "f" || e.key === "F") { document.documentElement.requestFullscreen?.().catch(() => {}); }
    if (e.key === "Home") go(0);
  });
  bindDrag($("gl"));
  try { initGL(); } catch (err) { document.body.classList.add("nogl"); console.error(err); }
  const start = Number(qs.get("s")); go(Number.isInteger(start) ? start : 0, true); if (step === 0) showQR(); connect();
}
