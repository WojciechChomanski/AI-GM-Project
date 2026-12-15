# Roadmap — Breath and the Veil

**Status:** draft for review by Wojciech. Not approved yet. Nothing here is started without his yes.

## 1. Decisions needed first

1. Coverage-weighted protection vs the engine/Foundry armour rating for normal hits.
2. Armour stacking: add layers (engine/Foundry) or best piece only (zone rules).
3. Directional front/back armour: keep, drop, or design.
4. Stamina regeneration: which table, and when it happens.
5. Exact magic numbers (all current magic numbers are placeholders).
6. ~~Mage active magic~~ — resolved: `mage.json` is female Human or Elf only, which the clarified rule allows.
7. Aimed-strike penalties, durability numbers, per-shield block values (placeholders).
8. Loose armour pieces (open PR 3).

## 2. Canon clean-up (small, needs approval)

- `rules/classes/cleric.json`: **still open.** `divine_verdict`, "Divine Shield" and "Breath Purge" still read as active powers. Not changed on this branch, because the instruction limited edits to the four documents and lore/docs Smite mentions. Needs Wojciech's yes to edit the rules file.
- ~~`lore/core/lore_master.md` Smite mentions~~ — done on this branch.
- ~~`foundry/csb/CLASS_ITEM_CONTRACT.md` line 61~~ — done on this branch.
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
