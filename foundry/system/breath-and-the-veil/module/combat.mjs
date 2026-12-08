// Breath and the Veil - melee combat in Foundry (no backend). Rules live in combat-rules.mjs.
// Stance at the start of the turn, Parry / Block / Dodge, weapon attacks against the targeted token.
// Nothing here reads or writes a hidden stat, and nothing here rolls or shows Breath: it stays passive and GM-only.
import {
  COMBAT_RULES, STANCE_TYPES, DEFENSES, DAMAGE_TYPES, activeGuard, guardForStance, guardInfo, weaponGuards,
  usesTwoHandGuards, stanceChange, defenseUsed, resolveAttack, damageToZones, combatChatHtml, aimedPenalty,
} from "./combat-rules.mjs";
import { isShield, locationOf } from "./inventory.mjs";
import { ZONE_IDS } from "./character.mjs";

const ID = "breath-and-the-veil";
const L = (key, data) => (data ? game.i18n.format(`BREATH.Fight.${key}`, data) : game.i18n.localize(`BREATH.Fight.${key}`));
const zoneLabel = (z) => game.i18n.localize(`BREATH.Zone.${z}`);

// --- what the actor holds and wears ------------------------------------------------------------------------------
export function weaponInHand(actor) {
  const onBody = actor.items.filter((i) => i.type === "weapon" && locationOf(i) === "body");
  return onBody.find((i) => i.id === actor.system?.combat?.weapon_in_hand) || onBody[0] || null;
}

export function shieldInHand(actor) {
  return actor.items.find((i) => i.type === "gear" && isShield(i) && locationOf(i) === "body") || null;
}

export function wornArmor(actor) {
  return actor.items.filter((i) => i.type === "armor" && locationOf(i) === "body")
    .map((i) => ({ rating: i.system.rating, coverage: i.system.coverage }));
}

function gripOpts(actor, weapon) {
  return { twoHanded: usesTwoHandGuards(weapon?.system, { shieldEquipped: !!shieldInHand(actor),
    grip: actor.system?.combat?.grip }) };
}

export function currentGuard(actor) {
  const w = weaponInHand(actor);
  const c = actor.system?.combat || {};
  return activeGuard(w?.system || {}, { guard: c.current_guard, stance: c.stance || "neutral", ...gripOpts(actor, w) });
}

// --- turn state (stance once, at the start of the actor's own turn) ----------------------------------------------
function combatantOf(combat, actor) {
  if (!combat) return null;
  return combat.combatants.find((c) => (actor.isToken ? c.tokenId === actor.token?.id : c.actorId === actor.id)) || null;
}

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

async function spendStamina(actor, n) {
  if (!n) return;
  const sta = actor.system.resources.stamina;
  await actor.update({ "system.resources.stamina.value": Math.max(0, Number(sta.value || 0) - n) });
}

/** Change stance (neutral / offensive / defensive) or pick a specific guard of the weapon in hand. */
export async function setStance(actor, { stance = null, guard = null } = {}) {
  if (!actor?.isOwner) return;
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
  if (check.cost) ui.notifications?.info(L("StanceCost", { guard: next.name, cost: check.cost }));
}

/** Put the weapon in hand away (into the worn pack, if there is one) and take another weapon in hand. */
export async function drawWeapon(actor, itemId) {
  if (!actor?.isOwner) return;
  const item = actor.items.get(itemId);
  if (!item || item.type !== "weapon") return;
  const current = weaponInHand(actor);
  if (current && current.id !== item.id) {
    const pack = actor.items.get(actor.system?.inventory?.backpack?.itemId || "");
    await current.update(pack
      ? { "system.equipped": false, "system.location": "backpack", "system.container_id": pack.id }
      : { "system.equipped": false, "system.location": "", "system.container_id": "" });
  }
  await item.update({ "system.equipped": true, "system.location": "body", "system.container_id": "" });
  await actor.update({ "system.combat.weapon_in_hand": item.id, "system.combat.current_guard": "" });
}

// --- the attack --------------------------------------------------------------------------------------------------
function targetActor() {
  const t = [...(game.user?.targets || [])][0];
  return t?.actor ? { token: t, actor: t.actor } : null;
}

async function askAttack(weapon) {
  const zones = [`<option value="">${L("NotAimed")}</option>`]
    .concat(ZONE_IDS.map((z) => `<option value="${z}">${zoneLabel(z)} (\u2212${aimedPenalty(z)})</option>`)).join("");
  const types = (weapon.system.damage_types?.length ? weapon.system.damage_types : [weapon.system.damage_type])
    .filter((t) => DAMAGE_TYPES.includes(t));
  const typeOpts = [`<option value="">${L("BestType")}</option>`]
    .concat(types.map((t) => `<option value="${t}">${L(t)}</option>`)).join("");
  const content = `<div class="breath-roll-dialog">
    <label>${L("Aim")} <select name="zone">${zones}</select></label>
    <label>${L("DamageType")} <select name="dtype">${typeOpts}</select></label>
    <label>${L("Modifier")} <input type="number" name="modifier" value="0" step="1"/></label>
  </div>`;
  return foundry.applications.api.DialogV2.prompt({
    window: { title: L("AttackTitle", { weapon: weapon.name }) },
    content,
    ok: { label: L("Attack"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
    rejectClose: false,
  });
}

/** Apply a resolved hit to the defender: zone damage and the defence stamina. */
export async function applyHit(defender, { zones = {}, defenderStamina = 0 } = {}) {
  const patch = {};
  for (const [z, d] of Object.entries(zones)) {
    const cur = Number(defender.system.resources.zones?.[z]?.value || 0);
    patch[`system.resources.zones.${z}.value`] = Math.max(0, cur - d);
  }
  if (defenderStamina) {
    const sta = Number(defender.system.resources.stamina?.value || 0);
    patch["system.resources.stamina.value"] = Math.max(0, sta - defenderStamina);
  }
  if (Object.keys(patch).length) await defender.update(patch);
}

export async function attackWith(actor, weapon) {
  if (!actor?.isOwner || weapon?.type !== "weapon") return null;
  if (weaponInHand(actor)?.id !== weapon.id) return void ui.notifications?.warn(L("No.not_in_hand"));
  const t = turnState(actor);
  if (t.inCombat && !t.isMyTurn) return void ui.notifications?.warn(L("No.not_your_turn"));
  const tgt = targetActor();
  if (!tgt) return void ui.notifications?.warn(L("No.no_target"));
  if (tgt.actor === actor) return void ui.notifications?.warn(L("No.self"));
  const form = await askAttack(weapon);
  if (!form) return null;

  const foe = tgt.actor;
  const foeWeapon = weaponInHand(foe);
  const foeShield = shieldInHand(foe);
  const aGuard = currentGuard(actor);
  const dGuard = currentGuard(foe);
  const rA = await new Roll(`1d${COMBAT_RULES.die}`).evaluate();
  const rD = await new Roll(`1d${COMBAT_RULES.die}`).evaluate();
  const res = resolveAttack(
    { weaponSkill: actor.system.attributes.weapon_skill?.value, dexterity: actor.system.attributes.dexterity?.value,
      weapon: weapon.system, guard: aGuard },
    { dexterity: foe.system.attributes.dexterity?.value, guard: dGuard, defense: foe.system.combat?.defense,
      shieldEquipped: !!foeShield, blockMultiplier: foeShield?.system?.rules?.block_multiplier,
      hasWeapon: !!foeWeapon, armor: wornArmor(foe) },
    { attack: rA.total, defense: rD.total },
    { aimedZone: form.zone || null, damageType: form.dtype || null, modifier: form.modifier },
  );
  res.zones = res.hit ? damageToZones(foe.system.resources.zones, res.damage, res.aimedZone) : {};

  const labels = { attack: L("Attack"), parry: L("parry"), block: L("block"), dodge: L("dodge"), hit: L("Hit"),
    miss: L("Miss"), damage: L("Damage"), armor: L("Armor"), ap: L("AP"), aimed: L("Aim"),
    slashing: L("slashing"), piercing: L("piercing"), blunt: L("blunt") };
  const canApply = foe.isOwner;
  const pending = res.hit || res.defenderStamina;
  let content = combatChatHtml(res, { attacker: actor.name, defender: tgt.token.name || foe.name, weapon: weapon.name,
    attackerGuard: aGuard.name, defenderGuard: dGuard.name, zoneLabels: Object.fromEntries(ZONE_IDS.map((z) => [z, zoneLabel(z)])) }, labels);
  if (pending && !canApply) content += `<button type="button" class="breath-apply" data-breath-apply>${L("ApplyGM")}</button>`;

  await spendStamina(actor, res.attackerStamina);
  await markTurn(actor, "attacked");
  if (pending && canApply) await applyHit(foe, res);
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: L("Flavor", { weapon: weapon.name }),
    content,
    rolls: [rA, rD],
    flags: { [ID]: { attack: { target: foe.uuid, hit: res.hit, damage: res.damage, zones: res.zones,
      defenderStamina: res.defenderStamina, applied: !!(pending && canApply) } } },
  });
}

/** GM button on a chat card when the attacker could not update the defender (e.g. a player hitting a GM bandit). */
export function registerCombatChat() {
  if (typeof globalThis.Hooks === "undefined") return;
  const bind = (message, html) => {
    const root = html instanceof HTMLElement ? html : html?.[0];
    const btn = root?.querySelector?.("[data-breath-apply]");
    if (!btn) return;
    const data = message.getFlag(ID, "attack");
    if (!game.user.isGM || !data || data.applied) return void btn.remove();
    btn.addEventListener("click", async () => {
      const foe = await fromUuid(data.target);
      if (!foe) return;
      await applyHit(foe, data);
      await message.setFlag(ID, "attack", { ...data, applied: true });
    });
  };
  Hooks.on("renderChatMessageHTML", bind);
}

// --- for the sheet ---------------------------------------------------------------------------------------------
export function combatContext(actor) {
  const w = weaponInHand(actor);
  const shield = shieldInHand(actor);
  const g = currentGuard(actor);
  const opts = gripOpts(actor, w);
  const { guards, order } = weaponGuards(w?.system || {}, opts);
  const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
  const turn = turnState(actor);
  return {
    weapon: w ? { id: w.id, name: w.name } : null,
    guard: { ...g, label: g.generic ? L(`Stance.${g.type}`) : g.name, atk: sign(g.attack), def: sign(g.defense) },
    stances: STANCE_TYPES.map((s) => ({ id: s, label: L(`Stance.${s}`), active: g.type === s })),
    guardOptions: order.map((id) => ({ id, label: `${guards[id].name} (${L(`Stance.${guards[id].type}`)}: `
      + `${sign(guards[id].attack)} / ${sign(guards[id].defense)})`, selected: id === g.id })),
    shield: shield ? { name: shield.name, mult: shield.system?.rules?.block_multiplier || COMBAT_RULES.default_block_multiplier } : null,
    defenseLabel: L(defenseUsed(actor.system?.combat?.defense, { shieldEquipped: !!shield, hasWeapon: !!w })),
    defenseChoices: Object.fromEntries(DEFENSES.map((d) => [d, `BREATH.Fight.${d}`])),
    weapons: actor.items.filter((i) => i.type === "weapon").map((i) => ({
      id: i.id, name: i.name, img: i.img, inHand: w?.id === i.id, damage: i.system.base_damage,
      types: (i.system.damage_types?.length ? i.system.damage_types : [i.system.damage_type]).map((t) => L(t)).join(" / "),
      ap: !!i.system.armor_piercing, stamina: i.system.stamina_cost,
    })),
    turnNote: turn.inCombat ? (turn.isMyTurn ? (turn.attackedThisTurn || turn.changedThisTurn ? L("TurnLocked") : L("TurnOpen")) : L("TurnWait")) : "",
  };
}
