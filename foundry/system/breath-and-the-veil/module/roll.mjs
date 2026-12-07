// Breath and the Veil - d100 skill test in Foundry (no backend). Rules live in roll-rules.mjs.
// Skill tests only. There is no roll for Breath, Consecrated Strike or any holy ability: they stay passive.
import { ROLL_RULES, rollRefusal, skillTarget, evaluateRoll, chatHtml } from "./roll-rules.mjs";

const ID = "breath-and-the-veil";
const L = (key, data) => (data ? game.i18n.format(`BREATH.Roll.${key}`, data) : game.i18n.localize(`BREATH.Roll.${key}`));

let packDefs = null; // source_id -> skill definition (rules from packs/skills), loaded once
async function skillDefs() {
  if (packDefs) return packDefs;
  const pack = game.packs?.get(`${ID}.skills`);
  if (!pack) return new Map(); // not built / not loaded yet: try again next time
  const defs = new Map();
  for (const d of await pack.getDocuments()) defs.set(d.system?.source_id, d.system);
  return defs.size ? (packDefs = defs) : defs;
}

/** The rules entry for an owned skill item: its own copy if dragged from the pack, else the skills pack. */
export async function skillDef(item) {
  const sys = item?.system || {};
  const id = sys.source_id || "";
  const own = sys.rules || {};
  const rules = own.stats ? own : ((await skillDefs()).get(id)?.rules || null);
  if (!rules) return null;
  return { source_id: id, stats: rules.stats, tools: rules.tools ?? null, trained_only: !!rules.trained_only,
    restrictions: rules.restrictions || {} };
}

export function actorAttrs(actor) {
  const out = {};
  for (const [k, v] of Object.entries(actor.system?.attributes || {})) out[k] = v?.value ?? 0;
  return out;
}

/** For the sheet: null when the skill has no roll button, else { target }. */
export async function sheetRoll(actor, item) {
  const def = await skillDef(item);
  if (!def || rollRefusal(def, { gender: actor.system?.details?.gender })) return null;
  const t = skillTarget(def, actorAttrs(actor), { learned: true, tools: "none" });
  return t.ok ? { target: t.effective } : null;
}

async function ask(item, def) {
  const tools = def.tools ? Object.keys(ROLL_RULES.tool_tiers).map((k) =>
    `<option value="${k}"${k === "none" ? " selected" : ""}>${k.replace(/_/g, " ")} (${ROLL_RULES.tool_tiers[k]})</option>`).join("") : "";
  const content = `<div class="breath-roll-dialog">
    <label>${L("Modifier")} <input type="number" name="modifier" value="0" step="1" autofocus/></label>
    ${tools ? `<label>${L("Tools")} <select name="tools">${tools}</select></label>` : ""}
    ${game.user.isGM ? `<label class="check"><input type="checkbox" name="gmOnly"/> ${L("WhisperGM")}</label>` : ""}
  </div>`;
  return foundry.applications.api.DialogV2.prompt({
    window: { title: L("Title", { skill: item.name }) },
    content,
    ok: { label: L("Roll"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
    rejectClose: false,
  });
}

export async function rollSkillTest(actor, item) {
  if (!actor?.isOwner || item?.type !== "skill") return null;
  const def = await skillDef(item);
  const why = def ? rollRefusal(def, { gender: actor.system?.details?.gender }) : "unknown";
  if (why) return void ui.notifications?.warn(L(`No.${why}`));
  const form = await ask(item, def);
  if (!form) return null;
  const t = skillTarget(def, actorAttrs(actor), { learned: true, tools: form.tools || "none", modifier: form.modifier });
  if (!t.ok) return void ui.notifications?.warn(L("No.trained_only"));

  const roll = await new Roll(`1d${ROLL_RULES.die}`).evaluate();
  const res = evaluateRoll(roll.total, t.target);
  const labels = { target: L("Target"), rolled: L("Rolled"), success: L("Success"), failure: L("Failure"), fumble: L("Fumble") };
  const content = chatHtml({ skillName: item.name, target: t.target, modifier: t.modifier,
    tools: def.tools ? (form.tools || "none").replace(/_/g, " ") : null,
    roll: roll.total, outcome: res.outcome, margin: res.margin }, labels);
  const rollMode = form.gmOnly ? "gmroll" : game.settings.get("core", "rollMode");
  return roll.toMessage({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: L("Flavor", { skill: item.name }),
    content,
    flags: { [ID]: { skillTest: { skill: def.source_id, target: t.target, roll: roll.total, outcome: res.outcome } } },
  }, { rollMode });
}
