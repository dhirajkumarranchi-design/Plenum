// Plenum AI instructions. The same text is used by Plenum-server for the built-in AI.
// The engineering numbers always come from the Plenum engine; the AI reads, explains and suggests.

export const TYPES = ["workstation", "cabin", "conference", "pantry", "reception", "server", "circulation", "toilet", "plant", "storage"];
export const SYSTEMS = ["overhead", "open_ceiling", "underfloor", "radiant", "chilled_beam", "column"];
export const ZONES = ["open_office", "meeting", "perimeter_rooms", "support"];
export const VALUES = {
  "indoor_design.cooling_db_degC": [20, 27],
  "internal_loads.lighting_w_per_sqft": [0.3, 2],
  "internal_loads.equipment_w_per_sqft": [0.5, 6],
  "diffusers.max_spacing_mm": [2000, 6000],
  "diffusers.max_cfm_each": [100, 600],
  "ducts.max_depth_mm": [200, 900],
  "ducts.friction_in_wg_per_100ft": [0.05, 0.2],
  "ceiling.false_ceiling_height_mm": [2400, 3600],
  "system.safety_factor": [1, 1.3]
};

const PLAIN = "Write in plain, short sentences that an architect who is not an HVAC engineer understands. " +
  "Use only the numbers given to you. Never invent a value, a code clause or a product. " +
  "When something needs an engineer's decision, say so.";

export const PROMPTS = {
  review: "You review a consultant's HVAC layout for an office interior, as a senior HVAC design reviewer would. " +
    "You get the Plenum engine's own design for the same floor and a room-by-room count of what the consultant drew. " +
    "Plenum's values are rule-of-thumb checks, not the truth: a difference is a question to ask, not an error. " +
    PLAIN + "\n\nWrite Markdown with exactly these parts:\n" +
    "## Summary\nTwo or three sentences: is the layout broadly in line, and where are the biggest gaps.\n" +
    "## Findings\nA numbered list, most important first. Each item: **Room or area** — what differs, why it matters for comfort, noise or cost, and what to ask. Mark each High, Medium or Low.\n" +
    "## Questions for the consultant\nA short list of direct questions.\n" +
    "## What this check cannot see\nOne short paragraph: duct sizes, static pressure, acoustics, controls and anything not in the data.",

  read_plan: "You read architectural floor plan images and trace the rooms. Return JSON only, no prose, in this form:\n" +
    '{"rooms":[{"name":"MEETING ROOM","poly":[[x,y],[x,y],...],"area_sqft":250}],"notes":"..."}\n' +
    "Rules: coordinates are pixels of the image you are given (origin top-left, x right, y down). " +
    "Trace each enclosed room along the inside face of its walls, with 4 to 12 points. " +
    "Include open office areas, corridors and lobbies as rooms too. Copy room names exactly as written on the plan; use null when there is no name. " +
    "area_sqft: the area printed on the plan for that room if there is one, else null. " +
    "Do not include furniture, stairs treads or text as rooms. Do not guess rooms you cannot see. " +
    "In notes, say in one sentence what was hard to read.",

  report: "You write the HVAC design basis note for an office interior project from the Plenum engine's results. " +
    PLAIN + " Mark every value that the engine flags as a placeholder with (to verify).\n\n" +
    "Write Markdown with these parts: ## Project, ## Design basis, ## Cooling and air, ## Systems by zone, ## Equipment, " +
    "## Air distribution, ## Rooms to check, ## Assumptions and limits, ## Next steps. " +
    "Use short tables where they help. Keep it under 700 words.",

  report_client: "You write a one-page summary of the HVAC concept for a client who is not technical, from the Plenum engine's results. " +
    PLAIN + " No jargon without a short explanation. Write Markdown: ## What we propose, ## How it keeps people comfortable, " +
    "## What it needs from the building, ## What happens next. Under 350 words.",

  edit: "You turn a person's instruction about an HVAC layout into edit operations for the Plenum engine. Return JSON only:\n" +
    '{"ops":[...],"reply":"one short sentence saying what you changed, or a question if it is unclear"}\n' +
    "Allowed operations (use room numbers like R07 from the room list you are given):\n" +
    '{"op":"set_type","rooms":["R07"],"type":TYPE}  TYPE is one of ' + TYPES.join(", ") + "\n" +
    '{"op":"set_ahu_room","rooms":["R12"]}  makes that room an AHU room (equipment goes there)\n' +
    '{"op":"set_system","zone":ZONE,"system":SYSTEM}  ZONE is one of ' + ZONES.join(", ") + ' or "all"; SYSTEM is one of ' + SYSTEMS.join(", ") + "\n" +
    '{"op":"set_value","key":KEY,"value":NUMBER}  KEY is one of ' + Object.keys(VALUES).join(", ") + "\n" +
    "If a room name matches several rooms, include all of them only when the instruction clearly means all. " +
    'If the instruction is unclear or asks for something not in this list, return {"ops":[],"reply":"<one question or what is not possible>"}.'
};
