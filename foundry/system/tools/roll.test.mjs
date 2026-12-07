// node --test tools/   d100 skill test: pure rules, plus roll.mjs against a mocked Foundry.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ROLL_RULES, baseValue, skillTarget, evaluateRoll, rollRefusal, chatHtml, FORBIDDEN_ROLL_KEY, NO_ROLL_SKILLS,
} from "../breath-and-the-veil/module/roll-rules.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, "..", "..", "..");
const skills = JSON.parse(fs.readFileSync(path.join(repo, "rules", "skills.json"), "utf8"));
const attrs = { strength: 47, agility: 32, willpower: 30, dexterity: 31, intelligence: 30, perception: 26 };
const def = (id, extra = {}) => ({ source_id: id, stats: skills.skills[id].stats, tools: skills.skills[id].tools,
  trained_only: skills.skills[id].trained_only, restrictions: skills.skills[id].restrictions, ...extra });

test("constants match rules/skills.json", () => {
  const R = skills.rules;
  assert.equal(ROLL_RULES.untrained_mult, R.untrained_mult);
  assert.equal(ROLL_RULES.pick_bonus, R.pick_bonus);
  assert.equal(ROLL_RULES.learned_cap, R.master_gate.free_until);
  assert.equal(ROLL_RULES.skill_max, R.skill_max);
  assert.deepEqual(ROLL_RULES.tool_tiers, R.tool_tiers);
});

test("learned skill = floor(avg stats) + 10, capped at 50, plus situational modifier", () => {
  assert.equal(baseValue(["agility", "willpower"], attrs), 31);
  const t = skillTarget(def("riding"), attrs, { modifier: -5 });
  assert.deepEqual([t.base, t.value, t.effective, t.target], [31, 41, 41, 36]);
  assert.equal(skillTarget(def("athletics"), { strength: 90, agility: 90 }, {}).effective, 50);
});

test("untrained is half the base; trained-only cannot be attempted", () => {
  assert.equal(skillTarget(def("riding"), attrs, { learned: false }).effective, 15);
  const med = skillTarget(def("medicine"), attrs, { learned: false });
  assert.equal(med.ok, false);
  assert.equal(med.reason, "trained_only");
});

test("tool tiers cap skills that use tools", () => {
  const med = def("medicine");
  assert.equal(skillTarget(med, { intelligence: 60, dexterity: 60 }, {}).effective, 30);
  assert.equal(skillTarget(med, { intelligence: 60, dexterity: 60 }, { tools: "field_kit" }).effective, 50);
  assert.equal(skillTarget(def("riding"), { agility: 40, willpower: 40 }, { tools: "none" }).effective, 50);
});

test("d100 <= target succeeds, 96+ always fumbles, no critical success", () => {
  assert.equal(evaluateRoll(1, 40).outcome, "success");
  assert.equal(evaluateRoll(40, 40).outcome, "success");
  assert.equal(evaluateRoll(41, 40).outcome, "failure");
  assert.equal(evaluateRoll(1, 0).outcome, "failure"); // target 0: nothing succeeds
  assert.equal(evaluateRoll(96, 95).outcome, "fumble");
  assert.equal(evaluateRoll(100, 120).outcome, "fumble");
  const limb = JSON.parse(fs.readFileSync(path.join(repo, "rules", "limb_repair.json"), "utf8"));
  assert.equal(ROLL_RULES.crit_fail_from, limb.surgery.crit_fail_from);
});

test("hidden, holy and magic things are refused", () => {
  assert.equal(rollRefusal(def("riding"), { gender: "Male" }), null);
  for (const id of ["virtue", "piety", "faith", "corruption_level", "suspicion", "rule_ward", "stain_ledger",
    "breath", "breath_trigger", "consecrated_strike", "holy_fury", "divine_smite", "smite", "miracle_breath_burst"]) {
    assert.ok(FORBIDDEN_ROLL_KEY.test(id), id);
    assert.equal(rollRefusal({ source_id: id, stats: ["strength"] }), "hidden", id);
  }
  assert.equal(rollRefusal({ source_id: "riding", stats: ["virtue"] }), "hidden");
  assert.equal(rollRefusal({ source_id: "riding", stats: ["mystery"] }), "unknown");
  assert.equal(rollRefusal({ source_id: "swordsmanship" }), "unknown");
  assert.ok(NO_ROLL_SKILLS.has("spellcraft") && NO_ROLL_SKILLS.has("runecraft"));
  assert.equal(rollRefusal(def("spellcraft"), { gender: "Female" }), "magic");
  assert.equal(rollRefusal(def("runecraft"), { gender: "Female" }), "magic");
});

test("no real skill reads a hidden stat; every skill stat is a visible attribute", () => {
  for (const [id, s] of Object.entries(skills.skills)) {
    assert.ok(!FORBIDDEN_ROLL_KEY.test(id), id);
    const r = rollRefusal(def(id), { gender: "Female" });
    assert.ok(r === null || r === "magic" || r === "gender", `${id}: ${r}`);
  }
});

test("gender-locked skills are refused to the wrong gender", () => {
  assert.equal(rollRefusal(def("elven_bowcraft"), { gender: "Male" }), null); // race-locked only
  assert.equal(rollRefusal({ ...def("riding"), restrictions: { gender: ["Female"] } }, { gender: "Male" }), "gender");
});

test("chat card carries only visible numbers and escapes names", () => {
  const html = chatHtml({ skillName: "<b>Ri</b>ding", target: 41, modifier: -5, roll: 33, outcome: "success", margin: 8 },
    { target: "Target", rolled: "Rolled", success: "Success", failure: "Failure", fumble: "Fumble" });
  assert.match(html, /&lt;b&gt;Ri/);
  assert.match(html, /Target: <b>41<\/b> \(\u22125\)/);
  assert.match(html, /Rolled: <b>33<\/b>/);
  assert.match(html, /Success \(8\)/);
  assert.ok(!/virtue|piety|faith|corruption|breath/i.test(html.replace(/breath-roll/g, "")));
});

// ---- roll.mjs against a mocked Foundry -----------------------------------------------------------
function mockFoundry({ roll = 20, isGM = false, form = { modifier: "0" }, packDocs = [] } = {}) {
  const sent = [], warned = [], dialogs = [];
  globalThis.game = {
    user: { isGM },
    i18n: { localize: (k) => k, format: (k, d) => `${k}:${JSON.stringify(d)}` },
    settings: { get: () => "publicroll" },
    packs: { get: () => ({ getDocuments: async () => packDocs }) },
  };
  globalThis.ui = { notifications: { warn: (m) => warned.push(m) } };
  globalThis.foundry = { applications: {
    api: { DialogV2: { prompt: async (o) => { dialogs.push(o); return form; } } },
    ux: { FormDataExtended: class {} } } };
  globalThis.ChatMessage = { getSpeaker: ({ actor }) => ({ alias: actor.name }) };
  globalThis.Roll = class { constructor(f) { this.formula = f; }
    async evaluate() { this.total = roll; return this; }
    async toMessage(data, opts) { sent.push({ data, opts, formula: this.formula }); return data; } };
  return { sent, warned, dialogs };
}
const skillItem = (id, extra = {}) => ({ type: "skill", name: id, system: { source_id: id, rank: 0,
  rules: { stats: skills.skills[id].stats, tools: skills.skills[id].tools, trained_only: skills.skills[id].trained_only,
    restrictions: skills.skills[id].restrictions }, ...extra } });
const actor = (gender = "Male") => ({ name: "Ser Test", isOwner: true,
  system: { details: { gender }, attributes: Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, { value: v }])) } });

test("roll.mjs: rolls 1d100 against the target and posts to chat", async () => {
  const m = mockFoundry({ roll: 20, form: { modifier: "5" } });
  const { rollSkillTest, sheetRoll } = await import("../breath-and-the-veil/module/roll.mjs");
  const a = actor();
  assert.deepEqual(await sheetRoll(a, skillItem("riding")), { target: 41 });
  await rollSkillTest(a, skillItem("riding"));
  assert.equal(m.sent.length, 1);
  assert.equal(m.sent[0].formula, "1d100");
  assert.equal(m.sent[0].opts.rollMode, "publicroll");
  assert.match(m.sent[0].data.content, /Target: <b>46<\/b> \(\+5\)/);
  assert.match(m.sent[0].data.content, /Success \(26\)/);
  assert.deepEqual(m.sent[0].data.flags["breath-and-the-veil"].skillTest, { skill: "riding", target: 46, roll: 20, outcome: "success" });
});

test("roll.mjs: GM whisper, fumble, tools cap", async () => {
  let m = mockFoundry({ roll: 97, isGM: true, form: { modifier: "0", gmOnly: true } });
  const { rollSkillTest } = await import("../breath-and-the-veil/module/roll.mjs");
  await rollSkillTest(actor(), skillItem("riding"));
  assert.equal(m.sent[0].opts.rollMode, "gmroll");
  assert.match(m.sent[0].data.content, /class="breath-roll fumble"/);
  assert.match(m.dialogs[0].content, /name="gmOnly"/);
  m = mockFoundry({ roll: 10, form: { modifier: "0", tools: "none" } });
  await rollSkillTest({ ...actor(), system: { ...actor().system, attributes: { intelligence: { value: 60 }, dexterity: { value: 60 } } } }, skillItem("medicine"));
  assert.match(m.dialogs[0].content, /name="tools"/);
  assert.doesNotMatch(m.dialogs[0].content, /name="gmOnly"/);
  assert.match(m.sent[0].data.content, /Target: <b>30<\/b>/);
});

test("roll.mjs: Breath, holy and hidden items never open a dialog or roll", async () => {
  const m = mockFoundry();
  const { rollSkillTest, sheetRoll } = await import("../breath-and-the-veil/module/roll.mjs");
  for (const id of ["breath", "consecrated_strike", "divine_smite", "virtue", "piety", "holy_fury", "spellcraft"]) {
    const item = { type: "skill", name: id, system: { source_id: id, rules: { stats: ["strength"] } } };
    assert.equal(await sheetRoll(actor(), item), null, id);
    await rollSkillTest(actor(), item);
  }
  assert.equal(m.dialogs.length, 0);
  assert.equal(m.sent.length, 0);
  assert.equal(m.warned.length, 7);
  await rollSkillTest(actor(), { type: "weapon", name: "Sword", system: { source_id: "riding" } });
  await rollSkillTest({ ...actor(), isOwner: false }, skillItem("riding"));
  assert.equal(m.sent.length, 0);
});

test("roll.mjs: skills made without rules fall back to the skills pack; unknown ones get no button", async () => {
  const m = mockFoundry({ packDocs: [{ system: { source_id: "etiquette", rules: { stats: skills.skills.etiquette.stats } } }] });
  const { sheetRoll } = await import("../breath-and-the-veil/module/roll.mjs");
  const bare = (id) => ({ type: "skill", name: id, system: { source_id: id, rank: 1, rules: {} } });
  const r = await sheetRoll(actor(), bare("etiquette"));
  assert.ok(r && r.target > 0);
  assert.equal(await sheetRoll(actor(), bare("swordsmanship")), null);
  assert.equal(m.sent.length, 0);
});
