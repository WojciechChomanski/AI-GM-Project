"""Kriegsmesser and Sabre are their own weapons, and the weapons, armor and gear compendiums are sorted into
folders when the packs are built (scripts/build_foundry_packs.py fold_*)."""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_foundry_packs as B  # noqa: E402

SYS = os.path.join(ROOT, "foundry", "system", "breath-and-the-veil")
ICON = "systems/breath-and-the-veil/assets/icons/items/weapons/"


def built_all(tmp_path):
    """Every document per pack, folders included."""
    counts = B.build(str(tmp_path))
    docs = {pack: [json.loads(p.read_text(encoding="utf-8")) for p in sorted((tmp_path / pack).iterdir())]
            for pack in counts}
    return counts, docs


def split(docs):
    return ([d for d in docs if not B.is_folder(d)], {d["_id"]: d for d in docs if B.is_folder(d)})


def folder_path(doc, folders):
    names, fid, seen = [], doc.get("folder"), set()
    while fid:
        assert fid in folders, f"{doc['name']}: folder {fid} does not exist"
        assert fid not in seen, "folder loop"
        seen.add(fid)
        names.append(folders[fid]["name"])
        fid = folders[fid]["folder"]
    return list(reversed(names))


def paths(docs):
    items, folders = split(docs)
    return {d["system"]["source_id"]: folder_path(d, folders) for d in items}, folders


def test_kriegsmesser_and_sabre_are_their_own_weapons(tmp_path):
    rules = B.load("weapons.json")
    messer, longsword, szabla = rules["messer"], rules["longsword"], rules["szabla"]
    k = rules["kriegsmesser"]
    assert k["name"] == "Kriegsmesser" and k["type"] == "2H_sword"
    # messer's cutting profile
    for f in ("damage_type", "damage_types", "features", "armor_piercing", "durability", "fear_trigger",
              "fear_intensity", "size_class"):
        assert k[f] == messer[f], f
    # longsword's damage band and stamina
    assert k["base_damage"] == longsword["base_damage"] == messer["base_damage"]
    assert k["stamina_cost"] == longsword["stamina_cost"]
    assert 1.8 <= k["weight"] <= 2.2 and "min_STR" not in k
    s = rules["sabre"]
    assert s["name"] == "Sabre"
    assert {f: v for f, v in s.items() if f not in ("name", "notes")} == \
        {f: v for f, v in szabla.items() if f not in ("name", "notes")}

    _, docs = built_all(tmp_path)
    items, _ = split(docs["weapons"])
    by_id = {d["system"]["source_id"]: d for d in items}
    for key, label in (("kriegsmesser", "Kriegsmesser"), ("sabre", "Sabre")):
        d = by_id[key]
        assert d["name"] == label
        assert d["img"] == ICON + key + ".webp"
        assert os.path.isfile(os.path.join(SYS, "assets", "icons", "items", "weapons", key + ".webp"))
        assert os.path.isfile(os.path.join(SYS, "assets", "items-full", "weapons", key + ".webp"))
    assert by_id["kriegsmesser"]["system"]["weapon_type"] == "2H_sword"
    assert by_id["sabre"]["system"]["weapon_type"] == "1H_sword"
    csb = json.load(open(os.path.join(ROOT, "foundry", "csb", "weapons_items.json"), encoding="utf-8"))
    assert {"kriegsmesser", "sabre"} <= {i["system"]["props"]["weapon_id"] for i in csb}


def test_every_weapon_armor_and_gear_item_is_in_a_folder(tmp_path):
    _, docs = built_all(tmp_path)
    for pack in ("weapons", "armor", "gear"):
        items, folders = split(docs[pack])
        assert items and folders, pack
        for d in items:
            assert d["folder"] in folders, (pack, d["name"])
            folder_path(d, folders)
        for f in folders.values():
            assert f["_key"] == f"!folders!{f['_id']}" and f["type"] == "Item"
            assert f["folder"] is None or f["folder"] in folders
    ids = [d["_id"] for ds in docs.values() for d in ds]
    assert len(ids) == len(set(ids)), "folder ids collide with other documents"


def test_folder_ids_are_stable_between_builds(tmp_path):
    a = {d["_id"] for ds in built_all(tmp_path / "a")[1].values() for d in ds if B.is_folder(d)}
    b = {d["_id"] for ds in built_all(tmp_path / "b")[1].values() for d in ds if B.is_folder(d)}
    assert a and a == b


def test_weapons_folders_by_type_then_race(tmp_path):
    _, docs = built_all(tmp_path)
    p, folders = paths(docs["weapons"])
    assert p["messer"] == ["One-Handed"] and p["sabre"] == ["One-Handed"] and p["shortsword"] == ["One-Handed"]
    assert p["dagger"] == ["One-Handed"] and p["battle_axe"] == ["One-Handed"] and p["mace"] == ["One-Handed"]
    assert p["kriegsmesser"] == ["Two-Handed"] and p["longsword"] == ["Two-Handed"]
    assert p["greatsword"] == ["Two-Handed"] and p["quarterstaff"] == ["Two-Handed"]
    assert p["poleaxe"] == ["Polearms"] and p["spear"] == ["Polearms"]
    assert p["longbow"] == ["Ranged"] and p["javelin"] == ["Thrown"] and p["arquebus"] == ["Firearms"]
    assert p["ogre_mace"] == ["One-Handed", "Ogre"] and p["ogre_claymore"] == ["Two-Handed", "Ogre"]
    assert p["repeater_arbalest"] == ["Ranged", "Dwarf"] and p["rifled_gun"] == ["Firearms", "Dwarf"]
    assert p["hand_cannon"] == ["Firearms", "Ogre"]
    assert p["improvised_club"] == ["Other"] and p["ogre_branch"] == ["Other", "Ogre"]
    assert {f["name"] for f in folders.values() if f["folder"] is None} == \
        {"One-Handed", "Two-Handed", "Polearms", "Ranged", "Thrown", "Firearms", "Other"}


def test_armor_folders_by_race_then_tier(tmp_path):
    _, docs = built_all(tmp_path)
    p, folders = paths(docs["armor"])
    assert p["Heavy_Medium.standard"] == ["Human", "Heavy Medium"]
    assert p["Unarmored.standard"] == ["Human", "Unarmored"]
    assert p["Heavy_Heavy.dwarven"] == ["Dwarf", "Heavy Heavy"]
    assert p["Light_Light.elven"] == ["Elf", "Light Light"]
    assert p["Ogre_Scrap.standard"] == ["Ogre", "Ogre Scrap"]
    assert {f["name"] for f in folders.values() if f["folder"] is None} == {"Human", "Dwarf", "Elf", "Ogre"}


def test_gear_folders_shields_by_type_and_other_gear(tmp_path):
    _, docs = built_all(tmp_path)
    p, folders = paths(docs["gear"])
    for key, name in (("buckler", "Buckler"), ("heater", "Heater Shield"), ("pavise", "Pavise")):
        assert p[key] == ["Shields", name]
    for key in ("belt_pouch", "satchel", "travellers_backpack", "large_pack"):
        assert p[key] == ["Gear"]
    assert {f["name"] for f in folders.values() if f["folder"] is None} == {"Shields", "Gear"}


def test_other_packs_have_no_folders(tmp_path):
    _, docs = built_all(tmp_path)
    for pack, ds in docs.items():
        if pack not in ("weapons", "armor", "gear"):
            assert not any(B.is_folder(d) for d in ds), pack
