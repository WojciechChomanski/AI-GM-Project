// Breath and the Veil — Foundry VTT v14 Armory Application (read-only preview window).
// Uses HandlebarsApplicationMixin(ApplicationV2) matching system conventions in module/sheets.mjs.
// Never mutates actor, item, world or combat documents. Hidden stats are never read or displayed.

import {
  ARMOR_TIERS,
  EQUIPMENT_ROWS,
  COMPLETE_SUIT_CATALOG,
  ANATOMY_ZONES,
  PARCHMENT_VIEWBOX,
  FIGURE_VIEWBOX,
  resolveRowIcon,
  resolveRowItemArt,
  DEMO_FIXTURE,
  RULES_REFERENCE,
  buildActorSnapshot,
  createPreviewState,
  applyPreviewChange,
  evaluatePreview,
  diffEvaluations,
  savedSetScopeKey,
  buildSavedSetRecord,
  validateSavedSet,
  restorePreviewFromSavedSet,
  tierLabel,
  tierGroup,
} from "./armory-rules.mjs";

const ID = "breath-and-the-veil";
const SETTING_SAVED_SETS = "armorySavedSets";
const OPEN_ARMORIES = new Map();

function safeKey(raw) {
  return String(raw || "actor").replace(/[^a-zA-Z0-9_-]/g, "_");
}

function makeSegmentedBar(pct, segments = 16) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const filled = Math.round((clamped / 100) * segments);
  const out = [];
  for (let i = 0; i < segments; i += 1) out.push({ filled: i < filled });
  return out;
}

/** Pure view-model builder shared by Foundry ApplicationV2 and headless template verification. */
export function prepareArmoryViewModel({
  actor,
  state,
  savedSets = [],
  actorChangedExternally = false,
  isReadOnlyUser = false,
  worldId = "default",
  userId = "anon",
}) {
  const snapshot = buildActorSnapshot(actor);
  const previewState = state.preview || createPreviewState(snapshot, { mode: "actor" });
  const isDemo = previewState.mode === "demo";

  const basePreview = createPreviewState(snapshot, { mode: "actor" });
  const baseEval = evaluatePreview(snapshot, basePreview);
  const evalResult = evaluatePreview(snapshot, previewState);
  const comparison = diffEvaluations(baseEval, evalResult);

  // Build left-column equipment rows (exact order of 01-Character.png).
  const equipmentRows = EQUIPMENT_ROWS.map((row) => {
    const ov = previewState.rowOverrides?.[row.id] || { tier: "Unequipped", direction: "none" };
    const expanded = state.selectedRowId === row.id;
    const grp = tierGroup(ov.tier);
    const dir = ov.tier === "Unequipped" ? "none" : (row.linkedSides ? "both" : (ov.direction || "both"));
    const dirLabel = dir === "both" ? "Front & Back"
      : dir === "front" ? "Front only"
      : dir === "back" ? "Back only"
      : "None";

    const dynamicIcon = resolveRowIcon(row.id, ov.tier);
    const itemArt = resolveRowItemArt(row.id, ov.tier);
    return {
      ...row,
      icon: dynamicIcon,
      itemArt,
      tier: ov.tier,
      tierLabel: tierLabel(ov.tier),
      tierGroup: grp,
      direction: dir,
      directionLabel: dirLabel,
      isUnequipped: ov.tier === "Unequipped",
      expanded,
      tiers: ARMOR_TIERS.map((t) => ({ ...t, selected: t.id === ov.tier })),
      directions: row.linkedSides
        ? [
            { id: "both", label: "Linked (Front & Back)", selected: dir === "both" },
            { id: "none", label: "None", selected: dir === "none" },
          ]
        : [
            { id: "both", label: "Both", selected: dir === "both" },
            { id: "front", label: "Front only", selected: dir === "front" },
            { id: "back", label: "Back only", selected: dir === "back" },
            { id: "none", label: "None", selected: dir === "none" },
          ],
    };
  });

  // Build SVG overlay zones registered to the single 689x629 parchment coordinate system.
  const overlayZones = ANATOMY_ZONES.map((z) => {
    const cov = evalResult.zoneCoverage[z.id];
    const selected = state.selectedZoneId === z.id || state.selectedRowId === z.rowId;
    return {
      id: z.id,
      rowId: z.rowId,
      label: z.label,
      frontLabel: z.frontLabel,
      backLabel: z.backLabel,
      linkedSides: z.linkedSides,
      selected,
      frontPath: z.front.path,
      backPath: z.back.path,
      frontAnchorX: z.front.anchor[0],
      frontAnchorY: z.front.anchor[1],
      backAnchorX: z.back.anchor[0],
      backAnchorY: z.back.anchor[1],
      frontGroup: cov.frontGroup,
      backGroup: cov.backGroup,
      frontTierLabel: cov.frontLabelTier,
      backTierLabel: cov.backLabelTier,
      undirected: cov.undirected,
      hpValue: cov.hp.value,
      hpMax: cov.hp.max,
    };
  });

  // Build Condition tab data (isolated Demo markers vs real actor recorded injuries/durability).
  const rawInjuries = isDemo ? DEMO_FIXTURE.demoConditions.injuries : snapshot.conditions.injuries;
  const rawDamage = isDemo ? DEMO_FIXTURE.demoConditions.equipmentDamage : snapshot.conditions.equipmentDamage;
  const hasBleeding = rawInjuries.some((i) => i.kind === "bleeding" || /bleed/i.test(String(i.status || "")));
  const hasDamagedArmor = rawDamage.length > 0;

  const makeMarker = ({ id, kind, label, zoneId, surface, fallbackPt }) => {
    const z = ANATOMY_ZONES.find((a) => a.id === zoneId);
    const side = surface === "back" ? "back" : "front";
    const pt = z ? (side === "back" ? z.back.anchor : z.front.anchor) : fallbackPt;
    const goRight = pt[0] >= 448;
    const lx = goRight ? Math.min(820, pt[0] + 135) : Math.max(76, pt[0] - 135);
    const ly = Math.max(84, pt[1] - 64);
    return {
      id,
      kind,
      label,
      surface: side,
      ax: pt[0],
      ay: pt[1],
      lx,
      ly,
      zonePath: z && kind === "bleeding" ? (side === "back" ? z.back.path : z.front.path) : null,
    };
  };

  const markers = isDemo
    ? [
        makeMarker({
          id: "demo-m-bleed",
          kind: "bleeding",
          label: "Right calf: Bleeding",
          zoneId: "right_lower_leg",
          surface: "back",
          fallbackPt: [550, 1260],
        }),
        makeMarker({
          id: "demo-m-dent",
          kind: "damaged",
          label: "Left vambrace: Dented",
          zoneId: "left_lower_arm",
          surface: "front",
          fallbackPt: [634, 666],
        }),
      ]
    : [
        ...rawInjuries.map((inj, idx) =>
          makeMarker({
            id: inj.id || `inj-${idx}`,
            kind: inj.kind || "bleeding",
            label: `${inj.label}: ${inj.status}`,
            zoneId: inj.zone,
            surface: inj.surface || "front",
            fallbackPt: [448, 430],
          })
        ),
        ...rawDamage.map((dmg, idx) =>
          makeMarker({
            id: dmg.id || `dmg-${idx}`,
            kind: "damaged",
            label: `${dmg.label}: ${dmg.status}`,
            zoneId: dmg.zone,
            surface: dmg.surface || "front",
            fallbackPt: [448, 430],
          })
        ),
      ];

  const conditionData = {
    badge: isDemo ? DEMO_FIXTURE.badgeCondition : "Recorded",
    isDemo,
    hasBleeding,
    hasDamagedArmor,
    injuries: rawInjuries,
    equipmentDamage: rawDamage,
    durabilityZones: isDemo ? [] : (snapshot.conditions.durabilityZones || []),
    gearDurability: isDemo ? [] : (snapshot.conditions.gearDurability || []),
    otherSummary: isDemo
      ? DEMO_FIXTURE.demoConditions.otherSummary
      : rawInjuries.length
        ? `${snapshot.zonesAtZero.length} / ${snapshot.collapseAtZones} zones at 0 HP · Pain penalty ${snapshot.conditions.pain}`
        : "No injuries recorded",
    markers,
    frontMarkers: markers.filter((m) => m.surface === "front"),
    backMarkers: markers.filter((m) => m.surface === "back"),
  };

  // Build Set Totals right-column view model.
  let totals;
  if (isDemo && !previewState.dirty) {
    totals = {
      badge: DEMO_FIXTURE.badgeTotals,
      isDemo: true,
      protectionLabel: DEMO_FIXTURE.demoTotals.protectionLabel,
      protectionSub: "Demonstration score (no global formula approved)",
      protectionBars: makeSegmentedBar(DEMO_FIXTURE.demoTotals.protectionPct, 16),
      weightLabel: DEMO_FIXTURE.demoTotals.weightLabel,
      weightSub: "Demonstration weight (not assigned to actor)",
      weightBars: makeSegmentedBar(DEMO_FIXTURE.demoTotals.weightPct, 16),
      staminaLabel: DEMO_FIXTURE.demoTotals.staminaCostLabel,
      staminaSub: "Demonstration AP value (stamina & AP are distinct)",
      staminaBars: makeSegmentedBar(DEMO_FIXTURE.demoTotals.staminaCostPct, 16),
      frontCoverageLabel: DEMO_FIXTURE.demoTotals.frontCoverageLabel,
      frontCoveragePct: DEMO_FIXTURE.demoTotals.frontCoveragePct,
      backCoverageLabel: DEMO_FIXTURE.demoTotals.backCoverageLabel,
      backCoveragePct: DEMO_FIXTURE.demoTotals.backCoveragePct,
      coverageNote: "11-region demonstration count",
      exposedSummary: DEMO_FIXTURE.demoTotals.exposedSummary,
    };
  } else {
    const r = evalResult.ratingSummary;
    const protectionLabel = evalResult.modularWeightUnknown
      ? "Unspecified"
      : (r ? `S ${r.slashing} / P ${r.piercing} / B ${r.blunt}` : "0 / 0 / 0");
    const maxRating = r ? Math.max(r.slashing, r.piercing, r.blunt) : 0;
    const protectionPct = evalResult.modularWeightUnknown ? 0 : Math.min(100, Math.round((maxRating / 16) * 100));

    const ld = evalResult.load;
    const weightLabel = evalResult.modularWeightUnknown
      ? `${ld.carriedKg} kg + unknown`
      : `${ld.carriedKg} kg`;
    const weightSub = `Worn ${ld.wornMassKg} kg · Pack ${ld.backpackMassKg} kg · Cap ${ld.capacityKg} kg (${ld.loadBand})`;
    const weightPct = Math.min(100, Math.round(ld.ratioPct || 0));

    const apPen = ld.actionEconomy?.ap_penalty ?? 0;
    const spdPen = ld.actionEconomy?.speed_penalty_pct ?? 0;
    const staPen = evalResult.staminaPenaltyTotal;
    const staminaLabel = staPen == null
      ? "Unspecified"
      : `${staPen} STA · -${apPen} AP`;
    const staminaSub = `AP band: ${ld.actionEconomy?.economy_band || "light"} (-${spdPen}% speed${ld.actionEconomy?.placeholder ? ", placeholder" : ""}) · Pool ${snapshot.stamina.value}/${snapshot.stamina.max}`;
    const staminaPct = staPen == null ? 0 : Math.min(100, Math.round((staPen / 15) * 100));

    const fPct = Math.round((evalResult.coverageCounts.front / evalResult.coverageCounts.total) * 100);
    const bPct = Math.round((evalResult.coverageCounts.back / evalResult.coverageCounts.total) * 100);

    totals = {
      badge: previewState.dirty ? "Preview" : "Live actor",
      isDemo: false,
      protectionLabel,
      protectionSub: evalResult.modularWeightUnknown
        ? "Mixed-piece ratings undecided; complete suits use rules/armors.json"
        : "Slashing / Piercing / Blunt (no aggregate 0–100 rule)",
      protectionBars: makeSegmentedBar(protectionPct, 16),
      weightLabel,
      weightSub,
      weightBars: makeSegmentedBar(weightPct, 16),
      staminaLabel,
      staminaSub,
      staminaBars: makeSegmentedBar(staminaPct, 16),
      frontCoverageLabel: `${evalResult.coverageCounts.front} / ${evalResult.coverageCounts.total}`,
      frontCoveragePct: fPct,
      backCoverageLabel: `${evalResult.coverageCounts.back} / ${evalResult.coverageCounts.total}`,
      backCoveragePct: bPct,
      coverageNote: evalResult.hasUndirectedSource
        ? "13 official hit zones (undirected suit covers front & back; directional active in combat)"
        : "13 official hit zones (directional coverage active in combat)",
      exposedSummary: evalResult.exposedSummary,
    };
  }

  // Filter saved sets to this world + user + actorUuid scope and validate item refs.
  const scopeKey = savedSetScopeKey({ worldId, userId, actorUuid: snapshot.actorUuid });
  const scopedSavedSets = (savedSets || [])
    .filter((s) => s.scopeKey === scopeKey)
    .map((s) => {
      const check = validateSavedSet(s, snapshot);
      return {
        ...s,
        stale: !check.ok,
        missingItems: check.missingItems,
      };
    });

  // Preset dropdown options
  const presets = [
    ...(isDemo ? [{ id: "demo_mixed", label: "Mixed set", selected: previewState.presetId === "demo_mixed" }] : []),
    { id: "actor_current", label: isDemo ? "Live actor equipment" : "Current actor equipment", selected: previewState.presetId === "actor_current" },
    { id: "custom_mixed", label: "Mixed set (custom preview)", selected: previewState.presetId === "custom_mixed" },
    { id: "unequipped", label: "Unequipped (bare preview)", selected: previewState.presetId === "unequipped" },
    ...COMPLETE_SUIT_CATALOG.filter((s) => s.tier !== "Unequipped").map((s) => ({
      id: s.id,
      label: `${s.name} (${tierLabel(s.tier)}, ${s.weight} kg)`,
      selected: previewState.presetId === s.id,
    })),
  ];

  // Actor physical items for carried-location preview (body <-> backpack <-> removed)
  const carriedItems = snapshot.items.map((it) => {
    const loc = previewState.itemLocationOverrides?.[it.id] ?? it.location;
    return {
      id: it.id,
      name: it.name,
      type: it.type,
      weightLabel: it.missingWeight ? "Unknown weight" : `${it.weight} kg`,
      missingWeight: it.missingWeight,
      location: loc,
      isBody: loc === "body",
      isBackpack: loc === "backpack",
      isRemoved: loc === "removed",
      conditionLabel: it.condition?.label || "",
    };
  });

  const navTab = state.navTab || "armory";
  const stageTab = state.stageTab || "character";

  return {
    actorName: isDemo ? DEMO_FIXTURE.actorName : snapshot.actorName,
    heroSubtitle: isDemo
      ? DEMO_FIXTURE.subtitle
      : `${snapshot.race} ◆ ${snapshot.className ? snapshot.className.replace(/_/g, " ") : "Common equipment"}${snapshot.isToken ? " ◆ Token" : ""}`,
    isDemo,
    isReadOnlyUser,
    actorChangedExternally,
    navTab,
    isNavArmory: navTab === "armory",
    isNavCompare: navTab === "compare",
    isNavSaved: navTab === "saved",
    isNavRules: navTab === "rules",
    stageTab,
    isStageCharacter: stageTab === "character",
    isStageProtection: stageTab === "protection",
    isStageCondition: stageTab === "condition",
    useCrusaderArt: evalResult.useCrusaderArt,
    useLayeredArt: evalResult.layeredFigures.supported,
    layeredFigures: evalResult.layeredFigures,
    bodyType: evalResult.bodyType,
    figureViewBox: FIGURE_VIEWBOX,
    fallbackArtLabel: `${snapshot.race} ${snapshot.gender} — Schematic fallback (no layered figure in current art pack)`,
    viewBox: PARCHMENT_VIEWBOX,
    equipmentRows,
    presets,
    overlayZones,
    totals,
    conditionData,
    snapshot,
    evalResult,
    comparison,
    carriedItems,
    savedSets: scopedSavedSets,
    saveDraftName: state.saveDraftName || "",
    saveNotice: state.saveNotice || "",
    rulesReference: RULES_REFERENCE,
  };
}

// Build the Foundry ApplicationV2 class only when Foundry globals are present (safe to import in Node tests!).
function createArmoryApplicationClass() {
  const api = globalThis.foundry?.applications?.api;
  if (!api?.ApplicationV2 || !api?.HandlebarsApplicationMixin) return null;

  const { ApplicationV2, HandlebarsApplicationMixin } = api;

  return class BreathArmoryApp extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      classes: ["breath-armory-window"],
      position: { width: 1440, height: 920 },
      window: {
        title: "BREATH.Armory.WindowTitle",
        resizable: true,
        minimizable: true,
      },
      actions: {
        switchNav: BreathArmoryApp.#switchNav,
        switchStage: BreathArmoryApp.#switchStage,
        toggleRow: BreathArmoryApp.#toggleRow,
        selectZone: BreathArmoryApp.#selectZone,
        resetPreview: BreathArmoryApp.#resetPreview,
        toggleDemo: BreathArmoryApp.#toggleDemo,
        removeAllArmor: BreathArmoryApp.#removeAllArmor,
        saveSetQuick: BreathArmoryApp.#saveSetQuick,
        openCompare: BreathArmoryApp.#openCompare,
        loadSavedSet: BreathArmoryApp.#loadSavedSet,
        deleteSavedSet: BreathArmoryApp.#deleteSavedSet,
        rebaseActor: BreathArmoryApp.#rebaseActor,
        setItemLocation: BreathArmoryApp.#setItemLocation,
      },
    };

    static PARTS = {
      main: {
        template: "systems/breath-and-the-veil/templates/armory.hbs",
      },
    };

    constructor(actor, options = {}) {
      const actorKey = safeKey(actor?.uuid || actor?.id);
      super({
        ...options,
        id: `breath-armory-${actorKey}`,
        window: {
          ...(options.window || {}),
          title: `The Breath & the Veil — Armory (${actor?.name || "Character"})`,
        },
      });
      this.actor = actor;
      const snap = buildActorSnapshot(actor);
      this._state = {
        navTab: "armory",
        stageTab: "character",
        selectedRowId: null,
        selectedZoneId: null,
        saveDraftName: "",
        saveNotice: "",
        preview: createPreviewState(snap, { mode: options.demoMode ? "demo" : "actor" }),
      };
      this._actorChangedExternally = false;
      this._hookIds = [];
    }

    _readSavedSets() {
      try {
        const raw = globalThis.game?.settings?.get(ID, SETTING_SAVED_SETS);
        return Array.isArray(raw) ? raw : [];
      } catch (_) {
        return [];
      }
    }

    async _writeSavedSets(sets) {
      try {
        await globalThis.game?.settings?.set(ID, SETTING_SAVED_SETS, sets);
      } catch (_) {
        /* ignore in mock environment */
      }
    }

    async _prepareContext() {
      const user = globalThis.game?.user;
      const worldId = globalThis.game?.world?.id || "default";
      const userId = user?.id || "anon";
      const isReadOnlyUser = Boolean(this.actor && user && !this.actor.isOwner);
      return prepareArmoryViewModel({
        actor: this.actor,
        state: this._state,
        savedSets: this._readSavedSets(),
        actorChangedExternally: this._actorChangedExternally,
        isReadOnlyUser,
        worldId,
        userId,
      });
    }

    _bindHooks() {
      if (this._hookIds.length || !globalThis.Hooks) return;
      const targetUuid = this.actor?.uuid || this.actor?.id;
      const onActorChange = (doc) => {
        const docUuid = doc?.uuid || doc?.id;
        const parentUuid = doc?.parent?.uuid || doc?.parent?.id;
        if (docUuid === targetUuid || parentUuid === targetUuid) {
          this._actorChangedExternally = true;
          this.render({ force: false });
        }
      };
      for (const hookName of ["updateActor", "createItem", "updateItem", "deleteItem"]) {
        const id = globalThis.Hooks.on(hookName, onActorChange);
        this._hookIds.push([hookName, id]);
      }
    }

    _unbindHooks() {
      if (!globalThis.Hooks) return;
      for (const [hookName, id] of this._hookIds) {
        globalThis.Hooks.off(hookName, id);
      }
      this._hookIds = [];
    }

    async _onRender(context, options) {
      await super._onRender?.(context, options);
      this._bindHooks();
      const root = this.element;
      if (!root) return;

      // Preset select
      root.querySelector("select[data-armory-preset]")?.addEventListener("change", (ev) => {
        const presetId = ev.currentTarget.value;
        if (presetId === "actor_current") {
          const snap = buildActorSnapshot(this.actor);
          this._state.preview = createPreviewState(snap, { mode: "actor" });
        } else if (presetId === "demo_mixed") {
          const snap = buildActorSnapshot(this.actor);
          this._state.preview = createPreviewState(snap, { mode: "demo" });
        } else {
          this._state.preview = applyPreviewChange(this._state.preview, { type: "applyPreset", presetId });
        }
        this._state.saveNotice = "";
        this.render({ force: false });
      });

      // Row tier & direction selects
      root.querySelectorAll("select[data-armory-tier]").forEach((el) => {
        el.addEventListener("change", (ev) => {
          const rowId = ev.currentTarget.dataset.armoryTier;
          this._state.preview = applyPreviewChange(this._state.preview, {
            type: "setRow",
            rowId,
            tier: ev.currentTarget.value,
          });
          this.render({ force: false });
        });
      });

      root.querySelectorAll("select[data-armory-dir]").forEach((el) => {
        el.addEventListener("change", (ev) => {
          const rowId = ev.currentTarget.dataset.armoryDir;
          this._state.preview = applyPreviewChange(this._state.preview, {
            type: "setRow",
            rowId,
            direction: ev.currentTarget.value,
          });
          this.render({ force: false });
        });
      });

      // Save set name input
      root.querySelector("input[data-armory-save-name]")?.addEventListener("input", (ev) => {
        this._state.saveDraftName = ev.currentTarget.value;
      });
    }

    async close(options = {}) {
      this._unbindHooks();
      OPEN_ARMORIES.delete(this.id);
      return super.close(options);
    }

    static #switchNav(event, target) {
      const nav = target.dataset.nav;
      if (nav) {
        this._state.navTab = nav;
        this._state.saveNotice = "";
        this.render({ force: false });
      }
    }

    static #switchStage(event, target) {
      const stage = target.dataset.stage;
      if (stage) {
        this._state.stageTab = stage;
        this.render({ force: false });
      }
    }

    static #toggleRow(event, target) {
      const rowId = target.dataset.rowId;
      this._state.selectedRowId = this._state.selectedRowId === rowId ? null : rowId;
      this._state.selectedZoneId = null;
      this.render({ force: false });
    }

    static #selectZone(event, target) {
      const zoneId = target.dataset.zoneId;
      const rowId = target.dataset.rowId;
      this._state.selectedZoneId = zoneId || null;
      if (rowId) this._state.selectedRowId = rowId;
      this.render({ force: false });
    }

    static #resetPreview() {
      const snap = buildActorSnapshot(this.actor);
      const mode = this._state.preview?.mode === "demo" ? "demo" : "actor";
      this._state.preview = createPreviewState(snap, { mode });
      this._state.selectedRowId = null;
      this._state.selectedZoneId = null;
      this._state.saveNotice = "";
      this.render({ force: false });
    }

    static #toggleDemo() {
      const snap = buildActorSnapshot(this.actor);
      const nextMode = this._state.preview?.mode === "demo" ? "actor" : "demo";
      this._state.preview = createPreviewState(snap, { mode: nextMode });
      this._state.selectedRowId = null;
      this._state.selectedZoneId = null;
      this._state.saveNotice = "";
      this.render({ force: false });
    }

    static #removeAllArmor() {
      const snap = buildActorSnapshot(this.actor);
      const armorIds = snap.items.filter((i) => i.type === "armor").map((i) => i.id);
      this._state.preview = applyPreviewChange(this._state.preview, {
        type: "removeAllArmor",
        armorItemIds: armorIds,
      });
      this.render({ force: false });
    }

    static #openCompare() {
      this._state.navTab = "compare";
      this.render({ force: false });
    }

    static async #saveSetQuick() {
      const snap = buildActorSnapshot(this.actor);
      const worldId = globalThis.game?.world?.id || "default";
      const userId = globalThis.game?.user?.id || "anon";
      const name = (this._state.saveDraftName || "").trim()
        || `${snap.actorName} — ${this._state.preview.presetId.replace(/_/g, " ")}`;
      const record = buildSavedSetRecord({
        name,
        previewState: this._state.preview,
        snapshot: snap,
        worldId,
        userId,
      });
      const existing = this._readSavedSets();
      await this._writeSavedSets([record, ...existing]);
      this._state.saveDraftName = "";
      this._state.saveNotice = `Saved preview "${record.name}" (actor equipment unchanged).`;
      this.render({ force: false });
    }

    static #loadSavedSet(event, target) {
      const setId = target.dataset.setId;
      const found = this._readSavedSets().find((s) => s.id === setId);
      if (!found) return;
      const snap = buildActorSnapshot(this.actor);
      this._state.preview = restorePreviewFromSavedSet(found, snap);
      this._state.navTab = "armory";
      this._state.saveNotice = `Loaded preview "${found.name}".`;
      this.render({ force: false });
    }

    static async #deleteSavedSet(event, target) {
      const setId = target.dataset.setId;
      const remaining = this._readSavedSets().filter((s) => s.id !== setId);
      await this._writeSavedSets(remaining);
      this.render({ force: false });
    }

    static #rebaseActor() {
      const snap = buildActorSnapshot(this.actor);
      this._state.preview = createPreviewState(snap, { mode: "actor" });
      this._actorChangedExternally = false;
      this.render({ force: false });
    }

    static #setItemLocation(event, target) {
      const id = target.dataset.itemId;
      const location = target.dataset.location;
      if (id && location) {
        this._state.preview = applyPreviewChange(this._state.preview, {
          type: "setItemLocation",
          itemId: id,
          location,
        });
        this.render({ force: false });
      }
    }
  };
}

export function openArmory(actor, options = {}) {
  if (!actor) return null;
  const AppClass = createArmoryApplicationClass();
  if (!AppClass) return null;
  const id = `breath-armory-${safeKey(actor.uuid || actor.id)}`;
  const existing = OPEN_ARMORIES.get(id);
  if (existing) {
    existing.render({ force: true });
    existing.bringToFront?.();
    return existing;
  }
  const app = new AppClass(actor, options);
  OPEN_ARMORIES.set(id, app);
  app.render({ force: true });
  return app;
}

export function registerArmory() {
  if (typeof globalThis.Hooks === "undefined") return;
  globalThis.Hooks.once("init", () => {
    globalThis.game?.settings?.register(ID, SETTING_SAVED_SETS, {
      name: "BREATH.Armory.SettingSavedSets",
      scope: "client",
      config: false,
      type: Array,
      default: [],
    });
  });
  globalThis.Hooks.once("ready", () => {
    globalThis.game.breath = globalThis.game.breath || {};
    globalThis.game.breath.openArmory = openArmory;
  });
}
