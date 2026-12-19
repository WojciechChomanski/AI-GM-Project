"""Directional armor coverage tests (Armory v1 locked rules):
- Front-only armor protects front hits and gives 0 protection against back hits.
- Back-only armor protects back hits and gives 0 protection against front hits.
- Helmet / head coverage always covers the entire head front and back.
- Undirected armor continues to protect both front and back.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))

import combat_techniques as CT
from combat_engine import CombatEngine
from armor_system import ArmorPiece, armor_vs_aimed, armor_vs_spread


class FixedRng:
    def __init__(self, attack=90, defense=10, choice="Parry"):
        self._rolls = [attack, defense]
        self._choice = choice

    def randint(self, a, b):
        return self._rolls.pop(0) if self._rolls else 50

    def choice(self, seq):
        return self._choice


def test_combat_techniques_directional_coverage():
    front_bp = {
        "name": "Front Breastplate",
        "coverage": ["chest", "stomach"],
        "coverage_sides": {"chest": "front", "stomach": "front"},
        "armor_rating": {"slashing": 11, "piercing": 8, "blunt": 5},
    }
    back_plate = {
        "name": "Backplate",
        "coverage": ["chest"],
        "direction": "back",
        "armor_rating": {"slashing": 9, "piercing": 6, "blunt": 4},
    }
    helmet = {
        "name": "Helm",
        "coverage": ["head"],
        "coverage_sides": {"head": "front"},
        "armor_rating": {"slashing": 14, "piercing": 10, "blunt": 7},
    }

    assert CT.raw_armor([front_bp], "slashing", "chest", hit_side="front") == 11
    assert CT.raw_armor([front_bp], "slashing", "chest", hit_side="back") == 0
    assert CT.effective_armor([front_bp], "slashing", "chest", hit_side="front") == 11
    assert CT.effective_armor([front_bp], "slashing", "chest", hit_side="back") == 0
    assert CT.raw_armor([front_bp], "slashing", None, hit_side="front") == 11
    assert CT.raw_armor([front_bp], "slashing", None, hit_side="back") == 0

    assert CT.raw_armor([back_plate], "slashing", "chest", hit_side="back") == 9
    assert CT.raw_armor([back_plate], "slashing", "chest", hit_side="front") == 0

    # Helmet always covers entire head front and back
    assert CT.raw_armor([helmet], "slashing", "head", hit_side="front") == 14
    assert CT.raw_armor([helmet], "slashing", "head", hit_side="back") == 14


def test_combat_engine_front_only_armor_vs_front_and_back_hits():
    eng = CombatEngine()
    front_bp = {
        "name": "Front Breastplate",
        "coverage": ["chest", "stomach"],
        "coverage_sides": {"chest": "front", "stomach": "front"},
        "armor_rating": {"slashing": 11, "piercing": 8, "blunt": 5},
        "weight": 12.6,
        "stamina_penalty": 9,
    }
    attacker = {
        "name": "Attacker",
        "race": "Human",
        "total_hp": 100,
        "max_stamina": 100,
        "armor_weight": 0,
        "inventory_weight": 0,
        "shield_equipped": False,
        "weapon_equipped": True,
        "weapon": "longsword",
        "armor": [],
        "weapon_skill": 60,
        "dexterity": 40,
        "aimed_zone": "chest",
        "damage_type": "slashing",
    }
    defender = {
        "name": "Defender",
        "race": "Human",
        "total_hp": 100,
        "max_stamina": 100,
        "armor_weight": 0,
        "inventory_weight": 0,
        "shield_equipped": False,
        "weapon_equipped": True,
        "weapon": "longsword",
        "armor": [front_bp],
        "dexterity": 20,
    }

    front_res = eng.attack_roll(attacker, defender, weapon_damage=16, rng=FixedRng(), hit_side="front")
    back_res = eng.attack_roll(attacker, defender, weapon_damage=16, rng=FixedRng(), hit_side="back")

    assert front_res["hit"] is True
    assert back_res["hit"] is True
    assert front_res["absorbed"] == 11
    assert back_res["absorbed"] == 0
    assert back_res["damage"] > front_res["damage"]


def test_armor_system_piece_directional_coverage():
    bp = ArmorPiece(
        name="Front Breastplate",
        coverage=["chest", "stomach"],
        armor_rating={"slashing": 11, "piercing": 8, "blunt": 5},
        stamina_penalty=9,
        max_durability=48,
        weight=12.6,
        coverage_sides={"chest": "front", "stomach": "front"},
    )
    helm = ArmorPiece(
        name="Sallet",
        coverage=["head"],
        armor_rating={"slashing": 12, "piercing": 9, "blunt": 6},
        stamina_penalty=0,
        max_durability=40,
        weight=3.0,
        coverage_sides={"head": "front"},
    )

    aimed_front = armor_vs_aimed([bp], "chest", 15, "slashing", hit_side="front")
    aimed_back = armor_vs_aimed([bp], "chest", 15, "slashing", hit_side="back")
    assert aimed_front["protection"] == 11
    assert aimed_front["absorbed"] == 11
    assert aimed_back["protection"] == 0
    assert aimed_back["absorbed"] == 0

    spread_front = armor_vs_spread([bp], 15, "slashing", hit_side="front")
    spread_back = armor_vs_spread([bp], 15, "slashing", hit_side="back")
    assert spread_front["protection"] > 0
    assert spread_back["protection"] == 0

    # Helmet covers head front AND back
    assert armor_vs_aimed([helm], "head", 15, "slashing", hit_side="front")["protection"] == 12
    assert armor_vs_aimed([helm], "head", 15, "slashing", hit_side="back")["protection"] == 12
