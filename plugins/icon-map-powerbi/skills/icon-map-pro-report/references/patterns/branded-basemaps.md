<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Branded basemaps - the map in the report's colors

A map that fills half the page sets the report's mood more than any card does. The Icon Map styles are good
general-purpose maps, but their greens, blues and beiges belong to nobody's brand, and next to a themed report they
look borrowed. This pattern recolors an Icon Map style to the report theme (land a near-white leaning to the brand
hue, water a quiet brand-adjacent blue, labels in the theme's ink) and saves it exactly the way the visual's own style
editor does. The report opens with a basemap that belongs to it, and the author can keep editing it in the Format
pane like any customized basemap.

Example: `examples/patterns/branded-basemap/` (a spec, `basemap.json` made from the Icon Map **Light** style with the
HarbourTeal theme, the CSV and the built map visual). Script: `scripts/basemap-style.mjs`.

## What gets saved

A map stamped as new keeps its basemaps as a **list** in the text property `basemaps.config`. The stamp is
`map.engineFirstSeenEmpty: true`, which `build-visual.mjs` always writes; Icon Map Pro also needs the Modern engine,
`map.engine: 'maplibre'` (also written by default; a list on a Legacy map is ignored).

```json
{ "v": 1, "active": "iconmap-csujjs",
  "entries": [ { "id": "iconmap-csujjs", "name": "Harbour Teal",
                 "source": { "kind": "iconMap", "url": "https://styles.iconmappro.com/styles/light.json",
                             "flags": { "multilanguage": "true", "buildingheight": "true" } },
                 "attribution": "&copy; <a href='https://www.tekantis.com'>Tekantis</a> | ...",
                 "patch": { "root": { "set": {}, "del": [] },
                            "layers": [ { "$": "background", "set": { "paint.background-color": "#e8efef" } },
                                        { "$": "earth", "set": { "paint.fill-color": "#f2f9f9" } }, "roads_rail", ... ] } } ] }
```

`patch` is the style editor's format (the visual's own format, ported faithfully into the script):
`layers` lists every layer to draw, in draw order; a layer is its **id** when unchanged, `{ "$": id, "set", "del" }`
when some keys changed (`"paint.fill-color"`, `"layout.visibility"`, `"minzoom"`), and `{ "layer": {...} }` when it
is new. `root` sets or deletes top-level style keys (the script leaves `sources`, `sprite` and `glyphs` alone, so
tile URLs and catalog tokens work as before). A recolored 60 KB style is a patch of about 6 KB.

At run time the visual fetches the style, applies the entry's Icon Map options (language, POIs, buildings, ...), then
the patch. Once a list is saved, that map's basemap comes from the list and `background.mapSource` and its provider
fields are ignored (they stay in the file).

## Make one

```bash
S=scripts
node $S/basemap-style.mjs list                         # Icon Map styles: id, light / dark / imagery, name
node $S/basemap-style.mjs inspect light                # its layers grouped by role, with their colors
node $S/basemap-style.mjs theme light --mode match --theme report.spec.json --hide pois \
     --name "Client basemap" --out basemap.json        # the list, with one branded entry
node $S/basemap-style.mjs check basemap.json --theme report.spec.json   # data colors and labels vs the new basemap
```

Then on the map visual in the report spec (or on its page, or the whole report; the nearest wins and
`"basemap": false` opts a map out):

```json
"basemap": { "config": "basemap.json" }
```

`new-report.mjs` and `build-visual.mjs` write `basemaps.config`, keep the new-map marker and the Modern engine, and
refuse what the visual would ignore (no entries, `active` not an entry, `"engine": "legacy"`). Add `"selector": true`
to give readers the basemap picker (`background.showSelector`; it shows when the list has two or more entries).

The build can also theme the style itself: `"basemap": { "style": "light", "mode": "match", "hide": ["pois"],
"name": "Client basemap" }` fetches the style at build time and uses the report's `theme`. It fails with a clear
message offline. **Prefer the `config` form**: the file is reviewed once, committed, and every rebuild is identical.

`--theme` takes the report spec itself (its `theme`), a theme object (`{ "name", "primary", ... }`, the make-theme.mjs
keys) or a Power BI theme JSON. `--primary`, `--accent`, `--ink` and `--bg` override single colors; `--accent` tints the
motorways in `match` and `dark`. `--into basemaps.json` adds the entry to an existing list (same id replaces;
`--keep-active` keeps the old default). `--patch-only` writes just the patch. A local style file works too (`theme
./style.json --url <where the visual fetches it>`), and a MapLibre style outside styles.iconmappro.com becomes a
`vector` entry.

## Which basemaps can be patched

Only MapLibre vector styles: Icon Map styles, catalog style entries, `vector` (any MapLibre style URL), ArcGIS vector
styles (`esri` modes `arcGIS`, `osm`, `custom`) and Ordnance Survey `vector`. Raster tiles, WMS, Azure Maps, Mappable
and the imagery styles are pictures: there is nothing to recolor (the validator warns on a patch there). For a dull
raster basemap use `background.grayscale` / `background.transparency` instead.

The script classifies four schemas: **OpenMapTiles** (Standard, Bright, Positron, Dark Matter, Fiord, Toner, Liberty,
OpenStreetMap, Americana, Natural Earth Standard), **Protomaps** (Light, Dark, DataViz, DataViz Grey/Black, the
Avenue family), **OS Open Zoomstack** (GB only) and **World Map**. Every layer of every one of those styles gets a role.

Picking the base: for a light report theme start from **Light** (multilingual, clean) or **Positron**; for dense data
**DataViz** or `--mode muted`; for a dark theme **Dark** or **Dark Matter** with `--mode match`, or any light style
with `--mode dark`. A recolored property is stored whole, so styles with big color expressions make big patches: most styles
come to 4-7 KB, Americana to about 330 KB (avoid it; `theme` warns above 64 KB).

## The modes

Every mode recolors color uses wherever they sit: plain values, zoom ramps (`interpolate`, `step`, legacy `stops`),
`match` and `case` outputs (never their inputs or labels). A use keeps its alpha and its lightness offset from the
rest of its role, so ramps and class shades keep their order. No layer is removed or reordered.

| Mode | For | What it does |
|---|---|---|
| `match` | the default: a light report theme | land a near-white at the page's lightness leaning slightly to the brand hue; water a desaturated brand-adjacent blue (the brand hue itself when the brand is blue-green to blue); parks a low-chroma green shifted toward the brand; roads white, casings a shade under the land, motorways only slightly emphasized (brand or `--accent` tint); buildings subtle; boundaries the ink at low strength; labels in the theme's ink, water labels a deep water blue, halos the land color. On a dark report theme (`background` dark) it builds the dark variant. |
| `muted` | dense data, many colors | the same layout with chroma near zero and less contrast: greys that let every data color pop; labels lighter. Dark report theme: a muted dark map. |
| `dark` | dark report themes | dark land (close to the page background when that is dark), darker brand-adjacent water, roads stepping up in lightness by class, light labels with land-colored halos. |
| `mono` | print, accessibility, a strictly neutral map | every color greyscale at its own lightness. |
| `tint` | a strong brand look | every color keeps its lightness and moves most of the way to the brand hue (greys take it fully); water and parks stay apart. Check the data colors afterwards: brand-colored data on a brand-tinted map is the classic mistake. |

Roles: `land` (background, earth, piers), `landuse`, `green` (parks, woods, grass, cemeteries), `water`, `waterway`,
`building`, `aeroway`, `road-motorway`, `road-primary`, `road-secondary`, `road-minor`, `road-path`, `road-casing`,
`rail` (rail, transit, ferries, power lines), `boundary`, `label-place`, `label-road`, `label-water`, `label-poi`,
`label-other`, `terrain`, `raster`. `inspect` shows them; `terrain`, `raster` and anything unclassified keep their
colors in every mode, and `theme` warns when a layer had no role.

POI, shield and transit icons are **sprite images**, not style colors: no mode recolors them, so on a dark or tinted
map they keep the published style's colors (bright green park icons on a dark map, for example). Hide them with
`--hide pois` (and `transit`) when they clash.

## Keeping the data legible

`check` applies the patch to the style (`--base style.json` offline) and grades the result:

- each data color (the theme's `dataColors`, or `--data-colors`) against land, water and parks: **FAIL** when it
  would disappear (contrast under 1.5:1 and deltaE under 12), **WARN** when faint (under 2:1), **INFO** under the
  3:1 WCAG 1.4.11 asks of graphics. A dark outline (`circlesFormatting.outlineColor`) makes up most of the gap; the
  example darkens the theme's amber from `#ffb81f` to `#b27300` for its "At risk" points for that reason.
- label text against the land: FAIL under 3:1, WARN under 4.5:1 for place names.
- a colored basemap feature within deltaE 6 of a data color: readers may take the basemap for data.

Exit code 1 on any FAIL, so it can gate a build.

## Hiding things

`--hide` (or `"hide"` in the spec) sets `layout.visibility: "none"`, which keeps the patch small and the layer list
intact: `pois`, `transit`, `minor-labels` (road labels, small places, peaks and house numbers), `buildings`, `landuse`,
`green`, `boundaries`, `labels`, `road-labels`, `water-labels`, `place-labels`, `minor-roads`, `paths`, `aeroways`,
`terrain`, or any role name. `--label-scale 1.15` scales every label's text size (zoom ramps included).

Prefer `--hide` to the entry's Icon Map switches (Show POIs, Show Land Use, Remove Labels, ...): those switches remove
layers before the patch applies, so the patch must be made with the same switches (`"options": { "showPOIs": false }`
in the spec, or the script's `options` argument); a patch made without them stops fitting the moment one is turned off.

**Label language** is not part of the patch. An Icon Map entry with no `options.language` follows the report's
language; `--language fr` pins one. The patch never writes label text, so labels stay localized either way.

## When a patch stops fitting

The visual never errors on a stale patch: it draws the style **as published** and logs "basemap style patch no
longer fits the style" in the console. The brand colors simply vanish. It happens when:

- the published style removes or renames a layer the patch names (style updates). Re-run `theme` with the same
  arguments and rebuild; `check` against the live style reports "the patch no longer fits".
- someone turns on an Icon Map switch that removes layers (above) for that entry in the Basemaps window.

Two quieter effects of the format: a layer the published style **adds** later is not in the patch's list, so it is
not drawn until the patch is regenerated; and the background **hillshade** (`background.iconMapHillShade`) is added
to the style before the patch applies, so a patched entry drops it (the validator warns). Use 3D terrain with its
own hillshade overlay, or leave that entry unpatched, when relief matters.

## In Desktop

Format pane > Background > Basemaps > Open Basemaps lists the entry marked "Customized"; its style editor
opens on the patched style and saves a new patch on Apply. Verify like any page: `node scripts/verify.mjs <dir>` and
look at the map in every screenshot (land, water and labels in the theme, data points standing out, nothing grey
where the brand should be).

## By hand

`basemaps.config` is one JSON string in a PBIR text literal: `node scripts/catalog.mjs encode basemaps config
'<json>'` gives the exact form, and `validate-visual.cjs` parses it the way the visual does (malformed JSON, no
entries, `active` not an entry, a patch on a raster source, a missing credit line, the hillshade a patch drops, a
list on a map without the new-map marker or on the Legacy engine). Keep the entry's `attribution` (the styles.json
credit line; the script copies it): without it the map loses the Icon Map credit.
