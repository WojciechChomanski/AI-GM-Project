"""Ogres never get the common weapon maneuvers of rules/weapon_maneuvers.json (owner t19u Foundry, t20u backend).
Code: scripts/combat_techniques.py is_ogre / valid_maneuvers / choose_maneuver, scripts/combat_engine.py attack_roll
and POST /combat/attack. Martial humans, dwarves and elves keep them. The ogres' own abilities
(rules/classes/ogre_*.json, rules/ogre_hunger.json) are not touched or implemented here."""
import base64
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))

import combat_engine as CE
import combat_techniques as CT
from maneuver_engine import ManeuverEngine
from maneuver_handler import ManeuverHandler

HIDDEN = ("faith", "virtue", "piety", "holy_fury", "corruption", "stress", "reputation", "suspicion", "stain", "rule_ward")


class R:
    def __init__(self, *v):
        self.v = list(v)

    def randint(self, a, b):
        return self.v.pop(0) if self.v else 50

    def choice(self, seq):
        return "Parry"


def fighter(weapon, race="Human", **kw):
    d = dict(name="F", race=race, total_hp=100, max_stamina=100, armor_weight=0, inventory_weight=0, shield_equipped=False,
             weapon_equipped=True, weapon=weapon, armor=[], weapon_skill=40)
    d.update(kw)
    return d


def foe():
    return fighter("dagger", armor=["Light_Light"])


def attack(att, dfn=None):
    return CE.engine.attack_roll(att, dfn or foe(), rng=R(99, 1))


# --- the data: the ogre's own large weapon really has common maneuvers on its guard set ---------------------------
def test_native_ogre_claymore_has_common_maneuvers_on_the_weapon_side():
    w = CT.WEAPONS["ogre_claymore"]
    assert w["size_class"] == "large" and w["guard_set"] == "2H_sword"
    assert CT.maneuvers_for(w)                       # weapon data is unchanged: exporters still list them


def test_is_ogre_detection():
    assert CT.is_ogre("Ogre") and CT.is_ogre(" ogre ") and CT.is_ogre({"race": "Ogre"})
    assert CT.is_ogre({"race": "Human", "class_name": "Ogre_Brute"})            # class id alone is enough
    assert CT.is_ogre({"race": "", "class_name": "ogre_flesh_eater"})
    assert CT.is_ogre(CE.Combatant(fighter("ogre_claymore", race="Ogre")))
    for who in ("Human", "Dwarf", "Elf", {"race": "Human", "class_name": "Crusader_Knight"}, {"race": "Dwarf"}, None,
                {"race": "Elf", "class_name": "Ogreish"}, ""):
        assert not CT.is_ogre(who), who


# --- the engine ---------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("stance", ["half_sword", "vom_tag", "wrath_guard", "ochs"])
def test_ogre_with_native_large_weapon_gets_no_auto_maneuver(stance):
    # before the fix: Half-Sword Thrust / Krumphau were picked automatically
    r = attack(fighter("ogre_claymore", race="Ogre", strength=60, mass=600, stance=stance))
    assert r["maneuver"] is None
    assert r["maneuver_note"] == "none"              # nothing asked for, nothing picked
    assert r["effects"] == [] or all("maneuver" not in str(e).lower() for e in r["effects"])


@pytest.mark.parametrize("asked", ["Half-Sword Thrust", "Pommel Strike", "Krumphau", "thrust", "nonsense"])
def test_ogre_cannot_request_a_common_maneuver(asked):
    r = attack(fighter("ogre_claymore", race="Ogre", strength=60, mass=600, stance="half_sword", maneuver=asked,
                       trigger="after_block"))
    assert r["maneuver"] is None and r["maneuver_note"] == CT.OGRE_NOTE


def test_ogre_class_id_alone_is_enough_and_class_less_ogre_race_alone_too():
    by_class = attack(fighter("ogre_claymore", race="Human", class_name="Ogre_Ravager", stance="half_sword", strength=70, mass=600))
    assert by_class["maneuver"] is None
    by_race = attack(fighter("ogre_claymore", race="ogre", stance="half_sword", strength=70, mass=600))
    assert by_race["maneuver"] is None


def test_ogre_loses_nothing_it_has_no_maneuver_to_lose():
    r = attack(fighter("ogre_claymore", race="Ogre", stance="half_sword", strength=70, mass=600,
                       conditions=[{"type": "lose_next_maneuver", "value": 1, "duration": "next"}]))
    assert r["maneuver"] is None
    assert r["attacker_conditions"] == [{"type": "lose_next_maneuver", "value": 1, "duration": "next"}]


def test_ogre_plain_attack_still_works_and_other_ogre_weapons_have_none():
    r = attack(fighter("ogre_claymore", race="Ogre", strength=60, mass=600, stance="half_sword"))
    assert "hit" in r and "damage" in r
    for k in ("ogre_mace", "ogre_forge_hammer", "ogre_rock_maul"):
        assert attack(fighter(k, race="Ogre", mass=600, strength=70))["maneuver"] is None


def test_ogre_with_medium_weapon_also_none_the_old_improvised_flag_did_not_stop_the_auto_pick():
    # racial_gear improvised no_maneuvers sets attacker maneuver None, which means "pick the best": the ogre rule is
    # what actually blocks it now.
    r = attack(fighter("greatsword", race="Ogre", mass=600, stance="half_sword"))
    assert r["maneuver"] is None


@pytest.mark.parametrize("race,weapon,stance,asked", [
    ("Human", "greatsword", "half_sword", None),
    ("Human", "longsword", "half_sword", "Half-Sword Thrust"),
    ("Human", "warhammer", "crater_maker", None),
    ("Elf", "longsword", "half_sword", "Half-Sword Thrust"),
    ("Dwarf", "warhammer", "crater_maker", "Crushing Blow"),
    ("Dwarf", "battle_axe", "high_guard", "Overhead Chop"),
])
def test_martial_humans_dwarves_and_elves_keep_their_maneuvers(race, weapon, stance, asked):
    kw = {"maneuver": asked} if asked else {}
    r = attack(fighter(weapon, race=race, stance=stance, strength=70, **kw))
    if r.get("refused"):
        pytest.skip(f"{race} {weapon} refused by racial gear: {r.get('message')}")
    assert r["maneuver"], (race, weapon, r["maneuver_note"])
    assert r["maneuver_note"] in ("chosen", "best valid")


def test_crusader_knight_human_still_gets_half_sword_thrust():
    r = attack(fighter("longsword", race="Human", class_name="Crusader_Knight", stance="half_sword",
                       maneuver="Half-Sword Thrust"))
    assert r["maneuver"] == "Half-Sword Thrust" and r["maneuver_note"] == "chosen"


# --- the legacy helpers take the attacker too ---------------------------------------------------------------------
def test_legacy_wrappers_block_ogres_and_keep_everyone_else():
    me, mh = ManeuverEngine(), ManeuverHandler()
    ogre = {"race": "Ogre"}
    assert me.get_available_maneuvers("2H_sword", "half_sword", attacker=ogre) == []
    assert me.select_maneuver("2H_sword", "half_sword", name="Half-Sword Thrust", attacker=ogre) is None
    assert mh.get_bonus_effects("2H_sword", "half_sword", "always", name="Half-Sword Thrust", attacker=ogre)["maneuver"] is None
    assert mh.get_applicable_maneuvers("2H_sword", "half_sword", "always", attacker=ogre) == []
    human = {"race": "Human"}
    assert me.select_maneuver("2H_sword", "half_sword", name="Half-Sword Thrust", attacker=human)["name"] == "Half-Sword Thrust"
    assert me.get_available_maneuvers("2H_sword", "half_sword")                      # no attacker: unchanged


# --- the endpoint: POST /combat/attack (scripts/combat_engine.py, the only route that resolves attacks) -------------
def _client():
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient
    return TestClient(CE.app)


def _auth():
    tok = base64.b64encode(f"{CE.USERNAME}:{CE.PASSWORD}".encode()).decode()
    return {"Authorization": f"Basic {tok}"}


def test_endpoint_needs_credentials_unchanged():
    assert _client().post("/combat/attack", json={}).status_code == 401


@pytest.mark.parametrize("asked", [None, "Half-Sword Thrust", "Krumphau"])
def test_endpoint_ogre_with_native_large_weapon_gets_no_common_maneuver(asked):
    att = fighter("ogre_claymore", race="Ogre", strength=60, mass=600, stance="half_sword")
    if asked:
        att["maneuver"] = asked
    res = _client().post("/combat/attack", headers=_auth(), json={"attacker": att, "defender": foe()})
    assert res.status_code == 200
    body = res.json()
    assert body["maneuver"] is None
    assert body["maneuver_note"] == (CT.OGRE_NOTE if asked else "none")


def test_endpoint_martial_human_still_gets_the_maneuver():
    att = fighter("longsword", race="Human", class_name="Crusader_Knight", stance="half_sword", maneuver="Half-Sword Thrust")
    res = _client().post("/combat/attack", headers=_auth(), json={"attacker": att, "defender": foe()})
    assert res.status_code == 200 and res.json()["maneuver"] == "Half-Sword Thrust"
    auto = fighter("greatsword", race="Human", stance="half_sword")
    res = _client().post("/combat/attack", headers=_auth(), json={"attacker": auto, "defender": foe()})
    assert res.json()["maneuver"]


def test_the_ogre_note_leaks_nothing_hidden():
    assert not any(h in CT.OGRE_NOTE.lower() for h in HIDDEN)


def test_only_one_backend_route_resolves_attacks():
    import re
    assert "/combat/attack" in {r.path for r in CE.app.routes}
    # chat_api.py needs an OpenAI key to import, so read its routes from the source
    text = open(os.path.join(os.path.dirname(__file__), "..", "chat_api.py"), encoding="utf-8").read()
    chat_paths = re.findall(r'^@app\.\w+\("([^"]+)"', text, re.M)
    assert chat_paths and not any("combat" in p or "attack" in p for p in chat_paths), chat_paths
    assert "attack_roll" not in text and "combat_engine" not in text
