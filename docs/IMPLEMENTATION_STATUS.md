# Implementation Status — Breath and the Veil

**Status:** draft for review by Wojciech. Not approved yet.
**Base:** `main` at `c03b2ce` (Merge PR 46, 10 Dec 2026, 09:59 Berlin time).
**Source report:** the "December 15, 2026 verification report" was not found (see MECHANICS.md). This status was checked directly against `main`.

## 1. Tests on this base

- Python: `pytest` → **367 passed**.
- Foundry: `cd foundry/system && npm run build && npm test` → **83 passed, 0 failed**.

## 2. Merged pull requests (recent)

| PR | What | State on main |
|---|---|---|
| 37 | Shield catalogue, wired into Foundry inventory | merged |
| 39 | Hard racial gear bans and ogre size rules | merged |
| 40 | ChatGPT art: item icons and portraits in Foundry | merged |
| 41 | Crusader Knight: Smite and Divine Surge replaced by passive Consecrated Strike | merged |
| 42 | Foundry-only d100 skill test roll (no backend, no Breath button) | **merged** (7 Dec 2026, 22:10 Berlin time) |
| 43 | Combat test: Crusader Knight vs three bandits on the Foundry sheet | merged |
| 44 | Foundry combat: two actions per round, initiative every round, ambush, over-limit collapse, pain, maneuvers | merged |
| 45 | Foundry: ogres get no common weapon maneuvers | merged |
| 47 | Fix old adventure test for the current attack roll | merged |
| 48 | Adventure test: obsolete spell casts removed (holy_smite and others) | merged |
| 46 | Engine: ogres never get the common weapon maneuvers | merged |

Open pull requests: PR 13 (Foundry CSB combat sheet) and PR 3 (placeholder loose armour pieces).

## 3. What works

- 13 body zones with HP; total HP = sum of zones (Python and Foundry agree).
- Armour ratings: all 25 armours identical in `rules/armors.json` and the built Foundry armour pack.
- Foundry melee combat on the sheet (stances/guards, parry/block/dodge, maneuvers, pain, rounds).
- Foundry d100 skill rolls (PR 42). Not yet confirmed by a click-test in a live Foundry by Wojciech.
- Shields catalogue and inventory (PR 37); racial gear bans (PR 39); item icons (PR 40).

## 4. Canon contradictions still on main

| Place | What it says | Status |
|---|---|---|
| `rules/classes/cleric.json` | active `divine_verdict` (15 holy damage, 8 stamina) and level 2 unlock "Divine Shield (+10 defense buff)" | **still present** — contradicts "Breath abilities = strictly passive" and "No active magic ... on any male class" |
| `lore/core/lore_master.md` lines 178 and 219 | lists "Smite" among Breath perks and "Smite tuning" | **still present** |
| `foundry/csb/CLASS_ITEM_CONTRACT.md` line 61 | says "crusader_knight.json still lists Smite and Divine_Surge" | **still present, but out of date**: after PR 41 the knight file no longer lists them |
| `scripts/test_advanture.py` `holy_smite` call | — | **fixed** by PR 48; no Smite left in that file |

Other points to look at (not changed):
- `rules/classes/mage.json`: the Mage is female (Human or Elf) and has active abilities `veil_whisper` and `sacrificial_pact`. The Mage is in the Foundry Classes pack. `docs/MAGIC_COST.md` says "Mage and Veil Sorceress remain two classes." The permanent rule says "Active magic = Veil Sorceress only." **NEEDS DECISION:** is the Mage allowed active magic, or is it a Veil Sorceress line class?
- The Cleric's level 3 unlock "Breath Purge (remove corruption, 10 stamina)" reads like an activated Breath use. **NEEDS DECISION.**

## 5. Known gaps and mismatches

- Two armour models in Python: engine/Foundry rating vs coverage-weighted `armor_system.py` (NEEDS DECISION).
- Stacking: engine/Foundry add layers; zone rules say no stacking (NEEDS DECISION).
- `docs/ZONE_DAMAGE.md` armour numbers are from before the 3 Nov 2026 rebalance.
- Stamina regeneration: two tables in `rules/combat_rules.json`; `adventure_new.py` imports `regen_stamina`, which `combat_engine.py` does not define; Foundry has none.
- Directional front/back armour exists only in `adventure_new.py`.
- Duplicate original art stays in top-level `systems/breath-and-the-veil/assets/` (delete only with Wojciech's yes).
- Foundry system version is still 0.4.1; no release was made for PRs 37–48.
