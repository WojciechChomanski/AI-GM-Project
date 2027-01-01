// node --test tools/   (after `npm run build`)
// v0.5.5: front-arc defence. Parry / Block only against an attacker in the defender's front 180 degrees.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isInFrontArc, facingVector, tokenCenter, defenseForArc } from "../breath-and-the-veil/module/facing-rules.mjs";
import { resolveAttack, combatChatHtml } from "../breath-and-the-veil/module/combat-rules.mjs";

const D = { x: 0, y: 0 };
const near = (a, b) => Math.abs(a - b) < 1e-9;

test("facing vector follows Foundry rotation: 0 = south, clockwise (90 = west, 180 = north, 270 = east)", () => {
  const f0 = facingVector(0); assert.ok(near(f0.x, 0) && near(f0.y, 1));
  const f90 = facingVector(90); assert.ok(near(f90.x, -1) && near(f90.y, 0));
  const f180 = facingVector(180); assert.ok(near(f180.x, 0) && near(f180.y, -1));
  const f270 = facingVector(270); assert.ok(near(f270.x, 1) && near(f270.y, 0));
  const f360 = facingVector(360); assert.ok(near(f360.y, 1));
  const fneg = facingVector(-90); assert.ok(near(fneg.x, 1));   // un-normalised values seen in older Foundry
});

test("rotation 0 (facing south): attacker below is front, above is rear", () => {
  assert.equal(isInFrontArc(D, 0, { x: 0, y: 100 }), true);
  assert.equal(isInFrontArc(D, 0, { x: 0, y: -100 }), false);
  assert.equal(isInFrontArc(D, 0, { x: 70, y: 70 }), true);
  assert.equal(isInFrontArc(D, 0, { x: -70, y: -70 }), false);
});

test("rotated defender: front follows the token rotation", () => {
  assert.equal(isInFrontArc(D, 180, { x: 0, y: -100 }), true);   // facing north
  assert.equal(isInFrontArc(D, 180, { x: 0, y: 100 }), false);
  assert.equal(isInFrontArc(D, 90, { x: -100, y: 0 }), true);    // facing west
  assert.equal(isInFrontArc(D, 90, { x: 100, y: 0 }), false);
  assert.equal(isInFrontArc(D, 270, { x: 100, y: 0 }), true);    // facing east
  assert.equal(isInFrontArc(D, 270, { x: -100, y: 0 }), false);
  assert.equal(isInFrontArc(D, 45, { x: -100, y: 100 }), true);  // facing south-west
  assert.equal(isInFrontArc(D, 45, { x: 100, y: -100 }), false);
});

test("edge cases: exactly 90 degrees (boundary) is front; same centre is front; unknown input is null", () => {
  assert.equal(isInFrontArc(D, 0, { x: 100, y: 0 }), true);
  assert.equal(isInFrontArc(D, 0, { x: -100, y: 0 }), true);
  assert.equal(isInFrontArc(D, 90, { x: 0, y: 100 }), true);
  assert.equal(isInFrontArc(D, 90, { x: 0, y: -100 }), true);
  assert.equal(isInFrontArc(D, 0, { x: 100, y: -0.001 }), false);
  assert.equal(isInFrontArc(D, 0, { x: 0, y: 0 }), true);
  assert.equal(isInFrontArc(null, 0, D), null);
  assert.equal(isInFrontArc(D, undefined, D), null);
  assert.equal(isInFrontArc(D, 0, undefined), null);
  assert.equal(isInFrontArc(D, "x", { x: 1, y: 1 }), null);
});

test("tokenCenter uses the token footprint (width/height in grid units)", () => {
  assert.deepEqual(tokenCenter({ x: 100, y: 200, width: 1, height: 1 }, 100), { x: 150, y: 250 });
  assert.deepEqual(tokenCenter({ x: 0, y: 0, width: 2, height: 2 }, 100), { x: 100, y: 100 });
  assert.deepEqual(tokenCenter({ x: 0, y: 0 }, 100), { x: 50, y: 50 });
  assert.equal(tokenCenter(null, 100), null);
});

test("defenseForArc: rear turns parry and block into dodge; dodge stays; front or unknown changes nothing", () => {
  assert.equal(defenseForArc("parry", false), "dodge");
  assert.equal(defenseForArc("block", false), "dodge");
  assert.equal(defenseForArc("dodge", false), "dodge");
  for (const d of ["parry", "block", "dodge"]) {
    assert.equal(defenseForArc(d, true), d);
    assert.equal(defenseForArc(d, null), d);
  }
});

const weapon = { base_damage: 6, damage_type: "slashing", stamina_cost: 2 };
const rolls = { attack: 50, defense: 50, disarm: 50 };
function fight(defense, attackerInFront, extra = {}) {
  return resolveAttack(
    { weaponSkill: 40, dexterity: 30, weapon },
    { dexterity: 30, defense, shieldEquipped: true, blockMultiplier: 1.1, hasWeapon: true, armor: [], ...extra },
    rolls, { attackerInFront },
  );
}

test("resolveAttack: rear attack converts parry and block to dodge, with the dodge stamina cost", () => {
  for (const d of ["parry", "block"]) {
    const front = fight(d, true);
    const rear = fight(d, false);
    assert.equal(front.defense, d);
    assert.equal(front.rearDefense, false);
    assert.equal(rear.defense, "dodge");
    assert.equal(rear.rearDefense, true);
    assert.equal(rear.chosenDefense, d);
    assert.equal(rear.blockMultiplier, 1, "no shield multiplier on a rear blow");
    const dodge = fight("dodge", true);
    assert.equal(rear.defenseTotal, dodge.defenseTotal);
    assert.equal(rear.defenderStamina, dodge.defenderStamina);
  }
});

test("resolveAttack: dodge from the rear is unchanged; unknown tokens keep the current behaviour", () => {
  const rearDodge = fight("dodge", false);
  assert.equal(rearDodge.defense, "dodge");
  assert.equal(rearDodge.rearDefense, false);
  for (const d of ["parry", "block", "dodge"]) {
    const unknown = fight(d, null);
    const plain = resolveAttack({ weaponSkill: 40, dexterity: 30, weapon },
      { dexterity: 30, defense: d, shieldEquipped: true, blockMultiplier: 1.1, hasWeapon: true, armor: [] }, rolls);
    assert.equal(unknown.defense, plain.defense);
    assert.equal(unknown.defenseTotal, plain.defenseTotal);
    assert.equal(unknown.rearDefense, false);
  }
});

test("resolveAttack: a riposte from behind follows the same arc rule", () => {
  const r = resolveAttack({ weaponSkill: 40, dexterity: 30, weapon },
    { dexterity: 30, defense: "parry", shieldEquipped: false, hasWeapon: true, armor: [] }, rolls,
    { riposte: true, attackerInFront: false });
  assert.equal(r.defense, "dodge");
  assert.equal(r.rearDefense, true);
});

test("chat card notes a rear conversion and shows no hidden stats", () => {
  const L = { attack: "Attack", parry: "Parry", block: "Block", dodge: "Dodge", hit: "Hit", miss: "Miss" };
  const names = { attacker: "Bandit", defender: "Knight", weapon: "Messer", attackerGuard: "Middle", defenderGuard: "Middle" };
  const rear = combatChatHtml(fight("block", false), names, L);
  assert.match(rear, /Attacked from behind: no parry or block/);
  assert.match(rear, /Dodge/);
  const front = combatChatHtml(fight("block", true), names, L);
  assert.equal(front.includes("Attacked from behind"), false);
  for (const w of ["virtue", "piety", "holy_fury", "corruption", "reputation", "suspicion", "rule_ward"]) {
    assert.equal(rear.toLowerCase().includes(w), false, w);
  }
  const collapsed = combatChatHtml(fight("block", false, { collapsed: true }), names, L);
  assert.equal(collapsed.includes("Attacked from behind"), false, "a collapsed defender makes no defence");
});
