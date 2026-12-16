// The crew: agents that show the work on the plan.
// The engine does the real work first, in about two seconds. The crew then replays the real result,
// step by step, at a speed you can watch: the reader traces the walls the engine used, the room list
// agent adds the rooms the engine found, the drafters draw the ducts and diffusers the engine placed.
// Nothing in the replay is made up, and Skip shows the result at once.

export const BASE_SECONDS = 30;
const PH = {read: [0.02, 0.33], draft: [0.33, 0.85], review: [0.85, 0.94], report: [0.88, 1.0]};
export const PHASES = [["Reading", PH.read], ["Drafting", PH.draft], ["Reviewing", PH.review], ["Report", PH.report]];
const DRAFT_COLS = ["#3E7CC4", "#2E8C78", "#7A5BC2", "#C07A2C", "#B53A3A", "#4A4F8C", "#5D8A2F", "#B0447A", "#2B8FA8", "#8A6D2F", "#6A5ACD", "#3D7A5E"];
const KIND_NAME = {diffuser: "Supply diffuser", floor_swirl: "Floor swirl diffuser", beam: "Chilled beam", column_unit: "Column unit", linear: "Linear diffuser", return: "Return grille"};

const lower = (arr, v) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= v) lo = m + 1; else hi = m; } return lo; };
const ease = x => x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;

// Split the rooms into n balanced groups by cutting along the longer side, like a surveyor would.
function sections(rooms, n) {
  if (n <= 1 || rooms.length <= 1) return [rooms];
  const xs = rooms.map(r => r.cx), ys = rooms.map(r => r.cy);
  const axis = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys) ? "cx" : "cy";
  const sorted = [...rooms].sort((a, b) => a[axis] - b[axis]);
  const n1 = n >> 1, total = sorted.reduce((a, r) => a + r.w, 0), want = total * n1 / n;
  let acc = 0, cut = 1;
  for (let i = 0; i < sorted.length - 1; i++) { acc += sorted[i].w; cut = i + 1; if (acc >= want) break; }
  cut = Math.max(1, Math.min(sorted.length - 1, cut));
  return [...sections(sorted.slice(0, cut), n1), ...sections(sorted.slice(cut), n - n1)];
}

// ctx: {R, spaces, walls: [[x, y, x, y, ...] in feet], area}
export function buildCrew(ctx) {
  const {R, spaces} = ctx, T = BASE_SECONDS;
  const at = f => f * T;
  // extents and a snake order: bands from the top, left to right, then right to left
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pl of ctx.walls) for (let i = 0; i < pl.length; i += 2) { x0 = Math.min(x0, pl[i]); x1 = Math.max(x1, pl[i]); y0 = Math.min(y0, pl[i + 1]); y1 = Math.max(y1, pl[i + 1]); }
  const rc = spaces.map(sp => { const b = sp.boundary_mm; return [(b[0][0] + b[2][0]) / 2 / 304.8, (b[0][1] + b[2][1]) / 2 / 304.8]; });
  for (const [x, y] of rc) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (!isFinite(x0)) { x0 = y0 = 0; x1 = y1 = 1; }
  const bands = 10, bh = Math.max(1e-6, (y1 - y0) / bands), W = Math.max(1e-6, x1 - x0);
  const key = (x, y) => { const b = Math.min(bands - 1, Math.floor((y1 - y) / bh)); return b + (b % 2 ? (x1 - x) : (x - x0)) / W * 0.999; };

  // Reader: walls in snake order, timed by length so the pen moves at an even speed
  const walls = ctx.walls.map(pl => {
    let len = 0, cx = 0, cy = 0; const n = pl.length / 2;
    for (let i = 2; i < pl.length; i += 2) len += Math.hypot(pl[i] - pl[i - 2], pl[i + 1] - pl[i - 1]);
    for (let i = 0; i < pl.length; i += 2) { cx += pl[i]; cy += pl[i + 1]; }
    return {pl, len: len + W * 0.002, k: key(cx / n, cy / n)};
  }).sort((a, b) => a.k - b.k);
  const totalLen = walls.reduce((a, w) => a + w.len, 0) || 1;
  let run = 0;
  const [r0, r1] = PH.read.map(at);
  for (const w of walls) { w.t0 = r0 + (r1 - r0) * run / totalLen; run += w.len; w.t1 = r0 + (r1 - r0) * run / totalLen; }
  const wallT0 = walls.map(w => w.t0), wallT1 = walls.map(w => w.t1), wallK = walls.map(w => w.k);
  const reader = [];
  for (const w of walls) { reader.push({t: w.t0, x: w.pl[0], y: w.pl[1]}); reader.push({t: w.t1, x: w.pl[w.pl.length - 2], y: w.pl[w.pl.length - 1]}); }

  // Room list agent: a room is added once the reader has passed it
  const rt = rc.map(([x, y]) => {
    if (!walls.length) return r0 + (r1 - r0) * key(x, y) / bands;
    const i = Math.min(walls.length - 1, lower(wallK, key(x, y)));
    return Math.min(r1, walls[i].t1 + 0.25);
  });

  // Drafting crew: at least 4 drafters, one for each 3,000 sq ft. At most 12 cursors on screen.
  const nDraft = Math.max(4, Math.ceil((ctx.area || 0) / 3000));
  const nCur = Math.min(12, nDraft);
  // Every drawing item gets a place and a weight, then the items are cut into balanced sections
  const idIndex = new Map(R.rooms.map((r, i) => [r.id, i]));
  const ahuById = new Map(R.ahus.map(a => [a.id, a]));
  const all = [];
  R.ahus.forEach((a, j) => all.push({kind: "ahu", j, x: a.x, y: a.y, cx: a.x, cy: a.y, w: 3, wgt: 3, ord: -1}));
  R.segments.forEach((g, j) => {
    const a = ahuById.get(g.zone);
    let rev = false, d = 0;
    if (a) { const d1 = Math.hypot(g.x1 - a.x, g.y1 - a.y), d2 = Math.hypot(g.x2 - a.x, g.y2 - a.y); rev = d2 < d1; d = Math.min(d1, d2); }
    const sx = rev ? g.x2 : g.x1, sy = rev ? g.y2 : g.y1, ex = rev ? g.x1 : g.x2, ey = rev ? g.y1 : g.y2;
    all.push({kind: "seg", j, x: sx, y: sy, ex, ey, rev, cx: (g.x1 + g.x2) / 2, cy: (g.y1 + g.y2) / 2, w: 1, wgt: 1, ord: d});
  });
  R.terminals.forEach((t, j) => {
    if (t.kind === "plenum_inlet") return;
    const ri = idIndex.get(t.room), a = ri !== undefined ? ahuById.get(R.rooms[ri].zone) : null;
    all.push({kind: "term", j, ri, x: t.x, y: t.y, cx: t.x, cy: t.y, w: 0.55, wgt: 0.55, ord: a ? Math.abs(t.x - a.x) + Math.abs(t.y - a.y) + 2 : 1e9 + key(t.x, t.y)});
  });
  const items = all.length ? sections(all, Math.min(nDraft, all.length)) : [[]];
  items.forEach(l => l.sort((a, b) => a.ord - b.ord));
  const secC = items.map(l => { const w = l.reduce((a, it) => a + it.w, 0) || 1; return [l.reduce((a, it) => a + it.cx * it.w, 0) / w, l.reduce((a, it) => a + it.cy * it.w, 0) / w]; });
  const nearSec = (x, y) => { let b = 0, bd = Infinity; secC.forEach(([cx, cy], j) => { const d = (cx - x) ** 2 + (cy - y) ** 2; if (d < bd) { bd = d; b = j; } }); return b; };
  const secOf = Int32Array.from(rc, ([x, y]) => nearSec(x, y));
  const secs = items;
  const queues = Array.from({length: nCur}, () => []);
  items.forEach((l, j) => queues[j % nCur].push({sec: j, items: l}));
  const maxW = Math.max(1e-6, ...queues.map(q => q.reduce((a, s) => a + s.items.reduce((b, it) => b + it.wgt, 0), 0)));
  const [d0, d1] = PH.draft.map(at), unit = (d1 - d0) / maxW;
  const segT = new Float64Array(R.segments.length).fill(Infinity), segE = new Float64Array(R.segments.length).fill(Infinity);
  const segRev = new Uint8Array(R.segments.length), termT = new Float64Array(R.terminals.length).fill(Infinity), ahuT = new Float64Array(R.ahus.length).fill(Infinity);
  const drafters = queues.map((q, c) => {
    let t = d0 + Math.min(0.6, c * 0.12);
    const path = [], log = [];
    for (const s of q) for (const it of s.items) {
      const dur = it.wgt * unit;
      if (it.kind === "seg") { segT[it.j] = t; segE[it.j] = t + dur; segRev[it.j] = it.rev ? 1 : 0; path.push({t, x: it.x, y: it.y}, {t: t + dur, x: it.ex, y: it.ey}); }
      else { (it.kind === "ahu" ? ahuT : termT)[it.j] = t + dur * 0.6; path.push({t, x: it.x, y: it.y}, {t: t + dur, x: it.x, y: it.y}); }
      log.push({t, kind: it.kind, sec: s.sec, j: it.j});
      t += dur;
    }
    return {path, log, end: t, secs: q.map(s => s.sec + 1), col: DRAFT_COLS[c % DRAFT_COLS.length]};
  });

  // Numbers for a room appear when its last diffuser is placed
  const nt = rt.map(t => t);
  const secEnd = new Float64Array(secs.length).fill(d0);
  drafters.forEach(d => d.log.forEach(l => { secEnd[l.sec] = Math.max(secEnd[l.sec], l.t + unit); }));
  spaces.forEach((_, i) => { nt[i] = R.rooms[i].terminals ? rt[i] + 0.3 : Math.max(rt[i] + 0.3, d0 + (secEnd[secOf[i]] - d0) * 0.5); });
  R.terminals.forEach((tm, j) => { const ri = idIndex.get(tm.room); if (ri !== undefined && isFinite(termT[j])) nt[ri] = Math.max(nt[ri], termT[j] + 0.1); });
  spaces.forEach((_, i) => { if (!R.rooms[i].terminals && !R.rooms[i].tr) nt[i] = rt[i] + 0.2; });
  const roomTermT = spaces.map(() => []);
  R.terminals.forEach((tm, j) => { const ri = idIndex.get(tm.room); if (ri !== undefined && isFinite(termT[j])) roomTermT[ri].push(termT[j]); });
  roomTermT.forEach(l => l.sort((a, b) => a - b));

  // Legend agent: each symbol goes into the legend the first time a drafter draws it
  const legend = [];
  R.ahus.forEach((a, j) => {
    const first = Math.min(ahuT[j], ...R.segments.map((g, k) => g.zone === a.id ? segT[k] : Infinity));
    legend.push({t: first, key: "ahu:" + a.id, ahu: j, label: a.id.replace("AHU-", "AHU ") + " and its ducts"});
  });
  const kinds = new Map();
  R.terminals.forEach((tm, j) => { if (tm.kind !== "plenum_inlet" && isFinite(termT[j])) kinds.set(tm.kind, Math.min(kinds.get(tm.kind) ?? Infinity, termT[j])); });
  for (const [k, t] of kinds) legend.push({t, key: "term:" + k, kind: k, label: KIND_NAME[k] || k.replace(/_/g, " ")});

  // Reviewer: visits each room with something to check
  const [v0, v1] = PH.review.map(at);
  const flagged = spaces.map((_, i) => i).filter(i => R.rooms[i].flags.length).sort((a, b) => key(...rc[a]) - key(...rc[b]));
  const ft = spaces.map(() => Infinity), reviewer = [];
  const gap = (v1 - v0) / Math.max(1, flagged.length), hold = Math.min(0.15, gap * 0.45);
  flagged.forEach((i, n) => { const t = v0 + gap * (n + 0.5); ft[i] = t; reviewer.push({t: t - hold, x: rc[i][0], y: rc[i][1]}, {t: t + hold, x: rc[i][0], y: rc[i][1]}); });
  if (flagged.length) legend.push({t: ft[flagged[0]], key: "check", label: "Room to check"});
  legend.sort((a, b) => a.t - b.t);

  const agents = [
    {id: "reader", name: "Reader", tag: "Rules", col: "#1C5BA6", path: reader},
    {id: "rooms", name: "Room list", tag: "Rules", col: "#2E8C78", path: []},
    ...drafters.map((d, c) => ({id: "d" + c, name: "Drafter " + (c + 1), tag: "Rules", col: d.col, path: d.path, d})),
    {id: "legend", name: "Legend", tag: "Rules", col: "#7A5BC2", path: []},
    {id: "review", name: "Reviewer", tag: "Rules", col: "#8D5B00", path: reviewer},
    {id: "report", name: "Report", tag: "Rules", col: "#4A4F8C", path: []}
  ];
  agents.forEach(a => a.pt = a.path.map(p => p.t));
  return {
    T, t: 0, nDraft, nCur, roomTermT, walls, wallT0, wallT1, rt, nt, ft, segT, segE, segRev, termT, ahuT, legend, agents, flagged, secs,
    rtSorted: [...rt].sort((a, b) => a - b), ntSorted: [...nt].sort((a, b) => a - b), legendT: legend.map(l => l.t)
  };
}

// Where an agent's cursor is at time t, or null when it is not working
export function cursorAt(a, t) {
  if (!a.path.length || t < a.pt[0] - 0.2 || t > a.pt[a.pt.length - 1] + 0.6) return null;
  const i = lower(a.pt, t);
  if (i <= 0) return a.path[0];
  if (i >= a.path.length) return a.path[a.path.length - 1];
  const p = a.path[i - 1], q = a.path[i], f = q.t > p.t ? ease((t - p.t) / (q.t - p.t)) : 1;
  return {x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f};
}

export const countBelow = lower;

// What an agent is doing at time t, in words, with a 0 to 1 progress value
export function agentStatus(C, a, t, R, spaces) {
  const nR = spaces.length;
  if (a.id === "reader") {
    const n = lower(C.wallT1, t), N = C.walls.length;
    if (t < PH.read[0] * C.T) return ["Waiting for the file", 0];
    if (n >= N) return [`Traced ${N.toLocaleString("en-IN")} wall lines`, 1];
    return [`Tracing walls: ${n.toLocaleString("en-IN")} of ${N.toLocaleString("en-IN")}`, n / Math.max(1, N)];
  }
  if (a.id === "rooms") {
    const added = lower(C.rtSorted, t), filled = lower(C.ntSorted, t);
    if (!added) return ["Waiting for the first room", 0];
    if (added < nR) return [`Added ${added} of ${nR} rooms`, added / nR * 0.5];
    if (filled < nR) return [`Updating numbers: ${filled} of ${nR}`, 0.5 + filled / nR * 0.5];
    return [`${nR} rooms listed with their numbers`, 1];
  }
  if (a.d) {
    const log = a.d.log, i = lower(log.map(l => l.t), t);
    if (!log.length) return ["No work in this part", 1];
    if (i === 0) return [`${a.d.secs.length > 1 ? "Sections" : "Section"} ${a.d.secs.join(", ")}: waiting for the walls`, 0];
    if (t >= a.d.end) {
      const nd = log.filter(l => l.kind === "term").length, ns = log.filter(l => l.kind === "seg").length;
      return [`Done: ${ns} ducts, ${nd} diffusers`, 1];
    }
    const cur = log[i - 1], same = log.filter(l => l.sec === cur.sec && l.kind === cur.kind), k = same.findIndex(l => l === cur) + 1;
    const what = cur.kind === "ahu" ? `placing ${R.ahus[cur.j].id.replace("AHU-", "AHU ")}` : cur.kind === "seg" ? `ducts ${k} of ${same.length}` : `diffusers ${k} of ${same.length}`;
    return [`Section ${cur.sec + 1}: ${what}`, i / log.length];
  }
  if (a.id === "legend") {
    const n = lower(C.legendT, t);
    if (!n) return ["Waiting for the first symbol", 0];
    return [n >= C.legend.length ? `${C.legend.length} symbols in the legend` : `Added: ${C.legend[n - 1].label}`, n / C.legend.length];
  }
  if (a.id === "review") {
    const [v0, v1] = PH.review.map(f => f * C.T);
    if (t < v0) return ["Waiting for the drafters", 0];
    const n = C.flagged.filter(i => C.ft[i] <= t).length;
    if (t >= v1) return [C.flagged.length ? `Checked every room: ${C.flagged.length} to check` : "Checked every room: none to check", 1];
    return [`Checking rooms: ${n} to check so far`, (t - v0) / (v1 - v0)];
  }
  if (a.id === "report") {
    const [p0, p1] = PH.report.map(f => f * C.T);
    if (t < p0) return ["Waiting for the review", 0];
    if (t >= p1) return ["Report ready in the Report tab", 1];
    const k = Math.floor((t - p0) / (p1 - p0) * REPORT_PARTS.length);
    return [`Writing: ${REPORT_PARTS[Math.min(REPORT_PARTS.length - 1, k)]}`, (t - p0) / (p1 - p0)];
  }
  return ["", 0];
}
export const REPORT_PARTS = ["Project", "Cooling and air", "Systems by zone", "Equipment", "Air distribution", "Rooms to check", "Assumptions", "Next steps"];
export const reportShare = (C, t) => { const [p0, p1] = PH.report.map(f => f * C.T); return Math.max(0, Math.min(1, (t - p0) / (p1 - p0))); };

// Draw the cursors: a small pointer and a name tag
export function drawCursors(c, C, X, Y, ink, paper) {
  c.font = "600 11px 'Instrument Sans', sans-serif"; c.textBaseline = "middle"; c.textAlign = "left";
  for (const a of C.agents) {
    const p = cursorAt(a, C.t);
    if (!p) continue;
    const x = X(p.x), y = Y(p.y);
    c.fillStyle = a.col; c.strokeStyle = paper; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 3.5, y + 12); c.lineTo(x + 6.2, y + 7.4); c.lineTo(x + 11.5, y + 6.5); c.closePath(); c.stroke(); c.fill();
    const w = c.measureText(a.name).width + 14;
    c.fillStyle = ink; c.globalAlpha = 0.92;
    c.beginPath(); c.roundRect(x + 10, y + 11, w, 18, 5); c.fill(); c.globalAlpha = 1;
    c.fillStyle = a.col; c.beginPath(); c.arc(x + 16, y + 20, 2.8, 0, 7); c.fill();
    c.fillStyle = paper; c.fillText(a.name, x + 22, y + 20.5);
  }
}
