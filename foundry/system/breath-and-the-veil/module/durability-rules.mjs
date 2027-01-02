// Breath and the Veil - durability v1, pure rules (no Foundry globals; Node tests import this file).
//
// Ports the existing rules, no new numbers:
//   rules/combat_rules.json weapon_durability { loss_per_attack 0.5, loss_on_parry 1.0, break_threshold 0 }
//   rules/combat_rules.json shield_system.durability_loss { on_block 1, on_crit_block 2 }
//   rules/combat_rules.json durability { mark 0.30 of current max, -0.05 of original max per mark,
//                                        quality step per 0.10 of original max, field repair cap 0.85 }
//   scripts/durability.py Wear (marks, counter, clamp, repair, quality steps, weapon damage per step)
//   scripts/armor_system.py per-zone split max(1, max_durability // zones), condition bands, 20% armour wear,
//                           armour-piercing x2
// Owner decisions (durability v1): spread armour wear is shared over the hit zones in proportion to zone size and
// keeps fractions; Foundry's stacked armour model stays, only condition bands and quality are added; a shield block
// wears only the shield; a dodge wears nothing; marks apply to weapons, armour zones and shields.
// TODO (later): axe edge, ogre x3 wear for medium weapons in ogre hands (racial-gear-rules durability_loss_mult).
import { BASE_ZONES } from "./character.mjs";

export const DURABILITY_RULES = {
  weapon_loss_per_attack: 0.5,          // rules/combat_rules.json weapon_durability.loss_per_attack
  weapon_loss_on_parry: 1.0,            // rules/combat_rules.json weapon_durability.loss_on_parry
  weapon_break_threshold: 0,            // rules/combat_rules.json weapon_durability.break_threshold
  shield_loss_on_block: 1,              // rules/combat_rules.json shield_system.durability_loss.on_block
  shield_loss_on_crit_block: 2,         // rules/combat_rules.json shield_system.durability_loss.on_crit_block
  mark_fraction_of_current_max: 0.30,   // rules/combat_rules.json durability.mark_fraction_of_current_max
  mark_loss_fraction_of_original_max: 0.05, // rules/combat_rules.json durability.mark_loss_fraction_of_original_max
  quality_step_fraction_of_original_max: 0.10, // rules/combat_rules.json durability.quality_step_fraction_of_original_max
  field_repair_cap: 0.85,               // rules/combat_rules.json durability.field_repair_cap
  armor_rating_per_step: 1,             // rules/combat_rules.json durability.armor_rating_per_step
  armor_wear_fraction: 0.20,            // scripts/armor_system.py ARMOR_WEAR_FRACTION
  ap_durability_mult: 2,                // scripts/armor_system.py AP_DURABILITY_MULT
  critical_hit_threshold: 95,           // rules/combat_rules.json critical_hit_threshold
};
const EPS = 1e-9;
const SPREAD_EXCLUDED = ["throat", "groin"];   // rules/combat_rules.json zone_hp.spread_excluded

const num = (v, d = 0) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : d);
const round6 = (x) => Math.round(x * 1e6) / 1e6;
/** scripts/durability.py half_up: round half up, not banker's rounding. */
export function halfUp(x) { return Math.floor(x + 0.5 + EPS); }
/** Display helper: at most 2 decimals, no trailing zeros. */
export function fmtDur(x) { return String(Math.round(num(x) * 100) / 100); }

// --- permanent wear (scripts/durability.py Wear) ---------------------------------------------------------------
export function currentMax(state) {
  const v = num(state.original_max) * (1 - num(state.marks) * DURABILITY_RULES.mark_loss_fraction_of_original_max);
  return v <= EPS ? 0 : round6(v);
}
export function isDestroyed(state) {
  return num(state.original_max) > 0 && currentMax(state) <= 0;
}
export function qualitySteps(state) {
  const o = num(state.original_max);
  if (o <= 0) return 0;
  const lost = Math.min(1, num(state.marks) * DURABILITY_RULES.mark_loss_fraction_of_original_max);
  return Math.floor(lost / DURABILITY_RULES.quality_step_fraction_of_original_max + EPS);
}

/** Take `points` off one durability pool. Returns { state, lost, marks, broken, destroyed } with a NEW state.
 *  Marks: every time the loss since the last mark reaches 30% of the CURRENT max, the current max drops by 5% of
 *  the ORIGINAL max and the counter keeps the remainder. Current durability is clamped to the current max. */
export function loseDurability(state, points) {
  const s = { value: num(state.value), original_max: num(state.original_max), marks: Math.trunc(num(state.marks)),
    counter: num(state.counter) };
  const before = s.value;
  const wasBroken = before <= 0;
  const wasDestroyed = isDestroyed(s);
  const p = num(points);
  if (p <= 0 || wasDestroyed || before <= 0) {
    return { state: { ...s, max: currentMax(s) }, lost: 0, marks: 0, broken: false, destroyed: false };
  }
  let cur = Math.max(0, before - p);
  const lost = before - cur;
  s.counter += lost;
  let newMarks = 0;
  while (!isDestroyed(s) && s.counter + EPS >= DURABILITY_RULES.mark_fraction_of_current_max * currentMax(s)) {
    s.counter -= DURABILITY_RULES.mark_fraction_of_current_max * currentMax(s);
    s.marks += 1;
    newMarks += 1;
  }
  if (isDestroyed(s)) s.counter = 0;
  else if (s.counter < EPS) s.counter = 0;
  s.counter = round6(s.counter);
  cur = Math.min(cur, currentMax(s));
  if (isDestroyed(s)) cur = 0;
  s.value = round6(cur);
  return { state: { ...s, max: currentMax(s) }, lost: round6(lost), marks: newMarks,
    broken: !wasBroken && s.value <= 0 && !isDestroyed(s), destroyed: !wasDestroyed && isDestroyed(s) };
}

/** scripts/durability.py Wear.repair: restore up to the current max; never resets the counter. With field = true,
 *  the field rule applies: more than half of the current max missing -> one repair stops at 85% of it. */
export function repairDurability(state, points, { field = true } = {}) {
  const cmax = currentMax(state);
  if (cmax <= 0) return { ...state, value: 0, max: 0 };
  const cur = Math.min(num(state.value), cmax);
  let cap = cmax;
  if (field && (cmax - cur) > cmax * 0.5) cap = cmax * DURABILITY_RULES.field_repair_cap;
  return { ...state, value: round6(Math.max(cur, Math.min(cur + Math.max(0, num(points)), cap))), max: cmax };
}

// --- quality ---------------------------------------------------------------------------------------------------
/** scripts/durability.py weapon_loss_per_step. */
export function weaponLossPerStep(baseDamage) {
  let n = halfUp(num(baseDamage) / 10);
  if (num(baseDamage) >= 5) n = Math.max(1, n);
  return n;
}
/** scripts/durability.py weapon_damage_after_wear. broken (0 durability) -> 0; otherwise never below 1. */
export function weaponDamageAfterWear(baseDamage, steps, broken = false) {
  if (broken) return 0;
  const base = halfUp(num(baseDamage));
  if (base <= 0) return 0;
  return Math.max(1, base - steps * weaponLossPerStep(baseDamage));
}
/** scripts/durability.py armor_rating_after_wear. */
export function armorRatingAfterWear(rating, steps) {
  return Math.max(0, num(rating) - steps * DURABILITY_RULES.armor_rating_per_step);
}

// --- armour condition bands (scripts/armor_system.py _condition_multiplier) ------------------------------------
export function conditionMultiplier(current, max) {
  const cur = Math.max(0, num(current));
  const pct = cur / Math.max(EPS, num(max));
  if (cur <= 0) return 0;
  if (pct >= 0.75) return 1.0;
  if (pct >= 0.5) return 0.75;
  if (pct >= 0.25) return 0.5;
  return 0.25;
}

// --- per-zone armour durability ----------------------------------------------------------------------------------
/** THE per-zone derivation, kept in one place. Owner decision (Option B): split the piece's max_durability over its
 *  covered zones in proportion to zone HP, so bigger zones get more (Full Plate chest 143 x 20 / 100 = 28.6).
 *  Weights are the STANDARD human zone HP table (character.mjs BASE_ZONES, from scripts/zone_hp.py), not the
 *  wearer's own zone HP, so an item's durability does not change with who wears it. Floats are kept; the last
 *  covered zone takes the rounding remainder so the zones sum exactly to max_durability.
 *  -> { zone: durability } */
export function perZoneArmorDurability(maxDurability, coverage) {
  const zones = Array.isArray(coverage) ? coverage : [];
  const md = Math.max(0, num(maxDurability));
  const out = {};
  if (!zones.length) return out;
  const w = zones.map((z) => BASE_ZONES[z] || 1);
  const wsum = w.reduce((a, b) => a + b, 0);
  let used = 0;
  zones.forEach((z, i) => {
    const v = i === zones.length - 1 ? round6(md - used) : round6(md * w[i] / wsum);
    out[z] = Math.max(0, v);
    used = round6(used + out[z]);
  });
  return out;
}

const freshZone = (orig) => ({ value: orig, max: orig, original_max: orig, marks: 0, counter: 0 });

function normalizeZone(z, fallbackOrig) {
  const orig = num(z?.original_max, num(z?.max, fallbackOrig));
  const s = { value: num(z?.value, orig), original_max: orig, marks: Math.trunc(num(z?.marks)), counter: num(z?.counter) };
  s.max = currentMax(s);
  s.value = round6(Math.max(0, Math.min(s.value, s.max)));
  return s;
}

/** Per-zone durability of an armour item, lazily initialised from the old whole-piece system.durability.
 *  A whole piece that was already worn (value < max) starts every zone at the same fraction. */
export function armorZoneState(system) {
  const sys = system || {};
  const coverage = Array.isArray(sys.coverage) ? sys.coverage : [];
  const stored = sys.zone_durability && typeof sys.zone_durability === "object" ? sys.zone_durability : null;
  const whole = sys.durability && typeof sys.durability === "object" ? sys.durability : null;
  const perZone = perZoneArmorDurability(whole ? whole.max : 0, coverage);
  const fallbackOf = (z) => (z in perZone ? perZone[z] : 0);
  const out = {};
  let frac = 1;
  if (whole && num(whole.max) > 0 && Number.isFinite(Number(whole.value))) frac = Math.max(0, Math.min(1, num(whole.value) / num(whole.max)));
  for (const z of coverage) {
    if (stored && stored[z] && typeof stored[z] === "object") out[z] = normalizeZone(stored[z], fallbackOf(z));
    else if (whole && num(whole.max) > 0) {
      const s = freshZone(fallbackOf(z));
      s.value = round6(fallbackOf(z) * frac);
      out[z] = s;
    }
  }
  return out;
}

/** Whole-piece durability kept in sync for the Armory: the SUM of the zones' current values and current maxima. */
export function armorWholeDurability(zoneState) {
  const zs = Object.values(zoneState || {});
  return { value: Math.round(zs.reduce((s, z) => s + num(z.value), 0)), max: Math.round(zs.reduce((s, z) => s + num(z.max), 0)) };
}

/** The update that stores a new zone state on an armour item (zones plus the synced whole-piece field). */
export function armorUpdate(zoneState) {
  return { "system.zone_durability": zoneState, "system.durability": armorWholeDurability(zoneState) };
}

/** Condition of one piece on one zone: { band, steps, tracked }. Untracked (no durability data) = fresh. */
export function armorZoneCondition(piece, zone) {
  const zs = piece?.zoneDurability;
  if (!zs || !zone || !(zone in zs)) return { band: 1, steps: 0, tracked: false };
  const s = zs[zone];
  return { band: conditionMultiplier(s.value, s.max), steps: qualitySteps(s), tracked: true };
}

/** Spread hit (no single zone): the zone-size-weighted average over the covered zones a spread hit can reach. */
export function armorSpreadCondition(piece) {
  const zs = piece?.zoneDurability;
  if (!zs) return { band: 1, steps: 0, tracked: false };
  let zones = Object.keys(zs).filter((z) => !SPREAD_EXCLUDED.includes(z));
  if (!zones.length) zones = Object.keys(zs);
  if (!zones.length) return { band: 1, steps: 0, tracked: false };
  let wsum = 0, band = 0, steps = 0;
  for (const z of zones) {
    const w = BASE_ZONES[z] || 1;
    wsum += w;
    band += w * conditionMultiplier(zs[z].value, zs[z].max);
    steps += w * qualitySteps(zs[z]);
  }
  return { band: band / wsum, steps: steps / wsum, tracked: true };
}

// --- weapons and shields -----------------------------------------------------------------------------------------
/** Weapon durability state. Old data: the integer system.durability is the original max (and starts full). */
export function weaponWearState(system) {
  const sys = system || {};
  const w = sys.wear;
  if (w && typeof w === "object" && num(w.original_max) > 0) return normalizeZone(w, num(w.original_max));
  const orig = num(sys.durability);
  return orig > 0 ? freshZone(orig) : null;   // no durability data: untracked, never breaks
}
export function weaponUpdate(state) {
  return { "system.wear": state, "system.durability": Math.max(0, Math.floor(state.value + EPS)) };
}
export function weaponBroken(system) {
  const s = weaponWearState(system);
  return !!s && s.value <= DURABILITY_RULES.weapon_break_threshold;
}
/** The weapon as combat sees it: base damage after quality steps, 0 when broken. Untracked weapons unchanged. */
export function wornWeaponSystem(system) {
  const s = weaponWearState(system);
  if (!s || !system) return system;
  const broken = s.value <= 0;
  const dmg = weaponDamageAfterWear(system.base_damage, qualitySteps(s), broken);
  return dmg === num(system.base_damage) ? system : { ...system, base_damage: dmg, durabilityBroken: broken };
}

/** Shield durability state (gear; the rules value lives in system.rules.durability, the wear in system.wear). */
export function shieldWearState(system) {
  const sys = system || {};
  const w = sys.wear;
  if (w && typeof w === "object" && num(w.original_max) > 0) return normalizeZone(w, num(w.original_max));
  const orig = num(sys.rules?.durability);
  return orig > 0 ? freshZone(orig) : null;
}
export function shieldUpdate(state) {
  return { "system.wear": state };
}
export function shieldBroken(system) {
  const s = shieldWearState(system);
  return !!s && s.value <= 0;
}

// --- wear report for one exchange --------------------------------------------------------------------------------
const SPREAD_W = (z) => BASE_ZONES[z] || 1;

/** Share `loss` over zones in proportion to zone size, keeping fractions. A zone that runs out passes its rest on. */
export function shareProportionally(loss, zones, capacity) {
  const out = {};
  let pool = zones.filter((z) => (capacity[z] ?? 0) > EPS);
  let remaining = loss;
  while (remaining > EPS && pool.length) {
    const wsum = pool.reduce((s, z) => s + SPREAD_W(z), 0);
    let spill = 0;
    const next = [];
    for (const z of pool) {
      const want = remaining * SPREAD_W(z) / wsum;
      const room = capacity[z] - (out[z] || 0);
      const take = Math.min(want, room);
      out[z] = (out[z] || 0) + take;
      spill += want - take;
      if (room - take > EPS) next.push(z);
    }
    remaining = spill;
    if (next.length === pool.length) break;
    pool = next;
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v > EPS).map(([z, v]) => [z, round6(v)]));
}

/**
 * Wear of one exchange. gear:
 *   attackerWeapon: { id, name, system } | null (null = unarmed / disarmed punch)
 *   defenderWeapon: { id, name, system } | null
 *   defenderShield: { id, name, system } | null
 *   defenderArmor:  [{ id, name, system }]  worn pieces
 * result: the resolveAttack output (hit, defense, attackRoll, crit, rawDamage, armor, zone, aimedZone, hitSide, armorPiercing)
 * -> { attacker: [entry], defender: [entry] }; entry = { kind, id, name, zone?, loss, before, after, max, marks, broken, destroyed }
 */
export function wearReport(result, gear, { covers = () => true } = {}) {
  const rep = { attacker: [], defender: [] };
  const r = result || {};
  const defense = r.defense;
  const parried = !r.hit && defense === "parry" && !r.attackFumble;
  const blocked = !r.hit && defense === "block" && !r.attackFumble;
  const connected = !!r.hit || parried || blocked;
  if (!connected) return rep;

  const aw = gear.attackerWeapon;
  if (aw) {
    const s = weaponWearState(aw.system);
    if (s) {
      const x = loseDurability(s, DURABILITY_RULES.weapon_loss_per_attack);
      if (x.lost > 0) rep.attacker.push(entry("weapon", aw, null, x, s));
    }
  }
  if (parried && gear.defenderWeapon) {
    const dw = gear.defenderWeapon;
    const s = weaponWearState(dw.system);
    if (s) {
      const x = loseDurability(s, DURABILITY_RULES.weapon_loss_on_parry);
      if (x.lost > 0) rep.defender.push(entry("weapon", dw, null, x, s));
    }
  }
  if (blocked && gear.defenderShield) {
    const sh = gear.defenderShield;
    const s = shieldWearState(sh.system);
    if (s) {
      // a block that holds is never a damaging crit; a natural 95+ attack that the shield still stopped counts
      const critBlock = num(r.attackRoll) >= DURABILITY_RULES.critical_hit_threshold;
      const x = loseDurability(s, critBlock ? DURABILITY_RULES.shield_loss_on_crit_block : DURABILITY_RULES.shield_loss_on_block);
      if (x.lost > 0) rep.defender.push({ ...entry("shield", sh, null, x, s), critBlock });
    }
  }
  if (!r.hit || !aw) return rep;
  if (weaponBroken(aw.system)) return rep;            // a broken weapon deals no weapon damage and wears no armour

  const apMult = r.armorPiercing ? DURABILITY_RULES.ap_durability_mult : 1;
  const side = r.hitSide || "front";
  const aimed = r.zone || r.aimedZone || null;
  for (const piece of gear.defenderArmor || []) {
    const sys = piece.system || {};
    const zs = armorZoneState(sys);
    const view = { coverage: sys.coverage, coverage_sides: sys.coverage_sides, direction: sys.direction };
    if (aimed) {
      if (!(aimed in zs) || !covers(view, aimed, side) || zs[aimed].value <= 0) continue;
      if (num(r.rawDamage) <= 0) continue;
      const loss = Math.max(1, Math.trunc(num(r.rawDamage) * DURABILITY_RULES.armor_wear_fraction)) * apMult;
      const x = loseDurability(zs[aimed], loss);
      if (x.lost > 0) rep.defender.push(entry("armor", piece, aimed, x, zs[aimed]));
      continue;
    }
    const absorbed = num(r.armor);
    if (absorbed <= 0) continue;
    let zones = Object.keys(zs).filter((z) => !SPREAD_EXCLUDED.includes(z) && covers(view, z, side));
    if (!zones.length) zones = Object.keys(zs).filter((z) => covers(view, z, side));
    zones = zones.filter((z) => zs[z].value > 0);
    if (!zones.length) continue;
    const loss = Math.max(1, Math.trunc(absorbed * DURABILITY_RULES.armor_wear_fraction)) * apMult;
    const cap = Object.fromEntries(zones.map((z) => [z, zs[z].value]));
    for (const [z, l] of Object.entries(shareProportionally(loss, zones, cap))) {
      const x = loseDurability(zs[z], l);
      if (x.lost > 0) rep.defender.push(entry("armor", piece, z, x, zs[z]));
    }
  }
  return rep;
}

function entry(kind, item, zone, x, before) {
  return { kind, id: item.id, name: item.name, zone, loss: x.lost, before: round6(before.value), after: x.state.value,
    max: x.state.max, marks: x.marks, broken: x.broken || (x.state.value <= 0 && !x.destroyed && before.value > 0),
    destroyed: x.destroyed };
}

/** Apply report entries that belong to one item onto its CURRENT state (sequential, so repeats add up).
 *  -> { update, entries } ; update is null when nothing changed. */
export function applyWearToItem(item, entries) {
  const mine = (entries || []).filter((e) => e.id === item.id);
  if (!mine.length) return { update: null, entries: [] };
  if (item.type === "armor") {
    const zs = armorZoneState(item.system);
    const done = [];
    for (const e of mine) {
      if (!e.zone || !(e.zone in zs)) continue;
      const x = loseDurability(zs[e.zone], e.loss);
      zs[e.zone] = x.state;
      done.push({ ...e, before: round6(x.state.value + x.lost), after: x.state.value, marks: x.marks });
    }
    return { update: done.length ? armorUpdate(zs) : null, entries: done };
  }
  const shield = mine[0].kind === "shield";
  let s = shield ? shieldWearState(item.system) : weaponWearState(item.system);
  if (!s) return { update: null, entries: [] };
  for (const e of mine) s = loseDurability(s, e.loss).state;
  return { update: shield ? shieldUpdate(s) : weaponUpdate(s), entries: mine };
}

/** Public chat: short phrases, no durability numbers. Full numbers stay on wearChatHtml (GM whisper / item sheets). */
export function wearPublicHtml(report, L = {}, { escape = (s) => String(s ?? "") } = {}) {
  const all = [...(report?.attacker || []), ...(report?.defender || [])];
  if (!all.length) return "";
  const phrases = [];
  const add = (text) => { if (text && !phrases.includes(text)) phrases.push(text); };
  for (const x of all) {
    const kind = x.kind;
    const bandBefore = conditionMultiplier(x.before, x.max);
    const bandAfter = conditionMultiplier(x.after, x.max);
    if (x.destroyed) {
      add(kind === "shield" ? (L.shieldDestroyed || "Shield destroyed")
        : kind === "armor" ? (L.armorDestroyed || "Armour destroyed")
        : (L.weaponDestroyed || "Weapon destroyed"));
    } else if (x.broken || x.after <= 0) {
      add(kind === "shield" ? (L.shieldBroken || "Shield broken")
        : kind === "armor" ? (L.armorBroken || "Armour broken")
        : (L.weaponBroken || "Weapon broken"));
    } else if (x.marks > 0 || bandBefore !== bandAfter) {
      add(kind === "shield" ? (L.shieldCracked || "Shield cracked")
        : kind === "armor" ? (L.armorCracked || "Armour cracked")
        : (L.weaponMarked || "Weapon marked"));
    } else {
      add(kind === "shield" ? (L.shieldBattered || "Shield battered")
        : kind === "armor" ? (L.armorScarred || "Armour scarred")
        : (L.weaponWorn || "Weapon worn"));
    }
  }
  return '<p class="line wear">' + phrases.map(escape).join(" &middot; ") + '</p>';
}

/** One compact chat line plus notices. L: localized strings. */
export function wearChatHtml(report, L = {}, { zoneLabel = (z) => z, escape = (s) => String(s ?? "") } = {}) {
  const all = [...(report?.attacker || []), ...(report?.defender || [])];
  if (!all.length) return "";
  const e = escape;
  const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (a, k) => (k in v ? String(v[k]) : a));
  const label = (x) => (x.zone ? `${x.name} ${zoneLabel(x.zone)}` : x.name);
  const parts = all.map((x) => `${e(label(x))} \u2212${fmtDur(x.loss)} (${fmtDur(x.before)} \u2192 ${fmtDur(x.after)})`);
  const lines = [`<p class="line wear">${e(L.wear || "Wear")}: ${parts.join(" &middot; ")}</p>`];
  for (const x of all) {
    if (x.marks > 0 && !x.destroyed) lines.push(`<p class="line wear-mark">${e(fill(L.wearMark || "{item} takes a permanent mark", { item: label(x) }))}</p>`);
    if (x.destroyed) lines.push(`<p class="line wear-destroyed"><b>${e(fill(L.wearDestroyed || "{item} is destroyed", { item: label(x) }))}</b></p>`);
    else if (x.after <= 0) lines.push(`<p class="line wear-broken"><b>${e(fill(L.wearBroken || "{item} is broken", { item: label(x) }))}</b></p>`);
  }
  return lines.join("");
}

/** Minimal per-zone / item durability summary for sheets and the Armory. */
export function durabilitySummary(item) {
  const sys = item?.system || {};
  if (item?.type === "armor") {
    const zs = armorZoneState(sys);
    return { kind: "armor", zones: Object.entries(zs).map(([zone, s]) => ({ zone, value: s.value, max: s.max,
      marks: s.marks, band: conditionMultiplier(s.value, s.max), broken: s.value <= 0, destroyed: isDestroyed(s) })) };
  }
  const shield = item?.type === "gear";
  const s = shield ? shieldWearState(sys) : weaponWearState(sys);
  if (!s) return null;
  return { kind: shield ? "shield" : "weapon", value: s.value, max: s.max, original: s.original_max, marks: s.marks,
    broken: s.value <= 0, destroyed: isDestroyed(s) };
}
