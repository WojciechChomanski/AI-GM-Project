# Roadmap — Breath and the Veil

**Status:** draft for review by Wojciech. Not approved yet. Nothing here is started without his yes.

## 1. Decisions needed first

1. Coverage-weighted protection vs the engine/Foundry armour rating for normal hits.
2. Armour stacking: add layers (engine/Foundry) or best piece only (zone rules).
3. Directional front/back armour: keep, drop, or design.
4. Stamina regeneration: which table, and when it happens.
5. Exact magic numbers (all current magic numbers are placeholders).
6. Mage: allowed to use active magic, or not (permanent rule: active magic = Veil Sorceress only).
7. Aimed-strike penalties, durability numbers, per-shield block values (placeholders).
8. Loose armour pieces (open PR 3).

## 2. Canon clean-up (small, needs approval)

- `rules/classes/cleric.json`: remove or make passive the active `divine_verdict` and "Divine Shield"; check "Breath Purge".
- `lore/core/lore_master.md`: remove the Smite mentions (lines 178 and 219).
- `foundry/csb/CLASS_ITEM_CONTRACT.md`: update line 61, which still says the knight lists Smite and Divine Surge.
- `docs/ZONE_DAMAGE.md`: update armour numbers to the locked ratings.

## 3. Play at the table

1. Click-test the Foundry d100 skill roll (PR 42) and the combat sheet in a live Foundry.
2. Ready Crusader Knight character: a complete human-male knight that can be dropped into Foundry.
3. Short one-shot adventure: one location with at least one Veilspawn, so Breath can trigger.
4. Build notes: exact `npm run build` steps so the system can be built and loaded in Foundry.

## 4. Later

- Inventory, combat buttons and the hidden-stat GM panel (older backlog).
- Years-of-life magic cost (older backlog, undecided).
- PR 13 decision.
- Art for items still on the default icon (Wojciech makes it in ChatGPT).
- Delete duplicate art originals in `systems/` (only with his yes).
- A Foundry release (only with his yes).
