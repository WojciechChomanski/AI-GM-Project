// Character creation and derived numbers for Breath and the Veil.
// Pure functions: no Foundry globals. Node tests import this file directly.
// Hidden stats are never copied onto an actor.

export const ATTRIBUTES = ["strength", "toughness", "agility", "mobility", "dexterity", "endurance",
  "intelligence", "willpower", "perception", "charisma", "weapon_skill", "ballistic_skill"];

// Official 13 hit zones from scripts/zone_hp.py (BASE_ZONES). Total HP is always the sum of these.
// Display names follow the approved mockup (forearm/thigh/shin); ids stay the rules coverage names.
export const BASE_ZONES = {
  chest: 20,
  left_upper_leg: 13, right_upper_leg: 13,
  stomach: 11,
  head: 7,
  left_upper_arm: 6, right_upper_arm: 6,
  left_lower_leg: 6, right_lower_leg: 6,
  left_lower_arm: 3, right_lower_arm: 3,
  throat: 3,
  groin: 3,
};
export const ZONE_IDS = Object.keys(BASE_ZONES);
export const VITAL_ZONES = ["head", "throat", "chest"];
export const COLLAPSE_ZONES_AT_ZERO = 3;
export const ZONE_LAYOUT = [
  { id: "head",            label: "Head",        left: 205, top: 8 },
  { id: "throat",          label: "Throat",      left: 205, top: 80 },
  { id: "right_upper_arm", label: "R Upper Arm", left: 40,  top: 128 },
  { id: "chest",           label: "Chest",       left: 205, top: 160 },
  { id: "left_upper_arm",  label: "L Upper Arm", left: 370, top: 128 },
  { id: "right_lower_arm", label: "R Forearm",   left: 18,  top: 236 },
  { id: "stomach",         label: "Stomach",     left: 205, top: 240 },
  { id: "left_lower_arm",  label: "L Forearm",   left: 392, top: 236 },
  { id: "groin",           label: "Groin",       left: 205, top: 320 },
  { id: "right_upper_leg", label: "R Thigh",     left: 110, top: 400 },
  { id: "left_upper_leg",  label: "L Thigh",     left: 300, top: 400 },
  { id: "right_lower_leg", label: "R Shin",      left: 110, top: 480 },
  { id: "left_lower_leg",  label: "L Shin",      left: 300, top: 480 },
];

// Same hidden list as scripts/build_foundry_packs.py HIDDEN_KEY (adds suspicion, stain*, rule_ward and the ledger keys).
export const HIDDEN_STAT = new RegExp("^(faith|virtue|piety|holy_?fury\\w*|corruption\\w*|stress\\w*|reputation\\w*|suspicion\\w*"
  + "|church_favour|hunter_zeal|hunter_greed|political_cost|rule_ward\\w*|stain\\w*|virtue_ceiling|venial_stain\\w*"
  + "|grave_stain\\w*|rule_kept\\w*|open_grave\\w*|rule_of_life)$", "i");

const LEGACY_CLASS_SCALE = 3; // matches scripts/character_loader.py
const SYS = "systems/breath-and-the-veil";

export function isHiddenStat(key) {
  return HIDDEN_STAT.test(String(key));
}

export function omitHidden(node) {
  if (Array.isArray(node)) return node.map(omitHidden).filter((v) => !(typeof v === "string" && HIDDEN_STAT.test(v)));
  if (node && typeof node === "object") {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (HIDDEN_STAT.test(k) || k === "hidden" || k === "hidden_start") continue;
      out[k] = omitHidden(v);
    }
    return out;
  }
  return node;
}

function asList(value) {
  if (value == null || value === "") return [];
  if (Array.isArray(value)) return value.filter((x) => x != null && x !== "");
  return [value];
}

function eq(a, b) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

function itemRules(item) {
  return (item && (item.system?.rules || item.rules)) || {};
}

export function playableGenders(raceItem) {
  const listed = asList(itemRules(raceItem).playable_genders);
  return listed.length ? listed : null;
}

export function classLocks(classItem) {
  const r = itemRules(classItem);
  const sys = classItem?.system || {};
  const rest = r.restrictions || {};
  return {
    races: asList(sys.allowed_races?.length ? sys.allowed_races : (r.allowed_races || r.race_lock || rest.race || rest.races)),
    genders: asList(sys.allowed_genders?.length ? sys.allowed_genders : (r.allowed_genders || r.gender_lock || rest.gender || rest.genders)),
  };
}

export function canAssign({ race, gender, classItem, raceItem, genderItem, requireIdentityItems = false } = {}) {
  const reasons = [];
  if (classItem && (!race || !gender)) {
    reasons.push("Drop a Race and a Gender onto the character before a Class.");
    return { ok: false, reasons };
  }
  if (classItem && requireIdentityItems && (!raceItem || !genderItem)) {
    reasons.push("Drop a Race and a Gender onto the character before a Class.");
    return { ok: false, reasons };
  }
  if (race && gender && raceItem) {
    const allowed = playableGenders(raceItem);
    if (allowed && !allowed.some((g) => eq(g, gender))) {
      reasons.push(`${race} is ${allowed.join("/")} only.`);
    }
  }
  if (classItem) {
    const locks = classLocks(classItem);
    const cname = classItem.name || classItem.system?.source_id || "This class";
    if (race && locks.races.length && !locks.races.some((r) => eq(r, race))) {
      reasons.push(`${cname} is for ${locks.races.join(", ")} only.`);
    }
    if (gender && locks.genders.length && !locks.genders.some((g) => eq(g, gender))) {
      reasons.push(`${cname} is for ${locks.genders.join(", ")} only.`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}

export function classStatBonuses(rules = {}) {
  const out = {};
  const mods = rules.stat_modifiers;
  if (mods && typeof mods === "object") {
    for (const [k, v] of Object.entries(mods)) {
      if (ATTRIBUTES.includes(k) && typeof v === "number") out[k] = (out[k] || 0) + v;
    }
    return out;
  }
  for (const [k, v] of Object.entries(rules.stats || {})) {
    if (k.endsWith("_modifier") && typeof v === "number") {
      const stat = k.slice(0, -"_modifier".length);
      if (ATTRIBUTES.includes(stat)) out[stat] = (out[stat] || 0) + v * LEGACY_CLASS_SCALE;
    }
  }
  return out;
}

export function classHpPercent(rules = {}) {
  const a = rules.stat_modifiers?.hp_percent;
  const b = rules.stats?.hp_percent_bonus;
  return Number(a ?? b ?? 0) || 0;
}

/** Python 3 round() — half to even — so zone leftovers match scripts/zone_hp.scaled_zones. */
export function pyRound(x) {
  const sign = x < 0 ? -1 : 1;
  const n = Math.abs(Number(x) || 0);
  const floor = Math.floor(n);
  const frac = n - floor;
  let r;
  if (frac < 0.5) r = floor;
  else if (frac > 0.5) r = floor + 1;
  else r = floor % 2 === 0 ? floor : floor + 1;
  return sign * r;
}

export function hpMultiplier({ raceHpBonus = 0, classHpPercent = 0 } = {}) {
  return (1 + (raceHpBonus || 0) / 100) * (1 + (classHpPercent || 0) / 100);
}

export function scaledZones(multiplier = 1) {
  // scripts/zone_hp.scaled_zones: scale each base zone, leftovers go to the chest.
  const target = pyRound(100 * multiplier);
  const zones = {};
  let sum = 0;
  for (const [id, hp] of Object.entries(BASE_ZONES)) {
    const v = Math.max(1, pyRound(hp * multiplier));
    zones[id] = v;
    sum += v;
  }
  zones.chest += target - sum;
  return zones;
}

export function computeHp({ raceHpBonus = 0, classHpPercent = 0 } = {}) {
  const zones = scaledZones(hpMultiplier({ raceHpBonus, classHpPercent }));
  return Object.values(zones).reduce((a, b) => a + b, 0);
}

export function zoneResources(maxes = BASE_ZONES, currents = null) {
  const out = {};
  for (const id of ZONE_IDS) {
    const max = Number(maxes[id] ?? BASE_ZONES[id] ?? 0);
    const value = currents && currents[id] != null ? Number(currents[id]) : max;
    out[id] = { value, max };
  }
  return out;
}

export function sumZones(zones = {}) {
  let value = 0, max = 0;
  for (const id of ZONE_IDS) {
    value += Number(zones[id]?.value || 0);
    max += Number(zones[id]?.max || 0);
  }
  return { value, max };
}

export function zonesAtZero(zones = {}) {
  return ZONE_IDS.filter((id) => Number(zones[id]?.value || 0) <= 0);
}

export function computeStamina({ raceBonus = 0, classFlat = 0 } = {}) {
  // Inferred from the rules fields (the Python loader currently leaves file max_stamina at 100).
  return 100 + (raceBonus || 0) + (classFlat || 0);
}

export function carryCapacity({ strength = 0, gender = "", race = "", talents = [] } = {}) {
  const sex = String(gender).toLowerCase().startsWith("m") ? 1.15 : 1.0;
  const raceKey = String(race || "").trim();
  const raceMult = raceKey.toLowerCase() === "dwarf" ? 1.5 : raceKey.toLowerCase() === "ogre" ? 3.0 : 1.0;
  const names = new Set((talents || []).map((t) => String(t).toLowerCase().replace(/\s+/g, "_")));
  const talentMult = names.has("ox_back") || names.has("ox-back") ? 1.15 : 1.0;
  return (20 + Number(strength || 0) * 1.5) * sex * raceMult * talentMult;
}

export function portraitPath(race, gender, { exists } = {}) {
  const fallback = `${SYS}/assets/portraits/_fallback.webp`;
  if (!race || !gender) return fallback;
  const specific = `${SYS}/assets/portraits/${String(race).toLowerCase()}-${String(gender).toLowerCase()}.webp`;
  if (typeof exists === "function") return exists(specific) ? specific : fallback;
  return { preferred: specific, fallback };
}

export function classIconPath(classId, { exists } = {}) {
  const fallback = `${SYS}/assets/icons/classes/_fallback.webp`;
  const id = String(classId || "").toLowerCase().replace(/\s+/g, "_");
  if (!id) return fallback;
  const specific = `${SYS}/assets/icons/classes/${id}.webp`;
  if (typeof exists === "function") return exists(specific) ? specific : fallback;
  return { preferred: specific, fallback };
}

export function startingSkills(classItem) {
  const skills = itemRules(classItem).skills || {};
  return Object.entries(skills)
    .filter(([k]) => !isHiddenStat(k))
    .map(([id, rank]) => ({ source_id: id, rank: typeof rank === "number" ? rank : 0 }));
}

/**
 * Permanent canon (rules/core_rules.txt lines 8, 9, 15, 16, 17):
 * Active magic / casting is allowed ONLY for female Humans and female Elves (any class that defines it).
 * Female Dwarves, Ogres, and all males get NO active magic. Breath stays strictly passive.
 */
export function canUseActiveMagic(race, gender) {
  return eq(gender, "Female") && (eq(race, "Human") || eq(race, "Elf"));
}

export function isActiveMagicAbility(id, info = {}, classRules = {}) {
  const typeStr = String(info?.type || "");
  if (/passive/i.test(typeStr)) return false;
  const power = String(classRules?.power_source || "");
  if (/^breath$/i.test(power.trim())) return false; // Breath is strictly passive
  if (id === "active") return true;
  if (/active|spell|cast|ritual|pact|veil/i.test(typeStr)) return true;
  if (/veil|magic|arcane/i.test(power)) return true;
  return false;
}

/** Extract active-magic entries defined by a class file (hidden-stat keys omitted). */
export function classActiveMagic(classItem) {
  if (!classItem) return [];
  const r = omitHidden(itemRules(classItem));
  const out = [];
  const seen = new Set();
  const push = (id, name, text) => {
    const key = String(id || name).toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ id: String(id || key), name: String(name || id).replace(/_/g, " "), text: String(text || "") });
  };
  const abilities = r.abilities || {};
  const progression = asList(r.progression);
  const tier1 = progression.find((p) => p && p.tier === 1) || progression[0];
  for (const id of asList(tier1?.abilities_gain)) {
    const info = abilities[id] || {};
    if (isActiveMagicAbility(id, info, r)) {
      push(id, String(id).replace(/_/g, " "), info.effect || info.note || info.type || "");
    }
  }
  for (const entry of asList(abilities.active)) {
    if (entry && typeof entry === "object") {
      push(entry.id || entry.name, entry.name || entry.id, entry.effect || entry.description || "");
    } else if (entry) {
      push(String(entry).toLowerCase().replace(/[^a-z0-9]+/g, "_"), String(entry), "");
    }
  }
  for (const entry of [...asList(r.spells), ...asList(r.active_magic)]) {
    if (entry && typeof entry === "object") {
      push(entry.id || entry.name, entry.name || entry.id, entry.effect || entry.description || "");
    } else if (entry) {
      push(String(entry).toLowerCase().replace(/[^a-z0-9]+/g, "_"), String(entry), "");
    }
  }
  return out;
}

export function grantedFeatures(raceItem, classItem, { race = "", gender = "" } = {}) {
  const features = [];
  const allowActiveMagic = (race || gender) ? canUseActiveMagic(race, gender) : true;
  for (const a of asList(itemRules(raceItem).abilities)) {
    if (a && typeof a === "object") features.push({ source: "race", name: a.name || "Ability", text: a.description || "" });
    else if (a) features.push({ source: "race", name: String(a), text: "" });
  }
  const cRules = omitHidden(itemRules(classItem));
  for (const t of asList(cRules.traits)) {
    if (t && typeof t === "object") features.push({ source: "class", name: t.name || "Trait", text: t.description || t.effect || "" });
    else if (t) features.push({ source: "class", name: String(t), text: "" });
  }
  // Tier-1 abilities (the ones a starting character actually has).
  const progression = asList(cRules.progression);
  const tier1 = progression.find((p) => p && p.tier === 1) || progression[0];
  const gained = asList(tier1?.abilities_gain);
  const abilities = cRules.abilities || {};
  for (const id of gained) {
    const info = abilities[id] || {};
    if (!allowActiveMagic && isActiveMagicAbility(id, info, cRules)) continue;
    features.push({
      source: "class",
      name: String(id).replace(/_/g, " "),
      text: info.effect || info.note || info.type || "",
    });
  }
  if (allowActiveMagic) {
    for (const entry of asList(abilities.active)) {
      const name = (entry && typeof entry === "object") ? (entry.name || entry.id || "Spell") : String(entry);
      const text = (entry && typeof entry === "object") ? (entry.effect || entry.description || "") : "";
      features.push({ source: "class", name, text });
    }
  }
  return features;
}

export function computeCharacter({ raceItem, genderItem, classItem, talents = [] } = {}) {
  const race = raceItem?.system?.source_id || raceItem?.name || genderItem?.system?.race || "";
  const gender = genderItem?.system?.gender || "";
  const className = classItem?.system?.source_id || classItem?.name || "";
  const check = canAssign({ race, gender, classItem, raceItem });
  const genderRules = itemRules(genderItem);
  const starting = omitHidden(genderRules.starting_stats || {});
  const maxes = omitHidden(genderRules.max_stats || {});
  const bonuses = classStatBonuses(itemRules(classItem));
  const attributes = {};
  for (const key of ATTRIBUTES) {
    const cap = Number(maxes[key] ?? 100);
    const raw = Number(starting[key] ?? 30) + Number(bonuses[key] ?? 0);
    attributes[key] = { value: Math.min(raw, cap), max: cap };
  }
  const raceRules = itemRules(raceItem);
  // Formula takes precedence over class base_stats.max_hp / base_stats.max_stamina (e.g. Rogue 55 / 70).
  const zoneMax = scaledZones(hpMultiplier({
    raceHpBonus: raceRules.stats?.hp_bonus || 0,
    classHpPercent: classHpPercent(itemRules(classItem)),
  }));
  const zones = zoneResources(zoneMax);
  const hpMax = sumZones(zones).max;
  const staMax = computeStamina({
    raceBonus: raceRules.stats?.stamina_bonus || 0,
    classFlat: itemRules(classItem).stat_modifiers?.stamina_max_flat || 0,
  });
  const mass = Number(raceRules.mass || 0);
  const capacity = carryCapacity({
    strength: attributes.strength.value,
    gender,
    race,
    talents,
  });
  return {
    ok: check.ok,
    reasons: check.reasons,
    details: { race, gender, class_name: className, mass },
    attributes,
    resources: {
      hp: { value: hpMax, max: hpMax },
      stamina: { value: staMax, max: staMax },
      zones,
    },
    inventory: { carry_capacity: capacity },
    skills: startingSkills(classItem),
    features: grantedFeatures(raceItem, classItem, { race, gender }),
    activeMagic: canUseActiveMagic(race, gender) ? classActiveMagic(classItem) : [],
  };
}

/** Permanent canon: Crusader Knight and its vocations (Templar, Holy Judge, Cleric) are Human Male only,
 * even if a class file ever loses its race_lock / gender_lock. */
export const CRUSADER_LINE = new Set(["crusader_knight", "templar", "holy_judge", "cleric"]);

export function isCrusaderLine(classItem) {
  if (!classItem) return false;
  const ids = [classItem.system?.source_id, classItem.name, itemRules(classItem).vocation_of]
    .map((x) => String(x || "").trim().toLowerCase().replace(/\s+/g, "_"));
  return ids.some((id) => CRUSADER_LINE.has(id));
}

/**
 * Re-applying identity recomputes every maximum from race + gender + class (never adds on top, so a re-drop is
 * idempotent and the drop order does not matter). Current damage is kept as a share of the old maximum:
 * an unwounded zone stays full, a wounded zone keeps value/max, and the same for stamina.
 */
export function keepDamageShare(previous, computed) {
  const zones = {};
  for (const id of ZONE_IDS) {
    const next = computed.resources.zones[id] || { value: 0, max: 0 };
    const max = Number(next.max) || 0;
    const prev = previous?.zones?.[id];
    let value = max;
    if (prev && Number(prev.max) > 0 && Number(prev.value) < Number(prev.max)) {
      value = Math.max(0, Math.min(max, pyRound(max * Math.max(0, Number(prev.value)) / Number(prev.max))));
    }
    zones[id] = { value, max };
  }
  const staMax = Number(computed.resources.stamina.max) || 0;
  const ps = previous?.stamina;
  let sta = staMax;
  if (ps && Number(ps.max) > 0 && Number(ps.value) < Number(ps.max)) {
    sta = Math.max(0, Math.min(staMax, pyRound(staMax * Math.max(0, Number(ps.value)) / Number(ps.max))));
  }
  return { zones, hp: sumZones(zones), stamina: { value: sta, max: staMax } };
}

/**
 * Pure drop planner used by the sheet hooks and the tests. "items" are the actor's embedded items,
 * "incoming" the dropped Item data. Returns { ok, reasons, removeIds, addRace, computed, parts }.
 * - A refused drop (canAssign or the Crusader line canon) changes nothing.
 * - An accepted race / gender / class replaces the earlier item of the same type.
 * - A gender item names its race (Human Male -> Human). Dropped without a Race item, the matching Race item
 *   from "raceDocs" (the races pack) is added, so "Human Male" alone gives the Human race values.
 * - A gender item of another race replaces the Race item the same way.
 */
export const FLAG_SCOPE = "breath-and-the-veil";
export const CLASS_SKILL_SOURCE = "class";
export const ACTIVE_MAGIC_SOURCE = "class_active_magic";

export function isPendingClass(item) {
  return Boolean(item?.flags?.[FLAG_SCOPE]?.pending);
}

/**
 * Pure skill sync planner for class changes.
 * - Class-granted skills (flagged flags["breath-and-the-veil"].source === "class") not in the new class are removed.
 * - Manually added skills (without that flag) are always preserved.
 */
export function planSkillSync(existingSkills = [], wanted = []) {
  const idOf = (i) => i?.id ?? i?._id;
  const keyOf = (i) => i.system?.source_id || i.name;
  const isClassGranted = (i) => i?.flags?.[FLAG_SCOPE]?.source === CLASS_SKILL_SOURCE;
  const have = new Map(existingSkills.map((i) => [keyOf(i), i]));
  const wantedIds = new Set(wanted.map((s) => s.source_id));
  const removeIds = [];
  const updates = [];
  const create = [];
  for (const item of existingSkills) {
    if (isClassGranted(item) && !wantedIds.has(keyOf(item))) {
      const id = idOf(item);
      if (id) removeIds.push(id);
    }
  }
  for (const s of wanted) {
    const existing = have.get(s.source_id);
    if (existing) {
      const curRank = Number(existing.system?.rank ?? 0);
      if (isClassGranted(existing)) {
        if (curRank !== s.rank) updates.push({ _id: idOf(existing), "system.rank": s.rank });
      } else if (s.rank > curRank) {
        // Keep manual skill as manual; only raise rank if the class starts higher.
        updates.push({ _id: idOf(existing), "system.rank": s.rank });
      }
    } else {
      create.push({
        name: s.source_id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        type: "skill",
        img: "icons/svg/book.svg",
        flags: { [FLAG_SCOPE]: { source: CLASS_SKILL_SOURCE } },
        system: { source_id: s.source_id, source_file: "rules/skills.json", rank: s.rank, rules: {} },
      });
    }
  }
  return { removeIds, updates, create };
}

function validateClassForIdentity({ race, gender, classItem, raceItem, genderItem }) {
  const check = canAssign({ race, gender, classItem, raceItem, genderItem, requireIdentityItems: true });
  const reasons = [...check.reasons];
  if (classItem && isCrusaderLine(classItem) && race && gender
      && !(eq(race, "Human") && eq(gender, "Male"))) {
    const msg = (classItem.name || "Crusader Knight") + " is for Human Male only.";
    if (!reasons.includes(msg)) reasons.push(msg);
  }
  return reasons;
}

export function planIdentityDrop({ items = [], incoming, raceDocs = [] } = {}) {
  const of = (type) => items.find((i) => i.type === type);
  const parts = { raceItem: of("race"), genderItem: of("gender"), classItem: of("class") };
  const hadPendingClass = isPendingClass(parts.classItem);
  const removeIds = [];
  const addRace = [];
  const type = incoming?.type;
  const idOf = (i) => i?.id ?? i?._id;
  const talents = items.filter((i) => i.type === "talent").map((i) => i.system?.source_id || i.name);

  if (type === "race") {
    if (parts.raceItem) removeIds.push(idOf(parts.raceItem));
    parts.raceItem = incoming;
  } else if (type === "gender") {
    if (parts.genderItem) removeIds.push(idOf(parts.genderItem));
    parts.genderItem = incoming;
    const want = incoming.system?.race;
    const have = parts.raceItem?.system?.source_id || parts.raceItem?.name;
    if (want && (!parts.raceItem || !eq(have, want))) {
      const doc = raceDocs.find((d) => eq(d.system?.source_id || d.name, want));
      if (parts.raceItem) removeIds.push(idOf(parts.raceItem));
      if (doc) {
        parts.raceItem = doc;
        addRace.push(doc);
      } else {
        parts.raceItem = { name: want, type: "race", system: { source_id: want, rules: {} } };
      }
    }
  } else if (type === "class") {
    if (parts.classItem) removeIds.push(idOf(parts.classItem));
    parts.classItem = incoming;
  }

  const race = parts.raceItem?.system?.source_id || parts.raceItem?.name || parts.genderItem?.system?.race || "";
  const gender = parts.genderItem?.system?.gender || "";
  const hasFullIdentity = Boolean(parts.raceItem && parts.genderItem && race && gender);

  // Strip any class-granted active-magic items whenever identity is ineligible for active magic.
  if (!canUseActiveMagic(race, gender)) {
    for (const it of items) {
      if (it?.flags?.[FLAG_SCOPE]?.source === ACTIVE_MAGIC_SOURCE) removeIds.push(idOf(it));
    }
  }

  // Decision 1: A class dropped before race and gender is held (pending) and applied once both are present.
  if (parts.classItem && !hasFullIdentity) {
    // Still validate race/gender compatibility if both race and gender strings exist without items.
    const baseCheck = canAssign({ race, gender, classItem: null, raceItem: parts.raceItem, genderItem: parts.genderItem });
    const computed = computeCharacter({ raceItem: parts.raceItem, genderItem: parts.genderItem, classItem: null, talents });
    const ok = baseCheck.ok;
    return {
      ok,
      pending: ok,
      resolvedPending: false,
      rejectedPending: null,
      reasons: baseCheck.reasons,
      removeIds: ok ? removeIds.filter(Boolean) : [],
      addRace: ok ? addRace : [],
      computed,
      parts,
    };
  }

  // Full identity is present; if a previously pending class was waiting, resolve or reject it now.
  if (parts.classItem && hadPendingClass && type !== "class") {
    const baseCheck = canAssign({ race, gender, classItem: null, raceItem: parts.raceItem, genderItem: parts.genderItem });
    if (!baseCheck.ok) {
      const computed = computeCharacter({ raceItem: parts.raceItem, genderItem: parts.genderItem, classItem: null, talents });
      return {
        ok: false, pending: false, resolvedPending: false, rejectedPending: null,
        reasons: baseCheck.reasons, removeIds: [], addRace: [], computed, parts,
      };
    }
    const classReasons = validateClassForIdentity({ race, gender, classItem: parts.classItem, raceItem: parts.raceItem, genderItem: parts.genderItem });
    if (classReasons.length) {
      const rejectedItem = parts.classItem;
      removeIds.push(idOf(rejectedItem));
      parts.classItem = null;
      const computed = computeCharacter({ ...parts, talents });
      return {
        ok: true,
        pending: false,
        resolvedPending: false,
        rejectedPending: { item: rejectedItem, reasons: classReasons },
        reasons: [],
        removeIds: removeIds.filter(Boolean),
        addRace,
        computed,
        parts,
      };
    }
    const computed = computeCharacter({ ...parts, talents });
    return {
      ok: true,
      pending: false,
      resolvedPending: true,
      rejectedPending: null,
      reasons: [],
      removeIds: removeIds.filter(Boolean),
      addRace,
      computed,
      parts,
    };
  }

  // Normal path: validate race/gender + active class (if any).
  const reasons = parts.classItem
    ? validateClassForIdentity({ race, gender, classItem: parts.classItem, raceItem: parts.raceItem, genderItem: parts.genderItem })
    : canAssign({ race, gender, classItem: null, raceItem: parts.raceItem, genderItem: parts.genderItem }).reasons;

  const computed = computeCharacter({ ...parts, talents });
  const ok = reasons.length === 0;
  return {
    ok,
    pending: false,
    resolvedPending: false,
    rejectedPending: null,
    reasons,
    removeIds: ok ? removeIds.filter(Boolean) : [],
    addRace: ok ? addRace : [],
    computed,
    parts,
  };
}

function prettyReq(node) {
  if (node == null) return [];
  if (typeof node !== "object") return [String(node)];
  const out = [];
  for (const [k, v] of Object.entries(omitHidden(node))) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out.push(`${k}: ${Object.entries(v).map(([a, b]) => `${a} ${b}`).join(", ")}`);
    } else if (Array.isArray(v)) out.push(`${k}: ${v.join(", ")}`);
    else if (typeof v === "boolean") { if (v) out.push(k.replace(/_/g, " ")); }
    else out.push(`${k.replace(/_/g, " ")}: ${v}`);
  }
  return out;
}

export function classPageView(classItem) {
  const r = omitHidden(itemRules(classItem));
  const locks = classLocks(classItem);
  const progression = asList(r.progression).map((tier) => ({
    tier: tier.tier,
    name: tier.name,
    abilities: asList(tier.abilities_gain).map((id) => String(id).replace(/_/g, " ")),
    pathAbilities: tier.abilities_gain_by_path || {},
    skillTrees: asList(tier.skill_tree_choice),
    requirements: prettyReq(tier.requirements),
  }));
  const career = r.career || {};
  const evolutions = asList(career.evolutions).map((e) => ({
    id: e.id,
    name: e.name,
    description: e.description || "",
    requires: prettyReq(e.requires),
    gains: e.gains || {},
    placeholder: Boolean(e.placeholder),
  }));
  const path = r.order_path || {};
  const ranks = asList(path.ranks).map((rank) => ({
    rank: rank.rank,
    name: rank.name,
    requires: prettyReq(rank.requires),
    gives: asList(rank.gives),
    costs: asList(rank.costs),
  }));
  const honours = Object.entries(path.honours || {}).map(([id, h]) => ({
    id,
    name: h.name || id,
    kind: h.kind || "",
    description: h.why_rank_2 || h.replaces || "",
    min_rank: h.min_rank,
    requires: prettyReq(h.requires),
    gives: asList(h.gives),
  }));
  const skills = startingSkills(classItem);
  const trees = Object.entries(r.skill_trees || {}).map(([id, info]) => ({
    id,
    name: id.replace(/_/g, " "),
    focus: info?.focus || "",
    mastery: info?.mastery_bonus || "",
  }));
  return {
    name: classItem?.name || r.label || "",
    description: classItem?.system?.description || "",
    locks,
    powerSource: r.power_source || "",
    obligations: r.obligations || null,
    proficiencies: r.proficiencies || null,
    progression,
    skills,
    trees,
    stay: career.stay || "",
    onHold: Boolean(career.on_hold),
    evolutions,
    pathName: path.name || "",
    ranks,
    honours,
    flaws: Object.entries(r.flaws || {}).map(([id, info]) => ({
      id,
      name: (info && info.name) || id.replace(/_/g, " "),
      text: (info && (info.effect || info.description || info.type)) || "",
    })),
  };
}

export function actorSystemPatch(computed) {
  return {
    "system.details.race": computed.details.race,
    "system.details.gender": computed.details.gender,
    "system.details.class_name": computed.details.class_name,
    "system.details.mass": computed.details.mass,
    "system.attributes": computed.attributes,
    "system.resources.hp": computed.resources.hp,
    "system.resources.stamina": computed.resources.stamina,
    "system.resources.zones": computed.resources.zones,
    "system.inventory.carry_capacity": computed.inventory.carry_capacity,
  };
}

/** Carry-weight preview until workstream B owns the live sum. Physical items only. */
export function sumCarriedWeight(items = []) {
  let total = 0;
  for (const it of items) {
    const type = it.type || "";
    if (type !== "weapon" && type !== "armor" && type !== "gear") continue;
    const w = it.system?.weight ?? it.weight ?? 0;
    const n = Number(w);
    if (!Number.isNaN(n)) total += n;
  }
  return total;
}
