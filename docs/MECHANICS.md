# Mechanics — Breath and the Veil

**Status:** draft for review by Wojciech. Not approved yet.
**Base:** `main` at `c03b2ce`.

**About the source report:** the task asked to use the "December 15, 2026 verification report" as the base. That report was **not found**: not in the repository on any branch other than `dev`, not in open or closed pull requests, and not in the files on the shared box. So every value below was **checked directly against the code and rules files on `main`**. `dev` was not opened or changed.

Each item is marked **LOCKED** (all sources agree) or **NEEDS DECISION** (open, contradictory, or not yet approved). No number in this file is invented; every number is copied from a named file.

## 1. Dice and skill tests (LOCKED)

- Breath and the Veil is a **d100** system.
- Foundry has a Foundry-only d100 skill test (PR 42, merged): each rollable skill on the sheet shows its target and rolls 1d100 inside Foundry, with no Python backend. The small d20 picture next to the target is only an icon; the roll is 1d100.
- Hidden stats never appear on the roll card.

## 2. Body zones and HP (LOCKED)

The 13 zones and their base HP are listed in [GAME_CANON.md](GAME_CANON.md), section 5: chest 20; upper legs 13 each; stomach 11; head 7; upper arms 6 each; lower legs 6 each; lower arms 3 each; throat 3; groin 3. Total 100.

- Race and class scale every zone by the same factor (for example Dwarf ×1.2, Ogre ×2, Crusader Knight ×1.15). Rounding leftovers go to the chest. (`scripts/zone_hp.py`, Foundry `character.mjs`.)
- Vital zones: head, throat, chest. Collapse: 3 or more zones at 0 HP.

### Aimed strikes (numbers marked PLACEHOLDER in the files)

- −30 to hit for an aimed strike, −40 for the narrow targets head, throat and groin. The files themselves call these **PLACEHOLDER** numbers, so the final values are **NEEDS DECISION**.
- On a hit, the full damage goes to the chosen zone. A miss does no damage.

## 3. Ordinary armour protection (LOCKED)

**Locked value = the armour's own `armor_rating`** (slashing / piercing / blunt) in `rules/armors.json`.

Why this is the shared value: the Python combat engine (`scripts/combat_engine.py` `CombatEngine.attack_roll` → `scripts/combat_techniques.py` `effective_armor`) and the Foundry combat code (`module/combat-rules.mjs` `effectiveArmor`) both use this rating for the damage type of the hit, minus armour piercing (5 for axes, maces and hammers), never below 0.

**Check done:** the Foundry armour pack is built from `rules/armors.json` by `scripts/build_foundry_packs.py`. After `npm run build`, all **25** armour items in the built pack were compared with `rules/armors.json`: all 25 have the **same slashing, piercing and blunt ratings and the same coverage**. **No Python vs Foundry mismatch was found.**

| Tier key | Variant | Armour | Slashing | Piercing | Blunt | Zones covered |
|---|---|---|---|---|---|---|
| Unarmored | standard | Veil Wraps | 0 | 0 | 0 | 0 |
| Light_Light | standard | Padded Cloth | 3 | 2 | 1 | 1 |
| Light_Light | elven | Veil-Woven Silk | 3 | 2 | 1 | 1 |
| Light_Light | dwarven | Forged Leather | 3 | 2 | 2 | 1 |
| Light_Medium | standard | Reinforced Cloth | 4 | 2 | 2 | 3 |
| Light_Medium | elven | Veilwood Lamellar | 5 | 3 | 2 | 3 |
| Light_Medium | dwarven | Iron-Bound Leather | 5 | 3 | 3 | 3 |
| Light_Heavy | standard | Light Chainmail | 7 | 4 | 2 | 4 |
| Light_Heavy | elven | Veilfiber Chain | 7 | 4 | 2 | 4 |
| Light_Heavy | dwarven | Heavy Chainmail | 8 | 5 | 3 | 4 |
| Medium_Light | standard | Brigandine | 8 | 6 | 3 | 4 |
| Medium_Light | elven | Veilscale Brigandine | 8 | 6 | 3 | 4 |
| Medium_Light | dwarven | Steel Brigandine | 9 | 7 | 4 | 4 |
| Medium_Medium | standard | Scale Mail | 8 | 6 | 4 | 6 |
| Medium_Medium | elven | Veilscale Mail | 8 | 6 | 4 | 6 |
| Medium_Medium | dwarven | Forged Scale Mail | 9 | 7 | 5 | 6 |
| Medium_Heavy | standard | Breastplate | 11 | 8 | 5 | 4 |
| Medium_Heavy | dwarven | Forged Breastplate | 12 | 9 | 6 | 4 |
| Heavy_Light | standard | Half Plate | 12 | 9 | 6 | 6 |
| Heavy_Light | dwarven | Forged Half Plate | 13 | 10 | 7 | 6 |
| Heavy_Medium | standard | Full Plate | 14 | 10 | 7 | 13 |
| Heavy_Medium | dwarven | Forged Full Plate | 15 | 11 | 8 | 13 |
| Heavy_Heavy | standard | Siege Plate | 15 | 11 | 8 | 13 |
| Heavy_Heavy | dwarven | Rune-Forged Siege Plate | 16 | 12 | 9 | 13 |
| Ogre_Scrap | standard | Ogre Scrap Harness | 5 | 3 | 2 | 7 |

Notes:
- The examples in the task match: Padded Cloth 3, Scale Mail 8, Breastplate 11, Full Plate 14 (slashing).
- These ratings come from the armour rebalance in commit `ba3891f` (3 Nov 2026, PR 12). `docs/ZONE_DAMAGE.md` still shows the older ratings from before that rebalance (for example Full Plate 10/9/8, Breastplate 8/7/6). That document is out of date; see NEEDS DECISION item 5.
- Coverage (which zones a piece protects) is recorded above only as a count. How coverage changes protection is open (item 1 below).

### How armour is applied in the shared engine and Foundry (as built)

- Protection counts only on zones the armour covers, when a zone is known.
- Several worn layers that cover the same zone are **added together** in `combat_techniques.effective_armor` and Foundry `effectiveArmor`.
- A normal hit that names no zone is measured against the armour as a whole, and the remaining damage is then spread over the body.

## 4. Shields

- Shields are a separate catalogue (`rules/shields.json`, PR 37). Combat uses a flat block bonus of ×1.10 when a shield is equipped (`scripts/combat_engine.py`, Foundry `COMBAT_RULES.default_block_multiplier`).
- `rules/shields.json` marks its own per-shield block values as **placeholder**, and combat does not read them yet. Per-shield values: **NEEDS DECISION**.

## 5. NEEDS DECISION

1. **Coverage-weighted protection.** A second Python armour path exists: `scripts/armor_system.py` (`average_protection`, `armor_vs_spread`, `armor_vs_aimed`), used by `Character.receive_damage` and `CombatHealthManager`. For a normal hit it averages protection over the 11 zones a normal hit can reach, weighted by zone HP (weights sum to 94), and counts only the best piece per zone. Examples of the slashing result: Padded Cloth 0.64 → 1, Scale Mail 5.87 → 6, Breastplate 5.03 → 5, Half Plate 8.81 → 9, Full Plate 14.00 → 14. Foundry does not use this path. Decision needed: which model is the rule for normal hits, the engine/Foundry rating or the coverage-weighted average.
2. **Armour stacking.** The engine and Foundry **add** layers on the same zone; `docs/ZONE_DAMAGE.md` and `armor_system.py` say pieces **do not stack** (best piece only). Decision needed.
3. **Directional front/back armour.** Only the old text adventure loop `scripts/adventure_new.py` has front/back coverage (`_armor_coverage`), and it reduces a covered hit by a flat 25%. Neither the shared engine nor Foundry uses front/back. Decision needed: keep, drop, or design it.
4. **Exact magic numbers.** The magic documents on `main` (`docs/MAGIC_COST.md`, `docs/MAGIC_BACKLASH.md`) say their numbers are **PLACEHOLDER**. No new magic values are proposed here. Decision needed before any magic number is locked.
5. **Stamina regeneration.** `rules/combat_rules.json` has two different tables: `stamina_regeneration` (base 3, resting 15) and `stamina_regen` (offensive 2, neutral 3, defensive 4). The old loop `scripts/adventure_new.py` calls `regen_stamina`, but `scripts/combat_engine.py` does not define it, so that call cannot work. Foundry's turn code has no stamina regeneration. Decision needed: which table, and when stamina comes back.
6. **Out-of-date armour numbers in `docs/ZONE_DAMAGE.md`.** It lists ratings and averages from before the 3 Nov 2026 rebalance. Decision needed: update that page to the locked ratings (a documentation change, needs approval).
7. **Aimed-strike penalties** (−30 / −40) are marked PLACEHOLDER in the files.
8. **Durability and permanent wear** numbers are marked PLACEHOLDER in `docs/DURABILITY.md`. The zone path uses durability condition; the engine/Foundry attack path does not apply durability wear to protection.
9. **Loose armour pieces** (helm, gorget, gauntlets, greaves) exist only as open draft PR 3.
10. **Toughness reduction.** `Character.receive_damage` also subtracts Toughness // 5 after armour. The engine attack path does not. Decision needed whether this stays.
