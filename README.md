# Plenum

Open a floor plan and get the HVAC layout: cooling loads, AHUs, ducts with sizes, and diffusers. Check a consultant's HVAC drawing room by room. Write the design note for your team or your client.

**Plenum is a desktop tool**: it is laid out for laptop and desktop screens, with the plan in the middle, controls on the left and the numbers on the right. **It runs in your browser.** The layout engine is Python that runs on your device, so your drawing stays with you. AI is used only when you ask for an AI feature.

## What it does

| Screen | What you do | What you get |
|---|---|---|
| **Design** | Open a DXF, a PDF, or a photo or scan of a plan | Rooms, cooling per room, AHUs in the AHU rooms, the duct tree with sizes, diffusers. Save the HVAC as a DXF that overlays your drawing. |
| **Review** | Open the consultant's DXF (architecture and HVAC in one file) | Plenum designs the same floor from the architecture alone and lists, room by room, where the consultant's diffusers differ. Download the architecture without the mechanical layers. |
| **Report** | Choose design team or client | A design basis note or a one-page client summary, written from Plenum's numbers. Print it or save it as a PDF. |
| **Ask Plenum** | Type "Room R12 is the AHU room" or "Use chilled beams in meeting rooms" | The layout changes and is worked out again. |

Supported systems: overhead ducts, open ceiling, underfloor air, slab radiant, chilled beams, column units, and a mix by zone.

## Guided tours

New here? Press **Guided tours** in the top bar. Each tour points at the real controls on the screen; steps marked *Try it* wait for you to do the action. Leave any time with Esc. First-time visitors are offered tour 1 once.

1. **Get to know Plenum**: where everything is, in about 2 minutes
2. **Your first layout**: open the sample floor, press Start, watch the crew, select a room, save the files
3. **PDFs, scans and photos**: plans that are not DXF
4. **Review a consultant drawing**: compare Plenum with an engineer's layout
5. **AI, report and settings**: set up AI, read the report, change the defaults

When a control changes, its tour step in `js/tour.js` is updated in the same change.

## The crew: agents you can watch

When a floor plan opens, Plenum first shows the file as it is (the preview). Then a crew of agents shows the work on the plan:

| Agent | What it does | Needs AI |
|---|---|---|
| Reader | Traces the walls and makes the DXF | No (AI only if you read a scan with AI) |
| Room list | Adds each room to the schedule as the reader finds it, then fills in its numbers | No |
| Drafters | At least 4, plus 1 for each 3,000 sq ft. Each draws the AHUs, ducts and diffusers in its part of the floor. At most 12 cursors are shown | No |
| Legend | Adds each symbol to the legend the first time it is drawn | No |
| Reviewer | Visits every room that needs checking | No |
| Report | Writes a plain report from the rules, in the Report tab | No |

The engine does the real work first, in a few seconds. The crew then replays that real result at a speed you can watch: about 30 seconds at 1×, with 0.5×, 2× and 4×, pause, and Skip. Set the default, or turn the crew off, in Settings, Agents.

Scans and photos are read with AI, or with the basic tracer (a switch). The basic tracer finds straight dark walls without AI. It does not read room names, so you set the floor width yourself.

## The sheet: drawn like an MEP drawing

The layout is drawn the way an HVAC consultant draws a sheet, on the plan and in the DXF you save:

- one layer per system, with set colours: `M-HVAC-SUPPLY-DUCT` (blue), `M-HVAC-VAV` (red), dampers, flex, insulation, equipment, text and legend
- double-line ducts with thermal insulation hatch, and acoustic lining on the first part of each main out of the AHU
- two-line tags, `1400 CFM` over `450X300`, with a leader and arrow
- a VAV box where a branch leaves a main, a volume control damper where a runout leaves a branch, a fire damper where a main leaves the AHU room, and a flexible duct with a butterfly damper into each diffuser
- an **HVAC legends** table (No., description, symbol) with only the symbols this layout uses. The Legend agent adds each row the first time a drafter draws its symbol.

The same drawing code drives the AutoCAD LT plugin, so the web app, the DXF and AutoCAD LT match.

## Working with the panels

- The **room schedule** sits in the left panel, under the drawing, so you can watch it fill while the crew works on the right.
- Drag the edge of either side panel to make it wider or narrower, at any time, also while the crew is drawing. Double-click an edge to reset it. The widths are remembered.
- After you open a plan, Plenum shows it and waits for **Start**, so you can set the units, systems and wall layers first. Turn on **Auto start** (left panel, the Start card, or Settings) to start as soon as a plan opens.

## AI: built-in or your own key

Settings has a switch:

- **Built-in AI**: uses Plenum-server (a small Cloudflare Worker that holds the key). Only people with an access code can use it, and each code has a daily limit.
- **My key**: paste a key from Anthropic, OpenAI, Google, OpenRouter, Groq, xAI, DeepSeek or Mistral. Plenum finds the provider from the key and lists its models, with a recommended one marked. Calls go straight from your browser to that provider.

Your key and access code are kept **encrypted in this browser with your 6-digit PIN** (PBKDF2-SHA-256, 600,000 rounds, AES-256-GCM). The PIN is asked for when Plenum opens, Plenum locks again after a quiet spell, and wrong PINs cause growing waits. A PIN stops someone who picks up your device; it cannot stop someone who copies the browser's storage and has time to try every PIN offline, so use a key with a spending limit.

## What leaves your device

| Action | What is sent |
|---|---|
| Designing a floor, reading a DXF or a vector PDF | Nothing |
| An AI feature with the built-in AI | The numbers (or the plan image) that feature needs, to Plenum-server and then to Anthropic. Nothing is stored. |
| An AI feature with your key | The same, straight to your provider |

## Publish it on GitHub Pages

1. Put these files in a GitHub repository called `Plenum`.
2. Settings → Pages → Source: **Deploy from a branch** → `main` / `(root)` → Save.
3. The site appears at `https://<your-user>.github.io/Plenum/`.
4. For the built-in AI, set up Plenum-server (separate private repository) and put its address in `config.js`:

```js
window.PLENUM_CONFIG = {
  serverUrl: "https://plenum-server.<your-subdomain>.workers.dev",
  repoUrl: "https://github.com/<your-user>/Plenum"
};
```

Leave `serverUrl` empty to offer **My key** only. Never put an API key in `config.js`.

## Updating the engine

The engine lives in the `plenum` repository (`core/`, `cad/`, `data/`). After changing it, rebuild the bundle:

```
python tools/build_engine.py ../plenum
```

## Limits

Plenum gives a concept-stage layout from rules of thumb in `data/design_basis.json`. Values marked "to verify" are placeholders. An MEP engineer must check loads, equipment, duct sizes and static pressure before anything is built.

## Credits

The engine runs on [Pyodide](https://pyodide.org) (MPL-2.0). PDFs are read with [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0, licence in `vendor/pdfjs`).
