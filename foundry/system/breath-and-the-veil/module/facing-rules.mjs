// Front-arc defence (owner, front-arc rule): Parry and Block are valid only when the attacker is inside the
// defender's front 180 degrees. From the rear 180 degrees only Dodge is available.
// Pure functions: no Foundry globals, so Node tests import this file directly.
//
// Foundry convention (TokenDocument.rotation, API v13/v14): degrees, 0 = facing south (down, +y on the canvas),
// increasing clockwise. So the facing vector is (-sin r, cos r): 0 -> south, 90 -> west, 180 -> north, 270 -> east.
//
// Edge cases:
// - exactly 90 degrees off the facing (the arc boundary, straight to the left or right) counts as FRONT;
// - attacker and defender at the same centre counts as FRONT;
// - a missing centre or rotation returns null, and the caller keeps the current behaviour.

const EPS = 1e-9;

function point(p) {
  if (!p || typeof p !== "object") return null;
  const x = Number(p.x);
  const y = Number(p.y);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/** Centre of a TokenDocument-like object ({x, y, width, height}) in canvas pixels; gridSize in pixels. */
export function tokenCenter(doc, gridSize = 100) {
  const p = point(doc);
  const g = Number(gridSize);
  if (!p || !Number.isFinite(g) || g <= 0) return null;
  const w = Number(doc.width ?? 1);
  const h = Number(doc.height ?? 1);
  if (!Number.isFinite(w) || !Number.isFinite(h)) return null;
  return { x: p.x + (w * g) / 2, y: p.y + (h * g) / 2 };
}

/** Unit facing vector for a Foundry token rotation in degrees. */
export function facingVector(rotation) {
  const r = Number(rotation);
  if (rotation === null || rotation === undefined || rotation === "" || !Number.isFinite(r)) return null;
  const rad = (r * Math.PI) / 180;
  return { x: -Math.sin(rad), y: Math.cos(rad) };
}

/** true = attacker in the defender's front 180 degrees (boundary included), false = rear, null = unknown. */
export function isInFrontArc(defenderCenter, defenderRotation, attackerCenter) {
  const d = point(defenderCenter);
  const a = point(attackerCenter);
  const f = facingVector(defenderRotation);
  if (!d || !a || !f) return null;
  const vx = a.x - d.x;
  const vy = a.y - d.y;
  const len = Math.hypot(vx, vy);
  if (len === 0) return true;
  const cos = (f.x * vx + f.y * vy) / len;
  return cos >= -EPS;
}

/** The defence actually used against this blow: a rear attack turns Parry or Block into Dodge. */
export function defenseForArc(defense, inFront) {
  if (inFront === false && (defense === "parry" || defense === "block")) return "dodge";
  return defense;
}
