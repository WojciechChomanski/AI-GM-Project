# ChatGPT art wiring

The ChatGPT art was committed to `systems/breath-and-the-veil/assets/` (185 images, full-size PNG/WebP). This change converts the matched
pictures into the Foundry system and wires them into the weapons and armour packs.

- `tools/chatgpt_art_map.py` holds the matches (item id, chosen picture, alternates, confidence). `tools/convert_chatgpt_art.py` writes the webp files
  and `docs/ART_ICON_MAP.csv` (the full mapping table, including items with no icon). Re-run it after changing the map (needs Pillow).
- Icons: `foundry/system/breath-and-the-veil/assets/icons/items/{weapons,armor,shields}/<id>.webp`, 512px, quality 85.
  Armour files are `<tier>-<variant>.webp`, e.g. `heavy_heavy-dwarven.webp`.
- Full display pictures: `assets/items-full/...`, long side 1024px. Not wired into any sheet yet.
- Portraits: `assets/portraits/art/`, long side 1024px. They do not replace the `<race>-<gender>.webp` portraits.
- `scripts/build_foundry_packs.py` sets `img` on a weapon or armour item when its icon exists, and keeps the default icon otherwise.
- Shield icons are in place, but `rules/shields.json` is only on PR 37, so no shield item uses them yet. PR 37's `gear()` looks in `icons/shields/<id>.webp`;
  it needs to point at `icons/items/shields/<id>.webp` (use `item_icon("shields", key)`).
- Confidence: high = same item; medium = same family; low = best available, flagged for review; stand-in = approved reuse of a family picture under that item id (41 weapons). sling and atlatl still have no icon.
- The originals under `systems/breath-and-the-veil/assets/` are untouched. They are now a full-size duplicate of the shipped copies; delete them only with the owner's yes.
- Rule kept: no Crusader heraldry on dwarves. `dwarf-warrior-axe-dusk` (red-cross tabard) is not shipped. `dwarf-sword*` and `dwarf-dagger*` are unused because the
  Doctrine of Spite (PR 39) bans swords and daggers for dwarves.
