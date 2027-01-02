import { defenseForArc } from "./facing-rules.mjs";
// Breath and the Veil - melee attack and defence, pure rules (no Foundry globals; Node tests import this file).
//
// A faithful, smaller copy of ONE attack in scripts/combat_engine.py CombatEngine.attack_roll, with the helpers from
// scripts/combat_techniques.py (guards, damage types, armour piercing) and scripts/zone_hp.py (aimed penalty, spread).
// See docs/COMBAT_STANCES_MANEUVERS.md "One attack". The numbers below are copied from the rules files named next to
// them; tests/test_foundry_combat.py fails when they drift, and checks this file against the Python engine.
//
//   attack  = d100 + weapon skill + floor(DEX/10) + guard attack + situational modifier - aimed penalty
//   defence = d100 + floor(DEX/10) + defender guard defence; a Block with a shield is x block multiplier
//   hit when attack >= defence
//   damage  = weapon base damage + damage-type trade-off; each armour layer on the zone protects its rating for that
//             type minus armour piercing (5 for axes, maces, hammers; never swords), never below 0
//
//   maneuvers (rules/weapon_maneuvers.json, combat_techniques.maneuver_valid / choose_maneuver): one per action,
//             with the engine's effects and conditions (limb disable, disarm, lose next maneuver, unbalanced,
//             initiative, strip shield, counter defence). The engine is stateless; combat.mjs stores the conditions.
//   pain      (rules/combat_rules.json pain_penalties, scripts/combat_health.py apply_partial_damage): subtracted from
//             attack and defence like the engine's "- pain"; crippled arm = no two-hand grip and -20% parry
//             (rules/combat_rules.json aimed_attack.cripple_rules).
//
//   crits     (rules/combat_rules.json critical_hit_threshold / critical_miss_threshold, owner's crit design):
//             a natural 95+ that also hits multiplies the raw damage before armour by the weapon's size tier.
//             A natural 5 or lower on either roll is a critical miss and opens one free riposte for the opponent.
//             scripts/combat_engine.py has no crits; its parity tests pass { crits: false }.
//
// Not modelled here (see docs/scenes/Combat_Test_Knight_vs_Bandits.md "Gaps"): mastery and perks, the engine's hidden
// mental-strain penalty (a hidden stat, never read), bleeding, durability wear, crippled-leg mobility/charge.
// Hidden stats are never read or written. Breath (passive, GM-only) is never computed or shown here.
//
//   durability (durability v1, module/durability-rules.mjs): each armour layer's rating on a zone is reduced by its
//             permanent quality steps there and multiplied by that zone's condition band. A fresh suit is unchanged.
//             A broken weapon (0 durability) deals no weapon damage. A broken shield cannot block.
import { armorZoneCondition, armorSpreadCondition, armorRatingAfterWear, wearPublicHtml } from "./durability-rules.mjs";

// rules/stances.json (generic stances, used when a weapon has no guard set)
export const STANCES = {
  offensive: { attack: 3, defense: -3, stamina: { offensive: -1, defensive: 1 } },
  defensive: { attack: -3, defense: 5, stamina: { offensive: 1, defensive: -1 } },
  neutral: { attack: 0, defense: 0, stamina: { offensive: 0, defensive: 0 } },
};
export const STANCE_TYPES = ["neutral", "offensive", "defensive"];

export const COMBAT_RULES = {
  die: 100,
  guard_change_stamina: 1,                                // rules/weapon_stances.json _meta.guard_change.stamina_cost
  defense_stamina: { parry: 1, block: 2, dodge: 3 },      // rules/combat_rules.json stamina_costs
  default_block_multiplier: 1.10,                         // scripts/combat_engine.py block_bonus (shield_equipped)
  armor_piercing: 5,                                      // rules/damage_types.json armor_piercing.value
  slashing_bonus_vs_light: { max_armor: 2, damage: 2 },   // rules/damage_types.json slashing.bonus_vs_light
  piercing_damage_mod: -1,                                // rules/damage_types.json piercing.damage_mod
  aimed_penalty_default: 30,                              // rules/combat_rules.json aimed_penalties.default
  aimed_penalty_narrow: { head: 40, throat: 40, groin: 40 }, // rules/combat_rules.json aimed_penalties
  spread_excluded: ["throat", "groin"],                   // rules/combat_rules.json zone_hp.spread_excluded
  spread_floor: { head: 1 },                              // rules/combat_rules.json zone_hp.spread_floor
  aim_relief_cap: 5,                                      // rules/weapon_perks.json _caps.aim_relief
  counter_defense_cap: 5,                                 // rules/weapon_perks.json _caps.defense
};

// Pain: rules/combat_rules.json pain_penalties (partial 5, crippled 10, stacking). "Partial" is
// scripts/combat_health.py apply_partial_damage: an arm below half its HP (a leg below half is mobility there, not
// pain). "Crippled" is a non-vital zone at 0 (Character._zone_destroyed -> on_part_crippled). Impact hurts more:
// rules/damage_types.json blunt.pain_mult 1.25 for a zone last hit by blunt damage. Engine pain is capped at 100.
export const PAIN_RULES = {
  partial: 5,                     // rules/combat_rules.json pain_penalties.partial
  crippled: 10,                   // rules/combat_rules.json pain_penalties.crippled
  stacking: true,                 // rules/combat_rules.json pain_penalties.stacking
  partial_below: 0.5,             // scripts/combat_health.py apply_partial_damage (current < initial * 0.5)
  blunt_pain_mult: 1.25,          // rules/damage_types.json blunt.pain_mult
  cap: 100,                       // scripts/combat_engine.py min(100, ...)
  crippled_arm_parry_mult: 0.8,   // rules/combat_rules.json aimed_attack.cripple_rules.arm "-20% parry"
};
export const ARM_ZONES = ["left_upper_arm", "left_lower_arm", "right_upper_arm", "right_lower_arm"];
export const LEG_ZONES = ["left_upper_leg", "left_lower_leg", "right_upper_leg", "right_lower_leg"];
const VITAL = ["head", "throat", "chest"];
export const DEFENSES = ["parry", "block", "dodge"];
export const DAMAGE_TYPES = ["slashing", "piercing", "blunt"];

const asInt = (v) => Math.trunc(Number(v) || 0);
const asList = (v) => (v == null || v === "" ? [] : Array.isArray(v) ? v : [v]);
/** Python round(): halves go to the even neighbour (combat_techniques.effective_armor uses it). */
export function roundHalfEven(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

/** The guards a weapon item reaches, in stance_tree order, for its current grip.
 *  weapon = item.system (guards, rules.guards, two_hand_guard_set, rules.two_hand_guards). */
export function weaponGuards(weapon, { twoHanded = false } = {}) {
  const w = weapon || {};
  const r = w.rules || {};
  if (twoHanded && w.two_hand_guard_set && r.two_hand_guards && Object.keys(r.two_hand_guards).length) {
    return { guards: r.two_hand_guards, order: Object.keys(r.two_hand_guards), def: r.two_hand_default_guard || "" };
  }
  const g = r.guards || {};
  const order = (Array.isArray(w.guards) ? w.guards : []).filter((id) => g[id]);
  return { guards: g, order, def: w.default_guard || "" };
}

/** combat_engine: a longsword uses its two-hand guards with no shield and a grip that is not one_hand.
 *  A crippled arm forbids it (rules/combat_rules.json aimed_attack.cripple_rules.arm "no_two_handed"). */
export function usesTwoHandGuards(weapon, { shieldEquipped = false, grip = "two_hands", armCrippled = false } = {}) {
  return !!(weapon?.two_hand_guard_set && !shieldEquipped && grip !== "one_hand" && !armCrippled);
}

/** Normalised guard, like combat_techniques.guard_info: {id, name, type, attack, defense, stamina, generic}. */
export function guardInfo(weapon, guardId, opts = {}) {
  const { guards, order, def } = weaponGuards(weapon, opts);
  const id = String(guardId || "").toLowerCase();
  if (!order.length || STANCE_TYPES.includes(id)) {
    const type = STANCE_TYPES.includes(id) ? id : "neutral";
    const s = STANCES[type];
    return { id: type, name: type, type, attack: s.attack, defense: s.defense, initiative: 0, stamina: { ...s.stamina },
      generic: true };
  }
  const gid = order.includes(id) ? id : (order.includes(def) ? def : order[0]);
  const g = guards[gid];
  return { id: gid, name: g.name || gid, type: g.type || "neutral", attack: asInt(g.attack), defense: asInt(g.defense),
    initiative: asInt(g.initiative),
    stamina: { offensive: asInt(g.stamina?.offensive), defensive: asInt(g.stamina?.defensive) }, generic: false };
}

/** The guard a stance button picks for this weapon: neutral -> the weapon's default guard, otherwise the first guard
 *  of that type in its stance_tree. A weapon without guards uses the generic stance. */
export function guardForStance(weapon, stance, opts = {}) {
  const type = STANCE_TYPES.includes(stance) ? stance : "neutral";
  const { guards, order, def } = weaponGuards(weapon, opts);
  if (!order.length) return type;
  if (type === "neutral" && guards[def]?.type === "neutral") return def;
  return order.find((id) => guards[id].type === type) || (order.includes(def) ? def : order[0]);
}

/** The guard actually in use: the stored guard if this weapon reaches it, else the stance's guard. */
export function activeGuard(weapon, { guard = "", stance = "neutral", ...opts } = {}) {
  const { order } = weaponGuards(weapon, opts);
  const id = order.includes(guard) ? guard : guardForStance(weapon, stance, opts);
  return guardInfo(weapon, id, opts);
}

/** Stance changes happen at the start of the actor's own turn, once, before it attacks (owner's request, t14u).
 *  Outside combat they are free. In combat a change costs rules/weapon_stances.json guard_change stamina. */
export function stanceChange({ inCombat = false, isMyTurn = false, attackedThisTurn = false, changedThisTurn = false,
  from = "", to = "" } = {}) {
  if (from && to && from === to) return { ok: true, cost: 0, reason: "unchanged" };
  if (!inCombat) return { ok: true, cost: 0, reason: "" };
  if (!isMyTurn) return { ok: false, cost: 0, reason: "not_your_turn" };
  if (attackedThisTurn) return { ok: false, cost: 0, reason: "already_acted" };
  if (changedThisTurn) return { ok: false, cost: 0, reason: "already_changed" };
  return { ok: true, cost: COMBAT_RULES.guard_change_stamina, reason: "" };
}

/** Defence actually used: a Block needs an equipped shield, a Parry needs a weapon in hand; otherwise Dodge. */
export function defenseUsed(choice, { shieldEquipped = false, hasWeapon = true } = {}) {
  let d = DEFENSES.includes(choice) ? choice : "parry";
  if (d === "block" && !shieldEquipped) d = hasWeapon ? "parry" : "dodge";
  if (d === "parry" && !hasWeapon) d = shieldEquipped ? "block" : "dodge";
  return d;
}

export function aimedPenalty(zone) {
  if (!zone) return 0;
  const z = String(zone).toLowerCase() === "neck" ? "throat" : String(zone).toLowerCase();
  return COMBAT_RULES.aimed_penalty_narrow[z] ?? COMBAT_RULES.aimed_penalty_default;
}

// --- armour (combat_techniques.spec_covers / raw_armor / effective_armor / type_damage_mod / best_damage_type) ---
// armor = [{ rating: {slashing, piercing, blunt}, coverage: [zones], coverage_sides?: {zone: 'front'|'back'|'both'|'none'}, direction?: 'front'|'back'|'both'|'none' }]
export const HIT_SIDES = ["front", "back"];
export function normalizeHitSide(side) {
  return String(side || "").trim().toLowerCase() === "back" ? "back" : "front";
}

function sideEntryCovers(entry, hitSide) {
  if (entry == null || entry === "") return true;
  if (Array.isArray(entry)) {
    const norm = entry.map((s) => String(s || "").trim().toLowerCase()).filter(Boolean);
    if (!norm.length) return false;
    return norm.includes("both") || norm.includes(hitSide);
  }
  const s = String(entry).trim().toLowerCase();
  if (s === "both") return true;
  if (s === "none") return false;
  return s === hitSide;
}

function sideEntryIsNone(entry) {
  if (entry == null || entry === "") return false;
  if (Array.isArray(entry)) {
    const norm = entry.map((s) => String(s || "").trim().toLowerCase()).filter(Boolean);
    return norm.length === 0 || norm.every((s) => s === "none");
  }
  return String(entry).trim().toLowerCase() === "none";
}

/** Directional coverage check:
 *  - Undirected armor (no coverage_sides / direction) covers both front and back.
 *  - Front-only armor gives NO protection against a hit to the back (and vice versa).
 *  - Locked v1 rule: Helmet / head coverage ALWAYS covers the entire head front and back (unless explicitly "none"). */
export function armorCovers(a, zone = null, hitSide = "front") {
  const side = normalizeHitSide(hitSide);
  const hasZoneList = Array.isArray(a?.coverage) && a.coverage.length > 0;
  if (zone && hasZoneList && !a.coverage.includes(zone)) return false;

  const sidesMap = a?.coverage_sides && typeof a.coverage_sides === "object" && !Array.isArray(a.coverage_sides)
    ? a.coverage_sides : null;
  const pieceDir = a?.direction || a?.coverage_direction || "";

  if (zone === "head") {
    const headEntry = sidesMap && "head" in sidesMap ? sidesMap.head : pieceDir;
    return !sideEntryIsNone(headEntry);
  }
  if (zone) {
    if (sidesMap && zone in sidesMap) return sideEntryCovers(sidesMap[zone], side);
    if (pieceDir) return sideEntryCovers(pieceDir, side);
    return true;
  }
  if (pieceDir) return sideEntryCovers(pieceDir, side);
  if (sidesMap) {
    const relevant = hasZoneList ? a.coverage.filter((z) => z in sidesMap) : Object.keys(sidesMap);
    if (relevant.length > 0) {
      return relevant.some((z) => (z === "head" ? !sideEntryIsNone(sidesMap[z]) : sideEntryCovers(sidesMap[z], side)));
    }
  }
  return true;
}

const covers = (a, zone, hitSide = "front") => armorCovers(a, zone, hitSide);
const rating = (a, t) => asInt(a.rating?.[t]);

/** Durability v1: (rating - quality steps) x condition band of this piece on this zone. A spread hit (no zone)
 *  uses the zone-size-weighted average over the piece's covered zones. Pieces without durability data are fresh. */
function wornRating(a, t, zone) {
  const v = rating(a, t);
  if (v <= 0 || !a?.zoneDurability) return v;
  const c = zone ? armorZoneCondition(a, zone) : armorSpreadCondition(a);
  if (!c.tracked) return v;
  return armorRatingAfterWear(v, c.steps) * c.band;
}

export function rawArmor(armor, dtype, zone = null, hitSide = "front") {
  return (armor || []).filter((a) => covers(a, zone, hitSide)).reduce((s, a) => s + wornRating(a, dtype, zone), 0);
}

/** Each covering layer protects rating x (1 - bypass), rounded like Python, minus armour piercing, never below 0. */
export function effectiveArmor(armor, dtype, zone = null, armorPiercing = 0, bypass = 0, hitSide = "front") {
  let total = 0;
  for (const a of armor || []) {
    if (!covers(a, zone, hitSide)) continue;
    const v = wornRating(a, dtype, zone);
    if (v <= 0) continue;
    total += Math.max(0, (bypass ? roundHalfEven(v * (1 - bypass)) : v) - armorPiercing);
  }
  return total;
}

export function typeDamageMod(dtype, raw) {
  let mod = dtype === "piercing" ? COMBAT_RULES.piercing_damage_mod : 0;
  const light = COMBAT_RULES.slashing_bonus_vs_light;
  if (dtype === "slashing" && raw <= light.max_armor) mod += light.damage;
  return mod;
}

export function weaponArmorPiercing(weapon) {
  return weapon?.armor_piercing ? COMBAT_RULES.armor_piercing : 0;
}

/** The weapon's damage type that gets the most through this armour (first listed wins a tie), or the asked type.
 *  forced: a maneuver's damage_type (thrusts pierce, pommel and Mordhau are blunt) wins over everything. */
export function bestDamageType(weapon, armor, zone = null, wanted = null, { forced = null, bypass = 0, hitSide = "front" } = {}) {
  const listed = (Array.isArray(weapon?.damage_types) && weapon.damage_types.length)
    ? weapon.damage_types : [weapon?.damage_type || "blunt"];
  const types = forced ? [forced] : (wanted && listed.includes(wanted) ? [wanted] : listed);
  const base = asInt(weapon?.base_damage);
  const ap = weaponArmorPiercing(weapon);
  const through = (t) => base + typeDamageMod(t, rawArmor(armor, t, zone, hitSide)) - effectiveArmor(armor, t, zone, ap, bypass, hitSide);
  let best = types[0];
  for (const t of types) if (through(t) > through(best)) best = t;
  return best;
}

/** scripts/zone_hp.py spread_damage: split a normal hit over the eligible zones, proportional to zone max
 *  (largest remainder), throat and groin excluded, head floored at 1. current/maximum: {zone: number}. */
export function spreadDamage(current, maximum, damage, { excluded = COMBAT_RULES.spread_excluded,
  floor = COMBAT_RULES.spread_floor } = {}) {
  const zones = Object.keys(current);
  const taken = Object.fromEntries(zones.map((z) => [z, 0]));
  let remaining = Math.max(0, asInt(damage));
  while (remaining > 0) {
    const alive = zones.filter((z) => !excluded.includes(z) && current[z] - taken[z] > (floor[z] || 0));
    if (!alive.length) break;
    const weight = alive.reduce((s, z) => s + (maximum[z] || 1), 0);
    const shares = Object.fromEntries(alive.map((z) => [z, (remaining * (maximum[z] || 1)) / weight]));
    const alloc = Object.fromEntries(alive.map((z) => [z, Math.floor(shares[z])]));
    const leftover = remaining - alive.reduce((s, z) => s + alloc[z], 0);
    const order = [...alive].sort((a, b) => ((shares[b] - alloc[b]) - (shares[a] - alloc[a]))
      || ((maximum[b] || 1) - (maximum[a] || 1)) || (zones.indexOf(a) - zones.indexOf(b)));
    for (const z of order.slice(0, leftover)) alloc[z] += 1;
    let spent = 0;
    for (const z of alive) {
      const room = current[z] - taken[z] - (floor[z] || 0);
      const hit = Math.min(room, alloc[z]);
      taken[z] += hit;
      spent += hit;
    }
    remaining -= spent;
    if (spent === 0) break;
  }
  return Object.fromEntries(Object.entries(taken).filter(([, d]) => d > 0));
}

// --- pain and crippled limbs -----------------------------------------------------------------------------------
/** Pain from the zones as they stand. zones: {zone: {value, max}}; zoneDamageType: {zone: last damage type}. */
export function painState(zones, { zoneDamageType = {} } = {}) {
  let pain = 0;
  const partial = [];
  const crippled = [];
  for (const [z, v] of Object.entries(zones || {})) {
    const cur = asInt(v?.value);
    const max = asInt(v?.max);
    if (!max || VITAL.includes(z)) continue;
    let p = 0;
    if (cur <= 0) { p = PAIN_RULES.crippled; crippled.push(z); }
    else if (ARM_ZONES.includes(z) && cur < max * PAIN_RULES.partial_below) { p = PAIN_RULES.partial; partial.push(z); }
    if (p && zoneDamageType[z] === "blunt") p *= PAIN_RULES.blunt_pain_mult;
    pain += p;
  }
  return { pain: Math.min(PAIN_RULES.cap, Math.floor(pain)), partial, crippled,
    armCrippled: crippled.some((z) => ARM_ZONES.includes(z)), legCrippled: crippled.some((z) => LEG_ZONES.includes(z)) };
}

// --- maneuvers (combat_techniques.maneuvers_for / maneuver_valid / score_maneuver / choose_maneuver) ------------
/** The maneuvers of a weapon item for its grip: weapon.rules.maneuvers, or rules.two_hand_maneuvers in two hands. */
export function weaponManeuvers(weapon, { twoHanded = false } = {}) {
  const r = weapon?.rules || {};
  if (twoHanded && weapon?.two_hand_guard_set && Array.isArray(r.two_hand_maneuvers)) return r.two_hand_maneuvers;
  return Array.isArray(r.maneuvers) ? r.maneuvers : [];
}

export function maneuverValid(m, weapon, guardId, { trigger = "always", aimedZone = null, twoHanded = false } = {}) {
  const fx = m?.effects || {};
  if (fx.requires_feature && !(weapon?.features || []).includes(fx.requires_feature)) return false;
  const { order } = weaponGuards(weapon, { twoHanded });
  if (!asList(m.stance_required).includes(guardId) || !order.includes(guardId)) return false;
  const triggers = asList(m.trigger);
  if (!triggers.includes("always") && !triggers.includes(trigger || "always")) return false;
  const zones = asList(fx.aimed_zone);
  if (zones.length) return !!aimedZone && zones.includes(aimedZone);
  return true;
}

export function validManeuvers(weapon, guardId, opts = {}) {
  return weaponManeuvers(weapon, opts).filter((m) => maneuverValid(m, weapon, guardId, opts));
}

/** From a zone or list of zones, the least protected one (first wins a tie). */
export function pickZone(armor, zones, dtype, hitSide = "front") {
  const zs = asList(zones);
  if (!zs.length) return null;
  let best = zs[0];
  for (const z of zs) if (rawArmor(armor, dtype, z, hitSide) < rawArmor(armor, dtype, best, hitSide)) best = z;
  return best;
}

export function scoreManeuver(m, weapon, armor, hitSide = "front") {
  const e = m?.effects || {};
  const ap = weaponArmorPiercing(weapon);
  const zone = pickZone(armor, e.target_zone, e.damage_type || "slashing", hitSide);
  const t = e.damage_type || bestDamageType(weapon, armor, zone, null, { hitSide });
  const through = Math.max(0, asInt(weapon?.base_damage) + asInt(e.damage_bonus) + typeDamageMod(t, rawArmor(armor, t, zone, hitSide))
    - effectiveArmor(armor, t, zone, ap, Number(e.armor_bypass) || 0, hitSide));
  return through * 2 + asInt(e.attack_bonus) + (Number(e.defense_bonus) || 0) / 2 - asInt(e.stamina_cost_modifier);
}

/** ONE maneuver per action: the named one if valid here, "auto" = the best valid one. -> { maneuver, note } */
export function chooseManeuver(weapon, guardId, { name = null, armor = [], hitSide = "front", ...opts } = {}) {
  const valid = validManeuvers(weapon, guardId, opts);
  if (name && name !== "auto") {
    const m = valid.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
    return m ? { maneuver: m, note: "chosen" } : { maneuver: null, note: "not_valid" };
  }
  if (!valid.length) return { maneuver: null, note: "no_valid" };
  let best = valid[0];
  for (const m of valid) if (scoreManeuver(m, weapon, armor, hitSide) > scoreManeuver(best, weapon, armor, hitSide)) best = m;
  return { maneuver: best, note: "best" };
}

// --- conditions (combat_engine _cond_total / _consume) ----------------------------------------------------------
export function condTotal(conds, type, zones = null) {
  return (conds || []).filter((c) => c.type === type && (!zones || zones.includes(c.zone)))
    .reduce((s, c) => s + asInt(c.value), 0);
}
/** Remove the one-shot ("next") conditions of a type from conds (in place); returns their total value. */
export function consumeCond(conds, type) {
  let total = 0;
  for (let i = conds.length - 1; i >= 0; i--) {
    const c = conds[i];
    if (c.type === type && c.duration === "next") { total += Number.isFinite(Number(c.value)) ? asInt(c.value) : 1; conds.splice(i, 1); }
  }
  return total;
}

// --- critical hits, critical misses, riposte (owner's crit design) ------------------------------------------------
export const CRIT_RULES = {
  critical_hit_threshold: 95,     // rules/combat_rules.json critical_hit_threshold
  critical_miss_threshold: 5,     // rules/combat_rules.json critical_miss_threshold
  riposte_defense_penalty: 20,    // owner: the fumbler defends against the riposte at -20
  multipliers: { small: 1.25, one_hand: 1.5, hand_and_half: 1.75, two_hand: 2, large: 2, ranged: 1.5, default: 1.5 },
};
export const CRIT_TIERS = Object.keys(CRIT_RULES.multipliers);
const CRIT_TIER_BY_TYPE = {
  dagger: "small",
  "1H_sword": "one_hand", shortsword: "one_hand", sword: "one_hand", "1H_axe": "one_hand", "1H_blunt": "one_hand",
  thrown: "one_hand",
  "2H_sword": "two_hand", "2H_axe": "two_hand", "2H_hammer": "two_hand", polearm: "two_hand", staff: "two_hand",
  ranged: "ranged", gunpowder: "ranged",
};
const CRIT_SMALL_IDS = ["throwing_knife"];   // typed "thrown" in rules/weapons.json, light tier in the crit design

const CRIT_TIER_NAMES = { small: "Light", one_hand: "One-handed", hand_and_half: "Hand-and-a-half",
  two_hand: "Two-handed", large: "Large", ranged: "Ranged", default: "Standard" };

/** A natural d100 of 5 or lower. 0 or a missing roll is no roll at all. */
export function isFumble(roll) {
  const n = asInt(roll);
  return n >= 1 && n <= CRIT_RULES.critical_miss_threshold;
}

/** A natural 95+ is a critical hit only when the attack also hits. */
export function isCritical(roll, hit) {
  return !!hit && asInt(roll) >= CRIT_RULES.critical_hit_threshold;
}

/** The crit tier of a weapon: { tier, multiplier }. size_class "large" wins over the type. twoHanded is the grip
 *  from usesTwoHandGuards. A disarmed fighter's punch counts as the light tier. */
export function critTier(weapon, { twoHanded = false, disarmed = false } = {}) {
  const w = weapon || {};
  const type = String(w.weapon_type || w.type || "");
  let tier;
  if (disarmed) tier = "small";
  else if (String(w.size_class || "").toLowerCase() === "large") tier = "large";
  else if (w.two_hand_guard_set) tier = twoHanded ? "hand_and_half" : "one_hand";
  else if (CRIT_SMALL_IDS.includes(w.source_id)) tier = "small";
  else tier = Object.hasOwn(CRIT_TIER_BY_TYPE, type) ? CRIT_TIER_BY_TYPE[type] : "default";
  return { tier, multiplier: CRIT_RULES.multipliers[tier] };
}

/** Raw damage x multiplier, rounded once, halves to even. */
export function critDamage(raw, multiplier) {
  return raw > 0 ? roundHalfEven(raw * multiplier) : raw;
}

/** Who may riposte after an exchange: "defender" (the attacker fumbled), "attacker" (the defender fumbled) or "".
 *  Both fumbling cancel out; a fumble inside a riposte opens nothing. */
export function riposteSide({ attackFumble = false, defenseFumble = false, riposte = false } = {}) {
  if (riposte || !!attackFumble === !!defenseFumble) return "";
  return attackFumble ? "defender" : "attacker";
}

/**
 * One melee attack. Plain numbers in, plain numbers out.
 * attacker: { weaponSkill, dexterity, weapon (item.system), guard (guardInfo), twoHanded, maneuver (null | "auto" |
 *             name), conditions [], disarmed, pain }
 * defender: { dexterity, guard (guardInfo), defense ("parry"|"block"|"dodge"), shieldEquipped, blockMultiplier,
 *             hasWeapon, armor: [{rating, coverage}], conditions [], disarmed, pain, armCrippled }
 * rolls: { attack, defense, disarm } (1..100); options: { aimedZone, damageType, modifier, trigger, riposte, crits }
 */
export function resolveAttack(attacker, defender, rolls, { aimedZone = null, damageType = null, modifier = 0,
  trigger = "always", hitSide = "front", riposte = false, crits = true, attackerInFront = null } = {}) {
  const w = attacker.weapon || {};
  const ag = attacker.guard || guardInfo(w, "neutral");
  const dg = defender.guard || guardInfo({}, "neutral");
  const aConds = (attacker.conditions || []).map((c) => ({ ...c }));
  const dConds = (defender.conditions || []).map((c) => ({ ...c }));
  const armor = defender.armor || [];
  const side = normalizeHitSide(hitSide);

  // one maneuver per action (combat_engine: disarmed -> none; "lose next maneuver" is used up first)
  let maneuver = null;
  let maneuverNote = "none";
  // attacker.noCommonManeuvers (ogres, owner t19u): the common maneuvers cannot resolve, whatever was asked for;
  // nothing is consumed ("lose next maneuver" stays), the attack is a plain one.
  if (attacker.noCommonManeuvers) maneuverNote = attacker.maneuver ? "ogre" : "none";
  else if (attacker.disarmed) maneuverNote = "disarmed";
  else if (consumeCond(aConds, "lose_next_maneuver")) maneuverNote = "disrupted";
  else if (attacker.maneuver) {
    const c = chooseManeuver(w, ag.id, { name: attacker.maneuver, armor, hitSide: side, trigger, aimedZone,
      twoHanded: !!attacker.twoHanded });
    maneuver = c.maneuver;
    maneuverNote = c.note;
  }
  const fx = maneuver?.effects || {};

  const aimPen = aimedZone ? aimedPenalty(aimedZone) - Math.min(COMBAT_RULES.aim_relief_cap, asInt(fx.aim_relief)) : 0;
  const mod = asInt(modifier);
  const armPen = condTotal(aConds, "limb_disabled", ARM_ZONES);
  const aPain = Math.max(0, asInt(attacker.pain));
  const atk = asInt(rolls.attack) + asInt(attacker.weaponSkill) + Math.floor(asInt(attacker.dexterity) / 10)
    + ag.attack + asInt(fx.attack_bonus) + mod - aimPen - armPen - aPain;

  const chosenDefense = defenseUsed(defender.defense, { shieldEquipped: !!defender.shieldEquipped && !defender.shieldBroken,
    hasWeapon: defender.hasWeapon !== false && !defender.disarmed });
  // front-arc rule: from the rear 180 degrees Parry and Block are unavailable, so the blow is dodged instead.
  // attackerInFront: true = front, false = rear, null/undefined = tokens unknown (current behaviour).
  const defense = defenseForArc(chosenDefense, attackerInFront);
  const rearDefense = defense !== chosenDefense;
  const counter = Math.min(COMBAT_RULES.counter_defense_cap, consumeCond(dConds, "counter_defense"));
  const unbalanced = consumeCond(dConds, "unbalanced");
  const legPen = condTotal(dConds, "limb_disabled", LEG_ZONES);
  const dPain = Math.max(0, asInt(defender.pain));
  let def = asInt(rolls.defense) + Math.floor(asInt(defender.dexterity) / 10) + dg.defense + counter - unbalanced
    - legPen - dPain;
  const stripped = consumeCond(dConds, "shield_stripped");
  const shieldCounts = defense === "block" && !fx.ignore_shield && !stripped;
  const blockMult = shieldCounts ? (Number(defender.blockMultiplier) || COMBAT_RULES.default_block_multiplier) : 1;
  if (shieldCounts) def = Math.trunc(def * blockMult);
  const parryCrippled = defense === "parry" && !!defender.armCrippled;
  if (parryCrippled) def = Math.trunc(def * PAIN_RULES.crippled_arm_parry_mult);
  const ripostePen = riposte ? CRIT_RULES.riposte_defense_penalty : 0;   // last, so it is always exactly -20
  def -= ripostePen;

  // critical misses need an opposed roll: an undefended blow on a collapsed fighter has none
  const opposed = crits && !defender.collapsed;
  const attackFumble = opposed && isFumble(rolls.attack);
  const defenseFumble = opposed && isFumble(rolls.defense);

  const ap = weaponArmorPiercing(w);
  const attackerStamina = Math.max(0, asInt(w.stamina_cost) + asInt(fx.stamina_cost_modifier) + ag.stamina.offensive);
  const defenderStamina = Math.max(0, COMBAT_RULES.defense_stamina[defense] + dg.stamina.defensive);
  const out = {
    hit: !attackFumble && atk >= def, hitSide: side, attackRoll: asInt(rolls.attack), attackTotal: atk, defenseRoll: asInt(rolls.defense),
    defenseTotal: def, defense, blockMultiplier: blockMult, aimedZone: aimedZone || null, aimedPenalty: aimPen,
    modifier: mod, attackerGuard: ag.id, defenderGuard: dg.id, armorPiercing: ap,
    attackerStamina, defenderStamina, damageType: null, rawDamage: 0, armor: 0, damage: 0, zones: {}, zone: null,
    maneuver: maneuver ? maneuver.name : null, maneuverNote, attackerPain: aPain, defenderPain: dPain,
    armPenalty: armPen, legPenalty: legPen, unbalanced, counterDefense: counter, shieldStripped: !!stripped,
    parryCrippled, rearDefense, chosenDefense, disarmRoll: null, defenderDisarmed: false, effects: [],
    attackerConditions: aConds, defenderConditions: dConds,
    crit: false, critTier: null, critMultiplier: 1, baseRawDamage: 0,
    attackFumble, defenseFumble, riposteFor: riposteSide({ attackFumble, defenseFumble, riposte }),
    riposte: !!riposte, ripostePenalty: ripostePen,
  };
  if (defender.collapsed) {   // a collapsed fighter makes no active defence: an undefended blow
    Object.assign(out, { hit: true, defense: "none", defenseRoll: 0, defenseTotal: 0, defenderStamina: 0,
      blockMultiplier: 1, counterDefense: 0, parryCrippled: false, unbalanced: 0, legPenalty: 0, defenderPain: 0,
      shieldStripped: false, defenderCollapsed: true, ripostePenalty: 0,
      defenderConditions: (defender.conditions || []).map((c) => ({ ...c })) });
  }
  if (!out.hit) return out;

  let zone = aimedZone || null;
  if (!zone && fx.target_zone) zone = pickZone(armor, fx.target_zone, fx.damage_type || "slashing", side);
  const bypass = Number(fx.armor_bypass) || 0;
  let dtype = bestDamageType(w, armor, zone, damageType, { forced: fx.damage_type || null, bypass, hitSide: side });
  const raw = rawArmor(armor, dtype, zone, side);
  let dmg = asInt(w.base_damage) + typeDamageMod(dtype, raw) + asInt(fx.damage_bonus);
  if (attacker.disarmed) { dmg = 2; dtype = "blunt"; }               // combat_engine: a disarmed fighter punches
  if (w.durabilityBroken && !attacker.disarmed) dmg = 0;             // durability v1: a broken weapon deals no weapon damage
  out.baseRawDamage = dmg;
  if (crits && isCritical(rolls.attack, out.hit)) {                  // before armour; armour itself is untouched
    const { tier, multiplier } = critTier(w, { twoHanded: !!attacker.twoHanded, disarmed: !!attacker.disarmed });
    Object.assign(out, { crit: true, critTier: tier, critMultiplier: multiplier });
    dmg = critDamage(dmg, multiplier);
  }
  const protection = effectiveArmor(armor, dtype, zone, ap, bypass, side);
  out.zone = zone;
  out.damageType = dtype;
  out.rawDamage = dmg;
  out.armor = Math.min(Math.max(dmg, 0), protection);
  out.damage = Math.max(0, dmg - protection);

  // maneuver effects on a hit (combat_engine attack_roll "maneuver / perk effects on a hit")
  const fxOut = out.effects;
  if (fx.limb_disable && out.damage > 0 && zone && (ARM_ZONES.includes(zone) || LEG_ZONES.includes(zone))) {
    dConds.push({ type: "limb_disabled", zone, value: asInt(fx.limb_disable), duration: "fight" });
    fxOut.push({ id: "limb", zone, value: asInt(fx.limb_disable) });
  }
  if (asInt(fx.disarm_chance) > 0) {
    out.disarmRoll = asInt(rolls.disarm);
    if (out.disarmRoll > 0 && out.disarmRoll <= asInt(fx.disarm_chance)) {
      out.defenderDisarmed = true;
      fxOut.push({ id: "disarmed" });
    }
  }
  if (fx.target_lose_next_maneuver) {
    dConds.push({ type: "lose_next_maneuver", value: 1, duration: "next" });
    fxOut.push({ id: "lose_maneuver" });
  }
  if (fx.target_defense_penalty_next) {
    dConds.push({ type: "unbalanced", value: asInt(fx.target_defense_penalty_next), duration: "next" });
    fxOut.push({ id: "unbalanced", value: asInt(fx.target_defense_penalty_next) });
  }
  if (fx.target_initiative_penalty_next) {
    dConds.push({ type: "initiative", value: -asInt(fx.target_initiative_penalty_next), duration: "next" });
    fxOut.push({ id: "initiative", value: asInt(fx.target_initiative_penalty_next) });
  }
  if (fx.strip_shield) {
    dConds.push({ type: "shield_stripped", value: 1, duration: "next" });
    fxOut.push({ id: "shield_stripped" });
  }
  if (fx.counter_defense_next) {
    aConds.push({ type: "counter_defense", value: asInt(fx.counter_defense_next), duration: "next" });
    fxOut.push({ id: "counter", value: asInt(fx.counter_defense_next) });
  }
  return out;
}

/** Which zones lose how much: an aimed hit goes to its one zone, a normal hit is spread (zone_hp normal_hit). */
export function damageToZones(zones, damage, aimedZone = null) {
  const cur = {};
  const max = {};
  for (const [z, v] of Object.entries(zones || {})) { cur[z] = asInt(v?.value); max[z] = asInt(v?.max); }
  if (damage <= 0) return {};
  if (aimedZone && aimedZone in cur) return { [aimedZone]: Math.min(damage, Math.max(0, cur[aimedZone])) || 0 };
  return spreadDamage(cur, max, damage);
}

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}


const LOCATION_PHRASE = {
  head: "the head", throat: "the throat", chest: "the chest", stomach: "the stomach", groin: "the groin",
  left_upper_arm: "the left upper arm", right_upper_arm: "the right upper arm",
  left_lower_arm: "the left forearm", right_lower_arm: "the right forearm",
  left_upper_leg: "the left thigh", right_upper_leg: "the right thigh",
  left_lower_leg: "the left shin", right_lower_leg: "the right shin",
};

/** Short immersive hit-location line from the zones actually hit. */
export function hitLocationPhrase(zones, L = {}) {
  const names = (zones || []).filter(Boolean).map((z) => L.location?.[z] || LOCATION_PHRASE[z] || String(z).replace(/_/g, " "));
  if (!names.length) return "";
  const where = names.length === 1 ? names[0] : names.slice(0, -1).join(", ") + " and " + names.at(-1);
  const tpl = L.bitesInto || "The blow bites into {where}.";
  return String(tpl).replace("{where}", where);
}

/** Chat card. Only visible numbers: names, weapon, guards, maneuver, rolls, totals, pain, defence, damage, zones,
 *  effects. No hidden stats. L.fx holds the effect texts with {zone} / {value}; L.note the maneuver notes. */
export function combatChatHtml(r, { attacker, defender, weapon, attackerGuard, defenderGuard, zoneLabels = {} }, L) {
  const e = escapeHtml;
  const zl = (z) => zoneLabels[z] || z;
  const zones = Object.entries(r.zones || {}).map(([z, d]) => `${e(zl(z))} \u2212${d}`).join(", ");
  const minus = (label, n) => (n ? ` &middot; ${e(label)} \u2212${n}` : "");
  const lines = [
    `<h3>${e(attacker)} \u2192 ${e(defender)}</h3>`,
    `<p class="line">${e(weapon)} &middot; ${e(attackerGuard)}${r.hitSide === "back" ? ` &middot; ${e(L.back || "Back")}` : ""}${r.aimedZone ? ` &middot; ${e(L.aimed)}: ${e(zl(r.aimedZone))} (\u2212${r.aimedPenalty})` : ""}${r.modifier ? ` &middot; ${r.modifier > 0 ? "+" : "\u2212"}${Math.abs(r.modifier)}` : ""}</p>`,
  ];
  const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (all, k) => (k in v ? String(v[k]) : all));
  if (r.riposte) lines.push(`<p class="line riposte"><b>${e(fill(L.riposte || "Riposte (free, defender \u2212{value})", { value: r.ripostePenalty }))}</b></p>`);
  if (r.maneuver) lines.push(`<p class="line maneuver">${e(L.maneuver || "Maneuver")}: <b>${e(r.maneuver)}</b></p>`);
  else if (r.maneuverNote && r.maneuverNote !== "none" && L.note?.[r.maneuverNote]) {
    lines.push(`<p class="line maneuver muted">${e(L.note[r.maneuverNote])}</p>`);
  }
  lines.push(`<p class="line">${e(L.attack)}: ${r.attackRoll} \u2192 <b>${r.attackTotal}</b>${minus(L.pain || "pain", r.attackerPain)}${minus(L.armHurt || "arm", r.armPenalty)}</p>`);
  if (r.rearDefense && !r.defenderCollapsed) lines.push(`<p class="line rear">${e(L.rearDefense || "Attacked from behind: no parry or block")}</p>`);
  if (r.defense === "none" || r.defenderCollapsed) lines.push(`<p class="line">${e(L.none || "Defence: none (collapsed)")}</p>`);
  else lines.push(`<p class="line">${e(L[r.defense])} (${e(defenderGuard)}): ${r.defenseRoll} \u2192 <b>${r.defenseTotal}</b>${r.defense === "block" && r.blockMultiplier !== 1 ? ` (\u00d7${r.blockMultiplier})` : ""}${minus(L.pain || "pain", r.defenderPain)}${minus(L.unbalanced || "unbalanced", r.unbalanced)}${minus(L.legHurt || "leg", r.legPenalty)}${minus(L.ripostePen || "riposte", r.ripostePenalty)}${r.counterDefense ? ` &middot; ${e(L.counter || "counter")} +${r.counterDefense}` : ""}${r.parryCrippled ? ` &middot; ${e(L.parryCrippled || "crippled arm")} \u00d70.8` : ""}${r.shieldStripped ? ` &middot; ${e(L.fx?.shield_stripped || "shield hooked aside")}` : ""}</p>`);
  if (r.hit) {
    const where = !r.aimedZone && r.zone ? ` &middot; ${e(zl(r.zone))}` : "";
    if (r.crit) {
      const mult = Number.isInteger(r.critMultiplier) ? r.critMultiplier.toFixed(1) : String(r.critMultiplier);
      const tier = L.critTier?.[r.critTier] || CRIT_TIER_NAMES[r.critTier] || r.critTier;
      lines.push(`<p class="line crit"><b>${e(fill(L.crit || "Critical hit \u00d7{mult} ({tier})", { mult, tier }))}</b>: ${r.baseRawDamage} \u2192 ${r.rawDamage}</p>`);
    }
    lines.push(`<p class="outcome hit">${e(L.hit)}: <b>${r.damage}</b> ${e(L.damage)} (${e(L[r.damageType] || r.damageType)}; ${r.rawDamage} \u2212 ${e(L.armor)} ${r.armor}${r.armorPiercing ? `, ${e(L.ap)} ${r.armorPiercing}` : ""})${where}</p>`);
    if (zones) lines.push(`<p class="line zones">${zones}</p>`);
    const fx = (r.effects || []).map((f) => String(L.fx?.[f.id] || f.id)
      .replace("{zone}", zl(f.zone || "")).replace("{value}", String(f.value ?? ""))).filter(Boolean);
    if (fx.length) lines.push(`<p class="line effects">${fx.map(e).join(" &middot; ")}</p>`);
  } else {
    lines.push(`<p class="outcome miss">${e(L.miss)}</p>`);
  }
  if (r.hit && r.aimedZone) {
    const phrase = hitLocationPhrase([r.aimedZone], L);
    if (phrase) lines.push('<p class="line location">' + e(phrase) + '</p>');
  }
  if (r.wear) {
    const wear = wearPublicHtml(r.wear, L, { escape: e });
    if (wear) lines.push(wear);
  }
  if (r.attackFumble || r.defenseFumble) {
    const who = [r.attackFumble ? attacker : "", r.defenseFumble ? defender : ""].filter(Boolean).join(", ");
    const text = r.riposteFor ? (L.fumbleOpen || "Critical miss: riposte opened") : (L.fumble || "Critical miss: no riposte");
    const taker = r.riposteFor === "defender" ? defender : attacker;
    const detail = fill(L.fumbledBy || "{name} fumbled", { name: who })
      + (r.riposteFor ? `, ${fill(L.riposteFor || "{name} may riposte", { name: taker })}` : "");
    lines.push(`<p class="line fumble"><b>${e(text)}</b> (${e(detail)})</p>`);
  }
  return `<div class="breath-combat ${r.hit ? "hit" : "miss"}">${lines.join("")}</div>`;
}
