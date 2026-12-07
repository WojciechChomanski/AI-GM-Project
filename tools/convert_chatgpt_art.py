"""Convert the ChatGPT art under systems/breath-and-the-veil/assets/ to webp inside the Foundry system.

Reads the mapping in tools/chatgpt_art_map.py, writes
  foundry/system/breath-and-the-veil/assets/icons/items/{weapons,armor,shields}/<id>.webp   (512px square, q85)
  foundry/system/breath-and-the-veil/assets/items-full/{weapons,armor,shields}/<id>.webp    (long side 1024, q82)
  foundry/system/breath-and-the-veil/assets/portraits/art/<name>.webp                        (long side 1024, q85)
and docs/ART_ICON_MAP.csv. The originals in systems/ are never touched. Needs Pillow.
Run from the repo root:  python tools/convert_chatgpt_art.py
"""
import csv
import glob
import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import chatgpt_art_map as M  # noqa: E402

ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "systems", "breath-and-the-veil", "assets")
DST = os.path.join(ROOT, "foundry", "system", "breath-and-the-veil", "assets")


def find(kind, folder, stem, suffix):
    """kind: weapons|armor|shields ; folder: icons|full"""
    hits = glob.glob(os.path.join(SRC, kind, folder, f"{stem}{suffix}.*"))
    if len(hits) != 1:
        raise SystemExit(f"cannot resolve {kind}/{folder}/{stem}{suffix}: {hits}")
    return hits[0]


def armor_file(aid):
    tier, variant = aid.split(".")
    return f"{tier.lower()}-{variant}"


def convert(src, dst, size=None, long_side=None, q=85):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im = Image.open(src).convert("RGB")
    if size:
        w, h = im.size
        s = min(w, h)  # icons are square; centre-crop defensively
        im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((size, size), Image.LANCZOS)
    elif long_side and max(im.size) > long_side:
        k = long_side / max(im.size)
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    im.save(dst, "WEBP", quality=q, method=6)
    return os.path.relpath(src, ROOT).replace("\\", "/"), os.path.relpath(dst, ROOT).replace("\\", "/")


def main():
    weapons = json.load(open(os.path.join(ROOT, "rules", "weapons.json"), encoding="utf-8-sig"))
    armors = json.load(open(os.path.join(ROOT, "rules", "armors.json"), encoding="utf-8-sig"))
    shields_json = os.path.join(ROOT, "rules", "shields.json")
    shield_names = {}
    if os.path.exists(shields_json):
        shield_names = {k: v["name"] for k, v in json.load(open(shields_json, encoding="utf-8-sig"))["shields"].items()}
    rows, used = [], set()

    def do(kind, folder_name, table, full_table, names, key_to_file=lambda k: k, all_ids=None):
        ids = all_ids or list(names)
        for iid in ids:
            e = table.get(iid)
            full = full_table.get(iid)
            row = dict(kind=kind, item_id=iid, item_name=names.get(iid, iid), confidence="none", chosen_source="",
                       alternates="", full_picture="", icon_path="", note="")
            if e:
                stem, alts, conf, note = e
                src = find(kind, "icons", stem, "-icon")
                _, out = convert(src, os.path.join(DST, "icons", "items", folder_name, key_to_file(iid) + ".webp"), size=512)
                used.add(src)
                row.update(confidence=conf, chosen_source=os.path.relpath(src, ROOT).replace("\\", "/"), icon_path=out,
                           alternates="; ".join(os.path.basename(find(kind, "icons", a, "-icon")) for a in alts), note=note)
                for a in alts:
                    used.add(("alt", find(kind, "icons", a, "-icon")))
            if full:
                hits = glob.glob(os.path.join(SRC, kind, "full", f"{full}-forge-full.*")) + glob.glob(os.path.join(SRC, kind, "full", f"{full}-full.*"))
                hits = [h for h in hits if "-dup" not in h]
                if len(hits) != 1:
                    raise SystemExit(f"full not resolved {kind} {full}: {hits}")
                _, fout = convert(hits[0], os.path.join(DST, "items-full", folder_name, key_to_file(iid) + ".webp"), long_side=1024, q=82)
                used.add(hits[0])
                row["full_picture"] = fout
            rows.append(row)

    wnames = {k: v["name"] for k, v in weapons.items()}
    do("weapons", "weapons", M.W, M.FULL_W, wnames)
    for r in rows:
        if r["kind"] == "weapons" and r["confidence"] == "none" and r["item_id"] in M.W_FAMILY:
            r["confidence"] = "none (stand-in proposed)"
            r["note"] = "stand-in proposal: " + M.W_FAMILY[r["item_id"]] + "-icon (not shipped)"
    anames = {f"{t}.{v}": s["name"] for t, vs in armors.items() for v, s in vs.items()}
    do("armor", "armor", M.A, M.FULL_A, anames, key_to_file=armor_file)
    do("shields", "shields", M.S, M.FULL_S, shield_names or {"buckler": "Buckler", "targe": "Targe", "round_shield": "Round Shield",
                                                            "heater": "Heater Shield", "kite": "Kite Shield", "pavise": "Pavise"})

    portraits = []
    for p in sorted(glob.glob(os.path.join(SRC, "portraits", "*"))):
        stem = os.path.splitext(os.path.basename(p))[0]
        if stem in M.PORTRAITS_SKIP:
            portraits.append((stem, "skipped", M.PORTRAITS_SKIP[stem]))
            continue
        _, out = convert(p, os.path.join(DST, "portraits", "art", stem + ".webp"), long_side=1024, q=85)
        used.add(p)
        portraits.append((stem, "shipped", out))
    json.dump({"portraits": portraits}, open(os.path.join(ROOT, "review", "portraits.json"), "w"), indent=1)

    os.makedirs(os.path.join(ROOT, "docs"), exist_ok=True)
    with open(os.path.join(ROOT, "docs", "ART_ICON_MAP.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    primaries = {u for u in used if isinstance(u, str)}
    alts = {u[1] for u in used if isinstance(u, tuple)}
    json.dump({"primaries": sorted(primaries), "alts": sorted(alts - primaries)}, open(os.path.join(ROOT, "review", "used.json"), "w"), indent=1)
    from collections import Counter
    print(Counter((r["kind"], r["confidence"]) for r in rows))


if __name__ == "__main__":
    main()
