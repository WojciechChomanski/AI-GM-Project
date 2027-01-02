"""Owner t17u combat chunk in Foundry: maneuvers (module/combat-rules.mjs) give the same numbers, conditions and
effects as scripts/combat_engine.py for the same dice; the round rules (module/turn-rules.mjs) use the repo's own
numbers: scripts/character.py over-limit (-0.3 x max stamina), rules/combat_rules.json pain_penalties and
cripple_rules, rules/damage_types.json blunt pain, rules/class_tags.json for who gets maneuvers. Parity needs `node`."""
import glob
import json
import os
import re
import shutil
import subprocess
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_foundry_packs as B  # noqa: E402
import combat_techniques as CT  # noqa: E402
from combat_engine import CombatEngine  # noqa: E402

MOD = os.path.join(ROOT, "foundry", "system", "breath-and-the-veil", "module")
RULES_MJS = os.path.join(MOD, "combat-rules.mjs")
TURN_MJS = os.path.join(MOD, "turn-rules.mjs")


def load(name):
    return json.load(open(os.path.join(ROOT, "rules", name), encoding="utf-8-sig"))


class FixedRng:
    def __init__(self, dice, defence):
        self.dice, self.defence = list(dice), defence

    def randint(self, a, b):
        return self.dice.pop(0)

    def choice(self, seq):
        return self.defence


def _fighter(weapon, armor, shield, stance, **extra):
    d = {"name": "X", "race": "Human", "gender": "Male", "total_hp": 100, "max_stamina": 100, "armor_weight": 0,
         "inventory_weight": 0, "shield_equipped": shield, "weapon_equipped": True, "weapon": weapon,
         "armor": armor, "stance": stance, "dexterity": 30, "weapon_skill": 30}
    d.update(extra)
    return d


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp("packs")
    B.build(str(out))
    docs = lambda pack: [json.loads(p.read_text(encoding="utf-8")) for p in (out / pack).iterdir() if not B.is_folder(json.loads(p.read_text(encoding="utf-8")))]  # noqa: E731
    return {"weapons": {d["system"]["source_id"]: d["system"] for d in docs("weapons")},
            "armor": {d["system"]["source_id"]: d["system"] for d in docs("armor")}}


def _node(js, payload):
    run = subprocess.run(["node", "--input-type=module", "-e", js], input=json.dumps(payload), capture_output=True,
                         text=True, check=True)
    return json.loads(run.stdout)


# crits: false in the parity call below - the Python engine has no crits
CASES = [
    # weapon, two hands?, guard, maneuver, trigger, aimed zone, defender armour, defender conditions, dice
    ("longsword", True, "half_sword", "Half-Sword Thrust", "always", None, ["Heavy_Medium"], [], [90, 10]),
    ("longsword", True, "half_sword", "Half-Sword Thrust", "always", None, ["Light_Medium"], [60, 40], ),
    ("longsword", True, "half_sword", "Absetzen", "after_parry", None, ["Heavy_Medium"], [], [80, 20]),
    ("longsword", True, "vom_tag", "Mordhau", "after_block", None, ["Heavy_Medium"], [], [80, 20]),
    ("longsword", True, "vom_tag", "Zwerchhau", "always", None, ["Light_Light"], [], [70, 30]),
    ("longsword", True, "vom_tag", "Krumphau", "always", None, ["Light_Light"], [], [90, 10]),
    ("longsword", True, "wrath_guard", "Aimed Leg Strike", "always", "left_upper_leg", ["Light_Light"], [], [95, 5]),
    ("longsword", True, "wrath_guard", "Durchwechseln", "after_block", None, [], [], [70, 20]),
    ("longsword", True, "porta_di_ferro", "Break Thrust", "after_parry", None, ["Light_Light"], [], [90, 10, 5]),
    ("longsword", True, "porta_di_ferro", "Break Thrust", "after_parry", None, ["Light_Light"], [], [90, 10, 50]),
    ("longsword", True, "pflug", "Schielhau", "always", None, ["Heavy_Medium"], [], [90, 10]),
    ("longsword", True, "dente_di_zenghiaro", "Underhand Thrust", "always", None, ["Heavy_Medium"], [], [90, 10]),
    ("longsword", False, "half_sword", "Pommel Strike", "after_block", None, ["Heavy_Medium"], [], [90, 10]),
    ("longsword", False, "half_sword", "Pommel Strike", "always", None, ["Heavy_Medium"], [], [90, 10]),
    ("longsword", False, "vom_tag", "Thrust", "always", None, ["Heavy_Medium"], [], [90, 10]),
    ("longsword", False, "half_sword", "Aimed Head Strike", "always", "head", ["Light_Light"], [], [90, 10]),
    ("longsword", False, "vom_tag", "Disarm Attempt", "after_parry", None, [], [], [90, 10, 20]),
    ("longsword", False, "porta_di_ferro", "Unterhau", "after_parry", None, ["Light_Medium"], [], [80, 20]),
    ("messer", False, "vom_tag", "auto", "always", None, ["Heavy_Medium"], [], [90, 10]),
    ("mace", False, "high_guard", "Overhead Smash", "always", None, ["Heavy_Medium"], [], [80, 20]),
    ("mace", False, "high_guard", "Helm Ringer", "always", "head", ["Heavy_Medium"], [], [99, 5]),
    ("battle_axe", False, "low_guard", "Bearded Hook", "after_block", None, ["Light_Light"], [], [90, 10]),
    ("battle_axe", False, "low_guard", "Leg Chop", "always", "right_lower_leg", ["Light_Light"], [], [95, 5]),
    ("dagger", False, "mezana_porta_di_ferro", "Sottano Thrust", "always", None, ["Light_Medium"], [], [80, 20]),
    ("dagger", False, "sopramano", "Fendente Stab", "always", None, ["Heavy_Medium"], [], [80, 20]),
    ("dagger", False, "posta_longa", "Arm Bind", "after_block", None, [], [], [90, 10, 1]),
]


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_foundry_maneuvers_match_python_engine(built):
    conds_in = [
        ([], []),
        ([{"type": "lose_next_maneuver", "value": 1, "duration": "next"}], []),
        ([{"type": "limb_disabled", "zone": "right_lower_arm", "value": 10, "duration": "fight"}],
         [{"type": "unbalanced", "value": 10, "duration": "next"}, {"type": "counter_defense", "value": 3, "duration": "next"}]),
        ([], [{"type": "shield_stripped", "value": 1, "duration": "next"},
              {"type": "limb_disabled", "zone": "left_lower_leg", "value": 10, "duration": "fight"}]),
    ]
    cases = []
    for i, c in enumerate(CASES):
        w, two, guard, man, trig, aim, arm, dice = c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[-1]
        if len(c) == 8:   # a case written without defender conditions
            dice = c[7]
        for dfn in ("Parry", "Block"):
            a_conds, d_conds = conds_in[(i + (dfn == "Block")) % len(conds_in)]
            cases.append({"w": w, "two": two, "guard": guard, "man": man, "trig": trig, "aim": aim, "arm": arm,
                          "dice": dice, "dfn": dfn, "ac": a_conds, "dc": d_conds})
    js = ("import * as C from %s; import fs from 'node:fs'; const IN = JSON.parse(fs.readFileSync(0, 'utf8'));"
          "console.log(JSON.stringify(IN.cases.map(c => {"
          " const w = IN.weapons[c.w], dw = IN.weapons.messer; const o = {twoHanded: c.two};"
          " const ag = C.guardInfo(w, c.guard, o); const dg = C.guardInfo(dw, 'wrath_guard');"
          " return C.resolveAttack({weaponSkill: 30, dexterity: 30, weapon: w, guard: ag, twoHanded: c.two,"
          "   maneuver: c.man, conditions: c.ac},"
          "  {dexterity: 30, guard: dg, defense: c.dfn.toLowerCase(), shieldEquipped: true, blockMultiplier: 1.1,"
          "   hasWeapon: true, armor: c.arm.map(t => IN.armor[t + '.standard']), conditions: c.dc},"
          "  {attack: c.dice[0], defense: c.dice[1], disarm: c.dice[2]},"
          "  {aimedZone: c.aim, trigger: c.trig, crits: false}); })))") % json.dumps("file://" + RULES_MJS)
    got = _node(js, {"cases": cases, "weapons": built["weapons"], "armor": built["armor"]})
    used = set()
    for c, r in zip(cases, got):
        att = _fighter(c["w"], [], not c["two"], c["guard"], maneuver=None if c["man"] == "auto" else c["man"],
                       trigger=c["trig"], aimed_zone=c["aim"], conditions=c["ac"])
        if not c["two"]:
            att["grip"] = "one_hand"
        dfd = _fighter("messer", c["arm"], True, "wrath_guard", conditions=c["dc"])
        py = CombatEngine().attack_roll(att, dfd, rng=FixedRng(c["dice"], c["dfn"]))
        where = f"{c} -> js {r}"
        assert py["maneuver"] == r["maneuver"], where
        assert (py["atk_total"], py["def_total"], py["hit"]) == (r["attackTotal"], r["defenseTotal"], r["hit"]), where
        assert py["stamina_spent"] == r["attackerStamina"], where
        assert py["aimed_penalty"] == r["aimedPenalty"], where
        assert py["attacker_conditions"] == r["attackerConditions"], where
        assert py["defender_conditions"] == r["defenderConditions"], where
        assert bool(py["defender_disarmed"]) == r["defenderDisarmed"], where
        if py["hit"]:
            assert (py["damage"], py["absorbed"], py["damage_type"], py["zone"]) == (
                r["damage"], r["armor"], r["damageType"], r["zone"]), where
        if r["maneuver"]:
            used.add(r["maneuver"])
    # the maneuvers that let a sword threaten plate are among those resolved
    assert {"Half-Sword Thrust", "Pommel Strike", "Mordhau", "Absetzen"} <= used
    assert len(used) >= 15


def test_built_longsword_carries_its_two_hand_maneuvers(built):
    ls = built["weapons"]["longsword"]
    one = {m["name"] for m in ls["rules"]["maneuvers"]}
    two = {m["name"] for m in ls["rules"]["two_hand_maneuvers"]}
    assert "Pommel Strike" in one and "Half-Sword Thrust" not in one
    assert {"Half-Sword Thrust", "Mordhau", "Absetzen", "Zwerchhau"} <= two
    assert two == {m["name"] for m in CT.MANEUVERS["2H_sword"]}
    assert "two_hand_maneuvers" not in built["weapons"]["mace"]["rules"]


def test_over_limit_is_the_repo_rule():
    src = open(os.path.join(ROOT, "scripts", "character.py"), encoding="utf-8").read()
    m = re.search(r"self\.stamina <= -(\d+(?:\.\d+)?) \* self\.max_stamina", src)
    assert m, "scripts/character.py check_stamina_state over-limit rule not found"
    assert "One final action before collapse" in src and "collapses from exhaustion" in src
    turn = open(TURN_MJS, encoding="utf-8").read()
    assert f"stamina_collapse_fraction: {m.group(1)}," in turn
    zz = load("combat_rules.json")["zone_hp"]["collapse"]["zones_at_zero"]
    assert f"zones_at_zero_collapse: {zz}," in turn


def test_pain_and_cripple_numbers_are_the_rules_files():
    cr = load("combat_rules.json")
    text = open(RULES_MJS, encoding="utf-8").read()
    pp = cr["pain_penalties"]
    assert f"partial: {pp['partial']}," in text and f"crippled: {pp['crippled']}," in text
    assert f"stacking: {str(pp['stacking']).lower()}," in text
    assert f"blunt_pain_mult: {load('damage_types.json')['blunt']['pain_mult']}," in text
    assert "-20% parry" in cr["aimed_attack"]["cripple_rules"]["arm"]["on_disable"]
    assert "no_two_handed" in cr["aimed_attack"]["cripple_rules"]["arm"]["on_disable"]
    assert "crippled_arm_parry_mult: 0.8," in text
    caps = load("weapon_perks.json")["_caps"]
    assert f"aim_relief_cap: {caps['aim_relief']}," in text and f"counter_defense_cap: {caps['defense']}," in text
    health = open(os.path.join(ROOT, "scripts", "combat_health.py"), encoding="utf-8").read()
    assert "current < initial * 0.5" in health and "partial_below: 0.5," in text


def test_maneuver_access_follows_class_tags():
    tags = load("class_tags.json")["tags"]
    cls = {}
    for f in glob.glob(os.path.join(ROOT, "rules", "classes", "*.json")):
        if f.endswith("template.json"):
            continue
        for k, v in json.load(open(f, encoding="utf-8-sig")).items():
            if isinstance(v, dict) and k not in ("meta", "integration"):
                cls[k] = set(tags.get(k, [])) | set(v.get("role_tags") or [])
    for k, t in tags.items():
        cls.setdefault(k, set(t))
    full, never = {"martial", "melee", "brute", "tank", "striker"}, {"caster", "veil_bound"}
    # owner t19u: ogres never get the common maneuvers, whatever their tags say (their own live in rules/classes/ogre_*.json)
    ogres = sorted(k for k, t in cls.items() if k.startswith("Ogre_"))
    assert len(ogres) >= 5 and all(cls[k] & full for k in ogres)
    want = sorted(k for k, t in cls.items() if t & full and not t & never and not k.startswith("Ogre_"))
    text = open(TURN_MJS, encoding="utf-8").read()
    m = re.search(r"FULL_MANEUVER_CLASSES = \[(.*?)\];", text, re.S)
    assert sorted(re.findall(r'"(\w+)"', m.group(1))) == want
    assert {"Crusader_Knight", "Warrior", "Outlaw_Mercenary_Warrior", "Knight"} <= set(want)
    assert not {"Mage", "Veil_Sorceress", "Cleric"} & set(want)
    assert not set(ogres) & set(want)
    assert not any("Ogre" in k for k in re.findall(r'"(\w+)"', m.group(1)))
    assert "isOgre" in text and 'race: actor?.system?.details?.race' in open(os.path.join(MOD, "combat.mjs"), encoding="utf-8").read()


def test_round_modules_never_touch_hidden_stats_or_active_holy_things():
    for f in ("turn-rules.mjs", "turn.mjs", "combat.mjs", "combat-rules.mjs"):
        code = open(os.path.join(MOD, f), encoding="utf-8").read()
        body = "\n".join(l for l in code.splitlines() if not l.lstrip().startswith(("//", "*", "/**")))
        for word in ("virtue", "piety", "faith", "corruption", "stress", "reputation", "suspicion", "stain",
                     "rule_ward", "holy_fury", "smite", "consecrat"):
            assert word not in body.lower(), (f, word)
