// Breath and the Veil - the round in Foundry: two actions per round, initiative re-rolled every round, an ambush
// round, stamina over the limit, and the token markers that show it. Rules live in turn-rules.mjs.
// Nothing here reads or writes a hidden stat.
import {
  TURN_RULES, MARKERS, markersFor, actionsLeft, actionBlock, exhaustionNow, nextExhaustion, isSurprised,
  initiativeFormula, maneuverAccess, staminaLimit, zoneCollapse, collapseReason, VITAL_ZONES,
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
  const list = [...(combat.combatants || [])];
  if (actor.uuid) {
    const byUuid = list.find((c) => c.actor?.uuid && c.actor.uuid === actor.uuid);
    if (byUuid) return byUuid;
  }
  return list.find((c) => (actor.isToken ? c.tokenId === actor.token?.id : c.actorId === actor.id)) || null;
}

export function roundKey(combat) {
  return combat && (combat.started || Number(combat.round) > 0) ? `${combat.id}:${combat.round}` : null;
}

// --- GM testing switch: ignore the two-action limit (collapse and surprise still stop a fighter) ---------------------
export function isActionLimitIgnored() {
  try { return !!globalThis.game?.settings?.get?.(ID, "ignoreActionLimit"); } catch (_) { return false; }
}

function rerenderSheets() {
  for (const a of globalThis.game?.actors || []) if (a.sheet?.rendered) a.sheet.render();
  for (const c of globalThis.game?.combat?.combatants || []) if (c.actor?.sheet?.rendered) c.actor.sheet.render();
}

export function registerActionLimitSetting() {
  if (!globalThis.game?.settings?.register) return;
  game.settings.register(ID, "ignoreActionLimit", {
    name: "BREATH.Setting.ignoreActionLimit", hint: "BREATH.Setting.ignoreActionLimitHint",
    scope: "world", config: true, restricted: true, type: Boolean, default: false,
    onChange: () => rerenderSheets(),
  });
}

/** GM only: switch the two-action limit off (true) or back on (false) for testing. Default: on (enforced). */
export async function setIgnoreActionLimit(on = true) {
  if (!game?.user?.isGM) return;
  await game.settings.set(ID, "ignoreActionLimit", !!on);
  ui.notifications?.info(L(on ? "LimitOffOn" : "LimitOffOff"));
  rerenderSheets();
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
  const zeroIds = zonesAtZero(actor?.system?.resources?.zones || {});
  const zero = zeroIds.length;
  const vitalDown = zeroIds.filter((id) => VITAL_ZONES.includes(id));
  const surprised = inCombat && isSurprised({ round: combat.round, ambush: combat.getFlag?.(ID, "ambush") || "",
    playerSide: playerSide(actor) });
  const left = actionsLeft({ used, exhaustion, zonesAtZero: zero, vitalDown, surprised });
  const zoneCollapsed = zoneCollapse(zero, vitalDown);
  const collapsed = exhaustion === "collapsed" || zoneCollapsed;
  const collapsedBy = collapseReason({ exhaustion, zonesAtZero: zero, vitalDown });
  const sta = actor?.system?.resources?.stamina || {};
  return { inCombat, key, used, max: TURN_RULES.actions_per_round, left: inCombat ? left : (collapsed ? 0 : left),
    exhaustion, collapsed, collapsedBy, zoneCollapse: zoneCollapsed, zonesAtZero: zero, vitalDown, surprised,
    ignoreActionLimit: isActionLimitIgnored(), staminaLimit: Math.ceil(staminaLimit(sta.max)) };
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

/** Put the right markers on the actor's tokens (actions left, exhausted, collapsed, surprised), and drop a collapsed
 *  fighter: its combatant is marked defeated (and stood up again once it is no longer collapsed). A collapse from
 *  wounds (3+ zones at 0, or a vital zone at 0) is told to the table once; exhaustion tells its own. */
const syncQueue = new Map();   // per actor: syncs run one after another, so a collapse is told once

export function syncMarkers(actor) {
  if (!actor?.isOwner || typeof actor.toggleStatusEffect !== "function") return Promise.resolve();
  const key = actor.uuid || actor.id || actor;
  const run = (syncQueue.get(key) || Promise.resolve()).catch(() => {}).then(() => syncMarkersNow(actor));
  syncQueue.set(key, run);
  run.finally(() => { if (syncQueue.get(key) === run) syncQueue.delete(key); }).catch(() => {});
  return run;
}

async function syncMarkersNow(actor) {
  const st = actionState(actor);
  const want = markersFor(st);
  const has = actor.statuses || new Set();
  for (const id of MARKERS) {
    const on = want.has(id);
    if (on !== has.has(id)) await actor.toggleStatusEffect(id, { active: on });
  }
  const c = combatantOf(game.combat, actor);
  if (c && typeof c.update === "function" && (c.isOwner ?? actor.isOwner)) {
    if (st.collapsed && !c.defeated) await c.update({ defeated: true });
    else if (!st.collapsed && c.defeated) await c.update({ defeated: false });
  }
  const wound = st.collapsedBy === "vital" || st.collapsedBy === "zones" ? st.collapsedBy : "";
  const prev = actor.getFlag?.(ID, "collapsedBy") || "";
  if (wound && wound !== prev) {
    await actor.setFlag(ID, "collapsedBy", wound);
    if (!prev && typeof ChatMessage !== "undefined") {
      await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }),
        content: `<div class="breath-combat turn"><p class="line">${L(wound === "vital" ? "CollapsedVital" : "CollapsedZones",
          { name: actor.name })}</p></div>` });
    }
  } else if (!wound && prev) {
    await actor.setFlag(ID, "collapsedBy", "");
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
    registerActionLimitSetting();
    game.breath = Object.assign(game.breath || {}, { setAmbush, setIgnoreActionLimit, isActionLimitIgnored, startRound,
      actionState, maneuverAccess, syncMarkers });
  });
  // a zone or stamina edited on the sheet (a GM sets a zone to 0, or heals it): drop or stand the fighter at once
  Hooks.on("updateActor", (actor, changed) => {
    const res = changed?.system?.resources;
    if (!res || !(res.zones || res.stamina) || !actor?.isOwner) return;
    const gm = game.users?.activeGM;
    if (gm ? !gm.isSelf : false) return;   // one client acts: the active GM (or the owner when no GM is connected)
    syncMarkers(actor);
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
