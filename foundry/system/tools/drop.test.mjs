// node --test tools/   (after `npm run build`)
// v0.5.4: class / race / gender drops apply starting values; pending class hold; skill sync; active magic canon; real art > 1 KB.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  planIdentityDrop, planSkillSync, keepDamageShare, computeCharacter, isHiddenStat, isCrusaderLine,
  canUseActiveMagic, isPendingClass, FLAG_SCOPE, CLASS_SKILL_SOURCE, ACTIVE_MAGIC_SOURCE, ATTRIBUTES,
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
/** Minimal actor: embedded items plus resources, driven through planIdentityDrop + planSkillSync. */
function newActor() {
  return { items: [], resources: null };
}

function syncActorSkills(actor, wanted) {
  const existing = actor.items.filter((i) => i.type === "skill");
  const { removeIds, updates, create } = planSkillSync(existing, wanted);
  actor.items = actor.items.filter((i) => !removeIds.includes(i.id));
  for (const u of updates) {
    const it = actor.items.find((i) => i.id === u._id);
    if (it) it.system.rank = u["system.rank"];
  }
  for (const c of create) {
    actor.items.push({ ...structuredClone(c), id: "sk" + (++seq) });
  }
}

function drop(actor, incoming) {
  const plan = planIdentityDrop({ items: actor.items, incoming, raceDocs: races });
  if (!plan.ok) return plan;
  actor.items = actor.items.filter((i) => !plan.removeIds.includes(i.id));
  for (const d of plan.addRace) actor.items.push({ ...structuredClone(d), id: "auto" + (++seq) });
  if (!actor.items.includes(incoming)) {
    const copy = { ...structuredClone(incoming), id: "drop" + (++seq) };
    if (plan.pending && copy.type === "class") {
      copy.flags = { ...(copy.flags || {}), [FLAG_SCOPE]: { ...(copy.flags?.[FLAG_SCOPE] || {}), pending: true } };
    }
    actor.items.push(copy);
  }
  if (plan.resolvedPending) {
    const held = actor.items.find((i) => i.type === "class" && isPendingClass(i));
    if (held) held.flags[FLAG_SCOPE].pending = false;
  }
  const kept = keepDamageShare(actor.resources, plan.computed);
  actor.resources = { zones: kept.zones, hp: kept.hp, stamina: kept.stamina };
  actor.computed = plan.computed;
  syncActorSkills(actor, plan.computed.skills);
  return plan;
}

function snapshot(actor) {
  const c = actor.computed;
  return JSON.stringify({
    details: c.details, attributes: c.attributes, resources: actor.resources, inventory: c.inventory,
    skills: c.skills, activeMagic: c.activeMagic,
    items: actor.items.map((i) => [i.type, i.system.source_id]).sort(),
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

test("Decision 1: class dropped before race and gender is held and auto-applied once both arrive", () => {
  // Valid resolution: Crusader Knight -> Human Male
  const a = newActor();
  const hold = drop(a, C("Crusader_Knight"));
  assert.equal(hold.ok, true);
  assert.equal(hold.pending, true);
  assert.equal(a.computed.details.class_name, "", "pending class not applied prematurely");
  assert.equal(a.resources.hp.max, 100);
  const heldItem = a.items.find((i) => i.type === "class");
  assert.equal(isPendingClass(heldItem), true);

  // Drop Race only: still pending until Gender arrives
  const raceOnly = drop(a, R("Human"));
  assert.equal(raceOnly.ok, true);
  assert.equal(raceOnly.pending, true);
  assert.equal(a.computed.details.class_name, "");

  // Drop Gender: resolves pending Crusader Knight automatically
  const res = drop(a, G("Human_Male"));
  assert.equal(res.ok, true);
  assert.equal(res.pending, false);
  assert.equal(res.resolvedPending, true);
  assert.equal(res.rejectedPending, null);
  assert.equal(a.computed.details.class_name, "Crusader_Knight");
  assert.equal(a.computed.attributes.strength.value, 47);
  assert.equal(a.resources.hp.max, 115);
  assert.equal(a.resources.stamina.max, 110);
  assert.equal(isPendingClass(a.items.find((i) => i.type === "class")), false);
});

test("Decision 1: held class is refused and cleared if resolved race/gender violates canon", () => {
  for (const cls of ["Crusader_Knight", "Holy_Judge"]) {
    for (const g of ["Human_Female", "Dwarf_Male", "Elf_Male"]) {
      const a = newActor();
      assert.equal(drop(a, C(cls)).pending, true);
      const res = drop(a, G(g));
      assert.equal(res.ok, true, "valid gender drop still succeeds");
      assert.equal(res.resolvedPending, false);
      assert.ok(res.rejectedPending, cls + " rejected on " + g);
      assert.ok(res.rejectedPending.reasons.length > 0);
      assert.ok(!a.items.some((i) => i.type === "class"), "pending class cleared");
      assert.equal(a.computed.details.class_name, "");
    }
  }
});

test("Decision 2: Rogue uses formula values for max HP and max stamina (formula takes precedence)", () => {
  const a = newActor();
  drop(a, G("Human_Male"));
  const p = drop(a, C("Rogue"));
  assert.equal(p.ok, true);
  // rules/classes/rogue.json has base_stats { max_hp: 55, max_stamina: 70 }, which must be ignored.
  assert.equal(C("Rogue").system.rules.base_stats.max_hp, 55);
  assert.equal(C("Rogue").system.rules.base_stats.max_stamina, 70);
  assert.equal(a.resources.hp.max, 100, "formula HP 100, not 55");
  assert.equal(a.resources.stamina.max, 100, "formula stamina 100, not 70");
});

test("Decision 3: class change removes previous class starting skills while keeping manual skills", () => {
  const a = newActor();
  drop(a, G("Human_Male"));
  drop(a, C("Knight"));
  const knightSkills = a.items.filter((i) => i.type === "skill");
  assert.ok(knightSkills.some((s) => s.system.source_id === "riding"));
  assert.ok(knightSkills.every((s) => s.flags?.[FLAG_SCOPE]?.source === CLASS_SKILL_SOURCE));

  // Player adds a manual skill (no class source flag)
  a.items.push({
    id: "manual1",
    name: "Lockpicking",
    type: "skill",
    system: { source_id: "lockpicking", rank: 2, rules: {} },
  });

  // Switch class to Rogue: Knight's class-granted skills (like riding) are removed; manual skill stays
  drop(a, C("Rogue"));
  const afterIds = a.items.filter((i) => i.type === "skill").map((s) => s.system.source_id);
  assert.ok(!afterIds.includes("riding"), "previous class starting skill removed");
  assert.ok(afterIds.includes("lockpicking"), "manually added skill preserved");
  const manual = a.items.find((i) => i.id === "manual1");
  assert.equal(manual.system.rank, 2);
  assert.notEqual(manual.flags?.[FLAG_SCOPE]?.source, CLASS_SKILL_SOURCE);
});

test("Decision 4: active magic is allowed ONLY for Female Human and Female Elf (rules/core_rules.txt lines 8, 9, 15, 16)", () => {
  // Pure helper checks
  assert.equal(canUseActiveMagic("Human", "Female"), true);
  assert.equal(canUseActiveMagic("Elf", "Female"), true);
  assert.equal(canUseActiveMagic("Dwarf", "Female"), false);
  assert.equal(canUseActiveMagic("Human", "Male"), false);
  assert.equal(canUseActiveMagic("Elf", "Male"), false);
  assert.equal(canUseActiveMagic("Dwarf", "Male"), false);
  assert.equal(canUseActiveMagic("Ogre", "Male"), false);

  // Female Human / Female Elf with Veil Sorceress or Mage get active magic
  for (const g of ["Human_Female", "Elf_Female"]) {
    for (const cls of ["Veil_Sorceress", "Mage"]) {
      const a = newActor();
      drop(a, G(g));
      assert.equal(drop(a, C(cls)).ok, true, cls + " on " + g);
      assert.ok(a.computed.activeMagic.length > 0, cls + " on " + g + " receives active magic");
    }
  }

  // Unlocked custom magic class on any male, female dwarf, or ogre must NEVER grant active magic
  const unlockedMagic = structuredClone(C("Veil_Sorceress"));
  unlockedMagic.system.allowed_races = [];
  unlockedMagic.system.allowed_genders = [];
  delete unlockedMagic.system.rules.allowed_races;
  delete unlockedMagic.system.rules.allowed_genders;
  for (const g of ["Human_Male", "Elf_Male", "Dwarf_Male", "Ogre_Male"]) {
    const a = newActor();
    drop(a, G(g));
    drop(a, unlockedMagic);
    assert.deepEqual(a.computed.activeMagic, [], g + " gets no active magic");
    assert.ok(!a.computed.features.some((f) => /Fade Step|Veil Fog/i.test(f.name)), g + " gets no active-magic features");
  }
  // Female Dwarf (via synthetic gender item) also gets no active magic
  const dwarfFemale = { name: "Dwarf Female", type: "gender", system: { source_id: "Dwarf_Female", race: "Dwarf", gender: "Female", rules: {} } };
  const df = computeCharacter({ raceItem: R("Dwarf"), genderItem: dwarfFemale, classItem: unlockedMagic });
  assert.deepEqual(df.activeMagic, [], "Dwarf Female gets no active magic");

  // Changing gender from Human Female -> Human Male strips class-granted active magic
  const switcher = newActor();
  drop(switcher, G("Human_Female"));
  drop(switcher, unlockedMagic);
  assert.ok(switcher.computed.activeMagic.length > 0);
  switcher.items.push({
    id: "am1", name: "Veil Fog", type: "talent",
    flags: { [FLAG_SCOPE]: { source: ACTIVE_MAGIC_SOURCE } },
    system: { source_id: "veil_fog", rules: {} },
  });
  drop(switcher, G("Human_Male"));
  assert.deepEqual(switcher.computed.activeMagic, [], "active magic stripped on gender change to Male");
  assert.ok(!switcher.items.some((i) => i.id === "am1"), "class-granted active magic item removed");
});

test("male classes and Breath stay strictly passive: no active magic and no spell items", () => {
  for (const [g, cls] of [["Human_Male", "Crusader_Knight"], ["Human_Male", "Knight"], ["Human_Male", "Holy_Judge"],
    ["Human_Male", "Warrior"], ["Human_Male", "Rogue"], ["Human_Male", "Outlaw_Mercenary_Warrior"],
    ["Dwarf_Male", "Stonewarden"], ["Elf_Male", "Warrior"]]) {
    const a = newActor();
    drop(a, G(g));
    assert.equal(drop(a, C(cls)).ok, true, cls);
    assert.deepEqual(a.computed.activeMagic, [], cls + " has no active magic");
    const types = new Set(a.items.map((i) => i.type));
    for (const t of types) assert.ok(["race", "gender", "class", "skill"].includes(t), cls + " created " + t);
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

test("drop order does not matter once race, gender and class are all present (including class first)", () => {
  const orders = [
    [G("Human_Male"), R("Human"), C("Crusader_Knight")],
    [R("Human"), G("Human_Male"), C("Crusader_Knight")],
    [C("Crusader_Knight"), G("Human_Male")],
    [C("Crusader_Knight"), R("Human"), G("Human_Male")],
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

test("every img and token texture in the built packs resolves to a real shipped file (> 1 KB) or a Foundry core icon", () => {
  const bad = [];
  let checked = 0;
  const check = (p, where) => {
    if (!p) return;
    checked++;
    if (p.startsWith("icons/")) return; // Foundry core icons
    assert.ok(p.startsWith("systems/breath-and-the-veil/"), where + " unexpected path " + p);
    const f = path.join(sys, p.slice("systems/breath-and-the-veil/".length));
    if (!fs.existsSync(f)) {
      bad.push(where + " -> MISSING " + p);
    } else if (fs.statSync(f).size <= 1024) {
      bad.push(where + " -> TOO SMALL (" + fs.statSync(f).size + " bytes) " + p);
    }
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
  assert.deepEqual(bad, []);
});

test("Ser Caldran Vael and the three bandits have their own unique portraits as img and hex tokens as prototypeToken", () => {
  const actors = loadPack("actors");
  const expected = {
    "Ser Caldran Vael": "systems/breath-and-the-veil/assets/portraits/art/ser-caldran-vael.webp",
    "Bandit Cutthroat": "systems/breath-and-the-veil/assets/portraits/art/bandit-cutthroat.webp",
    "Bandit Axeman": "systems/breath-and-the-veil/assets/portraits/art/bandit-axeman.webp",
    "Bandit Swordsman": "systems/breath-and-the-veil/assets/portraits/art/bandit-swordsman.webp",
  };
  for (const [name, img] of Object.entries(expected)) {
    const doc = actors.find((a) => a.name === name);
    assert.ok(doc, "actor present: " + name);
    assert.equal(doc.img, img, name + " img");
    const slug = img.split("/").pop().replace(/\.webp$/, "");
    assert.equal(doc.prototypeToken?.texture?.src, "systems/breath-and-the-veil/assets/tokens/" + slug + "-hex.webp", name + " token");
  }
});

test("newly wired icons: Throwing Knife, Wheellock Pistol, Brigandine and Scale Mail", () => {
  const w = loadPack("weapons");
  assert.equal(bySource(w, "throwing_knife").img, "systems/breath-and-the-veil/assets/icons/items/weapons/throwing_knife.webp");
  assert.equal(bySource(w, "wheellock_pistol").img, "systems/breath-and-the-veil/assets/icons/items/weapons/wheellock_pistol.webp");
  const ar = loadPack("armor");
  assert.equal(bySource(ar, "Medium_Light.standard").img, "systems/breath-and-the-veil/assets/icons/items/armor/medium_light-standard.webp");
  assert.equal(bySource(ar, "Medium_Medium.standard").img, "systems/breath-and-the-veil/assets/icons/items/armor/medium_medium-standard.webp");
});
