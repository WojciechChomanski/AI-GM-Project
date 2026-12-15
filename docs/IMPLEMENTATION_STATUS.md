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
| `rules/classes/cleric.json` | active `divine_verdict` (15 holy damage, 8 stamina), level 2 unlock "Divine Shield (+10 defense buff)", level 3 unlock "Breath Purge (remove corruption, 10 stamina)" | **cleaned on this branch**: all three removed, with Wojciech's yes. See "Cleric powers" below |
| `lore/core/lore_master.md` lines 178 and 219 | listed "Smite" among Breath perks and "Smite tuning" | **cleaned on this branch**: now "passive Breath perks (Aegis/Sanctified Steel/Consecrated Strike)" and "Consecrated Strike tuning, all passive" |
| `foundry/csb/CLASS_ITEM_CONTRACT.md` line 61 | said "crusader_knight.json still lists Smite and Divine_Surge" | **cleaned on this branch**: now says that since PR 41 the knight has passive Consecrated_Strike and Lance_Thrust is kept |
| `scripts/test_advanture.py` `holy_smite` call | — | **fixed** by PR 48; no Smite left in that file |

### Cleric powers (cleaned)

`rules/classes/cleric.json` held three powers that read as active, player-triggered abilities of a male human class:
- `divine_verdict` (in `abilities.active`): 15 holy damage, +10 vs corrupted, 8 stamina.
- Level 2 unlock "Divine Shield (+10 defense buff)".
- Level 3 unlock "Breath Purge (remove corruption, 10 stamina)".

Wojciech chose to remove all three. On this branch they are **removed**: `abilities.active` and `progression.unlocks` are now empty objects (`{}`). Nothing new was added. The Cleric keeps its description, restrictions (male human), stats, XP table, Medicine rank 3 and medicine note.

The Cleric is on hold: the Foundry pack builder skips it (`scripts/build_foundry_packs.py`), and `scripts/healing_system.py` `breath_purge` does nothing for a Cleric ("Cleric: on hold (redesign pending)"). The Cleric vocation in `rules/classes/crusader_knight.json` (tier 5) gives only the mundane rites Cleansing_Ritual, Church_Blessing and Purge_Corruption. No rules or data file points to the three removed names.

Other points:
- `rules/classes/mage.json`: **resolved** by the clarified rule. The Mage is restricted to gender Female and race Human or Elf, and has active abilities `veil_whisper` and `sacrificial_pact`. It allows neither males nor female dwarves, so it fits "active magic is allowed for any female human or female elf, regardless of class name".
- `rules/core_rules.txt` still words active magic as "Veil Sorceress" only. It is a rules file and was not changed; it is narrower in wording than the clarified rule, but does not allow anything the clarified rule forbids.

### Other Smite / old-power mentions found (not changed)

- Docs/lore that state the ban or history, no change needed: `README.md` line 10, `foundry/csb/CLASS_ITEM_CONTRACT.md` line 17, `foundry/csb/IMPORT.md` line 14 ("Do not import Divine Smite or Divine_Surge as clickable actions"), `docs/RULE_OF_LIFE.md` C7 (Smite remnants removed), `docs/MAGIC_COST.md` line 45 (old male "Divine Verdict" fallback), `rules/core_rules.txt` lines 14 and 20, `rules/classes/crusader_knight.json` `replaces` note.
- `lore/quests/chain_child_of_the_altar.json` line 43: "Relic: Tear of Abel (one-use Breath purge)". A one-use relic is passive magic through an item, which `rules/core_rules.txt` allows. Left as is.
- Data: `foundry/csb/class_crusader_knight.json` `forbidden_abilities: "Smite,Divine_Surge,Divine_Smite"` marks them forbidden. Left as is.
- Code and tests (not changed, as instructed): `scripts/healing_system.py`, `scripts/test_advanture.py`, `tests/test_breath_purge.py`, `tests/test_witch_hunters.py`, `tests/test_magic_costs.py`, `tests/test_rule_of_life.py`, `tests/test_ser_caldran.py`, `tests/test_foundry_roll.py`, `tests/test_foundry_combat.py`, `tests/test_foundry_turns.py`, Foundry `module/roll-rules.mjs` and `tools/*.test.mjs`. These are checks that forbidden words stay hidden or absent, or the passive Judge purge.

## 5. Known gaps and mismatches

- Two armour models in Python: engine/Foundry rating vs coverage-weighted `armor_system.py` (NEEDS DECISION).
- Stacking: engine/Foundry add layers; zone rules say no stacking (NEEDS DECISION).
- `docs/ZONE_DAMAGE.md` armour numbers are from before the 3 Nov 2026 rebalance.
- Stamina regeneration: two tables in `rules/combat_rules.json`; `adventure_new.py` imports `regen_stamina`, which `combat_engine.py` does not define; Foundry has none.
- Directional front/back armour exists only in `adventure_new.py`.
- Duplicate original art stays in top-level `systems/breath-and-the-veil/assets/` (delete only with Wojciech's yes).
- Foundry system version is still 0.4.1; no release was made for PRs 37–48.
