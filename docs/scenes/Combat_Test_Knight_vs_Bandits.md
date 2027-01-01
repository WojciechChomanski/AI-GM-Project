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
5. Select all four tokens, right-click → **Toggle Combat State**.
6. **Ambush?** If the players catch the bandits unaware, open any sheet and click **GM: players ambush** (Combat
   panel, GM only) before or during round 1. Round 1 then belongs to the players' side: the bandits are surprised
   (no actions, no initiative, last in the tracker). Click **GM: clear ambush** to undo it.
   - "Players' side" means an actor a player owns or a token with Friendly disposition (Ser Caldran's token is Friendly).
7. Press **Begin Combat**. Initiative is rolled for everyone automatically, and again at the start of every round,
   so you do not need to roll it by hand (anything you roll by hand is replaced at the next round start).

## The round

- **Initiative every round:** 1d10 + Agility ÷ 10 (rounded down) + the guard's initiative bonus. The highest acts
  first. With their default guards everyone in the test rolls 1d10 + 4: the knight has Agility 35 and Wrath Guard +1,
  and the bandits have Agility 30 and a +1 neutral guard. An offensive or defensive guard has no bonus, so it drops
  to + 3. Durchwechseln leaves a foe at −2 initiative for the next round.
- **Two actions per round** for everyone. An attack (with or without a maneuver) is one action. Taking a weapon in
  hand during combat is also one action, and it ends "disarmed". Choosing a stance at the start of your turn is free.
  Defending (Parry, Block, Dodge) is never an action.
- **Token markers:** each token in the fight shows a small badge with **2**, **1** or **0** actions left. It turns
  into **!** when the fighter is critically exhausted, **Z** when it has collapsed, and **?** when it is surprised.
  Hover over the badge, or check the token HUD's status list, to see its name. The sheet shows the same thing next to
  **Actions**.
- **Stamina below 0 is allowed.** Nothing happens at 0. At **−30% of maximum stamina** (−33 for the knight, −30 for
  a bandit) the fighter is **critically exhausted** and has one final action. After that action, it **collapses**:
  still breathing, but it cannot attack, change stance or take a weapon in hand. Basic movement is up to you.
  Raising stamina back above the limit (rest, or you edit it) ends it.
  - **3 zones at 0 HP** is also a collapse, as before.
- **Pain** lowers both attack and defence, and is shown on the sheet and on the chat card.
  - −5 for each arm zone below half its HP.
  - −10 for each crippled zone (any arm, leg, stomach or groin zone at 0).
  - Pain stacks. Pain from a zone last hit by blunt damage counts ×1.25. The total is capped at 100.
- **A crippled arm** means no two-handed grip (the longsword drops to its one-hand guards) and −20% to Parry.
- **A crippled leg** should mean −50% mobility and no charge. The system has no mobility or charge rules, so apply
  those by hand.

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
   - **Front arc (v0.5.5):** Parry and Block only work when the attacker is in the defender's front 180°, judged from the defender token's rotation (0 = facing down, clockwise) and the two token centres. From the rear 180° a chosen Parry or Block becomes Dodge, and the chat card says "Attacked from behind: no parry or block". Exactly 90° to the side counts as front. If either token cannot be found, the defence is unchanged. Players turn their own token with Shift + mouse wheel or Shift + arrow keys.
3. **Attack (one action).** Target the enemy token: hover over it and press **T**, or use the target button on the token HUD.
   - Then click **Attack** next to the weapon in hand.
   - Pick a **Maneuver** (optional), **Aim at** (optional), **Damage type** (optional) and a modifier, then roll.
   - You may attack twice on your turn. A third attack is refused.
4. **Maneuvers.** The **Maneuvers** row lists every maneuver of the weapon in hand. The ones you can use right now are
   bright; the others are greyed out and show the guard and trigger they need. There is no limit on how many you use,
   but you get one per attack.
   - A maneuver needs its guard. Some also need a trigger: "after you parried / blocked / dodged" means the defence you
     made against the last blow aimed at you. Your next attack uses that trigger up.
   - Aimed maneuvers (Aimed Head Strike, Aimed Leg Strike, Leg Chop, Helm Ringer) need **Aim at** set to the right zone.
   - **Best valid maneuver** lets the system pick, the same way the Python engine does.
   - A maneuver that is not valid becomes a plain attack, and the card says why.
   - Martial classes (Crusader Knight, Knight, Warrior, Outlaw Mercenary Warrior, Rogue, Stonewarden) and
     the class-less bandits have every maneuver. Ogres (race Ogre or any Ogre_* class) have none of the common ones. Mage, Veil Sorceress, Cleric, Holy Judge and Confessor start with none.
5. **Swap weapons (one action in combat).** Click **Take in hand** next to the Mace. The longsword goes into the backpack and the mace is in hand.
   - Swap back the same way.
   - The Inventory panel at the bottom of the sheet shows where everything is.
6. Click **Next Turn** in the Combat Tracker. When the round ends, initiative is rolled again and everyone has two actions.

### Reading the chat card

Example (numbers for illustration):

```
Ser Caldran Vael → Bandit Axeman
Longsword · Half-Swording
Maneuver: Pommel Strike
Attack: 62 → 99 · pain −5
Parry (Middle Guard): 48 → 41 · pain −10
Hit: 3 damage (blunt; 7 − armour 4)
Chest −1, L Thigh −1, …
loses the next maneuver
```

- **Attack** is d100 + Weapon Skill + DEX/10 + guard attack + maneuver bonus + modifier, minus the aimed penalty
  (a maneuver's aim relief takes up to 5 off it), a disabled arm and pain.
- **Defence** is d100 + DEX/10 + the defender's guard defence + a counter bonus (up to +5), minus unbalanced, a
  disabled leg and pain. A Block is multiplied by the shield's block value (Heater ×1.10, Buckler ×1.05), unless the
  shield was hooked aside or the maneuver goes around it. A Parry with a crippled arm is ×0.8.
- **Maneuver effects** are listed at the bottom of the card and stored on the defender: disabled arm or leg (for the
  fight), disarmed (until it takes a weapon in hand), loses its next maneuver, unbalanced (next defence), −2
  initiative (next round), shield hooked aside (next defence), and your own next-defence counter bonus. They are
  cleared when the combat is deleted.
- If the attack total is **equal to or higher** than the defence total, it hits.
- **Damage** is the weapon's base damage plus the damage-type trade-off, minus armour.
  - Each armour piece on the zone protects its rating for that damage type.
  - An armour-piercing weapon (axe, mace, hammer) takes **5** off each piece.
  - The best damage type is used unless you choose one.
- **Zones.** A normal hit is spread over the body (never the throat or groin, and the head never below 1). An aimed hit puts everything into one zone.
- The defender's zones and stamina update by themselves if you own the defender. If not (a player hitting a GM bandit), the GM clicks **GM: apply to defender** on the card.
- **Stamina** costs:
  - The attacker pays the weapon's stamina cost plus the maneuver's extra cost plus the guard's modifier.
  - The defender pays Parry 1, Block 2 or Dodge 3, plus the guard's modifier.

### What to expect (from the rules, not tuning)

- **Knight's longsword against a bandit in padded cloth:** about 7 per hit.
- **Knight's mace against padded cloth:** 10 per hit. Against plate the mace is far better than the sword.
- **Dagger or messer against the knight's Full Plate:** 0 damage, even with their thrusting maneuvers. Full Plate covers every zone, so aimed strikes do not help either.
- **The knight's sword against plate (for a mirror match or a plated foe):** a plain cut or thrust does 0. With the
  shield, **Pommel Strike** (Half-Swording, after a block) gets about 1 through and costs the foe its next maneuver.
  Without the shield and with both hands on the longsword, **Half-Sword Thrust** gets about 4 through.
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
| Two actions per round, surprise round, initiative every round | Owner t17u. The repo has no initiative formula; see Gaps |
| Guard initiative bonus | `rules/weapon_stances.json` `initiative_bonus` (for example Wrath Guard +1, Guardia di Testa +2) |
| Stamina over the limit | `scripts/character.py` `check_stamina_state`: `self.stamina <= -0.3 * self.max_stamina` → "critically exhausted! One final action before collapse!", then "collapses from exhaustion and can no longer act!"; `consume_stamina` lets stamina go below 0 ("pushing beyond limits") |
| Pain | `rules/combat_rules.json` `pain_penalties` (partial 5, crippled 10, stacking); `scripts/combat_health.py` `apply_partial_damage` (below half = partial); `rules/damage_types.json` blunt `pain_mult` 1.25; engine subtracts pain from attack and defence (`scripts/combat_engine.py` `attack_roll`) |
| Crippled limbs | `rules/combat_rules.json` `aimed_attack.cripple_rules` (arm: no_two_handed, −20% parry; leg: −50% mobility, no_charge) |
| Maneuvers | `rules/weapon_maneuvers.json`; `scripts/combat_techniques.py` `maneuver_valid` and `choose_maneuver`; effects and conditions as in `scripts/combat_engine.py` `attack_roll`; caps from `rules/weapon_perks.json` `_caps` |
| Who gets maneuvers | `rules/class_tags.json` tags plus each class file's `role_tags` |
| Knight legality | `rules/core_rules.txt`; `rules/classes/crusader_knight.json` proficiencies (sword_1h, mace, heater) and passive Consecrated_Strike |

The tests `tests/test_foundry_combat.py` and `tests/test_foundry_turns.py` (Foundry numbers equal the Python
engine for the same dice, maneuvers included), `foundry/system/tools/combat.test.mjs` and
`foundry/system/tools/turns.test.mjs` keep this file honest.

## Gaps and assumptions (read before Friday)

- **Stance only at the start of your turn** is your request (t14u). The engine itself allows a guard change before any attack. The 1 stamina cost is the repo's.
- **"Aggressive" is the repo's "offensive"** stance type. Each button picks the weapon's guard of that type: neutral is the weapon's default guard, the other two are the first guard of that type in its stance list. Any other guard can be chosen from the list.
- **The defender chooses Parry, Block or Dodge** on their own sheet. The Python engine picks one at random.
  - Parry and Dodge score the same: the engine has no dodge armour penalty or mobility bonus, although `rules/combat_rules.json` names both (`dodge_penalty_from_armor`, `mobility_to_dodge_bonus_ratio`). Dodge only costs more stamina.
- **Per-shield block value** (`rules/shields.json` `block_multiplier`): the engine still uses a flat ×1.10. The Heater is exactly ×1.10. The Buckler (×1.05) is the only shield in the test that differs.
- **Defender stamina** for Parry, Block or Dodge comes from `rules/combat_rules.json` `stamina_costs` plus the guard's defensive modifier. The engine charges the defender nothing.
- **Initiative formula is an assumption.** The repo has guard `initiative_bonus` values and maneuver initiative
  penalties, but no base initiative roll. 1d10 + Agility ÷ 10 follows your "use Agility" and the attack roll's DEX ÷ 10.
- **Two actions instead of action points.** `rules/combat/action_economy_v0_1.json` has 6 AP with an attack at 3 AP,
  which is the same two attacks. Its other actions (move, reload, first aid) are not counted; movement is free.
- **Over the limit:** the repo rule gives one final action after crossing −30%, so the collapse comes one action
  later than "the moment you cross it". Defending while critically exhausted does not use up the final action.
  Stamina regeneration per round is not applied (the repo has three different values; not part of this change).
- **A collapsed defender still rolls its defence** as before. The repo says only that it "can no longer act"; use the
  modifier box if you want a helpless foe to be easier to hit.
- **Pain uses `pain_penalties`, not the engine's per-hit shock.** The stateless engine computes pain from the last
  hit only (`ratio × 120 × pain_mult`) and never carries it over. Foundry works out pain from the zones as they stand.
  A half-hurt leg gives mobility loss in `combat_health.py`, not pain, so it is not counted. `scripts/character.py`
  also has older crippling numbers (pain +3, weapon skill −50 for an arm); the `rules/combat_rules.json` numbers are used.
- **Maneuver triggers** ("after parry" and so on) use the defence you made against the last blow aimed at you, and
  your next attack uses it up. The engine leaves this to the caller.
- **Maneuver access:** full for classes tagged martial, melee, brute, tank or striker (unless also caster or
  veil-bound). That is an assumption from `rules/class_tags.json` and `role_tags`. Cleric, Holy Judge and Confessor
  are Breath-bound support classes, so they also start without maneuvers. The class-less bandits are treated as
  trained fighters. Ogres are the exception: race Ogre or any `Ogre_*` class never gets the common maneuvers
  (owner t19u); their own abilities are in `rules/classes/ogre_*.json` and are not implemented in Foundry yet.
- **Maneuvers ignore `defense_bonus`**, as the Python engine does. Only Zwerchhau's "next defence +3" is applied.
- **Not in Foundry yet:**
  - bleeding (left out on purpose for now)
  - mastery and perks, tricks
  - crits (none in the engine either)
  - weapon, shield and armour durability wear
  - stamina regeneration per round, `stance_synergies`, crippled-leg mobility and charge
  - The engine's hidden mental-strain stat is never read. Add situational penalties with the modifier box.
- **An unaimed hit counts every armour layer the defender wears.** That is how the engine handles a hit with no zone. The damage is then spread over the zones.
- **Bandit stats** are the plain Human Male starting stats. The old `rules/characters/bandit.json` (15 HP) and `bandit_leader.json` are left untouched.
  - `bandit_leader.json` pairs a greatsword with a shield, which `two_handed_and_shields.allow: false` forbids.
- **The longsword has no weight** in `rules/weapons.json`, so it counts as 0 kg, as before.
- **Only tested against a mocked Foundry** in Node, not in a live Foundry v14 client.
