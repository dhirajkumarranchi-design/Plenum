// Guided tours: a spotlight on the real control and a card with Back, Next and Esc.
// Steps marked "Try it" wait until you do the action (or press Next to skip).
// RULE: when a control changes, fix its tour step here in the same change.

const $ = id => document.getElementById(id);
const q = s => document.querySelector(s);
const vis = el => !!el && el.offsetParent !== null && !el.classList.contains("hide") && el.getBoundingClientRect().width > 0;
const card = sel => () => { const el = q(sel); return el && el.closest(".card"); };
const sec = sel => () => { const el = q(sel); return el && el.closest(".sec"); };

export function initTours({go, state}) {
  const S = () => state();
  const TOURS = [
    {id: "screen", title: "1. Get to know Plenum", sub: "Where everything is, in about 2 minutes", steps: [
      {title: "Welcome to Plenum", body: "Plenum reads a floor plan and lays out the HVAC: loads, AHUs, ducts with sizes and diffusers. This tour shows where everything is. Use <b>Next</b> and <b>Back</b>, or press <b>Esc</b> to leave at any time."},
      {view: "design", sel: ".tabs", title: "Four sections", body: "<b>Design</b> makes the layout. <b>Review</b> checks a consultant's HVAC drawing against Plenum. <b>Report</b> is the written report. <b>Settings</b> holds AI, the PIN, the design rules, the agents and the display."},
      {sel: "#engine", title: "The engine", body: "Plenum's calculation engine runs inside this browser. When it says <b>Engine ready</b>, you can open a plan. DXF and PDF files are read on this computer."},
      {sel: "#aichip", title: "AI is optional", body: "Without AI, Plenum does the whole layout. AI adds four things: it reads scans and photos, writes the report in full sentences, reviews the layout, and changes the layout from your own words. Set it up in <b>Settings</b>."},
      {sel: "#v-design .side.left .sec", title: "Drawing", body: "Open a floor plan here: a DXF, a PDF, or a photo or scan. <b>Auto start</b> on: Plenum starts as soon as a plan opens. Off: Plenum shows the plan and waits for you to press <b>Start</b>."},
      {sel: "#schedsec", title: "Room schedule", body: "Every room Plenum finds: area, cooling (TR), air (CFM), diffusers and AHU. Change a room's type here and the layout updates. <b>To check</b> shows only the rooms that need a look."},
      {sel: "#layersd", title: "Walls and rooms", body: "Choose which layers hold the walls, and how wide a door opening Plenum closes when it traces the rooms."},
      {sel: "#zones", hl: el => el.closest(".sec"), title: "Systems", body: "Choose how each zone is cooled: overhead ducts, open ceiling, underfloor, slab radiant, chilled beams or column units."},
      {sel: "#askf", hl: el => el.closest(".sec"), title: "Ask Plenum", body: "Change the layout in your own words, for example <i>Use chilled beams in meeting rooms</i>. This needs AI."},
      {sel: "#stage", title: "The plan", body: "Scroll to zoom and drag to move. Point at a room to see its numbers; click it to select it. Zoom in to read the duct tags."},
      {sel: "#v-design .side.right", title: "The right panel", body: "The crew at work, the summary, the selected room, rooms to check, the AHUs and the <b>HVAC legends</b>. <b>Save layout files</b> is at the bottom."},
      {sel: "#splitr", pad: 6, title: "Resize the panels", body: "Drag the edge of either side panel to make it wider or narrower, at any time, also while the crew is drawing. Double-click an edge to reset it."},
      {title: "That is the tour", body: "Your drawings stay on this computer. Only the AI features send data, and only to the AI you choose. Next, take <b>2. Your first layout</b>. All tours are under <b>Guided tours</b> in the top bar."}]},

    {id: "first", title: "2. Your first layout", sub: "Open the sample floor, start the crew, read the result", steps: [
      {view: "design", title: "Your first layout", body: "You make a full HVAC layout from the sample floor, a made-up office of about 23,000 sq ft. Steps marked <i>Try it</i> wait for you; press <b>Next</b> to skip one."},
      {sel: () => vis($("sample")) ? $("sample") : $("v-design").querySelector(".side.left .sec"), title: "Open a plan",
        body: "Open a floor plan. For this tour, use the sample floor.", tryit: "Press <b>Try a sample floor</b>, or the button below.",
        action: {label: "Open the sample floor", run: () => $("sample").click()}, wait: () => !!S().LOAD || !!S().OUT},
      {sel: "#startcard", skip: () => !vis($("startcard")) && !S().waiting, title: "Start when you are ready",
        body: "Plenum shows the plan and waits. Check the units, the systems on the left and the wall layers first.", tryit: "Press <b>Start</b>.",
        wait: () => !S().waiting && (!!S().crew || !!S().OUT)},
      {sel: "#runbar", skip: () => !vis($("runbar")), title: "The crew at work",
        body: "The engine finishes the layout in seconds. The crew then replays the real result at a speed you can watch, about 30 seconds. <b>Pause</b>, change the speed, or <b>Skip</b> to see the result at once."},
      {sel: "#crewsec", skip: () => !vis($("crewsec")), title: "Each agent",
        body: "<b>Reader</b> traces the walls. <b>Room list</b> adds the rooms. At least four <b>drafters</b>, one for each 3,000 sq ft, draw the ducts and diffusers. <b>Legend</b>, <b>Reviewer</b> and <b>Report</b> finish the sheet. None of them needs AI."},
      {sel: "#schedsec", title: "The room list fills in", body: "Rooms come in as the reader finds them. Each room's numbers come in when its diffusers are placed."},
      {sel: "#stage", title: "The HVAC sheet", body: "Blue double-line ducts with insulation hatch, a VAV box (red) where each branch leaves a main, dampers, and a flexible duct to each 4-way diffuser. Zoom in to read the tags: CFM over duct size."},
      {sel: "#stage", title: "Select a room", body: "Click a room to see its numbers.", tryit: "Click a room on the plan, or a row in the room schedule.", wait: b => S().sel !== null && S().sel !== undefined && S().sel !== b.sel, base: () => ({sel: S().sel})},
      {sel: "#selsec", title: "The selected room", body: "Area, cooling, air, diffusers and the AHU that serves it. Change its type here and the layout updates."},
      {sel: "#checksec", skip: () => !vis($("checksec")), title: "Rooms to check", body: "Things Plenum could not decide alone, for example a room type it had to guess. Click one to find it on the plan."},
      {sel: "#legsec", skip: () => !vis($("legsec")), title: "HVAC legends", body: "A numbered table of every symbol on the sheet. The Legend agent adds a row the first time a drafter draws its symbol."},
      {sel: "#summary", hl: el => el.closest(".sec"), title: "Summary", body: "Cooling, supply air, area, AHUs, diffusers and rooms. While the crew works, the numbers count up."},
      {sel: "#save", title: "Save layout files", body: "One zip: the HVAC as a DXF in the same style (layers, insulated ducts, tags and the HVAC legends table) to overlay on your drawing, the room schedule, the result file and its fingerprint. It is ready when the crew finishes."},
      {title: "Done", body: "You made a layout, watched the crew and read the result. Next: <b>3. PDFs, scans and photos</b>."}]},

    {id: "scan", title: "3. PDFs, scans and photos", sub: "Plans that are not DXF", steps: [
      {view: "design", title: "Plans that are not DXF", body: "Plenum also reads PDFs, scans and photos. This tour shows the choices you get."},
      {sel: "#v-design .side.left .sec", title: "A PDF from CAD", body: "A PDF made from CAD holds real lines, and Plenum reads them on this computer. If it has more than one page, choose the page. The scale comes from the room area tags; if there are none, enter the width of the whole floor."},
      {view: "settings", sel: "#scansw2", title: "A scan or photo", body: "A picture holds no lines. Read it with <b>AI</b> (finds rooms and names) or the <b>basic tracer</b> (finds walls, no AI; enter the floor width). The same switch shows on the left when you open a picture."},
      {view: "design", sel: "#v-design .side.left .sec", title: "Download as DXF", body: "After Plenum reads a PDF or a scan, <b>Download as DXF</b> saves what it read, so you can use it in CAD."},
      {title: "Done", body: "Next: <b>4. Review a consultant drawing</b>."}]},

    {id: "review", title: "4. Review a consultant drawing", sub: "Compare Plenum with an engineer's layout", steps: [
      {view: "review", title: "Review", body: "Open a consultant's HVAC drawing. Plenum designs from its architecture only, then compares its own layout with the consultant's mechanical layers."},
      {sel: "#rdrop", hl: el => el.closest(".sec"), skip: () => !vis($("rdrop")), title: "The consultant's drawing", body: "Open the DXF with its HVAC layers turned on."},
      {sel: "#rsample", skip: () => !vis($("rsample")), title: "Try the sample", body: "No drawing to hand? Try the sample consultant drawing. It is made up.", action: {label: "Open the sample drawing", run: () => $("rsample").click()}},
      {sel: "#rcmp", hl: el => el.closest(".sec"), title: "Side by side", body: "Totals for both layouts: cooling, air, AHUs and diffusers. <b>Write the review</b> (AI) explains the differences."},
      {sel: "#rstage", title: "Both on one plan", body: "Plenum's layout and the consultant's, on the same plan."},
      {sel: "#rrows", hl: el => el.closest(".sec"), title: "Where they differ", body: "Room by room, the places where Plenum and the consultant differ most."},
      {sel: "#rstrip", skip: () => !vis($("rstrip")), title: "Architecture only", body: "Download the drawing with the mechanical layers removed, for a clean blind test."},
      {title: "Done", body: "Next: <b>5. AI, report and settings</b>."}]},

    {id: "ai", title: "5. AI, report and settings", sub: "Set up AI, read the report, change the defaults", steps: [
      {view: "settings", title: "Settings", body: "Plenum works without AI. Set AI up once to read scans, write the report in full sentences, review layouts and use Ask Plenum."},
      {sel: card("#mode"), title: "AI", body: "Choose <b>built-in AI</b> with an access code from the owner, or <b>your own key</b> from any provider; Plenum finds the provider from the key. Type it yourself: it is kept encrypted on this computer, locked with your PIN."},
      {sel: card("#pinst"), title: "PIN and lock", body: "Your PIN unlocks the saved key or code. Plenum locks itself after the idle time you choose."},
      {sel: card("#crewspeed"), title: "Agents", body: "How fast the crew draws (or off), <b>Auto start</b>, and how scans are read."},
      {sel: card("#rules"), title: "Design rules", body: "The numbers Plenum designs with: room temperature, lighting, people, air per TR, diffuser spacing and more. Check them with your MEP engineer."},
      {view: "report", sel: "#pwrite", title: "Report", body: "The Report agent writes a report from Plenum's rules, without AI. <b>Write with AI</b> gives the same facts in full sentences. Print it or save it."},
      {view: "design", sel: "#askf", hl: el => el.closest(".sec"), title: "Ask Plenum", body: "With AI set up, change the layout in your own words. Plenum shows what it changed."},
      {title: "That is all", body: "Open the tours again any time from <b>Guided tours</b> in the top bar."}]}
  ];

  let cur = null, idx = 0, poll = null, base = null;
  const ov = document.createElement("div");
  ov.className = "tour hide";
  ov.innerHTML = `<div class="tspot"></div><div class="tcard" role="dialog" aria-live="polite" aria-labelledby="tct">
    <div class="tchead"><span id="tcs"></span><button class="iconbtn" id="tcx" aria-label="Leave the tour" title="Leave the tour (Esc)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <h3 id="tct"></h3><div id="tcb"></div><div id="tctry"></div>
    <div class="tcbtns"><button class="btn" id="tcback">Back</button><button class="btn hide" id="tcact"></button><button class="btn pri" id="tcnext">Next</button></div></div>`;
  document.body.append(ov);
  const spot = ov.querySelector(".tspot"), cardEl = ov.querySelector(".tcard");
  $("tcx").onclick = end; $("tcback").onclick = () => show(idx - 1, -1); $("tcnext").onclick = () => show(idx + 1, 1);

  function target(st) {
    if (!st.sel) return null;
    let el = typeof st.sel === "function" ? st.sel() : q(st.sel);
    if (el && st.hl) el = st.hl(el) || el;
    return vis(el) ? el : null;
  }
  function place(st) {
    const el = target(st), W = innerWidth, H = innerHeight, cw = Math.min(360, W - 24);
    cardEl.style.width = cw + "px";
    if (!el) {
      spot.style.cssText = `left:${W / 2}px;top:${H / 2}px;width:0;height:0`;
      cardEl.style.left = (W - cw) / 2 + "px"; cardEl.style.top = Math.max(16, (H - cardEl.offsetHeight) / 2) + "px";
      return;
    }
    let r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > H) { el.scrollIntoView({block: "nearest"}); r = el.getBoundingClientRect(); }
    const p = st.pad ?? 4, x0 = Math.max(4, r.left - p), y0 = Math.max(4, r.top - p), x1 = Math.min(W - 4, r.right + p), y1 = Math.min(H - 4, r.bottom + p);
    spot.style.cssText = `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px`;
    const ch = cardEl.offsetHeight, g = 14;
    let left, top;
    if (W - x1 >= cw + g * 2) { left = x1 + g; top = y0; }
    else if (x0 >= cw + g * 2) { left = x0 - cw - g; top = y0; }
    else if (H - y1 >= ch + g * 2) { left = x0; top = y1 + g; }
    else if (y0 >= ch + g * 2) { left = x0; top = y0 - ch - g; }
    else { left = (x0 + x1 - cw) / 2; top = (y0 + y1 - ch) / 2; }
    cardEl.style.left = Math.max(12, Math.min(W - cw - 12, left)) + "px";
    cardEl.style.top = Math.max(12, Math.min(H - ch - 12, top)) + "px";
  }
  function show(i, dir = 1) {
    if (!cur) return;
    clearInterval(poll); poll = null;
    while (i >= 0 && i < cur.steps.length && cur.steps[i].skip && cur.steps[i].skip()) i += dir < 0 ? -1 : 1;
    if (i < 0) i = 0;
    if (i >= cur.steps.length) { end(); return; }
    idx = i;
    const st = cur.steps[i];
    if (st.view && document.documentElement.dataset.view !== st.view) go(st.view);
    $("tcs").textContent = `${cur.title.replace(/^\d+\.\s*/, "")} · ${i + 1} of ${cur.steps.length}`;
    $("tct").textContent = st.title;
    $("tcb").innerHTML = st.body;
    $("tctry").innerHTML = st.tryit ? `<p class="ttry"><span class="tag">Try it</span> ${st.tryit}</p>` : "";
    $("tcback").disabled = i === 0;
    $("tcnext").textContent = i === cur.steps.length - 1 ? "Finish" : "Next";
    const a = $("tcact");
    if (st.action) { a.classList.remove("hide"); a.textContent = st.action.label; a.onclick = () => { try { st.action.run(); } catch (e) {} setTimeout(() => place(st), 200); }; }
    else a.classList.add("hide");
    setTimeout(() => {
      place(st);
      if (st.wait) {
        base = st.base ? st.base() : null;
        const check = () => {
          let ok = false; try { ok = st.wait(base); } catch (e) {}
          if (ok) { clearInterval(poll); poll = null; $("tctry").innerHTML = `<p class="ttry ok"><span class="tag ok">Done</span> Press Next.</p>`; a.classList.add("hide"); place(st); $("tcnext").focus({preventScroll: true}); }
          else place(st);
        };
        poll = setInterval(check, 400);
      } else $("tcnext").focus({preventScroll: true});
    }, 140);
  }
  function start(id) {
    const t = TOURS.find(x => x.id === id);
    if (!t) return;
    closePicker(); hideHint();
    cur = t; ov.classList.remove("hide");
    try { localStorage.setItem("plenum.tourSeen", "1"); } catch (e) {}
    show(0);
  }
  function end() {
    clearInterval(poll); poll = null; cur = null;
    ov.classList.add("hide");
  }
  addEventListener("resize", () => { if (cur) place(cur.steps[idx]); });
  document.addEventListener("keydown", e => {
    if (!cur) { if (e.key === "Escape" && !$("tourpick").classList.contains("hide")) closePicker(); return; }
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "");
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(); }
    else if (e.key === "ArrowRight" && !typing) show(idx + 1, 1);
    else if (e.key === "ArrowLeft" && !typing) show(idx - 1, -1);
  }, true);

  // the list of tours
  function openPicker() {
    $("tourlist").innerHTML = TOURS.map(t => `<button class="touritem" data-tour="${t.id}"><b>${t.title}</b><span>${t.sub} · ${t.steps.length} steps</span></button>`).join("");
    $("tourlist").querySelectorAll("[data-tour]").forEach(b => b.onclick = () => start(b.dataset.tour));
    $("tourpick").classList.remove("hide");
    $("tourlist").querySelector("button").focus();
  }
  function closePicker() { $("tourpick").classList.add("hide"); }
  $("tourbtn").onclick = openPicker;
  $("tourpickx").onclick = closePicker;
  $("tourpick").onclick = e => { if (e.target === $("tourpick")) closePicker(); };
  $("emptytour").onclick = () => start("screen");

  // first visit: offer the tour once, when nothing else is in the way
  const hideHint = () => $("tourhint").classList.add("hide");
  $("tourhintgo").onclick = () => start("screen");
  $("tourhintno").onclick = () => { hideHint(); try { localStorage.setItem("plenum.tourSeen", "1"); } catch (e) {} };
  let seen = "1";
  try { seen = localStorage.getItem("plenum.tourSeen"); } catch (e) {}
  if (!seen) {
    const t = setInterval(() => {
      const lock = $("lock");
      if (lock && !lock.classList.contains("hide")) return;
      clearInterval(t);
      setTimeout(() => { if (!cur) $("tourhint").classList.remove("hide"); }, 800);
    }, 500);
  }
  return {start, openPicker};
}
