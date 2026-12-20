// Breath and the Veil — Armory v2 layered art resolver (pure ES module, no Foundry globals).
// Drives figure stacking from assets/armory/manifest.json in exact draw order: base -> legs -> torso -> arms -> cap.

export const ARMORY_ASSET_BASE = "systems/breath-and-the-veil/assets/armory";

export const ARMORY_MANIFEST = Object.freeze({
  "canvas": [
    896,
    1540
  ],
  "origin": [
    0,
    0
  ],
  "order": [
    "base",
    "legs",
    "torso",
    "arms",
    "cap"
  ],
  "bodies": {
    "human-male": {
      "front": {
        "base": "base/human-male-unarmored-front.png",
        "layers": {
          "legs": {
            "light-light": "layers/human-male/human-male-light-light-legs-front.png",
            "medium": "layers/human-male/human-male-medium-legs-front.png",
            "heavy": "layers/human-male/human-male-heavy-legs-front.png"
          },
          "torso": {
            "light-light": "layers/human-male/human-male-light-light-torso-front.png",
            "medium": "layers/human-male/human-male-medium-torso-front.png",
            "heavy": "layers/human-male/human-male-heavy-torso-front.png"
          },
          "arms": {
            "light-light": "layers/human-male/human-male-light-light-arms-front.png",
            "medium": "layers/human-male/human-male-medium-arms-front.png",
            "heavy": "layers/human-male/human-male-heavy-arms-front.png"
          },
          "cap": {
            "light-light": "layers/human-male/human-male-light-light-leather-cap-front.png"
          }
        }
      },
      "back": {
        "base": "base/human-male-unarmored-back.png",
        "layers": {
          "legs": {
            "light-light": "layers/human-male/human-male-light-light-legs-back.png",
            "medium": "layers/human-male/human-male-medium-legs-back.png",
            "heavy": "layers/human-male/human-male-heavy-legs-back.png"
          },
          "torso": {
            "light-light": "layers/human-male/human-male-light-light-torso-back.png",
            "medium": "layers/human-male/human-male-medium-torso-back.png",
            "heavy": "layers/human-male/human-male-heavy-torso-back.png"
          },
          "arms": {
            "light-light": "layers/human-male/human-male-light-light-arms-back.png",
            "medium": "layers/human-male/human-male-medium-arms-back.png",
            "heavy": "layers/human-male/human-male-heavy-arms-back.png"
          },
          "cap": {
            "light-light": "layers/human-male/human-male-light-light-leather-cap-back.png"
          }
        }
      }
    },
    "human-female": {
      "front": {
        "base": "base/human-female-unarmored-front.png",
        "layers": {
          "legs": {
            "light-light": "layers/human-female/human-female-light-light-legs-front.png",
            "medium": "layers/human-female/human-female-medium-legs-front.png",
            "heavy": "layers/human-female/human-female-heavy-legs-front.png"
          },
          "torso": {
            "light-light": "layers/human-female/human-female-light-light-torso-front.png",
            "medium": "layers/human-female/human-female-medium-torso-front.png",
            "heavy": "layers/human-female/human-female-heavy-torso-front.png"
          },
          "arms": {
            "light-light": "layers/human-female/human-female-light-light-arms-front.png",
            "medium": "layers/human-female/human-female-medium-arms-front.png",
            "heavy": "layers/human-female/human-female-heavy-arms-front.png"
          },
          "cap": {
            "light-light": "layers/human-female/human-female-light-light-leather-cap-front.png"
          }
        }
      },
      "back": {
        "base": "base/human-female-unarmored-back.png",
        "layers": {
          "legs": {
            "light-light": "layers/human-female/human-female-light-light-legs-back.png",
            "medium": "layers/human-female/human-female-medium-legs-back.png",
            "heavy": "layers/human-female/human-female-heavy-legs-back.png"
          },
          "torso": {
            "light-light": "layers/human-female/human-female-light-light-torso-back.png",
            "medium": "layers/human-female/human-female-medium-torso-back.png",
            "heavy": "layers/human-female/human-female-heavy-torso-back.png"
          },
          "arms": {
            "light-light": "layers/human-female/human-female-light-light-arms-back.png",
            "medium": "layers/human-female/human-female-medium-arms-back.png",
            "heavy": "layers/human-female/human-female-heavy-arms-back.png"
          },
          "cap": {
            "light-light": "layers/human-female/human-female-light-light-leather-cap-back.png"
          }
        }
      }
    },
    "dwarf-male": {
      "front": {
        "base": "base/dwarf-male-unarmored-front.png",
        "layers": {
          "legs": {
            "light-light": "layers/dwarf-male/dwarf-male-light-light-legs-front.png",
            "medium": "layers/dwarf-male/dwarf-male-medium-legs-front.png",
            "heavy": "layers/dwarf-male/dwarf-male-heavy-legs-front.png"
          },
          "torso": {
            "light-light": "layers/dwarf-male/dwarf-male-light-light-torso-front.png",
            "medium": "layers/dwarf-male/dwarf-male-medium-torso-front.png",
            "heavy": "layers/dwarf-male/dwarf-male-heavy-torso-front.png"
          },
          "arms": {
            "light-light": "layers/dwarf-male/dwarf-male-light-light-arms-front.png",
            "medium": "layers/dwarf-male/dwarf-male-medium-arms-front.png",
            "heavy": "layers/dwarf-male/dwarf-male-heavy-arms-front.png"
          },
          "cap": {
            "light-light": "layers/dwarf-male/dwarf-male-light-light-leather-cap-front.png"
          }
        }
      },
      "back": {
        "base": "base/dwarf-male-unarmored-back.png",
        "layers": {
          "legs": {
            "light-light": "layers/dwarf-male/dwarf-male-light-light-legs-back.png",
            "medium": "layers/dwarf-male/dwarf-male-medium-legs-back.png",
            "heavy": "layers/dwarf-male/dwarf-male-heavy-legs-back.png"
          },
          "torso": {
            "light-light": "layers/dwarf-male/dwarf-male-light-light-torso-back.png",
            "medium": "layers/dwarf-male/dwarf-male-medium-torso-back.png",
            "heavy": "layers/dwarf-male/dwarf-male-heavy-torso-back.png"
          },
          "arms": {
            "light-light": "layers/dwarf-male/dwarf-male-light-light-arms-back.png",
            "medium": "layers/dwarf-male/dwarf-male-medium-arms-back.png",
            "heavy": "layers/dwarf-male/dwarf-male-heavy-arms-back.png"
          },
          "cap": {
            "light-light": "layers/dwarf-male/dwarf-male-light-light-leather-cap-back.png"
          }
        }
      }
    },
    "elf-male": {
      "front": {
        "base": "base/elf-male-unarmored-front.png",
        "layers": {
          "legs": {
            "light-light": "layers/elf-male/elf-male-light-light-legs-front.png",
            "medium": "layers/elf-male/elf-male-medium-legs-front.png",
            "heavy": "layers/elf-male/elf-male-heavy-legs-front.png"
          },
          "torso": {
            "light-light": "layers/elf-male/elf-male-light-light-torso-front.png",
            "medium": "layers/elf-male/elf-male-medium-torso-front.png",
            "heavy": "layers/elf-male/elf-male-heavy-torso-front.png"
          },
          "arms": {
            "light-light": "layers/elf-male/elf-male-light-light-arms-front.png",
            "medium": "layers/elf-male/elf-male-medium-arms-front.png",
            "heavy": "layers/elf-male/elf-male-heavy-arms-front.png"
          },
          "cap": {
            "light-light": "layers/elf-male/elf-male-light-light-leather-cap-front.png"
          }
        }
      },
      "back": {
        "base": "base/elf-male-unarmored-back.png",
        "layers": {
          "legs": {
            "light-light": "layers/elf-male/elf-male-light-light-legs-back.png",
            "medium": "layers/elf-male/elf-male-medium-legs-back.png",
            "heavy": "layers/elf-male/elf-male-heavy-legs-back.png"
          },
          "torso": {
            "light-light": "layers/elf-male/elf-male-light-light-torso-back.png",
            "medium": "layers/elf-male/elf-male-medium-torso-back.png",
            "heavy": "layers/elf-male/elf-male-heavy-torso-back.png"
          },
          "arms": {
            "light-light": "layers/elf-male/elf-male-light-light-arms-back.png",
            "medium": "layers/elf-male/elf-male-medium-arms-back.png",
            "heavy": "layers/elf-male/elf-male-heavy-arms-back.png"
          },
          "cap": {
            "light-light": "layers/elf-male/elf-male-light-light-leather-cap-back.png"
          }
        }
      }
    },
    "elf-female": {
      "front": {
        "base": "base/elf-female-unarmored-front.png",
        "layers": {
          "legs": {
            "light-light": "layers/elf-female/elf-female-light-light-legs-front.png",
            "medium": "layers/elf-female/elf-female-medium-legs-front.png",
            "heavy": "layers/elf-female/elf-female-heavy-legs-front.png"
          },
          "torso": {
            "light-light": "layers/elf-female/elf-female-light-light-torso-front.png",
            "medium": "layers/elf-female/elf-female-medium-torso-front.png",
            "heavy": "layers/elf-female/elf-female-heavy-torso-front.png"
          },
          "arms": {
            "light-light": "layers/elf-female/elf-female-light-light-arms-front.png",
            "medium": "layers/elf-female/elf-female-medium-arms-front.png",
            "heavy": "layers/elf-female/elf-female-heavy-arms-front.png"
          },
          "cap": {
            "light-light": "layers/elf-female/elf-female-light-light-leather-cap-front.png"
          }
        }
      },
      "back": {
        "base": "base/elf-female-unarmored-back.png",
        "layers": {
          "legs": {
            "light-light": "layers/elf-female/elf-female-light-light-legs-back.png",
            "medium": "layers/elf-female/elf-female-medium-legs-back.png",
            "heavy": "layers/elf-female/elf-female-heavy-legs-back.png"
          },
          "torso": {
            "light-light": "layers/elf-female/elf-female-light-light-torso-back.png",
            "medium": "layers/elf-female/elf-female-medium-torso-back.png",
            "heavy": "layers/elf-female/elf-female-heavy-torso-back.png"
          },
          "arms": {
            "light-light": "layers/elf-female/elf-female-light-light-arms-back.png",
            "medium": "layers/elf-female/elf-female-medium-arms-back.png",
            "heavy": "layers/elf-female/elf-female-heavy-arms-back.png"
          },
          "cap": {
            "light-light": "layers/elf-female/elf-female-light-light-leather-cap-back.png"
          }
        }
      }
    }
  },
  "items": {
    "light-light-legs": {
      "front": "items/light-light-legs-front.png",
      "back": "items/light-light-legs-back.png",
      "icon": "icons/light-light-legs-icon.png"
    },
    "medium-legs": {
      "front": "items/medium-legs-front.png",
      "back": "items/medium-legs-back.png",
      "icon": "icons/medium-legs-icon.png"
    },
    "heavy-legs": {
      "front": "items/heavy-legs-front.png",
      "back": "items/heavy-legs-back.png",
      "icon": "icons/heavy-legs-icon.png"
    },
    "light-light-torso": {
      "front": "items/light-light-torso-front.png",
      "back": "items/light-light-torso-back.png",
      "icon": "icons/light-light-torso-icon.png"
    },
    "medium-torso": {
      "front": "items/medium-torso-front.png",
      "back": "items/medium-torso-back.png",
      "icon": "icons/medium-torso-icon.png"
    },
    "heavy-torso": {
      "front": "items/heavy-torso-front.png",
      "back": "items/heavy-torso-back.png",
      "icon": "icons/heavy-torso-icon.png"
    },
    "light-light-arms": {
      "front": "items/light-light-arms-front.png",
      "back": "items/light-light-arms-back.png",
      "icon": "icons/light-light-arms-icon.png"
    },
    "medium-arms": {
      "front": "items/medium-arms-front.png",
      "back": "items/medium-arms-back.png",
      "icon": "icons/medium-arms-icon.png"
    },
    "heavy-arms": {
      "front": "items/heavy-arms-front.png",
      "back": "items/heavy-arms-back.png",
      "icon": "icons/heavy-arms-icon.png"
    },
    "light-light-leather-cap": {
      "front": "items/light-light-leather-cap-front.png",
      "back": "items/light-light-leather-cap-back.png",
      "icon": "icons/light-light-leather-cap-icon.png"
    }
  }
});

export const SUPPORTED_BODY_TYPES = Object.freeze(Object.keys(ARMORY_MANIFEST.bodies));

export const FIGURE_CANVAS = Object.freeze({
  width: ARMORY_MANIFEST.canvas[0],
  height: ARMORY_MANIFEST.canvas[1],
  originX: ARMORY_MANIFEST.origin[0],
  originY: ARMORY_MANIFEST.origin[1],
});

// Per-body SVG overlay transform anchored at shared center (448) and ground line (1495).
export const BODY_OVERLAY_TRANSFORMS = Object.freeze({
  "human-male": "",
  "human-female": "translate(448 1495) scale(0.84 0.945) translate(-448 -1495)",
  "dwarf-male": "translate(448 1495) scale(1.04 0.79) translate(-448 -1495)",
  "elf-male": "translate(448 1495) scale(0.90 1.04) translate(-448 -1495)",
  "elf-female": "translate(448 1495) scale(0.80 1.01) translate(-448 -1495)",
});

const TIER_RANK = Object.freeze({
  "light-light": 1,
  "medium": 2,
  "heavy": 3,
});

// Map ordinary armor tier IDs (Light_Light..Heavy_Heavy) to v2 manifest tier keys.
export function mapTierToManifestKey(tierId) {
  const s = String(tierId || "").trim().toLowerCase().replace(/\s+/g, "_").replace(/-/g, "_");
  if (!s || s === "unequipped" || s === "unarmored" || s === "none") return null;
  if (s.startsWith("light")) return "light-light";
  if (s.startsWith("medium")) return "medium";
  if (s.startsWith("heavy")) return "heavy";
  return null;
}

// Resolve actor race + gender to one of the 5 supported v2 body types, or null for honest fallback.
export function resolveBodyType(actorInfo) {
  if (!actorInfo) return null;
  if (actorInfo.bodyType && ARMORY_MANIFEST.bodies[actorInfo.bodyType]) return actorInfo.bodyType;
  const raceRaw = String(actorInfo.race || "").trim().toLowerCase();
  const genderRaw = String(actorInfo.gender || "").trim().toLowerCase();

  let race = null;
  if (raceRaw === "human" || raceRaw.startsWith("human")) race = "human";
  else if (raceRaw === "dwarf" || raceRaw.startsWith("dwarf")) race = "dwarf";
  else if (raceRaw === "elf" || raceRaw.startsWith("elf")) race = "elf";

  let gender = null;
  if (genderRaw === "male" || genderRaw === "m") gender = "male";
  else if (genderRaw === "female" || genderRaw === "f") gender = "female";

  if (!race || !gender) return null;
  const key = `${race}-${gender}`;
  return ARMORY_MANIFEST.bodies[key] ? key : null;
}

function rowCoversSide(ov, side, linkedSides = false) {
  if (!ov) return false;
  const tierKey = mapTierToManifestKey(ov.tier);
  if (!tierKey) return false;
  const dir = String(ov.direction || "both").toLowerCase();
  if (dir === "none") return false;
  if (linkedSides) return true;
  if (dir === "both") return true;
  return dir === side;
}

function highestManifestTier(tierKeys) {
  let best = null;
  let bestRank = 0;
  for (const tk of tierKeys) {
    if (!tk) continue;
    const r = TIER_RANK[tk] || 0;
    if (r > bestRank) {
      bestRank = r;
      best = tk;
    }
  }
  return best;
}

// Resolve which manifest tier key renders for each visual slot (legs, torso, arms, cap) on a given side.
// - cap: from helmet row (always linked front and back; renders leather cap when manifest has that tier).
// - torso: from breastplate row (respects front / back / both / none).
// - arms: highest equipped tier covering that side from pauldrons and vambraces.
// - legs: highest equipped tier covering that side from tassets and greaves.
export function resolveSlotTiersForSide(rowOverrides, side) {
  const rows = rowOverrides || {};

  const helmetOv = rows.helmet;
  const capTier = rowCoversSide(helmetOv, side, true) ? mapTierToManifestKey(helmetOv.tier) : null;

  const torsoOv = rows.breastplate;
  const torsoTier = rowCoversSide(torsoOv, side, false) ? mapTierToManifestKey(torsoOv.tier) : null;

  const armsTiers = [];
  if (rowCoversSide(rows.pauldrons, side, false)) armsTiers.push(mapTierToManifestKey(rows.pauldrons.tier));
  if (rowCoversSide(rows.vambraces, side, false)) armsTiers.push(mapTierToManifestKey(rows.vambraces.tier));
  const armsTier = highestManifestTier(armsTiers);

  const legsTiers = [];
  if (rowCoversSide(rows.tassets, side, false)) legsTiers.push(mapTierToManifestKey(rows.tassets.tier));
  if (rowCoversSide(rows.greaves, side, false)) legsTiers.push(mapTierToManifestKey(rows.greaves.tier));
  const legsTier = highestManifestTier(legsTiers);

  return {
    legs: legsTier,
    torso: torsoTier,
    arms: armsTier,
    cap: capTier,
  };
}

// Build ordered front & back layer stacks strictly following manifest.order: ["base", "legs", "torso", "arms", "cap"].
export function buildLayeredFigureStack({
  bodyType,
  rowOverrides,
  manifest = ARMORY_MANIFEST,
  assetBase = ARMORY_ASSET_BASE,
} = {}) {
  const [width, height] = manifest.canvas;
  const [originX, originY] = manifest.origin;
  const order = Array.isArray(manifest.order) ? manifest.order : ["base", "legs", "torso", "arms", "cap"];
  const bodyEntry = bodyType ? manifest.bodies?.[bodyType] : null;

  if (!bodyEntry) {
    return {
      supported: false,
      bodyType: null,
      canvas: { width, height },
      origin: { x: originX, y: originY },
      order: [...order],
      overlayTransform: "",
      front: [],
      back: [],
    };
  }

  const buildSide = (side) => {
    const sideEntry = bodyEntry[side];
    const slotTiers = resolveSlotTiersForSide(rowOverrides, side);
    const stack = [];

    for (const slot of order) {
      if (slot === "base") {
        const relPath = sideEntry.base;
        stack.push({
          slot: "base",
          tierKey: "unarmored",
          relPath,
          src: `${assetBase}/${relPath}`,
          width,
          height,
          alt: `${bodyType} ${side} base figure`,
        });
        continue;
      }
      const tierKey = slotTiers[slot];
      if (!tierKey) continue;
      const slotMap = sideEntry.layers?.[slot];
      const relPath = slotMap?.[tierKey];
      if (!relPath) continue;
      stack.push({
        slot,
        tierKey,
        relPath,
        src: `${assetBase}/${relPath}`,
        width,
        height,
        alt: `${bodyType} ${side} ${tierKey} ${slot}`,
      });
    }
    return stack;
  };

  return {
    supported: true,
    bodyType,
    canvas: { width, height },
    origin: { x: originX, y: originY },
    order: [...order],
    overlayTransform: BODY_OVERLAY_TRANSFORMS[bodyType] || "",
    front: buildSide("front"),
    back: buildSide("back"),
  };
}

// Map equipment rows to v2 icons/ (512x512) and items/ (front/back illustrations).
const ROW_TO_ART_SLOT = Object.freeze({
  helmet: "leather-cap",
  breastplate: "torso",
  pauldrons: "arms",
  vambraces: "arms",
  tassets: "legs",
  greaves: "legs",
});

const AVAILABLE_ICONS = new Set([
  "light-light-leather-cap",
  "light-light-torso",
  "medium-torso",
  "heavy-torso",
  "light-light-arms",
  "medium-arms",
  "heavy-arms",
  "light-light-legs",
  "medium-legs",
  "heavy-legs",
]);

export function resolveRowIcon(rowId, tierId, assetBase = ARMORY_ASSET_BASE) {
  const tierKey = mapTierToManifestKey(tierId);
  if (!tierKey) return "";
  const artSlot = ROW_TO_ART_SLOT[rowId];
  if (!artSlot) return "";
  const key = `${tierKey}-${artSlot}`;
  if (!AVAILABLE_ICONS.has(key)) return "";
  return `${assetBase}/icons/${key}-icon.png`;
}

export function resolveRowItemArt(rowId, tierId, assetBase = ARMORY_ASSET_BASE) {
  const tierKey = mapTierToManifestKey(tierId);
  if (!tierKey) return null;
  const artSlot = ROW_TO_ART_SLOT[rowId];
  if (!artSlot) return null;
  const key = `${tierKey}-${artSlot}`;
  if (!AVAILABLE_ICONS.has(key)) return null;
  return {
    front: `${assetBase}/items/${key}-front.png`,
    back: `${assetBase}/items/${key}-back.png`,
  };
}
