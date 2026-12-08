"""Ser Caldran Vael as a ready Human male Crusader Knight (one-shot character): loads with the repo's own loader and
creation rules, starts with full passive Breath, keeps the hidden block out of the Foundry Actors pack."""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_foundry_packs as B  # noqa: E402
import character_loader  # noqa: E402
import creation  # noqa: E402
import knight  # noqa: E402
import rule_of_life  # noqa: E402
import witch_hunters  # noqa: E402
from combat_engine import CombatEngine  # noqa: E402

FILE = os.path.join(ROOT, "rules", "characters", "Ser_Caldran_Vael.json")


def raw():
    return json.load(open(FILE, encoding="utf-8"))


def load():
    return character_loader.CharacterLoader().load_character_from_json(FILE)


def test_is_human_male_crusader_knight_with_existing_ids():
    d = raw()
    assert (d["race"], d["gender"], d["class"]) == ("Human", "Male", "Crusader_Knight")
    assert d["weapon"] in json.load(open(os.path.join(ROOT, "rules", "weapons.json")))
    assert d["shield"] in json.load(open(os.path.join(ROOT, "rules", "shields.json")))["shields"]
    armors = json.load(open(os.path.join(ROOT, "rules", "armors.json")))
    assert all(a in armors for a in d["armor"])
    ck = character_loader.find_class("Crusader_Knight")
    assert d["weapon"] and d["shield"] in ck["proficiencies"]["shields"]
    assert d["background"] in json.load(open(os.path.join(ROOT, "rules", "backgrounds.json")))


def test_loader_numbers_match_the_foundry_sheet_formula():
    c = load()
    assert c.class_name == "Crusader_Knight" and c.race == "Human" and c.gender == "Male"
    assert (c.strength, c.toughness) == (47, 45)      # Human male 35/35 + class 12/10 (same as character.test.mjs)
    assert c.total_hp == 115 and c.max_stamina == 110
    assert "Consecrated_Strike" in c.abilities or "Smite" in c.abilities  # follows whichever class file is on disk


def test_creation_points_and_skills_are_legal():
    d = raw()
    cr = d["creation"]
    r = creation.create_character("Human", "Male", flaws=cr["flaw_levels"], talents=(), advantages=cr["advantages"] | {t: None for t in d["talents"]},
                                  class_name="Crusader_Knight", skills=cr["skill_picks"], background=d["background"])
    assert r["errors"] == [], r["errors"]
    assert r["cp_left"] == 0 and r["cp_total"] == 9
    assert set(r["skills"]) == set(d["progression"]["skills"])


def test_hidden_block_loads_into_backend_and_breath_is_full():
    c = load()
    assert (c.virtue, c.piety, c.corruption_level) == (75, 72, 5)
    assert not rule_of_life.caps_breath_at_dim(c)
    assert knight.breath_state_for(c) == "full"
    assert c.progression["order"]["path"] == "crusader_knight" and c.progression["order"]["class_tier"] == 4


def test_new_grave_sin_or_broken_vow_caps_breath_at_dim():
    c = load()
    rule_of_life.record_sin(c, "theft")
    assert rule_of_life.caps_breath_at_dim(c)
    assert knight.breath_state_for(c) == "dim"
    c = load()
    rule_of_life.record_sin(c, "vice_drunkenness")      # venial: Rule keeps Breath, stain only
    assert knight.breath_state_for(c) in ("full", "dim")
    assert not rule_of_life.open_stains(c, "grave")


def _attack(target_tags, corrupted=False):
    c = load()
    me = {"name": c.name, "race": "Human", "gender": "Male", "total_hp": c.total_hp, "max_stamina": 110, "armor_weight": 0,
          "inventory_weight": 10, "shield_equipped": False, "weapon_equipped": True, "weapon": "longsword",
          "armor": ["Heavy_Medium"], "strength": c.strength, "weapon_skill": 90, "class_name": "Crusader_Knight",
          "virtue": c.virtue, "piety": c.piety, "corruption_level": c.corruption_level, "grip": "two_hands",
          "progression": c.progression, "talents": c.talents}
    foe = {"name": "Foe", "race": "Human", "total_hp": 60, "max_stamina": 50, "armor_weight": 0, "inventory_weight": 0,
           "shield_equipped": False, "weapon_equipped": False, "weapon": None, "armor": [], "creature_tags": list(target_tags),
           "corrupted": corrupted}
    return CombatEngine().attack_roll(me, foe)


def test_breath_answers_only_valid_targets():
    import random
    random.seed(7)
    hits = [r for r in (_attack(["abomination", "undead"]) for _ in range(40)) if r["hit"]]
    assert hits and all(h["breath_gm_only"]["state"] == "full" for h in hits)
    assert all(h["breath_gm_only"].get("bypass_undying") for h in hits)
    assert witch_hunters.breath_may_trigger({"tags": ["abomination", "undead"]})
    for tags in (["human"], ["sorceress"], ["ordinary_sinner"]):
        assert not witch_hunters.breath_may_trigger({"tags": tags})
        hits = [r for r in (_attack(tags) for _ in range(40)) if r["hit"]]
        assert hits and all(not h["breath_gm_only"].get("bypass_undying") for h in hits)


def test_actors_pack_has_the_knight_and_no_hidden_data(tmp_path):
    counts = B.build(str(tmp_path))
    assert counts["actors"] == 4  # the knight plus the three combat-test bandits
    docs = [json.loads(p.read_text(encoding="utf-8")) for p in (tmp_path / "actors").iterdir()]
    doc = next(d for d in docs if d["name"] == "Ser Caldran Vael")
    assert doc["name"] == "Ser Caldran Vael" and doc["type"] == "character"
    s = doc["system"]
    assert s["details"]["class_name"] == "Crusader_Knight" and s["resources"]["hp"]["max"] == 115
    assert s["attributes"]["strength"] == {"value": 47, "max": 50}
    kinds = {i["type"] for i in doc["items"]}
    assert {"race", "gender", "class", "weapon", "armor", "gear", "talent", "flaw", "advantage", "skill"} <= kinds
    blob = json.dumps(doc, ensure_ascii=False)
    for word in ("\"hidden\":", "secret_traumas", "murder_christian", "rule_of_life", "stain", "gm_notes", "Silver Scale", "village"):
        assert word not in blob, word
    for e in [doc] + doc["items"]:
        assert not list(_hidden(e.get("system", {})))


def _hidden(node):
    if isinstance(node, dict):
        for k, v in node.items():
            if B.HIDDEN_KEY.match(k):
                yield k
            yield from _hidden(v)
    elif isinstance(node, list):
        for v in node:
            yield from _hidden(v)


def test_builder_refuses_a_hidden_key():
    import pytest
    with pytest.raises(ValueError):
        B.assert_no_hidden({"system": {"details": {"virtue": 75}}})
    with pytest.raises(ValueError):
        B.assert_no_hidden({"hidden": {}})
