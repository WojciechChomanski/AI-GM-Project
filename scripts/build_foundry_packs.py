# file: scripts/build_foundry_packs.py
"""Build Foundry v14 compendium pack SOURCES for the Breath and the Veil system from the repo rules JSON.

Output: foundry/system/build/packs-src/<pack>/<id>.json (one Foundry Item document per file).
Then `node foundry/system/tools/compile-packs.mjs` turns them into LevelDB packs in
foundry/system/breath-and-the-veil/packs/<pack> using the official @foundryvtt/foundryvtt-cli.
Or run both: `cd foundry/system && npm run build`.

Hidden stats (faith, virtue, piety, holy fury, corruption, stress, reputation, hunter toolkit, Rule of Life ledger) are stripped from every
document: they belong to the Breath backend only.
Weapon data reuses scripts/foundry_export.weapon_item (on main since PR 12).

Actors pack (premade characters): built only from a visible-field whitelist of rules/characters/<name>.json.
The file's 'hidden' block (virtue, piety, corruption, Rule of Life ledger, order standing, GM notes) and its
secret_traumas never enter an Actor document; assert_no_hidden() makes the build fail if one slips through.
The same pack carries the combat-test bandits (rules/characters/bandit_*.json, NPC_ACTORS) as unlinked npc actors."""
import hashlib
import html
import json
import os
import re
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import combat_techniques as CT  # noqa: E402
import foundry_export as FE  # noqa: E402
import foundry_scene_test_crossroads as SCENE  # noqa: E402

ROOT = CT.ROOT
RULES = os.path.join(ROOT, "rules")
OUT = os.path.join(ROOT, "foundry", "system", "build", "packs-src")
SYSTEM_ID = "breath-and-the-veil"
HIDDEN_KEY = re.compile(
    r"^(faith|virtue|piety|holy_fury\w*|corruption\w*|stress\w*|reputation\w*"
    r"|suspicion\w*|church_favour|hunter_zeal|hunter_greed|political_cost"
    r"|rule_ward|stain_ledger|virtue_ceiling|venial_stain\w*|grave_stain\w*"
    r"|rule_kept\w*|stain_weight|open_grave\w*|rule_of_life)$",
    re.I,
)
ICONS = {"weapon": "icons/svg/sword.svg", "armor": "icons/svg/shield.svg", "class": "icons/svg/book.svg",
         "race": "icons/svg/mystery-man.svg", "gender": "icons/svg/mystery-man.svg", "talent": "icons/svg/aura.svg",
         "flaw": "icons/svg/hazard.svg", "advantage": "icons/svg/upgrade.svg", "skill": "icons/svg/book.svg",
         "gear": "icons/svg/chest.svg"}
ASSETS_DISK = os.path.join(ROOT, "foundry", "system", "breath-and-the-veil", "assets")
ASSETS_URL = f"systems/{SYSTEM_ID}/assets"


def load(*parts):
    with open(os.path.join(RULES, *parts), encoding="utf-8-sig") as f:
        return json.load(f)


def strip_hidden(node):
    """Remove hidden-stat keys at any depth (and string list entries naming them).

    Also drops the 'hidden' / 'hidden_start' blocks used in order-path requirements
    (virtue/piety gates), so player-facing class pages never see those numbers.
    """
    if isinstance(node, dict):
        return {k: strip_hidden(v) for k, v in node.items()
                if not HIDDEN_KEY.match(str(k)) and k not in ("hidden", "hidden_start")}
    if isinstance(node, list):
        return [strip_hidden(v) for v in node if not (isinstance(v, str) and HIDDEN_KEY.match(v))]
    return node


def shipped_img(*parts, fallback=""):
    """Foundry document path for a file under assets/, or fallback / None if missing."""
    disk = os.path.join(ASSETS_DISK, *parts)
    if os.path.isfile(disk):
        return f"{ASSETS_URL}/{'/'.join(parts)}"
    if fallback:
        return f"{ASSETS_URL}/{fallback}"
    return None


def item_icon(folder, name):
    """Item icon from assets/icons/items/<folder>/<name>.webp (the ChatGPT art), or None so the default icon stays."""
    return shipped_img("icons", "items", folder, f"{name}.webp")


PLAYER_BLOCK = re.compile(
    r"(piety_system|corruption_system|faith_system|virtue_system|holy_fury\w*)", re.I)
PLAYER_FIELD = re.compile(
    r"(^|_)(faith|virtue|piety|holy_?fury|corruption|stress|reputation|rule_ward|stain_ledger|virtue_ceiling|rule_of_life)(_|$)", re.I)


def strip_player(node):
    """strip_hidden plus player-page gates (piety_system, virtue_min, piety_cost, ...)."""
    node = strip_hidden(node)
    if isinstance(node, dict):
        return {k: strip_player(v) for k, v in node.items()
                if not PLAYER_BLOCK.search(str(k)) and not PLAYER_FIELD.search(str(k))}
    if isinstance(node, list):
        return [strip_player(v) for v in node]
    return node


def _careers():
    try:
        return load("careers.json")
    except FileNotFoundError:
        return {}


def _order_paths():
    try:
        return load("orders", "paths.json")
    except FileNotFoundError:
        return {}


def player_class_extras(class_key):
    """Career paths and order ranks, hidden-stat gates already stripped, for the class item page."""
    extras = {}
    careers = _careers()
    block = (careers.get("classes") or {}).get(class_key)
    if block:
        extras["career"] = strip_player(block)
    paths = _order_paths().get("paths") or {}
    for path in paths.values():
        if isinstance(path, dict) and path.get("class") == class_key:
            extras["order_path"] = strip_player(path)
            break
    return extras


def doc_id(pack, key):
    """Stable 16-char Foundry id, so re-builds update instead of duplicating."""
    h = hashlib.sha256(f"{SYSTEM_ID}:{pack}:{key}".encode()).hexdigest()
    alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    n = int(h, 16)
    return "".join(alphabet[(n >> (6 * i)) % 62] for i in range(16))


def para(*texts):
    return "".join(f"<p>{html.escape(str(t))}</p>" for t in texts if t)


def item(pack, key, name, itype, source_file, description="", rules=None, img=None, **fields):
    _id = doc_id(pack, key)
    system = {"source_id": key, "source_file": source_file, "description": description,
              "rules": strip_hidden(rules or {}), **strip_hidden(fields)}
    return {"_id": _id, "_key": f"!items!{_id}", "name": name, "type": itype, "img": img or ICONS[itype],
            "system": system, "effects": [], "flags": {}, "folder": None, "sort": 0, "ownership": {"default": 0}}


def as_list(value):
    if value is None or value == "":
        return []
    if isinstance(value, list):
        return value
    return [value]


def split(s):
    return [x for x in str(s or "").split(",") if x]


def two_hand_guards(key):
    """Longsword-style weapons: the guard numbers and maneuvers they use in two hands (combat_engine uses CT.grip when
    there is no shield and the grip is not one_hand). Empty for every other weapon."""
    w = CT.weapon_data(key)
    if not w.get("two_hand_guard_set"):
        return {}
    w2 = CT.grip(w, True)
    mans = [m for m in CT.maneuvers_for(w2)
            if not m["effects"].get("requires_feature") or m["effects"]["requires_feature"] in w2.get("features", [])]
    return {"two_hand_guards": {g: CT.guard_info(w2, g) for g in CT.guards_for(w2)},
            "two_hand_default_guard": (CT.guard_set(w2) or {}).get("default_stance", "neutral"),
            "two_hand_maneuvers": mans}


def weapons():
    out = []
    for key in CT.WEAPONS:
        p = FE.weapon_item(key)["system"]["props"]
        w = CT.weapon_data(key)
        out.append(item("weapons", key, p["weapon_label"], "weapon", "rules/weapons.json",
                        para(w.get("description"), w.get("lore")),
                        rules={"guards": json.loads(p["guards_json"]), "maneuvers": json.loads(p["maneuvers_json"]),
                               **two_hand_guards(key)},
                        weapon_type=p["weapon_type"], base_damage=int(p["base_damage"] or 0),
                        damage_type=p["damage_type"], damage_types=split(p["damage_types"]),
                        stamina_cost=int(p["stamina_cost"] or 0), min_str=int(p["min_str"] or 0),
                        weight=p["weight"] or 0, durability=int(p["durability"] or 0),
                        armor_piercing=bool(p["armor_piercing"]), guard_set=p["guard_set"],
                        two_hand_guard_set=p["two_hand_guard_set"], default_guard=p["default_guard"],
                        guards=split(p["guards"]), maneuvers=split(p["maneuvers"]), features=split(p["features"]),
                        size_class=w.get("size_class") or "medium",
                        reload_rounds=int(w.get("reload_rounds") or 0),
                        misfire_chance=int(w.get("misfire_chance") or 0),
                        equipped=False, img=item_icon("weapons", key)))
    return out


def armor():
    out = []
    for tier, variants in load("armors.json").items():
        for variant, s in variants.items():
            r = s["armor_rating"]
            md = int(s.get("max_durability", 0) or 0)
            out.append(item("armor", f"{tier}.{variant}", s["name"], "armor", "rules/armors.json", para(s.get("lore")),
                            tier=tier, variant=variant,
                            rating={"slashing": r["slashing"], "piercing": r["piercing"], "blunt": r["blunt"]},
                            rigid=bool(s.get("rigid")), coverage=list(s.get("coverage", [])),
                            stamina_penalty=int(s.get("stamina_penalty", 0) or 0), weight=s.get("weight", 0) or 0,
                            durability={"value": md, "max": md},
                            size_class=s.get("size_class") or "medium", equipped=False,
                            img=item_icon("armor", f"{tier.lower()}-{variant}")))
    return out


def class_entries():
    for fn in sorted(os.listdir(os.path.join(RULES, "classes"))):
        if not fn.endswith(".json") or fn == "template.json":
            continue
        d = load("classes", fn)
        for k, c in d.items():
            if k in ("meta", "integration") or not isinstance(c, dict):
                continue
            # Paladin was retired as a class (honour title on the Crusader Knight path).
            # Never emit it, even if a stale paladin.json is dropped back into rules/classes/.
            if k.lower() == "paladin" or (c.get("label") or "").lower() == "paladin":
                print(f"warning: skipped retired class Paladin in rules/classes/{fn}", file=sys.stderr)
                continue
            # Cleric is on hold until redesigned; hide it from the Foundry classes pack.
            if k.lower() == "cleric" or (c.get("label") or "").lower() == "cleric":
                print(f"warning: skipped on-hold class Cleric in rules/classes/{fn}", file=sys.stderr)
                continue
            yield fn, k, c


def classes():
    """One item per class key. If two files define the same key (a copy-paste slip in rules/classes), keep the
    file whose name matches the key and report the other."""
    out, entries = [], list(class_entries())
    owners = {}
    for fn, k, c in entries:
        if k in owners and fn[:-5].lower() != k.lower():
            print(f"warning: rules/classes/{fn} redefines class {k}; skipped", file=sys.stderr)
            continue
        owners[k] = fn
    for fn, k, c in entries:
        if owners.get(k) != fn:
            continue
        r = c.get("restrictions") or {}
        rules = strip_player({x: v for x, v in c.items() if x not in ("description", "lore")})
        rules.update(player_class_extras(k))
        out.append(item("classes", k, c.get("label") or k.replace("_", " "), "class", f"rules/classes/{fn}",
                        para(c.get("description"), c.get("lore")),
                        rules=rules,
                        allowed_races=as_list(c.get("allowed_races") or c.get("race_lock") or r.get("races") or r.get("race")),
                        allowed_genders=as_list(c.get("allowed_genders") or c.get("gender_lock") or r.get("genders") or r.get("gender")),
                        img=shipped_img("icons", "classes", f"{k.lower()}.webp",
                                        fallback="icons/classes/_fallback.webp")))
    return out


def races():
    return [item("races", k, k, "race", "rules/races.json", para(r.get("description"), r.get("lore")),
                 rules={x: v for x, v in r.items() if x not in ("description", "lore")},
                 img=shipped_img("portraits", f"{k.lower()}-male.webp", fallback="portraits/_fallback.webp"))
            for k, r in load("races.json").items()]


def genders():
    out = []
    for k, s in load("stats.json").items():
        race, _, gender = k.partition("_")
        out.append(item("genders", k, f"{race} {gender}", "gender", "rules/stats.json",
                        para(f"Starting stats and caps for a {gender.lower()} {race.lower()}."),
                        rules=s, race=race, gender=gender,
                        img=shipped_img("portraits", f"{race.lower()}-{gender.lower()}.webp",
                                        fallback="portraits/_fallback.webp")))
    return out


def talents():
    out, names = [], {}
    for fn in sorted(os.listdir(os.path.join(RULES, "talents"))):
        if not fn.endswith(".json"):
            continue
        d = load("talents", fn)
        group = (d.get("meta") or {}).get("group", fn[:-5])
        for k, t in d.items():
            if k == "meta" or not isinstance(t, dict):
                continue
            names[k] = t
            out.append(item("talents", k, t.get("name", k), "talent", f"rules/talents/{fn}", para(t.get("description")),
                            rules={x: v for x, v in t.items() if x not in ("name", "description", "cp")},
                            group=group, cp=int(t.get("cp", 0) or 0)))
    return out, names


def creation(pack, fn, itype, talent_names):
    out = []
    for k, e in load("creation", fn).items():
        if k == "meta" or not isinstance(e, dict):
            continue
        ref = e.get("talent_ref", "")
        base = {**talent_names.get(ref, {}), **e} if ref else e
        cp = base.get("cp", 0)
        cp = cp[0] if isinstance(cp, list) and cp else cp
        extra = {"talent_ref": ref} if itype == "advantage" else {}
        out.append(item(pack, k, base.get("name", k.replace("_", " ").title()), itype, f"rules/creation/{fn}",
                        para(base.get("description")),
                        rules={x: v for x, v in base.items() if x not in ("name", "description", "cp")},
                        cp=int(cp or 0) if not isinstance(cp, str) else 0, **extra))
    return out


def skills():
    """Skills pack from rules/skills.json (PR 16): one item per skill, with linked stats,
    trained_only, tools and restrictions under system.rules. Rank starts at 0 (use-bar rank)."""
    S = load("skills.json")
    out = []
    for sid, e in sorted(S["skills"].items()):
        info = {k: v for k, v in e.items() if k not in ("name", "description")}
        info["xp_cost"] = S["rules"]["xp_cost"]["trained_only" if e["trained_only"] else "common"]
        out.append(item("skills", sid, e["name"], "skill", "rules/skills.json",
                        para(e.get("description"), e.get("notes")), rules=info, rank=0))
    return out


def gear():
    """Backpacks from rules/inventory.json, plus the shield catalogue in rules/shields.json."""
    data = load("inventory.json")
    out = []
    for e in data["backpacks"]["items"]:
        out.append(item("gear", e["id"], e["name"], "gear", "rules/inventory.json", para(e.get("description")),
                        rules={"placeholder": True, "capacity_kg": e["capacity_kg"],
                               "capacity_volume": e.get("capacity_volume"), "slot": e["slot"]},
                        weight=e["weight"], volume=None,
                        is_container=True, capacity_kg=e["capacity_kg"],
                        capacity_volume=e.get("capacity_volume"), slot=e["slot"], equipped=False))
    shields = load("shields.json")
    for key, e in shields["shields"].items():
        rules = {
            "item_kind": "shield",
            "placeholder": True,
            "coverage_cone_deg": e["coverage_cone_deg"],
            "zone_coverage": e["zone_coverage"],
            "block_multiplier": e["block_multiplier"],
            "durability": e.get("durability"),
        }
        img = item_icon("shields", key) or ICONS["armor"]
        out.append(item("gear", key, e["name"], "gear", "rules/shields.json", para(e.get("description")),
                        rules=rules, weight=e["weight"], volume=None,
                        is_container=False, slot="off_hand", equipped=False, img=img))
    return out


# --- Actors pack (premade characters) -------------------------------------------------------------------------
PREMADE_ACTORS = ["Ser_Caldran_Vael.json"]
ACTOR_ATTRIBUTES = ["strength", "toughness", "agility", "mobility", "dexterity", "endurance", "intelligence",
                    "willpower", "perception", "charisma", "weapon_skill", "ballistic_skill"]
ACTOR_FIELDS = ("race", "gender", "class", "age", "background", "background_story", "max_stamina", "weapon", "shield",
                "sidearms", "pack",
                "armor", "talents", "flaws", "creation", "progression", "name")  # the only keys read from the file


def assert_no_hidden(node, where="actor"):
    """Fail the build if any hidden-stat key (or a 'hidden' block) survives in an Actor document."""
    if isinstance(node, dict):
        for k, v in node.items():
            if HIDDEN_KEY.match(str(k)) or k in ("hidden", "hidden_start", "secret_traumas", "gm_notes"):
                raise ValueError(f"hidden key {where}.{k} reached an Actor document")
            assert_no_hidden(v, f"{where}.{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            assert_no_hidden(v, f"{where}[{i}]")


def _embedded(actor_id, pack_doc, **system):
    """Copy of a compendium Item as an embedded Item of the actor, with a stable own id."""
    eid = doc_id("actor-items", f"{actor_id}:{pack_doc['_id']}")
    d = json.loads(json.dumps(pack_doc))
    d["_id"] = eid
    d["_key"] = f"!actors.items!{actor_id}.{eid}"
    d["system"].update(system)
    return d


def _pick(docs, key):
    for d in docs:
        if d["system"]["source_id"] == key:
            return d
    raise KeyError(key)


def carry_capacity(strength, gender, race):
    """Same formula as module/character.mjs carryCapacity (no talents)."""
    return (20 + strength * 1.5) * (1.15 if gender == "Male" else 1.0) * {"Dwarf": 1.5, "Ogre": 3.0}.get(race, 1.0)


def _actor_portrait(slug, race, gender):
    slug_norm = re.sub(r"[^a-z0-9]+", "-", slug.lower()).strip("-")
    return (
        shipped_img("portraits", "art", f"{slug_norm}.webp")
        or shipped_img("portraits", f"{race.lower()}-{gender.lower()}.webp", fallback="portraits/_fallback.webp")
    )


def _actor_token(slug, portrait):
    slug_norm = re.sub(r"[^a-z0-9]+", "-", slug.lower()).strip("-")
    return shipped_img("tokens", f"{slug_norm}-hex.webp") or portrait


def actor(filename, packs):
    import creation
    import character_loader
    raw = json.load(open(os.path.join(RULES, "characters", filename), encoding="utf-8-sig"))
    src = {k: raw[k] for k in ACTOR_FIELDS if k in raw}                 # whitelist: nothing else is read
    c = character_loader.CharacterLoader().load_character_from_json(os.path.join(RULES, "characters", filename))
    key = filename[:-5]
    aid = doc_id("actors", key)
    race, gender, cls = src["race"], src["gender"], src["class"]
    caps = creation.caps_for(race, gender, src.get("talents", []), src.get("flaws", []))
    attrs = {a: {"value": int(getattr(c, a)), "max": int(caps.get(a, 100))} for a in ACTOR_ATTRIBUTES}
    zones = {z: {"value": int(v), "max": int(v)} for z, v in c.body_parts.items()}
    hp = sum(z["max"] for z in zones.values())
    sta = int(src.get("max_stamina", c.max_stamina))

    items = []
    items.append(_embedded(aid, _pick(packs["races"], race)))
    items.append(_embedded(aid, _pick(packs["genders"], f"{race}_{gender}")))
    items.append(_embedded(aid, _pick(packs["classes"], cls)))
    kit = _kit(aid, src, packs)
    items += kit["items"]
    for t in src.get("talents", []):
        items.append(_embedded(aid, _pick(packs["talents"], t)))
    for f in src.get("flaws", []):
        items.append(_embedded(aid, _pick(packs["flaws"], f)))
    for a in (src.get("creation") or {}).get("advantages", {}):
        items.append(_embedded(aid, _pick(packs["advantages"], a)))
    for sid, st in sorted((src.get("progression") or {}).get("skills", {}).items()):
        # starting value is kept under rules.value (SkillData.rank is the use-bar rank, 0 at start)
        d = _embedded(aid, _pick(packs["skills"], sid), rank=0)
        d["system"]["rules"]["value"] = int(st["value"])
        items.append(d)

    portrait = _actor_portrait(key, race, gender)
    system = {
        "attributes": attrs,
        "resources": {"hp": {"value": hp, "max": hp}, "stamina": {"value": sta, "max": sta}, "zones": zones},
        "combat": kit["combat"],
        "biography": para(src.get("background_story")),
        "inventory": dict(kit["inventory"],
                          carry_capacity=round(carry_capacity(attrs["strength"]["value"], gender, race), 2)),
        "felt": [],
        "details": {"race": race, "gender": gender, "class_name": cls, "background": src.get("background", ""),
                    "age": int(src.get("age", 25)), "mass": float(load("races.json")[race].get("mass", 0))},
    }
    doc = {"_id": aid, "_key": f"!actors!{aid}", "name": src["name"], "type": "character", "img": portrait,
           "system": system, "items": items, "effects": [], "flags": {}, "folder": None, "sort": 0,
           "prototypeToken": {"name": src["name"], "actorLink": True, "disposition": 1, "texture": {"src": _actor_token(key, portrait)}},
           "ownership": {"default": 0}}
    assert_no_hidden(doc)
    return doc


def _kit(aid, src, packs):
    """Weapon in hand, shield, worn armour, a worn pack with the sidearms stowed in it.
    Returns embedded items plus the matching combat and inventory blocks (same shape module/inventory.mjs writes)."""
    items, slots, weight = [], {}, 0.0
    wep = _embedded(aid, _pick(packs["weapons"], src["weapon"]), equipped=True, location="body")
    items.append(wep)
    slots["main_hand"] = wep["_id"]
    weight += float(wep["system"].get("weight") or 0)
    if src.get("shield"):
        sh = _embedded(aid, _pick(packs["gear"], src["shield"]), equipped=True, location="body")
        items.append(sh)
        slots["off_hand"] = sh["_id"]
        weight += float(sh["system"].get("weight") or 0)
    for tier in src.get("armor", []):
        ar = _embedded(aid, _pick(packs["armor"], f"{tier}.standard"), equipped=True, location="body")
        items.append(ar)
        weight += float(ar["system"].get("weight") or 0)
        for z in ar["system"]["coverage"]:
            slots[z] = ar["_id"]
    backpack = {"itemId": "", "contents": []}
    if src.get("pack"):
        pk = _embedded(aid, _pick(packs["gear"], src["pack"]), equipped=True, location="body")
        items.append(pk)
        slots[pk["system"]["slot"]] = pk["_id"]
        weight += float(pk["system"].get("weight") or 0)
        backpack["itemId"] = pk["_id"]
        for key in src.get("sidearms", []):
            sw = _embedded(aid, _pick(packs["weapons"], key), equipped=False, location="backpack",
                           container_id=pk["_id"])
            items.append(sw)
            backpack["contents"].append(sw["_id"])
            weight += float(sw["system"].get("weight") or 0)
    elif src.get("sidearms"):
        raise ValueError(f"{src.get('name')}: sidearms need a pack to be stowed in")
    combat = {"weapon_in_hand": wep["_id"], "grip": "one_hand" if src.get("shield") else "two_hands",
              "current_guard": "", "stance": "neutral", "defense": "block" if src.get("shield") else "parry",
              "shield_equipped": bool(src.get("shield"))}
    inventory = {"equipped": dict(slots), "backpack": backpack, "carried_weight": round(weight, 2)}
    return {"items": items, "combat": combat, "inventory": inventory}


# --- NPC actors for the combat test scene (bandits) -------------------------------------------------------------
# Plain human foes: Human Male starting stats from rules/stats.json (visible attributes only), base zone HP from
# scripts/zone_hp.py, stamina from magic_costs.stamina_max. No class, no hidden stats, no magic.
NPC_ACTORS = ["bandit_cutthroat.json", "bandit_axeman.json", "bandit_swordsman.json"]
NPC_FIELDS = ("name", "race", "gender", "age", "weapon", "shield", "armor", "pack", "sidearms", "description")


def npc_actor(filename, packs):
    import magic_costs
    import zone_hp
    raw = json.load(open(os.path.join(RULES, "characters", filename), encoding="utf-8-sig"))
    src = {k: raw[k] for k in NPC_FIELDS if k in raw}                    # whitelist: nothing else is read
    key = filename[:-5]
    aid = doc_id("actors", key)
    race, gender = src["race"], src["gender"]
    st = load("stats.json")[f"{race}_{gender}"]
    attrs = {a: {"value": int(st["starting_stats"][a]), "max": int(st["max_stats"][a])} for a in ACTOR_ATTRIBUTES}
    rdata = load("races.json")[race]
    zmax = zone_hp.scaled_zones(zone_hp.hp_multiplier(rdata.get("hp_bonus") or 0, 0))
    zones = {z: {"value": int(v), "max": int(v)} for z, v in zmax.items()}
    hp = sum(z["max"] for z in zones.values())
    sta = int(magic_costs.stamina_max(rdata, None))
    kit = _kit(aid, src, packs)
    portrait = _actor_portrait(key, race, gender)
    system = {
        "attributes": attrs,
        "resources": {"hp": {"value": hp, "max": hp}, "stamina": {"value": sta, "max": sta}, "zones": zones},
        "combat": kit["combat"],
        "biography": para(src.get("description")),
        "inventory": dict(kit["inventory"],
                          carry_capacity=round(carry_capacity(attrs["strength"]["value"], gender, race), 2)),
        "felt": [],
    }
    doc = {"_id": aid, "_key": f"!actors!{aid}", "name": src["name"], "type": "npc", "img": portrait,
           "system": system, "items": kit["items"], "effects": [], "flags": {}, "folder": None, "sort": 0,
           # unlinked: every token dragged onto the scene is its own bandit with its own wounds
           "prototypeToken": {"name": src["name"], "actorLink": False, "disposition": -1,
                              "texture": {"src": _actor_token(key, portrait)}},
           "ownership": {"default": 0}}
    assert_no_hidden(doc)
    return doc


def actors(packs):
    return [actor(fn, packs) for fn in PREMADE_ACTORS] + [npc_actor(fn, packs) for fn in NPC_ACTORS]



# --- Compendium folders (built with the packs, so they ship in every release) -----------------------------------
# Foundry stores compendium folders as Folder documents inside the pack: "_key" "!folders!<id>", "type" is the
# document type the folder holds ("Item"), and "folder" is the parent folder id (null at the top level).
# Folder ids are stable like item ids (doc_id of "folder:<path>"), so a rebuild updates instead of duplicating.
#
# Weapons: by type, then by race only where the data marks a weapon as racial.
#   type   1H_* / dagger / shortsword            -> One-Handed
#          "sword": longsword (two_hand_guard_set) -> Two-Handed; shortsword -> One-Handed
#          2H_* / staff                           -> Two-Handed
#          polearm                                -> Polearms
#          ranged                                 -> Ranged
#          thrown                                 -> Thrown
#          gunpowder                              -> Firearms
#          anything else (improvised)             -> Other
#   race   size_class "large" or key "ogre_*"     -> Ogre
#          key or name contains "dwar"            -> Dwarf
#          key or name contains "elf"/"elven"     -> Elf
#          otherwise the weapon is shared gear and sits directly in its type folder (not guessed as Human).
# Armour: by race, then tier. variant "standard" -> Human, "elven" -> Elf, "dwarven" -> Dwarf,
#         tier "Ogre_*" or size_class "large" -> Ogre; unknown variant -> Other.
# Gear pack: shields (rules/shields.json) -> Shields / <shield type>; the rest -> Gear.
WEAPON_TYPE_FOLDERS = [
    ("1H_sword", "One-Handed"), ("1H_axe", "One-Handed"), ("1H_blunt", "One-Handed"), ("dagger", "One-Handed"),
    ("shortsword", "One-Handed"),
    ("2H_sword", "Two-Handed"), ("2H_axe", "Two-Handed"), ("2H_hammer", "Two-Handed"), ("staff", "Two-Handed"),
    ("polearm", "Polearms"), ("ranged", "Ranged"), ("thrown", "Thrown"), ("gunpowder", "Firearms"),
]
WEAPON_FOLDER_ORDER = ["One-Handed", "Two-Handed", "Polearms", "Ranged", "Thrown", "Firearms", "Other"]
RACE_FOLDER_ORDER = ["Human", "Dwarf", "Elf", "Ogre", "Other"]
ARMOR_VARIANT_RACE = {"standard": "Human", "elven": "Elf", "dwarven": "Dwarf", "ogre": "Ogre"}


def folder_doc(pack, path, name, parent=None, sort=0, doc_type="Item"):
    fid = doc_id(pack, "folder:" + path)
    return {"_id": fid, "_key": f"!folders!{fid}", "name": name, "type": doc_type, "description": "",
            "folder": parent, "sorting": "a", "sort": sort, "color": None, "flags": {}}


def is_folder(doc):
    return str(doc.get("_key", "")).startswith("!folders!")


class _Folders:
    """Collects folders of one pack by path and hands out their ids."""

    def __init__(self, pack, doc_type="Item"):
        self.pack, self.doc_type, self.by_path = pack, doc_type, {}

    def get(self, path, name, parent_path=None, order=None):
        if path not in self.by_path:
            parent = self.by_path[parent_path]["_id"] if parent_path else None
            sort = (order.index(name) + 1) * 100000 if order and name in order else 0
            self.by_path[path] = folder_doc(self.pack, path, name, parent, sort, self.doc_type)
        return self.by_path[path]["_id"]

    def docs(self):
        return list(self.by_path.values())


def weapon_folder_type(system):
    wtype = str(system.get("weapon_type") or "")
    if wtype == "sword":
        if system.get("two_hand_guard_set"):
            return "Two-Handed"          # longsword: hand-and-a-half, held in two hands by default
        return "One-Handed" if system.get("source_id") == "shortsword" else "Other"
    return dict(WEAPON_TYPE_FOLDERS).get(wtype, "Other")


def weapon_folder_race(system):
    key = str(system.get("source_id") or "").lower()
    name = str(system.get("_name") or "").lower()
    if str(system.get("size_class") or "").lower() == "large" or key.startswith("ogre_"):
        return "Ogre"
    if "dwar" in key or "dwar" in name:
        return "Dwarf"
    if "elf" in key or "elven" in key or "elf" in name or "elven" in name:
        return "Elf"
    return None


def armor_folder_race(system):
    tier, variant = str(system.get("tier") or ""), str(system.get("variant") or "").lower()
    if tier.lower().startswith("ogre") or str(system.get("size_class") or "").lower() == "large":
        return "Ogre"
    return ARMOR_VARIANT_RACE.get(variant, "Other")


def armor_tier_label(tier):
    return str(tier).replace("_", " ")


def fold_weapons(docs):
    f = _Folders("weapons")
    for d in docs:
        s = dict(d["system"], _name=d["name"])
        top = weapon_folder_type(s)
        target = f.get(top, top, order=WEAPON_FOLDER_ORDER)
        race = weapon_folder_race(s)
        if race:
            target = f.get(f"{top}/{race}", race, top, RACE_FOLDER_ORDER)
        d["folder"] = target
    return docs + f.docs()


def fold_armor(docs):
    f = _Folders("armor")
    tiers = []
    for d in docs:
        t = armor_tier_label(d["system"].get("tier"))
        if t not in tiers:
            tiers.append(t)
    for d in docs:
        s = d["system"]
        race = armor_folder_race(s)
        parent = f.get(race, race, order=RACE_FOLDER_ORDER)
        tier = armor_tier_label(s.get("tier"))
        d["folder"] = f.get(f"{race}/{s.get('tier')}", tier, race, tiers)
    return docs + f.docs()


def fold_gear(docs):
    f = _Folders("gear")
    shields = f.get("shields", "Shields", order=["Shields", "Gear"])
    other = f.get("gear", "Gear", order=["Shields", "Gear"])
    for d in docs:
        s = d["system"]
        if (s.get("rules") or {}).get("item_kind") == "shield" or s.get("source_file") == "rules/shields.json":
            d["folder"] = f.get("shields/" + s["source_id"], d["name"], "shields")
        else:
            d["folder"] = other
    return docs + f.docs()


def build(out_dir=OUT):
    t, names = talents()
    packs = {"weapons": weapons(), "armor": armor(), "classes": classes(), "races": races(), "genders": genders(),
             "talents": t, "flaws": creation("flaws", "flaws.json", "flaw", names),
             "advantages": creation("advantages", "advantages.json", "advantage", names), "skills": skills(),
             "gear": gear(), "scenes": [SCENE.scene(doc_id)]}
    packs["actors"] = actors(packs)
    packs["weapons"] = fold_weapons(packs["weapons"])
    packs["armor"] = fold_armor(packs["armor"])
    packs["gear"] = fold_gear(packs["gear"])
    shutil.rmtree(out_dir, ignore_errors=True)
    for pack, docs in packs.items():
        d = os.path.join(out_dir, pack)
        os.makedirs(d, exist_ok=True)
        for doc in docs:
            with open(os.path.join(d, f"{doc['_id']}.json"), "w", encoding="utf-8") as f:
                json.dump(doc, f, indent=2, ensure_ascii=False, sort_keys=True)
                f.write("\n")
    # item/actor/scene counts only; compendium folders are reported separately
    return {k: sum(1 for d in v if not is_folder(d)) for k, v in packs.items()}


if __name__ == "__main__":
    counts = build()
    print("pack sources:", ", ".join(f"{k} {v}" for k, v in counts.items()))
