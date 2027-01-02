// Breath and the Veil - melee combat in Foundry (no backend). Rules live in combat-rules.mjs and turn-rules.mjs.
// Stance at the start of the turn, Parry / Block / Dodge, weapon attacks (with an optional maneuver) against the
// targeted token, two actions per round, pain, crippled arms, stamina past the over-limit rule.
// Nothing here reads or writes a hidden stat, and nothing here rolls or shows Breath: it stays passive and GM-only.
import {
  COMBAT_RULES, STANCE_TYPES, DEFENSES, DAMAGE_TYPES, activeGuard, guardForStance, guardInfo, weaponGuards,
  usesTwoHandGuards, stanceChange, defenseUsed, resolveAttack, damageToZones, combatChatHtml, aimedPenalty,
  painState, weaponManeuvers, maneuverValid, CRIT_TIERS, escapeHtml,
} from "./combat-rules.mjs";
import { maneuverAccess, actionBlock, attackBlock, attackActionCost, riposteBlock, riposteExpired, zoneCollapse,
  VITAL_ZONES } from "./turn-rules.mjs";
import {
  combatantOf, actionState, canAct, spendAction, updateExhaustion, syncMarkers, conditionsOf, setAmbush,
  setIgnoreActionLimit,
} from "./turn.mjs";
import { isShield, locationOf } from "./inventory.mjs";
import { ZONE_IDS, zonesAtZero } from "./character.mjs";
import { armorZoneState, wornWeaponSystem, shieldBroken, wearReport, applyWearToItem, wearChatHtml } from "./durability-rules.mjs";
import { armorCovers } from "./combat-rules.mjs";
import { tokenCenter, isInFrontArc } from "./facing-rules.mjs";

const ID = "breath-and-the-veil";
const L = (key, data) => (data ? game.i18n.format(`BREATH.Fight.${key}`, data) : game.i18n.localize(`BREATH.Fight.${key}`));
const zoneLabel = (z) => game.i18n.localize(`BREATH.Zone.${z}`);
const FX_IDS = ["limb", "disarmed", "lose_maneuver", "unbalanced", "initiative", "shield_stripped", "counter"];
const NOTE_IDS = ["disarmed", "disrupted", "not_valid", "no_valid", "ogre"];

// --- what the actor holds and wears ------------------------------------------------------------------------------
export function weaponInHand(actor) {
  const onBody = actor.items.filter((i) => i.type === "weapon" && locationOf(i) === "body");
  return onBody.find((i) => i.id === actor.system?.combat?.weapon_in_hand) || onBody[0] || null;
}

export function shieldInHand(actor) {
  return actor.items.find((i) => i.type === "gear" && isShield(i) && locationOf(i) === "body") || null;
}

/** A shield at 0 durability is broken and cannot block (it still hangs on the arm). */
export function shieldUsable(actor) {
  const s = shieldInHand(actor);
  return s && !shieldBroken(s.system) ? s : null;
}

export function wornArmorItems(actor) {
  return actor.items.filter((i) => i.type === "armor" && locationOf(i) === "body");
}

export function wornArmor(actor) {
  return actor.items.filter((i) => i.type === "armor" && locationOf(i) === "body")
    .map((i) => ({
      rating: i.system.rating,
      coverage: i.system.coverage,
      coverage_sides: i.system.coverage_sides,
      direction: i.system.direction,
      zoneDurability: armorZoneState(i.system),   // durability v1: per-zone condition (lazy from old data)
    }));
}

/** Pain and crippled limbs from the actor's zones (rules/combat_rules.json pain_penalties, cripple_rules). */
export function painOf(actor) {
  return painState(actor?.system?.resources?.zones || {}, { zoneDamageType: actor?.getFlag?.(ID, "zoneDamageType") || {} });
}

function gripOpts(actor, weapon) {
  return { twoHanded: usesTwoHandGuards(weapon?.system, { shieldEquipped: !!shieldUsable(actor),
    grip: actor.system?.combat?.grip, armCrippled: painOf(actor).armCrippled }) };
}

export function currentGuard(actor) {
  const w = weaponInHand(actor);
  const c = actor.system?.combat || {};
  return activeGuard(w?.system || {}, { guard: c.current_guard, stance: c.stance || "neutral", ...gripOpts(actor, w) });
}

function classKey(actor) {
  return actor?.system?.details?.class_name || "";
}

export function maneuverAccessOf(actor) {
  return maneuverAccess({ className: classKey(actor), actorType: actor?.type || "character",
    race: actor?.system?.details?.race || "" });
}

// --- turn state (stance once, at the start of the actor's own turn) ----------------------------------------------
export function turnState(actor) {
  const combat = game.combat;
  const me = combat?.started ? combatantOf(combat, actor) : null;
  if (!me) return { inCombat: false, isMyTurn: false, attackedThisTurn: false, changedThisTurn: false, key: null };
  const key = `${combat.id}:${combat.round}:${combat.turn}`;
  const isMyTurn = combat.combatant?.id === me.id;
  const f = actor.getFlag(ID, "turn") || {};
  const same = f.key === key;
  return { inCombat: true, isMyTurn, attackedThisTurn: same && !!f.attacked, changedThisTurn: same && !!f.changed, key };
}

async function markTurn(actor, what) {
  const t = turnState(actor);
  if (!t.inCombat) return;
  const f = actor.getFlag(ID, "turn") || {};
  const next = f.key === t.key ? { ...f } : { key: t.key };
  next[what] = true;
  await actor.setFlag(ID, "turn", next);
}

/** Stamina may go below 0 (scripts/character.py consume_stamina: "pushing beyond limits"); the over-limit rule in
 *  turn-rules.mjs decides when that becomes a collapse. */
async function spendStamina(actor, n) {
  if (!n) return;
  const sta = actor.system.resources.stamina;
  await actor.update({ "system.resources.stamina.value": Number(sta.value || 0) - n });
}

function warnBlocked(reason) {
  ui.notifications?.warn(L(`No.${reason}`));
}

/** Change stance (neutral / offensive / defensive) or pick a specific guard of the weapon in hand. */
export async function setStance(actor, { stance = null, guard = null } = {}) {
  if (!actor?.isOwner) return;
  const st = actionState(actor);
  if (st.collapsed) return void warnBlocked("collapsed");
  const w = weaponInHand(actor);
  const opts = gripOpts(actor, w);
  const before = currentGuard(actor);
  const nextId = guard || guardForStance(w?.system || {}, stance, opts);
  const next = guardInfo(w?.system || {}, nextId, opts);
  const check = stanceChange({ ...turnState(actor), from: before.id, to: next.id });
  if (!check.ok) return void ui.notifications?.warn(L(`No.${check.reason}`));
  if (check.reason === "unchanged") return;
  await actor.update({ "system.combat.stance": next.type, "system.combat.current_guard": next.generic ? "" : next.id });
  await spendStamina(actor, check.cost);
  await markTurn(actor, "changed");
  await updateExhaustion(actor);
  if (check.cost) ui.notifications?.info(L("StanceCost", { guard: next.name, cost: check.cost }));
}

/** Put the weapon in hand away (into the worn pack, if there is one) and take another weapon in hand.
 *  In combat this is one of the round's two actions, on your own turn (action_economy "interact": pick up).
 *  Taking a weapon in hand also ends "disarmed". */
export async function drawWeapon(actor, itemId) {
  if (!actor?.isOwner) return;
  const item = actor.items.get(itemId);
  if (!item || item.type !== "weapon") return;
  const t = turnState(actor);
  const block = canAct(actor);
  if (t.inCombat && !t.isMyTurn) return void warnBlocked("not_your_turn");
  if (block) return void warnBlocked(block);
  const current = weaponInHand(actor);
  if (current && current.id !== item.id) {
    const pack = actor.items.get(actor.system?.inventory?.backpack?.itemId || "");
    await current.update(pack
      ? { "system.equipped": false, "system.location": "backpack", "system.container_id": pack.id }
      : { "system.equipped": false, "system.location": "", "system.container_id": "" });
  }
  await item.update({ "system.equipped": true, "system.location": "body", "system.container_id": "" });
  await actor.update({ "system.combat.weapon_in_hand": item.id, "system.combat.current_guard": "" });
  if (actor.getFlag(ID, "disarmed")) await actor.setFlag(ID, "disarmed", false);
  if (t.inCombat) {
    await spendAction(actor);
    await markTurn(actor, "attacked");
    await syncMarkers(actor);
  }
}

/** Durability v1: write the wear entries of these items (each entry once, on the current state). */
export async function applyWear(actor, entries) {
  if (!actor || !Array.isArray(entries) || !entries.length) return;
  for (const item of actor.items) {
    if (!entries.some((e) => e.id === item.id)) continue;
    const { update } = applyWearToItem(item, entries);
    if (update) await item.update(update);
  }
}


// --- front-arc defence -------------------------------------------------------------------------------------------
/** The scene token of an actor: its own token (unlinked), the targeted/explicit token, its combatant token, or its
 *  only token on the viewed scene. Anything ambiguous or missing returns null (the arc rule then does nothing). */
function sceneTokenOf(actor, hint = null) {
  const hinted = hint?.document ?? hint;
  if (hinted && Number.isFinite(Number(hinted.x)) && Number.isFinite(Number(hinted.y)) && hinted.rotation !== undefined) {
    return hinted;
  }
  if (!actor) return null;
  if (actor.isToken && actor.token) return actor.token;
  const combat = game.combat;
  const c = combat ? combatantOf(combat, actor) : null;
  if (c?.token) return c.token;
  const tokens = canvas?.scene?.tokens;
  if (!tokens) return null;
  const mine = [...tokens].filter((t) => t.actorId === actor.id);
  return mine.length === 1 ? mine[0] : null;
}

/** true / false when both tokens are known, otherwise null (fall back to the current defence). */
export function attackerInFrontOf(attacker, defender, { attackerToken = null, defenderToken = null } = {}) {
  try {
    const a = sceneTokenOf(attacker, attackerToken);
    const d = sceneTokenOf(defender, defenderToken);
    if (!a || !d) return null;
    if (a.parent && d.parent && a.parent !== d.parent) return null;
    const grid = canvas?.grid?.size || a.parent?.grid?.size || 100;
    return isInFrontArc(tokenCenter(d, grid), d.rotation, tokenCenter(a, grid));
  } catch (_) {
    return null;
  }
}

// --- the attack --------------------------------------------------------------------------------------------------
function targetActor() {
  const t = [...(game.user?.targets || [])][0];
  return t?.actor ? { token: t, actor: t.actor } : null;
}

/** Maneuvers the actor may pick with this weapon now: {name, valid (for the current guard and last defence)}. */
export function maneuverChoices(actor, weapon) {
  if (!weapon || maneuverAccessOf(actor) !== "full") return [];
  const opts = gripOpts(actor, weapon);
  const guard = currentGuard(actor);
  const trigger = actor.getFlag?.(ID, "lastDefense") ? `after_${actor.getFlag(ID, "lastDefense")}` : "always";
  return weaponManeuvers(weapon.system, opts).map((m) => {
    const aimed = [].concat(m.effects?.aimed_zone || []);
    return { name: m.name, aimedZones: aimed,
      valid: maneuverValid(m, weapon.system, guard.id, { ...opts, trigger, aimedZone: aimed[0] || null }),
      guards: [].concat(m.stance_required || []), triggers: [].concat(m.trigger || []), notes: m.effects?.notes || "" };
  });
}

async function askAttack(actor, weapon, { riposte = false } = {}) {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const zones = [`<option value="">${L("NotAimed")}</option>`]
    .concat(ZONE_IDS.map((z) => `<option value="${z}">${zoneLabel(z)} (\u2212${aimedPenalty(z)})</option>`)).join("");
  const types = (weapon.system.damage_types?.length ? weapon.system.damage_types : [weapon.system.damage_type])
    .filter((t) => DAMAGE_TYPES.includes(t));
  const typeOpts = [`<option value="">${L("BestType")}</option>`]
    .concat(types.map((t) => `<option value="${t}">${L(t)}</option>`)).join("");
  const mans = maneuverChoices(actor, weapon).filter((m) => m.valid);
  const manOpts = [`<option value="">${L("NoManeuver")}</option>`]
    .concat(mans.length ? [`<option value="auto">${L("BestManeuver")}</option>`] : [])
    .concat(mans.map((m) => `<option value="${esc(m.name)}">${esc(m.name)}${m.aimedZones.length ? ` (${L("NeedsAim")})` : ""}</option>`)).join("");
  const content = `<div class="breath-roll-dialog">
    ${maneuverAccessOf(actor) === "full" ? `<label>${L("Maneuver")} <select name="maneuver">${manOpts}</select></label>` : ""}
    <label>${L("Aim")} <select name="zone">${zones}</select></label>
    <label>${L("HitSide")} <select name="hitSide"><option value="front">${L("Front")}</option><option value="back">${L("Back")}</option></select></label>
    <label>${L("DamageType")} <select name="dtype">${typeOpts}</select></label>
    <label>${L("Modifier")} <input type="number" name="modifier" value="0" step="1"/></label>
  </div>`;
  return foundry.applications.api.DialogV2.prompt({
    window: { title: L(riposte ? "RiposteTitle" : "AttackTitle", { weapon: weapon.name }) },
    content,
    ok: { label: L("Attack"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
    rejectClose: false,
  });
}

/** Apply a resolved attack to the defender: zone damage, the defence stamina (may go below 0), the maneuver
 *  conditions, disarm, the defence used (for "after parry / block / dodge" maneuvers), the over-limit check. */
export async function applyHit(defender, { zones = {}, defenderStamina = 0, defenderConditions = null,
  defenderDisarmed = false, defense = "", damageType = null, wear = null } = {}) {
  const patch = {};
  for (const [z, d] of Object.entries(zones || {})) {
    const cur = Number(defender.system.resources.zones?.[z]?.value || 0);
    patch[`system.resources.zones.${z}.value`] = Math.max(0, cur - d);
  }
  if (defenderStamina) {
    const sta = Number(defender.system.resources.stamina?.value || 0);
    patch["system.resources.stamina.value"] = sta - defenderStamina;
  }
  if (Object.keys(patch).length) await defender.update(patch);
  if (damageType && Object.keys(zones || {}).length) {
    const last = { ...(defender.getFlag(ID, "zoneDamageType") || {}) };
    for (const z of Object.keys(zones)) last[z] = damageType;
    await defender.setFlag(ID, "zoneDamageType", last);
  }
  if (Array.isArray(defenderConditions)) await defender.setFlag(ID, "conditions", defenderConditions);
  if (defenderDisarmed) await defender.setFlag(ID, "disarmed", true);
  if (defense) await defender.setFlag(ID, "lastDefense", defense);
  await applyWear(defender, wear?.defender);
  await updateExhaustion(defender);
  await syncMarkers(defender);
}

function chatLabels() {
  return { attack: L("Attack"), parry: L("parry"), block: L("block"), dodge: L("dodge"), hit: L("Hit"),
    miss: L("Miss"), damage: L("Damage"), armor: L("Armor"), ap: L("AP"), aimed: L("Aim"),
    hitSide: L("HitSide"), front: L("Front"), back: L("Back"),
    slashing: L("slashing"), piercing: L("piercing"), blunt: L("blunt"), maneuver: L("Maneuver"), pain: L("Pain"),
    armHurt: L("ArmHurt"), legHurt: L("LegHurt"), unbalanced: L("Unbalanced"), counter: L("Counter"),
    parryCrippled: L("ParryCrippled"), none: L("NoDefense"), rearDefense: L("RearDefense"),
    crit: L("Crit"), fumbleOpen: L("FumbleOpen"), fumble: L("Fumble"), fumbledBy: L("FumbledBy"),
    riposteFor: L("RiposteFor"), riposte: L("Riposte"), ripostePen: L("RipostePen"),
    wear: L("Wear"), wearMark: L("WearMark"), wearBroken: L("WearBroken"), wearDestroyed: L("WearDestroyed"),
    critTier: Object.fromEntries(CRIT_TIERS.map((k) => [k, L(`CritTier.${k}`)])),
    fx: Object.fromEntries(FX_IDS.map((k) => [k, L(`Fx.${k}`)])),
    note: Object.fromEntries(NOTE_IDS.map((k) => [k, L(`Note.${k}`)])) };
}

const attacking = new WeakSet();   // an attack dialog is open for this actor: a double click cannot open a second

export async function attackWith(actor, weapon, { riposte = null } = {}) {
  if (!actor?.isOwner || weapon?.type !== "weapon") return null;
  if (weaponInHand(actor)?.id !== weapon.id) return void ui.notifications?.warn(L("No.not_in_hand"));
  const t = turnState(actor);
  const block = riposte ? riposte.block() : attackBlock(actionState(actor), t);
  if (block) return void warnBlocked(block);
  const tgt = riposte ? riposte.target : targetActor();
  if (!tgt) return void ui.notifications?.warn(L("No.no_target"));
  if (tgt.actor === actor) return void ui.notifications?.warn(L("No.self"));
  if (actionState(tgt.actor).collapsed) return void ui.notifications?.warn(L("No.target_collapsed"));
  if (attacking.has(actor)) return null;
  attacking.add(actor);
  let form;
  try { form = await askAttack(actor, weapon, { riposte: !!riposte }); } finally { attacking.delete(actor); }
  if (!form) return null;
  const after = riposte ? riposte.block() : canAct(actor);   // checked again: the round may have run out meanwhile
  if (after) return void warnBlocked(after);
  if (actionState(tgt.actor).collapsed) return void ui.notifications?.warn(L("No.target_collapsed"));
  if (riposte) await riposte.claim();

  const foe = tgt.actor;
  const foeWeapon = weaponInHand(foe);
  const foeShield = shieldUsable(foe);
  const foeShieldItem = shieldInHand(foe);
  const aGuard = currentGuard(actor);
  const dGuard = currentGuard(foe);
  const aPain = painOf(actor);
  const dPain = painOf(foe);
  const lastDefense = actor.getFlag(ID, "lastDefense") || "";
  const access = maneuverAccessOf(actor) === "full";
  const rA = await new Roll(`1d${COMBAT_RULES.die}`).evaluate();
  const rD = await new Roll(`1d${COMBAT_RULES.die}`).evaluate();
  const rX = await new Roll(`1d${COMBAT_RULES.die}`).evaluate();   // only read by a maneuver with a disarm chance
  const res = resolveAttack(
    { weaponSkill: actor.system.attributes.weapon_skill?.value, dexterity: actor.system.attributes.dexterity?.value,
      weapon: wornWeaponSystem(weapon.system), guard: aGuard, twoHanded: gripOpts(actor, weapon).twoHanded,
      maneuver: access && form.maneuver ? form.maneuver : null, noCommonManeuvers: !access, conditions: conditionsOf(actor),
      disarmed: !!actor.getFlag(ID, "disarmed"), pain: aPain.pain },
    { dexterity: foe.system.attributes.dexterity?.value, guard: dGuard, defense: foe.system.combat?.defense,
      shieldEquipped: !!foeShield, blockMultiplier: foeShield?.system?.rules?.block_multiplier,
      hasWeapon: !!foeWeapon, armor: wornArmor(foe), conditions: conditionsOf(foe),
      disarmed: !!foe.getFlag(ID, "disarmed"), pain: dPain.pain, armCrippled: dPain.armCrippled,
      collapsed: actionState(foe).collapsed },
    { attack: rA.total, defense: rD.total, disarm: rX.total },
    { aimedZone: form.zone || null, damageType: form.dtype || null, modifier: form.modifier,
      hitSide: form.hitSide || "front", riposte: !!riposte,
      trigger: lastDefense ? `after_${lastDefense}` : "always",
      attackerInFront: attackerInFrontOf(actor, foe, { defenderToken: tgt.token }) },
  );
  res.zones = res.hit ? damageToZones(foe.system.resources.zones, res.damage, res.zone || res.aimedZone) : {};

  // durability v1: computed once, here, from the state before the exchange; applied below / by the GM button
  const attackerArmed = !actor.getFlag(ID, "disarmed");
  res.wear = wearReport(res, {
    attackerWeapon: attackerArmed ? weapon : null,
    defenderWeapon: foeWeapon && !foe.getFlag(ID, "disarmed") ? foeWeapon : null,
    defenderShield: foeShieldItem,
    defenderArmor: wornArmorItems(foe),
  }, { covers: armorCovers });

  const canApply = foe.isOwner;
  const foeName = tgt.token.name || foe.name;

  // the attacker: stamina, conditions (a used-up "lose next maneuver", a gained counter), the action, the trigger
  await spendStamina(actor, res.attackerStamina);
  await actor.setFlag(ID, "conditions", res.attackerConditions);
  if (lastDefense) await actor.setFlag(ID, "lastDefense", "");
  if (attackActionCost({ riposte: !!riposte }) > 0) {
    await spendAction(actor);
    await markTurn(actor, "attacked");
  }
  await updateExhaustion(actor, { acted: true });
  await syncMarkers(actor);

  const data = { target: foe.uuid, hit: res.hit, damage: res.damage, zones: res.zones, damageType: res.damageType,
    defenderStamina: res.defenderStamina, defenderConditions: res.defenderConditions,
    defenderDisarmed: res.defenderDisarmed, defense: res.defense, maneuver: res.maneuver, applied: !!canApply,
    crit: res.crit, riposte: res.riposte, wear: res.wear, attacker: actor.uuid, attackerWearApplied: false };
  if (canApply) await applyHit(foe, data);
  // the attacker's own weapon wears as soon as the attack connects (the attacker's owner writes it)
  if (res.wear.attacker.length && actor.isOwner) {
    await applyWear(actor, res.wear.attacker);
    data.attackerWearApplied = true;
  }

  // the opening is judged on how both fighters stand after this exchange
  let offer = null;
  if (res.riposteFor) {
    const foeAfter = canApply ? actionState(foe) : stateAfter(foe, res.zones);
    const me = { actor, name: actor.name, state: actionState(actor), disarmed: !!actor.getFlag(ID, "disarmed") };
    const them = { actor: foe, name: foeName, state: foeAfter, disarmed: !!foe.getFlag(ID, "disarmed") || res.defenderDisarmed };
    const [by, at] = res.riposteFor === "defender" ? [them, me] : [me, them];
    if (riposteBlock({ riposter: by.state, target: at.state, hasWeapon: !!weaponInHand(by.actor), disarmed: by.disarmed })) {
      res.riposteFor = "";
    } else {
      offer = { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        by: by.actor.uuid, target: at.actor.uuid, targetName: at.name, key: combatKey() };
    }
  }

  let content = combatChatHtml(res, { attacker: actor.name, defender: foeName, weapon: weapon.name,
    attackerGuard: aGuard.name, defenderGuard: dGuard.name, zoneLabels: Object.fromEntries(ZONE_IDS.map((z) => [z, zoneLabel(z)])) },
  chatLabels());
  if (!canApply) content += `<button type="button" class="breath-apply" data-breath-apply>${L("ApplyGM")}</button>`;
  if (offer) {
    const who = res.riposteFor === "defender" ? foeName : actor.name;
    content += `<button type="button" class="riposte-button" data-riposte>${escapeHtml(L("RiposteButton", { name: who }))}</button>`;
  }
  const message = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: L(riposte ? "RiposteFlavor" : "Flavor", { weapon: weapon.name }),
    content,
    rolls: res.disarmRoll ? [rA, rD, rX] : [rA, rD],
    flags: { [ID]: offer ? { attack: data, riposte: offer } : { attack: data } },
  });
  await whisperWearToGMs(res.wear, actor);
  return message;
}

/** Full wear numbers, whispered to GMs only. The public card stays number-free. */
async function whisperWearToGMs(wear, actor) {
  if (!wear || typeof ChatMessage === "undefined" || typeof game === "undefined") return;
  const detail = wearChatHtml(wear, chatLabels(), { zoneLabel, escape: escapeHtml });
  if (!detail) return;
  const gms = (game.users?.filter?.((u) => u.isGM) || []).map((u) => u.id);
  if (!gms.length) return;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: '<div class="breath-combat wear-gm">' + detail + '</div>',
    whisper: gms,
  });
}

// --- the free riposte ----------------------------------------------------------------------------------------------
function combatKey() {
  const c = game.combat;
  return c?.started ? `${c.id}:${c.round}:${c.turn}` : null;
}

/** The defender's state once damage the GM still has to apply has landed. */
function stateAfter(actor, zones) {
  const st = actionState(actor);
  const next = {};
  for (const [z, v] of Object.entries(actor.system.resources.zones || {})) {
    next[z] = { value: Math.max(0, Number(v?.value || 0) - (zones[z] || 0)) };
  }
  const zero = zonesAtZero(next);
  return { ...st, collapsed: st.collapsed || zoneCollapse(zero, zero.filter((z) => VITAL_ZONES.includes(z))) };
}

// kept on the riposter, whom the clicking user owns; the chat card may belong to someone else
const usedRipostes = (actor) => {
  const u = actor?.getFlag?.(ID, "ripostesUsed");
  return Array.isArray(u) ? u : [];
};
const claiming = new Set();

/** The "Riposte!" button: one free attack by the opponent of the fumbler, through the normal attack dialog. */
export async function takeRiposte(message) {
  const offer = message?.getFlag?.(ID, "riposte");
  if (!offer) return null;
  const actor = await fromUuid(offer.by);
  if (!actor?.isOwner) return null;
  const foe = await fromUuid(offer.target);
  if (!foe) return void warnBlocked("riposte_expired");
  const weapon = weaponInHand(actor);
  const block = () => riposteBlock({
    riposter: actionState(actor), target: actionState(foe),
    hasWeapon: !!weapon && weaponInHand(actor)?.id === weapon.id, disarmed: !!actor.getFlag(ID, "disarmed"),
    used: claiming.has(offer.id) || usedRipostes(actor).includes(offer.id),
    expired: riposteExpired(offer.key, combatKey()),
    applied: !!message.getFlag(ID, "attack")?.applied,
  });
  const refused = block();
  if (refused) return void warnBlocked(refused);
  const claim = async () => {
    claiming.add(offer.id);
    await actor.setFlag(ID, "ripostesUsed", [...usedRipostes(actor), offer.id].slice(-50));
  };
  return attackWith(actor, weapon, { riposte: { block, claim, target: { actor: foe, token: { name: offer.targetName } } } });
}

async function bindRiposte(message, root) {
  const btn = root?.querySelector?.("[data-riposte]");
  if (!btn) return;
  const offer = message.getFlag(ID, "riposte");
  let actor = null;
  try { actor = offer ? await fromUuid(offer.by) : null; } catch (_) { actor = null; }
  if (!offer || !actor?.isOwner || usedRipostes(actor).includes(offer.id)) return void btn.remove();
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try { await takeRiposte(message); } finally { btn.disabled = false; }
    if (usedRipostes(actor).includes(offer.id)) btn.remove();
  });
}

/** GM button on a chat card when the attacker could not update the defender (e.g. a player hitting a GM bandit). */
export function registerCombatChat() {
  if (typeof globalThis.Hooks === "undefined") return;
  const bind = (message, html) => {
    const root = html instanceof HTMLElement ? html : html?.[0];
    bindRiposte(message, root);
    const btn = root?.querySelector?.("[data-breath-apply]");
    if (!btn) return;
    const data = message.getFlag(ID, "attack");
    if (!game.user.isGM || !data || data.applied) return void btn.remove();
    btn.addEventListener("click", async () => {
      const foe = await fromUuid(data.target);
      if (!foe) return;
      const fresh = message.getFlag(ID, "attack") || data;
      if (fresh.applied) return void btn.remove();          // never apply the same hit (or its wear) twice
      await applyHit(foe, fresh);
      let attackerWearApplied = !!fresh.attackerWearApplied;
      if (!attackerWearApplied && fresh.wear?.attacker?.length && fresh.attacker) {
        try {
          const att = await fromUuid(fresh.attacker);
          if (att) { await applyWear(att, fresh.wear.attacker); attackerWearApplied = true; }
        } catch (_) { /* attacker gone */ }
      }
      await message.setFlag(ID, "attack", { ...fresh, applied: true, attackerWearApplied });
    });
  };
  Hooks.on("renderChatMessageHTML", bind);
}

export { setAmbush, setIgnoreActionLimit };

// --- for the sheet ---------------------------------------------------------------------------------------------
export function combatContext(actor) {
  const w = weaponInHand(actor);
  const shield = shieldInHand(actor);
  const g = currentGuard(actor);
  const opts = gripOpts(actor, w);
  const { guards, order } = weaponGuards(w?.system || {}, opts);
  const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
  const turn = turnState(actor);
  const acts = actionState(actor);
  const pain = painOf(actor);
  const conds = conditionsOf(actor);
  const access = maneuverAccessOf(actor);
  const condText = conds.map((c) => {
    const key = { limb_disabled: "limb", lose_next_maneuver: "lose_maneuver", unbalanced: "unbalanced",
      initiative: "initiative", shield_stripped: "shield_stripped", counter_defense: "counter" }[c.type];
    return key ? L(`Fx.${key}`).replace("{zone}", c.zone ? zoneLabel(c.zone) : "").replace("{value}", String(Math.abs(c.value ?? 0))) : c.type;
  });
  if (actor.getFlag?.(ID, "disarmed")) condText.push(L("Fx.disarmed"));
  return {
    weapon: w ? { id: w.id, name: w.name } : null,
    guard: { ...g, label: g.generic ? L(`Stance.${g.type}`) : g.name, atk: sign(g.attack), def: sign(g.defense) },
    stances: STANCE_TYPES.map((s) => ({ id: s, label: L(`Stance.${s}`), active: g.type === s })),
    guardOptions: order.map((id) => ({ id, label: `${guards[id].name} (${L(`Stance.${guards[id].type}`)}: `
      + `${sign(guards[id].attack)} / ${sign(guards[id].defense)})`, selected: id === g.id })),
    shield: shield ? { name: shield.name, broken: shieldBroken(shield.system), mult: shield.system?.rules?.block_multiplier || COMBAT_RULES.default_block_multiplier } : null,
    defenseLabel: L(defenseUsed(actor.system?.combat?.defense, { shieldEquipped: !!shield && !shieldBroken(shield.system), hasWeapon: !!w })),
    defenseChoices: Object.fromEntries(DEFENSES.map((d) => [d, `BREATH.Fight.${d}`])),
    weapons: actor.items.filter((i) => i.type === "weapon").map((i) => ({
      id: i.id, name: i.name, img: i.img, inHand: w?.id === i.id, damage: i.system.base_damage,
      types: (i.system.damage_types?.length ? i.system.damage_types : [i.system.damage_type]).map((t) => L(t)).join(" / "),
      ap: !!i.system.armor_piercing, stamina: i.system.stamina_cost,
    })),
    turnNote: turn.inCombat ? (turn.isMyTurn ? (turn.attackedThisTurn || turn.changedThisTurn ? L("TurnLocked") : L("TurnOpen")) : L("TurnWait")) : "",
    actions: { inCombat: acts.inCombat, left: acts.left, max: acts.max,
      pips: Array.from({ length: acts.max }, (_, i) => ({ on: i < acts.left })) },
    exhaustion: acts.collapsed ? L("Exhaustion.collapsed") : (acts.exhaustion === "critical" ? L("Exhaustion.critical") : ""),
    collapsed: acts.collapsed,
    collapseNotice: acts.collapsedBy ? L(`Collapse.${acts.collapsedBy}`) : "",
    actionBlocked: actionBlock(acts),
    canAttack: !actionBlock(acts),
    limitOff: !!acts.ignoreActionLimit,
    surprised: acts.surprised,
    staminaLimit: acts.staminaLimit,
    pain: pain.pain, armCrippled: pain.armCrippled, legCrippled: pain.legCrippled,
    conditions: condText,
    maneuverAccess: access,
    fullManeuvers: access === "full",
    maneuvers: access === "full" ? maneuverChoices(actor, w).map((m) => ({ ...m,
      when: [m.guards.map((id) => guards[id]?.name || id).join(" / "), m.triggers.filter((x) => x !== "always")
        .map((x) => L(`Trigger.${x}`)).join(" / ")].filter(Boolean).join(" \u00b7 ") })) : [],
    isGM: !!game.user?.isGM,
    ambush: !!game.combat?.getFlag?.(ID, "ambush"),
  };
}
