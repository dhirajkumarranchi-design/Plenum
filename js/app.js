// Plenum app: screens, plan view, engine calls, AI features.
import {PY, DATA, GLUE} from "./engine.js";
import {vault} from "./vault.js";
import {detectKey, runAI, serverStatus, PROVIDERS} from "./ai.js";
import {TYPES, SYSTEMS, ZONES, VALUES} from "./prompts.js";

const CFG = window.PLENUM_CONFIG || {};
const VERSION = "1.0.0";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const fmt = n => Math.round(n).toLocaleString("en-IN");
const fmt1 = n => (Math.round(n * 10) / 10).toLocaleString("en-IN", {minimumFractionDigits: 1, maximumFractionDigits: 1});
// Theme colours resolved to plain rgb() so the canvas can use them in every browser
const probe = document.createElement("i"); probe.style.display = "none"; document.documentElement.append(probe);
const cssCache = new Map();
const css = v => {
  const key = v + "|" + (document.documentElement.dataset.theme || "") + "|" + matchMedia("(prefers-color-scheme: dark)").matches;
  if (!cssCache.has(key)) { probe.style.color = `var(${v})`; cssCache.set(key, getComputedStyle(probe).color); }
  return cssCache.get(key);
};
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const SYS_NAME = {overhead: "Overhead ducts", open_ceiling: "Open ceiling", underfloor: "Underfloor air", radiant: "Slab radiant", chilled_beam: "Chilled beams", column: "Column units"};
const ZONE_NAME = {open_office: "Open office", meeting: "Meeting rooms", perimeter_rooms: "Cabins", support: "Pantry and reception"};
const TYPE_NAME = {workstation: "Open office", cabin: "Cabin", conference: "Meeting room", pantry: "Pantry", reception: "Reception", server: "Server or IT", circulation: "Circulation", toilet: "Toilet", plant: "AHU room", storage: "Store, not cooled"};
const TYPE_COL = {workstation: "#3E7CC4", cabin: "#2E8C78", conference: "#7A5BC2", pantry: "#C07A2C", reception: "#5D8A2F", server: "#B53A3A", circulation: "#8295A3", toilet: "#5B9DB0", plant: "#4A4F8C", storage: "#A0A7AD"};

// The engine's check notes, in plain words
const FLAG = [
  [/^CFM per terminal below min|diffuser_cfm_below_min/, "Little air per diffuser: fewer may do"],
  [/^room_type_guessed/, "Type guessed: confirm it"],
  [/^needs_engineer_sizing/, "Needs an engineer to size"],
  [/^no name in drawing: cooled as open office/, "No name: cooled as open office"],
  [/^no name in drawing/, "No name: set its type"],
  [/^read by AI/, "Traced by AI: check the outline"],
  [/^column units over capacity \((\d+)/, (m) => `Column units overloaded (${m[1]} CFM each)`],
  [/^corners beyond column throw \(([\d.]+)/, (m) => `Corners beyond the column units' reach (${m[1]} ft)`],
  [/^slab short by ([\d.]+)/, (m) => `Slab cannot carry it all: ${m[1]} TR added as air`],
  [/^keep floor diffusers clear/, "Keep floor diffusers clear of desks"]
];
const plainFlag = f => { for (const [re, t] of FLAG) { const m = f.match(re); if (m) return typeof t === "function" ? t(m) : t; } return f; };

// ---------------- state ----------------
const S = {
  py: null, engine: "loading", LOAD: null, OUT: null, fileName: "", source: "",
  walls: new Set(), roomsL: new Set(), types: {}, zones: {...DATA.basis.systems.zone_systems}, basis: {}, gap: 1200, units: "auto",
  filter: "all", sel: null, ai: {mode: CFG.serverUrl ? "builtin" : "own", code: "", byok: null}, locked: false,
  pdf: null, aiImage: null, aiRooms: null, review: null, reviewFile: "", report: "", reportBy: "", aud: "team", hl: null
};

// ---------------- small UI helpers ----------------
let toastT;
function toast(t) { const e = $("toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove("on"), 2600); }
function busy(on, t) { $("busy").classList.toggle("hide", !on); if (t) $("busyt").textContent = t; }
const tick = () => new Promise(r => setTimeout(r, 30));
function download(name, data, type = "application/octet-stream") {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], {type}));
  const a = Object.assign(document.createElement("a"), {href: url, download: name});
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function go(view) {
  document.documentElement.dataset.view = view;
  document.querySelectorAll("nav [data-go]").forEach(b => b.dataset.go === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  if (view === "design") requestAnimationFrame(() => plan.draw());
  if (view === "review") requestAnimationFrame(() => rplan.draw());
  if (view === "report") renderReport();
  window.scrollTo({top: 0});
}
document.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); });
$("home").onclick = () => go("design");

// ---------------- theme ----------------
function setTheme(t) { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; try { localStorage.setItem("plenum.theme", t); } catch (e) {} plan.draw(); rplan.draw(); }
$("theme").value = (() => { try { return localStorage.getItem("plenum.theme") || ""; } catch (e) { return ""; } })();
if ($("theme").value) document.documentElement.dataset.theme = $("theme").value;
$("theme").onchange = e => setTheme(e.target.value);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { plan.draw(); rplan.draw(); });

// ---------------- engine ----------------
async function startEngine() {
  try {
    if (typeof loadPyodide !== "function") throw new Error("pyodide.js did not load");
    const base = new URL("pyodide/", location.href).href;
    const py = await loadPyodide({indexURL: base, stdLibURL: base + "python_stdlib.wasm"});
    py.FS.mkdirTree("/plenum/core"); py.FS.mkdirTree("/plenum/cad");
    for (const [p, src] of Object.entries(PY)) py.FS.writeFile("/plenum/" + p, src);
    py.globals.set("DATA_JSON", JSON.stringify(DATA));
    py.runPython(GLUE);
    S.py = py; S.engine = "ready";
    $("engine").dataset.state = "ready"; $("enginet").textContent = "Engine ready";
    if (pending) { const f = pending; pending = null; openFile(f); }
  } catch (err) {
    S.engine = "failed"; $("engine").dataset.state = "failed"; $("enginet").textContent = "Engine did not start";
    $("ferr").textContent = "The layout engine could not start in this browser (" + err.message + "). Reload the page, or try a current version of Chrome, Edge, Safari or Firefox.";
  }
}
const call = (fn, ...args) => S.py.globals.get(fn)(...args);
let pending = null;

// ---------------- opening a drawing ----------------
const drop = $("drop"), fileIn = $("file");
drop.onclick = () => fileIn.click();
$("emptyopen").onclick = () => fileIn.click();
$("another").onclick = () => fileIn.click();
async function sampleFile(path, name) {
  const r = await fetch(path);
  if (!r.ok) throw new Error("The sample could not be loaded. Check the connection and try again.");
  return new File([await r.blob()], name, {type: "application/dxf"});
}
$("sample").onclick = async () => { try { openFile(await sampleFile("samples/sample-office-floor.dxf", "Sample office floor.dxf")); } catch (e) { $("ferr").textContent = e.message; } };
fileIn.onchange = e => { const f = e.target.files[0]; if (f) openFile(f); fileIn.value = ""; };
for (const el of [drop, $("stage")]) {
  el.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("drag"); });
  el.addEventListener("dragleave", () => drop.classList.remove("drag"));
  el.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("drag"); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
}

function resetLoad() {
  S.LOAD = null; S.OUT = null; S.types = {}; S.basis = {}; S.pdf = null; S.aiImage = null; S.aiRooms = null;
  S.sel = null; S.hl = null;
  $("ferr").textContent = ""; $("scalef").classList.add("hide"); $("pagef").classList.add("hide"); $("pdfacts").innerHTML = "";
  renderAll();
}

async function openFile(f) {
  const ext = (f.name.split(".").pop() || "").toLowerCase();
  if (S.engine === "loading") { pending = f; busy(true, "Starting the engine"); return; }
  if (S.engine === "failed") return;
  resetLoad();
  S.fileName = f.name.replace(/\.[^.]+$/, "");
  $("fileinfo").classList.remove("hide"); $("nofile").classList.add("hide"); $("fname").textContent = f.name;
  $("crumb").innerHTML = `<b>${esc(f.name)}</b>`; $("fmeta").textContent = (f.size / 1e6).toFixed(1) + " MB";
  try {
    if (ext === "dxf") { $("fic").textContent = "DXF"; await openDxf(f); }
    else if (ext === "pdf") { $("fic").textContent = "PDF"; await openPdfFile(f); }
    else if (/^image\//.test(f.type)) { $("fic").textContent = "IMG"; await openImage(f); }
    else throw new Error("Plenum reads DXF, PDF and image files. In AutoCAD use Save As, then DXF.");
  } catch (err) {
    busy(false); $("ferr").textContent = err.message || String(err);
  }
}

async function openDxf(f) {
  busy(true, f.size > 6e6 ? `Reading ${(f.size / 1e6).toFixed(0)} MB, this can take up to a minute` : "Reading the drawing");
  await tick();
  const buf = await f.arrayBuffer();
  let text;
  try { text = new TextDecoder("utf-8", {fatal: true}).decode(buf); } catch (e) { text = new TextDecoder("windows-1252").decode(buf); }
  if (text.startsWith("AutoCAD Binary DXF")) throw new Error("This is a binary DXF. Save it again as an ASCII DXF.");
  await tick();
  let L;
  try { L = JSON.parse(call("p_load_dxf", text)); } catch (e) { throw new Error("Plenum could not read this DXF. Save it again from CAD as an ASCII DXF and try once more."); }
  loaded(L);
  const u = {0: "no units in file, choose them", 1: "inches", 2: "feet", 4: "millimetres", 5: "centimetres", 6: "metres"}[L.info.units_code] || "unusual units";
  $("fmeta").textContent = `${fmt(L.info.entities)} items, ${Object.keys(L.info.layers).length} layers, ${u}` + (L.mech_layers.length ? `. Mechanical layers set aside: ${L.mech_layers.length}` : "");
  if (L.info.units_code === 0) $("ferr").textContent = "The file does not say its units. Choose them above so the sizes come out right.";
  await design(true);
}

async function openPdfFile(f) {
  busy(true, "Reading the PDF");
  const {openPdf} = await import("./pdfread.js");
  const buf = await f.arrayBuffer();
  const {doc, pages} = await openPdf(buf);
  S.pdf = {doc, pages, n: 1};
  if (pages > 1) {
    $("pagef").classList.remove("hide");
    $("page").innerHTML = Array.from({length: pages}, (_, i) => `<option value="${i + 1}">Page ${i + 1}</option>`).join("");
  }
  await readPdfPage(1);
}
$("page").onchange = e => readPdfPage(+e.target.value);

async function readPdfPage(n) {
  const {readPage, pageImage} = await import("./pdfread.js");
  busy(true, "Reading page " + n);
  S.pdf.n = n;
  const r = await readPage(S.pdf.doc, n);
  if (r.kind === "scan") {
    $("fmeta").textContent = `Page ${n} is a scanned picture, so AI will read it`;
    const img = await pageImage(r.page);
    busy(false);
    return readImageWithAI(img);
  }
  busy(true, "Sorting walls, doors and furniture");
  await tick();
  const L = JSON.parse(call("p_load_pdf", JSON.stringify(r.data)));
  loaded(L);
  const p = L.info.pdf;
  $("fmeta").textContent = `Page ${n}: ${fmt(r.counts.paths)} lines, ${p.sorted["A-DOOR"] || 0} doors, ${p.sorted["S-COLS"] || 0} columns. ` +
    (p.scale_from_tags ? `Scale about 1:${p.paper_scale}, set from the room area tags.` : "No area tags found, so the scale is a guess: set the floor width.");
  if (!p.scale_from_tags) { $("scalef").classList.remove("hide"); }
  $("pdfacts").innerHTML = `<button class="btn" id="pdfdxf">Download as DXF</button>`;
  $("pdfdxf").onclick = () => download(`${S.fileName}_from_PDF.dxf`, call("p_pdf_dxf", false), "application/dxf");
  await design(true);
}

async function openImage(f) {
  const bmp = await createImageBitmap(f);
  const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
  const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(bmp, 0, 0, cv.width, cv.height);
  $("fmeta").textContent = `${bmp.width} × ${bmp.height} px picture, AI will read it`;
  await readImageWithAI({w: cv.width, h: cv.height, mime: "image/jpeg", data: cv.toDataURL("image/jpeg", 0.86).split(",")[1]});
}

const polyArea = p => Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;

async function readImageWithAI(img) {
  S.aiImage = img;
  if (!aiReady()) { $("ferr").textContent = "Reading a photo or scan needs AI. Set it up in Settings, then open the file again."; needAI($("askneed")); return; }
  busy(true, "AI is tracing the rooms");
  try {
    const r = await runAI(S.ai, "read_plan", {text: `The image is ${img.w} × ${img.h} pixels. Trace every room.`, images: [{mime: img.mime, data: img.data}]});
    const rooms = (r.data.rooms || []).filter(x => Array.isArray(x.poly) && x.poly.length >= 3);
    if (!rooms.length) throw new Error("The AI could not find rooms in this picture. Try a clearer scan, or a PDF or DXF.");
    S.aiRooms = rooms;
    const ratios = rooms.filter(x => x.area_sqft > 20).map(x => Math.sqrt(x.area_sqft / polyArea(x.poly))).sort((a, b) => a - b);
    $("fmeta").textContent += `. ${rooms.length} rooms traced by ${r.used}.` + (r.data.notes ? " " + r.data.notes : "");
    busy(false);
    if (ratios.length >= 3) await aiDesign(ratios[ratios.length >> 1]);
    else { $("scalef").classList.remove("hide"); $("fwidth").focus(); }
  } catch (err) { busy(false); $("ferr").textContent = err.message; }
}
async function aiDesign(ftPerPx) {
  const L = JSON.parse(call("p_load_ai", JSON.stringify({ft_per_px: ftPerPx, rooms: S.aiRooms})));
  loaded(L);
  await design(true);
}
$("fwgo").onclick = async () => {
  const w = +$("fwidth").value;
  if (!(w >= 10 && w <= 2000)) { $("ferr").textContent = "Enter the floor width in feet, between 10 and 2000."; return; }
  $("ferr").textContent = "";
  if (S.aiRooms) {
    const xs = S.aiRooms.flatMap(r => r.poly.map(p => p[0]));
    await aiDesign(w / (Math.max(...xs) - Math.min(...xs)));
  } else if (S.LOAD) {
    const k = S.LOAD.info.mm_per_unit / 304.8;
    const xs = Object.values(S.LOAD.bg).flat().flatMap(pl => pl.filter((_, i) => i % 2 === 0)).map(x => x * k);
    const cur = Math.max(...xs) - Math.min(...xs);
    S.units = "auto"; S.LOAD.info.mm_per_unit *= w / cur;
    toast("Scale set from the floor width");
    await design(true);
  }
};

function loaded(L) {
  S.LOAD = L; S.source = L.source;
  S.walls = new Set(L.auto.walls); S.roomsL = new Set(L.auto.rooms);
  $("units").value = "auto"; S.units = "auto";
  $("units").closest("label").classList.toggle("hide", L.source !== "dxf");
  drawLayers();
  plan.fitNext = true;
}

function drawLayers() {
  const L = S.LOAD;
  if (!L || L.source === "ai") { $("layers").innerHTML = `<tr><td colspan="3" class="small">${L ? "Rooms were traced by AI, there are no layers." : "Open a drawing to see its layers."}</td></tr>`; return; }
  const rows = Object.entries(L.info.layers).sort((a, b) => (S.walls.has(b[0]) - S.walls.has(a[0])) || b[1] - a[1]);
  $("layers").innerHTML = rows.map(([n]) => `<tr><td>${esc(n)}</td><td><input type="checkbox" data-k="w" data-n="${esc(n)}" aria-label="Walls: ${esc(n)}"${S.walls.has(n) ? " checked" : ""}></td><td><input type="checkbox" data-k="r" data-n="${esc(n)}" aria-label="Room outlines: ${esc(n)}"${S.roomsL.has(n) ? " checked" : ""}></td></tr>`).join("");
}
$("layers").onchange = e => { const t = e.target; if (!t.dataset.n) return; const set = t.dataset.k === "w" ? S.walls : S.roomsL; t.checked ? set.add(t.dataset.n) : set.delete(t.dataset.n); S.types = {}; design(); };
$("gap").oninput = e => { $("gapv").textContent = e.target.value + " mm"; };
$("gap").onchange = e => { S.gap = +e.target.value; S.types = {}; design(); };
$("units").onchange = e => { S.units = e.target.value; plan.fitNext = true; design(); };

$("zones").innerHTML = ZONES.map(z => `<label>${ZONE_NAME[z]}<select class="s" data-z="${z}">${SYSTEMS.map(s => `<option value="${s}">${SYS_NAME[s]}</option>`).join("")}</select></label>`).join("");
function syncZones() { document.querySelectorAll("[data-z]").forEach(s => s.value = S.zones[s.dataset.z]); }
syncZones();
$("zones").onchange = e => { const z = e.target.dataset.z; if (z) { S.zones[z] = e.target.value; design(); } };

// ---------------- designing ----------------
let running = false, again = false;
async function design(fit) {
  if (!S.LOAD || !S.py) return;
  if (running) { again = true; return; }
  running = true; busy(true, "Laying out the HVAC");
  await tick();
  try {
    const o = {units: S.units, walls: [...S.walls], rooms: [...S.roomsL], gap: S.gap, types: S.types, zones: S.zones, basis: S.basis};
    const r = JSON.parse(call("p_design", JSON.stringify(o)));
    S.OUT = r; S.OUT.res = r.rj ? JSON.parse(r.rj) : null;
    S.OUT.sha = r.rj ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(r.rj)))].map(b => b.toString(16).padStart(2, "0")).join("") : "";
    if (!S.OUT.res) $("ferr").textContent = (r.rep.notes && r.rep.notes[0]) || "No rooms found. Open Walls and rooms and tick the layers that hold the walls.";
    else if (!$("ferr").textContent.startsWith("The file does not say")) $("ferr").textContent = "";
    if (fit) plan.fitNext = true;
    plan.flow();
  } catch (err) {
    S.OUT = null; $("ferr").textContent = "The layout could not be finished: " + String(err.message || err).split("\n").slice(-2).join(" ");
  }
  running = false; busy(false);
  renderAll();
  if (again) { again = false; design(); }
}

// ---------------- plan view (shared by Design and Review) ----------------
class Plan {
  constructor(stage, canvas, paint, extents, hit) {
    Object.assign(this, {stage, canvas, paint, extents, hit, view: null, fitNext: true, anim: null});
    new ResizeObserver(() => this.draw()).observe(stage);
    const pts = new Map();
    let drag = null, moved = false, pinch = null;
    stage.addEventListener("pointerdown", e => {
      if (!this.view || e.target.closest("button")) return;
      pts.set(e.pointerId, {x: e.clientX, y: e.clientY}); stage.setPointerCapture(e.pointerId); moved = false;
      if (pts.size === 1) drag = {x: e.clientX, y: e.clientY, vx: this.view.x, vy: this.view.y};
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = {d: Math.hypot(a.x - b.x, a.y - b.y), s: this.view.s}; drag = null; }
    });
    stage.addEventListener("pointermove", e => {
      if (!this.view) return;
      if (pts.has(e.pointerId)) pts.set(e.pointerId, {x: e.clientX, y: e.clientY});
      if (pinch && pts.size === 2) {
        const [a, b] = [...pts.values()], r = stage.getBoundingClientRect();
        this.zoomTo(pinch.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top); moved = true; return;
      }
      if (drag) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) moved = true;
        if (moved) { this.view.x = drag.vx - (e.clientX - drag.x) / this.view.s; this.view.y = drag.vy + (e.clientY - drag.y) / this.view.s; this.draw(); }
        return;
      }
      if (e.pointerType === "mouse") this.hover(e);
    });
    const up = e => { if (!moved && drag && this.hit) this.hover(e, true); pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) drag = null; };
    stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);
    stage.addEventListener("pointerleave", () => this.hit && this.hit(null));
    stage.addEventListener("wheel", e => { if (!this.view) return; e.preventDefault(); const r = stage.getBoundingClientRect(); this.zoomTo(this.view.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - r.left, e.clientY - r.top); }, {passive: false});
  }
  toFt(e) { const r = this.stage.getBoundingClientRect(); return [this.view.x + (e.clientX - r.left) / this.view.s, this.view.y - (e.clientY - r.top) / this.view.s, e.clientX - r.left, e.clientY - r.top]; }
  hover(e, tap) { if (this.hit && this.view) this.hit(this.toFt(e), tap); }
  fit() {
    const W = this.stage.clientWidth, H = this.stage.clientHeight, ex = this.extents();
    if (!ex) return;
    const [x0, y0, x1, y1] = ex, pad = W < 600 ? 18 : 48;
    const s = Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (H - 2 * pad) / Math.max(1, y1 - y0));
    this.view = {s, x: (x0 + x1) / 2 - W / 2 / s, y: (y0 + y1) / 2 + H / 2 / s};
  }
  zoomTo(s, cx, cy) { if (!this.view) return; const fx = this.view.x + cx / this.view.s, fy = this.view.y - cy / this.view.s; this.view.s = Math.max(0.2, Math.min(400, s)); this.view.x = fx - cx / this.view.s; this.view.y = fy + cy / this.view.s; this.draw(); }
  centre(x, y) { if (!this.view) return; const W = this.stage.clientWidth, H = this.stage.clientHeight; this.view.x = x - W / 2 / this.view.s; this.view.y = y + H / 2 / this.view.s; this.draw(); }
  zoom(f) { this.zoomTo(this.view.s * f, this.stage.clientWidth / 2, this.stage.clientHeight / 2); }
  flow() { this.anim = REDUCED ? null : performance.now(); }
  draw() {
    const W = this.stage.clientWidth, H = this.stage.clientHeight, dpr = devicePixelRatio || 1;
    if (!W || !H) return;
    this.canvas.width = W * dpr; this.canvas.height = H * dpr;
    const c = this.canvas.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    if (this.fitNext || !this.view) { this.fit(); this.fitNext = false; }
    if (!this.view) return;
    const v = this.view, X = x => (x - v.x) * v.s, Y = y => (v.y - y) * v.s;
    let p = 1;
    if (this.anim) { p = Math.min(1, (performance.now() - this.anim) / 1100); if (p >= 1) this.anim = null; else requestAnimationFrame(() => this.draw()); }
    this.paint(c, X, Y, v.s, 1 - Math.pow(1 - p, 3), W, H);
  }
}

const ZC = () => [css("--acc"), "#7A5BC2", "#1F8A6A", "#C07A2C", "#B53A3A", "#4A4F8C"];
function paintDesign(c, X, Y, s, p) {
  const L = S.LOAD;
  if (!L) return;
  const k = (S.OUT ? S.OUT.mmpu : L.info.mm_per_unit) / 304.8;
  const wall = css("--wall"), mut = css("--mut"), acc = css("--acc"), warn = css("--warn");
  // the drawing: walls strong, the rest faint
  for (const [n, pls] of Object.entries(L.bg)) {
    const w = S.walls.has(n) || n === "AI-ROOMS";
    c.strokeStyle = w ? wall : mut; c.globalAlpha = w ? 0.85 : 0.25; c.lineWidth = w ? 1 : 0.6;
    c.beginPath();
    for (const pl of pls) { c.moveTo(X(pl[0] * k), Y(pl[1] * k)); for (let i = 2; i < pl.length; i += 2) c.lineTo(X(pl[i] * k), Y(pl[i + 1] * k)); }
    c.stroke();
  }
  c.globalAlpha = 1;
  const R = S.OUT && S.OUT.res;
  if (!R) return;
  // rooms, tinted by type
  S.OUT.spaces.forEach((sp, i) => {
    const r = R.rooms[i], b = (sp.outline_mm || sp.boundary_mm);
    c.beginPath(); b.forEach(([x, y], j) => j ? c.lineTo(X(x / 304.8), Y(y / 304.8)) : c.moveTo(X(x / 304.8), Y(y / 304.8))); c.closePath();
    c.fillStyle = TYPE_COL[r.type] || mut; c.globalAlpha = S.sel === i ? 0.3 : S.hl === i ? 0.22 : 0.1; c.fill(); c.globalAlpha = 1;
    if (r.flags.length) { c.setLineDash([5, 4]); c.strokeStyle = warn; c.lineWidth = 1.3; c.stroke(); c.setLineDash([]); }
    if (S.sel === i) { c.strokeStyle = acc; c.lineWidth = 2.4; c.stroke(); }
    else if (S.hl === i) { c.strokeStyle = acc; c.lineWidth = 1.4; c.stroke(); }
  });
  // ducts, flowing out from each AHU
  const zc = {}, cols = ZC(); R.ahus.forEach((a, i) => zc[a.id] = cols[i % cols.length]);
  const far = {};
  if (p < 1) for (const g of R.segments) { const a = R.ahus.find(h => h.id === g.zone); if (a) { g._d = Math.min(Math.hypot(g.x1 - a.x, g.y1 - a.y), Math.hypot(g.x2 - a.x, g.y2 - a.y)); far[g.zone] = Math.max(far[g.zone] || 1, g._d); } }
  c.lineCap = "butt";
  for (const g of R.segments) {
    let x2 = g.x2, y2 = g.y2, x1 = g.x1, y1 = g.y1;
    if (p < 1 && g._d !== undefined) {
      const t0 = g._d / (far[g.zone] || 1) * 0.85;
      if (p < t0) continue;
      const a = R.ahus.find(h => h.id === g.zone);
      if (Math.hypot(x2 - a.x, y2 - a.y) < Math.hypot(x1 - a.x, y1 - a.y)) [x1, y1, x2, y2] = [x2, y2, x1, y1];
      const f = Math.min(1, (p - t0) / 0.15); x2 = x1 + (x2 - x1) * f; y2 = y1 + (y2 - y1) * f;
    }
    c.strokeStyle = zc[g.zone] || acc; c.globalAlpha = 0.62; c.lineWidth = Math.max(1.2, g.size_mm[0] / 304.8 * s);
    c.beginPath(); c.moveTo(X(x1), Y(y1)); c.lineTo(X(x2), Y(y2)); c.stroke();
  }
  c.globalAlpha = 1;
  // diffusers and terminals
  if (p > 0.7) {
    const e = Math.max(2.4, s), bg = css("--bg");
    c.globalAlpha = Math.min(1, (p - 0.7) / 0.3); c.lineWidth = 1;
    for (const t of R.terminals) {
      if (t.kind === "plenum_inlet") continue;
      const x = X(t.x), y = Y(t.y);
      c.strokeStyle = acc; c.fillStyle = bg;
      if (t.kind === "floor_swirl") { c.beginPath(); c.arc(x, y, e * 0.8, 0, 7); c.fill(); c.stroke(); }
      else if (t.kind === "beam") { c.fillRect(x - 2 * s, y - s, 4 * s, 2 * s); c.strokeRect(x - 2 * s, y - s, 4 * s, 2 * s); }
      else { c.fillRect(x - e, y - e, 2 * e, 2 * e); c.strokeRect(x - e, y - e, 2 * e, 2 * e); if (t.kind === "diffuser") { c.beginPath(); c.moveTo(x - e, y - e); c.lineTo(x + e, y + e); c.moveTo(x + e, y - e); c.lineTo(x - e, y + e); c.stroke(); } }
    }
    c.globalAlpha = 1;
  }
  // AHUs
  for (const a of R.ahus) {
    const Lw = a.size_mm[0] / 304.8 * s, Wd = a.size_mm[1] / 304.8 * s;
    c.fillStyle = zc[a.id]; c.fillRect(X(a.x) - Lw / 2, Y(a.y) - Wd / 2, Lw, Wd);
    c.fillStyle = "#fff"; c.font = "600 11px 'Instrument Sans', sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    if (Lw > 26) c.fillText(a.id.replace("AHU-", "AHU "), X(a.x), Y(a.y));
  }
  // room names when there is room for them
  c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = css("--ink");
  S.OUT.spaces.forEach(sp => {
    const b = sp.boundary_mm, w = Math.abs(b[1][0] - b[0][0]) / 304.8 * s, h = Math.abs(b[2][1] - b[1][1]) / 304.8 * s;
    if (w < 80 || h < 34 || sp.outline_mm) return;
    c.font = "500 12px 'Instrument Sans', sans-serif"; c.globalAlpha = 0.8;
    const name = sp.name.length * 6.5 > w - 10 ? sp.name.slice(0, Math.max(3, Math.floor((w - 10) / 6.5))) + "…" : sp.name;
    c.fillText(name, X((b[0][0] + b[2][0]) / 2 / 304.8), Y((b[0][1] + b[2][1]) / 2 / 304.8));
  });
  c.globalAlpha = 1; c.textAlign = "start"; c.textBaseline = "alphabetic";
}

function designExtents() {
  const L = S.LOAD;
  if (!L) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  if (S.OUT && S.OUT.spaces.length) S.OUT.spaces.forEach(s => s.boundary_mm.forEach(([x, y]) => take(x / 304.8, y / 304.8)));
  else { const k = L.info.mm_per_unit / 304.8; for (const [n, pls] of Object.entries(L.bg)) if (S.walls.has(n) || n === "AI-ROOMS") for (const pl of pls) for (let i = 0; i < pl.length; i += 2) take(pl[i] * k, pl[i + 1] * k); }
  return isFinite(x0) ? [x0, y0, x1, y1] : null;
}

function inside(sp, x, y) {
  const poly = (sp.outline_mm || sp.boundary_mm).map(([a, b]) => [a / 304.8, b / 304.8]);
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function roomAt(spaces, x, y) {
  let best = null, ba = Infinity;
  spaces.forEach((sp, i) => { if (inside(sp, x, y) && sp.area_sqft < ba) { best = i; ba = sp.area_sqft; } });
  return best;
}
function showTip(tipEl, stage, html, sx, sy) {
  if (!html) { tipEl.classList.add("hide"); return; }
  tipEl.innerHTML = html; tipEl.classList.remove("hide");
  const W = stage.clientWidth, H = stage.clientHeight, w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  tipEl.style.left = Math.min(W - w - 8, sx + 14) + "px"; tipEl.style.top = Math.min(H - h - 8, Math.max(8, sy - h / 2)) + "px";
}
function roomTip(i) {
  const sp = S.OUT.spaces[i], r = S.OUT.res.rooms[i];
  return `<b>${esc(sp.name)}</b>${esc(TYPE_NAME[r.type] || r.type)}, ${fmt(sp.area_sqft)} sq ft<br>` +
    (r.tr ? `${fmt1(r.tr)} TR, ${fmt(r.air_cfm || r.cfm)} CFM, ${r.terminals || 0} diffusers` : "Not cooled") +
    (r.flags.length ? `<br><span class="flag">${esc(plainFlag(r.flags[0]))}</span>` : "");
}
const plan = new Plan($("stage"), $("cv"), paintDesign, designExtents, (pt, tap) => {
  if (!pt || !S.OUT?.res) { S.hl = null; showTip($("tip"), $("stage")); plan.draw(); return; }
  const i = roomAt(S.OUT.spaces, pt[0], pt[1]);
  if (tap) { selectRoom(i); showTip($("tip"), $("stage")); return; }
  if (i !== S.hl) { S.hl = i; plan.draw(); }
  showTip($("tip"), $("stage"), i === null ? "" : roomTip(i), pt[2], pt[3]);
});
function selectRoom(i, centre) {
  S.sel = i;
  renderInspector();
  document.querySelectorAll("#rooms tr.sel").forEach(r => r.classList.remove("sel"));
  const row = i === null ? null : document.querySelector(`#rooms tr[data-i="${i}"]`);
  if (row) { row.classList.add("sel"); if ($("sched").dataset.open === "true") row.scrollIntoView({block: "nearest"}); }
  if (centre && i !== null) { const b = S.OUT.spaces[i].boundary_mm; plan.centre((b[0][0] + b[2][0]) / 2 / 304.8, (b[0][1] + b[2][1]) / 2 / 304.8); }
  else plan.draw();
}
$("zin").onclick = () => plan.zoom(1.4); $("zout").onclick = () => plan.zoom(1 / 1.4); $("zfit").onclick = () => { plan.fit(); plan.draw(); };

// ---------------- numbers, rooms, legend ----------------
function renderAll() {
  const R = S.OUT && S.OUT.res, Sm = R ? R.summary : null;
  const has = !!S.LOAD;
  $("empty").classList.toggle("hide", has); $("zoombar").classList.toggle("hide", !has);
  if (R) {
    const cols = ZC();
    $("legend").innerHTML = R.ahus.map((a, i) => `<span><i style="background:${cols[i % cols.length]}"></i>${esc(a.id.replace("AHU-", "AHU "))}</span>`).join("") +
      `<span><i style="background:none;border-top:2px dashed var(--warn);height:0"></i>Room to check</span>`;
    $("legend").classList.remove("hide");
    const rows = S.OUT.spaces.map((sp, i) => ({sp, r: R.rooms[i], i})).filter(x => S.filter === "all" || x.r.flags.length);
    $("rooms").innerHTML = rows.map(({sp, r, i}) => `<tr data-i="${i}"${S.sel === i ? ' class="sel"' : ""}><td class="num">${esc(sp.number)}</td><td>${esc(sp.name)}</td><td><select data-n="${esc(sp.number)}" aria-label="Type of ${esc(sp.name)}">${TYPES.map(t => `<option value="${t}"${t === r.type ? " selected" : ""}>${TYPE_NAME[t]}</option>`).join("")}</select></td><td class="r">${fmt(sp.area_sqft)}</td><td class="r">${r.tr ? fmt1(r.tr) : "–"}</td><td class="r">${r.air_cfm || r.cfm ? fmt(r.air_cfm || r.cfm) : "–"}</td><td class="r">${r.terminals || "–"}</td><td>${esc((r.zone || "–").replace("AHU-", "AHU "))}</td><td class="flag">${esc(r.flags.map(plainFlag).join(". "))}</td></tr>`).join("") ||
      `<tr><td colspan="9" class="hint">No rooms need checking.</td></tr>`;
    $("schedcount").textContent = `${S.OUT.spaces.length} rooms`;
    $("fcheck").textContent = Sm.rooms_to_review ? `To check (${Sm.rooms_to_review})` : "To check";
  } else {
    $("legend").classList.add("hide");
    $("rooms").innerHTML = `<tr><td colspan="9" class="hint">${has ? "No rooms yet. Open Walls and rooms on the left and tick the layers that hold the walls." : "Open a floor plan to see its rooms."}</td></tr>`;
    $("schedcount").textContent = "";
  }
  $("save").disabled = !R;
  renderInspector();
  renderAsk();
  plan.draw();
}

function renderInspector() {
  const R = S.OUT && S.OUT.res, Sm = R ? R.summary : null;
  const nd = Sm ? Object.entries(Sm.terminals).filter(([k]) => k !== "plenum_inlet").reduce((a, [, v]) => a + v, 0) : 0;
  const kp = (v, l, cls) => `<div class="${cls || ""}"><dt>${l}</dt><dd>${v}</dd></div>`;
  $("summary").innerHTML = Sm ?
    kp(`${fmt1(Sm.cooling_tr)}<small>TR</small>`, "Cooling", "lead") + kp(fmt(Sm.ahu_air_cfm), "Supply air, CFM") + kp(fmt(Sm.area_sqft), "Area, sq ft") +
    kp(Sm.ahus, "AHUs") + kp(fmt(nd), "Diffusers") + kp(S.OUT.spaces.length, "Rooms") + kp(Sm.rooms_to_review, "Rooms to check", Sm.rooms_to_review ? "warn" : "") :
    `<p class="hint" style="grid-column:1/-1">${S.LOAD ? "Working out the layout." : "The cooling, air and equipment for the floor appear here."}</p>`;
  $("ahusec").classList.toggle("hide", !R);
  if (R) {
    const cols = ZC();
    $("ahulist").innerHTML = R.ahus.map((a, i) => `<li><span class="sw" style="background:${cols[i % cols.length]}"></span><span class="t"><b>${esc(a.id.replace("AHU-", "AHU "))}</b><span>${a.rooms} rooms${a.model ? ", " + esc(a.model) : ""}</span></span><span class="m">${fmt(a.cfm)} CFM<br>${fmt1(a.tr)} TR</span></li>`).join("");
  }
  // selected room
  if (R && S.sel !== null && S.sel !== undefined && S.OUT.spaces[S.sel]) {
    const sp = S.OUT.spaces[S.sel], r = R.rooms[S.sel];
    $("selroom").innerHTML = `<div class="room"><span class="no">${esc(sp.number)}</span><h3>${esc(sp.name)}</h3>
      <label class="fld" style="margin-top:8px">Type<select id="seltype">${TYPES.map(t => `<option value="${t}"${t === r.type ? " selected" : ""}>${TYPE_NAME[t]}</option>`).join("")}</select></label>
      <dl><dt>Area</dt><dd>${fmt(sp.area_sqft)} sq ft</dd>${sp.label_area_sqft ? `<dt>Area on the drawing</dt><dd>${fmt(sp.label_area_sqft)} sq ft</dd>` : ""}
      <dt>Cooling</dt><dd>${r.tr ? fmt1(r.tr) + " TR" : "Not cooled"}</dd><dt>Supply air</dt><dd>${r.air_cfm || r.cfm ? fmt(r.air_cfm || r.cfm) + " CFM" : "–"}</dd>
      <dt>Diffusers</dt><dd>${r.terminals || "–"}</dd><dt>Served by</dt><dd>${esc((r.zone || "–").replace("AHU-", "AHU "))}</dd></dl>
      ${r.flags.length ? `<div class="flags">${r.flags.map(f => esc(plainFlag(f))).join("<br>")}</div>` : ""}</div>`;
    $("seltype").onchange = e => { S.types[sp.number] = e.target.value; design(); };
  } else $("selroom").innerHTML = `<p class="hint">${R ? "Click a room on the plan or in the schedule to see its numbers here." : "Room details appear here."}</p>`;
  // rooms to check
  const chk = R ? S.OUT.spaces.map((sp, i) => ({sp, r: R.rooms[i], i})).filter(x => x.r.flags.length) : [];
  $("checksec").classList.toggle("hide", !chk.length);
  $("checkcount").textContent = chk.length ? String(chk.length) : "";
  $("checklist").innerHTML = chk.map(({sp, r, i}) => `<li data-i="${i}"${S.sel === i ? ' class="sel"' : ""}><span class="t"><b>${esc(sp.name)}</b><span>${esc(plainFlag(r.flags[0]))}</span></span><span class="m">${esc(sp.number)}</span></li>`).join("");
}
$("checklist").onclick = e => { const li = e.target.closest("li[data-i]"); if (li) selectRoom(+li.dataset.i, true); };
$("rooms").onchange = e => { const n = e.target.dataset.n; if (n) { S.types[n] = e.target.value; design(); } };
$("rooms").onclick = e => { if (e.target.closest("select")) return; const tr = e.target.closest("tr[data-i]"); if (tr) selectRoom(+tr.dataset.i, true); };
$("rooms").onmouseover = e => { const tr = e.target.closest("tr[data-i]"); if (tr && S.hl !== +tr.dataset.i) { S.hl = +tr.dataset.i; plan.draw(); } };
$("rooms").onmouseleave = () => { S.hl = null; plan.draw(); };
document.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { S.filter = b.dataset.f; document.querySelectorAll("[data-f]").forEach(x => x.setAttribute("aria-pressed", x === b)); if ($("sched").dataset.open !== "true") toggleSched(true); renderAll(); });
function toggleSched(open) {
  const d = $("sched"); open = open ?? d.dataset.open !== "true";
  d.dataset.open = open; $("schedbar").setAttribute("aria-expanded", open);
  setTimeout(() => plan.draw(), 240);
}
$("schedbar").onclick = () => toggleSched();

// ---------------- saving ----------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
function zip(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), d = typeof text === "string" ? enc.encode(text) : text, crc = crc32(d);
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
    parts.push(new Uint8Array(h.buffer), n, d);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    cen.push(new Uint8Array(c.buffer), n); off += 30 + n.length + d.length;
  }
  const size = cen.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], {type: "application/zip"});
}
$("save").onclick = () => {
  const R = S.OUT.res, base = "Plenum_" + S.fileName.replace(/[^\w-]+/g, "_");
  const csv = ["No.,Room,Type,Area sq ft,Cooling TR,Air CFM,Diffusers,Check", ...S.OUT.spaces.map((sp, i) => { const r = R.rooms[i]; return [sp.number, sp.name, TYPE_NAME[r.type], Math.round(sp.area_sqft), r.tr || 0, r.air_cfm || r.cfm || 0, r.terminals || 0, r.flags.map(plainFlag).join("; ")].map(v => `"${String(v).replace(/"/g, '""')}"`).join(","); })].join("\n");
  const lock = `Plenum ${VERSION} result fingerprint\nFile: ${S.fileName}\nSHA-256 of the result file: ${S.OUT.sha}\nMade: ${new Date().toISOString()}\nIf the result file changes in any way, this fingerprint will not match.\n`;
  const files = [[base + "_HVAC.dxf", call("p_hvac_dxf")], [base + "_result.json", S.OUT.rj], [base + "_rooms.csv", csv], [base + "_LOCK.txt", lock]];
  if (S.source === "pdf") files.push([base + "_from_PDF.dxf", call("p_pdf_dxf", false)]);
  download(base + ".zip", zip(files));
  toast("Layout files saved");
};

// ---------------- AI readiness ----------------
function aiReady() { return vault.unlocked() && (S.ai.mode === "own" ? !!S.ai.byok?.key : !!S.ai.code); }
function aiLabel() {
  if (vault.exists() && !vault.unlocked()) return ["locked", "AI locked"];
  if (!aiReady()) return ["off", "AI off"];
  return ["on", S.ai.mode === "own" ? (S.ai.byok.label || S.ai.byok.model) : "Built-in AI"];
}
function renderChip() {
  const [st, t] = aiLabel();
  $("aichip").dataset.state = st; $("aichipt").textContent = t.length > 26 ? t.slice(0, 25) + "…" : t;
  $("lockbtn").classList.toggle("hide", !(vault.exists() && vault.unlocked()));
}
$("aichip").onclick = () => { if (vault.exists() && !vault.unlocked()) showLock("unlock"); else go("settings"); };
$("lockbtn").onclick = () => { vault.lock(); toast("Plenum is locked"); };
function needAI(el) {
  if (aiReady()) { el.innerHTML = ""; return false; }
  const locked = vault.exists() && !vault.unlocked();
  el.innerHTML = `<div class="needai"><div><b>${locked ? "AI is locked" : "AI is not set up"}</b>${locked ? "Enter your PIN to use AI features." : "Add an access code or your own key in Settings."}</div><button class="btn" type="button">${locked ? "Unlock" : "Open Settings"}</button></div>`;
  el.querySelector("button").onclick = () => locked ? showLock("unlock") : go("settings");
  return true;
}

// ---------------- Ask Plenum (talk to edit) ----------------
function renderAsk() {
  const ready = aiReady();
  $("askwho").textContent = ready ? aiLabel()[1] : "";
  needAI($("askneed"));
  $("askf").classList.toggle("hide", !ready); $("askhint").classList.toggle("hide", !ready);
}
function say(cls, text) { const d = document.createElement("div"); d.className = cls; d.textContent = text; $("asklog").append(d); $("asklog").scrollTop = 1e9; }
$("askq").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("askf").requestSubmit(); } });
$("askhint").onclick = e => { const b = e.target.closest("button"); if (b) { $("askq").value = b.textContent; $("askq").focus(); } };
$("askf").onsubmit = async e => {
  e.preventDefault();
  const q = $("askq").value.trim();
  if (!q) return;
  if (!S.OUT?.res) { say("ai err", "Open a floor plan first, then tell me what to change."); return; }
  say("me", q); $("askq").value = ""; $("askgo").disabled = true;
  try {
    const R = S.OUT.res;
    const rooms = S.OUT.spaces.map((sp, i) => `${sp.number} | ${sp.name} | ${R.rooms[i].type} | ${Math.round(sp.area_sqft)} sq ft`).join("\n");
    const values = Object.keys(VALUES).map(k => `${k} = ${S.basis[k] ?? k.split(".").reduce((o, p) => o?.[p], DATA.basis)}`).join("\n");
    const input = {text: `Instruction: ${q}\n\nRooms (number | name | type | area):\n${rooms}\n\nZone systems: ${JSON.stringify(S.zones)}\n\nCurrent values:\n${values}`};
    const r = await runAI(S.ai, "edit", input);
    const done = applyOps(r.data.ops || []);
    say("ai", (r.data.reply || "Done.") + (done.length ? "" : ""));
    if (done.length) { await design(); toast(done.join(", ")); }
  } catch (err) { say("ai err", err.message); }
  $("askgo").disabled = false;
};
function applyOps(ops) {
  const nums = new Set(S.OUT.spaces.map(s => s.number)), done = [];
  for (const o of ops) {
    if ((o.op === "set_type" || o.op === "set_ahu_room") && Array.isArray(o.rooms)) {
      const t = o.op === "set_ahu_room" ? "plant" : o.type;
      if (!TYPES.includes(t)) continue;
      const ok = o.rooms.filter(n => nums.has(n));
      ok.forEach(n => S.types[n] = t);
      if (ok.length) done.push(`${ok.length} room${ok.length > 1 ? "s" : ""} set to ${TYPE_NAME[t]}`);
    } else if (o.op === "set_system" && SYSTEMS.includes(o.system)) {
      const zs = o.zone === "all" ? ZONES : ZONES.includes(o.zone) ? [o.zone] : [];
      zs.forEach(z => S.zones[z] = o.system);
      if (zs.length) { done.push(`${zs.length === ZONES.length ? "All zones" : ZONE_NAME[zs[0]]}: ${SYS_NAME[o.system]}`); syncZones(); }
    } else if (o.op === "set_value" && VALUES[o.key] && isFinite(+o.value)) {
      const [lo, hi] = VALUES[o.key], v = Math.min(hi, Math.max(lo, +o.value));
      S.basis[o.key] = v; done.push(`${o.key.split(".").pop().replace(/_/g, " ")} = ${v}`);
    }
  }
  return done;
}

// ---------------- Review ----------------
$("rdrop").onclick = () => $("rfile").click();
$("ranother").onclick = () => $("rfile").click();
$("rsample").onclick = async () => { try { openReview(await sampleFile("samples/sample-consultant-hvac.dxf", "Sample consultant HVAC.dxf")); } catch (e) { $("rerr").textContent = e.message; } };
$("rfile").onchange = e => { const f = e.target.files[0]; if (f) openReview(f); e.target.value = ""; };
$("rdrop").addEventListener("dragover", e => { e.preventDefault(); $("rdrop").classList.add("drag"); });
$("rdrop").addEventListener("dragleave", () => $("rdrop").classList.remove("drag"));
$("rdrop").addEventListener("drop", e => { e.preventDefault(); $("rdrop").classList.remove("drag"); const f = e.dataTransfer.files[0]; if (f) openReview(f); });

async function openReview(f) {
  $("rerr").textContent = "";
  if (!/\.dxf$/i.test(f.name)) { $("rerr").textContent = "Open the consultant's drawing as a DXF. In AutoCAD use Save As, then DXF."; return; }
  if (S.engine !== "ready") { $("rerr").textContent = "The engine is still starting. Try again in a moment."; return; }
  S.reviewFile = f.name.replace(/\.[^.]+$/, "");
  $("rinfo").classList.remove("hide"); $("rnofile").classList.add("hide"); $("rname").textContent = f.name; $("rmeta").textContent = (f.size / 1e6).toFixed(1) + " MB";
  $("rbusy").classList.remove("hide"); $("rempty").classList.add("hide"); await tick();
  try {
    const buf = await f.arrayBuffer();
    let text; try { text = new TextDecoder("utf-8", {fatal: true}).decode(buf); } catch (e) { text = new TextDecoder("windows-1252").decode(buf); }
    const r = JSON.parse(call("p_review", text, JSON.stringify({zones: S.zones, basis: S.basis, gap: S.gap})));
    if (r.error === "no_mech") throw new Error("No mechanical layers found in this drawing (layers named like M-, HVAC, DUCT, DIFF or AHU). Open the consultant's HVAC drawing, not the architecture.");
    if (r.error === "no_rooms") throw new Error("Plenum could not find rooms in the architecture of this drawing.");
    S.review = r; S.reviewText = "";
    $("rmeta").textContent = `Mechanical layers: ${r.mech_layers.join(", ")}`;
    renderReview(); rplan.fitNext = true; rplan.draw();
  } catch (err) { $("rerr").textContent = err.message; $("rempty").classList.toggle("hide", !!S.review); }
  $("rbusy").classList.add("hide");
}
function renderReview() {
  const r = S.review;
  $("rcmp").classList.toggle("hide", !r); $("rzoombar").classList.toggle("hide", !r); $("rlegend").classList.toggle("hide", !r);
  if (!r) return;
  const t = r.compare.totals;
  $("rtot").innerHTML = [["Supply diffusers", t.plenum_supply, t.consultant_supply], ["Return grilles", "–", t.consultant_return], ["AHUs or indoor units", t.plenum_ahus, t.consultant_units],
    ["Duct length, ft", fmt(t.plenum_duct_ft), t.consultant_duct_ft ? fmt(t.consultant_duct_ft) + "*" : "–"]].map(([a, b, c]) => `<tr><td>${a}</td><td class="r">${b}</td><td class="r">${c}</td></tr>`).join("") +
    `<tr><td colspan="3" class="hint" style="padding-top:8px">* Length of the drawn duct lines, so ducts drawn with two lines count twice.</td></tr>`;
  const iss = r.compare.issues;
  $("rcount").textContent = `${iss.length} of ${r.compare.rows.length} rooms`;
  const idx = new Map(r.res.rooms.map((x, i) => [x.id, i]));
  $("rrows").innerHTML = iss.map(x => `<li data-i="${idx.get(x.id)}" class="bad"><span class="t"><b>${esc(x.room)}</b><span>${esc(x.issue)}</span></span><span class="m">${x.consultant_supply} / ${x.plenum_supply}</span></li>`).join("") || `<li class="hint">The consultant's diffuser counts are in line with Plenum's in every room.</li>`;
  needAI($("rneed"));
  if (S.reviewText) { $("rdoc").innerHTML = md(S.reviewText) + `<p class="made">${esc(S.reviewBy)}</p>`; $("rdocsec").classList.remove("hide"); }
  else $("rdocsec").classList.add("hide");
}
function paintReview(c, X, Y, s) {
  const r = S.review;
  if (!r) return;
  const wall = css("--wall"), warm = css("--warm"), acc = css("--acc"), bad = css("--bad");
  const lines = (pls, col, a, w) => { c.strokeStyle = col; c.globalAlpha = a; c.lineWidth = w; c.beginPath(); for (const pl of pls) { c.moveTo(X(pl[0]), Y(pl[1])); for (let i = 2; i < pl.length; i += 2) c.lineTo(X(pl[i]), Y(pl[i + 1])); } c.stroke(); };
  lines(r.arch_bg, wall, 0.6, 0.8);
  const bad_ = new Set(r.compare.issues.map(x => x.id));
  r.spaces.forEach((sp, i) => { if (!bad_.has(r.res.rooms[i].id)) return; const b = sp.outline_mm || sp.boundary_mm; c.beginPath(); b.forEach(([x, y], j) => j ? c.lineTo(X(x / 304.8), Y(y / 304.8)) : c.moveTo(X(x / 304.8), Y(y / 304.8))); c.closePath(); c.globalAlpha = 0.1; c.fillStyle = bad; c.fill(); c.globalAlpha = 0.9; c.setLineDash([5, 4]); c.strokeStyle = bad; c.lineWidth = 1.3; c.stroke(); c.setLineDash([]); });
  lines(r.mech_bg, warm, 0.75, 1);
  c.globalAlpha = 1; c.strokeStyle = acc; c.lineWidth = 1.2;
  const e = Math.max(2.2, s * 0.9);
  for (const t of r.res.terminals) { if (t.kind === "plenum_inlet") continue; c.strokeRect(X(t.x) - e, Y(t.y) - e, 2 * e, 2 * e); }
}
const rplan = new Plan($("rstage"), $("rcv"), paintReview, () => {
  const r = S.review; if (!r) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  r.spaces.forEach(s => s.boundary_mm.forEach(([x, y]) => { x /= 304.8; y /= 304.8; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }));
  return [x0, y0, x1, y1];
}, (pt) => {
  const r = S.review; if (!pt || !r) { showTip($("rtip"), $("rstage")); return; }
  const i = roomAt(r.spaces, pt[0], pt[1]);
  if (i === null) { showTip($("rtip"), $("rstage")); return; }
  const row = r.compare.rows[i];
  showTip($("rtip"), $("rstage"), `<b>${esc(row.room)}</b>Plenum ${row.plenum_supply} diffusers, consultant ${row.consultant_supply}` + (row.issue ? `<br><span class="bad">${esc(row.issue)}</span>` : ""), pt[2], pt[3]);
});
document.querySelectorAll("#rzoombar [data-z]").forEach(b => b.onclick = () => b.dataset.z === "fit" ? (rplan.fit(), rplan.draw()) : rplan.zoom(b.dataset.z === "in" ? 1.4 : 1 / 1.4));
$("rstrip").onclick = () => { download(`${S.reviewFile}_architecture.dxf`, call("p_strip"), "application/dxf"); toast("Architecture-only DXF saved"); };
$("rwrite").onclick = async () => {
  if (needAI($("rneed"))) return;
  const r = S.review, b = $("rwrite"); b.disabled = true; b.textContent = "Writing the review";
  try {
    const rows = r.compare.rows.map(x => `${x.room} (${x.type}, ${x.area} sq ft, ${x.air_cfm} CFM): Plenum ${x.plenum_supply} diffusers, consultant ${x.consultant_supply} supply, ${x.consultant_return} return, ${x.consultant_units} units` + (x.issue ? ` -> ${x.issue}` : "")).join("\n");
    const input = {text: `Totals: ${JSON.stringify(r.compare.totals)}\nConsultant blocks counted: ${JSON.stringify(r.compare.blocks)}\nPlenum summary: ${JSON.stringify(r.res.summary)}\n\nRoom by room:\n${rows}`};
    const out = await runAI(S.ai, "review", input);
    S.reviewText = out.text; S.reviewBy = `Written by ${out.used} on ${new Date().toLocaleDateString("en-IN", {day: "numeric", month: "long", year: "numeric"})}. Counts and numbers come from the Plenum engine.`;
    renderReview();
    $("rdocsec").scrollIntoView({behavior: REDUCED ? "auto" : "smooth", block: "start"});
  } catch (err) { $("rerr").textContent = err.message; }
  b.disabled = false; b.textContent = "Write the review";
};

// ---------------- Report ----------------
document.querySelectorAll("[data-aud]").forEach(b => b.onclick = () => { S.aud = b.dataset.aud; document.querySelectorAll("[data-aud]").forEach(x => x.setAttribute("aria-pressed", x === b)); });
function renderReport() {
  const has = !!S.OUT?.res;
  $("pwrite").disabled = !has;
  $("pmd").classList.toggle("hide", !S.report); $("pprint").classList.toggle("hide", !S.report);
  if (has) needAI($("pneed"));
  if (S.report) $("pdoc").innerHTML = md(S.report) + `<p class="made">${esc(S.reportBy)}</p>`;
}
$("pwrite").onclick = async () => {
  if (needAI($("pneed"))) return;
  const R = S.OUT.res, b = $("pwrite"); b.disabled = true; b.textContent = "Writing";
  $("pdoc").innerHTML = `<h2>Writing the report</h2><p class="small">This takes about half a minute.</p>`;
  try {
    const rooms = S.OUT.spaces.map((sp, i) => { const r = R.rooms[i]; return `${sp.name} | ${TYPE_NAME[r.type]} | ${Math.round(sp.area_sqft)} sq ft | ${r.tr || 0} TR | ${r.air_cfm || r.cfm || 0} CFM | ${r.terminals || 0} diffusers | ${r.zone || "-"}` + (r.flags.length ? ` | check: ${r.flags.map(plainFlag).join("; ")}` : ""); }).join("\n");
    const basis = {indoor: DATA.basis.indoor_design, loads: DATA.basis.internal_loads, diffusers: DATA.basis.diffusers, ducts: DATA.basis.ducts, ceiling: DATA.basis.ceiling, system: DATA.basis.system, changed: S.basis};
    const input = {text: `Project file: ${S.fileName}\nSummary: ${JSON.stringify(R.summary)}\nAHUs: ${JSON.stringify(R.ahus.map(a => ({id: a.id, cfm: a.cfm, tr: a.tr, rooms: a.rooms, model: a.model})))}\nZone systems: ${JSON.stringify(Object.fromEntries(Object.entries(S.zones).map(([z, s]) => [ZONE_NAME[z], SYS_NAME[s]])))}\nDesign basis (verify: true means placeholder): ${JSON.stringify(basis)}\nEngine notes: ${JSON.stringify(R.flags)}\n\nRooms (name | type | area | TR | CFM | diffusers | AHU):\n${rooms}`};
    const out = await runAI(S.ai, S.aud === "client" ? "report_client" : "report", input);
    S.report = out.text;
    S.reportBy = `Written by ${out.used} on ${new Date().toLocaleDateString("en-IN", {day: "numeric", month: "long", year: "numeric"})}. Every number comes from the Plenum engine, version ${VERSION}.`;
  } catch (err) { $("pdoc").innerHTML = `<h2>The report was not written</h2><p class="bad">${esc(err.message)}</p>`; }
  b.disabled = false; b.textContent = "Write the report";
  renderReport();
};
$("pmd").onclick = () => download(`Plenum_${S.fileName}_report.md`, S.report + "\n\n" + S.reportBy + "\n", "text/markdown");
$("pprint").onclick = () => window.print();

// Markdown the AI writes, rendered safely (text is escaped first).
function md(src) {
  const inl = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|\W)\*(?!\s)(.+?)\*(?=\W|$)/g, "$1<em>$2</em>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const lines = src.replace(/\r/g, "").split("\n"), out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*$/.test(l)) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { const lv = Math.min(3, Math.max(2, m[1].length)); out.push(`<h${lv}>${inl(m[2])}</h${lv}>`); i++; continue; }
    if (/^\s*\|/.test(l)) {
      const rows = []; while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = r => r.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
      const body = rows.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r));
      out.push("<table>" + body.map((r, j) => "<tr>" + cells(r).map(c => j ? `<td>${inl(c)}</td>` : `<th>${inl(c)}</th>`).join("") + "</tr>").join("") + "</table>");
      continue;
    }
    if (/^\s*([-*]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l), items = [];
      while (i < lines.length && /^\s*([-*]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+[.)])\s+/, ""));
      out.push(`<${ordered ? "ol" : "ul"}>${items.map(x => `<li>${inl(x)}</li>`).join("")}</${ordered ? "ol" : "ul"}>`); continue;
    }
    const para = []; while (i < lines.length && lines[i].trim() && !/^(#|\s*\||\s*([-*]|\d+[.)])\s)/.test(lines[i])) para.push(lines[i++]);
    out.push(`<p>${inl(para.join(" "))}</p>`);
  }
  return out.join("");
}

// ---------------- Settings ----------------
let draft = {mode: S.ai.mode, code: "", byok: null, detected: null};
function renderSettings() {
  const own = draft.mode === "own";
  $("mode").dataset.on = draft.mode;
  document.querySelectorAll("[data-mode]").forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === draft.mode));
  $("m-builtin").classList.toggle("hide", own); $("m-own").classList.toggle("hide", !own);
  if (!CFG.serverUrl) { $("m-builtin").querySelector("p").textContent = "This copy of Plenum has no built-in AI server. Use your own key."; $("code").disabled = true; }
  const ex = vault.exists();
  $("pinst").textContent = !ex ? "No PIN yet. You will create one when you save an AI key or access code." :
    vault.unlocked() ? "Your keys are encrypted with your PIN and unlocked now. Plenum locks them again after the idle time below." : "Your keys are locked. Enter your PIN to use AI.";
  $("pinchange").disabled = !ex; $("locknow").disabled = !(ex && vault.unlocked()); $("forget").disabled = !ex;
  const d = draft.detected;
  if (d) {
    $("keyst").classList.remove("hide");
    $("keyst").innerHTML = `<span class="ok" aria-hidden="true">●</span><span><b>${esc(d.name)}</b> key works. ${d.models.length} models available.</span>`;
    $("modelf").classList.remove("hide");
    const cur = draft.byok?.model || d.models.find(m => m.recommended)?.id;
    $("model").innerHTML = d.models.slice(0, 400).map(m => `<option value="${esc(m.id)}"${m.id === cur ? " selected" : ""}>${esc(m.label)}${m.recommended ? " (recommended)" : ""}${m.vision ? "" : " (text only)"}</option>`).join("");
    const m = d.models.find(x => x.id === $("model").value);
    $("modelnote").classList.toggle("hide", !m || m.vision);
    $("modelnote").textContent = "This model reads text only, so it cannot read photos or scanned plans. Everything else works.";
  }
  renderChip();
}
document.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => { draft.mode = b.dataset.mode; renderSettings(); });
$("model").onchange = () => { draft.byok = {...(draft.byok || {}), model: $("model").value}; renderSettings(); };
$("keycheck").onclick = async () => {
  const key = $("key").value.trim() || (draft.byok?.key || "");
  if (key.length < 16) { $("keyst").classList.remove("hide"); $("keyst").innerHTML = `<span class="bad">Paste the whole key first.</span>`; return; }
  $("keyst").classList.remove("hide"); $("keyst").innerHTML = `<span class="spin"></span><span>Checking the key</span>`; $("keycheck").disabled = true;
  try {
    const d = await detectKey(key);
    draft.detected = d; draft.byok = {provider: d.provider, name: d.name, key, model: d.models.find(m => m.recommended)?.id || d.models[0].id};
  } catch (err) {
    draft.detected = null;
    $("keyst").innerHTML = `<span class="bad">${err.code === "refused" ? "The provider refused this key. Check that it is active and copied in full." : err.code === "network" ? "The provider could not be reached from this browser. Some providers block browser calls; try OpenRouter, Anthropic, OpenAI or Google." : "Plenum could not tell which provider this key is for."}</span>`;
  }
  $("keycheck").disabled = false; renderSettings();
};
$("code").oninput = () => { $("codest").classList.add("hide"); };
$("aisave").onclick = async () => {
  const next = {mode: draft.mode, code: S.ai.code, byok: S.ai.byok};
  if (draft.mode === "builtin") {
    const code = $("code").value.trim() || S.ai.code;
    if (!code) { $("aisavest").textContent = "Enter your access code first."; return; }
    $("aisavest").textContent = "Checking the code";
    const st = await serverStatus(code);
    if (!st.ok) { $("aisavest").textContent = st.reason === "network" ? "The Plenum server could not be reached." : "That access code is not valid."; return; }
    next.code = code; $("codest").classList.remove("hide"); $("codest").innerHTML = `<span class="ok" aria-hidden="true">●</span><span>Code works. ${st.left} of ${st.limit} requests left today.</span>`;
  } else {
    if (!draft.byok?.key || !draft.detected) { $("aisavest").textContent = "Check the key first."; return; }
    const m = draft.detected.models.find(x => x.id === draft.byok.model);
    next.byok = {provider: draft.byok.provider, key: draft.byok.key, model: draft.byok.model, label: `${m?.label || draft.byok.model}`, vision: !!m?.vision};
  }
  $("aisavest").textContent = "";
  await withPin(async () => {
    await vault.save(next); S.ai = next; $("key").value = ""; $("code").value = "";
    toast(next.mode === "own" ? `Saved. Using ${next.byok.label}` : "Saved. Using the built-in AI");
    afterUnlock();
  }, next);
};
$("idle").onchange = e => { vault.setIdle(+e.target.value); try { localStorage.setItem("plenum.idle", e.target.value); } catch (x) {} };
$("locknow").onclick = () => { vault.lock(); toast("Plenum is locked"); };
let forgetArm = 0;
$("forget").onclick = () => {
  if (Date.now() - forgetArm > 4000) { forgetArm = Date.now(); $("forget").textContent = "Tap again to delete"; setTimeout(() => $("forget").textContent = "Delete saved keys", 4000); return; }
  vault.forget(); S.ai = {mode: S.ai.mode, code: "", byok: null}; draft = {mode: S.ai.mode, code: "", byok: null, detected: null};
  $("forget").textContent = "Delete saved keys"; $("keyst").classList.add("hide"); $("modelf").classList.add("hide");
  toast("Saved keys and PIN deleted"); renderSettings(); renderAll();
};
$("pinchange").onclick = () => showLock("change");

const rules = [["Room temperature", DATA.basis.indoor_design.cooling_db_degC + " °C", DATA.basis.indoor_design.verify], ["Lighting", DATA.basis.internal_loads.lighting_w_per_sqft + " W per sq ft", DATA.basis.internal_loads.verify],
  ["Equipment", DATA.basis.internal_loads.equipment_w_per_sqft + " W per sq ft", DATA.basis.internal_loads.verify], ["Diffuser spacing", "up to " + DATA.basis.diffusers.max_spacing_mm + " mm", DATA.basis.diffusers.verify],
  ["Air per diffuser", DATA.basis.diffusers.min_cfm_each + " to " + DATA.basis.diffusers.max_cfm_each + " CFM", DATA.basis.diffusers.verify], ["Duct sizing", "equal friction, " + DATA.basis.ducts.friction_in_wg_per_100ft + " in. per 100 ft", DATA.basis.ducts.verify],
  ["Deepest duct", DATA.basis.ducts.max_depth_mm + " mm", DATA.basis.ducts.verify], ["Air per ton", DATA.basis.system.cfm_per_tr + " CFM", DATA.basis.system.verify]];
$("rules").innerHTML = rules.map(([k, v, ver]) => `<dt>${k}</dt><dd>${esc(v)}${ver ? ' <span class="tag">to verify</span>' : ""}</dd>`).join("");
$("about").textContent = `Plenum ${VERSION}. The layout engine runs in your browser. ` + (CFG.repoUrl ? "Source on GitHub." : "");

// ---------------- PIN ----------------
let lockMode = "unlock", firstPin = "", lockDone = null, lockFor = null;
function pinBoxes() {
  $("pins").innerHTML = Array.from({length: 6}, (_, i) => `<input inputmode="numeric" pattern="[0-9]*" maxlength="1" autocomplete="off" aria-label="PIN digit ${i + 1}">`).join("");
  const ins = [...$("pins").querySelectorAll("input")];
  ins.forEach((el, i) => {
    el.addEventListener("input", () => { el.value = el.value.replace(/\D/g, "").slice(-1); if (el.value && i < 5) ins[i + 1].focus(); if (ins.every(x => x.value)) submitPin(ins.map(x => x.value).join("")); });
    el.addEventListener("keydown", e => { if (e.key === "Backspace" && !el.value && i > 0) ins[i - 1].focus(); });
    el.addEventListener("paste", e => { const t = (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, 6); if (t.length === 6) { e.preventDefault(); t.split("").forEach((d, j) => ins[j].value = d); submitPin(t); } });
  });
  setTimeout(() => ins[0].focus(), 60);
}
function showLock(mode, done, contents) {
  lockMode = mode; lockDone = done || null; lockFor = contents || null; firstPin = "";
  const T = {unlock: ["Enter your PIN", "Your AI keys are locked. Enter your PIN to use AI features."],
    create: ["Create a PIN", "Six digits. It encrypts your keys on this device. Plenum cannot recover it."],
    change: ["Enter your current PIN", "Then choose a new one."]};
  $("lockh").textContent = T[mode][0]; $("lockp").textContent = T[mode][1]; $("pinerr").textContent = "";
  $("lockskip").textContent = mode === "unlock" ? "Use Plenum without AI" : "Cancel";
  $("lock").classList.remove("hide"); pinBoxes();
}
function hideLock() { $("lock").classList.add("hide"); }
function pinFail(t) { $("pinerr").textContent = t; $("pins").classList.remove("shake"); void $("pins").offsetWidth; $("pins").classList.add("shake"); pinBoxes(); }
async function submitPin(pin) {
  const wait = vault.waitMs();
  if (lockMode === "unlock" || lockMode === "change1") {
    if (wait > 0) { pinFail(`Too many wrong PINs. Try again in ${Math.ceil(wait / 1000)} seconds.`); return; }
    $("pinerr").textContent = "Checking";
    const ok = await vault.unlock(pin);
    if (!ok) { const w = vault.waitMs(); pinFail(w > 0 ? `Wrong PIN. Wait ${Math.ceil(w / 1000)} seconds before the next try.` : "Wrong PIN. Try again."); return; }
    if (lockMode === "change1") { lockMode = "create"; $("lockh").textContent = "Choose a new PIN"; $("lockp").textContent = "Six digits."; $("pinerr").textContent = ""; pinBoxes(); return; }
    hideLock(); afterUnlock(); if (lockDone) { const f = lockDone; lockDone = null; f(); }
    return;
  }
  if (lockMode === "change") { lockMode = "change1"; return submitPin(pin); }
  if (lockMode === "create") {
    if (/^(\d)\1{5}$/.test(pin) || "0123456789".includes(pin) || "9876543210".includes(pin)) { pinFail("Choose a PIN that is harder to guess than repeated or running digits."); return; }
    firstPin = pin; lockMode = "confirm"; $("lockh").textContent = "Enter the PIN again"; $("lockp").textContent = "To make sure it is right."; $("pinerr").textContent = ""; pinBoxes(); return;
  }
  if (lockMode === "confirm") {
    if (pin !== firstPin) { lockMode = "create"; $("lockh").textContent = "Create a PIN"; pinFail("The two PINs did not match. Start again."); return; }
    $("pinerr").textContent = "Encrypting";
    await vault.create(pin, lockFor || vault.get() || {});
    hideLock(); toast("PIN set. Your keys are encrypted on this device."); afterUnlock();
    if (lockDone) { const f = lockDone; lockDone = null; f(); }
  }
}
$("lockskip").onclick = () => { hideLock(); renderChip(); renderAll(); };
async function withPin(fn, contents) {
  if (!vault.exists()) { showLock("create", fn, contents); return; }
  if (!vault.unlocked()) { showLock("unlock", fn); return; }
  await fn();
}
function afterUnlock() {
  const v = vault.get() || {};
  if (v.mode) S.ai = {mode: v.mode, code: v.code || "", byok: v.byok || null};
  draft.mode = S.ai.mode;
  if (S.ai.byok) { draft.byok = {...S.ai.byok}; }
  renderSettings(); renderAll(); if (S.review) renderReview();
}
vault.onLock(() => { renderSettings(); renderAll(); if (S.review) renderReview(); });
["pointerdown", "keydown"].forEach(ev => addEventListener(ev, () => vault.touch(), {passive: true}));

// ---------------- start ----------------
(() => { const i = (() => { try { return localStorage.getItem("plenum.idle"); } catch (e) { return null; } })(); if (i) { $("idle").value = i; vault.setIdle(+i); } })();
renderSettings(); renderAll();
if (vault.exists()) showLock("unlock");
startEngine();

$("rrows").onclick = e => { const li = e.target.closest("li[data-i]"); if (!li || !S.review) return; const b = S.review.spaces[+li.dataset.i].boundary_mm; rplan.centre((b[0][0] + b[2][0]) / 2 / 304.8, (b[0][1] + b[2][1]) / 2 / 304.8); document.querySelectorAll("#rrows li").forEach(x => x.classList.toggle("sel", x === li)); };
