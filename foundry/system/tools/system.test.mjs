// node --test tools/   (after `npm run build`)
// Checks: manifest is valid for v14, data models load and contain NO hidden-stat fields,
// every LevelDB pack extracts and no document carries hidden-stat keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { extractPack } from "@foundryvtt/foundryvtt-cli";
import { verifyClassPack } from "./verify-class-pack.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const sys = path.join(here, "..", "breath-and-the-veil");
const manifest = JSON.parse(fs.readFileSync(path.join(sys, "system.json"), "utf8"));
const HIDDEN = /^(faith|virtue|piety|holy_?fury\w*|corruption\w*|stress\w*|reputation\w*|suspicion\w*|church_favour|hunter_zeal|hunter_greed|political_cost|rule_ward|stain_ledger|virtue_ceiling|venial_stain\w*|grave_stain\w*|rule_kept\w*|stain_weight|open_grave\w*|rule_of_life)$/i;

// Minimal stand-ins for foundry.data.fields so the real data.mjs can be imported outside Foundry.
class Field { constructor(a, b) { this.options = (a && !(a instanceof Field) ? a : b) || {}; this.inner = a instanceof Field ? a : null; } }
class SchemaField extends Field { constructor(fields, o) { super(o); this.fields = fields; } }
class ArrayField extends Field { constructor(el, o) { super(o); this.element = el; } }
globalThis.foundry = { abstract: { TypeDataModel: class {} }, data: { fields: {
  SchemaField, ArrayField, NumberField: Field, StringField: Field, HTMLField: Field, BooleanField: Field, ObjectField: Field } } };

function keys(schema, prefix = "") {
  const out = [];
  for (const [k, f] of Object.entries(schema)) {
    out.push(prefix + k);
    if (f instanceof SchemaField) out.push(...keys(f.fields, `${prefix}${k}.`));
    if (f instanceof ArrayField && f.element instanceof SchemaField) out.push(...keys(f.element.fields, `${prefix}${k}[].`));
  }
  return out;
}

test("manifest targets v14 and declares every model type", async () => {
  assert.equal(manifest.id, "breath-and-the-veil");
  assert.equal(String(manifest.compatibility.minimum), "14");
  assert.match(manifest.manifest, /releases\/latest\/download\/system\.json$/);
  const { ACTOR_MODELS, ITEM_MODELS } = await import(pathToFileURL(path.join(sys, "module", "data.mjs")));
  assert.deepEqual(Object.keys(manifest.documentTypes.Actor).sort(), Object.keys(ACTOR_MODELS).sort());
  assert.deepEqual(Object.keys(manifest.documentTypes.Item).sort(), Object.keys(ITEM_MODELS).sort());
});

test("data models have no hidden-stat fields", async () => {
  const { ACTOR_MODELS, ITEM_MODELS } = await import(pathToFileURL(path.join(sys, "module", "data.mjs")));
  for (const [type, M] of Object.entries({ ...ACTOR_MODELS, ...ITEM_MODELS })) {
    for (const k of keys(M.defineSchema())) {
      assert.ok(!k.split(/[.\[\]]+/).some((p) => HIDDEN.test(p)), `${type}.${k} is a hidden stat`);
    }
  }
});

function walk(node, where, bad) {
  if (Array.isArray(node)) node.forEach((v, i) => walk(v, `${where}[${i}]`, bad));
  else if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) {
    if (HIDDEN.test(k)) bad.push(`${where}.${k}`);
    walk(v, `${where}.${k}`, bad);
  }
}

test("every pack extracts, matches its type, and carries no hidden-stat keys", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bv-packs-"));
  const types = { weapons: "weapon", armor: "armor", classes: "class", races: "race", genders: "gender",
    talents: "talent", flaws: "flaw", advantages: "advantage", skills: "skill", gear: "gear" };
  for (const pack of manifest.packs) {
    const out = path.join(tmp, pack.name);
    await extractPack(path.join(sys, pack.path), out, { log: false });
    const all = fs.readdirSync(out).map((f) => JSON.parse(fs.readFileSync(path.join(out, f), "utf8")));
    // compendium Folder documents (weapons, armor, gear) are checked in folders.test.mjs
    const docs = all.filter((d) => !String(d._key || "").startsWith("!folders!"));
    assert.ok(docs.length > 0, `${pack.name} is empty`);
    if (pack.type === "Actor") {
      for (const d of docs) {
        assert.ok(["character", "npc"].includes(d.type), `${pack.name}/${d.name}`);
        assert.ok(d.items?.length > 0, `${pack.name}/${d.name} has no embedded items`);
        const bad = [];
        walk(d.system, `${pack.name}/${d.name}`, bad);
        for (const e of d.items) walk(e.system, `${pack.name}/${d.name}/${e.name}`, bad);
        assert.deepEqual(bad, [], "hidden-stat keys in the actors pack");
        assert.equal(d.hidden, undefined);
        assert.equal(d.system.hidden, undefined);
      }
      continue;
    }
    if (pack.type === "Scene") {
      for (const d of docs) {
        assert.ok(d.name, `${pack.name} missing name`);
        assert.ok(d.background?.src || d.img, `${pack.name}/${d.name} missing background`);
      }
      continue;
    }
    const bad = [];
    for (const d of docs) {
      assert.equal(d.type, types[pack.name], `${pack.name}/${d.name}`);
      walk(d.system, `${pack.name}/${d.name}`, bad);
    }
    assert.deepEqual(bad, [], "hidden-stat keys in packs");
  }
});

test("version is 0.5.9 and every pack has a shipped banner", () => {
  assert.equal(manifest.version, "0.5.9");
  assert.match(manifest.download, /\/releases\/download\/v0\.5\.9\/breath-and-the-veil\.zip$/);
  for (const pack of manifest.packs) {
    assert.equal(pack.banner, `assets/banners/${pack.name}.webp`, pack.name);
    const file = path.join(sys, pack.banner);
    assert.ok(fs.existsSync(file), `missing banner ${file}`);
    assert.ok(fs.statSync(file).size > 0, `empty banner ${file}`);
  }
  assert.ok(fs.existsSync(path.join(sys, "assets/banners/_fallback.webp")));
});

test("compiled classes pack has Knight and neither Paladin nor integration", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bv-classes-"));
  await extractPack(path.join(sys, "packs/classes"), tmp, { log: false });
  const docs = fs.readdirSync(tmp).map((f) => JSON.parse(fs.readFileSync(path.join(tmp, f), "utf8")));
  const errs = verifyClassPack(docs);
  assert.deepEqual(errs, [], errs.join("; "));
});

test("verifyClassPack catches a stale Paladin document", () => {
  const base = [{ name: "Knight", source_id: "Knight" }, { name: "Warrior", source_id: "Warrior" }];
  assert.deepEqual(verifyClassPack(base), []);
  const stale = [...base, { name: "Paladin", source_id: "Paladin" }, { name: "integration", source_id: "integration" }, { name: "Cleric", source_id: "Cleric" }];
  const errs = verifyClassPack(stale);
  assert.equal(errs.length, 3);
  assert.ok(errs.some((e) => /Paladin/i.test(e)));
  assert.ok(errs.some((e) => /integration/i.test(e)));
  assert.ok(errs.some((e) => /Cleric/i.test(e)));
});

test("portraits, class icons and the test map are shipped", () => {
  const portraits = ["human-male", "human-female", "elf-male", "elf-female", "dwarf-male", "ogre-male"];
  for (const name of portraits) {
    const file = path.join(sys, "assets/portraits", `${name}.webp`);
    assert.ok(fs.existsSync(file) && fs.statSync(file).size > 0, name);
  }
  assert.ok(!fs.existsSync(path.join(sys, "assets/portraits/dwarf-female.webp")));
  assert.ok(!fs.existsSync(path.join(sys, "assets/portraits/ogre-female.webp")));
  for (const name of ["human-female-sorceress", "elf-female-sorceress"]) {
    const file = path.join(sys, "assets/portraits", `${name}.webp`);
    assert.ok(fs.existsSync(file) && fs.statSync(file).size > 0, name);
  }
  assert.ok(fs.existsSync(path.join(sys, "assets/maps/test-crossroads.webp")));
  assert.ok(fs.existsSync(path.join(sys, "assets/banners/scenes.webp")));
});
