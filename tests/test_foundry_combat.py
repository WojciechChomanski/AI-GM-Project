"""Foundry melee combat (foundry/system/breath-and-the-veil/module/combat-rules.mjs) gives the same attack, defence,
hit and damage numbers as scripts/combat_engine.py CombatEngine.attack_roll for the same dice, and the combat-test
actors (Ser Caldran Vael and three bandits) are legal and carry no hidden stats. Parity test needs `node`."""
import itertools
import json
import os
import shutil
import subprocess
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_foundry_packs as B  # noqa: E402
import combat_engine  # noqa: E402
import combat_techniques as CT  # noqa: E402
from combat_engine import CombatEngine  # noqa: E402

RULES_MJS = os.path.join(ROOT, "foundry", "system", "breath-and-the-veil", "module", "combat-rules.mjs")
CHARS = os.path.join(ROOT, "rules", "characters")
BANDITS = ["bandit_cutthroat.json", "bandit_axeman.json", "bandit_swordsman.json"]


class FixedRng:
    """randint returns the queued dice in order; choice returns the asked defence (engine picks it at random)."""

    def __init__(self, dice, defence):
        self.dice, self.defence = list(dice), defence

    def randint(self, a, b):
        return self.dice.pop(0)

    def choice(self, seq):
        return self.defence


def _fighter(weapon, armor, shield, stance):
    return {"name": "X", "race": "Human", "gender": "Male", "total_hp": 100, "max_stamina": 100, "armor_weight": 0,
            "inventory_weight": 0, "shield_equipped": shield, "weapon_equipped": True, "weapon": weapon,
            "armor": armor, "stance": stance, "maneuver": False, "dexterity": 30, "weapon_skill": 30}


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp("packs")
    B.build(str(out))
    load = lambda pack: [json.loads(p.read_text(encoding="utf-8")) for p in (out / pack).iterdir() if not B.is_folder(json.loads(p.read_text(encoding="utf-8")))]  # noqa: E731
    return {"weapons": {d["system"]["source_id"]: d["system"] for d in load("weapons")},
            "armor": {d["system"]["source_id"]: d["system"] for d in load("armor")},
            "actors": {d["name"]: d for d in load("actors")}}


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_foundry_attack_matches_python_engine(built):
    weapons = ["longsword", "arming_sword", "messer", "mace", "battle_axe", "dagger", "spear"]
    armors = [[], ["Light_Light"], ["Light_Medium"], ["Heavy_Medium"], ["Light_Light", "Heavy_Medium"]]
    stances = ["neutral", "offensive", "defensive"]
    defences = ["Parry", "Block", "Dodge"]
    # crits: false below - the Python engine has no crits; they are covered in tools/combat.test.mjs
    dice = [(50, 50), (95, 5), (20, 80), (61, 60), (1, 100)]
    cases = []
    for i, (w, arm, st, dfn, (ra, rd)) in enumerate(itertools.product(weapons, armors, stances, defences, dice)):
        if i % 3:                              # a third of the grid is plenty and keeps the test fast
            continue
        cases.append({"w": w, "dw": weapons[(i // 7) % len(weapons)], "arm": arm, "st": st, "dst": stances[(i // 3) % 3],
                      "dfn": dfn, "ra": ra, "rd": rd, "shield": w in ("longsword", "arming_sword", "messer", "mace")})
    # longsword in two hands (no shield): the full 2H_sword guard set
    for st, (ra, rd) in itertools.product(stances, dice):
        cases.append({"w": "longsword", "dw": "messer", "arm": ["Light_Heavy"], "st": st, "dst": "neutral",
                      "dfn": "Parry", "ra": ra, "rd": rd, "shield": False})
    js = ("import * as C from %s; import fs from 'node:fs'; const IN = JSON.parse(fs.readFileSync(0, 'utf8'));"
          "const cs = IN.cases, W = IN.weapons, A = IN.armor;"
          "console.log(JSON.stringify(cs.map(c => {"
          " const w = W[c.w], dw = W[c.dw];"
          " const o = {twoHanded: C.usesTwoHandGuards(w, {shieldEquipped: c.shield, grip: 'two_hands'})};"
          " const ag = C.guardInfo(w, C.guardForStance(w, c.st, o), o); const dg = C.guardInfo(dw, C.guardForStance(dw, c.dst));"
          " const r = C.resolveAttack({weaponSkill: 30, dexterity: 30, weapon: w, guard: ag},"
          "  {dexterity: 30, guard: dg, defense: c.dfn.toLowerCase(), shieldEquipped: true, blockMultiplier: 1.1,"
          "   hasWeapon: true, armor: c.arm.map(t => A[t + '.standard'])}, {attack: c.ra, defense: c.rd}, {crits: false});"
          " return {ag: ag.id, dg: dg.id, r}; })))") % json.dumps("file://" + RULES_MJS)
    stdin = json.dumps({"cases": cases, "weapons": built["weapons"], "armor": built["armor"]})
    run = subprocess.run(["node", "--input-type=module", "-e", js], input=stdin, capture_output=True, text=True,
                         check=True)
    got = json.loads(run.stdout)
    hits = blocked = 0
    for c, g in zip(cases, got):
        att = _fighter(c["w"], [], c["shield"], g["ag"])
        dfd = _fighter(c["dw"], c["arm"], True, g["dg"])
        py = CombatEngine().attack_roll(att, dfd, rng=FixedRng([c["ra"], c["rd"]], c["dfn"]))
        r = g["r"]
        where = f"{c} -> js {r}"
        assert (py["atk_total"], py["def_total"], py["hit"]) == (r["attackTotal"], r["defenseTotal"], r["hit"]), where
        assert py["stance"] == g["ag"] and py["defender_stance"] == g["dg"], where
        assert py["stamina_spent"] == r["attackerStamina"], where
        assert py["armor_piercing"] == r["armorPiercing"], where
        if py["hit"]:
            hits += 1
            assert (py["damage"], py["absorbed"], py["damage_type"]) == (r["damage"], r["armor"], r["damageType"]), where
        blocked += c["dfn"] == "Block"
    assert hits > 20 and blocked > 10
    assert {g["ag"] for c, g in zip(cases, got) if c["w"] == "longsword" and not c["shield"]} <= set(
        CT.GUARD_SETS["2H_sword"]["stances"])


def test_block_multiplier_default_is_the_engine_shield_bonus():
    class D:
        shield_equipped, abilities = True, {}
    assert combat_engine.block_bonus(D()) == pytest.approx(1.10)
    text = open(RULES_MJS, encoding="utf-8").read()
    assert "default_block_multiplier: 1.10" in text
    assert f"armor_piercing: {CT.AP_VALUE}," in text
    assert f"guard_change_stamina: {CT.GUARD_CHANGE_COST}," in text


def test_combat_rules_never_mention_hidden_stats_or_breath_triggers():
    code = open(RULES_MJS, encoding="utf-8").read()
    body = "\n".join(l for l in code.splitlines() if not l.lstrip().startswith("//"))
    for word in ("virtue", "piety", "faith", "corruption", "stress", "reputation", "holy", "smite", "consecrat"):
        assert word not in body.lower(), word
    glue = open(os.path.join(os.path.dirname(RULES_MJS), "combat.mjs"), encoding="utf-8").read()
    gbody = "\n".join(l for l in glue.splitlines() if not l.lstrip().startswith("//"))
    for word in ("virtue", "piety", "faith", "corruption", "stress", "reputation", "smite", "consecrat"):
        assert word not in gbody.lower(), word


def test_knight_kit_is_legal_and_from_repo_data():
    d = json.load(open(os.path.join(CHARS, "Ser_Caldran_Vael.json"), encoding="utf-8"))
    W = CT.WEAPONS
    ck = json.load(open(os.path.join(ROOT, "rules", "classes", "crusader_knight.json"), encoding="utf-8"))["Crusader_Knight"]
    assert (d["race"], d["gender"], d["class"]) == ("Human", "Male", "Crusader_Knight")
    assert d["weapon"] == "longsword" and W["longsword"]["damage_types"] == ["slashing", "piercing"]
    assert d["sidearms"] == ["mace"] and W["mace"]["armor_piercing"] and W["mace"]["damage_type"] == "blunt"
    assert {"sword_1h", "mace"} <= set(ck["proficiencies"]["weapons"])
    assert d["shield"] in ck["proficiencies"]["shields"]
    assert d["pack"] in {e["id"] for e in json.load(open(os.path.join(ROOT, "rules", "inventory.json")))["backpacks"]["items"]}
    abilities = json.dumps(ck.get("abilities", {}))
    assert "Consecrated_Strike" in abilities and '"Smite"' not in abilities and '"Divine_Surge"' not in abilities


def test_bandits_are_plain_light_armoured_humans_the_engine_can_fight():
    armors = json.load(open(os.path.join(ROOT, "rules", "armors.json"), encoding="utf-8"))
    shields = json.load(open(os.path.join(ROOT, "rules", "shields.json"), encoding="utf-8"))["shields"]
    for fn in BANDITS:
        d = json.load(open(os.path.join(CHARS, fn), encoding="utf-8"))
        assert d["race"] == "Human" and d["weapon"] in CT.WEAPONS
        assert all(a in armors and a.startswith("Light_") for a in d["armor"])
        assert not d.get("shield") or d["shield"] in shields
        assert not list(_hidden(d)), fn
        r = CombatEngine().attack_roll(dict(d, maneuver=False), dict(d, maneuver=False))
        assert "hit" in r


def test_actors_pack_has_knight_and_bandits_without_hidden_stats(built):
    acts = built["actors"]
    assert set(acts) == {"Ser Caldran Vael", "Bandit Cutthroat", "Bandit Axeman", "Bandit Swordsman"}
    for a in acts.values():
        assert not list(_hidden(a)), a["name"]
        blob = json.dumps(a)
        for word in ('"hidden"', "secret_traumas", "gm_notes", "rule_of_life", "stain"):
            assert word not in blob, (a["name"], word)
    k = acts["Ser Caldran Vael"]
    names = sorted(i["system"]["source_id"] for i in k["items"] if i["type"] in ("weapon", "gear"))
    assert names == ["heater", "longsword", "mace", "travellers_backpack"]
    assert k["system"]["combat"]["shield_equipped"] and k["system"]["combat"]["grip"] == "one_hand"
    for name in ("Bandit Cutthroat", "Bandit Axeman", "Bandit Swordsman"):
        b = acts[name]
        assert b["type"] == "npc" and b["prototypeToken"]["actorLink"] is False
        assert b["system"]["resources"]["hp"]["max"] == 100


def _hidden(node):
    if isinstance(node, dict):
        for k, v in node.items():
            if B.HIDDEN_KEY.match(str(k)) or k in ("hidden", "secret_traumas", "gm_notes"):
                yield k
            yield from _hidden(v)
    elif isinstance(node, list):
        for v in node:
            yield from _hidden(v)
