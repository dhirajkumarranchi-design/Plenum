// Basic tracer: finds walls in a scan or photo without AI.
// Walls are long, straight dark lines. The tracer finds horizontal and vertical runs of dark pixels,
// joins runs on next rows into one band, and keeps the bands that are long enough to be walls.
// It does not read room names or diagonal walls. The AI reader does those.

function otsu(hist, n) {
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sb = 0, wb = 0, best = 0, t = 128;
  for (let i = 0; i < 256; i++) {
    wb += hist[i]; if (!wb) continue;
    const wf = n - wb; if (!wf) break;
    sb += i * hist[i];
    const mb = sb / wb, mf = (sum - sb) / wf, v = wb * wf * (mb - mf) ** 2;
    if (v > best) { best = v; t = i; }
  }
  return Math.max(70, Math.min(125, t));
}

// One direction. get(a, b) says if the pixel at line a, place b is dark. A is rows for horizontal walls.
function bands(get, nA, nB, minThick, minThin, maxT) {
  const open = [], out = [];
  for (let a = 0; a <= nA; a++) {
    const runs = [];
    if (a < nA) {
      let s = -1;
      for (let b = 0; b <= nB; b++) {
        const d = b < nB && get(a, b);
        if (d && s < 0) s = b;
        else if (!d && s >= 0) { if (b - s >= minThick) runs.push([s, b - 1]); s = -1; }
      }
    }
    const used = new Uint8Array(runs.length);
    for (let i = open.length - 1; i >= 0; i--) {
      const o = open[i];
      let hit = -1;
      for (let j = 0; j < runs.length; j++) {
        if (used[j]) continue;
        const ov = Math.min(o.b1, runs[j][1]) - Math.max(o.b0, runs[j][0]);
        if (ov > 0.6 * Math.min(o.b1 - o.b0, runs[j][1] - runs[j][0])) { hit = j; break; }
      }
      if (hit >= 0) { used[hit] = 1; o.a1 = a; o.b0 = Math.max(o.b0, runs[hit][0]); o.b1 = Math.min(o.b1, runs[hit][1]); o.n++; o.bs0 += runs[hit][0]; o.bs1 += runs[hit][1]; }
      else {
        open.splice(i, 1);
        const t = o.a1 - o.a0 + 1, len = (o.bs1 - o.bs0) / o.n;
        if (t <= maxT && len >= (t >= 3 ? minThick : minThin)) out.push({a: (o.a0 + o.a1) / 2, b0: o.bs0 / o.n, b1: o.bs1 / o.n, t});
      }
    }
    runs.forEach((r, j) => { if (!used[j]) open.push({a0: a, a1: a, b0: r[0], b1: r[1], bs0: r[0], bs1: r[1], n: 1}); });
  }
  return out;
}

// Join pieces of one wall that a door, a text or a scan mark broke apart.
function join(list, gap) {
  list.sort((p, q) => p.a - q.a || p.b0 - q.b0);
  const out = [];
  for (const s of list) {
    const o = out.find(x => Math.abs(x.a - s.a) <= 2.5 && s.b0 - x.b1 <= gap && s.b1 >= x.b0);
    if (o) { o.b0 = Math.min(o.b0, s.b0); o.b1 = Math.max(o.b1, s.b1); o.t = Math.max(o.t, s.t); }
    else out.push({...s});
  }
  return out;
}

// img: {w, h, data: Uint8ClampedArray RGBA}. Returns wall segments in image pixels, y down.
export function traceWalls(img) {
  const {w, h, data} = img, n = w * h, g = new Uint8Array(n), hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < n; i++, j += 4) { const v = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8; g[i] = v; hist[v]++; }
  const T = otsu(hist, n), dark = new Uint8Array(n);
  for (let i = 0; i < n; i++) dark[i] = g[i] < T ? 1 : 0;
  const L = Math.max(w, h), minThick = Math.max(18, L * 0.018), minThin = Math.max(40, L * 0.05), maxT = Math.max(6, L * 0.012);
  const H = join(bands((a, b) => dark[a * w + b], h, w, minThick, minThin, maxT), L * 0.006);
  const V = join(bands((a, b) => dark[b * w + a], w, h, minThick, minThin, maxT), L * 0.006);
  const segs = [...H.map(s => [s.b0, s.a, s.b1, s.a, s.t]), ...V.map(s => [s.a, s.b0, s.a, s.b1, s.t])];
  return {segs, threshold: T};
}

// The traced walls as an ASCII DXF in millimetres, y up, at ftPerPx feet for each pixel.
export function wallsDxf(segs, ftPerPx) {
  const k = ftPerPx * 304.8, o = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC",
    "0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70", "1", "0", "LAYER", "2", "A-WALL", "70", "0", "62", "7", "6", "CONTINUOUS", "0", "ENDTAB", "0", "ENDSEC",
    "0", "SECTION", "2", "ENTITIES"];
  for (const [x1, y1, x2, y2] of segs) o.push("0", "LINE", "8", "A-WALL", "10", (x1 * k).toFixed(1), "20", (-y1 * k).toFixed(1), "30", "0", "11", (x2 * k).toFixed(1), "21", (-y2 * k).toFixed(1), "31", "0");
  o.push("0", "ENDSEC", "0", "EOF");
  return o.join("\n") + "\n";
}
