// Compendium folders in the compiled LevelDB packs (weapons, armor, gear): every item sits in a folder,
// folders are Folder documents with "!folders!" keys, and the Kriegsmesser and Sabre ship with their own icons.
// Needs `npm run build` first.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractPack } from "@foundryvtt/foundryvtt-cli";

const here = path.dirname(fileURLToPath(import.meta.url));
const sys = path.join(here, "..", "breath-and-the-veil");

async function extract(pack) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "bv-folders-"));
  await extractPack(path.join(sys, "packs", pack), out, { log: false });
  const all = fs.readdirSync(out).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(out, f), "utf8")));
  const folders = new Map(all.filter((d) => String(d._key || "").startsWith("!folders!")).map((d) => [d._id, d]));
  const items = all.filter((d) => !String(d._key || "").startsWith("!folders!"));
  return { folders, items };
}

function folderPath(doc, folders) {
  const names = [];
  let fid = doc.folder;
  while (fid) {
    const f = folders.get(fid);
    assert.ok(f, `${doc.name}: folder ${fid} missing`);
    names.unshift(f.name);
    fid = f.folder;
  }
  return names;
}

for (const pack of ["weapons", "armor", "gear"]) {
  test(`compiled ${pack} pack: folders survive compilation and every item is in one`, async () => {
    const { folders, items } = await extract(pack);
    assert.ok(folders.size > 0, "no folders compiled");
    for (const f of folders.values()) {
      assert.equal(f.type, "Item", f.name);
      if (f.folder) assert.ok(folders.has(f.folder), `${f.name}: parent missing`);
    }
    for (const d of items) assert.ok(d.folder && folders.has(d.folder), `${pack}/${d.name} has no folder`);
  });
}

test("compiled weapons pack sorts by type and race and carries the Kriegsmesser and Sabre", async () => {
  const { folders, items } = await extract("weapons");
  const by = Object.fromEntries(items.map((d) => [d.system.source_id, d]));
  assert.deepEqual(folderPath(by.kriegsmesser, folders), ["Two-Handed"]);
  assert.deepEqual(folderPath(by.sabre, folders), ["One-Handed"]);
  assert.deepEqual(folderPath(by.ogre_mace, folders), ["One-Handed", "Ogre"]);
  assert.equal(by.kriegsmesser.name, "Kriegsmesser");
  assert.equal(by.sabre.name, "Sabre");
  for (const key of ["kriegsmesser", "sabre"]) {
    assert.equal(by[key].img, `systems/breath-and-the-veil/assets/icons/items/weapons/${key}.webp`);
    assert.ok(fs.existsSync(path.join(sys, "assets/icons/items/weapons", key + ".webp")), key + " icon");
    assert.ok(fs.existsSync(path.join(sys, "assets/items-full/weapons", key + ".webp")), key + " full picture");
  }
});

test("compiled armor and gear packs: race/tier folders, Shields by type, Gear", async () => {
  const armor = await extract("armor");
  const a = Object.fromEntries(armor.items.map((d) => [d.system.source_id, d]));
  assert.deepEqual(folderPath(a["Heavy_Medium.standard"], armor.folders), ["Human", "Heavy Medium"]);
  assert.deepEqual(folderPath(a["Light_Light.elven"], armor.folders), ["Elf", "Light Light"]);
  assert.deepEqual(folderPath(a["Ogre_Scrap.standard"], armor.folders), ["Ogre", "Ogre Scrap"]);
  const gear = await extract("gear");
  const g = Object.fromEntries(gear.items.map((d) => [d.system.source_id, d]));
  assert.deepEqual(folderPath(g.heater, gear.folders), ["Shields", "Heater Shield"]);
  assert.deepEqual(folderPath(g.satchel, gear.folders), ["Gear"]);
});
