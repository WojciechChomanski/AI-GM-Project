// Breath and the Veil — Armory preview rules & state engine (pure ES module, no Foundry globals).
// Read-only with respect to actors, items, combat and world data. Hidden stats are never read or emitted.

import { durabilitySummary, fmtDur } from "./durability-rules.mjs";
import { BASE_ZONES, ZONE_IDS, VITAL_ZONES, COLLAPSE_ZONES_AT_ZERO, zonesAtZero, sumZones, isHiddenStat } from "./character.mjs";
import {
  evaluate as evaluateInventory,
  carryCapacity,
  itemId,
  itemName,
  itemType,
  itemWeight,
  isPhysical,
  locationOf,
  coverageOf,
  sourceId,
  missingWeight,
  RULES as INVENTORY_RULES,
} from "./inventory.mjs";
import { painState, armorCovers } from "./combat-rules.mjs";
import { overLimit, exhaustionNow, staminaLimit, TURN_RULES } from "./turn-rules.mjs";
import { refuseReason } from "./racial-gear.mjs";
import {
  ARMORY_ASSET_BASE,
  ARMORY_MANIFEST,
  SUPPORTED_BODY_TYPES,
  FIGURE_CANVAS,
  BODY_OVERLAY_TRANSFORMS,
  mapTierToManifestKey,
  resolveBodyType,
  resolveSlotTiersForSide,
  buildLayeredFigureStack,
  resolveRowIcon,
  resolveRowItemArt,
} from "./armory-layers.mjs";

export const ARMORY_VERSION = "0.2.0";

// Ordered ordinary armor tiers (from brief + rules/armors.json). Unequipped is separate.
export const ARMOR_TIERS = [
  { id: "Unequipped",    label: "Unequipped",    group: "exposed", order: 0 },
  { id: "Light_Light",   label: "Light-Light",   group: "light",   order: 1 },
  { id: "Light_Medium",  label: "Light-Medium",  group: "light",   order: 2 },
  { id: "Light_Heavy",   label: "Light-Heavy",   group: "light",   order: 3 },
  { id: "Medium_Light",  label: "Medium-Light",  group: "medium",  order: 4 },
  { id: "Medium_Medium", label: "Medium-Medium", group: "medium",  order: 5 },
  { id: "Medium_Heavy",  label: "Medium-Heavy",  group: "medium",  order: 6 },
  { id: "Heavy_Light",   label: "Heavy-Light",   group: "heavy",   order: 7 },
  { id: "Heavy_Medium",  label: "Heavy-Medium",  group: "heavy",   order: 8 },
  { id: "Heavy_Heavy",   label: "Heavy-Heavy",   group: "heavy",   order: 9 },
];

export const TIER_BY_ID = Object.fromEntries(ARMOR_TIERS.map((t) => [t.id, t]));

export function normalizeTierId(raw) {
  if (!raw) return "Unequipped";
  const cleaned = String(raw).trim().replace(/[\s-]+/g, "_");
  if (TIER_BY_ID[cleaned]) return cleaned;
  const lower = cleaned.toLowerCase();
  if (lower === "unarmored" || lower === "none" || lower === "unequipped") return "Unequipped";
  for (const t of ARMOR_TIERS) {
    if (t.id.toLowerCase() === lower || t.label.toLowerCase().replace(/[\s-]+/g, "_") === lower) return t.id;
  }
  return "Unequipped";
}

export function tierGroup(tierId) {
  return TIER_BY_ID[normalizeTierId(tierId)]?.group || "exposed";
}

export function tierLabel(tierId) {
  return TIER_BY_ID[normalizeTierId(tierId)]?.label || "Unequipped";
}

// Reference equipment rows in exact order of 01-Character.png.
// Equipment rows are pieces of gear; they do NOT create new HP zones.
// Gauntlets and Boots have no separate HP zone in BASE_ZONES (needs decision).
export const EQUIPMENT_ROWS = [
  {
    id: "helmet",
    label: "Helmet",
    icon: "",
    zones: ["head"],
    linkedSides: true,
    separateZoneHp: true,
    note: "Locked for v1: Helmet always covers the entire head front and back (with or without visor). No separate face rules.",
  },
  {
    id: "neck_guard",
    label: "Neck guard",
    icon: "",
    zones: ["throat"],
    linkedSides: true,
    separateZoneHp: true,
    note: "Linked front and back (throat and nape).",
  },
  {
    id: "pauldrons",
    label: "Pauldrons",
    icon: "",
    zones: ["left_upper_arm", "right_upper_arm"],
    linkedSides: false,
    separateZoneHp: true,
    note: "Covers left and right upper arms. Supports Front, Back, Both or None in preview.",
  },
  {
    id: "breastplate",
    label: "Breastplate",
    icon: "",
    zones: ["chest", "stomach"],
    linkedSides: false,
    separateZoneHp: true,
    note: "Covers chest and stomach (preserved as separate hit zones). Rear coverage is never inferred from name or tier.",
  },
  {
    id: "vambraces",
    label: "Vambraces",
    icon: "",
    zones: ["left_lower_arm", "right_lower_arm"],
    linkedSides: false,
    separateZoneHp: true,
    note: "Covers left and right forearms (lower arms).",
  },
  {
    id: "gauntlets",
    label: "Gauntlets",
    icon: "",
    zones: [],
    linkedSides: false,
    separateZoneHp: false,
    needsDecision: false,
    note: "Equipment row only (locked for v1: no separate hand hit zone; keep existing lower-arm zones).",
  },
  {
    id: "tassets",
    label: "Tassets",
    icon: "",
    zones: ["groin", "left_upper_leg", "right_upper_leg"],
    linkedSides: false,
    separateZoneHp: true,
    note: "Covers groin and upper legs (preserved as separate hit zones).",
  },
  {
    id: "greaves",
    label: "Greaves",
    icon: "",
    zones: ["left_lower_leg", "right_lower_leg"],
    linkedSides: false,
    separateZoneHp: true,
    note: "Covers left and right shins/calves (lower legs). Supports Front-only (exposed rear calves).",
  },
  {
    id: "boots",
    label: "Boots",
    icon: "",
    zones: [],
    linkedSides: false,
    separateZoneHp: false,
    needsDecision: false,
    note: "Equipment row only (locked for v1: no separate foot hit zone; keep existing lower-leg zones).",
  },
];

export const ROW_BY_ID = Object.fromEntries(EQUIPMENT_ROWS.map((r) => [r.id, r]));

// Complete suits from rules/armors.json (authoritative read-only reference; never divided into invented piece weights).
export const COMPLETE_SUIT_CATALOG = [
  { id: "Unarmored:standard",     tier: "Unequipped",    variant: "standard", name: "Veil Wraps",         weight: 0,    stamina_penalty: 0,  mobility_bonus: 12,  rigid: false, max_durability: 10,  rating: { slashing: 0,  piercing: 0,  blunt: 0 }, coverage: [] },
  { id: "Light_Light:standard",   tier: "Light_Light",   variant: "standard", name: "Padded Cloth",       weight: 2.5,    stamina_penalty: 1,  mobility_bonus: 5,   rigid: false, max_durability: 40,  rating: { slashing: 3,  piercing: 2,  blunt: 1 }, coverage: ["chest"] },
  { id: "Light_Medium:standard",  tier: "Light_Medium",  variant: "standard", name: "Reinforced Cloth",   weight: 3.5,    stamina_penalty: 2,  mobility_bonus: 4,   rigid: false, max_durability: 50,  rating: { slashing: 4,  piercing: 2,  blunt: 2 }, coverage: ["chest", "left_upper_arm", "right_upper_arm"] },
  { id: "Light_Heavy:standard",   tier: "Light_Heavy",   variant: "standard", name: "Light Chainmail",    weight: 11,   stamina_penalty: 3,  mobility_bonus: 3,   rigid: false, max_durability: 60,  rating: { slashing: 7,  piercing: 4,  blunt: 2 }, coverage: ["chest", "left_upper_arm", "right_upper_arm", "stomach"] },
  { id: "Medium_Light:standard",  tier: "Medium_Light",  variant: "standard", name: "Brigandine",         weight: 10,   stamina_penalty: 4,  mobility_bonus: 2,   rigid: false, max_durability: 70,  rating: { slashing: 8,  piercing: 6,  blunt: 3 }, coverage: ["chest", "left_upper_arm", "right_upper_arm", "stomach"] },
  { id: "Medium_Medium:standard", tier: "Medium_Medium", variant: "standard", name: "Scale Mail",         weight: 13,   stamina_penalty: 5,  mobility_bonus: 1,   rigid: false, max_durability: 80,  rating: { slashing: 8,  piercing: 6,  blunt: 4 }, coverage: ["chest", "left_upper_arm", "right_upper_arm", "stomach", "left_upper_leg", "right_upper_leg"] },
  { id: "Medium_Heavy:standard",  tier: "Medium_Heavy",  variant: "standard", name: "Breastplate",        weight: 8,    stamina_penalty: 9,  mobility_bonus: -4,  rigid: true,  max_durability: 48,  rating: { slashing: 11, piercing: 8,  blunt: 5 }, coverage: ["chest", "left_upper_arm", "right_upper_arm", "stomach"] },
  { id: "Heavy_Light:standard",   tier: "Heavy_Light",   variant: "standard", name: "Half Plate",         weight: 16.5, stamina_penalty: 8,  mobility_bonus: -2,  rigid: true,  max_durability: 54,  rating: { slashing: 12, piercing: 9,  blunt: 6 }, coverage: ["chest", "left_upper_arm", "right_upper_arm", "stomach", "left_upper_leg", "right_upper_leg"] },
  { id: "Heavy_Medium:standard",  tier: "Heavy_Medium",  variant: "standard", name: "Full Plate",         weight: 23,   stamina_penalty: 10, mobility_bonus: -6,  rigid: true,  max_durability: 143, rating: { slashing: 14, piercing: 10, blunt: 7 }, coverage: ["chest", "left_upper_arm", "right_upper_arm", "left_lower_arm", "right_lower_arm", "stomach", "left_upper_leg", "right_upper_leg", "left_lower_leg", "right_lower_leg", "head", "throat", "groin"] },
  { id: "Heavy_Heavy:standard",   tier: "Heavy_Heavy",   variant: "standard", name: "Siege Plate",        weight: 33,   stamina_penalty: 12, mobility_bonus: -10, rigid: true,  max_durability: 156, rating: { slashing: 15, piercing: 11, blunt: 8 }, coverage: ["chest", "left_upper_arm", "right_upper_arm", "left_lower_arm", "right_lower_arm", "stomach", "left_upper_leg", "right_upper_leg", "left_lower_leg", "right_lower_leg", "head", "throat", "groin"] },
];

// Single coordinate system for the 689x629 parchment canvas (origin [405, 298] in 1585x992 Character master).
// Anatomical left appears on viewer RIGHT in FRONT view, and viewer LEFT in BACK view.
export const PARCHMENT_VIEWBOX = { width: 896, height: 1540 };
export const FIGURE_VIEWBOX = FIGURE_CANVAS;

// Registered to the 896x1540 front and back figure canvas (origin [0, 0], center x=448, ground y=1495).
// Anatomical left appears on viewer RIGHT in FRONT view, and viewer LEFT in BACK view.
export const ANATOMY_ZONES = [
  {
    id: "head", label: "Head", frontLabel: "Head", backLabel: "Back of head", linkedSides: true, rowId: "helmet",
    front: { anchor: [448, 175], path: "M384,96 Q448,74 512,96 L520,210 Q448,274 376,210 Z" },
    back:  { anchor: [448, 175], path: "M384,96 Q448,74 512,96 L520,210 Q448,274 376,210 Z" },
  },
  {
    id: "throat", label: "Throat / Nape", frontLabel: "Throat", backLabel: "Nape", linkedSides: true, rowId: "neck_guard",
    front: { anchor: [448, 286], path: "M404,256 L492,256 L504,312 L392,312 Z" },
    back:  { anchor: [448, 286], path: "M404,256 L492,256 L504,312 L392,312 Z" },
  },
  {
    id: "chest", label: "Chest", frontLabel: "Chest", backLabel: "Upper back", linkedSides: false, rowId: "breastplate",
    front: { anchor: [448, 430], path: "M314,312 L582,312 L566,548 L330,548 Z" },
    back:  { anchor: [448, 430], path: "M314,312 L582,312 L566,548 L330,548 Z" },
  },
  {
    id: "stomach", label: "Stomach", frontLabel: "Stomach", backLabel: "Lower back", linkedSides: false, rowId: "breastplate",
    front: { anchor: [448, 638], path: "M334,548 L562,548 L552,728 L344,728 Z" },
    back:  { anchor: [448, 638], path: "M334,548 L562,548 L552,728 L344,728 Z" },
  },
  {
    id: "groin", label: "Groin", frontLabel: "Groin", backLabel: "Pelvis", linkedSides: false, rowId: "tassets",
    front: { anchor: [448, 790], path: "M354,728 L542,728 L496,862 L400,862 Z" },
    back:  { anchor: [448, 790], path: "M354,728 L542,728 L496,862 L400,862 Z" },
  },
  {
    id: "right_upper_arm", label: "Right upper arm", frontLabel: "Right upper arm", backLabel: "Right upper arm (back)", linkedSides: false, rowId: "pauldrons",
    front: { anchor: [282, 432], path: "M256,322 L322,314 L318,546 L236,544 Z" },
    back:  { anchor: [614, 432], path: "M574,314 L640,322 L660,544 L578,546 Z" },
  },
  {
    id: "left_upper_arm", label: "Left upper arm", frontLabel: "Left upper arm", backLabel: "Left upper arm (back)", linkedSides: false, rowId: "pauldrons",
    front: { anchor: [614, 432], path: "M574,314 L640,322 L660,544 L578,546 Z" },
    back:  { anchor: [282, 432], path: "M256,322 L322,314 L318,546 L236,544 Z" },
  },
  {
    id: "right_lower_arm", label: "Right forearm", frontLabel: "Right forearm", backLabel: "Right forearm (back)", linkedSides: false, rowId: "vambraces",
    front: { anchor: [262, 666], path: "M236,548 L314,550 L292,786 L212,780 Z" },
    back:  { anchor: [634, 666], path: "M582,550 L660,548 L684,780 L604,786 Z" },
  },
  {
    id: "left_lower_arm", label: "Left forearm", frontLabel: "Left forearm", backLabel: "Left forearm (back)", linkedSides: false, rowId: "vambraces",
    front: { anchor: [634, 666], path: "M582,550 L660,548 L684,780 L604,786 Z" },
    back:  { anchor: [262, 666], path: "M236,548 L314,550 L292,786 L212,780 Z" },
  },
  {
    id: "right_upper_leg", label: "Right thigh", frontLabel: "Right thigh", backLabel: "Right thigh (back)", linkedSides: false, rowId: "tassets",
    front: { anchor: [366, 924], path: "M314,744 L436,744 L424,1104 L288,1096 Z" },
    back:  { anchor: [530, 924], path: "M460,744 L582,744 L608,1096 L472,1104 Z" },
  },
  {
    id: "left_upper_leg", label: "Left thigh", frontLabel: "Left thigh", backLabel: "Left thigh (back)", linkedSides: false, rowId: "tassets",
    front: { anchor: [530, 924], path: "M460,744 L582,744 L608,1096 L472,1104 Z" },
    back:  { anchor: [366, 924], path: "M314,744 L436,744 L424,1104 L288,1096 Z" },
  },
  {
    id: "right_lower_leg", label: "Right shin / calf", frontLabel: "Right shin", backLabel: "Right calf", linkedSides: false, rowId: "greaves",
    front: { anchor: [346, 1260], path: "M292,1108 L414,1112 L396,1414 L282,1410 Z" },
    back:  { anchor: [550, 1260], path: "M482,1112 L604,1108 L614,1410 L500,1414 Z" },
  },
  {
    id: "left_lower_leg", label: "Left shin / calf", frontLabel: "Left shin", backLabel: "Left calf", linkedSides: false, rowId: "greaves",
    front: { anchor: [550, 1260], path: "M482,1112 L604,1108 L614,1410 L500,1414 Z" },
    back:  { anchor: [346, 1260], path: "M292,1108 L414,1112 L396,1414 L282,1410 Z" },
  },
];

export const ZONE_BY_ID = Object.fromEntries(ANATOMY_ZONES.map((z) => [z.id, z]));

// Isolated demonstration fixture reproducing approved/01-Character.png, 02-Protection.png, 03-Condition.png.
// NEVER assigned to a real actor.
export const DEMO_FIXTURE = Object.freeze({
  isDemo: true,
  actorId: "__demo_crusader__",
  actorUuid: "__demo_crusader__",
  actorName: "Crusader Demonstration (Test Values)",
  race: "Human",
  gender: "Male",
  className: "Crusader_Knight",
  subtitle: "Human ◆ Common equipment",
  presetLabel: "Mixed set",
  badgeTotals: "Test values",
  badgeCondition: "Example",
  rows: {
    helmet:      { tier: "Heavy_Light",   direction: "both" },
    neck_guard:  { tier: "Unequipped",    direction: "none" },
    pauldrons:   { tier: "Medium_Heavy",  direction: "both" },
    breastplate: { tier: "Medium_Heavy",  direction: "both" },
    vambraces:   { tier: "Heavy_Medium",  direction: "both" },
    gauntlets:   { tier: "Heavy_Light",   direction: "both" },
    tassets:     { tier: "Medium_Medium", direction: "both" },
    greaves:     { tier: "Light_Heavy",   direction: "front" },
    boots:       { tier: "Light_Heavy",   direction: "both" },
  },
  // Illustrative numbers from the mockups (explicitly labeled demonstration only).
  demoTotals: {
    protectionLabel: "55 / 100",
    protectionPct: 55,
    weightLabel: "23.4 kg",
    weightPct: 38,
    staminaCostLabel: "17.6 AP",
    staminaCostPct: 45,
    frontCoverageLabel: "10 / 11",
    frontCoveragePct: 91,
    backCoverageLabel: "9 / 11",
    backCoveragePct: 82,
    exposedSummary: "Throat, nape and calves",
  },
  demoConditions: {
    injuries: [
      { id: "demo-inj-1", label: "Right calf", status: "Bleeding", zone: "right_lower_leg", surface: "back", kind: "bleeding" },
    ],
    equipmentDamage: [
      { id: "demo-dmg-1", label: "Left vambrace", status: "Dented", zone: "left_lower_arm", surface: "front", kind: "damaged" },
    ],
    otherSummary: "No injuries recorded",
  },
});

function actorItemsArray(actor) {
  if (!actor || !actor.items) return [];
  if (Array.isArray(actor.items)) return actor.items;
  if (typeof actor.items[Symbol.iterator] === "function") return Array.from(actor.items);
  return [];
}

function actorTalents(items) {
  return items.filter((i) => itemType(i) === "talent").map((i) => sourceId(i) || itemName(i));
}

export function isApprovedCrusaderAppearance(actorInfo) {
  if (!actorInfo) return false;
  if (actorInfo.isDemo) return true;
  const race = String(actorInfo.race || "").trim().toLowerCase();
  const gender = String(actorInfo.gender || "").trim().toLowerCase();
  const cls = String(actorInfo.className || "").trim().toLowerCase();
  const isCrusader = race === "human" && gender === "male" && (cls.includes("crusader") || cls === "knight");
  return isCrusader && !!actorInfo.hasWornArmor;
}

/** Sanitize any object so no hidden stat key can ever leak into Armory view models. */
export function stripHiddenFields(obj) {
  if (Array.isArray(obj)) return obj.map(stripHiddenFields);
  if (!obj || typeof obj !== "object") return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (isHiddenStat(k) || /^(suspicion|stain|rule_ward|hidden|hidden_start)$/i.test(k)) continue;
    out[k] = stripHiddenFields(v);
  }
  return out;
}

/** Read-only durability/dented classification for an armor item. Never claims a dent from durability alone;
 *  displays Dented (visual/compromised status only) strictly when dented data already exists on the item. */
export function classifyItemCondition(item) {
  const sys = item?.system || item || {};
  const dur = sys.durability;
  const max = dur && typeof dur === "object" ? Number(dur.max) : NaN;
  const val = dur && typeof dur === "object" ? Number(dur.value) : NaN;
  const hasDur = Number.isFinite(max) && max > 0 && Number.isFinite(val);
  const isDented = sys.dented === true || String(sys.condition || "").trim().toLowerCase() === "dented";
  if (isDented) {
    return { status: "dented", label: "Dented (compromised)", value: hasDur ? val : null, max: Number.isFinite(max) && max > 0 ? max : null };
  }
  if (!dur || typeof dur !== "object" || !Number.isFinite(max) || max <= 0) {
    return { status: "unrecorded", label: "Unrecorded", value: null, max: null };
  }
  if (!Number.isFinite(val)) {
    return { status: "unrecorded", label: "Unrecorded", value: null, max };
  }
  if (val <= 0) return { status: "broken", label: "Broken (0 durability)", value: val, max };
  if (val < max) return { status: "damaged", label: `Worn (${val}/${max})`, value: val, max };
  return { status: "healthy", label: `Intact (${val}/${max})`, value: val, max };
}

/** Read-only zone injury state from actual actor hit-zone HP and any already-recorded bleeding data.
 *  Never infers bleeding from HP loss alone. */
export function readRecordedInjuries(zones, bleedingData = null) {
  const injuries = [];
  const pain = painState(zones || {});
  const partialSet = new Set(pain.partial);
  const crippledSet = new Set(pain.crippled);
  let bleedingRecorded = false;

  for (const zId of ZONE_IDS) {
    const z = zones?.[zId];
    const zBleed = Boolean(z?.bleeding) || Boolean(bleedingData && typeof bleedingData === "object" && bleedingData[zId]);
    if (zBleed) {
      bleedingRecorded = true;
      injuries.push({
        id: `bleed-${zId}`,
        zone: zId,
        surface: "front",
        label: ZONE_BY_ID[zId]?.label || zId,
        status: "Bleeding",
        kind: "bleeding",
      });
    }
    if (!z || typeof z !== "object") continue;
    const val = Number(z.value);
    const max = Number(z.max);
    if (!Number.isFinite(val) || !Number.isFinite(max) || max <= 0) continue;
    if (val <= 0) {
      injuries.push({
        id: `zone-${zId}`,
        zone: zId,
        surface: "front",
        label: ZONE_BY_ID[zId]?.label || zId,
        status: VITAL_ZONES.includes(zId) ? "Critical (0 HP)" : "Crippled (0 HP)",
        kind: crippledSet.has(zId) ? "crippled" : "vital",
        value: val,
        max,
      });
    } else if (partialSet.has(zId)) {
      injuries.push({
        id: `zone-${zId}`,
        zone: zId,
        surface: "front",
        label: ZONE_BY_ID[zId]?.label || zId,
        status: `Impaired (${val}/${max} HP)`,
        kind: "injured",
        value: val,
        max,
      });
    } else if (val < max) {
      injuries.push({
        id: `zone-${zId}`,
        zone: zId,
        surface: "front",
        label: ZONE_BY_ID[zId]?.label || zId,
        status: `Wounded (${val}/${max} HP)`,
        kind: "injured",
        value: val,
        max,
      });
    }
  }
  return { injuries, pain, bleedingRecorded };
}

/** Build a pure, read-only snapshot of an actual Foundry actor (or plain actor object in tests). */
export function buildActorSnapshot(actor) {
  const sys = actor?.system || {};
  const details = sys.details || {};
  const items = actorItemsArray(actor);
  const talents = actorTalents(items);
  const strength = Number(sys.attributes?.strength?.value ?? 30);
  const race = String(details.race || "Human");
  const gender = String(details.gender || "Male");
  const className = String(details.class_name || "");
  const grip = String(sys.combat?.grip || "two_hands");

  const physicalItems = items.filter(isPhysical).map((it) => {
    const loc = locationOf(it);
    const hasMissing = missingWeight(it);
    const wt = hasMissing ? null : itemWeight(it);
    const cov = itemType(it) === "armor" ? coverageOf(it) : [];
    const tier = itemType(it) === "armor" ? normalizeTierId(it.system?.tier || it.tier) : null;
    const rating = itemType(it) === "armor" ? {
      slashing: Number(it.system?.rating?.slashing ?? it.rating?.slashing ?? 0),
      piercing: Number(it.system?.rating?.piercing ?? it.rating?.piercing ?? 0),
      blunt: Number(it.system?.rating?.blunt ?? it.rating?.blunt ?? 0),
    } : null;
    return {
      id: itemId(it),
      source_id: sourceId(it),
      name: itemName(it),
      type: itemType(it),
      location: loc || "stowed",
      weight: wt,
      missingWeight: hasMissing,
      tier,
      variant: String(it.system?.variant || it.variant || "standard"),
      coverage: cov,
      coverage_sides: (it.system?.coverage_sides && typeof it.system.coverage_sides === "object") ? it.system.coverage_sides : (it.coverage_sides || {}),
      direction: String(it.system?.direction || it.direction || ""),
      rating,
      staminaPenalty: Number(it.system?.stamina_penalty ?? it.stamina_penalty ?? 0),
      mobilityBonus: Number(it.system?.rules?.mobility_bonus ?? it.mobility_bonus ?? 0),
      rigid: Boolean(it.system?.rigid ?? it.rigid ?? false),
      sizeClass: String(it.system?.size_class || it.size_class || "medium"),
      condition: itemType(it) === "armor" ? classifyItemCondition(it) : null,
      raw: it,
    };
  });

  const zones = {};
  for (const zId of ZONE_IDS) {
    const rawZ = sys.resources?.zones?.[zId];
    zones[zId] = {
      value: Number(rawZ?.value ?? BASE_ZONES[zId]),
      max: Number(rawZ?.max ?? BASE_ZONES[zId]),
    };
  }
  const hpSum = sumZones(zones);
  const sta = sys.resources?.stamina || { value: 100, max: 100 };

  // Evaluate authoritative inventory calculations (reusing module/inventory.mjs).
  const invEval = evaluateInventory(strength, gender, race, items, talents, 0, grip);

  let wornMassKg = 0;
  let backpackMassKg = 0;
  for (const it of physicalItems) {
    const w = it.weight ?? 0;
    if (it.location === "body") wornMassKg += w;
    else if (it.location === "backpack") backpackMassKg += w;
  }

  const wornArmors = physicalItems.filter((i) => i.type === "armor" && i.location === "body");
  const bleedingData = sys.bleeding || actor?.getFlag?.("breath-and-the-veil", "bleeding") || null;
  const { injuries, pain, bleedingRecorded } = readRecordedInjuries(zones, bleedingData);
  const equipmentDamage = wornArmors
    .filter((a) => a.condition && (a.condition.status === "damaged" || a.condition.status === "broken" || a.condition.status === "dented"))
    .map((a) => ({
      id: `item-${a.id}`,
      itemId: a.id,
      label: a.name,
      status: a.condition.label,
      zone: a.coverage[0] || "chest",
      surface: "front",
      kind: "damaged",
    }));

  // Durability v1: per-zone armour condition and weapon / shield durability of worn gear (visible numbers only).
  const durabilityZones = [];
  for (const a of wornArmors) {
    const d = durabilitySummary({ type: "armor", system: a.raw?.system || a.raw || {} });
    for (const z of d.zones) {
      durabilityZones.push({ item: a.name, zone: z.zone, value: fmtDur(z.value), max: fmtDur(z.max), marks: z.marks,
        band: z.band, broken: z.broken, destroyed: z.destroyed });
    }
  }
  const gearDurability = physicalItems
    .filter((i) => i.location === "body" && (i.type === "weapon" || (i.type === "gear" && (i.raw?.system?.rules?.item_kind === "shield"))))
    .map((i) => ({ item: i.name, d: durabilitySummary({ type: i.type, system: i.raw?.system || {} }) }))
    .filter((x) => x.d)
    .map((x) => ({ item: x.item, value: fmtDur(x.d.value), max: fmtDur(x.d.max), marks: x.d.marks, broken: x.d.broken, destroyed: x.d.destroyed }));

  // Derive per-zone directional coverage from actual worn armors using the combat directional rule.
  const zoneCoverage = {};
  for (const zId of ZONE_IDS) {
    const covering = wornArmors.filter((a) => a.coverage.includes(zId));
    const frontCovering = covering.filter((a) => armorCovers(a, zId, "front"));
    const backCovering = covering.filter((a) => armorCovers(a, zId, "back"));
    const pickBest = (arr) => arr.reduce((best, a) => {
      const ord = TIER_BY_ID[a.tier]?.order ?? 0;
      return ord > (TIER_BY_ID[best]?.order ?? 0) ? a.tier : best;
    }, "Unequipped");
    const frontTier = pickBest(frontCovering);
    const backTier = pickBest(backCovering);
    const hasExplicitDir = covering.some((a) => Boolean(a.direction) || (a.coverage_sides && zId in a.coverage_sides));
    const slashing = covering.reduce((s, a) => s + (a.rating?.slashing || 0), 0);
    const piercing = covering.reduce((s, a) => s + (a.rating?.piercing || 0), 0);
    const blunt = covering.reduce((s, a) => s + (a.rating?.blunt || 0), 0);
    const covered = frontCovering.length > 0 || backCovering.length > 0;
    zoneCoverage[zId] = {
      id: zId,
      front: frontTier,
      back: backTier,
      frontGroup: frontCovering.length > 0 ? tierGroup(frontTier) : "exposed",
      backGroup: backCovering.length > 0 ? tierGroup(backTier) : "exposed",
      directionalSource: !covered ? "none" : (hasExplicitDir ? "directional" : "undirected"),
      sources: covering.map((a) => a.name),
      rating: { slashing, piercing, blunt },
    };
  }

  return stripHiddenFields({
    isDemo: false,
    actorId: String(actor?.id || actor?._id || ""),
    actorUuid: String(actor?.uuid || actor?.id || actor?._id || ""),
    isToken: Boolean(actor?.isToken || actor?.token),
    actorName: String(actor?.name || "Unnamed Actor"),
    actorType: String(actor?.type || "character"),
    race,
    gender,
    className,
    strength,
    grip,
    talents,
    hp: hpSum,
    stamina: {
      value: Number(sta.value ?? 0),
      max: Number(sta.max ?? 0),
      collapseAt: staminaLimit(sta.max ?? 0),
      overLimit: overLimit(sta.value ?? 0, sta.max ?? 0),
      exhaustion: exhaustionNow("", sta),
    },
    zones,
    zonesAtZero: zonesAtZero(zones),
    collapseAtZones: COLLAPSE_ZONES_AT_ZERO,
    items: physicalItems,
    wornArmors,
    hasWornArmor: wornArmors.length > 0,
    zoneCoverage,
    load: {
      wornMassKg: Math.round(wornMassKg * 100) / 100,
      backpackMassKg: Math.round(backpackMassKg * 100) / 100,
      carriedKg: Math.round(invEval.carried_kg * 100) / 100,
      capacityKg: Math.round(invEval.capacity_kg * 100) / 100,
      ratio: invEval.ratio,
      ratioPct: Number.isFinite(invEval.ratio) ? Math.round(invEval.ratio * 1000) / 10 : 0,
      loadBand: invEval.tier,
      pastHalfLoad: invEval.past_half_load,
      penalties: invEval.penalties,
      actionEconomy: invEval.action_economy,
      actions: invEval.actions,
      missingWeightItems: invEval.missing_weight_items,
    },
    staminaPenaltyTotal: wornArmors.reduce((s, a) => s + a.staminaPenalty, 0),
    mobilityBonusTotal: wornArmors.reduce((s, a) => s + a.mobilityBonus, 0),
    conditions: {
      injuries,
      equipmentDamage,
      durabilityZones,
      gearDurability,
      pain: pain.pain,
      armCrippled: pain.armCrippled,
      legCrippled: pain.legCrippled,
      bleedingRecorded,
    },
  });
}

/** Create a reversible preview state initialized from an actual actor snapshot (or isolated demo fixture). */
export function createPreviewState(snapshot, { mode = "actor" } = {}) {
  if (mode === "demo") {
    return {
      mode: "demo",
      presetId: "demo_mixed",
      selectedRowId: null,
      selectedZoneId: null,
      rowOverrides: structuredClone(DEMO_FIXTURE.rows),
      itemLocationOverrides: {},
      extraPreviewSuitId: null,
      dirty: false,
    };
  }

  // Initialize equipment rows from the actor's actual worn armor coverage.
  const rowOverrides = {};
  for (const row of EQUIPMENT_ROWS) {
    if (!row.zones.length) {
      // Gauntlets / Boots have no HP zone in current rules: show Unequipped unless user previews.
      rowOverrides[row.id] = { tier: "Unequipped", direction: "none", fromActor: false };
      continue;
    }
    const tiers = row.zones.map((z) => snapshot.zoneCoverage[z]?.front || "Unequipped");
    const best = tiers.reduce((acc, t) => ((TIER_BY_ID[t]?.order ?? 0) > (TIER_BY_ID[acc]?.order ?? 0) ? t : acc), "Unequipped");
    const covered = best !== "Unequipped";
    rowOverrides[row.id] = {
      tier: best,
      direction: covered ? "both" : "none",
      fromActor: covered,
      undirected: covered,
    };
  }

  const itemLocationOverrides = {};
  for (const it of snapshot.items || []) {
    itemLocationOverrides[it.id] = it.location;
  }

  return {
    mode: "actor",
    presetId: snapshot.hasWornArmor ? "actor_current" : "unequipped",
    selectedRowId: null,
    selectedZoneId: null,
    rowOverrides,
    itemLocationOverrides,
    extraPreviewSuitId: null,
    dirty: false,
  };
}

/** Apply a reversible preview edit (never mutates the actor). Returns a new previewState. */
export function applyPreviewChange(previewState, change) {
  const next = structuredClone(previewState);
  if (!change || typeof change !== "object") return next;

  if (change.type === "setRow") {
    const row = ROW_BY_ID[change.rowId];
    if (!row) return next;
    const tier = normalizeTierId(change.tier ?? next.rowOverrides[row.id]?.tier ?? "Unequipped");
    let direction = change.direction ?? next.rowOverrides[row.id]?.direction ?? (tier === "Unequipped" ? "none" : "both");
    if (tier === "Unequipped") {
      direction = "none";
    } else if (row.linkedSides) {
      // Helmet and Neck guard are ALWAYS linked front and back!
      direction = direction === "none" ? "none" : "both";
    } else if (!["both", "front", "back", "none"].includes(direction)) {
      direction = "both";
    }
    if (direction === "none") {
      next.rowOverrides[row.id] = { tier: "Unequipped", direction: "none", fromActor: false, undirected: false };
    } else {
      next.rowOverrides[row.id] = { tier, direction, fromActor: false, undirected: false };
    }
    next.presetId = "custom_mixed";
    next.dirty = true;
    return next;
  }

  if (change.type === "setItemLocation") {
    const { itemId: id, location } = change;
    if (id && ["body", "backpack", "removed"].includes(location)) {
      next.itemLocationOverrides[id] = location;
      next.dirty = true;
    }
    return next;
  }

  if (change.type === "removeAllArmor") {
    for (const row of EQUIPMENT_ROWS) {
      next.rowOverrides[row.id] = { tier: "Unequipped", direction: "none", fromActor: false, undirected: false };
    }
    if (change.armorItemIds) {
      for (const id of change.armorItemIds) {
        next.itemLocationOverrides[id] = "removed";
      }
    }
    next.presetId = "unequipped";
    next.extraPreviewSuitId = null;
    next.dirty = true;
    return next;
  }

  if (change.type === "applyPreset") {
    const preset = change.presetId;
    next.presetId = preset;
    next.extraPreviewSuitId = null;
    if (preset === "unequipped") {
      for (const row of EQUIPMENT_ROWS) {
        next.rowOverrides[row.id] = { tier: "Unequipped", direction: "none", fromActor: false, undirected: false };
      }
      next.dirty = true;
      return next;
    }
    if (preset === "demo_mixed") {
      next.rowOverrides = structuredClone(DEMO_FIXTURE.rows);
      next.dirty = true;
      return next;
    }
    const suit = COMPLETE_SUIT_CATALOG.find((s) => s.id === preset);
    if (suit) {
      next.extraPreviewSuitId = suit.id;
      const covSet = new Set(suit.coverage);
      for (const row of EQUIPMENT_ROWS) {
        const covered = row.zones.length > 0 && row.zones.some((z) => covSet.has(z));
        next.rowOverrides[row.id] = {
          tier: covered ? suit.tier : "Unequipped",
          direction: covered ? "both" : "none",
          fromActor: false,
          undirected: covered,
        };
      }
      next.dirty = true;
    }
    return next;
  }

  return next;
}

/** Evaluate a preview state against the actor snapshot, producing all numbers, coverage, load and flags. */
export function evaluatePreview(snapshot, previewState) {
  const isDemo = previewState.mode === "demo";

  // 1. Compute per-zone front & back coverage from preview rowOverrides.
  const zoneCoverage = {};
  let frontCovered = 0;
  let backCovered = 0;
  const exposedFrontLabels = [];
  const exposedBackLabels = [];
  let hasDirectionalProposal = false;
  let hasUndirectedSource = false;

  for (const z of ANATOMY_ZONES) {
    const row = ROW_BY_ID[z.rowId];
    const ov = previewState.rowOverrides?.[z.rowId] || { tier: "Unequipped", direction: "none" };
    const tier = normalizeTierId(ov.tier);
    const dir = tier === "Unequipped" ? "none" : (row?.linkedSides ? (ov.direction === "none" ? "none" : "both") : (ov.direction || "both"));

    const coversFront = tier !== "Unequipped" && (dir === "both" || dir === "front");
    const coversBack = tier !== "Unequipped" && (dir === "both" || dir === "back");

    if (dir === "front" || dir === "back") hasDirectionalProposal = true;
    if (ov.undirected && (coversFront || coversBack)) hasUndirectedSource = true;

    const frontTier = coversFront ? tier : "Unequipped";
    const backTier = coversBack ? tier : "Unequipped";
    if (coversFront) frontCovered += 1;
    else exposedFrontLabels.push(z.frontLabel);
    if (coversBack) backCovered += 1;
    else exposedBackLabels.push(z.backLabel);

    const baseZone = snapshot?.zoneCoverage?.[z.id];
    zoneCoverage[z.id] = {
      id: z.id,
      label: z.label,
      frontLabel: z.frontLabel,
      backLabel: z.backLabel,
      linkedSides: z.linkedSides,
      rowId: z.rowId,
      frontTier,
      backTier,
      frontGroup: tierGroup(frontTier),
      backGroup: tierGroup(backTier),
      frontLabelTier: tierLabel(frontTier),
      backLabelTier: tierLabel(backTier),
      undirected: Boolean(ov.undirected && !hasDirectionalProposal),
      rating: (!previewState.dirty && baseZone) ? baseZone.rating : null,
      hp: snapshot?.zones?.[z.id] || { value: BASE_ZONES[z.id], max: BASE_ZONES[z.id] },
    };
  }

  // 2. Compute authoritative load from actor's real items with preview location overrides.
  // Moving body <-> backpack changes wornMassKg, leaves carriedKg unchanged, never double-counts.
  let load;
  let wornArmors = [];
  let staminaPenaltyTotal = null;
  let mobilityBonusTotal = null;
  let ratingSummary = null;
  let modularWeightUnknown = false;

  if (isDemo) {
    load = {
      wornMassKg: 23.4,
      backpackMassKg: 0,
      carriedKg: 23.4,
      capacityKg: null,
      ratio: null,
      ratioPct: DEMO_FIXTURE.demoTotals.weightPct,
      loadBand: "demo",
      pastHalfLoad: false,
      penalties: null,
      actionEconomy: null,
      actions: null,
      missingWeightItems: [],
      isDemo: true,
    };
  } else {
    // Clone item references with overridden locations (never mutating actor items!).
    const simulatedItems = [];
    for (const it of snapshot.items || []) {
      const loc = previewState.itemLocationOverrides?.[it.id] ?? it.location;
      if (loc === "removed") continue;
      simulatedItems.push({
        ...it.raw,
        id: it.id,
        name: it.name,
        type: it.type,
        system: {
          ...(it.raw?.system || {}),
          location: loc,
          equipped: loc === "body",
          weight: it.missingWeight ? undefined : it.weight,
          coverage: it.coverage,
          rating: it.rating,
          stamina_penalty: it.staminaPenalty,
          size_class: it.sizeClass,
        },
      });
    }

    // If user previewed a complete catalog suit (and not just editing rows), include it cleanly in preview load.
    const previewSuit = previewState.extraPreviewSuitId
      ? COMPLETE_SUIT_CATALOG.find((s) => s.id === previewState.extraPreviewSuitId)
      : null;

    if (previewSuit) {
      // Remove real worn armor from simulated body so we don't double-count against the preview suit.
      for (const s of simulatedItems) {
        if (s.type === "armor" && s.system.location === "body") {
          s.system.location = "stowed";
          s.system.equipped = false;
        }
      }
      simulatedItems.push({
        id: `__preview_${previewSuit.id}`,
        name: `${previewSuit.name} (Preview)`,
        type: "armor",
        system: {
          location: "body",
          equipped: true,
          weight: previewSuit.weight,
          coverage: previewSuit.coverage,
          rating: previewSuit.rating,
          stamina_penalty: previewSuit.stamina_penalty,
          size_class: "medium",
        },
      });
    } else if (previewState.dirty && previewState.presetId === "custom_mixed") {
      // Mixed piece-by-piece preview has no authoritative modular weight/cost table in rules/armors.json.
      modularWeightUnknown = true;
    }

    const invEval = evaluateInventory(
      snapshot.strength,
      snapshot.gender,
      snapshot.race,
      simulatedItems,
      snapshot.talents,
      0,
      snapshot.grip
    );

    let wornMassKg = 0;
    let backpackMassKg = 0;
    for (const it of simulatedItems) {
      const w = missingWeight(it) ? 0 : itemWeight(it);
      if (locationOf(it) === "body") wornMassKg += w;
      else if (locationOf(it) === "backpack") backpackMassKg += w;
    }

    wornArmors = simulatedItems.filter((i) => i.type === "armor" && locationOf(i) === "body");
    if (previewSuit) {
      staminaPenaltyTotal = previewSuit.stamina_penalty;
      mobilityBonusTotal = previewSuit.mobility_bonus;
      ratingSummary = { ...previewSuit.rating };
    } else if (!modularWeightUnknown) {
      staminaPenaltyTotal = wornArmors.reduce((s, a) => s + Number(a.system?.stamina_penalty ?? 0), 0);
      mobilityBonusTotal = snapshot.wornArmors
        .filter((a) => (previewState.itemLocationOverrides?.[a.id] ?? a.location) === "body")
        .reduce((s, a) => s + a.mobilityBonus, 0);
      ratingSummary = wornArmors.length ? {
        slashing: Math.max(...wornArmors.map((a) => Number(a.system?.rating?.slashing ?? 0))),
        piercing: Math.max(...wornArmors.map((a) => Number(a.system?.rating?.piercing ?? 0))),
        blunt: Math.max(...wornArmors.map((a) => Number(a.system?.rating?.blunt ?? 0))),
      } : { slashing: 0, piercing: 0, blunt: 0 };
    }

    load = {
      wornMassKg: Math.round(wornMassKg * 100) / 100,
      backpackMassKg: Math.round(backpackMassKg * 100) / 100,
      carriedKg: Math.round(invEval.carried_kg * 100) / 100,
      capacityKg: Math.round(invEval.capacity_kg * 100) / 100,
      ratio: invEval.ratio,
      ratioPct: Number.isFinite(invEval.ratio) ? Math.round(invEval.ratio * 1000) / 10 : 0,
      loadBand: invEval.tier,
      pastHalfLoad: invEval.past_half_load,
      penalties: invEval.penalties,
      actionEconomy: invEval.action_economy,
      actions: invEval.actions,
      missingWeightItems: invEval.missing_weight_items,
      isDemo: false,
    };
  }

  // Build concise exposed areas text.
  const exposedSummary = isDemo && !previewState.dirty
    ? DEMO_FIXTURE.demoTotals.exposedSummary
    : buildExposedSummary(zoneCoverage);

  // Check if all 13 zones are unequipped.
  const anyCovered = frontCovered > 0 || backCovered > 0;

  return {
    isDemo,
    zoneCoverage,
    coverageCounts: {
      front: frontCovered,
      back: backCovered,
      total: ZONE_IDS.length, // 13 official hit zones
    },
    exposedSummary,
    hasDirectionalProposal,
    hasUndirectedSource,
    modularWeightUnknown,
    anyCovered,
    load,
    ratingSummary,
    staminaPenaltyTotal,
    mobilityBonusTotal,
    bodyType: isDemo ? "human-male" : resolveBodyType(snapshot),
    layeredFigures: buildLayeredFigureStack({
      bodyType: isDemo ? "human-male" : resolveBodyType(snapshot),
      rowOverrides: previewState?.rowOverrides || {},
    }),
    useCrusaderArt: isDemo || isApprovedCrusaderAppearance({
      isDemo,
      race: snapshot?.race,
      gender: snapshot?.gender,
      className: snapshot?.className,
      hasWornArmor: anyCovered,
    }),
  };
}

function buildExposedSummary(zoneCoverage) {
  const parts = [];
  const z = zoneCoverage;
  if (z.head?.frontGroup === "exposed") parts.push("Head");
  if (z.throat?.frontGroup === "exposed") parts.push("Throat & nape");
  if (z.chest?.frontGroup === "exposed" && z.chest?.backGroup === "exposed") parts.push("Chest & back");
  else {
    if (z.chest?.frontGroup === "exposed") parts.push("Chest");
    if (z.chest?.backGroup === "exposed") parts.push("Upper back");
  }
  if (z.stomach?.frontGroup === "exposed" && z.stomach?.backGroup === "exposed") parts.push("Stomach & lower back");
  else {
    if (z.stomach?.frontGroup === "exposed") parts.push("Stomach");
    if (z.stomach?.backGroup === "exposed") parts.push("Lower back");
  }
  if (z.groin?.frontGroup === "exposed") parts.push("Groin");
  if (z.left_upper_arm?.frontGroup === "exposed" || z.right_upper_arm?.frontGroup === "exposed") parts.push("Upper arms");
  if (z.left_lower_arm?.frontGroup === "exposed" || z.right_lower_arm?.frontGroup === "exposed") parts.push("Forearms");
  if (z.left_upper_leg?.frontGroup === "exposed" || z.right_upper_leg?.frontGroup === "exposed") parts.push("Thighs");
  if (z.left_lower_leg?.frontGroup === "exposed" && z.left_lower_leg?.backGroup === "exposed") parts.push("Lower legs");
  else if (z.left_lower_leg?.backGroup === "exposed" || z.right_lower_leg?.backGroup === "exposed") parts.push("Rear calves");
  else if (z.left_lower_leg?.frontGroup === "exposed" || z.right_lower_leg?.frontGroup === "exposed") parts.push("Front shins");

  if (!parts.length) return "None (all 13 zones covered)";
  return parts.join(", ");
}

/** Compare baseline (current actor) vs preview evaluation for the Compare view. */
export function diffEvaluations(baseEval, prevEval) {
  const coverageChanges = [];
  for (const z of ANATOMY_ZONES) {
    const b = baseEval.zoneCoverage[z.id];
    const p = prevEval.zoneCoverage[z.id];
    if (!b || !p) continue;
    if (b.frontTier !== p.frontTier || b.backTier !== p.backTier) {
      const gainedFront = b.frontGroup === "exposed" && p.frontGroup !== "exposed";
      const lostFront = b.frontGroup !== "exposed" && p.frontGroup === "exposed";
      const gainedBack = b.backGroup === "exposed" && p.backGroup !== "exposed";
      const lostBack = b.backGroup !== "exposed" && p.backGroup === "exposed";
      coverageChanges.push({
        zoneId: z.id,
        label: z.label,
        beforeFront: b.frontLabelTier,
        afterFront: p.frontLabelTier,
        beforeBack: b.backLabelTier,
        afterBack: p.backLabelTier,
        gained: gainedFront || gainedBack,
        lost: lostFront || lostBack,
      });
    }
  }

  const bLoad = baseEval.load;
  const pLoad = prevEval.load;
  const wornDeltaKg = Math.round(((pLoad.wornMassKg ?? 0) - (bLoad.wornMassKg ?? 0)) * 100) / 100;
  const carriedDeltaKg = Math.round(((pLoad.carriedKg ?? 0) - (bLoad.carriedKg ?? 0)) * 100) / 100;
  const loadBandChanged = bLoad.loadBand !== pLoad.loadBand;
  const economyBandChanged = bLoad.actionEconomy?.economy_band !== pLoad.actionEconomy?.economy_band;

  return {
    coverageChanges,
    frontDelta: prevEval.coverageCounts.front - baseEval.coverageCounts.front,
    backDelta: prevEval.coverageCounts.back - baseEval.coverageCounts.back,
    wornDeltaKg,
    carriedDeltaKg,
    loadBandBefore: bLoad.loadBand,
    loadBandAfter: pLoad.loadBand,
    loadBandChanged,
    economyBandBefore: bLoad.actionEconomy?.economy_band || "unspecified",
    economyBandAfter: pLoad.actionEconomy?.economy_band || "unspecified",
    economyBandChanged,
    modularWeightUnknown: prevEval.modularWeightUnknown,
  };
}

// --- Saved preview sets (per world, user and actor/token; stores references & choices only, never private actor snapshots) ---

export function savedSetScopeKey({ worldId = "default", userId = "anon", actorUuid = "" }) {
  return `${String(worldId)}::${String(userId)}::${String(actorUuid)}`;
}

export function buildSavedSetRecord({ name, previewState, snapshot, worldId = "default", userId = "anon" }) {
  const cleanName = String(name || "").trim() || "Untitled preview set";
  const itemRefs = (snapshot?.items || []).map((it) => ({
    id: it.id,
    source_id: it.source_id,
    name: it.name,
    location: previewState.itemLocationOverrides?.[it.id] ?? it.location,
  }));
  return {
    id: `set_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    savedAt: new Date().toISOString(),
    scopeKey: savedSetScopeKey({ worldId, userId, actorUuid: snapshot?.actorUuid || "" }),
    actorUuid: snapshot?.actorUuid || "",
    mode: previewState.mode,
    presetId: previewState.presetId,
    extraPreviewSuitId: previewState.extraPreviewSuitId || null,
    rowOverrides: structuredClone(previewState.rowOverrides || {}),
    itemRefs,
  };
}

export function validateSavedSet(record, snapshot) {
  const currentIds = new Set((snapshot?.items || []).map((i) => i.id));
  const missingItems = [];
  for (const ref of record?.itemRefs || []) {
    if (ref.id && !currentIds.has(ref.id)) {
      missingItems.push(ref.name || ref.source_id || ref.id);
    }
  }
  return {
    ok: missingItems.length === 0,
    missingItems,
  };
}

export function restorePreviewFromSavedSet(record, snapshot) {
  const state = createPreviewState(snapshot, { mode: record.mode === "demo" ? "demo" : "actor" });
  state.presetId = record.presetId || "custom_mixed";
  state.extraPreviewSuitId = record.extraPreviewSuitId || null;
  state.rowOverrides = structuredClone(record.rowOverrides || state.rowOverrides);
  const currentIds = new Set((snapshot?.items || []).map((i) => i.id));
  for (const ref of record.itemRefs || []) {
    if (currentIds.has(ref.id) && ["body", "backpack", "removed"].includes(ref.location)) {
      state.itemLocationOverrides[ref.id] = ref.location;
    }
  }
  state.dirty = true;
  return state;
}

// --- Plain-English Rules & Pending Decisions summary (for the Rules view) ---
export const RULES_REFERENCE = Object.freeze({
  authoritative: [
    "13 official hit zones (scripts/zone_hp.py & module/character.mjs): head, throat, chest, stomach, groin, left/right upper & lower arms, left/right upper & lower legs. Total HP is always the sum of these 13 zones; 3 zones at 0 HP causes collapse.",
    "Complete armor suits in rules/armors.json span 9 ordered tiers (Light-Light through Heavy-Heavy) plus Unarmored and Ogre Scrap. Each real item has a single undirected coverage list and slashing / piercing / blunt ratings.",
    "Carried load (module/inventory.mjs) counts body + backpack weight once. Moving an item between body and backpack changes worn mass but never reduces total carried weight.",
    "Two distinct encumbrance tables currently coexist and are shown separately: combat_rules.json load_bands (20% / 50% / 100%) for named load tier & stamina drain, and action_economy_v0_1.json (50% / 80% / 100%) for AP & speed penalties.",
    "Stamina collapse occurs past -30% of max stamina (one final action before collapse), distinct from Action Points (2 actions/round in turn-rules.mjs).",
    "Read-only preview guarantee: Armory previews, Compare and Save set never mutate actor data, embedded items, combat state or chat.",
  ],
  testValues: [
    "The approved mockups (01-Character, 02-Protection, 03-Condition) contain illustrative numbers (55/100 protection, 23.4 kg, 17.6 AP, 10/11 & 9/11 coverage, right calf bleeding, left vambrace dented). These live ONLY in the isolated Demonstration Fixture and are never assigned to real actors.",
    "Overloaded action restrictions (sprint, acrobatics, unaided rope climb) and overloaded AP/speed penalties (-3 AP, -40% speed) are marked PLACEHOLDER in module/inventory-rules.mjs.",
  ],
  needsDecision: [
    "Locked for v1: Helmet always covers the entire head front and back (with or without visor); no separate face rules.",
    "Locked for v1: No new hit zones for hands or feet; keep the 13 official zones (lower-arm and lower-leg).",
    "Locked for v1: Directional coverage is active in combat — front-only armor gives no protection against a hit to the back.",
    "Locked for v1: No single 0–100 protection score; real actors display existing Slashing / Piercing / Blunt ratings.",
    "Locked for v1: Load-to-stamina and overloaded penalties remain as current placeholders.",
    "Locked for v1: Bleeding and dented armor display only when data already exists; dented is visual/compromised status only.",
    "Locked for v1: Visual tier mixing is allowed in preview; rules/armors.json is unchanged and no per-piece numbers are invented.",
    "Additional natural-color base figures for non-Crusader races, genders and unarmored appearances use honest schematic fallbacks.",
  ],
});

export {
  INVENTORY_RULES,
  TURN_RULES,
  refuseReason,
  carryCapacity,
  ARMORY_ASSET_BASE,
  ARMORY_MANIFEST,
  SUPPORTED_BODY_TYPES,
  FIGURE_CANVAS,
  BODY_OVERLAY_TRANSFORMS,
  mapTierToManifestKey,
  resolveBodyType,
  resolveSlotTiersForSide,
  buildLayeredFigureStack,
  resolveRowIcon,
  resolveRowItemArt,
};
