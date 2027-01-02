"""Mapping of the ChatGPT art in systems/breath-and-the-veil/assets/ to game item ids.

Each entry: item id -> (primary source stem, [alternate stems], confidence, note).
Confidence: high = same item type; medium = same family, close look; low = best available, flagged for review.
Stand-in entries reuse an approved family picture under the item id (confidence 'stand-in').
Used by tools/convert_chatgpt_art.py.
"""

W = {  # weapons/icons/<stem>-icon.png ; ids are the keys of rules/weapons.json
    "arming_sword": ("arming-sword", ["arming-sword-02", "arming-sword-03"], "high", ""),
    "longsword": ("longsword", ["longsword-02"], "high", ""),
    "flamberge": ("flamberge", ["flamberge-on-stand"], "high", ""),
    "falchion": ("falchion", ["falchion-02"], "high", ""),
    "dagger": ("dagger", ["dagger-on-anvil", "dagger-on-anvil-02", "dagger-on-stand", "dagger-dark-background"], "high", ""),
    "mace": ("flanged-mace", ["flanged-mace-02", "flanged-mace-03", "flanged-mace-04"], "high", "flanged mace"),
    "morning_star": ("morningstar", [], "high", ""),
    "flail": ("flail", [], "high", ""),
    "halberd": ("halberd", ["halberd-03"], "high", ""),
    "glaive": ("glaive", [], "high", ""),
    "bardiche": ("bardiche", [], "high", ""),
    "spear": ("spear", [], "high", ""),
    "longbow": ("longbow", [], "high", ""),
    "recurve_bow": ("recurve-bow", [], "high", ""),
    "crossbow": ("crossbow", ["crossbow-on-anvil", "crossbow-on-anvil-02"], "high", ""),
    "quarterstaff": ("quarterstaff", [], "high", ""),
    "war_pick": ("war-pick", [], "high", ""),
    "shortsword": ("short-sword", [], "high", ""),
    "battle_axe": ("axe", ["dwarf-battle-axe", "dwarf-battle-axe-02", "dwarf-runic-hand-axe"], "high", "single-bit axe; the dwarf axes are alternates (dwarf style)"),
    "szabla": ("sabre-on-stand", [], "high", "curved sabre"),
    "mortuary_sword": ("basket-hilt-sabre", [], "medium", "basket-hilted broad blade"),
    "warhammer": ("war-hammer", ["war-hammer-02", "war-hammer-04", "maul", "maul-02"], "medium", "game has only a 2H warhammer; art shows 1H-style hammers, maul is an alternate"),
    "poleaxe": ("halberd-02", ["dwarf-poleaxe", "dwarf-poleaxe-02"], "medium", "axe, spike and beak on a pole"),
    "dane_axe": ("bearded-axe", [], "medium", "long-hafted bearded axe"),
    "arbalest": ("crossbow-on-anvil", ["crossbow-on-anvil-02"], "medium", "same crossbow family as crossbow, a different picture"),
    "gladius": ("sword", ["sword-02"], "medium", "broad leaf-shaped blade"),
    "throwing_axe": ("hatchet-02", ["hatchet-on-anvil"], "medium", "hatchet"),
    "francisca": ("hatchet", ["hatchet-on-anvil"], "medium", "hatchet"),
}
# Stand-ins approved by the owner: same picture reused under each item id.
# sling and atlatl have no art and no stand-in.
STANDINS = {
    **{k: "sabre-on-stand" for k in ["karabela", "hussar_szabla", "hungarian_hussar_sabre", "british_1796_sabre",
                                      "french_an_xi_sabre", "pallasch", "magyar_sabre", "avar_sabre", "shashka", "kilij"]},
    "walloon_sword": "basket-hilt-sabre",
    **{k: "longsword-02" for k in ["greatsword", "claymore", "zweihander", "montante", "spadone", "koncerz"]},
    "ulfberht_sword": "sword-02", "estoc": "sword-on-anvil", "messer": "falchion-02",
    **{k: "dagger-on-anvil" for k in ["rondel_dagger", "stiletto", "baselard", "bollock_dagger", "misericorde",
                                       "seax", "cinquedea", "yatagan", "qama"]},
    "lucerno_hammer": "war-hammer-03", "chekan": "flanged-mace-02", "horsemans_axe": "axe", "tabar": "hatchet-on-anvil",
    "lochaber_axe": "halberd-03", "bill": "halberd-03",
    "lance": "spear", "boar_spear": "spear", "javelin": "spear", "pilum": "spear",
    "improvised_club": "quarterstaff", "bo_staff": "quarterstaff",
}
for _k, _stem in STANDINS.items():
    W[_k] = (_stem, [], "stand-in", "approved stand-in of " + _stem)

# armour ids are "<Tier>.<variant>" from rules/armors.json; file name is "<tier lower>-<variant>.webp"
A = {
    "Light_Light.elven": ("elf-green-tunic", ["elf-leather-vest-green", "green-jerkin", "elf-light-leather-vest", "elf-leather-jerkin", "elf-leaf-armor-bodice", "elf-light-vest-green-gold"], "medium", "soft quilted green vest"),
    "Light_Medium.elven": ("elf-lamellar-coat-green", ["elf-lamellar-armor-refined-helmed"], "high", "lamellar coat"),
    "Light_Heavy.elven": ("elf-lamellar-armor", ["elf-armor-suit-02"], "low", "no chain-look elf art; grey fine-lamellar suit is the closest"),
    "Medium_Light.elven": ("elf-scale-armor-green", ["elf-armor-scale-pauldrons", "elf-leaf-armor-torso"], "medium", "short scale cuirass"),
    "Medium_Medium.elven": ("elf-armor-on-stand", ["elf-armor-dark-suit", "elf-armor-suit", "elf-armor-suit-vignette", "elf-armor-suit-03", "elf-scale-armor-dark", "elf-armor-torso-on-stand"], "medium", "full green scale suit"),
    "Light_Light.dwarven": ("dwarf-armor-02", [], "medium", "lightest dwarf set: leather jerkin with chain skirt"),
    "Light_Medium.dwarven": ("dwarf-armor-04", [], "medium", "leather with iron plates"),
    "Light_Heavy.dwarven": ("dwarf-armor", [], "low", "chain sleeves under plates"),
    "Medium_Medium.dwarven": ("dwarf-armor-03", [], "low", "segmented plates; nothing shows scale mail"),
    "Medium_Heavy.dwarven": ("dwarf-cuirass", [], "high", "breastplate"),
    "Heavy_Light.dwarven": ("dwarf-cuirass-pauldrons", [], "medium", "half plate"),
    "Heavy_Medium.dwarven": ("dwarf-heavy-armor", [], "medium", "full plate"),
    "Heavy_Heavy.dwarven": ("dwarf-heavy-plate-armor", [], "medium", "heaviest dwarf plate"),
}

S = {  # shields/icons/<stem>-icon.png ; ids from rules/shields.json (PR 37)
    "heater": ("heater-shield", [], "high", ""),
    "round_shield": ("round-shield", [], "high", ""),
}

# full display pictures (id -> stem under */full/<stem>-forge-full or <stem>-full)
FULL_W = {
    "arming_sword": "sword-on-stand", "longsword": "longsword-on-stand", "flamberge": "flamberge-on-stand",
    "falchion": "falchion-on-rack", "dagger": "dagger-on-bench", "mace": "flanged-mace-on-anvil",
    "morning_star": "morningstar-on-stand", "flail": "flail-on-anvil", "halberd": "halberd-on-stand",
    "glaive": "glaive-on-stand", "spear": "spear-on-bench", "longbow": "longbow-on-anvil",
    "recurve_bow": "recurve-bow-on-stand", "quarterstaff": "quarterstaff-on-stand", "crossbow": "crossbow-on-bench",
    "war_pick": "war-pick-on-stand", "battle_axe": "axe-on-bench", "dane_axe": "bearded-axe-on-bench",
    "szabla": "sabre-on-anvil", "warhammer": "war-hammer-on-stand", "francisca": "hatchet-on-bench",
}
FULL_A = {"Heavy_Heavy.dwarven": "dwarf-armor-on-stand", "Heavy_Medium.dwarven": "dwarf-armor-on-stand-forge-04",
          "Heavy_Light.dwarven": "dwarf-armor-on-stand-forge-05"}
FULL_S = {"round_shield": "round-shield-on-stand"}

# portraits (stem -> note). Not slotted over the race-gender portraits; shipped under portraits/art/
PORTRAITS_SKIP = {
    "dwarf-warrior-axe-dusk": "Crusader tabard (red cross) on a dwarf: breaks the no-Crusader-heraldry-on-dwarves rule",
    "human-crusader-knight-town-dusk-wide-dup": "byte-identical duplicate of human-crusader-knight-town-dusk-wide",
}

# Newer forge art (2027-01-02): replaces earlier icons and full pictures for the same items.
# (kind, item id) -> (chosen source, alternates, confidence, note)
FORGE_ART = {
    ('weapons', 'greatsword'): ('greatsword', ['longsword-02'], 'high', 'New forge art'),
    ('weapons', 'longsword'): ('longsword', ['longsword-02'], 'high', 'New forge art'),
    ('weapons', 'warhammer'): ('warhammer', ['war-hammer', 'war-hammer-02', 'war-hammer-04', 'maul', 'maul-02'], 'high', 'New forge art'),
    ('weapons', 'zweihander'): ('zweihander', ['longsword-02'], 'high', 'New forge art'),
    ('weapons', 'arming_sword'): ('human-arming-sword', ['arming-sword', 'arming-sword-02', 'arming-sword-03'], 'high', 'New forge art'),
    ('weapons', 'claymore'): ('human-claymore', ['longsword-02'], 'high', 'New forge art'),
    ('weapons', 'flamberge'): ('human-flamberge', ['flamberge', 'flamberge-on-stand'], 'high', 'New forge art'),
    ('weapons', 'estoc'): ('estoc', ['sword-on-anvil'], 'high', 'New forge art'),
    ('weapons', 'lucerno_hammer'): ('lucerne-hammer', ['war-hammer-03'], 'high', 'New forge art'),
    ('weapons', 'montante'): ('montante', ['longsword-02'], 'high', 'New forge art'),
    ('weapons', 'spadone'): ('spadone', ['longsword-02'], 'high', 'New forge art'),
    ('weapons', 'battle_axe'): ('battle-axe', ['axe', 'dwarf-battle-axe', 'dwarf-battle-axe-02', 'dwarf-runic-hand-axe'], 'high', 'New forge art'),
    ('weapons', 'halberd'): ('halberd', ['halberd-03'], 'high', 'New forge art'),
    ('weapons', 'mace'): ('mace', ['flanged-mace', 'flanged-mace-02', 'flanged-mace-03', 'flanged-mace-04'], 'high', 'New forge art'),
    ('weapons', 'poleaxe'): ('poleaxe', ['halberd-02', 'dwarf-poleaxe', 'dwarf-poleaxe-02'], 'high', 'New forge art'),
    ('armor', 'Heavy_Heavy.dwarven'): ('dwarf-heavy-heavy-plate', ['dwarf-heavy-plate-armor'], 'high', 'New forge art'),
    ('armor', 'Light_Light.elven'): ('elf-light-light-leather-vest', ['elf-green-tunic', 'elf-leather-vest-green', 'green-jerkin', 'elf-light-leather-vest', 'elf-leather-jerkin', 'elf-leaf-armor-bodice', 'elf-light-vest-green-gold'], 'high', 'New forge art named for Light_Light elven tier; depicts a leather vest'),
    ('armor', 'Medium_Light.standard'): ('human-medium-brigandine', [], 'high', 'New forge art'),
    ('shields', 'buckler'): ('buckler', [], 'high', 'New forge art'),
    ('shields', 'heater'): ('human-heater-shield', ['heater-shield', 'heater-shield-rear'], 'high', 'New forge art'),
    ('shields', 'kite'): ('human-kite-shield', [], 'high', 'New forge art'),
    ('weapons', 'kriegsmesser'): ('human-kriegsmesser', [], 'high', 'New forge art; own item'),
    ('weapons', 'sabre'): ('human-saber', [], 'high', 'New forge art; own item, plain human sabre'),
    ('shields', 'round_shield'): ('human-round-shield', ['round-shield'], 'high', 'New forge art'),
}
for (_kind, _key), _entry in FORGE_ART.items():
    {"weapons": W, "armor": A, "shields": S}[_kind][_key] = _entry
    {"weapons": FULL_W, "armor": FULL_A, "shields": FULL_S}[_kind][_key] = _entry[0]
