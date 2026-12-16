// Plenum: read a PDF plan in the browser with pdf.js.
// Vector PDFs give every path, its colour and width, the page text and the comments added on the PDF.
// Room colours are painted onto a hidden canvas so the engine can tell walls from furniture.
// Scanned PDFs (only a picture inside) are turned into an image for the AI to read.
import * as pdfjs from "../vendor/pdfjs/pdf.min.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
const OPS = pdfjs.OPS;
const R = 2;                  // mask cells per PDF point
const CLOSE = 32;             // mask closing radius in cells (fills furniture holes up to ~32 pt)

export async function openPdf(buf) {
  const doc = await pdfjs.getDocument({data: new Uint8Array(buf), isEvalSupported: false}).promise;
  return {doc, pages: doc.numPages};
}

const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function bez(p0, p1, p2, p3, out) {
  for (let i = 1; i <= 8; i++) {
    const t = i / 8, u = 1 - t;
    out.push(u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]);
  }
}

// Paths, in page points with y down, in the form the engine reads.
async function readPaths(page, vp) {
  const list = await page.getOperatorList();
  const fn = list.fnArray, args = list.argsArray;
  const paths = [];
  let ctm = vp.transform.slice(), stack = [], lw = 1, sc = [0, 0, 0], fc = [0, 0, 0], subs = [], cur = null, start = null, images = 0;
  const flush = () => { if (cur && cur.length >= 4) subs.push(cur); cur = null; };
  for (let i = 0; i < fn.length; i++) {
    const op = fn[i], a = args[i];
    switch (op) {
      case OPS.save: stack.push([ctm, lw, sc, fc]); break;
      case OPS.restore: if (stack.length) [ctm, lw, sc, fc] = stack.pop(); break;
      case OPS.transform: ctm = mul(ctm, a); break;
      case OPS.paintFormXObjectBegin: stack.push([ctm, lw, sc, fc]); if (a[0]) ctm = mul(ctm, a[0]); break;
      case OPS.paintFormXObjectEnd: if (stack.length) [ctm, lw, sc, fc] = stack.pop(); break;
      case OPS.setLineWidth: lw = a[0]; break;
      case OPS.setStrokeRGBColor: sc = [a[0] / 255, a[1] / 255, a[2] / 255]; break;
      case OPS.setFillRGBColor: fc = [a[0] / 255, a[1] / 255, a[2] / 255]; break;
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintJpegXObject: images++; break;
      case OPS.constructPath: {
        const ops = a[0], c = a[1];
        let j = 0, last = [0, 0];
        for (const o of ops) {
          if (o === OPS.rectangle) {
            flush();
            const x = c[j++], y = c[j++], w = c[j++], h = c[j++];
            const q = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(p => ap(ctm, p[0], p[1]));
            subs.push(q.flat());
            last = [x, y];
          } else if (o === OPS.moveTo) {
            flush(); last = [c[j++], c[j++]]; start = last; cur = ap(ctm, ...last);
          } else if (o === OPS.lineTo) {
            last = [c[j++], c[j++]]; (cur ||= ap(ctm, ...(start || last))).push(...ap(ctm, ...last));
          } else if (o === OPS.curveTo || o === OPS.curveTo2 || o === OPS.curveTo3) {
            let p1, p2, p3;
            if (o === OPS.curveTo) { p1 = [c[j], c[j + 1]]; p2 = [c[j + 2], c[j + 3]]; p3 = [c[j + 4], c[j + 5]]; j += 6; }
            else if (o === OPS.curveTo2) { p1 = last; p2 = [c[j], c[j + 1]]; p3 = [c[j + 2], c[j + 3]]; j += 4; }
            else { p1 = [c[j], c[j + 1]]; p2 = p3 = [c[j + 2], c[j + 3]]; j += 4; }
            cur ||= ap(ctm, ...last);
            bez(ap(ctm, ...last), ap(ctm, ...p1), ap(ctm, ...p2), ap(ctm, ...p3), cur);
            last = p3;
          } else if (o === OPS.closePath) {
            if (cur && start) cur.push(...ap(ctm, ...start));
            flush();
            if (start) last = start;
          }
        }
        break;
      }
      case OPS.stroke: case OPS.closeStroke: case OPS.fill: case OPS.eoFill: case OPS.fillStroke: case OPS.eoFillStroke:
      case OPS.closeFillStroke: case OPS.closeEOFillStroke: case OPS.endPath: {
        flush();
        if (op !== OPS.endPath && subs.length) {
          const fill = [OPS.fill, OPS.eoFill].includes(op), both = [OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(op);
          const scale = Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])) || 1;
          paths.push({t: fill ? "f" : both ? "fs" : "s", c: fill ? null : sc, f: fill || both ? fc : null, w: lw * scale,
            eo: op === OPS.eoFill || op === OPS.eoFillStroke || op === OPS.closeEOFillStroke, p: subs});
        }
        subs = []; start = null;
        break;
      }
    }
  }
  return {paths, images};
}

async function readText(page, vp) {
  const tc = await page.getTextContent();
  const runs = [];
  for (const it of tc.items) {
    const s = (it.str || "").trim();
    if (!s) continue;
    const [a, b, c, d, e, f] = it.transform;
    const size = Math.hypot(c, d) || Math.hypot(a, b) || 6, ang = Math.atan2(b, a);
    const w = it.width || s.length * size * 0.5, h = it.height || size;
    const cx = e + Math.cos(ang) * w / 2 - Math.sin(ang) * h * 0.35, cy = f + Math.sin(ang) * w / 2 + Math.cos(ang) * h * 0.35;
    const [x, y] = vp.convertToViewportPoint(cx, cy);
    const [bx, by] = vp.convertToViewportPoint(e, f);
    runs.push({s, x, y, bx, by, w, size, rot: ang * 180 / Math.PI});
  }
  // words on one line that the PDF split into pieces become one text
  runs.sort((p, q) => p.by - q.by || p.bx - q.bx);
  const out = [];
  for (const r of runs) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.rot - r.rot) < 1 && Math.abs(prev.by - r.by) < 0.3 * r.size &&
        r.bx - (prev.bx + prev.w) < 0.6 * r.size && r.bx >= prev.bx) {
      prev.s += " " + r.s; prev.w = r.bx + r.w - prev.bx;
      prev.x = (prev.x * (prev.s.length - r.s.length) + r.x * r.s.length) / prev.s.length;
      prev.y = (prev.y + r.y) / 2;
    } else out.push({...r});
  }
  return out.map(({s, x, y, size, rot}) => ({s, x, y, size, rot}));
}

async function readNotes(page, vp) {
  const an = await page.getAnnotations();
  const out = [];
  for (const a of an) {
    const s = (a.contentsObj?.str || a.contents || a.textContent?.join(" ") || "").trim();
    if (!s || !a.rect) continue;
    const [x0, y0] = vp.convertToViewportPoint(a.rect[0], a.rect[1]), [x1, y1] = vp.convertToViewportPoint(a.rect[2], a.rect[3]);
    out.push({s, x: (x0 + x1) / 2, y: (y0 + y1) / 2});
  }
  return out;
}

const isRoomColour = f => f && !(f[0] < 0.01 && f[1] < 0.01 && f[2] < 0.01) && !(Math.max(...f) - Math.min(...f) < 0.03 && f[0] > 0.9);

// Room colours painted on a grid (R cells per point), then closed so furniture holes count as room.
function paintMask(paths, W0, H0) {
  const W = Math.ceil(W0 * R) + 2, H = Math.ceil(H0 * R) + 2;
  const cv = new OffscreenCanvas(W, H), c = cv.getContext("2d", {willReadFrequently: true});
  c.fillStyle = "#000"; c.fillRect(0, 0, W, H); c.fillStyle = "#fff";
  for (const p of paths) {
    if ((p.t !== "f" && p.t !== "fs") || !isRoomColour(p.f)) continue;
    const path = new Path2D();
    for (const s of p.p) { if (s.length < 6) continue; path.moveTo(s[0] * R, s[1] * R); for (let i = 2; i < s.length; i += 2) path.lineTo(s[i] * R, s[i + 1] * R); path.closePath(); }
    c.fill(path, p.eo ? "evenodd" : "nonzero");
  }
  const px = c.getImageData(0, 0, W, H).data, cov = new Uint8Array(W * H);
  let any = 0;
  for (let i = 0; i < cov.length; i++) { cov[i] = px[i * 4] > 127 ? 1 : 0; any |= cov[i]; }
  if (!any) return null;
  const grow = (m, keep) => {             // keep=1: dilate, keep=0: erode
    const t = new Uint8Array(W * H), o = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      let run = 0; const row = y * W;
      const val = x => (m[row + x] === keep ? 1 : 0);
      for (let x = 0; x < Math.min(CLOSE, W); x++) run += val(x);
      for (let x = 0; x < W; x++) {
        if (x + CLOSE < W) run += val(x + CLOSE);
        if (x - CLOSE - 1 >= 0) run -= val(x - CLOSE - 1);
        t[row + x] = run > 0 ? keep : 1 - keep;
      }
    }
    for (let x = 0; x < W; x++) {
      let run = 0;
      const val = y => (t[y * W + x] === keep ? 1 : 0);
      for (let y = 0; y < Math.min(CLOSE, H); y++) run += val(y);
      for (let y = 0; y < H; y++) {
        if (y + CLOSE < H) run += val(y + CLOSE);
        if (y - CLOSE - 1 >= 0) run -= val(y - CLOSE - 1);
        o[y * W + x] = run > 0 ? keep : 1 - keep;
      }
    }
    return o;
  };
  const foot = grow(grow(cov, 1), 0);
  return {w: W, h: H, r: R, cov, foot};
}

const toB64 = u8 => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };

// Everything the engine needs from one page. kind: "vector" or "scan".
export async function readPage(doc, n) {
  const page = await doc.getPage(n);
  const vp = page.getViewport({scale: 1});
  const {paths, images} = await readPaths(page, vp);
  const strokes = paths.filter(p => p.t !== "f").length;
  if (strokes < 150 && images > 0) return {kind: "scan", page, vp};
  const [texts, notes] = await Promise.all([readText(page, vp), readNotes(page, vp)]);
  const m = paintMask(paths, vp.width, vp.height);
  const mask = m ? {w: m.w, h: m.h, r: m.r, cov: toB64(m.cov), foot: toB64(m.foot)} : null;
  return {kind: "vector", page, vp, data: {paths, texts, notes, mask}, counts: {paths: paths.length, texts: texts.length, notes: notes.length}};
}

// The page as a picture for the AI (long side about 2000 px).
export async function pageImage(page, longSide = 2000) {
  const vp0 = page.getViewport({scale: 1});
  const s = longSide / Math.max(vp0.width, vp0.height);
  const vp = page.getViewport({scale: s});
  const cv = document.createElement("canvas");
  cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
  const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height);
  await page.render({canvasContext: c, viewport: vp}).promise;
  return {w: cv.width, h: cv.height, data: cv.toDataURL("image/jpeg", 0.86).split(",")[1], mime: "image/jpeg"};
}

// The page drawn on a canvas, for the preview and for reading scans. ptW, ptH: page size in points.
export async function pagePreview(doc, n, longSide = 2000) {
  const page = await doc.getPage(n);
  const vp0 = page.getViewport({scale: 1});
  const s = longSide / Math.max(vp0.width, vp0.height);
  const vp = page.getViewport({scale: s});
  const cv = document.createElement("canvas");
  cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
  const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height);
  await page.render({canvasContext: c, viewport: vp}).promise;
  return {canvas: cv, ptW: vp0.width, ptH: vp0.height};
}
