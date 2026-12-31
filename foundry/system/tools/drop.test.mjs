// node --test tools/   (after `npm run build`)
// v0.5.3: class / race / gender drops apply starting values; art in the built packs resolves.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  planIdentityDrop, keepDamageShare, computeCharacter, isHiddenStat, isCrusaderLine, ATTRIBUTES,
} from "../breath-and-the-veil/module/character.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const sys = path.join(here, "..", "breath-and-the-veil");
const src = path.join(here, "..", "build", "packs-src");

function loadPack(name) {
  const dir = path.join(src, name);
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
}
const bySource = (docs, id) => docs.find((d) => d.system?.source_id === id || d.name === id);
const races = loadPack("races");
const genders = loadPack("genders");
const classes = loadPack("classes");

let seq = 0;
/** Minimal actor: embedded items plus resources, driven only through planIdentityDrop. */
function newActor() {
  return { items: [], resources: null };
}

function drop(actor, incoming) {
  const plan = planIdentityDrop({ items: actor.items, incoming, raceDocs: races });
  if (!plan.ok) return plan;
  actor.items = actor.items.filter((i) => !plan.removeIds.includes(i.id));
  for (const d of plan.addRace) actor.items.push({ ...structuredClone(d), id: "auto" + (++seq) });
  if (!actor.items.includes(incoming)) actor.items.push({ ...structuredClone(incoming), id: "drop" + (++seq) });
  const kept = keepDamageShare(actor.resources, plan.computed);
  actor.resources = { zones: kept.zones, hp: kept.hp, stamina: kept.stamina };
  actor.computed = plan.computed;
  return plan;
}

function snapshot(actor) {
  const c = actor.computed;
  return JSON.stringify({
    details: c.details, attributes: c.attributes, resources: actor.resources, inventory: c.inventory,
    skills: c.skills, items: actor.items.map((i) => [i.type, i.system.source_id]).sort(),
  });
}

const R = (id) => bySource(races, id);
const G = (id) => bySource(genders, id);
const C = (id) => bySource(classes, id);

test("gender drop 'Human Male' on a fresh character sets Human Male starting stats, caps, HP and stamina", () => {
  const a = newActor();
  const p = drop(a, G("Human_Male"));
  assert.equal(p.ok, true);
  assert.ok(a.items.some((i) => i.type === "race" && i.system.source_id === "Human"), "Human race item added");
  const st = G("Human_Male").system.rules.starting_stats;
  for (const k of ATTRIBUTES) {
    assert.equal(a.computed.attributes[k].value, st[k], k);
    assert.equal(a.computed.attributes[k].max, G("Human_Male").system.rules.max_stats[k], k + " cap");
  }
  assert.equal(a.computed.attributes.strength.value, 35);
  assert.equal(a.resources.hp.max, 100);
  assert.equal(a.resources.stamina.max, 100);
  assert.equal(a.computed.details.race, "Human");
  assert.equal(a.computed.details.gender, "Male");
});

test("race drop plus gender drop, and Dwarf Male gets the dwarf hp and stamina bonuses", () => {
  const a = newActor();
  assert.equal(drop(a, R("Dwarf")).ok, true);
  assert.equal(drop(a, G("Dwarf_Male")).ok, true);
  const st = G("Dwarf_Male").system.rules.starting_stats;
  assert.equal(a.computed.attributes.strength.value, st.strength);
  assert.equal(a.computed.attributes.toughness.value, st.toughness);
  assert.equal(a.resources.hp.max, 120); // +20% hp_bonus
  assert.equal(a.resources.stamina.max, 115); // +15 stamina_bonus
  const o = newActor();
  drop(o, G("Ogre_Male"));
  assert.equal(o.resources.hp.max, 200);
  assert.equal(o.resources.stamina.max, 600);
});

test("class drop applies the class values from the class file", () => {
  const a = newActor();
  drop(a, G("Human_Male"));
  const p = drop(a, C("Crusader_Knight"));
  assert.equal(p.ok, true);
  assert.equal(a.computed.attributes.strength.value, 47); // 35 + 12
  assert.equal(a.computed.attributes.strength.max, 50);
  assert.equal(a.resources.hp.max, 115); // +15% hp
  assert.equal(a.resources.stamina.max, 110); // +10 stamina_max_flat
  assert.equal(a.computed.details.class_name, "Crusader_Knight");
  const k = newActor();
  drop(k, G("Human_Male"));
  drop(k, C("Knight"));
  assert.ok(k.computed.skills.some((s) => s.source_id === "riding" && s.rank === 1));
});

test("Crusader Knight and Holy Judge are refused for Human Female, Dwarf Male and Elf Male", () => {
  for (const cls of ["Crusader_Knight", "Holy_Judge"]) {
    for (const g of ["Human_Female", "Dwarf_Male", "Elf_Male"]) {
      const a = newActor();
      drop(a, G(g));
      const before = snapshot(a);
      const p = drop(a, C(cls));
      assert.equal(p.ok, false, cls + " on " + g);
      assert.ok(p.reasons.length, "refusal reason");
      assert.equal(snapshot(a), before, "refused drop changes nothing");
      assert.ok(!a.items.some((i) => i.type === "class"));
    }
  }
  assert.equal(isCrusaderLine(C("Holy_Judge")), true);
  assert.equal(isCrusaderLine(C("Crusader_Knight")), true);
  assert.equal(isCrusaderLine(C("Knight")), false);
});

test("Crusader line stays Human Male even if the class item lost its locks", () => {
  const bare = structuredClone(C("Crusader_Knight"));
  bare.system.allowed_races = [];
  bare.system.allowed_genders = [];
  for (const k of ["race_lock", "gender_lock", "restrictions"]) delete bare.system.rules[k];
  const a = newActor();
  drop(a, G("Elf_Male"));
  const p = planIdentityDrop({ items: a.items, incoming: bare, raceDocs: races });
  assert.equal(p.ok, false);
  assert.match(p.reasons.join(" "), /Human Male only/);
});

test("a class dropped before race and gender is still refused (existing rule)", () => {
  const a = newActor();
  const p = drop(a, C("Crusader_Knight"));
  assert.equal(p.ok, false);
  assert.match(p.reasons.join(" "), /Race and a Gender/);
});

test("male classes get no active magic: drops create no ability or spell items", () => {
  for (const [g, cls] of [["Human_Male", "Crusader_Knight"], ["Human_Male", "Knight"], ["Human_Male", "Holy_Judge"],
    ["Human_Male", "Warrior"], ["Human_Male", "Rogue"], ["Human_Male", "Outlaw_Mercenary_Warrior"],
    ["Dwarf_Male", "Stonewarden"], ["Elf_Male", "Warrior"]]) {
    const a = newActor();
    drop(a, G(g));
    assert.equal(drop(a, C(cls)).ok, true, cls);
    const types = new Set(a.items.map((i) => i.type));
    for (const t of types) assert.ok(["race", "gender", "class"].includes(t), cls + " created " + t);
  }
});

test("hidden stats never reach the computed character or the actor patch", () => {
  const a = newActor();
  drop(a, G("Human_Male"));
  drop(a, C("Crusader_Knight"));
  const blob = JSON.stringify(a.computed).toLowerCase();
  for (const w of ["faith", "virtue", "piety", "holy_fury", "corruption", "stress", "reputation", "suspicion", "stain", "rule_ward"]) {
    assert.equal(blob.includes('"' + w), false, w);
    assert.equal(isHiddenStat(w), true, w + " recognised as hidden");
  }
  for (const k of Object.keys(a.computed.attributes)) assert.ok(ATTRIBUTES.includes(k), k);
  const sheet = fs.readFileSync(path.join(sys, "templates", "actor-sheet.hbs"), "utf8").toLowerCase();
  for (const w of ["faith", "virtue", "piety", "holy_fury", "holyfury", "corruption", "stress", "reputation", "suspicion", "stain", "rule_ward"]) {
    assert.equal(sheet.includes(w), false, "sheet mentions " + w);
  }
  const data = fs.readFileSync(path.join(sys, "module", "data.mjs"), "utf8").toLowerCase();
  for (const w of ["virtue", "piety", "holy_fury", "suspicion", "rule_ward"]) assert.equal(data.includes(w + ":"), false, w);
});

test("re-dropping the same items is idempotent", () => {
  const a = newActor();
  drop(a, G("Human_Male"));
  drop(a, C("Crusader_Knight"));
  const once = snapshot(a);
  drop(a, G("Human_Male"));
  drop(a, R("Human"));
  drop(a, C("Crusader_Knight"));
  drop(a, C("Crusader_Knight"));
  assert.equal(snapshot(a), once);
  assert.equal(a.items.filter((i) => i.type === "class").length, 1);
  assert.equal(a.items.filter((i) => i.type === "race").length, 1);
  assert.equal(a.items.filter((i) => i.type === "gender").length, 1);
});

test("drop order does not matter once race, gender and class are all present", () => {
  const orders = [
    [G("Human_Male"), R("Human"), C("Crusader_Knight")],
    [R("Human"), G("Human_Male"), C("Crusader_Knight")],
    [R("Human"), G("Human_Male"), C("Knight"), C("Crusader_Knight")],
  ];
  const snaps = orders.map((seqDrops) => {
    const a = newActor();
    for (const d of seqDrops) assert.equal(drop(a, d).ok, true, d.name);
    return snapshot(a);
  });
  for (const s of snaps) assert.equal(s, snaps[0]);
});

test("changing gender to another race swaps the race item and recomputes from base", () => {
  const a = newActor();
  drop(a, G("Human_Male"));
  drop(a, G("Dwarf_Male"));
  assert.equal(a.computed.details.race, "Dwarf");
  assert.equal(a.items.filter((i) => i.type === "race").length, 1);
  assert.equal(a.resources.hp.max, 120);
  const b = newActor();
  drop(b, G("Dwarf_Male"));
  assert.equal(snapshot(a), snapshot(b));
});

test("wounded characters keep their damage share when identity is re-applied; unwounded go to full", () => {
  const fresh = computeCharacter({ raceItem: R("Human"), genderItem: G("Human_Male"), classItem: C("Crusader_Knight") });
  const full = keepDamageShare(null, fresh);
  assert.equal(full.hp.value, 115);
  const previous = { zones: Object.fromEntries(Object.entries(fresh.resources.zones).map(([z, v]) => [z, { ...v }])),
    stamina: { value: 110, max: 110 } };
  previous.zones.chest = { value: 12, max: 24 }; // half
  const dwarfKnight = computeCharacter({ raceItem: R("Human"), genderItem: G("Human_Male"), classItem: C("Crusader_Knight") });
  const kept = keepDamageShare(previous, dwarfKnight);
  assert.equal(kept.zones.chest.value, 12);
  assert.equal(kept.zones.head.value, kept.zones.head.max);
  assert.equal(kept.stamina.value, 110);
  previous.stamina = { value: 55, max: 110 };
  assert.equal(keepDamageShare(previous, dwarfKnight).stamina.value, 55);
});

test("every img and token texture in the built packs resolves to a shipped file or a Foundry core icon", () => {
  const missing = [];
  let checked = 0;
  const check = (p, where) => {
    if (!p) return;
    checked++;
    if (p.startsWith("icons/")) return; // Foundry core icons
    assert.ok(p.startsWith("systems/breath-and-the-veil/"), where + " unexpected path " + p);
    const f = path.join(sys, p.slice("systems/breath-and-the-veil/".length));
    if (!fs.existsSync(f) || fs.statSync(f).size === 0) missing.push(where + " -> " + p);
  };
  for (const pack of fs.readdirSync(src)) {
    for (const f of fs.readdirSync(path.join(src, pack)).filter((x) => x.endsWith(".json"))) {
      const d = JSON.parse(fs.readFileSync(path.join(src, pack, f), "utf8"));
      const where = pack + "/" + d.name;
      check(d.img, where);
      check(d.prototypeToken?.texture?.src, where + " token");
      check(d.background?.src, where + " background");
      for (const it of d.items || []) check(it.img, where + " / " + it.name);
    }
  }
  assert.ok(checked > 200, "checked " + checked);
  assert.deepEqual(missing, []);
});

test("newly wired icons: Throwing Knife and Wheellock Pistol", () => {
  const w = loadPack("weapons");
  assert.equal(bySource(w, "throwing_knife").img, "systems/breath-and-the-veil/assets/icons/items/weapons/throwing_knife.webp");
  assert.equal(bySource(w, "wheellock_pistol").img, "systems/breath-and-the-veil/assets/icons/items/weapons/wheellock_pistol.webp");
});
