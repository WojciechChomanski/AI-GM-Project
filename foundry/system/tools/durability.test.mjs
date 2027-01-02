// node --test tools/   durability v1: permanent marks, quality, condition bands, wear per event, migration, chat, GM apply.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DURABILITY_RULES, loseDurability, repairDurability, currentMax, qualitySteps, weaponDamageAfterWear,
  armorRatingAfterWear, conditionMultiplier, perZoneArmorDurability, armorZoneState, armorWholeDurability,
  weaponWearState, shieldWearState, wornWeaponSystem, shieldBroken, wearReport, applyWearToItem, wearChatHtml,
  durabilitySummary,
} from "../breath-and-the-veil/module/durability-rules.mjs";
import { resolveAttack, effectiveArmor, damageToZones, combatChatHtml, armorCovers } from "../breath-and-the-veil/module/combat-rules.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, "..", "..", "..");
const rules = (f) => JSON.parse(fs.readFileSync(path.join(repo, "rules", f), "utf8").replace(/^\uFEFF/, ""));
const src = path.join(here, "..", "build", "packs-src");
const docs = (pack) => fs.readdirSync(path.join(src, pack)).map((f) => JSON.parse(fs.readFileSync(path.join(src, pack, f), "utf8"))).filter((d) => !String(d._key || "").startsWith("!folders!"));
const weapons = Object.fromEntries(docs("weapons").map((d) => [d.system.source_id, d.system]));
const armors = Object.fromEntries(docs("armor").map((d) => [d.system.source_id, d.system]));
const gear = Object.fromEntries(docs("gear").map((d) => [d.system.source_id, d]));
const actors = Object.fromEntries(docs("actors").map((d) => [d.name, d]));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, String(a) + " != " + String(b));

const piece = (id, sid, sys = armors[sid]) => ({ id, name: sid, type: "armor", system: structuredClone(sys) });
const weapon = (id, sid, sys = weapons[sid]) => ({ id, name: sid, type: "weapon", system: structuredClone(sys) });
const shield = (id, sid) => ({ id, name: sid, type: "gear", system: structuredClone(gear[sid].system) });
const view = (p) => ({ ...p.system, zoneDurability: armorZoneState(p.system) });

function fight(attW, defW, { defense = "parry", armor = [], rolls = [90, 10], shieldItem = null, aimed = null, twoHanded = false, skill = 60 } = {}) {
  const r = resolveAttack(
    { weaponSkill: skill, dexterity: 50, weapon: wornWeaponSystem(attW?.system) || {}, twoHanded },
    { dexterity: 40, defense, shieldEquipped: !!shieldItem && !shieldBroken(shieldItem.system), hasWeapon: !!defW,
      armor: armor.map(view) },
    { attack: rolls[0], defense: rolls[1] }, { aimedZone: aimed });
  r.zones = r.hit ? damageToZones(actors["Bandit Cutthroat"].system.resources.zones, r.damage, r.zone || r.aimedZone) : {};
  const wear = wearReport(r, { attackerWeapon: attW, defenderWeapon: defW, defenderShield: shieldItem, defenderArmor: armor },
    { covers: armorCovers });
  return { r, wear };
}

test("durability constants match rules/combat_rules.json", () => {
  const c = rules("combat_rules.json");
  assert.equal(DURABILITY_RULES.weapon_loss_per_attack, c.weapon_durability.loss_per_attack);
  assert.equal(DURABILITY_RULES.weapon_loss_on_parry, c.weapon_durability.loss_on_parry);
  assert.equal(DURABILITY_RULES.shield_loss_on_block, c.shield_system.durability_loss.on_block);
  assert.equal(DURABILITY_RULES.shield_loss_on_crit_block, c.shield_system.durability_loss.on_crit_block);
  assert.equal(DURABILITY_RULES.mark_fraction_of_current_max, c.durability.mark_fraction_of_current_max);
  assert.equal(DURABILITY_RULES.mark_loss_fraction_of_original_max, c.durability.mark_loss_fraction_of_original_max);
  assert.equal(DURABILITY_RULES.quality_step_fraction_of_original_max, c.durability.quality_step_fraction_of_original_max);
  assert.equal(DURABILITY_RULES.field_repair_cap, c.durability.field_repair_cap);
});

test("marks: 100 -> 95 after 30 lost; the counter carries across repair; destroyed at 0", () => {
  let s = { value: 100, original_max: 100, marks: 0, counter: 0 };
  let x = loseDurability(s, 29);
  assert.equal(x.marks, 0);
  x = loseDurability(x.state, 1);
  assert.equal(x.marks, 1);
  assert.equal(x.state.max, 95);
  assert.equal(x.state.value, 70);
  // repair restores up to the current max only; the new 100% is 95
  const rep = repairDurability(x.state, 100, { field: false });
  assert.equal(rep.value, 95);
  // next mark at 30% of 95 = 28.5
  let y = loseDurability(rep, 28);
  assert.equal(y.marks, 0);
  y = loseDurability(y.state, 0.5);
  assert.equal(y.marks, 1);
  assert.equal(y.state.max, 90);
  // counter carries across a repair: 10 lost, repair, 20 more -> mark
  let c = loseDurability({ value: 100, original_max: 100, marks: 0, counter: 0 }, 10).state;
  c = repairDurability(c, 50, { field: false });
  assert.equal(c.counter, 10);
  c = loseDurability(c, 20);
  assert.equal(c.marks, 1);
  // field repair: more than half missing stops at 85% of the current max
  const f = repairDurability({ value: 10, original_max: 100, marks: 0, counter: 0 }, 100);
  near(f.value, 85);
  // destroyed once the current max reaches 0 (20 marks)
  let d = { value: 100, original_max: 100, marks: 0, counter: 0 };
  for (let i = 0; i < 400 && currentMax(d) > 0; i++) d = loseDurability(d, 1).state && { ...loseDurability(d, 1).state };
  // losing 1 at a time stops counting once value is 0, so drain in repairs
  d = { value: 100, original_max: 100, marks: 0, counter: 0 };
  let guard = 0;
  while (currentMax(d) > 0 && guard++ < 1000) {
    d = loseDurability(d, Math.min(d.value, 5)).state;
    if (d.value <= 0 && currentMax(d) > 0) d = repairDurability(d, 1000, { field: false });
  }
  assert.equal(currentMax(d), 0);
  assert.equal(d.value, 0);
});

test("quality steps: weapon damage and armour rating", () => {
  const s = (marks) => ({ value: 1, original_max: 100, marks, counter: 0 });
  assert.equal(qualitySteps(s(0)), 0);
  assert.equal(qualitySteps(s(1)), 0);
  assert.equal(qualitySteps(s(2)), 1);
  assert.equal(qualitySteps(s(4)), 2);
  assert.equal(weaponDamageAfterWear(10, 1), 9);    // longsword: 1 per 10 base
  assert.equal(weaponDamageAfterWear(6, 1), 5);     // dagger: at least 1 per step
  assert.equal(weaponDamageAfterWear(18, 1), 16);   // 1.8 -> 2
  assert.equal(weaponDamageAfterWear(6, 20), 1);    // never below 1 while not broken
  assert.equal(weaponDamageAfterWear(10, 0, true), 0);
  assert.equal(armorRatingAfterWear(14, 1), 13);
  assert.equal(armorRatingAfterWear(1, 3), 0);
});

test("condition bands", () => {
  assert.equal(conditionMultiplier(11, 11), 1);
  assert.equal(conditionMultiplier(8.25, 11), 1);
  assert.equal(conditionMultiplier(8, 11), 0.75);
  assert.equal(conditionMultiplier(5.5, 11), 0.75);
  assert.equal(conditionMultiplier(5, 11), 0.5);
  assert.equal(conditionMultiplier(2, 11), 0.25);
  assert.equal(conditionMultiplier(0, 11), 0);
});

test("lazy migration from old data; per-zone split is by standard zone HP (Option B)", () => {
  const fp = armors["Heavy_Medium.standard"];
  assert.equal(fp.coverage.length, 13);
  const split = perZoneArmorDurability(143, fp.coverage);
  near(split.chest, 28.6);
  near(split.left_upper_leg, 143 * 13 / 100);
  near(split.left_lower_arm, 143 * 3 / 100);
  near(Object.values(split).reduce((a, b) => a + b, 0), 143);
  const rc = armors["Light_Medium.standard"];
  const rs = perZoneArmorDurability(rc.durability.max, rc.coverage);
  near(rs.chest, 50 * 20 / 32);
  near(Object.values(rs).reduce((a, b) => a + b, 0), 50);
  assert.deepEqual(perZoneArmorDurability(40, ["chest"]), { chest: 40 });
  const zs = armorZoneState(fp);
  assert.equal(Object.keys(zs).length, 13);
  assert.deepEqual(zs.chest, { value: 28.6, max: 28.6, original_max: 28.6, marks: 0, counter: 0 });
  assert.deepEqual(armorWholeDurability(zs), { value: 143, max: 143 });
  const worn = armorZoneState({ ...fp, durability: { value: 71, max: 143 } });
  near(worn.chest.value, 28.6 * 71 / 143, 1e-4);
  near(worn.left_lower_arm.value, 143 * 3 / 100 * 71 / 143, 1e-4);
  assert.deepEqual(weaponWearState(weapons.longsword), { value: 65, max: 65, original_max: 65, marks: 0, counter: 0 });
  assert.equal(weaponWearState({ durability: 0 }), null);
  const heater = gear.heater.system;
  assert.equal(shieldWearState(heater).original_max, heater.rules.durability);
  // new fields win over old ones
  const w = weaponWearState({ durability: 65, wear: { value: 40, original_max: 65, marks: 1, counter: 2 } });
  assert.equal(w.value, 40);
  near(w.max, 61.75);
});

test("a fresh armour suit gives identical protection to before", () => {
  for (const sid of Object.keys(armors)) {
    const fresh = { ...armors[sid], zoneDurability: armorZoneState(armors[sid]) };
    for (const z of [null, "chest", "head", "left_lower_arm"]) {
      for (const t of ["slashing", "piercing", "blunt"]) {
        for (const ap of [0, 5]) {
          assert.equal(effectiveArmor([fresh], t, z, ap), effectiveArmor([armors[sid]], t, z, ap), sid + " " + z + " " + t);
        }
      }
    }
  }
});

test("worn armour: condition band and quality reduce the rating; a broken zone gives nothing", () => {
  const fp = piece("fp", "Heavy_Medium.standard");
  const zs = armorZoneState(fp.system);
  zs.chest = { ...zs.chest, value: 13 };          // 13/28.6 -> x0.5 (below 50%)
  assert.equal(effectiveArmor([{ ...fp.system, zoneDurability: zs }], "slashing", "chest"), 7);
  zs.chest = { ...zs.chest, value: 0 };
  assert.equal(effectiveArmor([{ ...fp.system, zoneDurability: zs }], "slashing", "chest"), 0);
  zs.chest = { ...zs.chest, value: 28.6, marks: 2 };
  assert.equal(effectiveArmor([{ ...fp.system, zoneDurability: zs }], "slashing", "chest"), 13);
});

test("aimed wear hits one zone only; armour-piercing x2; the weapon loses 0.5", () => {
  const fp = piece("fp", "Heavy_Medium.standard");
  const sword = weapon("ls", "longsword");
  let { r, wear } = fight(sword, null, { armor: [fp], aimed: "chest" });
  assert.equal(r.hit, true);
  const arm = wear.defender.filter((e) => e.kind === "armor");
  assert.deepEqual(arm.map((e) => e.zone), ["chest"]);
  assert.equal(arm[0].loss, Math.max(1, Math.trunc(r.rawDamage * 0.2)));
  assert.equal(wear.attacker[0].loss, 0.5);
  const axe = weapon("ax", "battle_axe");
  ({ r, wear } = fight(axe, null, { armor: [fp], aimed: "chest" }));
  const a2 = wear.defender.find((e) => e.kind === "armor");
  assert.equal(a2.loss, Math.max(1, Math.trunc(r.rawDamage * 0.2)) * 2);
});

test("spread wear is shared over the hit zones in proportion, with fractions, not chest-only", () => {
  const fp = piece("fp", "Heavy_Medium.standard");
  const dagger = weapon("dg", "dagger");
  const { r, wear } = fight(dagger, null, { armor: [fp] });
  assert.equal(r.hit, true);
  assert.equal(r.aimedZone, null);
  const arm = wear.defender.filter((e) => e.kind === "armor");
  assert.ok(arm.length > 3, "spread over several zones");
  const total = arm.reduce((s, e) => s + e.loss, 0);
  near(total, Math.max(1, Math.trunc(r.armor * 0.2)) * (r.armor > 0 ? 1 : 0), 1e-4);
  const chest = arm.find((e) => e.zone === "chest");
  const head = arm.find((e) => e.zone === "head");
  assert.ok(chest.loss < total);
  near(chest.loss / head.loss, 20 / 7, 1e-3);
  assert.ok(!arm.some((e) => e.zone === "throat" || e.zone === "groin"));
  // ten dagger spread hits: every covered spread zone wears, the chest is not singled out
  let state = armorZoneState(fp.system);
  for (let i = 0; i < 10; i++) {
    const f = fight(dagger, null, { armor: [{ ...fp, system: { ...fp.system, zone_durability: state } }] });
    const item = { ...fp, system: { ...fp.system, zone_durability: state } };
    const u = applyWearToItem(item, f.wear.defender).update;
    if (u) state = u["system.zone_durability"];
  }
  const wornZones = Object.entries(state).filter(([, s]) => s.value < s.original_max).map(([z]) => z);
  assert.ok(wornZones.length >= 8, wornZones.join(","));
  assert.ok(state.chest.value > 11 - 10, "chest lost less than one point per hit");
});

test("parry wears both weapons: 0.5 attacker, 1.0 defender", () => {
  const { r, wear } = fight(weapon("ls", "longsword"), weapon("ms", "messer"), { defense: "parry", rolls: [5 + 1, 99] });
  assert.equal(r.hit, false);
  assert.equal(r.defense, "parry");
  assert.equal(wear.attacker[0].loss, 0.5);
  assert.equal(wear.defender[0].loss, 1);
  assert.equal(wear.defender[0].kind, "weapon");
});

test("block wears the attacker weapon 0.5 and the shield 1 (2 on a crit block), not the defender weapon", () => {
  const buckler = shield("bk", "buckler");
  let { r, wear } = fight(weapon("ls", "longsword"), weapon("ms", "messer"), { defense: "block", rolls: [6, 99], shieldItem: buckler });
  assert.equal(r.hit, false);
  assert.equal(r.defense, "block");
  assert.equal(wear.attacker[0].loss, 0.5);
  assert.deepEqual(wear.defender.map((e) => [e.kind, e.loss]), [["shield", 1]]);
  ({ r, wear } = fight(weapon("ls", "longsword"), weapon("ms", "messer"), { defense: "block", rolls: [96, 99], shieldItem: buckler, skill: 0 }));
  assert.equal(r.hit, false);
  assert.deepEqual(wear.defender.map((e) => [e.kind, e.loss]), [["shield", 2]]);
});

test("dodge and miss wear nothing", () => {
  let { r, wear } = fight(weapon("ls", "longsword"), weapon("ms", "messer"), { defense: "dodge", rolls: [6, 99] });
  assert.equal(r.hit, false);
  assert.deepEqual(wear, { attacker: [], defender: [] });
  ({ r, wear } = fight(weapon("ls", "longsword"), weapon("ms", "messer"), { defense: "dodge", rolls: [1, 99] }));
  assert.deepEqual(wear, { attacker: [], defender: [] });
});

test("a hit through a failed defence wears the attacker weapon and the armour, not the defender's weapon or shield", () => {
  const pad = piece("pc", "Light_Light.standard");
  const { r, wear } = fight(weapon("ls", "longsword"), weapon("ms", "messer"), { defense: "parry", rolls: [99, 1], armor: [pad] });
  assert.equal(r.hit, true);
  assert.equal(wear.attacker[0].loss, 0.5);
  assert.ok(!wear.defender.some((e) => e.kind === "weapon" || e.kind === "shield"));
});

test("a broken weapon does no weapon damage; a broken shield can't block", () => {
  const broken = weapon("ls", "longsword");
  broken.system.wear = { value: 0, original_max: 65, marks: 0, counter: 0 };
  const { r, wear } = fight(broken, null, { rolls: [99, 1] });
  assert.equal(r.hit, true);
  assert.equal(r.rawDamage, 0);
  assert.equal(r.damage, 0);
  assert.ok(!wear.defender.some((e) => e.kind === "armor"));
  const bs = shield("bk", "buckler");
  bs.system.wear = { value: 0, original_max: 20, marks: 0, counter: 0 };
  assert.equal(shieldBroken(bs.system), true);
  const f = fight(weapon("ls", "longsword"), weapon("ms", "messer"), { defense: "block", rolls: [6, 99], shieldItem: bs });
  assert.equal(f.r.defense, "parry");
});

test("quality lowers weapon damage in the attack", () => {
  const w = weapon("ls", "longsword");
  w.system.wear = { value: 50, original_max: 65, marks: 2, counter: 0 };
  const fresh = fight(weapon("ls", "longsword"), null, { rolls: [90, 1] }).r;
  const worn = fight(w, null, { rolls: [90, 1] }).r;
  assert.equal(worn.baseRawDamage, fresh.baseRawDamage - 1);
});

test("marks and breaking show on the wear entries; chat line is compact", () => {
  const s = { value: 1, original_max: 100, marks: 0, counter: 29.5 };
  const x = loseDurability(s, 0.5);
  assert.equal(x.marks, 1);
  const html = wearChatHtml({ attacker: [{ kind: "weapon", name: "Longsword", zone: null, loss: 0.5, before: 65, after: 64.5, marks: 0 }],
    defender: [{ kind: "armor", name: "Full Plate", zone: "chest", loss: 1, before: 11, after: 10, marks: 1 }] });
  assert.match(html, /Wear: Longsword −0.5 \(65 → 64.5\) &middot; Full Plate chest −1 \(11 → 10\)/);
  assert.match(html, /Full Plate chest takes a permanent mark/);
  const card = combatChatHtml({ hit: false, defense: "dodge", attackRoll: 1, defenseRoll: 1, wear: { attacker: [], defender: [] } },
    { attacker: "A", defender: "B", weapon: "W", attackerGuard: "g", defenderGuard: "g" }, { dodge: "Dodge", miss: "Miss", attack: "Attack" });
  assert.ok(!/Wear/.test(card));
});

test("durability summary for sheets", () => {
  const fp = piece("fp", "Heavy_Medium.standard");
  assert.equal(durabilitySummary(fp).zones.length, 13);
  assert.equal(durabilitySummary(weapon("ls", "longsword")).value, 65);
  assert.equal(durabilitySummary(shield("hs", "heater")).kind, "shield");
});

test("public chat card has no durability numbers and keeps an aimed hit-location phrase", () => {
  const wear = {
    attacker: [{ kind: "weapon", name: "Longsword", zone: null, loss: 0.5, before: 65, after: 64.5, max: 65, marks: 0 }],
    defender: [
      { kind: "armor", name: "Full Plate", zone: "left_upper_leg", loss: 0.43, before: 28.17, after: 27.75, max: 28.6, marks: 0 },
      { kind: "shield", name: "Heater Shield", zone: null, loss: 1, before: 20, after: 19, max: 20, marks: 1 },
    ],
  };
  const html = combatChatHtml({
    hit: true, defense: "block", attackRoll: 80, defenseRoll: 20, attackTotal: 90, defenseTotal: 40,
    damage: 4, rawDamage: 8, armor: 4, damageType: "slashing", aimedZone: "left_upper_leg", aimedPenalty: 30,
    zones: { left_upper_leg: 4 }, wear,
  }, { attacker: "Ser", defender: "Bandit", weapon: "Longsword", attackerGuard: "g", defenderGuard: "g",
    zoneLabels: { left_upper_leg: "L Thigh" } },
  { attack: "Attack", block: "Block", hit: "Hit", damage: "damage", armor: "armour", aimed: "Aim", slashing: "slashing" });
  assert.match(html, /The blow bites into the left thigh\./);
  assert.match(html, /Weapon worn/);
  assert.match(html, /Armour scarred/);
  assert.match(html, /Shield cracked/);
  assert.doesNotMatch(html, /Wear:/);
  assert.doesNotMatch(html, /64\.5|28\.17|27\.75|−0\.5|−0\.43/);
  const detail = wearChatHtml(wear);
  assert.match(detail, /Wear: Longsword/);
  assert.match(detail, /64\.5/);
});
