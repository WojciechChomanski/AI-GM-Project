"""Foundry d100 skill test (foundry/system/breath-and-the-veil/module/roll-rules.mjs) gives the same target
numbers as scripts/skills.py, and uses the same crit-fail threshold as limb_repair. Needs `node` (skipped without)."""
import json
import os
import shutil
import subprocess
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import progression as P  # noqa: E402
import skills as SK  # noqa: E402

ROOT = SK.ROOT
RULES_MJS = os.path.join(ROOT, "foundry", "system", "breath-and-the-veil", "module", "roll-rules.mjs")
STATS = ("strength", "toughness", "agility", "mobility", "dexterity", "endurance", "intelligence", "willpower",
         "perception", "charisma", "weapon_skill", "ballistic_skill")


class C:
    def __init__(self, vals):
        self.__dict__.update(vals)
        P.state(self)["skills"] = {}


def _cases():
    vals = {s: 20 + (i * 7) % 40 for i, s in enumerate(STATS)}
    out = []
    for sid, e in SK.SKILLS.items():
        for tools in (None, "field_kit", "proper_tools", "workshop"):
            out.append({"sid": sid, "tools": tools, "vals": vals})
    return out


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_foundry_targets_match_python():
    cases = _cases()
    js = ("import {skillTarget} from %s; const cs = JSON.parse(process.argv[1]); const defs = JSON.parse(process.argv[2]);"
          "console.log(JSON.stringify(cs.map(c => {"
          "const d = defs[c.sid]; d.source_id = c.sid;"
          "const l = skillTarget(d, c.vals, {learned: true, tools: c.tools || 'none'});"
          "const u = skillTarget(d, c.vals, {learned: false, tools: c.tools || 'none'});"
          "return [l.ok ? l.effective : null, u.ok ? u.effective : null]; })))") % json.dumps("file://" + RULES_MJS)
    run = subprocess.run(["node", "--input-type=module", "-e", js, json.dumps(cases), json.dumps(SK.SKILLS)],
                         capture_output=True, text=True, check=True)
    got = json.loads(run.stdout)
    for case, (learned, untrained) in zip(cases, got):
        c = C(case["vals"])
        sid, tools = case["sid"], case["tools"]
        # learned at creation: base + pick bonus, capped at the creation limit
        SK.learn(c, sid, min(SK.base_value(c, sid) + SK.R["pick_bonus"], SK.R["master_gate"]["free_until"]))
        assert learned == SK.effective_value(c, sid, tools), case
        c2 = C(case["vals"])
        assert untrained == SK.effective_value(c2, sid, tools), case


def test_crit_fail_threshold_matches_limb_repair():
    text = open(RULES_MJS, encoding="utf-8").read()
    limb = json.load(open(os.path.join(ROOT, "rules", "limb_repair.json"), encoding="utf-8-sig"))
    assert f"crit_fail_from: {limb['surgery']['crit_fail_from']}," in text
    for k, v in SK.R["tool_tiers"].items():
        assert f"{k}: {v}" in text
    assert f"untrained_mult: {SK.R['untrained_mult']}," in text
    assert f"pick_bonus: {SK.R['pick_bonus']}," in text
    assert f"skill_max: {SK.R['skill_max']}," in text


def test_no_roll_for_holy_or_magic_in_the_sheet_code():
    base = os.path.join(ROOT, "foundry", "system", "breath-and-the-veil")
    sheet = open(os.path.join(base, "module", "sheets.mjs"), encoding="utf-8").read()
    tmpl = open(os.path.join(base, "templates", "actor-sheet.hbs"), encoding="utf-8").read()
    assert tmpl.count('data-action="rollSkill"') == 1  # only the skills list has a roll button
    assert "rollSkill" in sheet and "rollBreath" not in sheet and "smite" not in sheet.lower()
