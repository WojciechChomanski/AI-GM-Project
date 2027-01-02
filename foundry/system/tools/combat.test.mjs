// node --test tools/   melee combat: pure rules (combat-rules.mjs), the built actors, and combat.mjs on a mocked Foundry.
// Needs `npm run build` first (reads build/packs-src), like system.test.mjs needs the packs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  STANCES, COMBAT_RULES, guardInfo, guardForStance, activeGuard, usesTwoHandGuards, stanceChange, defenseUsed,
  aimedPenalty, rawArmor, effectiveArmor, typeDamageMod, bestDamageType, spreadDamage, resolveAttack, damageToZones,
  combatChatHtml, CRIT_RULES, CRIT_TIERS, critTier, critDamage, isFumble, isCritical, riposteSide, roundHalfEven,
} from "../breath-and-the-veil/module/combat-rules.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, "..", "..", "..");
const rules = (f) => JSON.parse(fs.readFileSync(path.join(repo, "rules", f), "utf8").replace(/^\uFEFF/, ""));
const src = path.join(here, "..", "build", "packs-src");
const docs = (pack) => fs.readdirSync(path.join(src, pack)).map((f) => JSON.parse(fs.readFileSync(path.join(src, pack, f), "utf8"))).filter((d) => !String(d._key || "").startsWith("!folders!"));
const weapons = Object.fromEntries(docs("weapons").map((d) => [d.system.source_id, d.system]));
const armors = Object.fromEntries(docs("armor").map((d) => [d.system.source_id, d.system]));
const actors = Object.fromEntries(docs("actors").map((d) => [d.name, d]));
const HIDDEN = /^(faith|virtue|piety|holy_?fury\w*|corruption\w*|stress\w*|reputation\w*|suspicion\w*|stain\w*|rule_ward|rule_of_life|venial_stain\w*|grave_stain\w*)$/i;
const plate = [armors["Heavy_Medium.standard"]];
const padded = [armors["Light_Light.standard"]];

function hiddenKeys(node, where = "", out = []) {
  if (Array.isArray(node)) node.forEach((v, i) => hiddenKeys(v, `${where}[${i}]`, out));
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (HIDDEN.test(k) || k === "hidden" || k === "secret_traumas" || k === "gm_notes") out.push(`${where}.${k}`);
      hiddenKeys(v, `${where}.${k}`, out);
    }
  }
  return out;
}

test("constants match the rules files", () => {
  const st = rules("stances.json");
  for (const t of ["offensive", "defensive", "neutral"]) {
    const s = st[t];
    assert.equal(STANCES[t].attack, (s.attack_bonus || 0) - (s.attack_penalty || 0), t);
    assert.equal(STANCES[t].defense, (s.defense_bonus || 0) - (s.defense_penalty || 0), t);
    assert.deepEqual(STANCES[t].stamina, s.stamina_cost_modifier, t);
  }
  assert.equal(COMBAT_RULES.guard_change_stamina, rules("weapon_stances.json")._meta.guard_change.stamina_cost);
  const cr = rules("combat_rules.json");
  for (const d of ["parry", "block", "dodge"]) assert.equal(COMBAT_RULES.defense_stamina[d], cr.stamina_costs[d]);
  assert.equal(COMBAT_RULES.aimed_penalty_default, cr.aimed_penalties.default);
  for (const z of ["head", "throat", "groin"]) assert.equal(COMBAT_RULES.aimed_penalty_narrow[z], cr.aimed_penalties[z]);
  assert.deepEqual(COMBAT_RULES.spread_excluded, cr.zone_hp.spread_excluded);
  assert.deepEqual(COMBAT_RULES.spread_floor, cr.zone_hp.spread_floor);
  const dt = rules("damage_types.json");
  assert.equal(COMBAT_RULES.armor_piercing, dt.armor_piercing.value);
  assert.deepEqual(COMBAT_RULES.slashing_bonus_vs_light, dt.slashing.bonus_vs_light);
  assert.equal(COMBAT_RULES.piercing_damage_mod, dt.piercing.damage_mod);
  assert.equal(rules("shields.json").shields.heater.block_multiplier, COMBAT_RULES.default_block_multiplier);
});

test("stance buttons pick the weapon's guard of that type; swords defend best (rules/weapon_stances.json)", () => {
  const ls = weapons.longsword, mace = weapons.mace, axe = weapons.battle_axe;
  assert.equal(guardForStance(ls, "neutral"), "wrath_guard");
  assert.equal(guardForStance(ls, "offensive"), "vom_tag");
  assert.equal(guardForStance(ls, "defensive"), "half_sword");
  assert.equal(guardForStance(mace, "defensive"), "hanging_guard");
  assert.equal(guardForStance(axe, "defensive"), "low_guard");
  const def = (w) => guardInfo(w, guardForStance(w, "defensive")).defense;
  assert.deepEqual([def(ls), def(mace), def(axe)], [5, 4, 3]);
  assert.ok(def(ls) > def(mace) && def(mace) > def(axe));
  // 6 sword guards vs 3 for maces and axes ("impact weapons are heavy and less versatile", damage_types.json)
  assert.equal(ls.guards.length, 6);
  assert.equal(mace.guards.length, 3);
  // no guard set (e.g. a bow) -> generic stance numbers from stances.json
  const bow = Object.values(weapons).find((w) => !w.guard_set);
  assert.deepEqual([guardInfo(bow, "offensive").attack, guardInfo(bow, "defensive").defense], [3, 5]);
  assert.equal(guardForStance(bow, "defensive"), "defensive");
});

test("longsword: one-hand guards with a shield, the two-hand set without (combat_engine grip rule)", () => {
  const ls = weapons.longsword;
  assert.equal(usesTwoHandGuards(ls, { shieldEquipped: true, grip: "two_hands" }), false);
  assert.equal(usesTwoHandGuards(ls, { shieldEquipped: false, grip: "one_hand" }), false);
  assert.equal(usesTwoHandGuards(ls, { shieldEquipped: false, grip: "two_hands" }), true);
  assert.equal(activeGuard(ls, { stance: "neutral", twoHanded: true }).id, ls.rules.two_hand_default_guard);
  assert.ok(Object.keys(ls.rules.two_hand_guards).length === 10);
  assert.equal(activeGuard(ls, { guard: "porta_di_ferro", stance: "offensive" }).id, "porta_di_ferro");
  assert.equal(activeGuard(weapons.mace, { guard: "porta_di_ferro", stance: "offensive" }).id, "high_guard");
});

test("stance changes only at the start of your own turn, once, before attacking; 1 stamina in combat", () => {
  assert.deepEqual(stanceChange({ inCombat: false, from: "a", to: "b" }), { ok: true, cost: 0, reason: "" });
  assert.equal(stanceChange({ inCombat: true, isMyTurn: false, from: "a", to: "b" }).reason, "not_your_turn");
  assert.deepEqual(stanceChange({ inCombat: true, isMyTurn: true, from: "a", to: "b" }), { ok: true, cost: 1, reason: "" });
  assert.equal(stanceChange({ inCombat: true, isMyTurn: true, attackedThisTurn: true, from: "a", to: "b" }).reason, "already_acted");
  assert.equal(stanceChange({ inCombat: true, isMyTurn: true, changedThisTurn: true, from: "a", to: "b" }).reason, "already_changed");
  assert.equal(stanceChange({ inCombat: true, isMyTurn: false, from: "a", to: "a" }).reason, "unchanged");
});

test("block needs a shield, parry needs a weapon", () => {
  assert.equal(defenseUsed("block", { shieldEquipped: true }), "block");
  assert.equal(defenseUsed("block", { shieldEquipped: false }), "parry");
  assert.equal(defenseUsed("block", { shieldEquipped: false, hasWeapon: false }), "dodge");
  assert.equal(defenseUsed("parry", { hasWeapon: false, shieldEquipped: true }), "block");
  assert.equal(defenseUsed("dodge", {}), "dodge");
  assert.equal(defenseUsed("nonsense", {}), "parry");
});

test("armour, damage types and armour piercing (damage_types.json, combat_techniques)", () => {
  assert.equal(rawArmor(plate, "slashing"), 14);
  assert.equal(effectiveArmor(plate, "blunt", null, 5), 2);
  assert.equal(effectiveArmor(padded, "slashing", "head"), 0); // padded cloth covers the chest only
  assert.equal(typeDamageMod("slashing", 2), 2);
  assert.equal(typeDamageMod("slashing", 3), 0);
  assert.equal(typeDamageMod("piercing", 0), -1);
  assert.equal(bestDamageType(weapons.longsword, plate), "piercing");
  assert.equal(bestDamageType(weapons.longsword, []), "slashing");
  assert.equal(bestDamageType(weapons.longsword, plate, null, "slashing"), "slashing");
  assert.equal(bestDamageType(weapons.longsword, plate, null, "blunt"), "piercing"); // not a listed type: ignored
  assert.equal(aimedPenalty("head"), 40);
  assert.equal(aimedPenalty("chest"), 30);
  assert.equal(aimedPenalty(null), 0);
});

const g = (w, s) => guardInfo(w, guardForStance(w, s));
const fighter = (weapon, stance = "neutral", extra = {}) => ({ weaponSkill: 30, dexterity: 30, weapon, guard: g(weapon, stance), ...extra });

test("one attack: totals, block multiplier, hit on a tie", () => {
  const atk = fighter(weapons.longsword, "offensive");
  const foe = { dexterity: 30, guard: g(weapons.messer, "defensive"), defense: "block", shieldEquipped: true,
    blockMultiplier: 1.05, armor: padded };
  const r = resolveAttack(atk, foe, { attack: 50, defense: 60 });
  assert.equal(r.attackTotal, 50 + 30 + 3 + 3);           // roll + skill + DEX/10 + vom_tag
  assert.equal(r.defenseTotal, Math.trunc((60 + 3 + 5) * 1.05)); // half_sword +5, buckler x1.05
  assert.equal(r.defense, "block");
  assert.equal(r.hit, true);
  // longsword vs padded cloth: slashing is best (3 armour, no light bonus) vs piercing (2 armour, -1) -> 10-3=7 vs 9-2=7
  assert.equal(r.damageType, "slashing");
  assert.equal(r.damage, 7);
  assert.equal(r.attackerStamina, weapons.longsword.stamina_cost - 1);
  assert.equal(r.defenderStamina, COMBAT_RULES.defense_stamina.block - 1);
  const tie = resolveAttack(fighter(weapons.dagger), { dexterity: 30, guard: g(weapons.dagger, "neutral"), defense: "parry" },
    { attack: 40, defense: 40 + 30 });
  assert.equal(tie.attackTotal, tie.defenseTotal);
  assert.equal(tie.hit, true);
  const miss = resolveAttack(fighter(weapons.dagger), { dexterity: 30, guard: g(weapons.dagger, "neutral"), defense: "parry" },
    { attack: 1, defense: 100 });
  assert.equal(miss.hit, false);
  assert.equal(miss.damage, 0);
});

test("against full plate the mace and the axe get through, the sword does not", () => {
  const foe = { dexterity: 30, guard: g(weapons.longsword, "neutral"), defense: "parry", armor: plate };
  const through = (w) => resolveAttack(fighter(w), foe, { attack: 90, defense: 10 }).damage;
  assert.equal(through(weapons.longsword), 0);
  assert.equal(through(weapons.messer), 0);
  assert.ok(through(weapons.mace) >= 8, `mace ${through(weapons.mace)}`);
  assert.ok(through(weapons.battle_axe) > 0);
  const r = resolveAttack(fighter(weapons.mace), foe, { attack: 90, defense: 10 });
  assert.equal(r.armorPiercing, 5);
  assert.equal(r.damageType, "blunt");
  // on bare skin the sword is the better blade
  const bare = { ...foe, armor: [] };
  assert.ok(resolveAttack(fighter(weapons.longsword), bare, { attack: 90, defense: 10 }).damage
    > resolveAttack(fighter(weapons.mace), bare, { attack: 90, defense: 10 }).damage);
});

test("aimed strikes: penalty, only that zone's armour, all damage to that zone", () => {
  const foe = { dexterity: 30, guard: g(weapons.dagger, "neutral"), defense: "parry", armor: padded };
  const r = resolveAttack(fighter(weapons.longsword), foe, { attack: 90, defense: 10 }, { aimedZone: "head" });
  assert.equal(r.aimedPenalty, 40);
  assert.equal(r.attackTotal, 90 + 30 + 3 - 40);
  assert.equal(r.armor, 0);
  assert.equal(r.damage, 12); // 10 + 2 slashing on bare skin
  const zones = actors["Bandit Cutthroat"].system.resources.zones;
  assert.deepEqual(damageToZones(zones, r.damage, "head"), { head: 7 }); // never more than the zone holds
});

test("spread damage matches zone_hp rules: proportional, no throat/groin, head floors at 1", () => {
  const zones = actors["Bandit Cutthroat"].system.resources.zones;
  const out = damageToZones(zones, 20);
  assert.equal(Object.values(out).reduce((a, b) => a + b, 0), 20);
  assert.ok(!("throat" in out) && !("groin" in out));
  const cur = { chest: 20, head: 7, throat: 3 };
  assert.deepEqual(spreadDamage(cur, cur, 100), { chest: 20, head: 6 });
});

test("the chat card shows only visible numbers", () => {
  const foe = { dexterity: 30, guard: g(weapons.dagger, "neutral"), defense: "parry", armor: padded,
    virtue: 99, piety: 99, stress_level: 50, corruption_level: 9 };
  const r = resolveAttack({ ...fighter(weapons.mace), virtue: 75, faith: 60 }, foe, { attack: 90, defense: 10 });
  assert.deepEqual(hiddenKeys(r), []);
  const L = { attack: "Attack", parry: "Parry", block: "Block", dodge: "Dodge", hit: "Hit", miss: "Miss", damage: "damage",
    armor: "armour", ap: "AP", aimed: "Aim", blunt: "blunt" };
  const html = combatChatHtml({ ...r, zones: { chest: 3 } }, { attacker: "<Ser>", defender: "Bandit", weapon: "Mace",
    attackerGuard: "Middle Guard", defenderGuard: "Mezana" }, L);
  assert.match(html, /&lt;Ser&gt;/);
  assert.match(html, /Hit: <b>\d+<\/b>/);
  assert.ok(!/virtue|piety|faith|corruption|stress|reputation|breath|consecrat|smite/i.test(html.replace(/breath-combat/g, "")), html);
});

test("built actors: a legal Human male Crusader Knight and three bandits, all without hidden stats", () => {
  const k = actors["Ser Caldran Vael"];
  assert.equal(k.type, "character");
  assert.deepEqual([k.system.details.race, k.system.details.gender, k.system.details.class_name], ["Human", "Male", "Crusader_Knight"]);
  const ids = (d, type) => d.items.filter((i) => i.type === type).map((i) => i.system.source_id);
  assert.deepEqual(ids(k, "weapon").sort(), ["longsword", "mace"]);
  assert.ok(ids(k, "gear").includes("heater"));
  const inHand = k.items.find((i) => i._id === k.system.combat.weapon_in_hand);
  assert.equal(inHand.system.source_id, "longsword");
  assert.equal(inHand.system.location, "body");
  assert.equal(k.items.find((i) => i.system.source_id === "mace").system.location, "backpack");
  assert.equal(k.system.combat.grip, "one_hand"); // longsword with a heater: no two-hander with a shield
  assert.equal(k.system.combat.defense, "block");
  // no active ability: Breath/Consecrated Strike stay passive and nothing on the sheet activates them
  const cls = k.items.find((i) => i.type === "class");
  const keys = [];
  (function walk(n) { if (n && typeof n === "object") for (const [kk, v] of Object.entries(n)) { keys.push(kk); walk(v); } })(cls.system.rules);
  assert.ok(keys.includes("Consecrated_Strike"));
  assert.ok(!keys.some((kk) => /^(Smite|Divine_Surge|Divine_Smite)$/i.test(kk)), "no active holy ability keys");
  const bandits = Object.values(actors).filter((a) => a.type === "npc");
  assert.equal(bandits.length, 3);
  for (const b of bandits) {
    assert.equal(b.prototypeToken.actorLink, false, b.name);
    assert.equal(b.prototypeToken.disposition, -1, b.name);
    assert.equal(b.items.filter((i) => i.type === "weapon").length, 1, b.name);
    for (const a of b.items.filter((i) => i.type === "armor")) assert.match(a.system.tier, /^Light_/, b.name);
  }
  assert.ok(bandits.some((b) => b.system.combat.shield_equipped));
  for (const a of Object.values(actors)) assert.deepEqual(hiddenKeys(a), [], a.name);
});

// ---- combat.mjs against a mocked Foundry ------------------------------------------------------------------------
function mockActor(doc, { isOwner = true } = {}) {
  const sys = structuredClone(doc.system);
  const flags = {};
  const items = doc.items.map((d) => ({ id: d._id, type: d.type, name: d.name, img: d.img, system: structuredClone(d.system),
    async update(p) { for (const [k, v] of Object.entries(p)) setPath(this, k, v); } }));
  const coll = Object.assign([...items], { get: (id) => items.find((i) => i.id === id) });
  const a = {
    id: doc._id, name: doc.name, uuid: `Actor.${doc._id}`, isOwner, isToken: false, system: sys, items: coll, updates: [],
    async update(p) { this.updates.push(p); for (const [k, v] of Object.entries(p)) setPath(this, k, v); },
    getFlag: (s, k) => flags[k], async setFlag(s, k, v) { flags[k] = v; },
  };
  return a;
}
function setPath(obj, key, v) {
  const parts = key.split(".");
  let o = obj;
  for (const p of parts.slice(0, -1)) o = (o[p] ??= {});
  o[parts.at(-1)] = v;
}
function mockFoundry({ rolls = [50, 50], form = { zone: "", dtype: "", modifier: "0" }, targets = [], combat = null } = {}) {
  const sent = [], warned = [], infos = [];
  let i = 0;
  globalThis.game = { user: { isGM: true, targets: new Set(targets) }, combat,
    i18n: { localize: (k) => k, format: (k, d) => `${k}:${JSON.stringify(d)}` } };
  globalThis.ui = { notifications: { warn: (m) => warned.push(m), info: (m) => infos.push(m) } };
  globalThis.foundry = { applications: { api: { DialogV2: { prompt: async () => form } }, ux: { FormDataExtended: class {} } } };
  globalThis.ChatMessage = { getSpeaker: ({ actor }) => ({ alias: actor.name }), create: async (d) => { sent.push(d); return d; } };
  globalThis.Roll = class { constructor(f) { this.formula = f; } async evaluate() { this.total = rolls[i++]; return this; } };
  return { sent, warned, infos };
}

test("combat.mjs: knight attacks a targeted bandit, damage lands on the bandit's zones, stamina is spent", async () => {
  const { attackWith, combatContext } = await import("../breath-and-the-veil/module/combat.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  const m = mockFoundry({ rolls: [95, 5], targets: [{ actor: bandit, name: "Bandit 1" }] });
  const ctx = combatContext(knight);
  assert.equal(ctx.weapon.name, "Longsword");
  assert.equal(ctx.shield.name, "Heater Shield");
  assert.equal(ctx.guard.id, "wrath_guard");
  assert.deepEqual(ctx.weapons.map((w) => [w.name, w.inHand]).sort(), [["Longsword", true], ["Mace", false]]);
  const sword = knight.items.find((i) => i.system.source_id === "longsword");
  await attackWith(knight, sword);
  assert.equal(m.sent.length, 1);
  const f = m.sent[0].flags["breath-and-the-veil"].attack;
  assert.equal(f.hit, true);
  assert.ok(f.damage > 0);
  assert.equal(f.applied, true);
  const lost = Object.entries(f.zones).reduce((s, [, d]) => s + d, 0);
  assert.equal(lost, f.damage);
  const left = Object.values(bandit.system.resources.zones).reduce((s, z) => s + z.value, 0);
  assert.equal(left, 100 - f.damage);
  assert.equal(knight.system.resources.stamina.value, 110 - sword.system.stamina_cost);
  assert.equal(bandit.system.resources.stamina.value, 100 - 1); // parry 1, neutral guard 0
  assert.deepEqual(hiddenKeys(m.sent[0]), []);
  assert.ok(!/virtue|piety|faith|corruption|stress|breath\b|consecrat/i.test(m.sent[0].content.replace(/breath-combat|BREATH(\.\w+)+/g, "")));
});

test("combat.mjs: no target, wrong weapon, or a defender you do not own (GM button instead)", async () => {
  const { attackWith, drawWeapon, weaponInHand } = await import("../breath-and-the-veil/module/combat.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  let m = mockFoundry();
  const mace = knight.items.find((i) => i.system.source_id === "mace");
  await attackWith(knight, mace);
  assert.deepEqual(m.warned, ["BREATH.Fight.No.not_in_hand"]);
  await attackWith(knight, knight.items.find((i) => i.system.source_id === "longsword"));
  assert.deepEqual(m.warned.at(-1), "BREATH.Fight.No.no_target");
  assert.equal(m.sent.length, 0);
  await drawWeapon(knight, mace.id);
  assert.equal(weaponInHand(knight).id, mace.id);
  assert.equal(knight.items.find((i) => i.system.source_id === "longsword").system.location, "backpack");
  const bandit = mockActor(actors["Bandit Swordsman"], { isOwner: false });
  m = mockFoundry({ rolls: [100, 1], targets: [{ actor: bandit, name: "Bandit 3" }] });
  await attackWith(knight, mace);
  const f = m.sent[0].flags["breath-and-the-veil"].attack;
  assert.equal(f.applied, false);
  assert.match(m.sent[0].content, /data-breath-apply/);
  assert.equal(Object.values(bandit.system.resources.zones).reduce((s, z) => s + z.value, 0), 100); // untouched
});

test("combat.mjs: stance in combat waits for your turn, costs 1 stamina, and locks after you attack", async () => {
  const { setStance, attackWith, currentGuard } = await import("../breath-and-the-veil/module/combat.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Axeman"]);
  const mkCombat = (mine) => ({ id: "c1", started: true, round: 1, turn: mine ? 0 : 1,
    combatants: [{ id: "k", actorId: knight.id }, { id: "b", actorId: bandit.id }],
    get combatant() { return this.combatants[this.turn]; } });
  let m = mockFoundry({ combat: mkCombat(false) });
  await setStance(knight, { stance: "defensive" });
  assert.deepEqual(m.warned, ["BREATH.Fight.No.not_your_turn"]);
  assert.equal(currentGuard(knight).id, "wrath_guard");
  const combat = mkCombat(true);
  m = mockFoundry({ combat, rolls: [1, 100], targets: [{ actor: bandit, name: "Axeman" }] });
  await setStance(knight, { stance: "defensive" });
  assert.equal(currentGuard(knight).id, "half_sword");
  assert.equal(knight.system.combat.stance, "defensive");
  assert.equal(knight.system.resources.stamina.value, 109);
  await setStance(knight, { stance: "offensive" });
  assert.deepEqual(m.warned, ["BREATH.Fight.No.already_changed"]);
  await attackWith(knight, knight.items.find((i) => i.system.source_id === "longsword"));
  assert.equal(m.sent.length, 1);
  assert.equal(m.sent[0].flags["breath-and-the-veil"].attack.hit, false);
  combat.round = 2; // next round, own turn again: free to change once more
  await setStance(knight, { guard: "porta_di_ferro" });
  assert.equal(currentGuard(knight).id, "porta_di_ferro");
});

test("directional coverage in combat: front-only armor protects front hits and gives 0 protection against back hits", () => {
  const frontPlate = {
    rating: { slashing: 11, piercing: 8, blunt: 5 },
    coverage: ["chest", "stomach"],
    coverage_sides: { chest: "front", stomach: "front" },
  };
  const backOnly = {
    rating: { slashing: 9, piercing: 6, blunt: 4 },
    coverage: ["chest"],
    direction: "back",
  };
  const helmet = {
    rating: { slashing: 14, piercing: 10, blunt: 7 },
    coverage: ["head"],
    // Locked v1 rule: helmet always covers entire head front and back even if front is specified
    coverage_sides: { head: "front" },
  };
  const undirected = {
    rating: { slashing: 8, piercing: 6, blunt: 4 },
    coverage: ["chest"],
  };

  assert.equal(rawArmor([frontPlate], "slashing", "chest", "front"), 11);
  assert.equal(rawArmor([frontPlate], "slashing", "chest", "back"), 0);
  assert.equal(effectiveArmor([frontPlate], "slashing", "chest", 0, 0, "front"), 11);
  assert.equal(effectiveArmor([frontPlate], "slashing", "chest", 0, 0, "back"), 0);

  // Unaimed (spread) hit against front-only armor gives 0 protection from the back
  assert.equal(rawArmor([frontPlate], "slashing", null, "front"), 11);
  assert.equal(rawArmor([frontPlate], "slashing", null, "back"), 0);

  // Back-only armor protects back hits and gives 0 against front hits
  assert.equal(rawArmor([backOnly], "slashing", "chest", "back"), 9);
  assert.equal(rawArmor([backOnly], "slashing", "chest", "front"), 0);

  // Helmet always covers head front AND back
  assert.equal(rawArmor([helmet], "slashing", "head", "front"), 14);
  assert.equal(rawArmor([helmet], "slashing", "head", "back"), 14);

  // Undirected armor protects both front and back
  assert.equal(rawArmor([undirected], "slashing", "chest", "front"), 8);
  assert.equal(rawArmor([undirected], "slashing", "chest", "back"), 8);

  // Full resolveAttack comparison: front hit absorbed by frontPlate, back hit gets 0 armor
  const attacker = { weaponSkill: 60, dexterity: 40, weapon: weapons.longsword, guard: guardInfo(weapons.longsword, "wrath_guard") };
  const defender = { dexterity: 20, defense: "parry", hasWeapon: true, armor: [frontPlate] };
  const rolls = { attack: 80, defense: 10, disarm: 50 };

  const frontRes = resolveAttack(attacker, defender, rolls, { aimedZone: "chest", damageType: "slashing", hitSide: "front" });
  const backRes = resolveAttack(attacker, defender, rolls, { aimedZone: "chest", damageType: "slashing", hitSide: "back" });
  assert.equal(frontRes.hit, true);
  assert.equal(backRes.hit, true);
  assert.equal(frontRes.hitSide, "front");
  assert.equal(backRes.hitSide, "back");
  assert.equal(frontRes.armor, Math.min(frontRes.rawDamage, 11));
  assert.equal(frontRes.damage, 0);
  assert.equal(backRes.armor, 0);
  assert.ok(backRes.damage > frontRes.damage, "back hit against front-only armor must deal more damage");
});

// ---- critical hits and critical misses ---------------------------------------------------------------------------
const fightText = JSON.parse(fs.readFileSync(path.join(here, "..", "breath-and-the-veil", "lang", "en.json"), "utf8")).BREATH.Fight;
const critFoe = (extra = {}) => ({ dexterity: 30, guard: guardInfo({}, "neutral"), defense: "parry", armor: [], ...extra });
const card = (r, L = {}) => combatChatHtml(r, { attacker: "Ser", defender: "Bandit", weapon: "Longsword",
  attackerGuard: "n", defenderGuard: "n" }, { attack: "Attack", parry: "Parry", block: "Block", dodge: "Dodge", hit: "Hit",
  miss: "Miss", damage: "damage", armor: "armour", ap: "AP", aimed: "Aim", ...L });

test("crit thresholds match rules/combat_rules.json", () => {
  const cr = rules("combat_rules.json");
  assert.equal(CRIT_RULES.critical_hit_threshold, cr.critical_hit_threshold);
  assert.equal(CRIT_RULES.critical_miss_threshold, cr.critical_miss_threshold);
  assert.equal(CRIT_RULES.riposte_defense_penalty, 20);
});

test("crit: 94 is a normal hit, 95 and 100 multiply the raw damage", () => {
  const at = (n) => resolveAttack(fighter(weapons.mace), critFoe(), { attack: n, defense: 20 });
  const [a, b, c] = [at(94), at(95), at(100)];
  assert.deepEqual([a.hit, a.crit, a.damage, a.critMultiplier], [true, false, 10, 1]);
  for (const r of [b, c]) assert.deepEqual([r.hit, r.crit, r.baseRawDamage, r.rawDamage, r.damage, r.critMultiplier], [true, true, 10, 15, 15, 1.5]);
  // the natural die counts, not the total
  assert.equal(resolveAttack(fighter(weapons.mace), critFoe(), { attack: 60, defense: 20 }, { modifier: 50 }).crit, false);
  assert.equal(resolveAttack(fighter(weapons.mace), critFoe(), { attack: 95, defense: 20 }, { crits: false }).damage, 10);
});

test("crit: a 95 that does not beat the defence is a plain miss", () => {
  const r = resolveAttack(fighter(weapons.mace, "neutral", { weaponSkill: 0 }), critFoe(), { attack: 95, defense: 100 });
  assert.ok(r.attackTotal < r.defenseTotal);
  assert.deepEqual([r.hit, r.crit, r.damage, r.rawDamage], [false, false, 0, 0]);
  assert.equal(isCritical(100, false), false);
  assert.ok(!/Critical hit/.test(card(r)));
});

test("crit tiers by weapon type, grip and size class", () => {
  const m = (w, o) => critTier(typeof w === "string" ? { weapon_type: w } : w, o).multiplier;
  assert.equal(m("dagger"), 1.25);
  assert.equal(m(weapons.dagger), 1.25);
  assert.equal(m(weapons.throwing_knife), 1.25);
  for (const t of ["1H_sword", "shortsword", "1H_axe", "1H_blunt", "thrown"]) assert.deepEqual(critTier({ weapon_type: t }), { tier: "one_hand", multiplier: 1.5 }, t);
  assert.deepEqual(critTier(weapons.shortsword), { tier: "one_hand", multiplier: 1.5 });
  for (const t of ["2H_sword", "2H_axe", "2H_hammer", "polearm", "staff"]) assert.deepEqual(critTier({ weapon_type: t }), { tier: "two_hand", multiplier: 2 }, t);
  for (const t of ["ranged", "gunpowder"]) assert.deepEqual(critTier({ weapon_type: t }), { tier: "ranged", multiplier: 1.5 }, t);
  for (const t of ["improvised", "nonsense", ""]) assert.deepEqual(critTier({ weapon_type: t }), { tier: "default", multiplier: 1.5 }, t);
  // longsword grip, through the existing grip rule
  const ls = weapons.longsword;
  const grip = (o) => m(ls, { twoHanded: usesTwoHandGuards(ls, o) });
  assert.equal(grip({ shieldEquipped: true, grip: "two_hands" }), 1.5);
  assert.equal(grip({ shieldEquipped: false, grip: "one_hand" }), 1.5);
  assert.equal(grip({ shieldEquipped: false, grip: "two_hands" }), 1.75);
  assert.equal(m(weapons.mace, { twoHanded: true }), 1.5);
  // large wins over the type
  const hc = weapons.hand_cannon;
  assert.deepEqual([hc.weapon_type, hc.size_class], ["gunpowder", "large"]);
  assert.deepEqual(critTier(hc), { tier: "large", multiplier: 2 });
  assert.equal(m(weapons.ogre_branch), 2);
  assert.equal(m(weapons.ogre_mace), 2);
  assert.equal(m(weapons.greatsword, { disarmed: true }), 1.25);
  // every built weapon except the plain improvised one has a named tier
  const loose = Object.values(weapons).filter((w) => critTier(w).tier === "default").map((w) => w.source_id);
  assert.deepEqual(loose, ["improvised_club"]);
});

test("crit damage rounds once, halves to even", () => {
  assert.equal(critDamage(7, 1.5), 10);    // 10.5
  assert.equal(critDamage(9, 1.5), 14);    // 13.5
  assert.equal(critDamage(6, 1.75), 10);   // 10.5
  assert.equal(critDamage(10, 1.25), 12);  // 12.5
  assert.equal(critDamage(10, 1.75), 18);  // 17.5
  assert.equal(critDamage(0, 2), 0);
  const w = { weapon_type: "1H_blunt", base_damage: 7, damage_type: "blunt" };
  assert.equal(resolveAttack(fighter(w), critFoe(), { attack: 95, defense: 20 }).rawDamage, roundHalfEven(10.5));
});

test("crit multiplier comes before armour: the knight's longsword against Padded Cloth", () => {
  const foe = critFoe({ armor: padded });
  const plain = resolveAttack(fighter(weapons.longsword), foe, { attack: 90, defense: 20 });
  const crit = resolveAttack(fighter(weapons.longsword), foe, { attack: 95, defense: 20 });
  assert.deepEqual([plain.damageType, plain.rawDamage, plain.armor, plain.damage], ["slashing", 10, 3, 7]);
  assert.deepEqual([crit.damageType, crit.rawDamage, crit.armor, crit.damage], ["slashing", 15, 3, 12]); // after armour: 10
  const two = resolveAttack(fighter(weapons.longsword, "neutral", { twoHanded: true }), foe, { attack: 95, defense: 20 });
  assert.deepEqual([two.rawDamage, two.damage], [18, 15]);
  // armour still stops a crit it outweighs
  const wall = critFoe({ armor: [{ rating: { slashing: 40, piercing: 40, blunt: 40 }, coverage: [] }] });
  const stopped = resolveAttack(fighter(weapons.longsword), wall, { attack: 100, defense: 20 });
  assert.deepEqual([stopped.crit, stopped.damage], [true, 0]);
});

test("crit keeps the aimed penalty and the normal zone rules, and can take a zone to 0", () => {
  const r = resolveAttack(fighter(weapons.warhammer), critFoe(), { attack: 95, defense: 20 }, { aimedZone: "head" });
  assert.deepEqual([r.crit, r.aimedPenalty, r.zone], [true, 40, "head"]);
  const zones = actors["Bandit Cutthroat"].system.resources.zones;
  assert.ok(r.damage > zones.head.value);
  assert.deepEqual(damageToZones(zones, r.damage, "head"), { head: zones.head.value });
  const s = resolveAttack(fighter(weapons.mace), critFoe(), { attack: 95, defense: 20 });
  assert.equal(s.zone, null);
  assert.ok(Object.keys(damageToZones(zones, s.damage, s.zone)).length > 1);
});

test("critical miss on the attack: 5 and 1 miss and open a riposte for the defender; 6 does not", () => {
  const strong = fighter(weapons.mace, "neutral", { weaponSkill: 80 });
  for (const n of [5, 1]) {
    const r = resolveAttack(strong, critFoe(), { attack: n, defense: 20 });
    assert.ok(r.attackTotal > r.defenseTotal);
    assert.deepEqual([r.hit, r.damage, r.attackFumble, r.riposteFor], [false, 0, true, "defender"]);
  }
  const six = resolveAttack(strong, critFoe(), { attack: 6, defense: 20 });
  assert.deepEqual([six.hit, six.attackFumble, six.riposteFor], [true, false, ""]);
  assert.equal(isFumble(undefined), false);
});

test("critical miss on the defence: the attack resolves normally and the attacker may riposte", () => {
  const r = resolveAttack(fighter(weapons.mace), critFoe(), { attack: 50, defense: 5 });
  assert.deepEqual([r.hit, r.damage, r.defenseFumble, r.riposteFor], [true, 10, true, "attacker"]);
  const missed = resolveAttack(fighter(weapons.mace), critFoe(), { attack: 10, defense: 5 }, { modifier: -60 });
  assert.deepEqual([missed.hit, missed.riposteFor], [false, "attacker"]);
  assert.equal(resolveAttack(fighter(weapons.mace), critFoe(), { attack: 50, defense: 6 }).riposteFor, "");
  const both = resolveAttack(fighter(weapons.mace), critFoe(), { attack: 3, defense: 3 });
  assert.deepEqual([both.hit, both.riposteFor], [false, ""]);
  const down = resolveAttack(fighter(weapons.mace), critFoe({ collapsed: true }), { attack: 3, defense: 3 });
  assert.deepEqual([down.hit, down.attackFumble, down.defenseFumble, down.riposteFor], [true, false, false, ""]);
});

test("riposte: the fumbler defends at exactly -20; a fumble inside it opens nothing", () => {
  for (const extra of [{}, { defense: "dodge" }, { defense: "block", shieldEquipped: true, blockMultiplier: 1.1 }, { armCrippled: true }]) {
    const rolls = { attack: 50, defense: 60 };
    const a = resolveAttack(fighter(weapons.mace), critFoe(extra), rolls);
    const b = resolveAttack(fighter(weapons.mace), critFoe(extra), rolls, { riposte: true });
    assert.equal(b.defenseTotal, a.defenseTotal - 20);
    assert.deepEqual([b.riposte, b.ripostePenalty, b.attackerStamina, b.defenderStamina], [true, 20, a.attackerStamina, a.defenderStamina]);
  }
  const fa = resolveAttack(fighter(weapons.mace), critFoe(), { attack: 2, defense: 30 }, { riposte: true });
  assert.deepEqual([fa.hit, fa.attackFumble, fa.riposteFor], [false, true, ""]);
  const fd = resolveAttack(fighter(weapons.mace), critFoe(), { attack: 50, defense: 2 }, { riposte: true });
  assert.deepEqual([fd.hit, fd.defenseFumble, fd.riposteFor], [true, true, ""]);
  assert.equal(riposteSide({ attackFumble: true, riposte: true }), "");
  assert.equal(resolveAttack(fighter(weapons.mace), critFoe(), { attack: 96, defense: 30 }, { riposte: true }).crit, true);
});

test("chat card: crit, critical miss and riposte lines", () => {
  const L = { crit: fightText.Crit, critTier: fightText.CritTier, fumbleOpen: fightText.FumbleOpen, fumble: fightText.Fumble,
    fumbledBy: fightText.FumbledBy, riposteFor: fightText.RiposteFor, riposte: fightText.Riposte, ripostePen: fightText.RipostePen };
  assert.deepEqual(Object.keys(fightText.CritTier).sort(), [...CRIT_TIERS].sort());
  const run = (attack, defense, o) => resolveAttack(fighter(weapons.mace), critFoe(), { attack, defense }, o);
  for (const labels of [L, {}]) {
    assert.match(card(run(95, 20), labels), /Critical hit \u00d71\.5 \(One-handed\)<\/b>: 10 \u2192 15/);
    assert.match(card(run(3, 20), labels), /Critical miss: riposte opened<\/b> \(Ser fumbled, Bandit may riposte\)/);
    assert.match(card(run(50, 3), labels), /Bandit fumbled, Ser may riposte/);
    assert.match(card(run(50, 30, { riposte: true }), labels), /Riposte \(free, defender \u221220\)/);
    assert.match(card(run(3, 30, { riposte: true }), labels), /Critical miss: no riposte/);
  }
  assert.match(card(resolveAttack(fighter(weapons.greatsword), critFoe(), { attack: 95, defense: 20 }), L), /\u00d72\.0 \(Two-handed\)/);
});

// ---- durability v1 in combat.mjs (mocked Foundry) --------------------------------------------------------------
function mockMessage(data) {
  const flags = structuredClone(data.flags);
  return { flags, getFlag: (s, k) => flags[s]?.[k],
    async setFlag(s, k, v) { flags[s] = { ...(flags[s] || {}), [k]: structuredClone(v) }; } };
}
const wearOf = (item) => item.system.wear || null;

test("combat.mjs: a landed hit wears the attacker weapon and the defender armour; chat shows the wear", async () => {
  const { attackWith } = await import("../breath-and-the-veil/module/combat.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"]);
  const m = mockFoundry({ rolls: [90, 1], targets: [{ actor: bandit, name: "Bandit 1" }] });
  await attackWith(knight, knight.items.find((i) => i.system.source_id === "longsword"));
  const f = m.sent[0].flags["breath-and-the-veil"].attack;
  assert.equal(f.hit, true);
  assert.equal(f.applied, true);
  const sword = knight.items.find((i) => i.system.source_id === "longsword");
  assert.equal(wearOf(sword).value, 64.5);
  assert.equal(sword.system.durability, 64);
  const pad = bandit.items.find((i) => i.type === "armor");
  const zs = pad.system.zone_durability;
  assert.ok(zs && zs.chest.value < 40, JSON.stringify(zs));
  assert.equal(pad.system.durability.value, Math.round(zs.chest.value));
  assert.match(m.sent[0].content, /Weapon worn|Armour scarred/);
  assert.doesNotMatch(m.sent[0].content, /class="line wear">[^<]*[0-9]/);
});

test("combat.mjs: GM apply writes defender wear once; a second click changes nothing", async () => {
  const { attackWith, registerCombatChat } = await import("../breath-and-the-veil/module/combat.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const bandit = mockActor(actors["Bandit Cutthroat"], { isOwner: false });
  const m = mockFoundry({ rolls: [90, 1], targets: [{ actor: bandit, name: "Bandit 1" }] });
  globalThis.fromUuid = async (u) => [knight, bandit].find((a) => a.uuid === u) || null;
  await attackWith(knight, knight.items.find((i) => i.system.source_id === "longsword"));
  const pad = bandit.items.find((i) => i.type === "armor");
  assert.equal(pad.system.zone_durability, undefined);
  const sword = knight.items.find((i) => i.system.source_id === "longsword");
  assert.equal(wearOf(sword).value, 64.5);   // the attacker's own weapon wears right away
  const message = mockMessage(m.sent[0]);
  let hook;
  globalThis.Hooks = { on: (n, fn) => { hook = fn; } };
  globalThis.HTMLElement = class {};
  try {
    registerCombatChat();
    const btn = { removed: false, remove() { this.removed = true; }, addEventListener(n, fn) { this.click = fn; } };
    const root = Object.assign(new globalThis.HTMLElement(), { querySelector: (q) => (q === "[data-breath-apply]" ? btn : null) });
    hook(message, root);
    await btn.click();
    const after = structuredClone(pad.system.zone_durability);
    assert.ok(after.chest.value < 40);
    assert.equal(message.getFlag("breath-and-the-veil", "attack").applied, true);
    await btn.click();
    assert.deepEqual(pad.system.zone_durability, after);
    assert.equal(wearOf(sword).value, 64.5);
  } finally { delete globalThis.Hooks; delete globalThis.HTMLElement; delete globalThis.fromUuid; }
});

test("combat.mjs: a parry wears both weapons; a block wears the shield only", async () => {
  const { attackWith } = await import("../breath-and-the-veil/module/combat.mjs");
  const knight = mockActor(actors["Ser Caldran Vael"]);
  const swordsman = mockActor(actors["Bandit Swordsman"]);
  swordsman.system.combat.defense = "parry";
  let m = mockFoundry({ rolls: [50, 99], targets: [{ actor: swordsman, name: "Bandit 3" }] });
  await attackWith(knight, knight.items.find((i) => i.system.source_id === "longsword"));
  let f = m.sent[0].flags["breath-and-the-veil"].attack;
  assert.equal(f.hit, false);
  assert.equal(wearOf(knight.items.find((i) => i.system.source_id === "longsword")).value, 64.5);
  assert.equal(wearOf(swordsman.items.find((i) => i.system.source_id === "messer")).value, 64);
  assert.equal(wearOf(swordsman.items.find((i) => i.system.source_id === "buckler")), null);

  const s2 = mockActor(actors["Bandit Swordsman"]);
  s2.system.combat.defense = "block";
  m = mockFoundry({ rolls: [50, 99], targets: [{ actor: s2, name: "Bandit 3" }] });
  const k2 = mockActor(actors["Ser Caldran Vael"]);
  await attackWith(k2, k2.items.find((i) => i.system.source_id === "longsword"));
  f = m.sent[0].flags["breath-and-the-veil"].attack;
  assert.equal(f.hit, false);
  assert.equal(f.defense, "block");
  assert.equal(wearOf(k2.items.find((i) => i.system.source_id === "longsword")).value, 64.5);
  assert.equal(wearOf(s2.items.find((i) => i.system.source_id === "buckler")).value, 19);
  assert.equal(wearOf(s2.items.find((i) => i.system.source_id === "messer")), null);
});
