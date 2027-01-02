"""Foundry v14 system (foundry/system/breath-and-the-veil): pack sources build from the repo rules,
carry no hidden stats, and match the manifest. LevelDB compilation is tested by `npm test` in foundry/system."""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_foundry_packs as B  # noqa: E402

SYS = os.path.join(ROOT, "foundry", "system", "breath-and-the-veil")
HIDDEN = re.compile(r"^(faith|virtue|piety|holy_?fury\w*|corruption\w*|stress\w*|reputation\w*|suspicion\w*|church_favour|hunter_zeal|hunter_greed|political_cost|rule_ward|stain_ledger|virtue_ceiling|venial_stain\w*|grave_stain\w*|rule_kept\w*|stain_weight|open_grave\w*|rule_of_life)$", re.I)


def manifest():
    return json.load(open(os.path.join(SYS, "system.json"), encoding="utf-8"))


def built(tmp_path):
    counts = B.build(str(tmp_path))
    docs = {}
    for pack in counts:
        d = tmp_path / pack
        docs[pack] = [x for x in (json.loads(p.read_text(encoding="utf-8")) for p in sorted(d.iterdir()))
                      if not B.is_folder(x)]
    return counts, docs


def hidden_keys(node, where=""):
    if isinstance(node, dict):
        for k, v in node.items():
            if HIDDEN.match(str(k)):
                yield f"{where}.{k}"
            yield from hidden_keys(v, f"{where}.{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from hidden_keys(v, f"{where}[{i}]")


def test_build_produces_every_manifest_pack(tmp_path):
    counts, docs = built(tmp_path)
    assert sorted(counts) == sorted(p["name"] for p in manifest()["packs"])
    assert all(n > 0 for n in counts.values()), counts
    assert counts["weapons"] == len(B.CT.WEAPONS)
    longsword = next(d for d in docs["weapons"] if d["system"]["source_id"] == "longsword")
    assert longsword["system"]["two_hand_guard_set"] == "2H_sword"
    war_hammer = [d for d in docs["weapons"] if d["system"]["armor_piercing"]]
    assert war_hammer and not any(d["system"]["weapon_type"].endswith("sword") for d in war_hammer)


def test_documents_are_valid_foundry_items(tmp_path):
    _, docs = built(tmp_path)
    types = set(manifest()["documentTypes"]["Item"])
    pack_type = {p["name"]: p["type"] for p in manifest()["packs"]}
    ids = set()
    for pack, items in docs.items():
        for d in items:
            assert re.fullmatch(r"[A-Za-z0-9]{16}", d["_id"])
            assert d["_id"] not in ids
            ids.add(d["_id"])
            assert d["name"]
            if pack_type[pack] == "Scene":
                assert d["_key"] == f"!scenes!{d['_id']}"
                src = (d.get("background") or {}).get("src") or d.get("img")
                assert src and src.startswith("systems/breath-and-the-veil/assets/maps/")
            elif pack_type[pack] == "Actor":
                assert d["_key"] == f"!actors!{d['_id']}"
                assert d["type"] in set(manifest()["documentTypes"]["Actor"])
                for e in d["items"]:
                    assert re.fullmatch(r"[A-Za-z0-9]{16}", e["_id"]) and e["_id"] not in ids
                    ids.add(e["_id"])
                    assert e["_key"] == f"!actors.items!{d['_id']}.{e['_id']}"
                    assert e["type"] in types
            else:
                assert d["_key"] == f"!items!{d['_id']}"
                assert d["type"] in types


def test_ids_are_stable_between_builds(tmp_path):
    a = {d["_id"] for ds in built(tmp_path / "a")[1].values() for d in ds}
    b = {d["_id"] for ds in built(tmp_path / "b")[1].values() for d in ds}
    assert a == b


def test_no_hidden_stats_in_packs(tmp_path):
    _, docs = built(tmp_path)
    bad = [k for items in docs.values() for d in items for k in hidden_keys(d.get("system") or {}, d["name"])]
    bad += [k for d in docs["actors"] for e in d["items"] for k in hidden_keys(e.get("system") or {}, e["name"])]
    assert bad == []
    # the stripping is real: the source data does contain hidden stats
    assert "faith" in json.dumps(B.load("stats.json"))


def test_no_hidden_stats_in_data_models():
    src = open(os.path.join(SYS, "module", "data.mjs"), encoding="utf-8").read()
    code = "\n".join(l for l in src.splitlines() if not l.strip().startswith("//"))
    for word in ("faith", "virtue", "piety", "holy_fury", "corruption", "stress", "reputation"):
        assert word not in code.lower(), word


def test_manifest_is_v14_and_release_ready():
    m = manifest()
    assert m["compatibility"]["minimum"] == "14"
    assert m["manifest"].endswith("/releases/latest/download/system.json")
    assert m["download"].endswith("/breath-and-the-veil.zip")
    for f in m["esmodules"] + m["styles"] + [l["path"] for l in m["languages"]]:
        assert os.path.exists(os.path.join(SYS, f)), f


def test_skills_pack_comes_from_skills_rules(tmp_path):
    counts, docs = built(tmp_path)
    src = B.load("skills.json")["skills"]
    assert counts["skills"] == len(src)
    by_id = {d["system"]["source_id"]: d for d in docs["skills"]}
    assert set(by_id) == set(src)
    for sid, e in src.items():
        d = by_id[sid]
        assert d["name"] == e["name"] and d["system"]["source_file"] == "rules/skills.json"
        assert d["system"]["rules"]["stats"] == e["stats"]
        assert d["system"]["rules"]["trained_only"] == e["trained_only"]


def test_classes_pack_has_knight_and_no_paladin(tmp_path):
    _, docs = built(tmp_path)
    names = {d["name"].lower() for d in docs["classes"]}
    ids = {d["system"]["source_id"].lower() for d in docs["classes"]}
    assert not any("paladin" in n for n in names | ids)
    assert not any("cleric" in n for n in names | ids)
    assert any("knight" == i or i.endswith("knight") for i in ids)
    assert "integration" not in ids


def test_no_gm_only_stat_keys_in_packs(tmp_path):
    _, docs = built(tmp_path)
    gm = {k.lower() for k in B.load("stat_visibility.json").get("gm_only", [])}
    bad = []
    def walk(n, w):
        if isinstance(n, dict):
            for k, v in n.items():
                if str(k).lower() in gm:
                    bad.append(f"{w}.{k}")
                walk(v, f"{w}.{k}")
        elif isinstance(n, list):
            for v in n:
                walk(v, w)
    for items in docs.values():
        for d in items:
            walk(d.get("system") or {}, d["name"])
    assert bad == []

def test_version_and_pack_banners_exist():
    m = manifest()
    assert m["version"] == "0.5.9"
    assert m["download"].endswith("/releases/download/v0.5.9/breath-and-the-veil.zip")
    banners = os.path.join(SYS, "assets", "banners")
    for pack in m["packs"]:
        assert pack["banner"] == f"assets/banners/{pack['name']}.webp"
        path = os.path.join(SYS, pack["banner"])
        assert os.path.isfile(path) and os.path.getsize(path) > 0
    assert os.path.isfile(os.path.join(banners, "_fallback.webp"))


def test_build_skips_retired_paladin_even_if_a_stale_file_is_present(tmp_path, monkeypatch):
    """Root-cause guard: a leftover paladin.json in rules/classes must not re-enter the pack."""
    import shutil
    rules_classes = os.path.join(ROOT, "rules", "classes")
    stale = os.path.join(str(tmp_path), "paladin.json")
    with open(stale, "w", encoding="utf-8") as f:
        json.dump({"Paladin": {"label": "Paladin", "description": "retired", "lore": ""}}, f)
    # Point the builder at a copy of rules/classes that includes the stale file.
    dest = tmp_path / "classes"
    shutil.copytree(rules_classes, dest)
    shutil.copy(stale, dest / "paladin.json")
    monkeypatch.setattr(B, "RULES", str(tmp_path))
    # copy skills.json etc. needed? class_entries only uses RULES/classes. classes() only needs that.
    # But B.RULES is also used by load() for other packs if we call build(). Just call classes().
    docs = B.classes()
    ids = {d["system"]["source_id"].lower() for d in docs}
    names = {d["name"].lower() for d in docs}
    assert "paladin" not in ids | names
    assert any(i == "knight" or i.endswith("knight") for i in ids)


def test_actor_model_reserves_inventory_fields():
    src = open(os.path.join(SYS, "module", "data.mjs"), encoding="utf-8").read()
    for word in ("carried_weight", "carry_capacity", "backpack", "main_hand", "off_hand", "left_upper_arm", "back", "belt"):
        assert word in src, word
    assert os.path.isfile(os.path.join(ROOT, "foundry", "system", "docs", "ACTOR_MODEL.md"))

def test_shipped_portraits_class_icons_and_scene(tmp_path):
    """Workstream C art: portraits, class icons, map, and img fields the sheet will use."""
    assets = os.path.join(SYS, "assets")
    portraits = {
        "human-male", "human-female", "elf-male", "elf-female", "dwarf-male", "ogre-male",
    }
    for name in portraits:
        path = os.path.join(assets, "portraits", f"{name}.webp")
        assert os.path.isfile(path) and os.path.getsize(path) > 0, name
    assert not os.path.isfile(os.path.join(assets, "portraits", "dwarf-female.webp"))
    assert not os.path.isfile(os.path.join(assets, "portraits", "ogre-female.webp"))
    for name in ("human-female-sorceress", "elf-female-sorceress"):
        path = os.path.join(assets, "portraits", f"{name}.webp")
        assert os.path.isfile(path) and os.path.getsize(path) > 0, name

    _, docs = built(tmp_path)
    class_ids = {d["system"]["source_id"] for d in docs["classes"]}
    assert "Paladin" not in class_ids and "paladin" not in {i.lower() for i in class_ids}
    for d in docs["classes"]:
        sid = d["system"]["source_id"].lower()
        icon = os.path.join(assets, "icons", "classes", f"{sid}.webp")
        assert os.path.isfile(icon) and os.path.getsize(icon) > 0, sid
        assert d["img"].endswith(f"assets/icons/classes/{sid}.webp"), d["img"]

    for d in docs["genders"]:
        race, gender = d["system"]["race"].lower(), d["system"]["gender"].lower()
        expected = f"systems/breath-and-the-veil/assets/portraits/{race}-{gender}.webp"
        assert d["img"] == expected, (d["name"], d["img"])

    for d in docs["races"]:
        assert d["img"].endswith(f"assets/portraits/{d['system']['source_id'].lower()}-male.webp")

    scenes = docs["scenes"]
    assert len(scenes) == 1
    scene = scenes[0]
    assert scene["name"] == "Test Crossroads"
    assert scene["grid"]["size"] == 128
    assert scene["grid"]["distance"] == 1
    assert scene["grid"]["units"] == "m"
    assert scene["width"] == scene["height"] == 4096
    assert scene["background"]["src"].endswith("assets/maps/test-crossroads.webp")
    assert os.path.isfile(os.path.join(assets, "maps", "test-crossroads.webp"))
    assert os.path.isfile(os.path.join(assets, "maps", "test-crossroads-thumb.webp"))
    assert scene["walls"], "test scene should ship starting walls"

def test_class_items_carry_player_visible_career_and_honours(tmp_path):
    _, docs = built(tmp_path)
    by_id = {d["system"]["source_id"]: d for d in docs["classes"]}
    ck = by_id["Crusader_Knight"]
    rules = ck["system"]["rules"]
    assert "career" in rules and "order_path" in rules
    assert "paladin" in (rules["order_path"].get("honours") or {})
    blob = json.dumps(rules)

    def walk(n):
        if isinstance(n, dict):
            for k, v in n.items():
                assert not B.HIDDEN_KEY.match(str(k)), k
                assert k not in ("hidden", "hidden_start"), k
                walk(v)
        elif isinstance(n, list):
            for v in n:
                walk(v)
    walk(rules)

    knight = by_id["Knight"]
    evos = (knight["system"]["rules"].get("career") or {}).get("evolutions") or []
    assert evos and any(e.get("placeholder") for e in evos)


def test_class_locks_are_normalised_onto_the_item(tmp_path):
    _, docs = built(tmp_path)
    by_id = {d["system"]["source_id"]: d for d in docs["classes"]}
    assert by_id["Crusader_Knight"]["system"]["allowed_races"] == ["Human"]
    assert by_id["Crusader_Knight"]["system"]["allowed_genders"] == ["Male"]
    assert by_id["Stonewarden"]["system"]["allowed_races"] == ["Dwarf"]
    assert by_id["Veil_Sorceress"]["system"]["allowed_genders"] == ["Female"]
    assert "Paladin" not in by_id


def test_build_skips_on_hold_cleric(tmp_path):
    docs = B.classes()
    ids = {d["system"]["source_id"].lower() for d in docs}
    names = {d["name"].lower() for d in docs}
    assert "cleric" not in ids | names
    # The rules file is still in the repo; the pack builder is what hides it.
    assert os.path.isfile(os.path.join(ROOT, "rules", "classes", "cleric.json"))


def test_actor_model_has_the_thirteen_official_zones():
    src = open(os.path.join(SYS, "module", "data.mjs"), encoding="utf-8").read()
    char = open(os.path.join(SYS, "module", "character.mjs"), encoding="utf-8").read()
    for zone in ("head", "throat", "chest", "stomach", "groin",
                 "left_upper_arm", "right_upper_arm", "left_lower_arm", "right_lower_arm",
                 "left_upper_leg", "right_upper_leg", "left_lower_leg", "right_lower_leg"):
        assert zone in src and zone in char, zone
    assert "scaledZones" in char and "pyRound" in char


def test_gear_pack_includes_shield_catalogue(tmp_path):
    _, docs = built(tmp_path)
    by_id = {d["system"]["source_id"]: d for d in docs["gear"]}
    keys = ["buckler", "targe", "round_shield", "heater", "kite", "pavise"]
    prefix = "systems/breath-and-the-veil/assets/icons/items/shields/"
    for key in keys:
        d = by_id[key]
        assert d["type"] == "gear"
        assert d["system"]["slot"] == "off_hand"
        assert d["system"]["rules"]["item_kind"] == "shield"
        assert d["system"]["weight"] > 0
        assert d["system"]["source_file"] == "rules/shields.json"
    # The forge art adds buckler and kite icons; the remaining shields keep the default.
    for key in ("buckler", "heater", "kite", "round_shield"):
        assert by_id[key]["img"] == prefix + key + ".webp"
    for key in ("targe", "pavise"):
        assert by_id[key]["img"] == "icons/svg/shield.svg"


def test_weapon_and_armor_items_carry_the_chatgpt_icons(tmp_path):
    """Items with a matched icon point at assets/icons/items/..., every such path exists, the rest keep the default."""
    _, docs = built(tmp_path)
    prefix = "systems/breath-and-the-veil/assets/icons/items/"
    for pack, default in (("weapons", "icons/svg/sword.svg"), ("armor", "icons/svg/shield.svg")):
        with_art = 0
        for d in docs[pack]:
            if d["img"] == default:
                continue
            assert d["img"].startswith(prefix + pack + "/") and d["img"].endswith(".webp"), d["img"]
            path = os.path.join(SYS, d["img"].split("systems/breath-and-the-veil/", 1)[1])
            assert os.path.isfile(path) and os.path.getsize(path) > 0, d["img"]
            with_art += 1
        assert with_art > 0, pack
    by_id = {d["system"]["source_id"]: d for d in docs["weapons"]}
    assert by_id["arming_sword"]["img"] == prefix + "weapons/arming_sword.webp"
    assert by_id["greatsword"]["img"] == prefix + "weapons/greatsword.webp"  # approved stand-in
    assert by_id["sling"]["img"] == "icons/svg/sword.svg"
    assert by_id["atlatl"]["img"] == "icons/svg/sword.svg"
    assert sum(1 for d in docs["weapons"] if d["img"].startswith(prefix)) == 73
    armour = {d["system"]["source_id"]: d for d in docs["armor"]}
    assert armour["Heavy_Heavy.dwarven"]["img"] == prefix + "armor/heavy_heavy-dwarven.webp"
    assert armour["Unarmored.standard"]["img"] == "icons/svg/shield.svg"


def test_chatgpt_portraits_ship_without_crusader_heraldry_on_dwarves():
    art = os.path.join(SYS, "assets", "portraits", "art")
    names = set(os.listdir(art))
    assert "human-crusader-knight-battlefield-dusk.webp" in names
    assert "dwarf-warrior-hammer-dusk.webp" in names
    assert "dwarf-warrior-axe-dusk.webp" not in names  # red-cross tabard on a dwarf


def test_no_placeholder_image_files_in_repo():
    """Every raster image file in the repository must be larger than 1 KB and not placeholder text."""
    raster_exts = {".png", ".webp", ".jpg", ".jpeg", ".gif"}
    bad = []
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for root, dirs, files in os.walk(repo_root):
        dirs[:] = [d for d in dirs if d not in {".git", "node_modules", "__pycache__"}]
        for fn in files:
            if os.path.splitext(fn)[1].lower() not in raster_exts:
                continue
            full = os.path.join(root, fn)
            sz = os.path.getsize(full)
            rel = os.path.relpath(full, repo_root)
            if sz <= 1024:
                bad.append(f"{rel} ({sz} bytes)")
    assert not bad, f"Placeholder or tiny raster image files found: {bad}"


def test_no_weapon_armor_or_shield_has_zero_weight_except_unarmored():
    weapons = json.load(open(os.path.join(ROOT, "rules", "weapons.json"), encoding="utf-8"))
    zero_weapons = [k for k, w in weapons.items() if not w.get("weight")]
    assert zero_weapons == [], zero_weapons
    armors = json.load(open(os.path.join(ROOT, "rules", "armors.json"), encoding="utf-8"))
    zero_armor = []
    for tier, variants in armors.items():
        for variant, spec in variants.items():
            if not spec.get("weight"):
                zero_armor.append(f"{tier}.{variant}")
    assert zero_armor == ["Unarmored.standard"], zero_armor
    shields = json.load(open(os.path.join(ROOT, "rules", "shields.json"), encoding="utf-8"))["shields"]
    assert [k for k, s in shields.items() if not s.get("weight")] == []
