// Breath and the Veil - the round in Foundry: two actions per round, initiative re-rolled every round, an ambush
// round, stamina over the limit, and the token markers that show it. Rules live in turn-rules.mjs.
// Nothing here reads or writes a hidden stat.
import {
  TURN_RULES, MARKERS, markersFor, actionsLeft, actionBlock, exhaustionNow, nextExhaustion, isSurprised,
  initiativeFormula, maneuverAccess, staminaLimit,
} from "./turn-rules.mjs";
import { zonesAtZero } from "./character.mjs";
import { currentGuard } from "./combat.mjs";

const ID = "breath-and-the-veil";
const SYS = `systems/${ID}`;
const asInt = (v) => Math.trunc(Number(v) || 0);
const L = (key, data) => (data ? game.i18n.format(`BREATH.Turn.${key}`, data) : game.i18n.localize(`BREATH.Turn.${key}`));

// --- who is in the fight ------------------------------------------------------------------------------------------
export function combatantOf(combat, actor) {
  if (!combat || !actor) return null;
  return combat.combatants.find((c) => (actor.isToken ? c.tokenId === actor.token?.id : c.actorId === actor.id)) || null;
}

export function roundKey(combat) {
  return combat?.started ? `${combat.id}:${combat.round}` : null;
}

/** The players' side: an actor a player owns, or a friendly token (Ser Caldran's prototype token is friendly). */
export function playerSide(actor) {
  if (!actor) return false;
  if (actor.hasPlayerOwner) return true;
  const disp = actor.token?.disposition ?? actor.prototypeToken?.disposition;
  return disp === 1;
}

export function conditionsOf(actor) {
  const c = actor?.getFlag?.(ID, "conditions");
  return Array.isArray(c) ? c : [];
}

// --- the state the sheet, the token and the attack all read ---------------------------------------------------------
export function exhaustionOf(actor) {
  const s = actor?.system?.resources?.stamina || {};
  return exhaustionNow(actor?.getFlag?.(ID, "exhaustion") || "", { value: s.value, max: s.max });
}

export function actionState(actor) {
  const combat = game.combat;
  const key = roundKey(combat);
  const inCombat = !!key && !!combatantOf(combat, actor);
  const f = actor?.getFlag?.(ID, "actions") || {};
  const used = inCombat && f.key === key ? asInt(f.used) : 0;
  const exhaustion = exhaustionOf(actor);
  const zero = zonesAtZero(actor?.system?.resources?.zones || {}).length;
  const surprised = inCombat && isSurprised({ round: combat.round, ambush: combat.getFlag?.(ID, "ambush") || "",
    playerSide: playerSide(actor) });
  const left = actionsLeft({ used, exhaustion, zonesAtZero: zero, surprised });
  const collapsed = exhaustion === "collapsed" || zero >= TURN_RULES.zones_at_zero_collapse;
  const sta = actor?.system?.resources?.stamina || {};
  return { inCombat, key, used, max: TURN_RULES.actions_per_round, left: inCombat ? left : (collapsed ? 0 : left),
    exhaustion, collapsed, zoneCollapse: zero >= TURN_RULES.zones_at_zero_collapse, surprised,
    staminaLimit: Math.ceil(staminaLimit(sta.max)) };
}

export function canAct(actor) {
  return actionBlock(actionState(actor));
}

/** Use one of the round's actions (only counted in a started combat). */
export async function spendAction(actor) {
  const st = actionState(actor);
  if (!st.inCombat) return;
  await actor.setFlag(ID, "actions", { key: st.key, used: st.used + 1 });
}

/** After stamina changed: over the limit -> critical (one final action) -> collapsed. Tells the table. */
export async function updateExhaustion(actor, { acted = false } = {}) {
  const prev = actor.getFlag(ID, "exhaustion") || "";
  const s = actor.system.resources.stamina;
  const next = nextExhaustion(prev, { value: s.value, max: s.max, acted });
  if (next === prev) return next;
  await actor.setFlag(ID, "exhaustion", next);
  if (next && typeof ChatMessage !== "undefined") {
    await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="breath-combat turn"><p class="line">${L(next === "collapsed" ? "Collapsed" : "Critical",
        { name: actor.name })}</p></div>` });
  }
  return next;
}

// --- token markers ----------------------------------------------------------------------------------------------------
export function registerStatusEffects(config) {
  const icon = (f) => `${SYS}/assets/icons/status/${f}.svg`;
  const add = [
    { id: "breath-actions-2", name: "BREATH.Turn.Status.actions2", img: icon("actions-2") },
    { id: "breath-actions-1", name: "BREATH.Turn.Status.actions1", img: icon("actions-1") },
    { id: "breath-actions-0", name: "BREATH.Turn.Status.actions0", img: icon("actions-0") },
    { id: "breath-exhausted", name: "BREATH.Turn.Status.exhausted", img: icon("exhausted") },
    { id: "breath-collapsed", name: "BREATH.Turn.Status.collapsed", img: icon("collapsed") },
    { id: "breath-surprised", name: "BREATH.Turn.Status.surprised", img: icon("surprised") },
  ];
  const list = config.statusEffects || (config.statusEffects = []);
  for (const s of add) if (!list.some((x) => x.id === s.id)) list.push(s);
  return list;
}

/** Put the right markers on the actor's tokens (actions left, exhausted, collapsed, surprised). */
export async function syncMarkers(actor) {
  if (!actor?.isOwner || typeof actor.toggleStatusEffect !== "function") return;
  const want = markersFor(actionState(actor));
  const has = actor.statuses || new Set();
  for (const id of MARKERS) {
    const on = want.has(id);
    if (on !== has.has(id)) await actor.toggleStatusEffect(id, { active: on });
  }
}

// --- initiative --------------------------------------------------------------------------------------------------------
function guardInitiative(actor) {
  try { return asInt(currentGuard(actor)?.initiative); } catch (_) { return 0; }
}

export function initiativeFor(actor) {
  const pen = conditionsOf(actor).filter((c) => c.type === "initiative").reduce((s, c) => s + Math.abs(asInt(c.value)), 0);
  return initiativeFormula({ agility: actor?.system?.attributes?.agility?.value, guardInitiative: guardInitiative(actor),
    penalty: pen });
}

const isActiveGM = () => (game.users?.activeGM ? game.users.activeGM.isSelf : game.user?.isGM);

/** Start of a round (active GM only): clear and re-roll everyone's initiative, highest first; in round 1 of an ambush
 *  the surprised side is not rolled (no initiative = last in the tracker) and has no actions. */
export async function startRound(combat, { force = false } = {}) {
  if (!combat?.started || !isActiveGM()) return;
  if (!force && combat.getFlag(ID, "rolledRound") === combat.round) return;
  await combat.setFlag(ID, "rolledRound", combat.round);
  const ambush = combat.getFlag(ID, "ambush") || "";
  const list = [...combat.combatants];
  const roll = list.filter((c) => c.actor && !c.isDefeated
    && !isSurprised({ round: combat.round, ambush, playerSide: playerSide(c.actor) })).map((c) => c.id);
  await combat.updateEmbeddedDocuments("Combatant", list.map((c) => ({ _id: c.id, initiative: null })));
  if (roll.length) await combat.rollInitiative(roll, { updateTurn: false });
  await combat.update({ turn: 0 });
  for (const c of list) {
    if (!c.actor) continue;
    const conds = conditionsOf(c.actor);
    if (conds.some((x) => x.type === "initiative")) {
      await c.actor.setFlag(ID, "conditions", conds.filter((x) => x.type !== "initiative"));
    }
    await syncMarkers(c.actor);
  }
}

/** GM: the players ambush - round 1 is theirs alone. Only before or during round 1. */
export async function setAmbush(on = true) {
  const combat = game.combat;
  if (!combat) return void ui.notifications?.warn(L("NoCombat"));
  if (combat.started && combat.round > 1) return void ui.notifications?.warn(L("AmbushLate"));
  await combat.setFlag(ID, "ambush", on ? "players" : "");
  if (combat.started && combat.round === 1) await startRound(combat, { force: true });
  ui.notifications?.info(L(on ? "AmbushOn" : "AmbushOff"));
}

/** Foundry document classes: initiative from turn-rules. */
export function combatClasses() {
  const BaseCombatant = globalThis.Combatant;
  if (!BaseCombatant) return {};
  class BreathCombatant extends BaseCombatant {
    _getInitiativeFormula() { return initiativeFor(this.actor); }
  }
  return { Combatant: BreathCombatant };
}

export function registerTurns() {
  if (typeof globalThis.Hooks === "undefined") return;
  Hooks.once("init", () => {
    const cls = combatClasses();
    if (cls.Combatant) CONFIG.Combatant.documentClass = cls.Combatant;
    CONFIG.Combat.initiative = { formula: `1d${TURN_RULES.initiative_die}`, decimals: 0 };
    registerStatusEffects(CONFIG);
    game.breath = Object.assign(game.breath || {}, { setAmbush, startRound, actionState, maneuverAccess });
  });
  Hooks.on("updateCombat", (combat, changed) => {
    if (("round" in changed) && combat.started) startRound(combat);
    if (("round" in changed) || ("turn" in changed)) {
      for (const c of combat.combatants) if (c.actor?.sheet?.rendered) c.actor.sheet.render();
    }
  });
  Hooks.on("deleteCombat", async (combat) => {
    if (!isActiveGM()) return;
    for (const c of combat.combatants) {
      const a = c.actor;
      if (!a) continue;
      if (conditionsOf(a).length) await a.setFlag(ID, "conditions", []);
      if (a.getFlag(ID, "disarmed")) await a.setFlag(ID, "disarmed", false);
      if (a.getFlag(ID, "lastDefense")) await a.setFlag(ID, "lastDefense", "");
      for (const id of MARKERS.filter((m) => m.startsWith("breath-actions") || m === "breath-surprised")) {
        if (a.statuses?.has(id)) await a.toggleStatusEffect(id, { active: false });
      }
    }
  });
}
