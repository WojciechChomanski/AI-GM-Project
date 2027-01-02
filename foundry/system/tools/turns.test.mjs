// node --test tools/   the round (owner t17u): two actions, initiative every round, ambush, stamina over the limit,
// pain and crippled limbs, maneuvers for martial classes. Pure rules plus combat.mjs / turn.mjs on a mocked Foundry.
// Needs `npm run build` first (reads build/packs-src).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  TURN_RULES, FULL_MANEUVER_CLASSES, maneuverAccess, isOgre, staminaLimit, exhaustionNow, nextExhaustion, actionsLeft,
  attackBlock, attackActionCost, riposteBlock, riposteExpired,
  actionBlock, isSurprised, initiativeBonus, initiativeFormula, markersFor,
} from "../breath-and-the-veil/module/turn-rules.mjs";
import {
  PAIN_RULES, painState, guardInfo, resolveAttack, usesTwoHandGuards, validManeuvers, chooseManeuver, roundHalfEven,
  effectiveArmor, combatChatHtml,
} from "../breath-and-the-veil/module/combat-rules.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, "..", "..", "..");
const rules = (f) => JSON.parse(fs.readFileSync(path.join(repo, "rules", f), "utf8").replace(/^\uFEFF/, ""));
const src = path.join(here, "..", "build", "packs-src");
const docs = (pack) => fs.readdirSync(path.join(src, pack)).map((f) => JSON.parse(fs.readFileSync(path.join(src, pack, f), "utf8"))).filter((d) => !String(d._key || "").startsWith("!folders!"));
const weapons = Object.fromEntries(docs("weapons").map((d) => [d.system.source_id, d.system]));
const armors = Object.fromEntries(docs("armor").map((d) => [d.system.source_id, d.system]));
const actors = Object.fromEntries(docs("actors").map((d) => [d.name, d]));
const HIDDEN = /^(faith|virtue|piety|holy_?fury\w*|corruption\w*|stress\w*|reputation\w*|suspicion\w*|stain\w*|rule_ward|rule_of_life)$/i;
const HIDDEN_WORDS = /virtue|piety|faith|corruption|stress|reputation|suspicion|stain|rule_ward|holy_fury|smite|consecrat/i;
const plate = [armors["Heavy_Medium.standard"]];
const padded = [armors["Light_Light.standard"]];
const zonesFull = () => Object.fromEntries(Object.entries(actors["Bandit Cutthroat"].system.resources.zones)
  .map(([z, v]) => [z, { ...v }]));

function hiddenKeys(node, where = "", out = []) {
  if (Array.isArray(node)) node.forEach((v, i) => hiddenKeys(v, `${where}[${i}]`, out));
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (HIDDEN.test(k)) out.push(`${where}.${k}`);
      hiddenKeys(v, `${where}.${k}`, out);
    }
  }
  return out;
}

// ---- pure rules --------------------------------------------------------------------------------------------------
test("two actions per round; critical exhaustion leaves one; collapse, 3 zones at 0 and surprise leave none", () => {
  assert.equal(TURN_RULES.actions_per_round, 2);
  assert.equal(actionsLeft({ used: 0 }), 2);
  assert.equal(actionsLeft({ used: 1 }), 1);
  assert.equal(actionsLeft({ used: 2 }), 0);
  assert.equal(actionsLeft({ used: 0, exhaustion: "critical" }), 1);
  assert.equal(actionsLeft({ used: 1, exhaustion: "critical" }), 1);
  assert.equal(actionsLeft({ used: 0, exhaustion: "collapsed" }), 0);
  assert.equal(actionsLeft({ used: 0, zonesAtZero: 3 }), 0);
  assert.equal(actionsLeft({ used: 0, zonesAtZero: 2 }), 2);
  assert.equal(actionsLeft({ used: 0, surprised: true }), 0);
  assert.equal(actionBlock({ inCombat: true, left: 0 }), "no_actions");
  assert.equal(actionBlock({ inCombat: true, left: 1, collapsed: true }), "collapsed");
  assert.equal(actionBlock({ inCombat: false, left: 2 }), "");
});

test("stamina: 0 is not a collapse; -30% of max is critical (one final action), the next action collapses", () => {
  assert.equal(TURN_RULES.stamina_collapse_fraction, 0.3);       // scripts/character.py check_stamina_state
  assert.equal(staminaLimit(110), -33);
  assert.equal(staminaLimit(100), -30);
  assert.equal(nextExhaustion("", { value: 0, max: 110, acted: true }), "");
  assert.equal(nextExhaustion("", { value: -32, max: 110, acted: true }), "");
  assert.equal(nextExhaustion("", { value: -33, max: 110, acted: true }), "critical");
  assert.equal(nextExhaustion("critical", { value: -35, max: 110 }), "critical");           // defending is not an action
  assert.equal(nextExhaustion("critical", { value: -38, max: 110, acted: true }), "collapsed");
  assert.equal(nextExhaustion("collapsed", { value: -40, max: 110 }), "collapsed");
  assert.equal(nextExhaustion("collapsed", { value: -20, max: 110 }), "");                   // back above the limit
  assert.equal(exhaustionNow("", { value: -50, max: 100 }), "critical");
  assert.equal(exhaustionNow("collapsed", { value: 5, max: 100 }), "");
});

test("initiative: 1d10 + Agility/10 + guard initiative - maneuver penalty; ambush round 1 surprises the other side", () => {
  assert.equal(initiativeBonus({ agility: 45, guardInitiative: 1 }), 5);
  assert.equal(initiativeBonus({ agility: 30, guardInitiative: 0, penalty: -2 }), 1);
  assert.equal(initiativeFormula({ agility: 45, guardInitiative: 1 }), "1d10 + 5");
  assert.equal(initiativeFormula({ agility: 5, penalty: 2 }), "1d10 - 2");
  const ws = rules("weapon_stances.json").guard_sets;
  assert.equal(guardInfo(weapons.longsword, "wrath_guard").initiative, ws["1H_sword"].stances.wrath_guard.initiative_bonus);
  assert.equal(isSurprised({ round: 1, ambush: "players", playerSide: false }), true);
  assert.equal(isSurprised({ round: 1, ambush: "players", playerSide: true }), false);
  assert.equal(isSurprised({ round: 2, ambush: "players", playerSide: false }), false);
  assert.equal(isSurprised({ round: 1, ambush: "", playerSide: false }), false);
});

test("token markers: actions left in combat, exhausted, collapsed, surprised", () => {
  assert.deepEqual([...markersFor({ inCombat: true, left: 2 })], ["breath-actions-2"]);
  assert.deepEqual([...markersFor({ inCombat: true, left: 1, exhaustion: "critical" })].sort(), ["breath-actions-1", "breath-exhausted"]);
  assert.deepEqual([...markersFor({ inCombat: true, left: 0, collapsed: true })], ["breath-collapsed"]);
  assert.deepEqual([...markersFor({ inCombat: true, left: 0, surprised: true })], ["breath-surprised"]);
  assert.deepEqual([...markersFor({ inCombat: false, left: 2 })], []);
});

test("maneuver access: martial classes in full, magic-focused classes start without", () => {
  const tags = rules("class_tags.json").tags;
  for (const k of ["Crusader_Knight", "Warrior", "Outlaw_Mercenary_Warrior", "Rogue"]) {
    assert.ok(tags[k].includes("martial"), k);
    assert.equal(maneuverAccess({ className: k }), "full", k);
  }
  for (const k of ["Mage", "Veil_Sorceress"]) {
    assert.ok(tags[k].includes("caster"), k);
    assert.equal(maneuverAccess({ className: k }), "none", k);
  }
  assert.ok(!FULL_MANEUVER_CLASSES.includes("Cleric"));
  assert.equal(maneuverAccess({ className: "", actorType: "npc" }), "full");          // the bandits (assumption)
  assert.equal(maneuverAccess({ className: "", actorType: "character" }), "none");
});

test("pain: partial arm 5, crippled zone 10, stacking, blunt x1.25, vitals and half-hurt legs give none", () => {
  const cr = rules("combat_rules.json");
  assert.deepEqual([PAIN_RULES.partial, PAIN_RULES.crippled, PAIN_RULES.stacking],
    [cr.pain_penalties.partial, cr.pain_penalties.crippled, cr.pain_penalties.stacking]);
  assert.equal(PAIN_RULES.blunt_pain_mult, rules("damage_types.json").blunt.pain_mult);
  const z = zonesFull();
  assert.equal(painState(z).pain, 0);
  z.right_lower_arm.value = 1;                 // 3 max -> below half
  assert.equal(painState(z).pain, 5);
  z.left_lower_leg.value = 0;                  // crippled leg
  assert.equal(painState(z).pain, 15);
  assert.equal(painState(z).legCrippled, true);
  z.left_upper_leg.value = 2;                  // a leg below half: mobility in combat_health, not pain
  assert.equal(painState(z).pain, 15);
  z.left_upper_arm.value = 0;
  const s = painState(z);
  assert.equal(s.pain, 25);
  assert.equal(s.armCrippled, true);
  assert.equal(painState(z, { zoneDamageType: { left_upper_arm: "blunt", right_lower_arm: "blunt" } }).pain,
    Math.floor(12.5 + 6.25 + 10));
  z.head.value = 1; z.chest.value = 2;         // vitals: death, not pain
  assert.equal(painState(z).pain, 25);
  for (const k of Object.keys(z)) if (!["head", "throat", "chest"].includes(k)) z[k].value = 0;
  assert.equal(painState(z).pain, 100);        // capped
});

test("pain lowers attack and defence; a crippled arm loses the two-hand grip and 20% of a parry", () => {
  const ls = weapons.longsword;
  const base = { weaponSkill: 30, dexterity: 30, weapon: ls, guard: guardInfo(ls, "wrath_guard") };
  const foe = { dexterity: 30, guard: guardInfo(weapons.messer, "wrath_guard"), defense: "parry", hasWeapon: true, armor: [] };
  const a = resolveAttack(base, foe, { attack: 50, defense: 50 });
  const b = resolveAttack({ ...base, pain: 15 }, { ...foe, pain: 10 }, { attack: 50, defense: 50 });
  assert.equal(b.attackTotal, a.attackTotal - 15);
  assert.equal(b.defenseTotal, a.defenseTotal - 10);
  const c = resolveAttack(base, { ...foe, armCrippled: true }, { attack: 50, defense: 50 });
  assert.equal(c.defenseTotal, Math.trunc(a.defenseTotal * 0.8));
  assert.equal(c.parryCrippled, true);
  const d = resolveAttack(base, { ...foe, armCrippled: true, defense: "dodge" }, { attack: 50, defense: 50 });
  assert.equal(d.parryCrippled, false);
  assert.equal(usesTwoHandGuards(ls, { grip: "two_hands" }), true);
  assert.equal(usesTwoHandGuards(ls, { grip: "two_hands", armCrippled: true }), false);
});

test("maneuvers: a sword can threaten plate (Half-Sword Thrust in two hands, Pommel Strike after a block)", () => {
  const ls = weapons.longsword;
  const two = { twoHanded: true };
  const plain = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: guardInfo(ls, "half_sword", two), twoHanded: true },
    { dexterity: 30, guard: guardInfo(weapons.messer, "wrath_guard"), defense: "parry", armor: plate }, { attack: 90, defense: 10 });
  assert.equal(plain.damage, 0);
  const hst = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: guardInfo(ls, "half_sword", two), twoHanded: true,
    maneuver: "Half-Sword Thrust" },
  { dexterity: 30, guard: guardInfo(weapons.messer, "wrath_guard"), defense: "parry", armor: plate }, { attack: 95, defense: 5 });
  assert.equal(hst.maneuver, "Half-Sword Thrust");
  assert.equal(hst.damageType, "piercing");
  assert.ok(hst.damage > 0, "half-sword thrust gets through plate");
  // with the heater (one hand) the longsword uses its 1H set: no Half-Sword Thrust, Pommel Strike only after a block
  const one = guardInfo(ls, "half_sword");
  assert.ok(!validManeuvers(ls, "half_sword").some((m) => m.name === "Half-Sword Thrust"));
  assert.ok(!validManeuvers(ls, "half_sword", { trigger: "always" }).some((m) => m.name === "Pommel Strike"));
  assert.ok(validManeuvers(ls, "half_sword", { trigger: "after_block" }).some((m) => m.name === "Pommel Strike"));
  const ps = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: one, maneuver: "Pommel Strike" },
    { dexterity: 30, guard: guardInfo(weapons.messer, "wrath_guard"), defense: "parry", armor: plate },
    { attack: 95, defense: 5 }, { trigger: "after_block" });
  assert.equal(ps.damageType, "blunt");
  assert.ok(ps.damage > 0);
  assert.deepEqual(ps.defenderConditions, [{ type: "lose_next_maneuver", value: 1, duration: "next" }]);
  // that condition costs the foe the maneuver on its next attack
  const next = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: weapons.messer, guard: guardInfo(weapons.messer, "vom_tag"),
    maneuver: "Thrust", conditions: ps.defenderConditions },
  { dexterity: 30, guard: one, defense: "parry", armor: plate }, { attack: 50, defense: 50 });
  assert.equal(next.maneuver, null);
  assert.equal(next.maneuverNote, "disrupted");
  assert.deepEqual(next.attackerConditions, []);
  // invalid choice falls back to a plain attack; aimed maneuvers need the aim
  assert.equal(chooseManeuver(ls, "half_sword", { name: "Pommel Strike", trigger: "always" }).note, "not_valid");
  assert.equal(chooseManeuver(ls, "half_sword", { name: "Aimed Head Strike" }).maneuver, null);
  const ahs = chooseManeuver(ls, "half_sword", { name: "Aimed Head Strike", aimedZone: "head" });
  assert.equal(ahs.maneuver.name, "Aimed Head Strike");
});

test("maneuver effects: unbalance, disarm, initiative, hooked shield, counter, disabled limbs", () => {
  const ls = weapons.longsword;
  const two = { twoHanded: true };
  const foe = (extra = {}) => ({ dexterity: 30, guard: guardInfo(weapons.messer, "wrath_guard"), defense: "block",
    shieldEquipped: true, blockMultiplier: 1.1, hasWeapon: true, armor: padded, ...extra });
  const bt = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: guardInfo(ls, "porta_di_ferro", two), twoHanded: true,
    maneuver: "Break Thrust" }, foe(), { attack: 95, defense: 5, disarm: 7 }, { trigger: "after_parry" });
  assert.equal(bt.defenderDisarmed, true);
  assert.deepEqual(bt.defenderConditions, [{ type: "unbalanced", value: 10, duration: "next" }]);
  const after = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: guardInfo(ls, "wrath_guard") },
    foe({ conditions: bt.defenderConditions, disarmed: true, defense: "parry", shieldEquipped: false }), { attack: 50, defense: 50 });
  assert.equal(after.unbalanced, 10);
  assert.equal(after.defense, "dodge");                       // disarmed and no shield: no parry
  const dw = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: guardInfo(ls, "wrath_guard", two), twoHanded: true,
    maneuver: "Durchwechseln" }, foe(), { attack: 95, defense: 5 }, { trigger: "after_block" });
  assert.deepEqual(dw.defenderConditions, [{ type: "initiative", value: -2, duration: "next" }]);
  const bh = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: weapons.battle_axe, guard: guardInfo(weapons.battle_axe, "low_guard"),
    maneuver: "Bearded Hook" }, foe(), { attack: 95, defense: 5 }, { trigger: "after_block" });
  assert.deepEqual(bh.defenderConditions, [{ type: "shield_stripped", value: 1, duration: "next" }]);
  const hooked = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: weapons.battle_axe, guard: guardInfo(weapons.battle_axe, "middle_guard") },
    foe({ conditions: bh.defenderConditions }), { attack: 50, defense: 50 });
  assert.equal(hooked.blockMultiplier, 1);
  assert.equal(hooked.shieldStripped, true);
  const zw = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: guardInfo(ls, "vom_tag", two), twoHanded: true,
    maneuver: "Zwerchhau" }, foe(), { attack: 95, defense: 5 });
  assert.deepEqual(zw.attackerConditions, [{ type: "counter_defense", value: 3, duration: "next" }]);
  const kr = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: guardInfo(ls, "vom_tag", two), twoHanded: true,
    maneuver: "Krumphau" }, foe(), { attack: 95, defense: 5 });
  assert.equal(kr.zone, kr.defenderConditions[0].zone);
  assert.match(kr.zone, /lower_arm/);
  const hurt = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: weapons.messer, guard: guardInfo(weapons.messer, "wrath_guard"),
    conditions: kr.defenderConditions }, foe(), { attack: 50, defense: 50 });
  assert.equal(hurt.armPenalty, 10);
  assert.equal(roundHalfEven(2.5), 2);
  assert.equal(roundHalfEven(3.5), 4);
  assert.equal(effectiveArmor([{ rating: { piercing: 5 }, coverage: [] }], "piercing", null, 0, 0.5), 2);
});

test("the chat card with a maneuver, pain and effects shows only visible numbers", () => {
  const ls = weapons.longsword;
  const r = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: guardInfo(ls, "half_sword"), maneuver: "Pommel Strike",
    pain: 5, virtue: 99, faith: 70 }, { dexterity: 30, guard: guardInfo(weapons.messer, "wrath_guard"), defense: "parry", armor: plate,
    pain: 10, piety: 50, stress_level: 40 }, { attack: 95, defense: 5 }, { trigger: "after_block" });
  assert.deepEqual(hiddenKeys(r), []);
  const html = combatChatHtml(r, { attacker: "Ser", defender: "Bandit", weapon: "Longsword", attackerGuard: "Half-Sword",
    defenderGuard: "Wrath" }, { attack: "Attack", parry: "Parry", hit: "Hit", miss: "Miss", damage: "damage", armor: "armour",
    ap: "AP", aimed: "Aim", blunt: "blunt", maneuver: "Maneuver", pain: "pain", fx: { lose_maneuver: "loses the next maneuver" } });
  assert.match(html, /Maneuver: <b>Pommel Strike<\/b>/);
  assert.match(html, /pain \u221210/);
  assert.match(html, /loses the next maneuver/);
  assert.ok(!HIDDEN_WORDS.test(html.replace(/breath-combat/g, "")), html);
});

// ---- combat.mjs + turn.mjs on a mocked Foundry -------------------------------------------------------------------
function setPath(obj, key, v) {
  const parts = key.split(".");
  let o = obj;
  for (const p of parts.slice(0, -1)) o = (o[p] ??= {});
  o[parts.at(-1)] = v;
}
function mockActor(doc, { isOwner = true } = {}) {
  const sys = structuredClone(doc.system);
  const flags = {};
  const items = doc.items.map((d) => ({ id: d._id, type: d.type, name: d.name, img: d.img, system: structuredClone(d.system),
    async update(p) { for (const [k, v] of Object.entries(p)) setPath(this, k, v); } }));
  const coll = Object.assign([...items], { get: (id) => items.find((i) => i.id === id) });
  const statuses = new Set();
  return {
    id: doc._id, name: doc.name, type: doc.type, uuid: `Actor.${doc._id}`, isOwner, isToken: false, system: sys, items: coll,
    prototypeToken: doc.prototypeToken, hasPlayerOwner: false, statuses, flags,
    async update(p) { for (const [k, v] of Object.entries(p)) setPath(this, k, v); },
    getFlag: (s, k) => flags[k], async setFlag(s, k, v) { flags[k] = v; },
    async toggleStatusEffect(id, { active }) { if (active) statuses.add(id); else statuses.delete(id); },
  };
}
function mockCombat(actorList, { turn = 0, round = 1 } = {}) {
  const flags = {};
  const c = {
    id: "c1", started: true, round, turn, flags, updates: [],
    combatants: actorList.map((a, i) => ({ id: `cb${i}`, actorId: a.id, actor: a, initiative: 5, isDefeated: false })),
    get combatant() { return this.combatants[this.turn]; },
    getFlag: (s, k) => flags[k], async setFlag(s, k, v) { flags[k] = v; },
    async updateEmbeddedDocuments(type, rows) { for (const r of rows) Object.assign(this.combatants.find((x) => x.id === r._id), r); },
    rolled: [],
    async rollInitiative(ids) { this.rolled.push(...ids); for (const id of ids) this.combatants.find((x) => x.id === id).initiative = 7; },
    async update(p) { this.updates.push(p); Object.assign(this, p); },
  };
  return c;
}
function mockFoundry({ rolls = [], form = { zone: "", dtype: "", modifier: "0", maneuver: "" }, targets = [], combat = null } = {}) {
  const sent = [], warned = [], infos = [];
  let i = 0;
  globalThis.game = { user: { isGM: true, targets: new Set(targets) }, users: { activeGM: { isSelf: true } }, combat,
    i18n: { localize: (k) => k, format: (k, d) => `${k}:${JSON.stringify(d)}` } };
  globalThis.ui = { notifications: { warn: (m) => warned.push(m), info: (m) => infos.push(m) } };
  globalThis.foundry = { applications: { api: { DialogV2: { prompt: async () => form } }, ux: { FormDataExtended: class {} } } };
  globalThis.ChatMessage = { getSpeaker: ({ actor }) => ({ alias: actor.name }), create: async (d) => { sent.push(d); return d; } };
  globalThis.Roll = class { constructor(f) { this.formula = f; } async evaluate() { this.total = rolls[i++] ?? 50; return this; } };
  return { sent, warned, infos };
}
const sword = (a) => a.items.find((i) => i.system.source_id === "longsword");

test("combat.mjs: two attacks per round, the third waits; the token shows the actions left; next round resets", async () => {
  const { attackWith } = await import("../breath-and-the-veil/module/combat.mjs");
  const { actionState } = await import("../breath-and-the-veil/module/turn.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  const combat = mockCombat([knight, bandit]);
  const m = mockFoundry({ combat, rolls: [1, 100, 50, 1, 100, 50, 1, 100, 50], targets: [{ actor: bandit, name: "B" }] });
  assert.equal(actionState(knight).left, 2);
  await attackWith(knight, sword(knight));
  assert.equal(actionState(knight).left, 1);
  assert.ok(knight.statuses.has("breath-actions-1"));
  await attackWith(knight, sword(knight));
  assert.equal(actionState(knight).left, 0);
  assert.ok(knight.statuses.has("breath-actions-0") && !knight.statuses.has("breath-actions-1"));
  await attackWith(knight, sword(knight));
  assert.equal(m.sent.length, 2);
  assert.deepEqual(m.warned, ["BREATH.Fight.No.no_actions"]);
  combat.round = 2;
  assert.equal(actionState(knight).left, 2);
  for (const s of m.sent) {
    assert.deepEqual(hiddenKeys(s), []);
    assert.ok(!HIDDEN_WORDS.test(s.content.replace(/breath-combat|BREATH(\.\w+)+/g, "")), s.content);
  }
});

test("combat.mjs: stamina goes below 0 without collapse; past -30% one final action, then collapsed", async () => {
  const { attackWith, setStance } = await import("../breath-and-the-veil/module/combat.mjs");
  const { actionState } = await import("../breath-and-the-veil/module/turn.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  const combat = mockCombat([knight, bandit]);
  const m = mockFoundry({ combat, rolls: Array(30).fill(1), targets: [{ actor: bandit, name: "B" }] });
  const cost = sword(knight).system.stamina_cost;
  knight.system.resources.stamina.value = 1;
  await attackWith(knight, sword(knight));
  assert.ok(knight.system.resources.stamina.value < 0);
  assert.equal(actionState(knight).exhaustion, "");
  assert.equal(actionState(knight).left, 1);
  knight.system.resources.stamina.value = -33 + cost;          // the next attack reaches -33 (max 110)
  await attackWith(knight, sword(knight));
  assert.equal(knight.system.resources.stamina.value, -33);
  assert.equal(actionState(knight).exhaustion, "critical");
  assert.ok(knight.statuses.has("breath-exhausted"));
  assert.ok(m.sent.some((s) => /Turn\.Critical/.test(s.content)));
  combat.round = 2;
  assert.equal(actionState(knight).left, 1);                    // one final action
  await attackWith(knight, sword(knight));
  const st = actionState(knight);
  assert.equal(st.exhaustion, "collapsed");
  assert.equal(st.collapsed, true);
  assert.equal(st.left, 0);
  assert.ok(knight.statuses.has("breath-collapsed"));
  combat.round = 3;
  const before = m.sent.length;
  await attackWith(knight, sword(knight));
  await setStance(knight, { stance: "defensive" });
  assert.equal(m.sent.length, before);
  assert.deepEqual(m.warned.slice(-2), ["BREATH.Fight.No.collapsed", "BREATH.Fight.No.collapsed"]);
  knight.system.resources.stamina.value = 10;                  // rest / GM: back above the limit
  assert.equal(actionState(knight).collapsed, false);
});

test("combat.mjs: a defender's parries can push it over the limit (critical, not collapsed)", async () => {
  const { applyHit } = await import("../breath-and-the-veil/module/combat.mjs");
  const { actionState } = await import("../breath-and-the-veil/module/turn.mjs");
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  mockFoundry({ combat: mockCombat([bandit]) });
  const max = bandit.system.resources.stamina.max;
  bandit.system.resources.stamina.value = Math.ceil(-0.3 * max) + 1;
  await applyHit(bandit, { defenderStamina: 2, defense: "parry" });
  assert.equal(actionState(bandit).exhaustion, "critical");
  assert.equal(bandit.flags.lastDefense, "parry");
  await applyHit(bandit, { defenderStamina: 2 });
  assert.equal(actionState(bandit).exhaustion, "critical");
});

test("combat.mjs: maneuvers through the dialog; after a block the knight's Pommel Strike lands on plate", async () => {
  const { attackWith, maneuverChoices, combatContext } = await import("../breath-and-the-veil/module/combat.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const foe = mockActor(actors["Ser Caldran Vael"]);       // a plated target
  foe.name = "Plate";
  mockFoundry();
  await knight.update({ "system.combat.current_guard": "half_sword", "system.combat.stance": "defensive" });
  assert.ok(!maneuverChoices(knight, sword(knight)).find((x) => x.name === "Pommel Strike").valid);
  await knight.setFlag("x", "lastDefense", "block");
  assert.ok(maneuverChoices(knight, sword(knight)).find((x) => x.name === "Pommel Strike").valid);
  assert.ok(combatContext(knight).maneuvers.length > 0);
  const m = mockFoundry({ rolls: [100, 1, 50], form: { zone: "", dtype: "", modifier: "0", maneuver: "Pommel Strike" },
    targets: [{ actor: foe, name: "Plate" }] });
  await attackWith(knight, sword(knight));
  const f = m.sent[0].flags["breath-and-the-veil"].attack;
  assert.equal(f.maneuver, "Pommel Strike");
  assert.ok(f.damage > 0);
  assert.equal(f.damageType, "blunt");
  assert.deepEqual(foe.flags.conditions, [{ type: "lose_next_maneuver", value: 1, duration: "next" }]);
  assert.equal(foe.flags.zoneDamageType && Object.values(foe.flags.zoneDamageType)[0], "blunt");
  assert.equal(knight.flags.lastDefense, "");                 // the trigger is used up
  assert.match(m.sent[0].content, /Pommel Strike/);
});

test("combat.mjs: magic-focused characters get no maneuver even if the form asks for one", async () => {
  const { attackWith, combatContext } = await import("../breath-and-the-veil/module/combat.mjs");
  const mage = mockActor(actors["Ser Caldran Vael"]);
  mage.system.details.class_name = "Mage";
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  mockFoundry();
  assert.deepEqual(combatContext(mage).maneuvers, []);
  assert.equal(combatContext(mage).maneuverAccess, "none");
  await mage.update({ "system.combat.current_guard": "vom_tag" });
  const m = mockFoundry({ rolls: [100, 1], form: { zone: "", dtype: "", modifier: "0", maneuver: "Thrust" },
    targets: [{ actor: bandit, name: "B" }] });
  await attackWith(mage, sword(mage));
  assert.equal(m.sent[0].flags["breath-and-the-veil"].attack.maneuver, null);
});

test("ogres (race Ogre or any Ogre_* class) get no common maneuvers; humans, dwarves and elves in martial classes still do", () => {
  const tags = rules("class_tags.json").tags;
  const ogreClasses = Object.keys(tags).filter((k) => k.startsWith("Ogre_"));
  assert.ok(ogreClasses.length >= 5);
  for (const k of ogreClasses) {
    assert.ok(tags[k].includes("brute") || tags[k].includes("tank"), k);      // the tags alone would have given full access
    assert.equal(maneuverAccess({ className: k }), "none", k);
    assert.equal(maneuverAccess({ className: k, race: "Ogre" }), "none", k);
    assert.ok(!FULL_MANEUVER_CLASSES.includes(k), k);
    assert.ok(isOgre({ className: k }), k);
  }
  // race alone is enough (a class-less ogre NPC, or an ogre with a non-ogre class)
  assert.equal(maneuverAccess({ className: "", actorType: "npc", race: "Ogre" }), "none");
  assert.equal(maneuverAccess({ className: "Warrior", race: "ogre" }), "none");
  assert.equal(maneuverAccess({ className: "", actorType: "character", race: " Ogre " }), "none");
  assert.ok(!isOgre({ race: "Human", className: "Crusader_Knight" }));
  assert.ok(!isOgre({ className: "Ogreish_Thing" }));
  // everyone else is unchanged
  for (const race of ["Human", "Dwarf", "Elf", ""]) {
    for (const k of ["Crusader_Knight", "Knight", "Warrior", "Outlaw_Mercenary_Warrior", "Rogue", "Stonewarden"]) {
      assert.equal(maneuverAccess({ className: k, race }), "full", `${race} ${k}`);
    }
    for (const k of ["Mage", "Veil_Sorceress", "Cleric"]) assert.equal(maneuverAccess({ className: k, race }), "none", `${race} ${k}`);
    assert.equal(maneuverAccess({ className: "", actorType: "npc", race }), "full");
  }
  assert.deepEqual(FULL_MANEUVER_CLASSES.filter((k) => /^Ogre/.test(k)), []);
});

test("resolveAttack: an ogre attacker cannot resolve a common maneuver and loses no 'next maneuver' condition", () => {
  const ls = weapons.longsword;
  const one = guardInfo(ls, "vom_tag");
  const foe = { dexterity: 30, guard: guardInfo(ls, "vom_tag"), defense: "parry", armor: plate };
  const dice = { attack: 95, defense: 5 };
  const ogre = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: one, maneuver: "Thrust", noCommonManeuvers: true,
    conditions: [{ type: "lose_next_maneuver", value: 1, duration: "next" }] }, foe, dice);
  assert.equal(ogre.maneuver, null);
  assert.equal(ogre.maneuverNote, "ogre");
  assert.deepEqual(ogre.attackerConditions, [{ type: "lose_next_maneuver", value: 1, duration: "next" }]);
  const plain = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: one, maneuver: null, noCommonManeuvers: true }, foe, dice);
  assert.equal(plain.maneuverNote, "none");
  // the same attack by a martial human still resolves the maneuver
  const human = resolveAttack({ weaponSkill: 30, dexterity: 30, weapon: ls, guard: one, maneuver: "Thrust" }, foe, dice);
  assert.equal(human.maneuver, "Thrust");
});

test("combat.mjs: an ogre sheet offers no maneuvers and an ogre attack cannot resolve one (by class, by race, NPC too)", async () => {
  const { attackWith, combatContext, maneuverChoices, maneuverAccessOf } = await import("../breath-and-the-veil/module/combat.mjs");
  const foe = mockActor(actors["Bandit Cutthroat"]);
  const variants = [
    ["class Ogre_Brute", (a) => { a.system.details.class_name = "Ogre_Brute"; a.system.details.race = "Ogre"; }],
    ["race only", (a) => { a.system.details.class_name = "Warrior"; a.system.details.race = "Ogre"; }],
    ["class only", (a) => { a.system.details.class_name = "Ogre_Flesh_Eater"; a.system.details.race = ""; }],
    ["class-less npc ogre", (a) => { a.system.details.class_name = ""; a.system.details.race = "Ogre"; a.type = "npc"; }],
  ];
  for (const [label, setup] of variants) {
    const ogre = mockActor(actors["Ser Caldran Vael"]);
    setup(ogre);
    mockFoundry();
    await ogre.update({ "system.combat.current_guard": "vom_tag" });
    assert.equal(maneuverAccessOf(ogre), "none", label);
    assert.deepEqual(maneuverChoices(ogre, sword(ogre)), [], label);
    const ctx = combatContext(ogre);
    assert.equal(ctx.maneuverAccess, "none", label);
    assert.equal(ctx.fullManeuvers, false, label);
    assert.deepEqual(ctx.maneuvers, [], label);
    const m = mockFoundry({ rolls: [100, 1, 50], form: { zone: "", dtype: "", modifier: "0", maneuver: "Thrust" },
      targets: [{ actor: foe, name: "B" }] });
    await attackWith(ogre, sword(ogre));
    assert.equal(m.sent[0].flags["breath-and-the-veil"].attack.maneuver, null, label);
    assert.doesNotMatch(m.sent[0].content, /line maneuver"><b>/, label);
  }
  // control: the Crusader Knight (Human) keeps full access
  const knight = mockActor(actors["Ser Caldran Vael"]);
  mockFoundry();
  assert.equal(maneuverAccessOf(knight), "full");
  assert.ok(combatContext(knight).maneuvers.length > 0);
});

test("combat.mjs: taking a weapon in hand in combat is an action and ends disarmed; surprised fighters cannot act", async () => {
  const { attackWith, drawWeapon, weaponInHand } = await import("../breath-and-the-veil/module/combat.mjs");
  const { actionState } = await import("../breath-and-the-veil/module/turn.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  const combat = mockCombat([knight, bandit]);
  mockFoundry({ combat });
  await knight.setFlag("x", "disarmed", true);
  const mace = knight.items.find((i) => i.system.source_id === "mace");
  await drawWeapon(knight, mace.id);
  assert.equal(weaponInHand(knight).id, mace.id);
  assert.equal(knight.flags.disarmed, false);
  assert.equal(actionState(knight).left, 1);
  // ambush: round 1, the bandits' side is surprised
  await combat.setFlag("x", "ambush", "players");
  knight.prototypeToken = { disposition: 1 };
  assert.equal(actionState(bandit).surprised, true);
  assert.equal(actionState(bandit).left, 0);
  assert.equal(actionState(knight).surprised, false);
  combat.turn = 1;
  const m = mockFoundry({ combat, targets: [{ actor: knight, name: "K" }] });
  await attackWith(bandit, bandit.items.find((i) => i.type === "weapon"));
  assert.deepEqual(m.warned, ["BREATH.Fight.No.surprised"]);
  combat.round = 2;
  assert.equal(actionState(bandit).left, 2);
});

test("turn.mjs: every round initiative is cleared and re-rolled; ambush round 1 leaves the surprised side unrolled", async () => {
  const { startRound, initiativeFor } = await import("../breath-and-the-veil/module/turn.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const b1 = mockActor(actors["Bandit Cutthroat"]);
  const b2 = mockActor(actors["Bandit Axeman"]);
  const combat = mockCombat([knight, b1, b2]);
  mockFoundry({ combat });
  knight.prototypeToken = { disposition: 1 };
  assert.match(initiativeFor(knight), /^1d10 \+ \d+$/);
  const agi = knight.system.attributes.agility.value;
  assert.equal(initiativeFor(knight), `1d10 + ${Math.floor(agi / 10) + 1}`);  // wrath guard initiative_bonus 1
  await b1.setFlag("x", "conditions", [{ type: "initiative", value: -2, duration: "next" }]);
  const b1agi = b1.system.attributes.agility.value;
  assert.equal(initiativeFor(b1), `1d10 + ${Math.floor(b1agi / 10) + 1 - 2}`);  // dagger mezana guard +1, -2 penalty
  await combat.setFlag("x", "ambush", "players");
  await startRound(combat);
  assert.deepEqual(combat.rolled, ["cb0"]);
  assert.deepEqual(combat.combatants.map((c) => c.initiative), [7, null, null]);
  assert.deepEqual(combat.updates.at(-1), { turn: 0 });
  assert.deepEqual(b1.flags.conditions, []);                // the initiative penalty is used up
  assert.ok(b1.statuses.has("breath-surprised"));
  await startRound(combat);                                  // same round: not rolled twice
  assert.deepEqual(combat.rolled, ["cb0"]);
  combat.round = 2;
  await startRound(combat);
  assert.deepEqual(combat.rolled.slice(1), ["cb0", "cb1", "cb2"]);
  assert.ok(!b1.statuses.has("breath-surprised") && b1.statuses.has("breath-actions-2"));
});

test("turn.mjs: the token markers are registered as status effects with shipped icons", async () => {
  const { registerStatusEffects } = await import("../breath-and-the-veil/module/turn.mjs");
  const { MARKERS } = await import("../breath-and-the-veil/module/turn-rules.mjs");
  const config = { statusEffects: [{ id: "dead" }] };
  registerStatusEffects(config);
  registerStatusEffects(config);                 // idempotent
  assert.deepEqual(config.statusEffects.slice(1).map((s) => s.id), MARKERS);
  for (const s of config.statusEffects.slice(1)) {
    const file = path.join(here, "..", "breath-and-the-veil", s.img.replace("systems/breath-and-the-veil/", ""));
    assert.ok(fs.existsSync(file), file);
    assert.match(s.name, /^BREATH\.Turn\.Status\./);
  }
  const en = JSON.parse(fs.readFileSync(path.join(here, "..", "breath-and-the-veil", "lang", "en.json"), "utf8"));
  for (const s of config.statusEffects.slice(1)) {
    const key = s.name.split(".").slice(1).reduce((o, k) => o?.[k], en.BREATH);
    assert.equal(typeof key, "string", s.name);
  }
});


// ---- collapse from wounds (3+ zones at 0, or a vital zone at 0) and the GM's action-limit switch -----------------
import { zoneCollapse, collapseReason, VITAL_ZONES as RULE_VITALS } from "../breath-and-the-veil/module/turn-rules.mjs";
import { VITAL_ZONES as CHAR_VITALS, ZONE_IDS } from "../breath-and-the-veil/module/character.mjs";

function withDefeat(combat) {
  for (const c of combat.combatants) {
    c.defeated = false; c.isOwner = true;
    c.update = async (p) => { Object.assign(c, p); };
  }
  return combat;
}
function withSettings(values = {}) {
  game.settings = { get: (s, k) => values[k], set: async (s, k, v) => { values[k] = v; }, register() {} };
  return values;
}
const nonVital = ZONE_IDS.filter((z) => !CHAR_VITALS.includes(z));
const cleanChat = (m) => {
  for (const s of m.sent) {
    assert.deepEqual(hiddenKeys(s), []);
    assert.ok(!HIDDEN_WORDS.test(s.content.replace(/breath-combat|BREATH(\.\w+)+/g, "")), s.content);
  }
};

test("zoneCollapse / collapseReason: a vital zone at 0 or 3+ zones at 0 is collapse; old numeric calls still work", () => {
  assert.deepEqual(RULE_VITALS, CHAR_VITALS);
  assert.deepEqual(rules("combat_rules.json").zone_hp.vital_zones, CHAR_VITALS);
  assert.equal(zoneCollapse(3), true);
  assert.equal(zoneCollapse(2), false);
  assert.equal(zoneCollapse(1, ["head"]), true);
  assert.equal(zoneCollapse(1, 1), true);
  assert.equal(zoneCollapse(["chest"]), true);
  assert.equal(zoneCollapse(["left_arm", "right_arm"]), false);
  assert.equal(collapseReason({ zonesAtZero: 1, vitalDown: ["throat"] }), "vital");
  assert.equal(collapseReason({ zonesAtZero: 4 }), "zones");
  assert.equal(collapseReason({ exhaustion: "collapsed" }), "exhaustion");
  assert.equal(collapseReason({ zonesAtZero: 2 }), "");
  for (const v of ["chest", "head", "throat"]) {
    assert.equal(actionsLeft({ zonesAtZero: 1, vitalDown: [v] }), 0, v);
    assert.equal(actionBlock({ collapsed: true, inCombat: true, left: 0, ignoreActionLimit: true }), "collapsed");
  }
  assert.equal(actionBlock({ inCombat: true, left: 0 }), "no_actions");
  assert.equal(actionBlock({ inCombat: true, left: 0, ignoreActionLimit: true }), "");
  assert.equal(actionBlock({ inCombat: true, left: 0, surprised: true, ignoreActionLimit: true }), "surprised");
});

for (const vital of ["chest", "head", "throat"]) {
  test(`turn.mjs: ${vital} at 0 drops the fighter (no actions, collapsed marker, defeated, one chat line)`, async () => {
    const { actionState, syncMarkers, canAct } = await import("../breath-and-the-veil/module/turn.mjs");
    const bandit = mockActor(actors["Bandit Cutthroat"]);
    const knight = mockActor(actors["Ser Caldran Vael"]);
    const combat = withDefeat(mockCombat([knight, bandit]));
    const m = mockFoundry({ combat });
    bandit.system.resources.zones[vital].value = 0;
    const st = actionState(bandit);
    assert.equal(st.collapsed, true);
    assert.equal(st.collapsedBy, "vital");
    assert.equal(st.left, 0);
    assert.equal(canAct(bandit), "collapsed");
    await syncMarkers(bandit);
    await syncMarkers(bandit);
    assert.ok(bandit.statuses.has("breath-collapsed"));
    assert.ok(![...bandit.statuses].some((s) => s.startsWith("breath-actions")));
    assert.equal(combat.combatants[1].defeated, true);
    assert.equal(combat.combatants[0].defeated, false);
    assert.equal(bandit.flags.collapsedBy, "vital");
    assert.equal(m.sent.length, 1);
    assert.match(m.sent[0].content, /CollapsedVital/);
    cleanChat(m);
    assert.deepEqual(hiddenKeys(bandit.flags), []);
  });
}

test("turn.mjs + combat.mjs: 3+ zones at 0 drops the fighter and blocks attack, stance and draw; healing stands it up", async () => {
  const { attackWith, setStance, drawWeapon } = await import("../breath-and-the-veil/module/combat.mjs");
  const { actionState, syncMarkers } = await import("../breath-and-the-veil/module/turn.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  const combat = withDefeat(mockCombat([knight, bandit]));
  const m = mockFoundry({ combat, targets: [{ actor: bandit, name: "B" }] });
  for (const z of nonVital.slice(0, 3)) knight.system.resources.zones[z].value = 0;
  assert.equal(actionState(knight).collapsedBy, "zones");
  await syncMarkers(knight);
  assert.equal(combat.combatants[0].defeated, true);
  assert.ok(knight.statuses.has("breath-collapsed"));
  assert.match(m.sent[0].content, /CollapsedZones/);
  await attackWith(knight, sword(knight));
  await setStance(knight, { stance: "offensive" });
  const other = knight.items.find((i) => i.type === "weapon" && i.id !== sword(knight)?.id);
  if (other) await drawWeapon(knight, other.id);
  assert.equal(m.sent.length, 1);
  assert.ok(m.warned.length >= 2 && m.warned.every((w) => w === "BREATH.Fight.No.collapsed"), m.warned.join());
  knight.system.resources.zones[nonVital[0]].value = 3;   // healed: 2 zones at 0, no vital down
  await syncMarkers(knight);
  assert.equal(actionState(knight).collapsed, false);
  assert.equal(combat.combatants[0].defeated, false);
  assert.ok(!knight.statuses.has("breath-collapsed"));
  assert.equal(knight.flags.collapsedBy, "");
  cleanChat(m);
});

test("combat.mjs: the 3rd attack is refused unless the GM switches the limit off; collapse still refuses", async () => {
  const { attackWith } = await import("../breath-and-the-veil/module/combat.mjs");
  const { actionState, setIgnoreActionLimit, isActionLimitIgnored } = await import("../breath-and-the-veil/module/turn.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  const combat = withDefeat(mockCombat([knight, bandit]));
  const m = mockFoundry({ combat, rolls: Array(30).fill(50), targets: [{ actor: bandit, name: "B" }] });
  assert.equal(isActionLimitIgnored(), false);   // no settings yet: enforced
  const settings = withSettings({ ignoreActionLimit: false });
  bandit.system.resources.zones.chest.value = 999; bandit.system.resources.zones.head.value = 999;
  bandit.system.resources.zones.throat.value = 999;
  await attackWith(knight, sword(knight));
  await attackWith(knight, sword(knight));
  await attackWith(knight, sword(knight));
  assert.equal(m.sent.length, 2);
  assert.deepEqual(m.warned, ["BREATH.Fight.No.no_actions"]);
  await setIgnoreActionLimit(true);
  assert.equal(settings.ignoreActionLimit, true);
  assert.equal(actionState(knight).ignoreActionLimit, true);
  await attackWith(knight, sword(knight));
  await attackWith(knight, sword(knight));
  assert.equal(m.sent.filter((s) => !/Collapsed/.test(s.content)).length, 4);
  knight.system.resources.zones.head.value = 0;
  const before = m.sent.length;
  await attackWith(knight, sword(knight));
  assert.equal(m.sent.length, before);
  assert.equal(m.warned.at(-1), "BREATH.Fight.No.collapsed");
  game.user.isGM = false;
  await setIgnoreActionLimit(false);
  assert.equal(settings.ignoreActionLimit, true);   // only a GM can switch it
  game.user.isGM = true;
  await setIgnoreActionLimit(false);
  assert.equal(settings.ignoreActionLimit, false);
  cleanChat(m);
});

test("combat.mjs: a double click cannot slip a 3rd attack past the limit while the dialog is open", async () => {
  const { attackWith } = await import("../breath-and-the-veil/module/combat.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  const combat = withDefeat(mockCombat([knight, bandit]));
  const m = mockFoundry({ combat, rolls: Array(30).fill(50), targets: [{ actor: bandit, name: "B" }] });
  bandit.system.resources.zones.chest.value = 999; bandit.system.resources.zones.head.value = 999;
  bandit.system.resources.zones.throat.value = 999;
  await attackWith(knight, sword(knight));
  await Promise.all([attackWith(knight, sword(knight)), attackWith(knight, sword(knight))]);
  assert.equal(m.sent.length, 2);
});

test("turn.mjs: combatantOf matches by actor uuid first; roundKey needs a started combat or a round", async () => {
  const { combatantOf, roundKey } = await import("../breath-and-the-veil/module/turn.mjs");
  const a = { id: "x", uuid: "Scene.s.Token.t.Actor.x", isToken: true, token: { id: "t" } };
  const combat = { combatants: [{ actorId: "x", tokenId: "other" }, { actorId: "x", tokenId: "zz", actor: { uuid: a.uuid } }] };
  assert.equal(combatantOf(combat, a), combat.combatants[1]);
  assert.equal(combatantOf({ combatants: [{ tokenId: "t" }] }, a).tokenId, "t");
  assert.equal(roundKey({ id: "c", started: false, round: 2 }), "c:2");
  assert.equal(roundKey({ id: "c", started: false, round: 0 }), null);
});


// ---- v0.5.2: one collapse message under concurrent syncs; a collapsed target is not attacked and makes no defence ----
test("turn.mjs: concurrent syncMarkers (updateActor hook + applyHit) post exactly one collapse message", async () => {
  const { syncMarkers } = await import("../breath-and-the-veil/module/turn.mjs");
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const combat = withDefeat(mockCombat([knight, bandit]));
  const m = mockFoundry({ combat });
  const slow = bandit.setFlag;
  bandit.setFlag = async function (s, k, v) { await new Promise((r) => setTimeout(r, 5)); return slow.call(this, s, k, v); };
  bandit.system.resources.zones.head.value = 0;
  await Promise.all([syncMarkers(bandit), syncMarkers(bandit), syncMarkers(bandit)]);
  assert.equal(m.sent.length, 1);
  assert.match(m.sent[0].content, /CollapsedVital/);
  assert.equal(bandit.flags.collapsedBy, "vital");
  cleanChat(m);
});

test("combat.mjs: attacking an already collapsed target is refused: no action, no stamina, no chat", async () => {
  const { attackWith } = await import("../breath-and-the-veil/module/combat.mjs");
  const { actionState } = await import("../breath-and-the-veil/module/turn.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  const combat = withDefeat(mockCombat([knight, bandit]));
  const m = mockFoundry({ combat, rolls: Array(10).fill(50), targets: [{ actor: bandit, name: "B" }] });
  bandit.system.resources.zones.head.value = 0;
  const left = actionState(knight).left;
  const sta = knight.system.resources.stamina.value;
  const res = await attackWith(knight, sword(knight));
  assert.equal(res, undefined);
  assert.equal(m.warned.at(-1), "BREATH.Fight.No.target_collapsed");
  assert.equal(actionState(knight).left, left);
  assert.equal(knight.system.resources.stamina.value, sta);
  assert.equal(m.sent.length, 0);
});

test("resolveAttack: a collapsed defender makes no active defence; the card says so with no hidden stats", () => {
  const w = weapons.longsword;
  const r = resolveAttack({ weaponSkill: 40, dexterity: 40, weapon: w, guard: guardInfo(w, "neutral") },
    { dexterity: 90, defense: "block", shieldEquipped: true, blockMultiplier: 2, hasWeapon: true, armor: padded,
      collapsed: true, conditions: [{ type: "counter_defense", value: 10 }] },
    { attack: 1, defense: 100 });
  assert.equal(r.defense, "none");
  assert.equal(r.defenseRoll, 0);
  assert.equal(r.defenseTotal, 0);
  assert.equal(r.defenderStamina, 0);
  assert.equal(r.blockMultiplier, 1);
  assert.equal(r.counterDefense, 0);
  assert.equal(r.parryCrippled, false);
  assert.equal(r.hit, true);
  const html = combatChatHtml(r, { attacker: "K", defender: "B", weapon: "Longsword", attackerGuard: "n", defenderGuard: "n" },
    { attack: "Attack", hit: "Hit", damage: "Damage", armor: "Armor", ap: "AP", none: "Defence: none (collapsed)",
      block: "Block", parry: "Parry", dodge: "Dodge" });
  assert.match(html, /Defence: none \(collapsed\)/);
  assert.ok(!/Block|Parry|Dodge/.test(html), html);
  assert.ok(!HIDDEN_WORDS.test(html), html);
});

// ---- the free riposte ----------------------------------------------------------------------------------------------
test("riposte rules: no action cost, ignores turn and the action limit, stopped by collapse", () => {
  const spent = { inCombat: true, left: 0, used: 2 };
  assert.equal(attackActionCost(), 1);
  assert.equal(attackActionCost({ riposte: true }), 0);
  assert.equal(attackBlock(spent, { inCombat: true, isMyTurn: true }), "no_actions");
  assert.equal(attackBlock({ inCombat: true, left: 2 }, { inCombat: true, isMyTurn: false }), "not_your_turn");
  assert.equal(attackBlock(spent, { riposte: true, inCombat: true, isMyTurn: false }), "");
  assert.equal(riposteBlock({ riposter: spent, target: spent }), "");
  const down = { inCombat: true, left: 0, collapsed: true };
  assert.equal(riposteBlock({ riposter: down, target: spent }), "collapsed");
  assert.equal(riposteBlock({ riposter: spent, target: down }), "target_collapsed");
  assert.equal(riposteBlock({ riposter: { surprised: true }, target: spent }), "surprised");
  assert.equal(riposteBlock({ riposter: spent, target: spent, hasWeapon: false }), "riposte_no_weapon");
  assert.equal(riposteBlock({ riposter: spent, target: spent, disarmed: true }), "riposte_no_weapon");
  assert.equal(riposteBlock({ used: true }), "riposte_used");
  assert.equal(riposteBlock({ expired: true }), "riposte_expired");
  assert.equal(riposteBlock({ applied: false }), "riposte_wait");
  assert.equal(riposteExpired("c1:1:0", "c1:1:0"), false);
  assert.equal(riposteExpired("c1:1:0", "c1:1:1"), true);
  assert.equal(riposteExpired(null, null), false);
  const en = JSON.parse(fs.readFileSync(path.join(here, "..", "breath-and-the-veil", "lang", "en.json"), "utf8")).BREATH.Fight;
  for (const k of ["riposte_used", "riposte_expired", "riposte_no_weapon", "riposte_wait"]) assert.equal(typeof en.No[k], "string", k);
});

async function riposteScene(rolls, { foeOwner = true, form } = {}) {
  const C = await import("../breath-and-the-veil/module/combat.mjs");
  const T = await import("../breath-and-the-veil/module/turn.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"], { isOwner: foeOwner });
  const combat = mockCombat([knight, bandit]);
  const m = mockFoundry({ combat, rolls, targets: [{ actor: bandit, name: "B" }], ...(form ? { form } : {}) });
  const byUuid = (u) => [knight, bandit].find((a) => a.uuid === u) || null;
  globalThis.fromUuid = async (u) => byUuid(u);
  const msg = (d) => ({ getFlag: (s, k) => d.flags?.[s]?.[k], async setFlag(s, k, v) { d.flags[s][k] = v; } });
  const flags = (i) => m.sent[i].flags["breath-and-the-veil"];
  return { C, T, knight, bandit, combat, m, msg, flags };
}

test("combat.mjs: the defender ripostes off-turn with 0 actions left, pays stamina only, once", async () => {
  const s = await riposteScene([3, 40, 50, 60, 50, 50]);
  await s.bandit.setFlag("x", "actions", { key: "c1:1", used: 2 });
  await s.C.attackWith(s.knight, sword(s.knight));
  assert.equal(s.flags(0).attack.hit, false);
  assert.equal(s.flags(0).riposte.by, s.bandit.uuid);
  assert.match(s.m.sent[0].content, /data-riposte/);
  assert.equal(s.T.actionState(s.bandit).left, 0);
  const before = s.bandit.system.resources.stamina.value;
  const dagger = s.C.weaponInHand(s.bandit);
  await s.C.takeRiposte(s.msg(s.m.sent[0]));
  assert.deepEqual(s.m.warned, []);
  const f = s.flags(1).attack;
  assert.deepEqual([f.riposte, f.target, f.hit], [true, s.knight.uuid, true]);
  assert.match(s.m.sent[1].content, /BREATH\.Fight\.Riposte</);
  assert.equal(s.T.actionState(s.bandit).used, 2);
  assert.equal(s.bandit.system.resources.stamina.value, before - dagger.system.stamina_cost);
  await s.C.takeRiposte(s.msg(s.m.sent[0]));
  assert.deepEqual(s.m.warned, ["BREATH.Fight.No.riposte_used"]);
  assert.equal(s.m.sent.length, 2);
  cleanChat(s.m);
});

test("combat.mjs: after a defence fumble the attacker ripostes without spending an action; no chain", async () => {
  const s = await riposteScene([50, 4, 50, 50, 2, 50]);
  await s.C.attackWith(s.knight, sword(s.knight));
  assert.equal(s.flags(0).riposte.by, s.knight.uuid);
  assert.equal(s.T.actionState(s.knight).left, 1);
  await s.C.takeRiposte(s.msg(s.m.sent[0]));
  assert.equal(s.m.sent.length, 2);
  assert.equal(s.T.actionState(s.knight).left, 1);
  assert.equal(s.flags(1).riposte, undefined);
  assert.ok(!/data-riposte/.test(s.m.sent[1].content));
});

test("combat.mjs: no riposte by or against a collapsed fighter, without a weapon, or after the turn", async () => {
  let s = await riposteScene([3, 40, 50]);
  await s.C.attackWith(s.knight, sword(s.knight));
  s.bandit.system.resources.zones.chest.value = 0;
  await s.C.takeRiposte(s.msg(s.m.sent[0]));
  s.bandit.system.resources.zones.chest.value = 10;
  s.knight.system.resources.zones.chest.value = 0;
  await s.C.takeRiposte(s.msg(s.m.sent[0]));
  s.knight.system.resources.zones.chest.value = 10;
  s.combat.turn = 1;
  await s.C.takeRiposte(s.msg(s.m.sent[0]));
  assert.deepEqual(s.m.warned, ["BREATH.Fight.No.collapsed", "BREATH.Fight.No.target_collapsed", "BREATH.Fight.No.riposte_expired"]);
  assert.equal(s.m.sent.length, 1);

  s = await riposteScene([3, 40, 50]);
  await s.bandit.setFlag("x", "disarmed", true);
  await s.C.attackWith(s.knight, sword(s.knight));
  assert.equal(s.flags(0).riposte, undefined);

  // the blow itself drops the fumbling defender, whether applied at once or left for the GM
  for (const foeOwner of [true, false]) {
    s = await riposteScene([90, 3, 50], { foeOwner, form: { zone: "chest", dtype: "", modifier: "0", maneuver: "" } });
    s.bandit.system.resources.zones.chest.value = 1;
    const sent = (await s.C.attackWith(s.knight, sword(s.knight))).flags["breath-and-the-veil"];
    assert.equal(sent.attack.hit, true);
    assert.equal(sent.riposte, undefined);
  }
});

test("combat.mjs: the riposte waits for the GM to apply the hit; the button is only for the riposter's owner", async () => {
  const s = await riposteScene([50, 4, 50, 60, 50, 50], { foeOwner: false });
  await s.C.attackWith(s.knight, sword(s.knight));
  const message = s.msg(s.m.sent[0]);
  await s.C.takeRiposte(message);
  assert.deepEqual(s.m.warned, ["BREATH.Fight.No.riposte_wait"]);
  await message.setFlag("breath-and-the-veil", "attack", { ...s.flags(0).attack, applied: true });

  let hook;
  globalThis.Hooks = { on: (n, fn) => { hook = fn; } };
  globalThis.HTMLElement = class {};
  try {
    s.C.registerCombatChat();
    const render = async () => {
      const btn = { removed: false, remove() { this.removed = true; }, addEventListener(n, fn) { this.click = fn; } };
      const root = Object.assign(new globalThis.HTMLElement(), { querySelector: (q) => (q === "[data-riposte]" ? btn : null) });
      hook(message, root);
      await new Promise((r) => setImmediate(r));
      return btn;
    };
    s.knight.isOwner = false;
    assert.equal((await render()).removed, true);
    s.knight.isOwner = true;
    const btn = (await render());
    assert.equal(btn.removed, false);
    await btn.click();
    assert.equal(btn.removed, true);
    assert.equal(s.flags(1).attack.riposte, true);
    assert.equal((await render()).removed, true);
  } finally { delete globalThis.Hooks; delete globalThis.HTMLElement; }
});

test("combat.mjs: the crit tier follows the knight's grip", async () => {
  let s = await riposteScene([95, 20, 50]);
  await s.C.attackWith(s.knight, sword(s.knight));
  assert.equal(s.flags(0).attack.crit, true);
  assert.equal(s.flags(0).attack.damage, 12);   // 10 x 1.5 - 3
  s = await riposteScene([95, 20, 50]);
  const shield = s.C.shieldInHand(s.knight);
  await shield.update({ "system.equipped": false, "system.location": "", "system.container_id": "" });
  s.knight.system.combat.grip = "two_hands";
  await s.C.attackWith(s.knight, sword(s.knight));
  assert.equal(s.flags(0).attack.damage, 15);   // 10 x 1.75 = 18 - 3
});
