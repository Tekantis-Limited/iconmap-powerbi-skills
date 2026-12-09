<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Designing a multi-layer page — and porting one from Icon Map for Fabric

> Read this **before** laying out any page that shows more than one kind of thing at once, whether you are copying an
> existing Icon Map for Fabric map or starting from a blank page. `combining-data-layers.md` is the mechanics of the
> union table; this file is the decision procedure that tells you what to put in it.

## Why a Fabric map does not port one-to-one

| | Icon Map for Fabric | Icon Map Slicer (Power BI) |
|---|---|---|
| Layers per map | many, each its own `layers[]` entry | **one visual = one dataview**; layer kind is chosen **per row** |
| Data per layer | each layer names its own `dataSourceId` | every data-bound layer reads the *same* table |
| Styling | per layer, category/classBreaks/gradient expressions in the config | per row, from columns you compute in the data |
| Two layers of the same kind | fine (two `icons` layers with different filters) | impossible — **one** image layer, **one** circle layer, … |
| Layer visibility | bookmark `visibility.layers` toggles | a slicer on a `layer` column, or bookmarks over `includeXxxLayer` |
| Reference/basemap data | `source: "catalog"`, GeoJSON, WMS layers | `catalogLayerN.config`, GeoJSON overlays, WMS — same idea, no data binding needed |

So the port is not "one Fabric layer → one Power BI layer". It is:

**every data-bound Fabric layer → one row-group in a single union table; every non-data layer → a reference layer.**

That union should be a **DAX view over a modelled core**, not a table built by a script — see Step 3.

## Step 1 — classify every layer in the source map

Go through the Fabric config (or your design sketch) and put each layer in one of two columns.

| Data-bound (rows come from the model) | Reference (no model rows) |
|---|---|
| `circles`, `icons`, `lines`, `geometry` (WKT from a table), `grid`/H3, `heatmap`, `columns` | `catalog` layers, GeoJSON files, WMS/XYZ rasters, basemap |

Rule of thumb: if the Fabric layer has a `dataSourceId`, it is data-bound. If it has `source: "catalog"` or a URL, it
is a reference layer and **costs you nothing** in the dataview — add it and move on.

## Step 2 — collapse the data-bound layers onto the routing matrix

The visual decides each row's layer from **which fields are non-null on that row** (the visual's
`circleCheck` / `imageCheck`):

| Row carries | Draws |
|---|---|
| Lat + Lon + **Size** | circle |
| Lat + Lon + **imageWKT = data URI / URL** | image marker |
| **imageWKT = WKT text**, and **no** Lat/Lon, Size, destination, weight or featureRef | WKT shape (`wktCheck` rejects a row that carries coordinates — leave lat/lon BLANK on polygon rows) |
| Lat + Lon + **DestLat + DestLon** | line (plus a circle at each end only if `linesConfiguration.circleLocation` ≠ `none`) |
| Lat + Lon + **H3Weight / HeatmapWeight / ColumnHeight** | H3 cell / heatmap point / 3D column |
| **featureRef** | joins a GeoJSON / vector-tile / catalog feature |
| Lat + Lon, with 3D Models on | a 3D model (every point row, unless `modelConfiguration.model` is bound per row and blank on that row) |
| **featureRef**, no Lat/Lon/imageWKT, with BIM Models on | the BIM model parts it names (alongside any feature it joins) |

Two Fabric layers of the *same kind* must merge into one row-group, and the thing that distinguished them in Fabric
(a `filter` rule, a different `shapeMarker`) has to become **data**:

- different shape → different SVG data URI per row (`svg-marker-functions.md`), `imageSource: "data"`
- different size → a per-row size column, or bind `imageConfiguration.imageWidth/imageHeight` per row via `bindings`
- different colour → a hex column; `"color": {"column": "..."}` paints every enabled layer's fill from it
- different min-zoom → cannot vary per row; either accept one zoom rule for the merged layer or keep them on
  separate *pages*

> Example from a power network migration: Fabric had two `icons` layers (squares for 220/110 kV and 110/38 kV, diamonds for HV/MV). In
> Power BI they became one image layer over 599 rows whose `image` column holds a square or diamond SVG data URI
> coloured by tier, with `img_w`/`img_h` carrying the per-row pixel size the Fabric `size.mode: "range"` used to compute.

## Step 3 — model the core, then derive the union as a DAX view

**Do not build the union in the data.** The union is a *presentation* shape for one visual; the data underneath it is
the same substations and events every other page uses. Model the core once and let each page's union be a
**calculated table** derived from it:

```
dim <Thing>      one row per real thing            dim Substation, dim Station, dim County, dim TimeStep
fact <Event>     one row per event or measurement  fact Fault, fact MeterReading, fact FeederLink
view <Page ...>  the union the map binds to        view Page1 Network  =  UNION ( branch, branch, ... )
```

`references/star-schema-views.md` is the full recipe — the TMDL a calculated table needs, the naming convention, and
the three rules that bite. Read it before writing the first view. The scaffold takes `"dax"` on a table spec instead
of `"csv"`, so this is the same amount of work as the flat version and none of the duplication.

Why it is the default and not an upgrade:

- the same substation stops being copied into five page tables, so a correction happens once;
- presentation (which marker, which colour, which H3 bin) lives in the view where it can change without a rebuild;
- an H3 tier costs a `GROUPBY`, not a second copy of every point;
- the model states how things relate, so a question the pages did not anticipate is still answerable;
- loading a dimension proves its key is unique, which is a free data-quality audit.

A flat, build-time table is still fine for a **throwaway draft** or a one-page proof. Anything that will be handed
over, extended or refreshed should be modelled.

### The shape each branch must produce

One row per feature, one column per role, **null everywhere the row does not use that role**. Prefix the ids so they
stay unique across groups (`ST-`, `LV-`, `LK-`), and add a `layer` text column naming the group.

```
row_id  layer           lat  lon  size   to_lat to_lon image        img_w color
ST-…    Stations        y    y    (null) (null) (null) data:image…  22    #1565c0
LV-…    LV substations  y    y    630    (null) (null) (null)       (null) #c62828
LK-…    Feeder links    y    y    (null) y      y      (null)       (null) #c62828
```

`UNION` matches columns **by position**, so every branch emits the same columns in the same order. Write one helper
that fills the contract and defaults everything else to `BLANK ()`.

**Polygon rows carry no coordinates.** `wktCheck` returns false for any row whose Latitude or Longitude is
non-null, so a WKT row given a centroid "for the lasso" silently vanishes from the map. Only point rows carry lat/lon.

**Null hygiene is the whole game.** A row with both Size and an image draws neither correctly; a row with an empty
string `""` in the image column suppresses its circle, because `circleCheck` rejects any row whose imageWKT is
*non-null* and `""` is not null. In a DAX view use `BLANK ()` and the problem does not arise. It only bites when a
table is loaded from CSV:

1. **CSV typing.** An empty CSV field loaded as `type text` stays `""`. `new-report.mjs` adds
   `Table.ReplaceValue(Typed, "", null, …)` over every text column — keep it if you hand-write the M.
2. **Type sniffing.** A column only the *last* row-group populates looks empty at the top of the file. The scaffold
   samples until each column has real values; a hand-written TMDL must set the type explicitly.

Verify it with DAX before you look at the map — the counts must partition exactly:

```dax
EVALUATE UNION (
  ROW ( "Check", "images", "N", COUNTROWS ( FILTER ( t, NOT ISBLANK ( t[image] ) ) ) ),
  ROW ( "Check", "circles", "N", COUNTROWS ( FILTER ( t, NOT ISBLANK ( t[size] ) ) ) ),
  ROW ( "Check", "lines", "N", COUNTROWS ( FILTER ( t, NOT ISBLANK ( t[to_lat] ) ) ) ),
  ROW ( "Check", "BAD overlap", "N", COUNTROWS ( FILTER ( t, NOT ISBLANK ( t[image] ) && NOT ISBLANK ( t[size] ) ) ) ),
  ROW ( "Check", "BAD orphans", "N", COUNTROWS ( FILTER ( t, ISBLANK ( t[image] ) && ISBLANK ( t[size] ) && ISBLANK ( t[to_lat] ) ) ) )
)
```

Overlap and orphan rows must be blank. Then raise `map.dataMaxRows` above the **union** row count — it is the sum of
all groups, so it blows past 30,000 much sooner than any single layer would.

**Measures belong on the view, not the fact.** A calculated table is a snapshot with no relationship back to its
sources, so a measure that filters `'fact X'` neither filters a count over the view nor responds when the reader
selects on the map. Any column a measure needs must be *in* the view.

## Step 4 — stack, zoom and legend

`zIndex` per layer replaces the Fabric layer order (defaults in `layer-types.md`). The defaults stack circles (405)
under lines (409) under images (410); for network maps where lines should sit under the stations, set the lines
below the circles (e.g. lines 400, circles 405, images 410). Fabric per-layer `minZoom`/`maxZoom` map straight onto each layer's `minZoom`/`maxZoom` —
that is how you keep 45,000 feeder lines from drawing at national zoom. **Use them.** A map that draws every tier
at every zoom reads as a smear of dots; the Fabric original almost always stages the tiers, and copying those
thresholds is most of what makes the port look right.

`minZoom`/`maxZoom` are **layer-level only** — unlike `imageWidth`, they are not read per row, so merged
row-groups share one threshold. Two Fabric layers of the same kind with different min-zooms (bulk stations
always on, HV/MV from 7.5) must settle on one: pick the more permissive value and let per-row marker size carry
the distinction.

A Fabric layer that only exists at low zoom (an H3 aggregate under a point layer) has no clean union-table equivalent,
because H3Weight and Size cannot both be non-null on one row. Either duplicate the rows into a second group with only
the H3 weight populated, or drop the aggregate tier and rely on the point layer's `minZoom`.

Legends: each layer's `showInLegend` / `legendTitle` names it, but with a per-row colour column the legend **cannot
list the categories**. Put the category breakdown in a companion bar chart, or state the encoding in the layer title
("square = bulk supply, diamond = HV/MV").

## Step 5 — reference layers

Catalog layers are the direct equivalent of Fabric's `source: "catalog"` and need no rows:

Each Fabric catalog layer's `catalogConfig.catalogLayerId` is the entry id. Rebuild it for Power BI rather than
copying the Fabric config, whose layer groups nest styling under `variant.style` where the visuals don't look:

```bash
node $S/catalog-layer.mjs config <catalogLayerId> \
     [--style "<the Fabric layer's active variant, if a layer group>"] \
     [--bind <catalogConfig.dataBindingField, if bound>]
```

(With the Icon Map MCP server connected, `iconmap_add_catalog_layer({ target: "powerbi", catalogItemId, styleName,
dataBindingField })` returns the same JSON.)

Put each returned `powerbiConfig` in the spec, in the Fabric stacking order:

```json
"catalogLayers": [ { "...": "powerbiConfig", "zIndex": 1 }, { "...": "powerbiConfig", "zIndex": 2 } ]
```

`build-visual.mjs` writes `catalog.noOfLayers` + `catalogLayerN.config` (up to 20 layers). Carry over any styling the
Fabric map changed from the catalog default (fill colours, gradient stops, filters) by editing the same blocks in
`powerbiConfig`. Full map style entries (Open Infrastructure Map, OpenRailwayMap) come back with `selectedStyle.url`
and an empty `tilesUrl`: the renderer fetches the MapLibre style instead of tiles. An elevation entry comes back as
`powerbiTerrain`, which goes in the `terrain` object. A 3D Tiles / I3S entry has no Power BI equivalent; say so. A Fabric models layer becomes the 3D Models layer
(catalog models through `catalog-layer.mjs model <id>`), and a Fabric BIM layer the BIM Models layer, with the
converted file kept in the report or linked: `patterns/3d-and-bim-models.md`.
`references/catalog-layers.md` has the full config.

**Tier matters:** `basic` layers draw for everyone. `standard`, `premium` and `commercial` need a licence that covers
the tier: the reader's own (user-based licensing), or a licence key in `iconMapProVersion.apikey` for Power BI
Embedded and Publish to Web. Otherwise the layer silently does not draw. Say so when you hand the report over.

A boundary you could draw either way (WKT column vs catalog layer) belongs in the catalog: WKT in Power BI is capped
at 32,766 characters per cell and has to be simplified, while the catalog layer is already tiled and costs no rows.

## Step 6 — the chart column becomes tabs

A Fabric map fills the canvas and puts charts in panels. In Power BI the map is one visual among several, so a page
that carried a KPI strip plus three charts in Fabric gets a fixed map and a **tabbed side column**: visual groups +
one bookmark per tab + action buttons. `patterns/bookmarks-and-tabs.md` for the mechanics; `new-report.mjs` generates
groups, bookmarks and buttons from `groups` / `bookmarks` / `"group": "<name>"` in the page spec.

Keep the map, the master slicers and the tab buttons **outside** every group so they persist across tabs, and put a
small marker shape inside each group under its button so the active tab is visible.

## What does not survive the port

Some Fabric behaviour has no Power BI equivalent. Say so up front rather than approximating it silently:

| Fabric | Power BI | Why |
|---|---|---|
| Per-layer `minZoom` on two layers of the same kind | one threshold for the merged layer | zoom is layer-level, not per row |
| Per-layer filters (a layer that shows only some rows) | a slicer filters the WHOLE union table | one dataview; selecting an attribute drops the context tiers with it |
| Time slider animating a layer | a time-step slicer | the visual has no player; and context rows must be **repeated at every step** or they vanish when a step is picked |
| Selection panels with write-back | tooltips plus a Records tab | no write path from a report visual |
| Collapsible map panels | a bookmark-toggled overlay group | see `patterns/bookmarks-and-tabs.md` |
| Photographs in a panel | an `ImageUrl` column in a table visual | set it via the table spec's `dataCategories` |
| A layer stack in one map | a mode toggle when two views need different tables | two maps in two groups, one bookmark each |

The union-table slicer behaviour is the one that surprises people. An attribute that exists on only one row-group
(a fault cause, a hazard severity) makes a slicer that also removes every context row when it is used, and shows a
blank entry for the rows that lack the attribute. Prefer slicing on a column every row carries (`county`, `layer`),
put single-group attributes on visual-level `filters` instead, and only expose a single-group slicer when narrowing
the whole page is genuinely what the reader wants.

## Checklist before you call the page done

- [ ] every data-bound Fabric layer appears as a row-group, or is deliberately dropped and said so
- [ ] the routing DAX shows zero overlap rows and zero orphan rows
- [ ] `map.dataMaxRows` > union row count
- [ ] `zIndex` and `minZoom` reproduce the Fabric stacking and zoom behaviour (dense tiers hidden until zoomed in)
- [ ] marker and circle sizes are no larger than the Fabric original — Power BI renders them a touch heavier
- [ ] every reference layer is a catalog/overlay layer, not a WKT column
- [ ] licence-gated catalog tiers are flagged to the user
- [ ] the legend or a companion chart explains the colour encoding
