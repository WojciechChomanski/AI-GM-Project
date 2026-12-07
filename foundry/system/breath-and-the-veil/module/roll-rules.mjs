// Breath and the Veil - d100 skill test, pure rules (no Foundry globals; Node tests import this file).
//
// Mirrors the backend so a Foundry roll and a Python roll agree:
//   value  : scripts/skills.py   base_value / creation_skills / effective_value / tool_cap
//   roll   : scripts/limb_repair.py surgery()  ->  d100 <= target; 96+ always fails (rules/limb_repair.json crit_fail_from)
// The numbers below are copied from rules/skills.json and rules/limb_repair.json - keep in sync
// (tests/test_foundry_roll.py fails when they drift).
//
// Hidden stats are never read here: a skill may only be tested against the visible attributes,
// and anything on the hidden / holy lists is refused.
import { ATTRIBUTES } from "./character.mjs";

export const ROLL_RULES = {
  die: 100,
  crit_fail_from: 96,        // rules/limb_repair.json surgery.crit_fail_from
  untrained_mult: 0.5,       // rules/skills.json rules.untrained_mult
  pick_bonus: 10,            // rules.pick_bonus (every learned skill at creation)
  learned_cap: 50,           // rules.master_gate.free_until (creation value cap)
  skill_max: 95,             // rules.skill_max
  tool_tiers: { none: 30, field_kit: 50, proper_tools: 70, workshop: 95 }, // rules.tool_tiers
};

// Magic skills are never rolled from the sheet (active magic is female-only and lives with the GM/backend).
export const NO_ROLL_SKILLS = new Set(["spellcraft", "runecraft"]);

// Hidden stats (rules/stat_visibility.json, scripts/build_foundry_packs.py HIDDEN_KEY) plus anything holy:
// Breath, Consecrated Strike and every Crusader Knight holy ability stay passive, so they can never be a test.
export const FORBIDDEN_ROLL_KEY = new RegExp(
  "^(faith|virtue|piety|holy_?fury\\w*|corruption\\w*|stress\\w*|reputation\\w*|suspicion\\w*|church_favour"
  + "|hunter_zeal|hunter_greed|political_cost|rule_ward|stain\\w*|virtue_ceiling|venial_stain\\w*|grave_stain\\w*"
  + "|rule_kept\\w*|open_grave\\w*|rule_of_life|breath\\w*|consecrated\\w*|smite\\w*|divine\\w*|holy\\w*|miracle\\w*"
  + "|purge\\w*|veilspawn\\w*)$", "i");

const lower = (v) => String(v ?? "").trim().toLowerCase();

/** floor(average of the linked stats); a missing stat counts as 0 (scripts/skills.py base_value). */
export function baseValue(statNames, attrs) {
  const names = Array.isArray(statNames) ? statNames : [];
  if (!names.length) return 0;
  const vals = names.map((n) => Number(attrs?.[n]) || 0);
  return Math.floor(vals.reduce((a, b) => a + b, 0) / vals.length);
}

export function toolCap(def, tools) {
  if (!def?.tools) return ROLL_RULES.skill_max;
  const t = ROLL_RULES.tool_tiers;
  return t[tools || "none"] ?? t.none;
}

/** Why this skill may not be rolled from the sheet, or null. def = { source_id, stats, restrictions }. */
export function rollRefusal(def, { gender } = {}) {
  if (!def || !def.source_id) return "unknown";
  const id = lower(def.source_id);
  if (NO_ROLL_SKILLS.has(id)) return "magic";
  if (FORBIDDEN_ROLL_KEY.test(id)) return "hidden";
  const stats = Array.isArray(def.stats) ? def.stats : [];
  if (!stats.length) return "unknown";
  for (const s of stats) {
    if (FORBIDDEN_ROLL_KEY.test(String(s))) return "hidden";
    if (!ATTRIBUTES.includes(s)) return "unknown";
  }
  const genders = def.restrictions?.gender;
  if (Array.isArray(genders) && genders.length && !genders.map(lower).includes(lower(gender))) return "gender";
  return null;
}

/**
 * Target number for a skill test (scripts/skills.py effective_value).
 *   learned   : the actor owns the skill -> floor(avg stats) + 10, capped at 50 (creation pick), then tool cap.
 *   untrained : floor(base * 0.5), then tool cap; a trained-only skill cannot be attempted.
 */
export function skillTarget(def, attrs, { learned = true, tools = "none", modifier = 0 } = {}) {
  const base = baseValue(def?.stats, attrs);
  const cap = toolCap(def, tools);
  let value;
  if (learned) value = Math.min(base + ROLL_RULES.pick_bonus, ROLL_RULES.learned_cap);
  else if (def?.trained_only) return { ok: false, reason: "trained_only", base, cap };
  else value = Math.floor(base * ROLL_RULES.untrained_mult);
  const effective = Math.min(value, cap);
  const mod = Math.trunc(Number(modifier)) || 0;
  return { ok: true, base, value, cap, effective, modifier: mod, target: effective + mod };
}

/** d100 <= target succeeds unless the roll is 96+ (fumble). No critical success is defined by the rules. */
export function evaluateRoll(roll, target) {
  const r = Number(roll);
  if (r >= ROLL_RULES.crit_fail_from) return { outcome: "fumble", success: false, margin: target - r };
  if (r <= target) return { outcome: "success", success: true, margin: target - r };
  return { outcome: "failure", success: false, margin: target - r };
}

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** Chat card body. Shows only visible numbers: skill, target, modifier, roll, outcome. */
export function chatHtml({ skillName, target, modifier = 0, tools = null, roll, outcome, margin }, L) {
  const mod = modifier ? ` (${modifier > 0 ? "+" : "\u2212"}${Math.abs(modifier)})` : "";
  const by = outcome === "fumble" ? "" : ` (${Math.abs(margin)})`;
  return `<div class="breath-roll ${escapeHtml(outcome)}">`
    + `<h3>${escapeHtml(skillName)}</h3>`
    + `<p class="line">${escapeHtml(L.target)}: <b>${target}</b>${mod}${tools ? ` &middot; ${escapeHtml(tools)}` : ""}</p>`
    + `<p class="line">${escapeHtml(L.rolled)}: <b>${roll}</b></p>`
    + `<p class="outcome">${escapeHtml(L[outcome])}${by}</p></div>`;
}
