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
// Not modelled here (see docs/scenes/Combat_Test_Knight_vs_Bandits.md "Gaps"): maneuvers, mastery and perks,
// pain and stress penalties (stress is a hidden stat and is never read), conditions, durability wear, AP.
// Hidden stats are never read or written. Breath (passive, GM-only) is never computed or shown here.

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
};
export const DEFENSES = ["parry", "block", "dodge"];
export const DAMAGE_TYPES = ["slashing", "piercing", "blunt"];

const asInt = (v) => Math.trunc(Number(v) || 0);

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

/** combat_engine: a longsword uses its two-hand guards with no shield and a grip that is not one_hand. */
export function usesTwoHandGuards(weapon, { shieldEquipped = false, grip = "two_hands" } = {}) {
  return !!(weapon?.two_hand_guard_set && !shieldEquipped && grip !== "one_hand");
}

/** Normalised guard, like combat_techniques.guard_info: {id, name, type, attack, defense, stamina, generic}. */
export function guardInfo(weapon, guardId, opts = {}) {
  const { guards, order, def } = weaponGuards(weapon, opts);
  const id = String(guardId || "").toLowerCase();
  if (!order.length || STANCE_TYPES.includes(id)) {
    const type = STANCE_TYPES.includes(id) ? id : "neutral";
    const s = STANCES[type];
    return { id: type, name: type, type, attack: s.attack, defense: s.defense, stamina: { ...s.stamina }, generic: true };
  }
  const gid = order.includes(id) ? id : (order.includes(def) ? def : order[0]);
  const g = guards[gid];
  return { id: gid, name: g.name || gid, type: g.type || "neutral", attack: asInt(g.attack), defense: asInt(g.defense),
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
// armor = [{ rating: {slashing, piercing, blunt}, coverage: [zones] }]  (the worn armour items' system data)
const covers = (a, zone) => !zone || !Array.isArray(a.coverage) || !a.coverage.length || a.coverage.includes(zone);
const rating = (a, t) => asInt(a.rating?.[t]);

export function rawArmor(armor, dtype, zone = null) {
  return (armor || []).filter((a) => covers(a, zone)).reduce((s, a) => s + rating(a, dtype), 0);
}

export function effectiveArmor(armor, dtype, zone = null, armorPiercing = 0) {
  let total = 0;
  for (const a of armor || []) {
    if (!covers(a, zone)) continue;
    const v = rating(a, dtype);
    if (v <= 0) continue;
    total += Math.max(0, v - armorPiercing);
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

/** The weapon's damage type that gets the most through this armour (first listed wins a tie), or the asked type. */
export function bestDamageType(weapon, armor, zone = null, wanted = null) {
  const listed = (Array.isArray(weapon?.damage_types) && weapon.damage_types.length)
    ? weapon.damage_types : [weapon?.damage_type || "blunt"];
  const types = wanted && listed.includes(wanted) ? [wanted] : listed;
  const base = asInt(weapon?.base_damage);
  const ap = weaponArmorPiercing(weapon);
  const through = (t) => base + typeDamageMod(t, rawArmor(armor, t, zone)) - effectiveArmor(armor, t, zone, ap);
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

/**
 * One melee attack. Plain numbers in, plain numbers out.
 * attacker: { weaponSkill, dexterity, weapon (item.system), guard (guardInfo) }
 * defender: { dexterity, guard (guardInfo), defense ("parry"|"block"|"dodge"), shieldEquipped, blockMultiplier,
 *             hasWeapon, armor: [{rating, coverage}] }
 * rolls: { attack, defense } (1..100); options: { aimedZone, damageType, modifier }
 */
export function resolveAttack(attacker, defender, rolls, { aimedZone = null, damageType = null, modifier = 0 } = {}) {
  const w = attacker.weapon || {};
  const ag = attacker.guard || guardInfo(w, "neutral");
  const dg = defender.guard || guardInfo({}, "neutral");
  const aimPen = aimedPenalty(aimedZone);
  const mod = asInt(modifier);
  const atk = asInt(rolls.attack) + asInt(attacker.weaponSkill) + Math.floor(asInt(attacker.dexterity) / 10)
    + ag.attack + mod - aimPen;

  const defense = defenseUsed(defender.defense, { shieldEquipped: !!defender.shieldEquipped,
    hasWeapon: defender.hasWeapon !== false });
  let def = asInt(rolls.defense) + Math.floor(asInt(defender.dexterity) / 10) + dg.defense;
  const blockMult = defense === "block" ? (Number(defender.blockMultiplier) || COMBAT_RULES.default_block_multiplier) : 1;
  if (defense === "block") def = Math.trunc(def * blockMult);

  const ap = weaponArmorPiercing(w);
  const attackerStamina = Math.max(0, asInt(w.stamina_cost) + ag.stamina.offensive);
  const defenderStamina = Math.max(0, COMBAT_RULES.defense_stamina[defense] + dg.stamina.defensive);
  const out = {
    hit: atk >= def, attackRoll: asInt(rolls.attack), attackTotal: atk, defenseRoll: asInt(rolls.defense),
    defenseTotal: def, defense, blockMultiplier: blockMult, aimedZone: aimedZone || null, aimedPenalty: aimPen,
    modifier: mod, attackerGuard: ag.id, defenderGuard: dg.id, armorPiercing: ap,
    attackerStamina, defenderStamina, damageType: null, rawDamage: 0, armor: 0, damage: 0, zones: {},
  };
  if (!out.hit) return out;
  const zone = aimedZone || null;
  const armor = defender.armor || [];
  const dtype = bestDamageType(w, armor, zone, damageType);
  const raw = rawArmor(armor, dtype, zone);
  const dmg = asInt(w.base_damage) + typeDamageMod(dtype, raw);
  const protection = effectiveArmor(armor, dtype, zone, ap);
  out.damageType = dtype;
  out.rawDamage = dmg;
  out.armor = Math.min(Math.max(dmg, 0), protection);
  out.damage = Math.max(0, dmg - protection);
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

/** Chat card. Only visible numbers: names, weapon, guards, rolls, totals, defence, damage, zones. No hidden stats. */
export function combatChatHtml(r, { attacker, defender, weapon, attackerGuard, defenderGuard, zoneLabels = {} }, L) {
  const e = escapeHtml;
  const zones = Object.entries(r.zones || {}).map(([z, d]) => `${e(zoneLabels[z] || z)} \u2212${d}`).join(", ");
  const lines = [
    `<h3>${e(attacker)} \u2192 ${e(defender)}</h3>`,
    `<p class="line">${e(weapon)} &middot; ${e(attackerGuard)}${r.aimedZone ? ` &middot; ${e(L.aimed)}: ${e(zoneLabels[r.aimedZone] || r.aimedZone)} (\u2212${r.aimedPenalty})` : ""}${r.modifier ? ` &middot; ${r.modifier > 0 ? "+" : "\u2212"}${Math.abs(r.modifier)}` : ""}</p>`,
    `<p class="line">${e(L.attack)}: ${r.attackRoll} \u2192 <b>${r.attackTotal}</b></p>`,
    `<p class="line">${e(L[r.defense])} (${e(defenderGuard)}): ${r.defenseRoll} \u2192 <b>${r.defenseTotal}</b>${r.defense === "block" ? ` (\u00d7${r.blockMultiplier})` : ""}</p>`,
  ];
  if (r.hit) {
    lines.push(`<p class="outcome hit">${e(L.hit)}: <b>${r.damage}</b> ${e(L.damage)} (${e(L[r.damageType] || r.damageType)}; ${r.rawDamage} \u2212 ${e(L.armor)} ${r.armor}${r.armorPiercing ? `, ${e(L.ap)} ${r.armorPiercing}` : ""})</p>`);
    if (zones) lines.push(`<p class="line zones">${zones}</p>`);
  } else {
    lines.push(`<p class="outcome miss">${e(L.miss)}</p>`);
  }
  return `<div class="breath-combat ${r.hit ? "hit" : "miss"}">${lines.join("")}</div>`;
}
