"""Bundle the Plenum engine (Python) and rule books into js/engine.js.

Run from the app folder:  python tools/build_engine.py ../plenum
(the argument is the engine repo: core/, cad/, data/)
"""
import json
import sys
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "../plenum").resolve()

py = {}
for f in sorted((SRC / "core").glob("*.py")):
    py["core/" + f.name] = f.read_text()
for n in ("dxf_lite.py", "rooms_lite.py", "dxf_write.py", "sheet_style.py", "pdf_plan.py", "review.py", "ai_rooms.py"):
    py["cad/" + n] = (SRC / "cad" / n).read_text()
data = {"basis": json.loads((SRC / "data/design_basis.json").read_text()),
        "rt": json.loads((SRC / "data/room_types.json").read_text()),
        "cat": json.loads((SRC / "data/catalog/generic_equipment.json").read_text())}

GLUE = r'''
import sys, json, re
sys.path[:0] = ["/plenum", "/plenum/cad"]
import dxf_lite, rooms_lite, dxf_write, sheet_style, pdf_plan, review, ai_rooms
from core import layout
_D = json.loads(DATA_JSON)
_S = {}
CORE = re.compile(r"wall|glaz|curt|door|col|grid|stair|strs|room|rmna|area", re.I)


def _bg(ents, walls, rooms):
    total = sum(len(e["pts"]) for e in ents if "pts" in e)
    show = (lambda l: True) if total <= 150000 else (lambda l: l in walls or l in rooms or bool(CORE.search(l)))
    bg = {}
    for e in ents:
        if "pts" in e and len(e["pts"]) >= 2 and show(e["layer"]):
            pts = e["pts"] + ([e["pts"][0]] if e.get("closed") else [])
            bg.setdefault(e["layer"], []).append([round(c, 1) for p in pts for c in p])
    return bg, total > 150000


def _loaded(ents, info, source):
    _S.update({"ents": ents, "info": info, "source": source, "spaces": None})
    walls = sorted({e["layer"] for e in ents if rooms_lite.WALL_LAYER.search(e["layer"])})
    rooms = sorted({e["layer"] for e in ents if rooms_lite.ROOM_LAYER.search(e["layer"]) and e.get("closed")})
    bg, slim = _bg(ents, set(walls), set(rooms))
    return {"info": info, "auto": {"walls": walls, "rooms": rooms}, "bg": bg, "slim": slim, "source": source}


def p_load_dxf(text):
    ents, info = dxf_lite.read_text(text)
    arch, mech, names = review.split_layers(ents)
    out = _loaded(arch, info, "dxf")
    out["mech_layers"] = names
    _S["dxf_text"] = text
    return json.dumps(out)


def p_load_pdf(js):
    data = json.loads(js)
    m = data.get("mask")
    if m:
        import base64
        m["cov"] = base64.b64decode(m["cov"])
        m["foot"] = base64.b64decode(m["foot"])
    ents, info, layers, arcs, texts, notes, s = pdf_plan.read(data)
    _S["pdf"] = (layers, arcs, texts, notes, s)
    return json.dumps(_loaded(ents, info, "pdf"))


def p_pdf_dxf(full):
    layers, arcs, texts, notes, s = _S["pdf"]
    return pdf_plan.write_dxf(layers, arcs, texts, notes, s, keep_detail=bool(full))


def p_load_ai(js):
    data = json.loads(js)
    spaces = ai_rooms.to_spaces(data)
    _S.update({"ents": [], "info": {"units_code": 1, "mm_per_unit": 25.4, "layers": {}, "entities": 0}, "source": "ai", "spaces": spaces})
    bg = {"AI-ROOMS": [[round(c / 25.4, 1) for p in sp["outline_mm"] + [sp["outline_mm"][0]] for c in p] for sp in spaces]}
    return json.dumps({"info": _S["info"], "auto": {"walls": [], "rooms": []}, "bg": bg, "slim": False, "source": "ai", "rooms": len(spaces)})


def _design(ents, info, o, spaces=None):
    if o.get("units", "auto") != "auto":
        info = dict(info)
        info["mm_per_unit"] = {"mm": 1.0, "cm": 10.0, "m": 1000.0, "in": 25.4, "ft": 304.8}[o["units"]]
    rep = {"method": "rooms read by AI from the image", "notes": [], "area_check": ""}
    if spaces is None:
        rooms, rep = rooms_lite.find_rooms(ents, info, wall_layers=o.get("walls") or [], room_layers=o.get("rooms") or [],
                                           door_gap_mm=o.get("gap", 1200), max_cells=900000)
        spaces = rooms_lite.to_spaces(rooms, info)
    else:
        spaces = json.loads(json.dumps(spaces))
    for s in spaces:
        t = (o.get("types") or {}).get(s["number"])
        if t:
            s["room_type_override"] = t
    basis = json.loads(json.dumps(_D["basis"]))
    for path, v in (o.get("basis") or {}).items():
        d = basis
        keys = path.split(".")
        for k in keys[:-1]:
            d = d.setdefault(k, {})
        d[keys[-1]] = v
    cols = rooms_lite.find_columns(ents, info) if ents else []
    total = sum(s.get("area_sqft", 0) for s in spaces) if spaces else 0
    if spaces and (total > 1500000 or max(s.get("area_sqft", 0) for s in spaces) > 400000):
        # the units are wrong: do not try to lay out a floor this big, say so instead
        rep = dict(rep or {})
        rep["notes"] = ["The floor comes out at %s sq ft, too large for one floor. The units look wrong: choose them above." % format(int(total), ",")]
        return spaces, None, rep, info
    res = layout.run(spaces, cols, basis, _D["rt"], _D["cat"], {"basis": {"systems": {"zone_systems": o.get("zones") or {}}}}) if spaces else None
    return spaces, res, rep, info


def p_design(opt):
    o = json.loads(opt)
    spaces, res, rep, info = _design(_S["ents"], _S["info"], o, _S.get("spaces"))
    _S["last"] = (res, spaces, info)
    rj = json.dumps(res, indent=1, sort_keys=True) if res else ""
    sty = sheet_style.for_canvas(res, spaces) if res else None
    return json.dumps({"rep": rep, "spaces": spaces, "mmpu": info["mm_per_unit"], "rj": rj, "sty": sty})


def p_hvac_dxf():
    res, spaces, info = _S["last"]
    return sheet_style.write_dxf(res, spaces, info["mm_per_unit"]) if res else ""


def p_review(text, opt):
    """Consultant drawing: design from its architecture, compare with its mechanical layers."""
    o = json.loads(opt)
    ents, info = dxf_lite.read_text(text)
    arch, mech, names = review.split_layers(ents)
    if not names:
        return json.dumps({"error": "no_mech"})
    o2 = dict(o)
    o2["walls"], o2["rooms"] = [], []
    spaces, res, rep, info2 = _design(arch, info, o2)
    if not res:
        return json.dumps({"error": "no_rooms", "mech_layers": names})
    cmp_ = review.compare(mech, info2["mm_per_unit"], res, spaces)
    k = info2["mm_per_unit"] / 304.8
    mbg = [[round(c * k, 2) for p in (e["pts"] + ([e["pts"][0]] if e.get("closed") else [])) for c in p]
           for e in mech if "pts" in e and len(e["pts"]) >= 2][:60000]
    abg = [[round(c * k, 2) for p in (e["pts"] + ([e["pts"][0]] if e.get("closed") else [])) for c in p]
           for e in arch if "pts" in e and len(e["pts"]) >= 2 and rooms_lite.WALL_LAYER.search(e["layer"])][:60000]
    _S["review_text"], _S["review_mech"] = text, names
    return json.dumps({"mech_layers": names, "compare": cmp_, "res": res, "spaces": spaces, "rep": rep,
                       "mech_bg": mbg, "arch_bg": abg})


def p_strip():
    return review.strip_dxf(_S["review_text"], _S["review_mech"])
'''

out = ("// Generated by tools/build_engine.py. Do not edit by hand.\n"
       "export const PY = " + json.dumps(py) + ";\n"
       "export const DATA = " + json.dumps(data, separators=(",", ":")) + ";\n"
       "export const GLUE = " + json.dumps(GLUE) + ";\n")
(APP / "js/engine.js").write_text(out)
print("js/engine.js", len(out) // 1024, "KB")
