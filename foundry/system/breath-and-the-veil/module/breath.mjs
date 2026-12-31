// Breath and the Veil - Foundry VTT v14 system entry point.
import { ACTOR_MODELS, ITEM_MODELS } from "./data.mjs";
import { BreathActorSheet, BreathItemSheet, applyIdentity, previewAssignment, IDENTITY } from "./sheets.mjs";
import { registerInventory } from "./inventory.mjs";
import { registerCombatChat } from "./combat.mjs";
import { registerTurns } from "./turn.mjs";
import { registerArmory } from "./armory.mjs";

const ID = "breath-and-the-veil";

registerInventory();
registerCombatChat();
registerTurns();
registerArmory();

Hooks.once("init", () => {
  Object.assign(CONFIG.Actor.dataModels, ACTOR_MODELS);
  Object.assign(CONFIG.Item.dataModels, ITEM_MODELS);
  const DSC = foundry.applications.apps.DocumentSheetConfig;
  DSC.registerSheet(Actor, ID, BreathActorSheet, { makeDefault: true, label: "BREATH.SheetActor" });
  DSC.registerSheet(Item, ID, BreathItemSheet, { makeDefault: true, label: "BREATH.SheetItem" });
  game.settings.register(ID, "backendUrl", {
    name: "BREATH.Setting.backendUrl", hint: "BREATH.Setting.backendUrlHint",
    scope: "client", config: true, restricted: true, type: String, default: "http://127.0.0.1:8000",
  });
  const Hb = globalThis.Handlebars;
  if (Hb && !Hb.helpers.join) {
    Hb.registerHelper("join", (arr) => Array.isArray(arr) ? arr.join(", ") : (arr ?? ""));
  }
  if (Hb && !Hb.helpers.eq) {
    Hb.registerHelper("eq", (a, b) => a === b);
  }
  console.log(`${ID} | initialised`);
});

function characterParent(item) {
  const actor = item.parent;
  return actor && actor.type === "character" ? actor : null;
}

const RACE_PACK = `${ID}.races`;

async function raceDocs() {
  try {
    const pack = game.packs?.get(RACE_PACK);
    return pack ? [...await pack.getDocuments()] : [];
  } catch (_) {
    return [];
  }
}

Hooks.on("preCreateItem", async (item, data, options) => {
  const actor = characterParent(item);
  if (!actor || !IDENTITY.has(item.type) || options?.breathApply) return;
  const check = previewAssignment(actor, item, item.type === "gender" ? await raceDocs() : []);
  if (!check.ok) {
    ui.notifications?.error(check.reasons.join(" "));
    return false;
  }
  if (check.plan.pending && item.type === "class") {
    item.updateSource({ "flags.breath-and-the-veil.pending": true });
  }
  options.breathPlan = {
    removeIds: check.plan.removeIds,
    pending: Boolean(check.plan.pending),
    resolvedPending: Boolean(check.plan.resolvedPending),
    rejectedPending: check.plan.rejectedPending ? { reasons: check.plan.rejectedPending.reasons } : null,
    addRace: check.plan.addRace.map((d) => {
      const o = typeof d.toObject === "function" ? d.toObject() : JSON.parse(JSON.stringify(d));
      delete o._id;
      return o;
    }),
  };
});

Hooks.on("createItem", async (item, options) => {
  const actor = characterParent(item);
  if (!actor || options?.breathApply) return;
  if (!IDENTITY.has(item.type)) return;
  const plan = options?.breathPlan;
  const extras = plan ? plan.removeIds.filter((id) => id !== item.id && actor.items.has(id))
    : actor.items.filter((i) => i.type === item.type && i.id !== item.id).map((i) => i.id);
  if (extras.length) await actor.deleteEmbeddedDocuments("Item", extras, { breathApply: true });
  // A Gender item names its race (Human Male -> Human): add that Race item when it is missing or different.
  if (plan?.addRace?.length) await actor.createEmbeddedDocuments("Item", plan.addRace, { breathApply: true });
  if (plan?.pending && item.type === "class") {
    ui.notifications?.info(`${item.name} held — drop a Race and Gender to apply.`);
  }
  if (plan?.resolvedPending) {
    const held = actor.items.find((i) => i.type === "class" && i.flags?.["breath-and-the-veil"]?.pending);
    if (held) {
      await actor.updateEmbeddedDocuments("Item", [{ _id: held.id, "flags.breath-and-the-veil.pending": false }], { breathApply: true });
      ui.notifications?.info(`${held.name} applied.`);
    }
  }
  if (plan?.rejectedPending?.reasons?.length) {
    ui.notifications?.error(plan.rejectedPending.reasons.join(" "));
  }
  await applyIdentity(actor);
});

Hooks.on("deleteItem", async (item, options) => {
  const actor = characterParent(item);
  if (!actor || options?.breathApply) return;
  if (!IDENTITY.has(item.type)) return;
  await applyIdentity(actor);
});
