const P = window.PERF;
if (!P) {
  document.querySelector("main").innerHTML = "<h1>No data</h1><p class='sub'>data.js is missing. Run the build script for this report folder.</p>";
  throw new Error("data.js is missing");
}
const ME = P.person.split(" ")[0];
const WK = P ? P.weeks : [], N = WK.length;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const rgb = (c, k = 1, a = 1) => `rgba(${c.map(x => Math.round(Math.min(255, x * k))).join(",")},${a})`;
const fmt = n => Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 1 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const md = iso => `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8)}`;

// ---- Aggregation. Additive numbers use prefix sums, so a range costs two lookups per number.
const SCALARS = ["opened", "merged", "resolved", "created", "revHuman", "revBot", "add", "del", "files", "slackSent", "threads", "meetings", "meetHours", "organized"];
const PRE = {};
for (const k of SCALARS) { const a = new Float64Array(N + 1); for (let i = 0; i < N; i++) a[i + 1] = a[i] + (WK[i][k] || 0); PRE[k] = a; }
const mergeCounts = (a, b, key) => { const m = new Map(); for (let i = a; i <= b; i++) for (const k in WK[i][key]) m.set(k, (m.get(k) || 0) + WK[i][key][k]);
  return [...m].sort((x, y) => y[1] - x[1]); };
const mean = xs => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
const median = xs => xs.length ? xs[xs.length >> 1] : null;
const VIEWS = new Map(); // one aggregate per range, computed once
function view(a, b) {
  const key = a * 1000 + b; let v = VIEWS.get(key); if (v) return v;
  v = { a, b }; for (const k of SCALARS) v[k] = PRE[k][b + 1] - PRE[k][a];
  v.repos = mergeCounts(a, b, "repos"); v.projects = mergeCounts(a, b, "projects");
  const people = new Map(), inv = new Set(), mergeH = [], reviewH = [];
  v.highlights = []; v.kudos = []; v.commitments = [];
  for (let i = a; i <= b; i++) { const w = WK[i];
    for (const n in w.people) { const p = people.get(n) || [n, 0, 0, 0, 0, 0], q = w.people[n]; for (let k = 0; k < 5; k++) p[k + 1] += q[k] || 0; people.set(n, p); }
    for (const e of w.invitees) inv.add(e);
    for (const h of w.mergeH) mergeH.push(h); for (const h of w.reviewH) reviewH.push(h);
    v.highlights.push(...w.highlights); v.kudos.push(...w.kudos); v.commitments.push(...w.commitments); }
  const newest = (x, y) => x.date < y.date ? 1 : -1;
  v.highlights.sort(newest); v.kudos.sort(newest); v.commitments.sort(newest);
  v.people = [...people.values()]; // name, slack messages, reviews of my PRs, my reviews of theirs, multi-turn conversations, small meetings
  v.invitees = inv.size; mergeH.sort((x, y) => x - y);
  v.meanMerge = mean(mergeH); v.medianMerge = median(mergeH); v.meanReview = mean(reviewH); v.reviewed = reviewH.length;
  // Bars: one per day for up to two weeks, one per week beyond that.
  v.labels = []; v.cols = [];
  if (b - a < 2) { for (let i = a; i <= b; i++) WK[i].days.forEach((d, j) => { const date = addDays(WK[i].start, j);
    if (date >= P.since && date <= P.until) { v.labels.push(`${DOW[j]} ${+date.slice(8)}`); v.cols.push(d); } }); v.unit = "day"; }
  else { for (let i = a; i <= b; i++) { const w = WK[i]; v.labels.push(md(w.start)); v.cols.push([w.opened, w.merged, w.resolved, w.slackSent]); } v.unit = "week"; }
  VIEWS.set(key, v); return v;
}

const tip = $("tip");
const showTip = (e, html) => { tip.innerHTML = html; tip.style.opacity = 1; tip.style.left = e.clientX + 14 + "px"; tip.style.top = e.clientY + 14 + "px"; };
const hideTip = () => { tip.style.opacity = 0; };

// ---- A canvas with drag-to-rotate state and a perspective projection.
function scene(id, yaw, pitch, dist, zoom, horizon) {
  const cv = $(id), ctx = cv.getContext("2d");
  const s = { cv, ctx, yaw, pitch, dist, w: 0, h: 0, drag: false, spin: true, mouse: null, touched: 0 };
  const fit = () => { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
    s.w = r.width; s.h = r.height; cv.width = r.width * d; cv.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  fit(); addEventListener("resize", fit);
  let px = 0, py = 0;
  cv.addEventListener("pointerdown", e => { s.drag = true; s.spin = false; s.touched = performance.now(); px = e.clientX; py = e.clientY; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener("pointerup", () => { s.drag = false; s.touched = performance.now(); });
  cv.addEventListener("pointermove", e => {
    const r = cv.getBoundingClientRect(); s.mouse = { x: e.clientX - r.left, y: e.clientY - r.top, e };
    if (!s.spin) s.touched = performance.now(); // hovering a stopped chart keeps it still
    if (!s.drag) return;
    s.yaw += (e.clientX - px) * .008; s.pitch = Math.max(-1.3, Math.min(1.3, s.pitch + (e.clientY - py) * .006)); px = e.clientX; py = e.clientY;
  });
  cv.addEventListener("pointerleave", () => { s.mouse = null; hideTip(); });
  // Camera terms are computed once per frame by aim(), not once per projected point.
  let cy = 1, sy = 0, cp = 1, sp = 0, f = 1, cx = 0, cz = 0;
  s.aim = () => { cy = Math.cos(s.yaw); sy = Math.sin(s.yaw); cp = Math.cos(s.pitch); sp = Math.sin(s.pitch);
    f = Math.min(s.w * .82, s.h * 1.25) * zoom; cx = s.w / 2; cz = s.h * horizon; };
  s.project = (x, y, z) => {
    const x1 = x * cy + z * sy, z1 = -x * sy + z * cy, z2 = y * sp + z1 * cp + s.dist, k = f / z2;
    return { x: cx + x1 * k, y: cz - (y * cp - z1 * sp) * k, z: z2 };
  };
  return s;
}

// Filled chips that toggle a dimension. The last selected chip cannot be turned off.
function chips(id, items, onChange) {
  const el = $(id);
  // Colors are set through the DOM, not a style attribute, so a strict Content-Security-Policy allows them.
  const render = () => { el.innerHTML = items.map((s, i) =>
    `<button class="chip" type="button" data-i="${i}" aria-pressed="${s.on !== false}">${s.name}</button>`).join("");
    el.querySelectorAll(".chip").forEach((b, i) => b.style.setProperty("--chip", rgb(items[i].color))); };
  el.addEventListener("click", e => { const b = e.target.closest(".chip"); if (!b) return;
    const s = items[+b.dataset.i], on = s.on !== false;
    if (on && items.filter(x => x.on !== false).length === 1) return;
    s.on = !on; render(); onChange(); });
  render();
}

let V = null; // the aggregate being shown

// ---- Chart 1: bars on a time x series grid. `col` is the index into each bar column.
const SERIES = [
  { name: "Slack messages",   col: 3, color: [251, 191, 36] },
  { name: "PRs opened",       col: 0, color: [167, 139, 250] },
  { name: "PRs merged",       col: 1, color: [110, 231, 255] },
  { name: "Tickets resolved", col: 2, color: [52, 211, 153] },
];
const city = scene("city", -.62, .5, 4.2, 1.5, .66);
const SPAN = 2.88, CELLZ = .36, HMAX = 1.25;
let ROWS = [], NX = 0, CELLX = 0, OX = 0, OZ = 0, MAXV = 1, HEIGHTS = new Float32Array(0);
function layoutCity() {
  ROWS = SERIES.filter(s => s.on !== false); NX = V.cols.length; CELLX = SPAN / Math.max(NX, 4); OX = -(NX * CELLX) / 2; OZ = -(ROWS.length * CELLZ) / 2;
  MAXV = 1; for (const c of V.cols) for (const r of ROWS) if (c[r.col] > MAXV) MAXV = c[r.col];
  if (HEIGHTS.length !== NX * ROWS.length) HEIGHTS = new Float32Array(NX * ROWS.length); // bars ease toward their new height
}
// Opposite faces of a box, with a shade. Only the one nearer the camera in each pair is visible, so three fills per box.
const PAIRS = [[[0, 1, 2, 3, .55], [4, 5, 6, 7, 1]], [[0, 1, 5, 4, .72], [3, 2, 6, 7, .72]], [[0, 3, 7, 4, .62], [1, 2, 6, 5, .62]]];
const depth = (Q, f) => Q[f[0]].z + Q[f[1]].z + Q[f[2]].z + Q[f[3]].z;
function drawCity() {
  const { ctx, w, h, project } = city, NZ = ROWS.length, gapX = Math.min(.1, CELLX * .28), dpr = devicePixelRatio || 1, outline = NX <= 24;
  city.aim();
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 1; ctx.strokeStyle = "rgba(255,255,255,.07)";
  for (let i = 0; i <= NX; i++) { const a = project(OX + i * CELLX, 0, OZ), b = project(OX + i * CELLX, 0, -OZ); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  for (let j = 0; j <= NZ; j++) { const a = project(OX, 0, OZ + j * CELLZ), b = project(-OX, 0, OZ + j * CELLZ); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  const boxes = [];
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const s = ROWS[j], v = V.cols[i][s.col], k = j * NX + i;
    HEIGHTS[k] += (v / MAXV * HMAX - HEIGHTS[k]) * .22;
    const x0 = OX + i * CELLX + gapX / 2, x1 = x0 + CELLX - gapX, z0 = OZ + j * CELLZ + .05, z1 = z0 + CELLZ - .1, y1 = Math.max(.012, HEIGHTS[k]);
    const Q = [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]].map(p => project(p[0], p[1], p[2]));
    boxes.push({ Q, s, v, i, depth: project((x0 + x1) / 2, y1 / 2, (z0 + z1) / 2).z });
  }
  boxes.sort((a, b) => b.depth - a.depth);
  let hit = null;
  for (const b of boxes) {
    for (const pair of PAIRS) {
      const f = depth(b.Q, pair[0]) < depth(b.Q, pair[1]) ? pair[0] : pair[1];
      ctx.beginPath(); ctx.moveTo(b.Q[f[0]].x, b.Q[f[0]].y); for (let n = 1; n < 4; n++) ctx.lineTo(b.Q[f[n]].x, b.Q[f[n]].y); ctx.closePath();
      ctx.fillStyle = rgb(b.s.color, f[4] * (b.v ? 1 : .45), b.v ? .95 : .35); ctx.fill();
      if (outline) { ctx.strokeStyle = "rgba(7,9,18,.55)"; ctx.stroke(); }
      if (city.mouse && ctx.isPointInPath(city.mouse.x * dpr, city.mouse.y * dpr)) hit = b;
    }
  }
  ctx.fillStyle = "#8b93b5"; ctx.font = "12px ui-sans-serif, system-ui"; ctx.textAlign = "center";
  const every = Math.ceil(NX / 12);
  V.labels.forEach((d, i) => { if (i % every) return; const p = project(OX + (i + .5) * CELLX, 0, -OZ + .16); ctx.fillText(d, p.x, p.y + 4); });
  if (hit && !city.drag) showTip(city.mouse.e, `<b>${fmt(hit.v)}</b> ${hit.s.name.toLowerCase()}, ${V.unit === "day" ? "on" : "week of"} ${V.labels[hit.i]}`); else if (city.mouse) hideTip();
}

// ---- Chart 2: people on rings around the center node; the ring is the signal level.
// The ways of working with someone. A person's signal is how many of the selected ways they have.
const KINDS = [
  { name: "Slack conversations", color: [139, 147, 181], count: p => p[4] },
  { name: "GitHub reviews", color: [139, 147, 181], count: p => p[2] + p[3] },
  { name: "Meetings", color: [139, 147, 181], count: p => p[5] },
];
// Ring per signal level, outermost first: Slack messages only, then one, two and all three ways.
const TIERS = [
  { label: "messages only", color: [110, 116, 140], rad: 1.2 },
  { label: "one way", color: [80, 160, 205], rad: 1.0 },
  { label: "two ways", color: [167, 139, 250], rad: .74 },
  { label: "all three", color: [255, 226, 150], rad: .46 },
];
const ppl = scene("people", 0, .25, 3.4, 1.5, .47);
let NODES = [], WMAX = 1, HIDDEN = 0;
const MAX_NODES = 80; // the chart stays readable and fast; the KPI still counts everyone
// One pre-rendered shaded ball per color, scaled with drawImage instead of a gradient per node per frame.
const SPRITES = new Map();
function sprite(color) {
  let s = SPRITES.get(color); if (s) return s;
  s = document.createElement("canvas"); s.width = s.height = 64;
  const g = s.getContext("2d"), grad = g.createRadialGradient(22, 22, 3, 32, 32, 32);
  grad.addColorStop(0, rgb(color, 1.35)); grad.addColorStop(1, rgb(color, .5));
  g.fillStyle = grad; g.beginPath(); g.arc(32, 32, 32, 0, 7); g.fill();
  SPRITES.set(color, s); return s;
}
const signal = (p, kinds) => { let t = 0; for (const k of kinds) if (k.count(p) > 0) t++; return t; };
function layoutPeople() {
  const on = KINDS.filter(k => k.on !== false), slackOn = KINDS[0].on !== false;
  const volume = p => { let w = 0; for (const k of on) w += k.count(p); return w + (slackOn ? p[1] * .1 : 0); };
  const all = V.people.map(p => ({ p, tier: signal(p, on), vol: volume(p) })).filter(x => x.tier > 0 || (slackOn && x.p[1] > 0))
    .sort((x, y) => y.tier - x.tier || y.vol - x.vol), list = all.slice(0, MAX_NODES);
  HIDDEN = all.length - list.length;
  WMAX = 1; for (const x of list) WMAX = Math.max(WMAX, x.vol);
  const size = [0, 0, 0, 0], seen = [0, 0, 0, 0];
  for (const x of list) size[x.tier]++;
  NODES = list.map(x => {
    const p = x.p, t = TIERS[x.tier], n = size[x.tier], i = seen[x.tier]++; // spread each ring's people evenly over its own sphere
    const y = 1 - (i + .5) * 2 / n, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5)) + x.tier;
    return { name: p[0], msgs: p[1], revIn: p[2], revOut: p[3], convos: p[4], meets: p[5], tier: x.tier, of: on.length,
      w: 3 + 3.5 * x.tier + 8 * Math.sqrt(x.vol / WMAX), x: Math.cos(a) * r * t.rad, y: y * t.rad * .82, z: Math.sin(a) * r * t.rad, kind: t.color };
  });
}
function drawPeople() {
  const { ctx, w, h, project } = ppl;
  ppl.aim();
  ctx.clearRect(0, 0, w, h);
  ctx.font = "12px ui-sans-serif, system-ui"; ctx.textAlign = "left";
  let lx = 0; for (let t = 3; t >= 0; t--) { const T = TIERS[t]; ctx.fillStyle = rgb(T.color); ctx.beginPath(); ctx.arc(lx + 5, 9, 5, 0, 7); ctx.fill();
    ctx.fillStyle = "#8b93b5"; ctx.fillText(T.label, lx + 14, 13); lx += 22 + ctx.measureText(T.label).width; }
  if (HIDDEN) { ctx.fillStyle = "#8b93b5"; ctx.fillText(`Showing the ${MAX_NODES} people with the strongest signal; ${HIDDEN} more are counted above.`, 0, h - 6); }
  const c = project(0, 0, 0), pts = NODES.map(n => ({ n, p: project(n.x, n.y, n.z) })).sort((a, b) => b.p.z - a.p.z);
  let hit = null;
  const node = ({ n, p }) => {
    const k = 3.4 / p.z, r = n.w * k, near = Math.max(.25, Math.min(1, 1.9 - p.z / 2.2));
    ctx.strokeStyle = rgb(n.kind, 1, (.05 + .11 * n.tier) * near); ctx.lineWidth = .6 + .7 * n.tier;
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    ctx.globalAlpha = near; ctx.drawImage(sprite(n.kind), p.x - r, p.y - r, r * 2, r * 2); ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(238,241,255,${.3 + .7 * near})`; ctx.font = `${Math.round(10 + 3 * near)}px ui-sans-serif, system-ui`; ctx.textAlign = "center";
    if (n.tier >= 2 || p.z < c.z - .45) ctx.fillText(n.name, p.x, p.y + r + 13);
    if (ppl.mouse && Math.hypot(ppl.mouse.x - p.x, ppl.mouse.y - p.y) < r + 4) hit = n;
  };
  for (const q of pts) if (q.p.z >= c.z) node(q);
  const g = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, 34);
  g.addColorStop(0, "#fff"); g.addColorStop(.35, "rgba(110,231,255,.9)"); g.addColorStop(1, "rgba(110,231,255,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, 34, 0, 7); ctx.fill();
  ctx.fillStyle = "#070912"; ctx.font = "600 12px ui-sans-serif, system-ui"; ctx.textAlign = "center"; ctx.fillText(ME, c.x, c.y + 4);
  for (const q of pts) if (q.p.z < c.z) node(q);
  if (hit && !ppl.drag) showTip(ppl.mouse.e, `<b>${esc(hit.name)}</b> · signal ${hit.tier} of ${hit.of}<br>${hit.convos} multi-turn Slack conversations (${hit.msgs} messages)<br>${hit.revIn} reviews of your PRs, ${hit.revOut} of their PRs reviewed by you<br>${hit.meets} meetings of 8 people or fewer`);
  else if (ppl.mouse) hideTip();
}

// ---- Everything that is not a canvas. Runs once per animation frame at most.
const TONES = 5; // .tone-0 to .tone-4 in report.css
const bars = (id, rows, fill, log) => { const max = Math.max(1, ...rows.map(r => r[1])), el = $(id);
  const widths = rows.map(([, v]) => log ? Math.max(4, Math.log10(v + 1) / Math.log10(max + 1) * 100) : v / max * 100);
  el.innerHTML = rows.length ? rows.map(([n, v]) =>
    `<div class="bar"><div class="name" title="${esc(n)}">${esc(n)}</div><div class="track"><div class="fill ${fill}"></div></div><div class="v">${fmt(v)}</div></div>`).join("")
    : '<div class="empty">Nothing in the selected weeks.</div>';
  el.querySelectorAll(".fill").forEach((f, i) => { f.style.width = widths[i] + "%"; }); };
function render() {
  V = view(A, B);
  const first = WK[A].start, last = addDays(WK[B].start, 6), n = B - A + 1;
  $("rangeLabel").innerHTML = `${md(first)}${first.slice(0, 4) === last.slice(0, 4) ? "" : ", " + first.slice(0, 4)} to ${md(last)}, ${last.slice(0, 4)}<small>${n === 1 ? WK[A].id : n + " weeks"}</small>`;
  document.querySelectorAll(".wk").forEach((el, i) => el.classList.toggle("on", i >= A && i <= B));
  $("latest").setAttribute("aria-pressed", A === N - 1 && B === N - 1); $("all").setAttribute("aria-pressed", A === 0 && B === N - 1 && N > 1);
  const tiers = [0, 0, 0, 0]; for (const p of V.people) tiers[signal(p, KINDS)]++;
  $("kMerged").textContent = fmt(V.merged); $("kMergedD").textContent = `${fmt(V.opened)} opened across ${V.repos.length} repos`;
  $("kTickets").textContent = fmt(V.resolved); $("kTicketsD").textContent = `across ${V.projects.filter(p => p[0] !== "No project").length} Linear projects`;
  $("kPeople").textContent = fmt(V.people.length); $("kPeopleD").textContent = `${tiers[3]} across Slack, GitHub and meetings; ${tiers[2]} across two`;
  $("kReviews").textContent = fmt(V.revHuman + V.revBot); $("kReviewsD").textContent = `${fmt(V.revHuman)} from teammates, ${fmt(V.revBot)} from bots`;
  $("cityTitle").textContent = V.unit === "day" ? "Output per day" : "Output per week";
  bars("repos", V.repos, "fill-1"); bars("projects", V.projects, "fill-3");
  bars("misc", [["Lines added", V.add], ["Lines removed", V.del], ["Files changed", V.files], ["Tickets created", V.created],
    ["Slack messages sent", V.slackSent], ["Slack threads and DMs", V.threads],
    ...(V.meanReview == null ? [] : [["Mean hours to first review", V.meanReview]]),
    ...(V.meanMerge == null ? [] : [["Mean hours to merge", V.meanMerge], ["Median hours to merge", V.medianMerge]])], "fill-2", true);
  $("highlights").innerHTML = V.highlights.length ? V.highlights.map((h, i) =>
    `<article class="tone-${i % TONES}"><h3>${esc(h.title)}</h3><p>${esc(h.body)}</p><span class="tag">${md(h.date)}</span>${(h.sources || []).map(s => `<span class="tag${s === "AI notes" ? " warn" : ""}">${esc(s)}</span>`).join("")}</article>`).join("")
    : '<div class="empty">No highlights recorded for the selected weeks.</div>';
  $("kudos").innerHTML = V.kudos.length ? V.kudos.map(k =>
    `<blockquote>${k.text ? `<p class="q">${esc(k.text)}</p>` : `<p class="none">Praise in a direct message${k.about ? ", about: " + esc(k.about) : ""}</p>`}<cite><b>${esc(k.who)}</b> · ${md(k.date)} · ${esc(k.where)}</cite></blockquote>`).join("")
    : '<div class="empty">No kudos recorded for the selected weeks.</div>';
  $("meetStats").innerHTML = [[fmt(V.meetings), "meetings attended"], [fmt(V.meetHours), "hours in meetings"], [fmt(V.organized), "meetings you organized"], [fmt(V.invitees), "distinct invitees"]]
    .map(([x, l]) => `<div><b>${x}</b><span>${l}</span></div>`).join("");
  $("commitments").innerHTML = V.commitments.map(c => `<li>${esc(c.text)} <span class="tag">${esc(c.meeting || "")}, ${md(c.date)}</span></li>`).join("") || '<li class="empty bare">None recorded.</li>';
  layoutCity(); layoutPeople();
}

// ---- Week picker: click a week, or drag across several. Changes are coalesced into one render per frame.
let A = Math.max(0, N - 1), B = A, queued = false;
function setRange(a, b) {
  a = Math.max(0, Math.min(N - 1, a)); b = Math.max(0, Math.min(N - 1, b)); if (a > b) [a, b] = [b, a];
  if (a === A && b === B) return;
  A = a; B = b; if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; render(); }); }
}
if (P) {
  $("who").textContent = P.person; document.title = `${P.person}: output report`;
  $("fnData").textContent = `Data covers ${md(P.since)} to ${md(P.until)}, ${P.until.slice(0, 4)}, in ${N} week${N === 1 ? "" : "s"} (Monday to Sunday). Built ${P.generated.slice(0, 10)}.`;
  const peak = Math.max(1, ...WK.map(w => w.merged + w.resolved));
  const strip = $("weeks");
  strip.innerHTML = WK.map((w, i) => `<button class="wk" type="button" data-i="${i}" title="${w.id}: ${w.merged} PRs merged, ${w.resolved} tickets resolved"><i></i><span>${N > 26 && i % 4 ? "" : md(w.start)}</span></button>`).join("");
  strip.querySelectorAll(".wk i").forEach((bar, i) => { bar.style.height = Math.round((WK[i].merged + WK[i].resolved) / peak * 44) + "px"; });
  let anchor = -1;
  const weekAt = e => { const r = strip.getBoundingClientRect(); return Math.max(0, Math.min(N - 1, Math.floor((e.clientX - r.left) / r.width * N))); };
  strip.addEventListener("pointerdown", e => { anchor = weekAt(e); strip.setPointerCapture(e.pointerId); setRange(anchor, anchor); });
  strip.addEventListener("pointermove", e => { if (anchor >= 0) setRange(anchor, weekAt(e)); });
  strip.addEventListener("pointerup", () => { anchor = -1; });
  strip.addEventListener("keydown", e => { const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (!d) return;
    e.preventDefault(); e.shiftKey ? setRange(A, B + d) : setRange(A + d, A + d); });
  $("latest").addEventListener("click", () => setRange(N - 1, N - 1));
  $("all").addEventListener("click", () => setRange(0, N - 1));
  chips("cityLegend", SERIES, layoutCity); chips("peopleLegend", KINDS, layoutPeople);
  document.querySelectorAll(".kpi").forEach(k => {
    k.addEventListener("pointermove", e => { const r = k.getBoundingClientRect();
      k.style.transform = `perspective(700px) rotateX(${((e.clientY - r.top) / r.height - .5) * -10}deg) rotateY(${((e.clientX - r.left) / r.width - .5) * 12}deg)`; });
    k.addEventListener("pointerleave", () => { k.style.transform = ""; });
  });
  render();
  const IDLE_MS = 15000; // a chart you dragged starts rotating again after this long untouched
  (function frame(now) {
    for (const s of [city, ppl]) if (!s.spin && !s.drag && now - s.touched > IDLE_MS) s.spin = true;
    if (city.spin) city.yaw += .0016; if (ppl.spin) ppl.yaw += .0035; drawCity(); drawPeople(); requestAnimationFrame(frame);
  })(performance.now());
}
