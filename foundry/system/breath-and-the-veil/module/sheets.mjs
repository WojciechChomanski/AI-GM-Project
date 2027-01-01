import { durabilitySummary, fmtDur } from "./durability-rules.mjs";
const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2, ItemSheetV2 } = foundry.applications.sheets;
import { ATTRIBUTES } from "./data.mjs";
import {
  classPageView, grantedFeatures, portraitPath, classIconPath, startingSkills,
  carryCapacity, sumCarriedWeight, computeCharacter, canAssign, planIdentityDrop, keepDamageShare,
  planSkillSync, isPendingClass, FLAG_SCOPE,
  ZONE_LAYOUT, zonesAtZero, COLLAPSE_ZONES_AT_ZERO, VITAL_ZONES, sumZones,
} from "./character.mjs";
import { sheetRoll, rollSkillTest } from "./roll.mjs";
import { combatContext, setStance, drawWeapon, attackWith, setAmbush, setIgnoreActionLimit } from "./combat.mjs";
import { openArmory } from "./armory.mjs";

const ITEM_GROUPS = ["weapon", "armor", "class", "race", "gender", "talent", "advantage", "flaw", "skill"];
const IDENTITY = new Set(["race", "gender", "class"]);
const SYS = "systems/breath-and-the-veil";

async function resolveArt(preferred, fallback) {
  if (preferred && typeof foundry?.utils?.srcExists === "function") {
    try {
      if (await foundry.utils.srcExists(preferred)) return preferred;
    } catch (_) { /* fall through */ }
  }
  return fallback;
}

function identityItems(actor) {
  const of = (type) => actor.items.find((i) => i.type === type);
  return { raceItem: of("race"), genderItem: of("gender"), classItem: of("class") };
}

function talentIds(actor) {
  return actor.items.filter((i) => i.type === "talent").map((i) => i.system?.source_id || i.name);
}

function isGenericPortrait(src) {
  if (!src) return true;
  if (src.includes("icons/svg/mystery-man")) return true;
  return src.includes(`${SYS}/assets/portraits/`) && !src.includes(`${SYS}/assets/portraits/art/`);
}

export async function applyIdentity(actor) {
  const parts = identityItems(actor);
  const activeClass = parts.classItem && !isPendingClass(parts.classItem) ? parts.classItem : null;
  const computed = computeCharacter({
    raceItem: parts.raceItem,
    genderItem: parts.genderItem,
    classItem: activeClass,
    talents: talentIds(actor),
  });
  const race = parts.genderItem?.system?.race || computed.details.race;
  const gender = computed.details.gender;
  const art = portraitPath(race, gender);
  const img = typeof art === "string" ? art : await resolveArt(art.preferred, art.fallback);
  const currentImg = actor.img || "";
  // Maxima are recomputed from race + gender + class; wounds keep their share of the old maximum.
  const kept = keepDamageShare(actor.system?.resources, computed);
  const patch = {
    "system.details.race": computed.details.race,
    "system.details.gender": computed.details.gender,
    "system.details.class_name": computed.details.class_name,
    "system.details.mass": computed.details.mass,
    "system.attributes": computed.attributes,
    "system.resources.hp": kept.hp,
    "system.resources.stamina": kept.stamina,
    "system.resources.zones": kept.zones,
    "system.inventory.carry_capacity": computed.inventory.carry_capacity,
    // Active magic is strictly Female Human / Female Elf only; always cleared when ineligible.
    [`flags.${FLAG_SCOPE}.activeMagic`]: computed.activeMagic,
  };
  if (isGenericPortrait(currentImg)) {
    patch.img = img;
    const tokenSrc = actor.prototypeToken?.texture?.src || "";
    if (isGenericPortrait(tokenSrc)) {
      patch["prototypeToken.texture.src"] = img;
    }
  }
  await actor.update(patch);
  await syncSkills(actor, computed.skills);
  return computed;
}

async function syncSkills(actor, wanted) {
  const existing = actor.items.filter((i) => i.type === "skill");
  const { removeIds, updates, create } = planSkillSync(existing, wanted);
  if (removeIds.length) await actor.deleteEmbeddedDocuments("Item", removeIds, { breathApply: true });
  if (updates.length) await actor.updateEmbeddedDocuments("Item", updates, { breathApply: true });
  if (create.length) await actor.createEmbeddedDocuments("Item", create, { breathApply: true });
}

export function previewAssignment(actor, incoming, raceDocs = []) {
  const plan = planIdentityDrop({ items: [...actor.items], incoming, raceDocs });
  return { ok: plan.ok, reasons: plan.reasons, plan };
}

export class BreathActorSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["breath", "sheet", "actor"],
    position: { width: 920, height: 920 },
    form: { submitOnChange: true },
    window: { resizable: true },
    actions: {
      openItem: BreathActorSheet.#openItem,
      deleteItem: BreathActorSheet.#deleteItem,
      rollSkill: BreathActorSheet.#rollSkill,
      setStance: BreathActorSheet.#setStance,
      drawWeapon: BreathActorSheet.#drawWeapon,
      attack: BreathActorSheet.#attack,
      ambush: BreathActorSheet.#ambush,
      ignoreActionLimit: BreathActorSheet.#ignoreActionLimit,
      openArmory: BreathActorSheet.#openArmory,
    },
  };
  static PARTS = { sheet: { template: "systems/breath-and-the-veil/templates/actor-sheet.hbs" } };

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const actor = this.document;
    ctx.actor = actor;
    ctx.system = actor.system;
    ctx.gripChoices = { two_hands: "BREATH.TwoHands", one_hand: "BREATH.OneHand" };
    ctx.isCharacter = actor.type === "character";
    ctx.attributes = ATTRIBUTES.map((key) => ({
      key, label: game.i18n.localize(`BREATH.Attr.${key}`),
      ...actor.system.attributes[key],
    }));
    ctx.groups = ITEM_GROUPS.map((type) => ({
      type, label: game.i18n.localize(`TYPES.Item.${type}`),
      items: actor.items.filter((i) => i.type === type),
    })).filter((g) => g.items.length);
    ctx.biography = await foundry.applications.ux.TextEditor.implementation.enrichHTML(actor.system.biography, { relativeTo: actor });
    const parts = identityItems(actor);
    const computed = computeCharacter({ ...parts, talents: talentIds(actor) });
    // Race traits stay on the actor for system use, but only the GM sees them on the sheet.
    ctx.features = game.user?.isGM ? computed.features : computed.features.filter((f) => f.source !== "race");
    ctx.skills = await Promise.all(actor.items.filter((i) => i.type === "skill").map(async (i) => ({
      id: i.id, name: i.name, rank: i.system?.rank ?? 0,
      roll: actor.isOwner ? await sheetRoll(actor, i) : null,
    })));
    if (!ctx.skills.length) ctx.skills = startingSkills(parts.classItem).map((s) => ({
      id: "", name: s.source_id.replace(/_/g, " "), rank: s.rank,
    }));
    const zones = actor.system.resources.zones || computed.resources.zones || {};
    const summed = sumZones(zones);
    const hp = summed.max ? summed : actor.system.resources.hp;
    const sta = actor.system.resources.stamina;
    ctx.hpPct = hp.max ? Math.max(0, Math.min(100, (100 * hp.value) / hp.max)) : 0;
    ctx.staPct = sta.max ? Math.max(0, Math.min(100, (100 * sta.value) / sta.max)) : 0;
    ctx.hpValue = hp.value;
    ctx.hpMax = hp.max;
    const zero = zonesAtZero(zones);
    ctx.zonesAtZero = zero.length;
    ctx.collapseAt = COLLAPSE_ZONES_AT_ZERO;
    ctx.vitalDown = zero.filter((id) => VITAL_ZONES.includes(id)).map((id) => game.i18n.localize(`BREATH.Zone.${id}`));
    ctx.zoneBoxes = ZONE_LAYOUT.map((box) => {
      const z = zones[box.id] || { value: 0, max: 0 };
      const pct = z.max ? Math.max(0, Math.min(100, (100 * z.value) / z.max)) : 0;
      return {
        ...box,
        label: game.i18n.localize(`BREATH.Zone.${box.id}`),
        value: z.value,
        max: z.max,
        pct,
        dead: z.value <= 0,
      };
    });
    const cap = actor.system.inventory?.carry_capacity
      || carryCapacity({
        strength: actor.system.attributes.strength?.value,
        gender: actor.system.details?.gender,
        race: actor.system.details?.race,
        talents: talentIds(actor),
      });
    ctx.carryCapacity = Math.round(cap * 10) / 10;
    const live = sumCarriedWeight(actor.items);
    ctx.carriedWeight = Math.round((live || actor.system.inventory?.carried_weight || 0) * 10) / 10;
    const art = portraitPath(actor.system.details?.race, actor.system.details?.gender);
    ctx.portrait = typeof art === "string" ? art : await resolveArt(art.preferred, actor.img || art.fallback);
    ctx.lockNotice = computed.ok ? "" : computed.reasons.join(" ");
    ctx.fight = combatContext(actor);
    ctx.collapsed = !!ctx.fight.collapsed;
    ctx.collapseNotice = ctx.fight.collapseNotice;
    return ctx;
  }

  async _onRender(context, options) {
    await super._onRender?.(context, options);
    // the guard picker is not a form field: a guard change goes through the start-of-turn stance rule
    this.element?.querySelector?.("select[data-breath-guard]")?.addEventListener("change", (event) => {
      setStance(this.document, { guard: event.currentTarget.value });
    });
  }

  static #openArmory() {
    openArmory(this.document);
  }
  static #openItem(event, target) {
    this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId)?.sheet.render(true);
  }
  static async #rollSkill(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (item) await rollSkillTest(this.document, item);
  }
  static async #setStance(event, target) {
    await setStance(this.document, { stance: target.dataset.stance });
  }
  static async #drawWeapon(event, target) {
    await drawWeapon(this.document, target.closest("[data-item-id]")?.dataset.itemId);
  }
  static async #attack(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (item) await attackWith(this.document, item);
  }
  static async #ambush(event, target) {
    if (game.user?.isGM) await setAmbush(target.dataset.on === "1");
  }
  static async #ignoreActionLimit(event, target) {
    if (game.user?.isGM) await setIgnoreActionLimit(target.dataset.on === "1");
  }
  static async #deleteItem(event, target) {
    await this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId)?.delete();
  }
}

export class BreathItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["breath", "sheet", "item"],
    position: { width: 640, height: 720 },
    form: { submitOnChange: true },
    window: { resizable: true },
  };
  static PARTS = { sheet: { template: "systems/breath-and-the-veil/templates/item-sheet.hbs" } };

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const item = this.document;
    ctx.item = item;
    ctx.system = item.system;
    ctx.typeLabel = game.i18n.localize(`TYPES.Item.${item.type}`);
    ctx.isWeapon = item.type === "weapon";
    ctx.isArmor = item.type === "armor";
    ctx.isClass = item.type === "class";
    ctx.durability = durabilitySheetView(item);
    ctx.description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(item.system.description, { relativeTo: item });
    ctx.page = ctx.isClass ? classPageView(item) : null;
    if (item.type === "class") {
      const art = classIconPath(item.system.source_id || item.name);
      ctx.icon = typeof art === "string" ? art : await resolveArt(art.preferred, item.img || art.fallback);
    } else {
      ctx.icon = item.img;
    }
    return ctx;
  }
}

export { IDENTITY, identityItems };

/** Durability v1, item sheet: weapon / shield "current / current max" with marks, armour per zone. Visible numbers only. */
export function durabilitySheetView(item) {
  const isShield = item?.type === "gear" && (item.system?.rules?.item_kind === "shield" || item.system?.rules?.durability != null);
  if (!(item?.type === "weapon" || item?.type === "armor" || isShield)) return null;
  const d = durabilitySummary(isShield ? { type: "gear", system: item.system } : item);
  if (!d) return null;
  if (d.kind === "armor") {
    if (!d.zones.length) return null;
    return { kind: "armor", zones: d.zones.map((z) => ({ zone: z.zone, label: game.i18n.localize("BREATH.Zone." + z.zone),
      text: z.destroyed ? game.i18n.localize("BREATH.DurabilityDestroyed")
        : z.broken ? game.i18n.localize("BREATH.DurabilityBroken")
        : fmtDur(z.value) + " / " + fmtDur(z.max) + (z.marks ? " (" + z.marks + " " + game.i18n.localize("BREATH.Fight.DurabilityMarks") + ")" : "") })) };
  }
  return { kind: d.kind, text: d.destroyed ? game.i18n.localize("BREATH.DurabilityDestroyed")
    : fmtDur(d.value) + " / " + fmtDur(d.max) + (d.marks ? " (" + d.marks + " " + game.i18n.localize("BREATH.Fight.DurabilityMarks") + ")" : "")
    + (d.broken && !d.destroyed ? " - " + game.i18n.localize("BREATH.DurabilityBroken") : "") };
}
