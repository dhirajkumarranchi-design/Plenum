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
