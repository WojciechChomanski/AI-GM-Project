// Breath and the Veil - the round, pure rules (no Foundry globals; Node tests import this file).
//
// Owner t17u: two actions per round for everyone, initiative rolled every round, a surprise round for an ambush,
// stamina may go below 0 and the character collapses only past the over-limit rule, maneuvers for martial classes.
//
//   actions       2 per round (an attack is one action; taking a weapon in hand in combat is one action,
//                 like rules/combat/action_economy_v0_1.json "interact" / pick_up). Stance stays a free choice at the
//                 start of your own turn.
//   riposte       after a critical miss: a free reaction, on anyone's turn, outside the two-action limit.
//   initiative    1d10 + floor(Agility / 10) + the guard's initiative_bonus (rules/weapon_stances.json)
//                 - "initiative" penalties from maneuvers (rules/weapon_maneuvers.json target_initiative_penalty_next).
//                 Re-rolled at the start of every round, highest acts first. The repo has no initiative formula:
//                 the d10 and Agility/10 are an assumption (owner: "use Agility or similar"), see the scene notes.
//   ambush        round 1 only: the side that is not the players' is surprised (0 actions, acts last). Owner t17u.
//   over-limit    scripts/character.py Character.check_stamina_state: stamina <= -0.3 x max stamina means
//                 "critically exhausted! One final action before collapse!"; the next action after that collapses
//                 the character ("collapses from exhaustion and can no longer act"). Going back above the limit
//                 (rest, GM) clears it. Collapsed = still breathing, no actions; basic movement is left to the GM.
//   zone collapse rules/combat_rules.json zone_hp.collapse.zones_at_zero = 3, or any vital zone (head / throat /
//                 chest) at 0 HP, also means collapsed (no actions; the combatant is marked defeated).
//   maneuvers     full access for classes tagged martial / melee / brute / tank / striker in rules/class_tags.json
//                 or the class file's role_tags, unless also caster / veil_bound. Everyone else starts without.
//                 Ogres (race Ogre, or any Ogre_* class) never get the common maneuvers, whatever their tags say
//                 (owner t19u); their own exclusive abilities live in rules/classes/ogre_*.json and are not touched here.
// Hidden stats are never read or written here.

export const TURN_RULES = {
  actions_per_round: 2,                 // owner t17u
  stamina_collapse_fraction: 0.3,       // scripts/character.py check_stamina_state: -0.3 * max_stamina
  zones_at_zero_collapse: 3,            // rules/combat_rules.json zone_hp.collapse.zones_at_zero
  initiative_die: 10,                   // assumption (no formula in the repo)
  initiative_agility_divisor: 10,       // assumption, same scale as floor(DEX / 10) in the attack roll
};

// rules/class_tags.json "tags" plus each rules/classes/*.json role_tags; tests/test_foundry_turns.py rebuilds it.
export const MANEUVER_TAGS = { full: ["martial", "melee", "brute", "tank", "striker"], never: ["caster", "veil_bound"] };
export const FULL_MANEUVER_CLASSES = [
  "Crusader_Knight", "Knight", "Outlaw_Mercenary_Warrior", "Rogue", "Stonewarden", "Warrior",
];

const asInt = (v) => Math.trunc(Number(v) || 0);

/** An ogre: race "Ogre" (system.details.race, rules/races.json) or any Ogre_* class
 *  (Ogre_Brute, Ogre_Ravager, Ogre_Behemoth, Ogre_Flesh_Eater, Ogre_Stormbreaker, ...). Either one is enough. */
export function isOgre({ race = "", className = "" } = {}) {
  return String(race || "").trim().toLowerCase() === "ogre" || /^ogre(_|$)/i.test(String(className || "").trim());
}

/** "full": every maneuver of the weapon in hand; "none": plain attacks only.
 *  Ogres are always "none": they do not use the common weapon maneuvers (owner t19u).
 *  A class-less NPC or creature (the combat-test bandits) is a GM fighter and gets full access (assumption),
 *  unless its race says Ogre. */
export function maneuverAccess({ className = "", actorType = "character", race = "" } = {}) {
  if (isOgre({ race, className })) return "none";
  if (className) return FULL_MANEUVER_CLASSES.includes(className) ? "full" : "none";
  return actorType === "character" ? "none" : "full";
}

/** Stamina value at or below which the character is over the limit. */
export function staminaLimit(max) {
  return -TURN_RULES.stamina_collapse_fraction * Math.max(0, asInt(max));
}

export function overLimit(value, max) {
  return asInt(value) <= staminaLimit(max);
}

/** Exhaustion as it stands now: "" (fine), "critical" (one final action), "collapsed". */
export function exhaustionNow(previous, { value, max }) {
  if (!overLimit(value, max)) return "";
  return previous === "collapsed" ? "collapsed" : "critical";
}

/** Exhaustion after stamina changed. acted = the change came from the character's own action. */
export function nextExhaustion(previous, { value, max, acted = false }) {
  if (!overLimit(value, max)) return "";
  if (previous === "collapsed") return "collapsed";
  if (previous === "critical" && acted) return "collapsed";
  return "critical";
}

// character.mjs VITAL_ZONES / rules/combat_rules.json: a vital zone at 0 HP drops the fighter on its own.
export const VITAL_ZONES = ["head", "throat", "chest"];

const vitalCount = (v) => (Array.isArray(v) ? v.length : asInt(v));
const zeroCount = (z) => (Array.isArray(z) ? z.length : asInt(z));

/** Collapsed by wounds: 3+ zones at 0 HP, or any vital zone (head / throat / chest) at 0 HP.
 *  zonesAtZero may be a count or a list of zone ids; vitalDown a list of vital zone ids at 0, or a count. */
export function zoneCollapse(zonesAtZero, vitalDown = []) {
  const vital = vitalCount(vitalDown) > 0
    || (Array.isArray(zonesAtZero) && zonesAtZero.some((z) => VITAL_ZONES.includes(z)));
  return vital || zeroCount(zonesAtZero) >= TURN_RULES.zones_at_zero_collapse;
}

/** Why the fighter is down: "vital", "zones", "exhaustion" or "". */
export function collapseReason({ exhaustion = "", zonesAtZero = 0, vitalDown = [] } = {}) {
  if (vitalCount(vitalDown) > 0) return "vital";
  if (zeroCount(zonesAtZero) >= TURN_RULES.zones_at_zero_collapse) return "zones";
  if (exhaustion === "collapsed") return "exhaustion";
  return "";
}

/** Actions left this round. */
export function actionsLeft({ used = 0, exhaustion = "", zonesAtZero = 0, vitalDown = [], surprised = false } = {}) {
  if (surprised || exhaustion === "collapsed" || zoneCollapse(zonesAtZero, vitalDown)) return 0;
  const left = Math.max(0, TURN_RULES.actions_per_round - asInt(used));
  return exhaustion === "critical" ? Math.min(1, left) : left;
}

/** Why an action is refused, or "" when it may go ahead. A collapsed or surprised fighter is always refused;
 *  the two-action limit can be switched off by the GM for testing (state.ignoreActionLimit). */
export function actionBlock(state) {
  if (!state) return "";
  if (state.collapsed) return "collapsed";
  if (state.surprised) return "surprised";
  if (state.inCombat && !state.ignoreActionLimit && state.left <= 0) return "no_actions";
  return "";
}

// --- the free riposte after a critical miss (owner's crit design) -------------------------------------------------
/** Actions an attack costs: a riposte is a free reaction. */
export function attackActionCost({ riposte = false } = {}) {
  return riposte ? 0 : 1;
}

/** Why an attack is refused, or "". A riposte ignores whose turn it is and the two-action limit;
 *  collapse and surprise still stop it. */
export function attackBlock(state, { riposte = false, inCombat = false, isMyTurn = false } = {}) {
  if (riposte) return actionBlock(state ? { ...state, ignoreActionLimit: true } : state);
  if (inCombat && !isMyTurn) return "not_your_turn";
  return actionBlock(state);
}

/** Why a riposte cannot be made, or "". riposter / target: action states as for actionBlock. */
export function riposteBlock({ riposter = null, target = null, hasWeapon = true, disarmed = false, used = false,
  expired = false, applied = true } = {}) {
  if (used) return "riposte_used";
  if (expired) return "riposte_expired";
  const own = attackBlock(riposter, { riposte: true });
  if (own) return own;
  if (target?.collapsed) return "target_collapsed";
  if (!hasWeapon || disarmed) return "riposte_no_weapon";
  if (!applied) return "riposte_wait";
  return "";
}

/** An opening made in combat lasts only for the turn it was opened in. Outside combat (no key) it does not lapse. */
export function riposteExpired(openedKey, nowKey) {
  return !!openedKey && openedKey !== nowKey;
}

/** Surprised = round 1 of an ambush, on the side that is not the players'. */
export function isSurprised({ round = 0, ambush = "", playerSide = false } = {}) {
  return ambush === "players" && asInt(round) === 1 && !playerSide;
}

export function initiativeBonus({ agility = 0, guardInitiative = 0, penalty = 0 } = {}) {
  return Math.floor(asInt(agility) / TURN_RULES.initiative_agility_divisor) + asInt(guardInitiative) - Math.abs(asInt(penalty));
}

export function initiativeFormula(args = {}) {
  const b = initiativeBonus(args);
  return `1d${TURN_RULES.initiative_die} ${b < 0 ? "-" : "+"} ${Math.abs(b)}`;
}

/** Status marker ids for the token: the actions left (in combat), plus exhaustion / collapse / surprise. */
export const MARKERS = ["breath-actions-2", "breath-actions-1", "breath-actions-0", "breath-exhausted",
  "breath-collapsed", "breath-surprised"];
export function markersFor(state) {
  const on = new Set();
  if (!state) return on;
  if (state.collapsed) on.add("breath-collapsed");
  else if (state.exhaustion === "critical") on.add("breath-exhausted");
  if (state.surprised) on.add("breath-surprised");
  if (state.inCombat && !state.collapsed && !state.surprised) on.add(`breath-actions-${Math.max(0, Math.min(2, state.left))}`);
  return on;
}
