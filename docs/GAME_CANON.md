# Game Canon — Breath and the Veil

**Status:** draft for review by Wojciech. Not approved yet.
**Branch:** `docs/canon-mechanics-status-roadmap`, based on `main` at `c03b2ce` (after PR 46).
**Scope:** Breath and the Veil only (`main`). Nothing here applies to `dev` (Operation Black Veil / Wrath & Glory), except the "Father" rule below, which protects that project.

This file holds the fixed rules of the game world and its design. Numbers and formulas live in [MECHANICS.md](MECHANICS.md). What is built lives in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). What comes next lives in [ROADMAP.md](ROADMAP.md).

## 1. Permanent rules

The four rules kept word for word from the earlier list, plus the active-magic rule as clarified by Wojciech on 15 Dec 2026 (it replaces the old line "Active magic = Veil Sorceress only.").

• Crusader Knight + vocations (Templar, Holy Judge, Cleric) = male human only.
• Breath abilities = strictly passive.
• No active magic, spells, or Divine Smite on any male class.
• Active magic is allowed for any female human or female elf, regardless of class name (Veil Sorceress, Witch, Ritual Caster, Mage, Priestess, etc.).
• Female dwarves do not receive active magic.
• No male class may have active magic or player-triggered supernatural abilities.
• The only exception is the existing Ogre class that can physically eat parts of an opponent to heal.
• “Father” (W&G) stays “Father”.

## 2. Design rules

- **Realistic but fair.** Rules follow real fighting, armour and bodies where that makes sense, but stay fair to play.
- **Asymmetric balance.** Men are physically superior. Balance comes from other strengths, not by making everyone equal in body.
- **Visible magic** appears only on an explicit female Veil Sorceress. Every other magic effect is hidden magic. (This is about how magic looks. Who may use active magic is set in section 1.)
- **No power creep.** New rules must not make characters stronger over time without a matching cost.
- **The software does all the numbers.** Players and the GM do not calculate by hand.
- **Hidden stats are never shown in Foundry.** Virtue, Piety, Corruption, Stress and similar tracks stay in the Python backend / GM view.

## 3. World

- The world year is **1670**. The look of technology, clothing and gear follows **1580–1650**.
- Scripture (Scroll of Light and Fall) and the 1670 world state are canon (`rules/core_rules.txt`).

## 4. Classes, races and magic (as already written in `rules/core_rules.txt`)

These points restate `rules/core_rules.txt`, the existing source of truth for restrictions. They do not add anything new.

- Stone Warden / Runebearer / Forge Sentinel = Dwarf Male ONLY.
- `rules/core_rules.txt` says: Veil Sorceress + all active magic (spells, casting, manual activation, blood pacts, veil fog, etc.) = Female ONLY (Human or Elf). The clarified permanent rule above is wider on class names: any female human or female elf may have active magic. It also states that female dwarves do not receive active magic.
- Breath abilities for the Crusader Knight line trigger automatically only when Virtue ≥ 70, Piety is high, and the foe is Veilspawn, an abomination, or a major enemy of the faith.
- Runecraft for Dwarves = female only and passive only (no active casting). This fits the clarified rule that female dwarves do not receive active magic.
- Passive magic through items, potions, pre-crafted runes, relics, or conditional Breath triggers is allowed for everyone.
- If something is not explicitly allowed for males, it is forbidden. If in doubt, ask before adding anything.
- The Crusader Knight's Breath is the passive **Consecrated Strike** (PR 41). The old active Smite and Divine Surge are removed from the knight.

Known places where files still contradict these rules are listed in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md), section "Canon contradictions".

## 5. Body and hit points (locked)

Every character has **13 body zones**. Total HP is always the sum of the zones; there is no separate HP pool.

| Zone | Base HP |
|---|---|
| Chest | 20 |
| Left upper leg | 13 |
| Right upper leg | 13 |
| Stomach | 11 |
| Head | 7 |
| Left upper arm | 6 |
| Right upper arm | 6 |
| Left lower leg | 6 |
| Right lower leg | 6 |
| Left lower arm | 3 |
| Right lower arm | 3 |
| Throat | 3 |
| Groin | 3 |
| **Total** | **100** |

Sources, all identical on `main`: `scripts/zone_hp.py` (`BASE_ZONES`), `rules/combat_rules.json` (`zone_hp.base`), `docs/ZONE_DAMAGE.md`, and Foundry `module/character.mjs` (`BASE_ZONES`).

Also locked, because all sources agree:
- Vital zones are **head, throat and chest**: a vital zone at 0 HP means death / dying.
- **Collapse = 3 or more zones at 0 HP.** Losing HP alone never causes collapse.
- Normal hits spread over the body but **never touch throat or groin**; only an aimed strike can hit those. Under a normal hit the **head never drops below 1**.

## 6. Art canon (summary)

- Style: Witcher 3 comic look, bold ink outlines, hard-edged midtones.
- Dwarves: high-gravity anatomy (compact skull, deep jaw, dense neck, heavy hands). No Crusader heraldry on dwarf gear.
- Visible magic only on an explicit female Veil Sorceress.
- Wojciech makes the art himself in ChatGPT; helpers give exact copy-paste prompts.
