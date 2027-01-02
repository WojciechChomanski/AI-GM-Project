import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ARMORY_MANIFEST,
  SUPPORTED_BODY_TYPES,
  resolveBodyType,
  buildLayeredFigureStack,
  resolveRowIcon,
  resolveRowItemArt,
} from "../breath-and-the-veil/module/armory-rules.mjs";
import test from "node:test";
import assert from "node:assert/strict";

import {
  ZONE_IDS,
  BASE_ZONES,
} from "../breath-and-the-veil/module/character.mjs";
import {
  ARMOR_TIERS,
  EQUIPMENT_ROWS,
  ANATOMY_ZONES,
  DEMO_FIXTURE,
  buildActorSnapshot,
  createPreviewState,
  applyPreviewChange,
  evaluatePreview,
  diffEvaluations,
  buildSavedSetRecord,
  validateSavedSet,
  restorePreviewFromSavedSet,
  savedSetScopeKey,
  classifyItemCondition,
} from "../breath-and-the-veil/module/armory-rules.mjs";
import { prepareArmoryViewModel } from "../breath-and-the-veil/module/armory.mjs";
import { evaluate as evaluateInventory } from "../breath-and-the-veil/module/inventory.mjs";

function makeZones(overrides = {}) {
  const z = {};
  for (const id of ZONE_IDS) {
    z[id] = { value: BASE_ZONES[id], max: BASE_ZONES[id], ...(overrides[id] || {}) };
  }
  return z;
}

function makeActor({
  id = "actor-1",
  uuid = "Actor.actor-1",
  isToken = false,
  name = "Ser Caldran Vael",
  race = "Human",
  gender = "Male",
  className = "Crusader_Knight",
  strength = 40,
  stamina = { value: 100, max: 100 },
  zones = makeZones(),
  items = [],
  extraHidden = {},
} = {}) {
  return {
    id,
    uuid,
    isToken,
    name,
    type: "character",
    isOwner: true,
    system: {
      attributes: { strength: { value: strength, max: 100 } },
      details: { race, gender, class_name: className, age: 30, mass: 80 },
      resources: { hp: { value: 100, max: 100 }, stamina, zones },
      combat: { grip: "two_hands", stance: "neutral", defense: "parry" },
      ...extraHidden,
    },
    items,
  };
}

function makeArmorItem({
  id = "arm-1",
  name = "Full Plate",
  tier = "Heavy_Medium",
  weight = 32.2,
  location = "body",
  coverage = ZONE_IDS,
  rating = { slashing: 14, piercing: 10, blunt: 7 },
  stamina_penalty = 10,
  durability = { value: 143, max: 143 },
} = {}) {
  return {
    id,
    name,
    type: "armor",
    system: {
      source_id: `${tier}:standard`,
      tier,
      variant: "standard",
      weight,
      location,
      equipped: location === "body",
      coverage: [...coverage],
      rating: { ...rating },
      stamina_penalty,
      durability,
      size_class: "medium",
      rules: { mobility_bonus: -6 },
    },
  };
}

test("bare actor: zero residual protection, honest fallback, no demo values leaked", () => {
  const actor = makeActor({ name: "Bare Peasant", className: "Rogue", items: [] });
  const snap = buildActorSnapshot(actor);
  const preview = createPreviewState(snap, { mode: "actor" });
  const ev = evaluatePreview(snap, preview);

  assert.equal(ev.isDemo, false);
  assert.equal(ev.anyCovered, false);
  assert.equal(ev.coverageCounts.front, 0);
  assert.equal(ev.coverageCounts.back, 0);
  assert.equal(ev.coverageCounts.total, 13);
  assert.deepEqual(ev.ratingSummary, { slashing: 0, piercing: 0, blunt: 0 });
  assert.equal(ev.load.wornMassKg, 0);
  assert.equal(ev.load.carriedKg, 0);
  assert.equal(ev.useCrusaderArt, false);

  const vm = prepareArmoryViewModel({ actor, state: { preview, navTab: "armory", stageTab: "character" } });
  assert.notEqual(vm.totals.protectionLabel, "55 / 100");
  assert.notEqual(vm.totals.weightLabel, "23.4 kg");
  assert.equal(vm.conditionData.injuries.length, 0);
  assert.equal(vm.conditionData.equipmentDamage.length, 0);
});

test("mixed tiers & front-only greaves: rear calves exposed while front shins covered", () => {
  const actor = makeActor({ items: [] });
  const snap = buildActorSnapshot(actor);
  let st = createPreviewState(snap, { mode: "actor" });
  st = applyPreviewChange(st, { type: "setRow", rowId: "breastplate", tier: "Medium_Heavy", direction: "both" });
  st = applyPreviewChange(st, { type: "setRow", rowId: "greaves", tier: "Light_Heavy", direction: "front" });

  const ev = evaluatePreview(snap, st);
  assert.equal(ev.zoneCoverage.chest.frontTier, "Medium_Heavy");
  assert.equal(ev.zoneCoverage.chest.backTier, "Medium_Heavy");
  assert.equal(ev.zoneCoverage.stomach.frontTier, "Medium_Heavy");
  assert.equal(ev.zoneCoverage.left_lower_leg.frontTier, "Light_Heavy");
  assert.equal(ev.zoneCoverage.left_lower_leg.backTier, "Unequipped");
  assert.equal(ev.zoneCoverage.right_lower_leg.frontTier, "Light_Heavy");
  assert.equal(ev.zoneCoverage.right_lower_leg.backTier, "Unequipped");
  assert.equal(ev.modularWeightUnknown, true);
  assert.match(ev.exposedSummary, /Rear calves/);
});

test("linked helmet & neck guard: front and back change together, never create new HP zones", () => {
  const actor = makeActor({ items: [] });
  const snap = buildActorSnapshot(actor);
  let st = createPreviewState(snap, { mode: "actor" });

  // Attempt to set neck_guard to front-only: must stay linked front & back!
  st = applyPreviewChange(st, { type: "setRow", rowId: "neck_guard", tier: "Medium_Light", direction: "front" });
  st = applyPreviewChange(st, { type: "setRow", rowId: "helmet", tier: "Heavy_Light", direction: "back" });
  const ev = evaluatePreview(snap, st);

  assert.equal(ev.zoneCoverage.throat.frontTier, "Medium_Light");
  assert.equal(ev.zoneCoverage.throat.backTier, "Medium_Light");
  assert.equal(ev.zoneCoverage.head.frontTier, "Heavy_Light");
  assert.equal(ev.zoneCoverage.head.backTier, "Heavy_Light");
  assert.equal(Object.keys(ev.zoneCoverage).length, 13);
  assert.equal(ANATOMY_ZONES.length, 13);
  assert.equal(snap.hp.max, 100);
});

test("carried location: body <-> backpack changes worn mass, keeps total carried mass constant, remove reduces total", () => {
  const plate = makeArmorItem({ id: "arm-1", name: "Breastplate", tier: "Medium_Heavy", weight: 12.6, location: "body", coverage: ["chest", "stomach"] });
  const pack = { id: "pack-1", name: "Traveller's Backpack", type: "gear", system: { weight: 1.5, location: "body", equipped: true, is_container: true, capacity_kg: 20, slot: "back" } };
  const actor = makeActor({ items: [plate, pack] });
  const snap = buildActorSnapshot(actor);

  const stBody = createPreviewState(snap, { mode: "actor" });
  const evBody = evaluatePreview(snap, stBody);
  assert.equal(evBody.load.wornMassKg, 14.1);
  assert.equal(evBody.load.backpackMassKg, 0);
  assert.equal(evBody.load.carriedKg, 14.1);

  const stPack = applyPreviewChange(stBody, { type: "setItemLocation", itemId: "arm-1", location: "backpack" });
  const evPack = evaluatePreview(snap, stPack);
  assert.equal(evPack.load.wornMassKg, 1.5);
  assert.equal(evPack.load.backpackMassKg, 12.6);
  assert.equal(evPack.load.carriedKg, 14.1); // unchanged, never double-counted!

  const stRemoved = applyPreviewChange(stBody, { type: "setItemLocation", itemId: "arm-1", location: "removed" });
  const evRemoved = evaluatePreview(snap, stRemoved);
  assert.equal(evRemoved.load.carriedKg, 1.5); // reduced when left behind
});

test("load thresholds & overloaded: load_bands (20/50/100%) and action_economy (50/80/100%) evaluated independently", () => {
  // Female Human STR 20 => capacity = 20 + 20 * 1.5 = 50 kg exact!
  const evalAt = (kg) => {
    const actor = makeActor({
      race: "Human",
      gender: "Female",
      strength: 20,
      items: [{ id: "g1", name: "Load", type: "gear", system: { weight: kg, location: "body", equipped: true } }],
    });
    const snap = buildActorSnapshot(actor);
    return snap.load;
  };

  // 20% boundary = 10 kg
  assert.equal(evalAt(9.9).loadBand, "light");
  assert.equal(evalAt(10.0).loadBand, "light");
  assert.equal(evalAt(10.1).loadBand, "medium");
  assert.equal(evalAt(10.1).actionEconomy.economy_band, "light"); // action_economy still light (<50%)!

  // 50% boundary = 25 kg
  assert.equal(evalAt(25.0).loadBand, "medium");
  assert.equal(evalAt(25.0).actionEconomy.economy_band, "light");
  assert.equal(evalAt(25.1).loadBand, "heavy");
  assert.equal(evalAt(25.1).actionEconomy.economy_band, "medium");

  // 80% boundary = 40 kg (action_economy only)
  assert.equal(evalAt(40.0).actionEconomy.economy_band, "medium");
  assert.equal(evalAt(40.1).actionEconomy.economy_band, "heavy");
  assert.equal(evalAt(40.1).loadBand, "heavy");

  // 100% boundary = 50 kg (overloaded placeholder)
  assert.equal(evalAt(50.0).loadBand, "heavy");
  assert.equal(evalAt(50.0).actionEconomy.economy_band, "heavy");
  assert.equal(evalAt(50.1).loadBand, "overloaded");
  assert.equal(evalAt(50.1).actionEconomy.economy_band, "overloaded");
  assert.equal(evalAt(50.1).actionEconomy.placeholder, true);
  assert.equal(evalAt(50.1).penalties.placeholder_restrictions, true);
});

test("injured actor & missing data: recorded injuries shown, missing weight & durability flagged honestly", () => {
  const zones = makeZones({
    right_lower_leg: { value: 0, max: 6 },
    left_lower_arm: { value: 1, max: 3 },
  });
  const longswordNoWeight = { id: "w1", name: "Longsword", type: "weapon", system: { source_id: "longsword", location: "body", equipped: true } };
  const armorNoDurability = makeArmorItem({ id: "a1", name: "Scale Mail", tier: "Medium_Medium", weight: 15, durability: { value: 0, max: 0 } });
  const actor = makeActor({ zones, items: [longswordNoWeight, armorNoDurability] });

  const snap = buildActorSnapshot(actor);
  assert.equal(snap.conditions.injuries.length, 2);
  assert.ok(snap.conditions.injuries.some((i) => i.zone === "right_lower_leg" && /Crippled/.test(i.status)));
  assert.equal(snap.conditions.bleedingRecorded, false); // never inferred from HP loss!
  assert.ok(snap.load.missingWeightItems.includes("Longsword"));
  assert.equal(classifyItemCondition(armorNoDurability).status, "unrecorded");
  assert.equal(snap.conditions.equipmentDamage.length, 0); // unrecorded durability != damaged!
});

test("two actors & unlinked token isolation + saved sets + stale item detection", () => {
  const plate = makeArmorItem({ id: "arm-a", name: "Full Plate", weight: 32.2 });
  const actorA = makeActor({ id: "a1", uuid: "Actor.a1", name: "Knight A", items: [plate] });
  const tokenA = makeActor({ id: "a1", uuid: "Scene.s1.Token.t1.Actor.a1", isToken: true, name: "Knight A (Token)", items: [] });
  const actorB = makeActor({ id: "b1", uuid: "Actor.b1", name: "Dwarf B", race: "Dwarf", gender: "Female", items: [] });

  const snapA = buildActorSnapshot(actorA);
  const snapTok = buildActorSnapshot(tokenA);
  const snapB = buildActorSnapshot(actorB);

  const keyA = savedSetScopeKey({ worldId: "w1", userId: "u1", actorUuid: snapA.actorUuid });
  const keyTok = savedSetScopeKey({ worldId: "w1", userId: "u1", actorUuid: snapTok.actorUuid });
  const keyB = savedSetScopeKey({ worldId: "w1", userId: "u1", actorUuid: snapB.actorUuid });
  const keyOtherUser = savedSetScopeKey({ worldId: "w1", userId: "u2", actorUuid: snapA.actorUuid });

  assert.notEqual(keyA, keyTok);
  assert.notEqual(keyA, keyB);
  assert.notEqual(keyA, keyOtherUser);

  // Save set on actorA
  let st = createPreviewState(snapA, { mode: "actor" });
  st = applyPreviewChange(st, { type: "setRow", rowId: "greaves", tier: "Light_Heavy", direction: "front" });
  const saved = buildSavedSetRecord({ name: "Front greaves test", previewState: st, snapshot: snapA, worldId: "w1", userId: "u1" });

  // Validate against actorA (valid) and against actorA after item deleted (stale!)
  assert.equal(validateSavedSet(saved, snapA).ok, true);
  const snapAWithoutPlate = buildActorSnapshot(makeActor({ id: "a1", uuid: "Actor.a1", name: "Knight A", items: [] }));
  const staleCheck = validateSavedSet(saved, snapAWithoutPlate);
  assert.equal(staleCheck.ok, false);
  assert.deepEqual(staleCheck.missingItems, ["Full Plate"]);

  // Reloading restores preview state cleanly
  const restored = restorePreviewFromSavedSet(saved, snapA);
  assert.equal(restored.rowOverrides.greaves.direction, "front");

  // Scoped view model hides actorA's saved set from tokenA, actorB and user u2
  const vmTok = prepareArmoryViewModel({ actor: tokenA, state: { preview: createPreviewState(snapTok) }, savedSets: [saved], worldId: "w1", userId: "u1" });
  assert.equal(vmTok.savedSets.length, 0);
});

test("immutability, read-only permissions & zero hidden stats", () => {
  const plate = makeArmorItem({ id: "arm-1", name: "Full Plate", weight: 32.2 });
  const actor = makeActor({
    items: [plate],
    extraHidden: {
      faith: 99, virtue: 88, piety: 77, holy_fury: 66,
      corruption: 55, stress: 44, reputation: 33, suspicion: 22, stain: 11, rule_ward: 10,
    },
  });
  const before = structuredClone(actor);

  const snap = buildActorSnapshot(actor);
  let st = createPreviewState(snap, { mode: "actor" });
  st = applyPreviewChange(st, { type: "removeAllArmor", armorItemIds: ["arm-1"] });
  st = applyPreviewChange(st, { type: "applyPreset", presetId: "Heavy_Heavy:standard" });
  const ev = evaluatePreview(snap, st);
  const baseEv = evaluatePreview(snap, createPreviewState(snap, { mode: "actor" }));
  const diff = diffEvaluations(baseEv, ev);
  const saved = buildSavedSetRecord({ name: "Siege preview", previewState: st, snapshot: snap });
  const vm = prepareArmoryViewModel({ actor, state: { preview: st }, savedSets: [saved], isReadOnlyUser: true });

  // Actor and embedded items MUST be 100% unchanged!
  assert.deepStrictEqual(actor, before);
  assert.equal(vm.isReadOnlyUser, true);
  assert.ok(diff);

  // Zero hidden stat keys anywhere in serialized outputs!
  const serialized = JSON.stringify({ snap, ev, diff, saved, vm });
  for (const forbidden of ["faith", "virtue", "piety", "holy_fury", "corruption", "stress", "reputation", "suspicion", "stain", "rule_ward"]) {
    assert.equal(new RegExp(`"${forbidden}"`, "i").test(serialized), false, `Hidden stat ${forbidden} leaked!`);
  }
});

test("demo fixture reproduces mockup values in isolation without touching real actor", () => {
  const actor = makeActor({ name: "Real Actor", race: "Elf", gender: "Female", items: [] });
  const snap = buildActorSnapshot(actor);
  const demoState = createPreviewState(snap, { mode: "demo" });
  const vmChar = prepareArmoryViewModel({ actor, state: { preview: demoState, stageTab: "character" } });
  const vmCond = prepareArmoryViewModel({ actor, state: { preview: demoState, stageTab: "condition" } });

  assert.equal(vmChar.isDemo, true);
  assert.equal(vmChar.useCrusaderArt, true);
  assert.equal(vmChar.totals.protectionLabel, "55 / 100");
  assert.equal(vmChar.totals.weightLabel, "23.4 kg");
  assert.equal(vmChar.totals.staminaLabel, "17.6 AP");
  assert.equal(vmChar.totals.frontCoverageLabel, "10 / 11");
  assert.equal(vmChar.totals.backCoverageLabel, "9 / 11");
  assert.equal(vmChar.totals.exposedSummary, "Throat, nape and calves");
  assert.equal(vmCond.conditionData.injuries[0].label, "Right calf");
  assert.equal(vmCond.conditionData.injuries[0].status, "Bleeding");
  assert.equal(vmCond.conditionData.equipmentDamage[0].label, "Left vambrace");
  assert.equal(vmCond.conditionData.equipmentDamage[0].status, "Dented");
});

test("directional actor armor, dented/bleeding only when recorded, and helmet front+back lock", () => {
  const actor = makeActor({
    items: [
      {
        id: "bp1",
        name: "Front Breastplate",
        type: "armor",
        system: {
          tier: "Medium_Heavy",
          weight: 12.6,
          coverage: ["chest", "stomach"],
          coverage_sides: { chest: "front", stomach: "front" },
          rating: { slashing: 11, piercing: 8, blunt: 5 },
          stamina_penalty: 9,
          durability: { value: 48, max: 48 },
          dented: true,
          location: "body",
        },
      },
      {
        id: "helm1",
        name: "Sallet",
        type: "armor",
        system: {
          tier: "Heavy_Light",
          weight: 3,
          coverage: ["head"],
          coverage_sides: { head: "front" },
          rating: { slashing: 12, piercing: 9, blunt: 6 },
          stamina_penalty: 0,
          durability: { value: 40, max: 40 },
          location: "body",
        },
      },
    ],
  });
  actor.system.bleeding = { right_lower_leg: true };
  const snap = buildActorSnapshot(actor);

  // Front-only breastplate covers chest front, NOT back
  assert.equal(snap.zoneCoverage.chest.front, "Medium_Heavy");
  assert.equal(snap.zoneCoverage.chest.back, "Unequipped");
  assert.equal(snap.zoneCoverage.chest.directionalSource, "directional");

  // Helmet ALWAYS covers head front AND back (Rule 1)
  assert.equal(snap.zoneCoverage.head.front, "Heavy_Light");
  assert.equal(snap.zoneCoverage.head.back, "Heavy_Light");

  // Dented and bleeding appear ONLY because the data exists on the actor/item (Rule 6)
  assert.equal(snap.conditions.bleedingRecorded, true);
  assert.ok(snap.conditions.injuries.some((i) => i.kind === "bleeding" && i.zone === "right_lower_leg"));
  assert.ok(snap.conditions.equipmentDamage.some((d) => d.status === "Dented (compromised)"));
});

// ==================== V2 LAYERED ART PACK TESTS ====================

test("v2 manifest.json matches ARMORY_MANIFEST, has exact 896x1540 canvas, [0,0] origin, draw order, and all 110 PNGs on disk", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const assetsDir = path.resolve(here, "../breath-and-the-veil/assets/armory");
  const diskManifest = JSON.parse(fs.readFileSync(path.join(assetsDir, "manifest.json"), "utf8"));

  assert.deepEqual(ARMORY_MANIFEST, diskManifest);
  assert.deepEqual(diskManifest.canvas, [896, 1540]);
  assert.deepEqual(diskManifest.origin, [0, 0]);
  assert.deepEqual(diskManifest.order, ["base", "legs", "torso", "arms", "cap"]);
  assert.deepEqual(SUPPORTED_BODY_TYPES, ["human-male", "human-female", "dwarf-male", "elf-male", "elf-female"]);

  let checked = 0;
  for (const bodyId of SUPPORTED_BODY_TYPES) {
    for (const side of ["front", "back"]) {
      const sideObj = diskManifest.bodies[bodyId][side];
      const files = [sideObj.base];
      for (const slot of ["legs", "torso", "arms", "cap"]) {
        for (const rel of Object.values(sideObj.layers[slot] || {})) {
          files.push(rel);
        }
      }
      for (const rel of files) {
        const full = path.join(assetsDir, rel);
        assert.equal(fs.existsSync(full), true, `Missing manifest PNG: ${rel}`);
        const buf = fs.readFileSync(full);
        assert.equal(buf.toString("ascii", 1, 4), "PNG", `Not a PNG: ${rel}`);
        assert.equal(buf.readUInt32BE(16), 896, `Wrong width for ${rel}`);
        assert.equal(buf.readUInt32BE(20), 1540, `Wrong height for ${rel}`);
        checked += 1;
      }
    }
  }
  assert.equal(checked, 110);

  // Old flattened mockup figure and old slot webps are removed
  assert.equal(fs.existsSync(path.join(assetsDir, "crusader-parchment.webp")), false);
  assert.equal(fs.existsSync(path.join(assetsDir, "slot-helmet.webp")), false);
});

test("v2 layered stacking: all 5 body types resolve, exact draw order, directional front/back filtering, cap linked front+back, unsupported fallback", () => {
  const cases = [
    [{ race: "Human", gender: "Male" }, "human-male"],
    [{ race: "Human", gender: "Female" }, "human-female"],
    [{ race: "Dwarf", gender: "Male" }, "dwarf-male"],
    [{ race: "Elf", gender: "Male" }, "elf-male"],
    [{ race: "Elf", gender: "Female" }, "elf-female"],
    [{ race: "Dwarf", gender: "Female" }, null],
    [{ race: "Ogre", gender: "Male" }, null],
  ];

  for (const [info, expected] of cases) {
    assert.equal(resolveBodyType(info), expected);
  }

  // Front-only legs, back-only arms, both torso, linked light-light cap
  const stack = buildLayeredFigureStack({
    bodyType: "human-male",
    rowOverrides: {
      helmet: { tier: "Light_Light", direction: "front" }, // linkedSides forces both front & back
      breastplate: { tier: "Heavy_Heavy", direction: "both" },
      pauldrons: { tier: "Medium_Medium", direction: "back" },
      greaves: { tier: "Light_Heavy", direction: "front" },
    },
  });

  assert.equal(stack.supported, true);
  assert.deepEqual(stack.canvas, { width: 896, height: 1540 });
  assert.deepEqual(stack.origin, { x: 0, y: 0 });
  assert.deepEqual(stack.front.map((l) => l.slot), ["base", "legs", "torso", "cap"]);
  assert.deepEqual(stack.back.map((l) => l.slot), ["base", "torso", "arms", "cap"]);
  assert.equal(stack.front[1].tierKey, "light-light");
  assert.equal(stack.front[2].tierKey, "heavy");
  assert.equal(stack.back[2].tierKey, "medium");
  assert.equal(stack.front[3].tierKey, "light-light");
  assert.equal(stack.back[3].tierKey, "light-light");

  // Unsupported body type falls back cleanly
  const ogreActor = makeActor({ name: "Grom", race: "Ogre", gender: "Male", items: [] });
  const ogreSnap = buildActorSnapshot(ogreActor);
  const ogrePrev = createPreviewState(ogreSnap, { mode: "actor" });
  const ogreVm = prepareArmoryViewModel({ actor: ogreActor, state: { preview: ogrePrev, navTab: "armory", stageTab: "condition" } });
  assert.equal(ogreVm.useLayeredArt, false);
  assert.equal(ogreVm.layeredFigures.supported, false);
  assert.equal(ogreVm.conditionData.hasBleeding, false);
  assert.equal(ogreVm.conditionData.hasDamagedArmor, false);

  // Icons & items resolve dynamically and stay empty when unequipped
  const here = path.dirname(fileURLToPath(import.meta.url));
  const sysRoot = path.resolve(here, "../breath-and-the-veil");
  assert.equal(resolveRowIcon("breastplate", "Unequipped"), "");
  assert.equal(resolveRowItemArt("breastplate", "Unequipped"), null);
  const heavyTorsoIcon = resolveRowIcon("breastplate", "Heavy_Heavy");
  const heavyTorsoItem = resolveRowItemArt("breastplate", "Heavy_Heavy");
  assert.ok(heavyTorsoIcon.endsWith("/icons/heavy-torso-icon.png"));
  assert.equal(fs.existsSync(path.join(sysRoot, heavyTorsoIcon.replace("systems/breath-and-the-veil/", ""))), true);
  assert.equal(fs.existsSync(path.join(sysRoot, heavyTorsoItem.front.replace("systems/breath-and-the-veil/", ""))), true);
  assert.equal(fs.existsSync(path.join(sysRoot, heavyTorsoItem.back.replace("systems/breath-and-the-veil/", ""))), true);
});

// ==================== WEIGHT CONSISTENCY WITH CANONICAL RULES ====================

const weightRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const readWeightJson = (rel) => JSON.parse(fs.readFileSync(path.join(weightRoot, rel), "utf8"));
const roundKg = (n) => Math.round(n * 100) / 100;

test("Armory armour preview weights and fixed penalties match rules/armors.json", async () => {
  const { COMPLETE_SUIT_CATALOG } = await import("../breath-and-the-veil/module/armory-rules.mjs");
  const armors = readWeightJson("rules/armors.json");
  const actor = makeActor({ items: [] });
  const snap = buildActorSnapshot(actor);
  const vm = prepareArmoryViewModel({ actor, state: { preview: createPreviewState(snap, { mode: "actor" }) } });

  assert.deepEqual(
    COMPLETE_SUIT_CATALOG.map((s) => s.id).sort(),
    ["Unarmored", ...ARMOR_TIERS.filter((t) => t.id !== "Unequipped").map((t) => t.id)]
      .map((t) => `${t}:standard`).sort(),
  );

  for (const suit of COMPLETE_SUIT_CATALOG) {
    const [tier, variant] = suit.id.split(":");
    const rule = armors[tier][variant];
    assert.equal(suit.name, rule.name, suit.id);
    assert.equal(suit.weight, rule.weight, `${suit.id} catalogue weight`);
    assert.equal(suit.stamina_penalty, rule.stamina_penalty, `${suit.id} stamina penalty`);
    assert.equal(suit.mobility_bonus, rule.mobility_bonus, `${suit.id} mobility bonus`);

    const state = applyPreviewChange(createPreviewState(snap, { mode: "actor" }), {
      type: "applyPreset", presetId: suit.id,
    });
    const ev = evaluatePreview(snap, state);
    assert.equal(ev.load.wornMassKg, rule.weight, `${suit.id} preview worn weight`);
    assert.equal(ev.load.carriedKg, rule.weight, `${suit.id} preview carried weight`);
    assert.equal(ev.staminaPenaltyTotal, rule.stamina_penalty, suit.id);
    assert.equal(ev.mobilityBonusTotal, rule.mobility_bonus, suit.id);

    // Carried-load penalties use the actual item weight, as Foundry inventory does.
    const actual = makeArmorItem({
      name: rule.name, tier: tier === "Unarmored" ? "Unequipped" : tier,
      weight: rule.weight, stamina_penalty: rule.stamina_penalty,
      coverage: rule.coverage ?? suit.coverage, rating: rule.armor_rating,
    });
    const expected = evaluateInventory(
      snap.strength, snap.gender, snap.race, [actual], [], 0, actor.system.combat.grip,
    );
    assert.equal(ev.load.loadBand, expected.tier, suit.id);
    assert.deepEqual(ev.load.penalties, expected.penalties, suit.id);
    assert.deepEqual(ev.load.actionEconomy, expected.action_economy, suit.id);

    if (tier !== "Unarmored") {
      const option = vm.presets.find((p) => p.id === suit.id);
      assert.ok(option, `${suit.id} preset option`);
      assert.ok(option.label.endsWith(`, ${rule.weight} kg)`), option.label);
    }
  }
});

test("Armory weapon and shield item sources match rules and display those weights", () => {
  const weapons = readWeightJson("rules/weapons.json");
  const shields = readWeightJson("rules/shields.json").shields;
  const csbWeapons = readWeightJson("foundry/csb/weapons_items.json");

  assert.deepEqual(
    csbWeapons.map((i) => i.system.props.weapon_id).sort(),
    Object.keys(weapons).sort(),
  );
  const items = csbWeapons.map((i) => {
    const p = i.system.props;
    assert.equal(p.weight, weapons[p.weapon_id].weight, `${p.weapon_id} compendium weight`);
    return {
      id: p.weapon_id, name: weapons[p.weapon_id].name, type: "weapon",
      system: { source_id: p.weapon_id, weight: p.weight, location: "body", equipped: true },
    };
  });

  const packDir = path.join(weightRoot, "foundry", "system", "build", "packs-src");
  const readPack = (pack) => fs.readdirSync(path.join(packDir, pack))
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(packDir, pack, f), "utf8")));

  const packedWeapons = readPack("weapons").filter((d) => d.type === "weapon");
  assert.equal(packedWeapons.length, Object.keys(weapons).length);
  for (const d of packedWeapons) {
    assert.equal(d.system.weight, weapons[d.system.source_id]?.weight, d.name);
  }

  const packedShields = readPack("gear").filter((d) => d.system?.source_file === "rules/shields.json");
  assert.deepEqual(packedShields.map((d) => d.system.source_id).sort(), Object.keys(shields).sort());
  for (const d of packedShields) {
    const rule = shields[d.system.source_id];
    assert.equal(d.system.weight, rule.weight, d.name);
    items.push({
      id: d.system.source_id, name: d.name, type: d.type,
      system: { ...d.system, location: "body", equipped: true },
    });
  }

  const packedArmor = readPack("armor").filter((d) => d.type === "armor");
  const armors = readWeightJson("rules/armors.json");
  for (const d of packedArmor) {
    assert.equal(d.system.weight, armors[d.system.tier][d.system.variant].weight, d.name);
  }

  for (const item of items) {
    const actor = makeActor({ items: [item] });
    const snap = buildActorSnapshot(actor);
    const state = createPreviewState(snap, { mode: "actor" });
    const ev = evaluatePreview(snap, state);
    assert.equal(snap.items[0].weight, item.system.weight, item.id);
    assert.equal(ev.load.carriedKg, roundKg(item.system.weight), item.id);
  }
});
