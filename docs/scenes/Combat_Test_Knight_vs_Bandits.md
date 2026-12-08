# Combat test: Ser Caldran Vael against three bandits

A small scene for clicking through Foundry melee: one Crusader Knight against three road bandits on the Test
Crossroads map. It uses only rules that already exist on `main`. The **Gaps** list says what is left out.

## What you get

| Actor (Premade Characters pack) | Kit | Why it is in the test |
|---|---|---|
| **Ser Caldran Vael**, Human male Crusader Knight (character, linked token) | Longsword in hand (one-handed grip), Heater Shield, Full Plate, Traveller's Backpack holding a Mace | Sword for parry and versatility, shield for block, mace for armour piercing |
| **Bandit Cutthroat** (npc, unlinked token) | Dagger, Padded Cloth | Fast and light, can barely scratch plate |
| **Bandit Axeman** (npc, unlinked token) | Battle Axe, Reinforced Cloth | The axe has armour piercing, so it is the one that gets through plate |
| **Bandit Swordsman** (npc, unlinked token) | Messer, Buckler, Padded Cloth | Parries with a sword guard and blocks with a buckler |

The bandits use the Human Male starting stats from `rules/stats.json` and 100 zone HP. The knight's numbers come
from `rules/characters/Ser_Caldran_Vael.json` through the repo's own character loader.

Breath stays passive and GM-only. Nothing on the sheet or in chat triggers, rolls or shows it, and it never fires
against human bandits anyway (`rules/core_rules.txt`: only against Veilspawn, abominations or major enemies of the faith).

## Set up (about 5 minutes)

1. Build the system: `cd foundry/system && npm ci && npm run build`. Close Foundry first, because it locks the packs.
   Then start the world (system **Breath and the Veil**).
2. **Compendiums → Scenes**: import **Test Crossroads** and activate it.
3. **Compendiums → Premade Characters**: drag **Ser Caldran Vael** onto the map once.
   - Give the player ownership, or play him yourself as GM.
4. From the same pack, drag each bandit onto the map. The tokens are unlinked, so you can drop the same bandit twice
   for a bigger fight, and each copy keeps its own wounds.
5. Select all four tokens, right-click → **Toggle Combat State**. Then roll initiative (or set it by hand) in the
   Combat Tracker and press **Begin Combat**.

## Running a turn

Open the actor's sheet (double-click the token) and scroll to **Combat**.

1. **Stance (start of the turn only).** Click **Neutral**, **Aggressive** or **Defensive**.
   - Each button picks that kind of guard for the weapon in hand. For example, the longsword's Defensive is Half-Swording (+5 defence, −3 attack).
   - The **Guard** list lets you pick any other guard the weapon has.
   - In combat you may change stance only on your own turn, once, before you attack. A change costs 1 stamina.
   - Outside combat, changes are free.
2. **When attacked.** Set **Parry**, **Block** or **Dodge**. This is how the actor meets every blow until you change it.
   - Block needs a shield in hand. Without one it falls back to Parry.
   - Parry needs a weapon. Without one it falls back to Block or Dodge.
3. **Attack.** Target the enemy token: hover over it and press **T**, or use the target button on the token HUD.
   - Then click **Attack** next to the weapon in hand.
   - Pick **Aim at** (optional), **Damage type** (optional) and a modifier, then roll.
4. **Swap weapons.** Click **Take in hand** next to the Mace. The longsword goes into the backpack and the mace is in hand.
   - Swap back the same way.
   - The Inventory panel at the bottom of the sheet shows where everything is.
5. Click **Next Turn** in the Combat Tracker.

### Reading the chat card

```
Ser Caldran Vael → Bandit Axeman
Longsword · Wrath Guard
Attack: 62 → 95
Parry (Middle Guard): 48 → 51
Hit: 7 damage (piercing; 9 − armour 2)
Chest −2, L Thigh −1, …
```

- **Attack** is d100 + Weapon Skill + DEX/10 + guard attack + modifier, minus the aimed penalty.
- **Defence** is d100 + DEX/10 + the defender's guard defence. A Block is multiplied by the shield's block value (Heater ×1.10, Buckler ×1.05).
- If the attack total is **equal to or higher** than the defence total, it hits.
- **Damage** is the weapon's base damage plus the damage-type trade-off, minus armour.
  - Each armour piece on the zone protects its rating for that damage type.
  - An armour-piercing weapon (axe, mace, hammer) takes **5** off each piece.
  - The best damage type is used unless you choose one.
- **Zones.** A normal hit is spread over the body (never the throat or groin, and the head never below 1). An aimed hit puts everything into one zone.
- The defender's zones and stamina update by themselves if you own the defender. If not (a player hitting a GM bandit), the GM clicks **GM: apply to defender** on the card.
- **Stamina** costs:
  - The attacker pays the weapon's stamina cost plus the guard's modifier.
  - The defender pays Parry 1, Block 2 or Dodge 3, plus the guard's modifier.

### What to expect (from the rules, not tuning)

- **Knight's longsword against a bandit in padded cloth:** about 7 per hit.
- **Knight's mace against padded cloth:** 10 per hit. Against plate the mace is far better than the sword.
- **Dagger or messer against the knight's Full Plate:** 0 damage. Full Plate covers every zone, so aimed strikes do not help either.
- **Battle Axe against Full Plate:** about 2 per hit, through armour piercing. The Axeman is the real threat.
- **Defence by weapon:** the sword's best defensive guard is +5, the mace's +4 and the axe's +3. Swords also have 6 guards to choose from, against 3 for maces and axes.

## Rule sources used

| Mechanic | Where it comes from |
|---|---|
| One attack: attack and defence totals, hit on ≥, Block ×1.1 | `scripts/combat_engine.py` `CombatEngine.attack_roll` and `block_bonus`; `docs/COMBAT_STANCES_MANEUVERS.md` "One attack" |
| Stances and guards | `rules/stances.json` (offensive +3/−3, defensive +5/−3, neutral); `rules/weapon_stances.json` guard sets; guard change costs 1 stamina (`_meta.guard_change`) |
| Sword versatility | `rules/weapon_stances.json`: 1H_sword has 6 guards (Half-Swording +5 defence); 1H_blunt and axe have 3 (best +4 and +3). `rules/damage_types.json` blunt note: "impact weapons are heavy and less versatile". Swords deal slashing and piercing (`rules/weapons.json`) |
| Impact and armour piercing | `rules/damage_types.json` `armor_piercing.value` 5 (axes, maces, hammers; "Never swords, daggers, spears or staffs"); slashing +2 against armour ≤2; piercing −1 |
| Shields | `rules/shields.json` (`block_multiplier`, off-hand slot); `rules/combat_rules.json` `two_handed_and_shields.allow: false` |
| Defence stamina | `rules/combat_rules.json` `stamina_costs` (parry 1, block 2, dodge 3) |
| Aimed strikes and spread hits | `rules/combat_rules.json` `aimed_penalties` and `zone_hp`; `scripts/zone_hp.py` `spread_damage` |
| Knight legality | `rules/core_rules.txt`; `rules/classes/crusader_knight.json` proficiencies (sword_1h, mace, heater) and passive Consecrated_Strike |

The tests `tests/test_foundry_combat.py` (Foundry numbers equal the Python engine for the same dice) and
`foundry/system/tools/combat.test.mjs` keep this file honest.

## Gaps and assumptions (read before Friday)

- **Stance only at the start of your turn** is your request (t14u). The engine itself allows a guard change before any attack. The 1 stamina cost is the repo's.
- **"Aggressive" is the repo's "offensive"** stance type. Each button picks the weapon's guard of that type: neutral is the weapon's default guard, the other two are the first guard of that type in its stance list. Any other guard can be chosen from the list.
- **The defender chooses Parry, Block or Dodge** on their own sheet. The Python engine picks one at random.
  - Parry and Dodge score the same: the engine has no dodge armour penalty or mobility bonus, although `rules/combat_rules.json` names both (`dodge_penalty_from_armor`, `mobility_to_dodge_bonus_ratio`). Dodge only costs more stamina.
- **Per-shield block value** (`rules/shields.json` `block_multiplier`): the engine still uses a flat ×1.10. The Heater is exactly ×1.10. The Buckler (×1.05) is the only shield in the test that differs.
- **Defender stamina** for Parry, Block or Dodge comes from `rules/combat_rules.json` `stamina_costs` plus the guard's defensive modifier. The engine charges the defender nothing.
- **Not in Foundry yet:**
  - maneuvers, mastery and perks, tricks, conditions (disarm, unbalanced, limb disable)
  - crits (none in the engine either)
  - pain penalties (blunt's ×1.25 pain is therefore not applied)
  - weapon, shield and armour durability wear
  - AP per round, initiative from guards, `stance_synergies`
  - Stress is a hidden stat and is never read. Add situational penalties with the modifier box.
- **An unaimed hit counts every armour layer the defender wears.** That is how the engine handles a hit with no zone. The damage is then spread over the zones.
- **Bandit stats** are the plain Human Male starting stats. The old `rules/characters/bandit.json` (15 HP) and `bandit_leader.json` are left untouched.
  - `bandit_leader.json` pairs a greatsword with a shield, which `two_handed_and_shields.allow: false` forbids.
- **The longsword has no weight** in `rules/weapons.json`, so it counts as 0 kg, as before.
- **Only tested against a mocked Foundry** in Node, not in a live Foundry v14 client.
