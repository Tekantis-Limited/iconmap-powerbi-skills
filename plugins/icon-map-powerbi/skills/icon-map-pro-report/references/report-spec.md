<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# The report spec — one JSON file, one report

> Read first when generating a report. `scripts/new-report.mjs <spec.json>` turns this into a PBIP:
> `<dir>/<name>.pbip`, `<name>.Report` (pages, visuals, theme, registered visual) and `<name>.SemanticModel`
> (TMDL tables from CSVs, measures, `DataFolder` parameter). Re-running keeps page/visual ids (`<dir>/.ids.json`).

```jsonc
{
  "name": "Grid Network HV to LV",             // file/folder names; keep it short, no / \ : * ? " < > |
  "dir": "C:/projects/esb/pbi/out",
  "dataFolder": "C:/projects/esb/data/pbi",    // where the CSVs live; becomes the DataFolder M parameter
  "tables": [ ... ],                                        // a table with "disconnected": true is read by measures only (no relationship check)
  "relationships": [ { "from": "faults.county", "to": "counties.county",            // optional; from = the many side
                       "crossFilter": "both",                                         // "single" (default) | "both"
                       "cardinality": "manyToOne",                                    // | "oneToOne" | "manyToMany"
                       "active": true } ],                                            // false = inactive (USERELATIONSHIP)
  "pages": [ ... ]
}
```

## tables[]

```jsonc
{ "name": "substations_lv", "csv": "substations_lv.csv", "key": "sub_id",
  "description": "45,868 LV substations (capacity heatmap, Jul 2026)",      // becomes the table's /// comment
  "types": { "time": "string" },                       // override inferred column types: int64 | double | dateTime | string
  "descriptions": { "kva": "Installed kVA" },          // per-column /// comments
  "measures": { "Substations": "COUNTROWS ( substations_lv )", "Constrained %": "DIVIDE ( SUM ( substations_lv[constrained] ), COUNTROWS ( substations_lv ) )",
                "Headroom (MVA)": { "expr": "VAR h = SUM ( substations_lv[headroom] )\nRETURN IF ( h < 0, 0, h )", "format": "#,0.0" } } }
```

A measure is a one-line DAX string, or `{ "expr", "format" }`: `expr` may span lines (the scaffold starts it on its
own line, removes the common leading whitespace while keeping the relative indentation, and indents it as TMDL
requires) and `format` becomes the measure's `formatString`.

Column types are sniffed from the first 400 rows. Columns named `lat`/`latitude`/`*_lat` and `lon`/`lng`/`*_lon`
get `dataCategory` Latitude/Longitude and `summarizeBy: none`; other numerics default to `sum`; the key column to
`none`. Every column's `sourceColumn` is the CSV header verbatim — the visual's `queryRef`s must match it exactly.

## pages[]

```jsonc
{ "name": "2 LV headroom", "width": 1920, "height": 1080,           // defaults 1920x1080 (Full HD, 16:9), FitToPage
  "filters": [ { "table": "t", "column": "page", "in": ["r2"] } ],  // optional page-level Categorical filters
  "tooltip": false,                                                 // true -> Tooltip page (HiddenInViewMode, ActualSize)
  "mapInteraction": "filter",                                     // Pro maps: filter (default) | highlight | default
  "interactions": [ { "from": "s_month", "to": "l_month", "type": "none" } ],   // filter | highlight | none, by visual name
  "visuals": [ ...map and native visuals... ] }
```

`mapInteraction` and `interactions` write the page's `visualInteractions`; `references/interactions.md` explains the
defaults (other visuals highlight Pro unless told otherwise) and the reachability warning `new-report.mjs` prints when
a source visual cannot reach a map's table through the relationships (`--strict` makes it fatal).

Pages default to **1920 × 1080 (Full HD)** with page view *Fit to page* — the canvas size every report
uses; pass `width`/`height`/`displayOption` only to deviate. Two layouts are proven:

- **Panel page** (`"panel"`, below) — the Icon Map for Fabric look: map fills the page, story card top-left.
- **Side column** (a network report, at 1280×720 scaled ×1.5): map `x 12 y 78 w 1350 h 990`; title textbox `12,12 1350×60`;
  right column at `x 1374 w 534`: slicers `h 114`, two cards `w 261 h 120`, charts/tables below.

### Panel pages — the Icon Map for Fabric style

When porting an Icon Map for Fabric map (or building one that should look like it), give each page a `panel` instead
of laying visuals out by hand. `scripts/fabric-panel.mjs` expands it into the map (full page), a white rounded card at
the top-left with the brand line, "Report N of M", title, question, headline figure, KPI cards, an optional tile slicer,
a caption and the one chart that answers the page's question, plus a "Layers" list slicer top-right in place of
Fabric's layer control. Textboxes are sized from their text (no scrollbars); members stack, so the card's height
follows its content.

```jsonc
{ "name": "1. Where need concentrates",
  "panel": {
    "brand": "CITY COUNCIL  |  SOCIAL NEEDS ATLAS", "kicker": "Report 1 of 13",
    "title": "Where need concentrates",
    "question": "Which neighbourhoods carry the most households on a low income?",
    "headline": "20 neighborhoods have more than half their households in the lowest 40% of national incomes.",
    "cards": [ { "measure": "RESIDENTS", "color": "#007f80" }, { "measure": "AVG % LOW INCOME", "color": "#ffb81f", "decimals": 0 } ],
    "caption": "LOW-INCOME HOUSEHOLDS BY WIJK - CLICK TO FILTER",
    "chart": { "title": "Low-income households (%) by district", "category": "district", "column": "value", "agg": "avg",
               "valueName": "% low income", "color": "#007f80", "filters": [ { "column": "layer", "in": ["Households with a low income (%)"] } ] },
    "slicer": { "caption": "FILTER BY CLUSTER", "column": "cluster", "height": 150 },      // optional button grid
    "layers": { "column": "layer", "count": 2 },                                            // optional Layers list
    "colors": { "primary": "#007f80", "deep": "#014b51" } },
  "visuals": [ { "kind": "iconMapPro", "name": "map", "table": "view P1 Need", ... } ] }   // position defaults to the page
```

Pair it with a brand `theme` object (below) and the Power BI copy reads as the same report as the Fabric one. See
`references/patterns/fabric-panel.md` for the full recipe, including the union-table views each page binds to.

### Theme from brand colours

```json
{ "theme": { "name": "CivicTeal", "primary": "#007f80", "deep": "#014b51", "warning": "#ffb81f", "critical": "#da3a2f" } }
```

The object form is built by `scripts/make-theme.mjs` from `assets/themes/CleanLight.json` — the calm card styling is
kept and only the colours move (`primary`, `deep`, `warning`, `critical`, `success`, `mid`, `light`, `ink`, `muted`,
`border`, or a full `palette`). The file is written next to the spec as `<name>.json` with a matching `name`.

## Map visual (`"kind": "iconMapPro"`) — see `scripts/build-visual.mjs` header for the full list

```jsonc
{ "kind": "iconMapPro", "name": "map", "position": { "x": 8, "y": 52, "width": 900, "height": 660 },
  "table": "substations_lv", "id": "sub_id",           // id may be an array for drill levels
  "lat": "lat", "lon": "lon", "size": "kva",           // circles need all three + id
  "destLat": "to_lat", "destLon": "to_lon",            // lines
  "wkt": "wkt",                                        // WKT / inline GeoJSON geometry (imageWKT role)
  "height": "mva", "weight": "n", "heat": "w", "featureRef": "code",
  "time": "slot_utc",                                  // Time role: the moment the day/night line is drawn for (Pro only)
  "tooltips": [ { "column": "name", "name": "Substation" }, { "column": "kva", "agg": "sum", "name": "kVA" }, { "measure": "Faults" } ],
  "layers": { "circles": { "minSize": 3, "maxSize": 9, "sizeBehaviour": "relative", "includeInZoom": "yes", "fillTransparency": 20, "outlineWidth": 1 } },
  "color": { "column": "color" },                      // hex column per row (Min-aggregated field-value colour)
  "objects": { "background": { "mapSource": "iconMap", "showSelector": false },
               "map": { "dataMaxRows": 60000 },
               "zoom": { "autoZoom": true, "onlyZoomInitial": true },
               "legend": { "enabled": true, "title": "Headroom status", "position": "bottom-right" } },
  "title": "optional container title" }
```

Every role key (`lat` `lon` `destLat` `destLon` `size` `height` `weight` `heat` `wkt` `featureRef` `time`) takes a
column name or a measure: `"wkt": { "measure": "Station badge", "table": "stations", "name": "Badge" }` (`table`
defaults to the visual's table, `name` to the measure). A measure on `wkt` is how DAX-drawn SVG markers reach the
`images` layer (`patterns/dynamic-svg.md`).

Layer keys: `circles` `images` `wkt` `lines` `h3` `heatmap` `columns` `geojson` `vectorTiles` `esriFeature` `models`
`bim`. Properties inside a
layer block may belong to the layer's configuration object **or** its formatting object (`circlesConfiguration` /
`circlesFormatting`, `wktConfiguration` / `wktFormatting`); the builder resolves which. Anything else goes under
`objects.<object>.<property>` in plain values — the builder encodes them from the catalog and rejects unknown names
and bad enum values.

Colour options: `{ "column": "hex_col" }`, `{ "measure": "Colour measure" }` (a DAX measure returning `#rrggbb`),
or `{ "gradient": { "column": "pct", "agg": "max", "min": "#fde0dd", "mid": "#f57c00", "max": "#7f0000" } }`.

## Native visuals (`scripts/native-visual.mjs`)

| kind | keys |
|---|---|
| `textbox` | `text`, `fontSize`, `align`, `color`, `bold` — omit `position.height` and it is sized from the text (never scrolls) |
| `card` | `table` + `measure` or `column`+`agg`; `title`, `fontSize`, `label`, `color` (callout), `decimals`, `valueName` |
| `clusteredBarChart` / `clusteredColumnChart` / `lineChart` | `table`, `category`, `measure` or `column`+`agg`, `sort` (`value`|`category`), `title`, `color` |
| `tableEx` | `table`, `columns`: strings (raw column), `{column, name}` (raw column, renamed), `{column, agg, name}` (aggregated) or `{measure}` |
| `slicer` | `table`, `column`, `mode` (`Dropdown` / `VerticalList` / `Between`), `singleSelect`, `title`, `default` [values], `tile: true` for a button grid — height ≥ 76 for Dropdown |

Aggregations: `sum avg count min max countnonnull` (and `none` for a raw column). Never `sum`/`avg` a text column:
it validates but Desktop shows "Something's wrong with one or more fields", so `new-report.mjs` refuses it. Anything fancier: generate, then edit the visual.json with
`powerbi-report-author formatting describe-object <kind> <object>` at hand.

## Spec keys added since the first release

Everything below is generated by `new-report.mjs` / `build-visual.mjs`; none of it needs hand-written PBIR.

### Report level

```json
{ "theme": "ESBNetworks.json" }
```

A custom theme, path relative to the spec file. Its `name` **must** equal its file name or Desktop's theme dialog
crashes, and the scaffold refuses the mismatch. It is copied into `StaticResources/RegisteredResources` and any
previous custom theme is removed. Start from `assets/themes/CleanLight.json`.

```json
{ "basemap": { "config": "basemap.json" } }
```

A basemap list for every map in the report, usually a branded Icon Map style made by `scripts/basemap-style.mjs`
(`patterns/branded-basemaps.md`). A page's or a map visual's own `"basemap"` wins; `"basemap": false` on a map opts
it out. The keys are under § Map visual level.

### Table level

```json
{ "name": "hazards", "csv": "hazards.csv", "key": "id",
  "types": { "logged": "dateTime" },
  "dataCategories": { "photo_url": "ImageUrl" } }
```

`dataCategories` sets a column's Power BI data category. `ImageUrl` is the one that earns its keep: a table visual
then renders the column as a thumbnail instead of a link. Lat/long columns get their category automatically.

Column types are sniffed from the **first non-empty values in each column**, scanning as far as it takes. Empty text
cells are converted to null in the generated M query. Both matter on a union table: see `fabric-to-powerbi.md`.

### Calculated (view) tables

```json
{ "name": "view Page1 Network",
  "dax": "UNION ( SELECTCOLUMNS ( 'dim Station', ... ), SELECTCOLUMNS ( 'dim Substation', ... ) )",
  "columns": [ "row_id", "layer", { "name": "lat", "type": "double" }, ... ],
  "measures": { "LV substations": "CALCULATE ( COUNTROWS ( 'view Page1 Network' ), ... )" } }
```

A table with `dax` instead of `csv` is a **calculated table**: no Power Query, columns inferred from the expression.
This is how a multi-layer map should be built — the union derived from `dim`/`fact` tables inside the model rather
than unioned at build time. Declare `columns` even though they are inferred; that is what lets the scaffold catch a
measure that collides with a column name. See `star-schema-views.md`.

### Page level — tabs and overlays

```json
{ "name": "Network",
  "groups":    [ { "name": "overview", "displayName": "Overview", "position": {"x":916,"y":126,"width":356,"height":586} },
                 { "name": "about",    "displayName": "About this map", "position": {...}, "hidden": true } ],
  "bookmarks": [ { "name": "overview", "displayName": "Overview tab", "show": ["overview"], "affects": ["overview","status"] },
                 { "name": "about_show", "show": ["about"], "affects": ["about"] },
                 { "name": "about_hide", "show": [],        "affects": ["about"] } ],
  "visuals":   [ { "kind": "actionButton", "text": "Overview", "bookmark": "overview", "position": {...} },
                 { "kind": "card", "group": "overview", "position": {"x":0,"y":10,...} } ] }
```

- A visual joins a tab by naming its `group`; its `position` is then **relative to the group**.
- The first bookmark defines the starting state for the groups it scopes.
- **`affects`** limits a bookmark to some groups; without it every bookmark states every group, so an overlay toggle
  would also close whichever tab was open. This is the single most common tab bug.
- The toggled-overlay recipe (an About panel that opens and closes on the same button) is in
  `patterns/bookmarks-and-tabs.md`.

### Visual level

```json
{ "kind": "clusteredBarChart", "table": "page4", "category": "cause", "measure": "Customer minutes",
  "filters": [ { "column": "layer", "in": ["Faults"] } ] }
```

`filters` (or a single `filter`) writes a visual-level filter. On a union table this is how a chart scopes itself to
one row-group instead of charting every other tier's nulls. `"not": true` inverts it.

New native kinds: **`actionButton`** (`text`, `bookmark`, `fill`, `textColor`) and **`shape`** (`shape`, `fill`) for
the active-tab marker. `textbox` also takes **`paragraphs`**: an array of strings or
`{ text, bold, fontSize, color, align }` for a block of copy rather than a single line.

Cards size their callout to the tile height and never wrap their title, so a 76-80 px KPI tile stays legible.
Override with `fontSize` / `titleFontSize` / `titleWrap`.

### Map visual level

```json
{ "kind": "iconMapPro", "table": "page1", "id": "row_id", "lat": "lat", "lon": "lon",
  "size": "size", "destLat": "to_lat", "destLon": "to_lon", "wkt": "image", "weight": "weight",
  "layers": { "circles": {...}, "images": {...}, "lines": {...}, "h3": {...} },
  "color": { "column": "color" },
  "bindings": [ { "object": "imageConfiguration", "property": "imageWidth", "column": "img_w" } ],
  "catalogLayers": [ { "name": "Counties", "tilesUrl": "pmtiles://…", "layerName": "ireland",
                       "layerAccessType": "basic",
                       "outlineConfig": { "outlineType": "single-color", "singleColor": "#5c6b7a" } } ] }
```

- **`bindings`** drives any formatting property from a column through the wildcard selector, so one image layer can
  carry markers of different sizes. Same mechanism as `color`, but for any property.
  `agg` defaults to `sum` for numeric properties and `min` for colour/text ones (a hex column), and an explicit
  binding wins over `color` when both target the same property (e.g. `wktFormatting.outlineColor`).
- **`catalogLayers`** are reference layers: no rows, no roles. Each entry is a partial StoredLayerConfig and
  `completeCatalogConfig` fills every block the Format pane reads. Up to 20 per visual. `standard` and higher tiers
  need an Icon Map licence key; `catalog-layers.md` says where it goes.
- Several layers in one visual is the union-table model: read `fabric-to-powerbi.md` before building one.
- **`modelSet`** (with `"layers": { "models": {...} }`) lists the models the 3D Models layer draws: built-in ids
  (`catalog.mjs models`), `modelEntry` objects from `catalog-layer.mjs model <id>`, or `{ "name", "url" }` links to
  `.glb` files, plus `"default"` and `"byValue"` (values of the bound `modelConfiguration.model` column -> model).
- **`bimSet`** (with `"layers": { "bim": {...} }`) lists the BIM models: `{ "file": "x.glb.gz" }` (kept in the
  report; path from the spec's folder) or `{ "url": ... }`, each with an optional `"placement"` and `"matchBy"`.
  `"featureRef"` takes a list for the part levels, outermost first. Both: `patterns/3d-and-bim-models.md`.
- **`basemap`** puts a basemap list on the map (`basemaps.config`, written with the new-map marker the list needs),
  typically the report's branded style (`patterns/branded-basemaps.md`):
  - `{ "config": "basemap.json" }`: the file `basemap-style.mjs theme ... --out` wrote (path from the spec's folder;
    a list, one entry, or the same JSON inline). Offline and reproducible: prefer it.
  - `{ "style": "light", "mode": "match", "hide": ["pois"], "name": "Client basemap" }`: the style fetched and themed
    when the report is built, from the report's `theme` (or `"theme"`, `"primary"`, `"accent"`, `"ink"`, `"bg"` here);
    also `"labelScale"`, `"language"`, `"options"` (the entry's Icon Map switches). Needs the network.
  - `"selector": true` writes `background.showSelector` (the readers' picker, shown when the list has 2+ entries).
  The build refuses a list the visual would ignore (no entries, `active` not an entry, the Legacy engine).

- **`slicerOutput`** is rejected by this skill: geometry-based filter output is an Icon Map Slicer feature. Pro
  cross-filters by selection instead. See `choosing-the-visual.md`.
- **`engine`** (`"modern"` default, or `"legacy"`). Modern writes `map.engine: 'maplibre'` and
  `map.engineFirstSeenEmpty: true`, what Desktop saves for a map dropped new on the canvas; without them a
  generated report opens on Legacy. `"legacy"` writes `map.engine: 'leaflet'` plus `map.glDataLayer: true` (catalog
  and PMTiles layers need it on Legacy); use it only for a client without WebGL 2 or a Legacy-only basemap (Google,
  Mapbox, MapTiler, image). ArcGIS feature layers on Legacy need `objects.map.glDataLayer: false`, which loses the
  catalog layers. Do not write `map.glDataLayer` on a Modern map: the visual forces it on. `gotchas.md` § Modern and
  Legacy.
