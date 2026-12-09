<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Gotchas — validates fine, renders wrong

> Read before finalizing any report. Ordered by how often they bite. Items marked ✔ are checked by
> `scripts/validate-visual.cjs`; the rest need eyes.

## Binding and encoding
- ✔ **Circles need Size.** id + Longitude + Latitude + Size, or the overlay says "required fields are not populated".
  A constant `1` column is a fine Size when the points should be uniform.
- ✔ **Measure roles must aggregate.** A bare Column on Latitude/Longitude/Size/imageWKT/featureRef breaks the whole
  dataview: every layer reports "not populated".
- ✔ Booleans are strings, numbers carry `L`/`D`, text/enum is single-quoted, colours sit in `solid.color`.
- ✔ Enum values are **case-sensitive** and exact: `'yes'`/`'no'` (111 properties use this pair), `'viewport'`,
  `'relative'`, `'iconMap'`. `openStreetMap` is not a `mapSource` (it is a `mapTilerTileset`).
- ✔ Text-typed properties with fixed value sets: `h3Source` (`coordinates|indexes|indexesInt|s2Coordinates|s2Indexes|
  s2Tokens|a5Coordinates|a5Indexes|geohashCoordinates|geohashIndexes|customShapesCoordinates`), `resolutionType`
  (`fixed|zoom`), `linesBehavior` (`straight|shortest|3D|flow|flowmap|arc|flowtree|routes`), `imageSource`
  (`data|url|icon`), `wktConfiguration.bezier` (`straight|smoothed|bezier|routes`), `zoomedOutSimplification`
  (`auto|on|off`), `labels.labelStyle` (`classic|glass|glassDark|card|neon|halo`), `legendMode`
  (`auto|categories|gradient|none`). Wrong values fall back silently. `3D`, `flowtree`, `routes`, the custom-shape
  cells and the card label styles are Modern-engine values: on Legacy the visual draws the nearest Legacy shape.
- ✔ **Row cap 30,000.** `map.dataMaxRows` up; only the top-sorted region appears otherwise.
- ✔ **Stamp the engine, or the report opens on Legacy.** Power BI only saves a property that differs from its default,
  so a report this skill writes carries no `map.engine` unless the build writes one. Pro then sees a map with fields
  bound and no engine and treats it as a report saved before 1.1.0.11: it picks **Legacy** and, the first time an
  author opens it in edit mode, saves `engine: 'leaflet'` for good. The build writes
  `map.engine: 'maplibre'` **and** `map.engineFirstSeenEmpty: true`, which is exactly what Desktop saves for a map
  dropped new on the canvas; the validator warns when a Pro visual has no `map.engine`. See § Modern and Legacy.
- ✔ **`publicCustomVisuals`** must list the GUID or Power BI shows "Can't display this visual".
- `queryRef` and `Property` must match the model column **exactly** (case, spaces); the CSV header becomes
  `sourceColumn`. Renaming a column in Power Query breaks every visual.json that referenced it.

## Modern and Legacy (Pro 1.1.0.11+, verified Oct 2026)

Pro has two map engines, chosen by `map.engine`:

- **Modern** (`'maplibre'`) is the default for every new map and what this skill builds. Everything renders through
  MapLibre/WebGL, so `map.glDataLayer` is forced on and writing it does nothing (`EngineResolver.apply`).
- **Legacy** (`'leaflet'`) is kept so reports saved before 1.1.0.11 open exactly as they were, and as the fallback
  for a client without WebGL 2 (a new map authored there is saved as Legacy). Ask for it with `"engine": "legacy"` in
  the spec only when the customer's estate needs it or the page needs a Legacy-only basemap.

How the visual decides, for a report that carries no `map.engine`: the new-map marker `map.engineFirstSeenEmpty: true`
(stamped when a build first meets the visual with no fields bound) means Modern; no marker means "an old report" and
Legacy. A generated report arrives with fields already bound, so it never gets the marker by itself - hence the stamp.
The marker also turns on what only new maps get: the basemap list (`basemaps.config`, the Basemaps window in the
Background card), `zoom.zoomPadding` 50 and `map.worldCopies` on unless the report stores them, the custom hillshade's
Encoding, and the hidden per-layer "Use WebGL Rendering" toggles.

Modern only (dropped or replaced on Legacy): 3D columns, terrain, hillshade, sky and light, tilt/rotate and the globe,
3D Arcs, Flow Tree and Routes (Legacy draws Flow / straight lines instead, in memory), custom-shape cells, ArcGIS
feature layers joined through the WebGL path, the basemap list, Azure Maps traffic.

Legacy only: the `googleMaps`, `mapbox`, `mapTiler` and `image` basemaps (Modern draws no basemap
for them), Google traffic, and the Tile Formatting group.

On Legacy, `map.glDataLayer` is a real switch between two renderers:

- **On** (the default for a new Legacy map): data layers, catalog layers and PMTiles go through `DataGL`. ArcGIS
  feature layers do **not** draw in this combination - Legacy keeps them on esri-leaflet, which runs only with the
  flag off, and the Format pane disables their switch.
- **Off**: per-layer Leaflet implementations (circles, images, lines, H3 from coordinates, WKT, heatmap, GeoJSON,
  vector tiles, ArcGIS feature layers). Lost: catalog layers, per-layer `minZoom`/`maxZoom`, dependable `zIndex`.

So a Legacy page has to choose between catalog layers and ArcGIS feature layers. Modern has both.

## Pro-side capability notes

- **The basemap needs WebGL on any engine.** `background.mapSource = 'iconMap'` (the default) and `'vector'` load
  MapLibre styles. On a client with no WebGL at all (Citrix multi-session hosts with no GPU, for instance) the map
  must be Legacy and the basemap a raster source (`raster` with an XYZ URL, `wms`, `image`, or a raster tileset from
  one of the keyed providers), or the data draws over a blank background.
- Modern draws `iconMap`, `none`, `esri`, `azureMaps`, `mappable`, `ordnanceSurvey`, `raster`, `vector` and `wms`
  from `background.*`; each keyed provider needs its key in `apiKeys`. A basemap list (`basemaps.config`) can also
  hold catalog basemaps and gives readers a picker when `background.showSelector` is on.
- **Weather** (OpenWeatherMap, Azure Maps) and **traffic** (Azure Maps on Modern, Google on Legacy) are Pro features.
  The daylight terminator draws on every path; Pro's reads the `Time` role and has banded styles
  (`overlays.terminatorMode`). Since 1.1.0.11 weather and the terminator also draw on the WebGL path, so there is no
  longer a trade-off with catalog layers.
- **ArcGIS feature and tile layers** sign in with an API key, client id + secret, username and password, or "Sign in
  with ArcGIS" (`arcGISAuthentication.authenticationType` `apikey|clientsecret|username|oauth`). Web maps work as a
  basemap (`background.esriSource: 'webmap'` + `esriWebMap`) and as reference layers (`esriOverlay1-5`). Since 1.1.0.11
  content Esri owns (its basemaps and services, Esri-owned items, premium content) is neither browsed nor drawn
  without an ArcGIS credential; other organizations' public services still work. ArcGIS **Enterprise**
  rejects the null origin the Power BI sandbox sends, so it needs a customer-hosted reverse proxy; ArcGIS Online works
  directly.

## Basemap list (Modern, new maps)

A Modern map stamped with `map.engineFirstSeenEmpty: true` keeps its basemaps as a list in `basemaps.config`, a JSON
string `{ "v": 1, "active": "<id>", "entries": [ { "id", "name", "source": { "kind": ... } } ] }`. `kind` is `iconMap`
(`url`, `options`), `catalog` (written by the Basemaps window), `esri` (`mode` `arcGIS|osm|custom|customURL|webmap`,
`style`/`url`), `azureMaps` (`style`, `labels`, `hillshade`), `mappable` (`map`), `ordnanceSurvey` (`style`
`road|outdoor|light|vector`), `raster`/`vector` (`url`), `wms` (`url`, `layer`, `format`, `crs`) or `none`. Keys stay
in `apiKeys`. `background.showSelector: true` gives readers a picker over the list. Without a list the map draws
`background.*`, so a report that sets only `background.*` is fine.

An entry may also carry `attribution` (the credit line; keep the styles.json one on Icon Map entries or the map
loses the Icon Map credit) and `patch`, the Format-pane style editor's changes to a MapLibre vector style
(`patterns/branded-basemaps.md`, which `scripts/basemap-style.mjs` writes from the report theme):
- A patch that no longer fits the style (the published style dropped a layer it names, or an Icon Map switch such as
  Show POIs off removed one) is ignored without an error: the map draws the style **as published**, so a branded map
  silently goes back to the stock colors. Re-run `basemap-style.mjs theme` with the same arguments.
- The patch lists every layer to draw, so the background hillshade (`background.iconMapHillShade`), which the visual
  adds before applying it, is dropped on a patched entry, and so is a layer the style adds after the patch was made.
- Only vector styles can be patched (the Basemaps window edits nothing else): a patch on a raster, WMS, Azure Maps or
  Mappable entry is ignored, and the validator warns.

## Layers
- Layers are switched on by their `includeXxxLayer` flag, never by binding fields. Circles default **on**; switch them
  off when a page is WKT/lines-only or you get stray dots at every row's lat/lon.
- `geoJsonConfiguration.includeGeoJsonLayer` shows the card; `includeGeoJsonLayerMulti` renders. Set both.
- A row is routed to layers by which fields it carries: lat/lon → circle, dest lat/lon → line, WKT text → WKT, image
  data URI → image. A union table can draw several tiers from one visual; rows with both origin and destination draw
  a line **and** a circle. See `combining-data-layers.md`.
- Three GeoJSON formatting families: `geoJsonFormatting1-5` (data-layer fill/outline), `geoJSONFormatting1-5`
  (categorical stops for data layers), `geoJSONOverlayFormatting1-5` (overlay files). Not interchangeable.
- Level 1 of multi-slot layers lives on the base object (`geoJsonConfiguration`, `overlays`), levels 2–5 on the
  numbered clones. `geoJsonConfiguration.propertyToMatch1` and `vectorTileConfiguration.vectorTileURL1` default to
  the sentinel `SUPERSEDED` — use the numbered objects.
- When a layer "does not work", check the engine first: a missing `map.engine` means Legacy (§ Modern and Legacy), and
  several layers and line shapes exist only on Modern.
- Clustering: `clusterType` ∈ `circle|piechart|horizontalbar|verticalbar|square|teardrop`. Pro **has** the
  `ClusterGroup` role, so pie and bar clusters can be split by a category — bind it to get anything other than totals.
  `clusterColors.order` (`data` default) orders the groups (smart days/months, custom, by value).
- Catalog layers: `catalogLayerN.config` must be a **complete** StoredLayerConfig JSON string (every sub-block present,
  even as `none`), or the Format pane goes blank while the layer renders. 20 slots. `catalog-layers.md`.
- **3D is Modern-only.** Columns (`columnConfiguration`, `ColumnHeight`), terrain, hillshade, sky, light, 3D Arcs and
  extrusions need `map.engine: 'maplibre'`, and need `defaultZoom.defaultPitch ≥ 30` to be seen at first load; align
  `light.azimuthalAngle` with `hillshadeOverlay.illuminationDirection`. On Legacy the Columns switch is disabled.
- **WKT extrusion heights are absolute**: `wktFormatting.extrusionAmount` is the top in metres, not the height above
  `extrusionBaseAmount`. A slab from 6 m to 6.4 m is base 6, top 6.4. Composed shapes: `patterns/extruded-3d-shapes.md`.
- **Selecting an extruded shape greys the rest** (65% toward `#d0d0d0`, not configurable). Make a 3D scene
  `allowSelection: 'no'` and pick things out with a focus measure (`interactions.md`).
- **A row with both Size and Column Height draws nothing.** Size alone draws a circle, Column Height alone a column;
  a row carrying both is ambiguous and neither layer takes it (the layer guide offers the choice). Keep the two in
  separate row groups of a union table.
- **Simplify When Zoomed Out** (`wktConfiguration.zoomedOutSimplification`, `geoJsonConfiguration1-5.zoomedOutSimplification`,
  `auto|on|off`, WebGL path) drops lines and polygons too small to see at the current zoom. `auto` keeps every shape
  unless the layer has a very large number of coordinates; set `off` when short lines or small shapes disappear as the
  reader zooms out.

## 3D and BIM models (1.1.0.12)
- **3D Models take every point row.** With `modelConfiguration.includeModelLayer` on and `modelConfiguration.model`
  not bound per row, every row with a longitude and latitude (and no line, shape, cell, heatmap or Feature Reference
  field) is a model: circles, 3D columns and icon / URL images on the same visual draw nothing. Bind Model to a column
  that is blank on the other layers' rows. Images from an `imageWKT` URL or data URI keep their rows.
- **No model set is a car on every row.** An empty `modelConfiguration.modelSet` draws the built-in car. Give the
  spec a `"modelSet"`.
- **A linked model draws nothing** when its host does not allow CORS, it is not a self-contained `.glb`, it is over
  25 MB, or it uses Draco, meshopt or KTX2. The validator cannot fetch it; the Format pane (**3D Models - Models**)
  names the model and the reason. Prefer built-ins and Icon Map Catalog models.
- **Real-size models are tiny on a wide view.** Keep `scaleWithZoom` off (models never draw under `minPixels`),
  and tilt the map (`defaultZoom.defaultPitch` 45-60) or they read as dots.
- **Model tint and animation speed need their switches**: a bound `tint` is read only with `tintModels`, a bound
  `animationSpeed` only with `animate` (the build turns them on). Same for BIM `fillColor` and `colorParts`.
- **BIM rows carry no coordinates.** A row with Feature Reference plus Longitude, Latitude or Image / WKT is not a BIM
  row. Feature Reference fields go outermost level first (the converter's `Level1`, `Level2`, ...).
- **The BIM layer is hidden below zoom 12** (`bimConfiguration.minZoom`). A map that auto-zooms out to a wide extent
  shows nothing; lower `minZoom` or keep the page zoomed to the site.
- **Placement lives in the BIM set.** `placementLatitude`, `placementLongitude`, `placementHeading`,
  `resetPlacement`, `useIfcElevation`, `chooseModels` and `chooseBimModels` are Format pane inputs and buttons
  the visual acts on and clears; do not write them. Use `"placement"` in `"bimSet"`.
- **A copy kept in the report costs its size** (base64, about a third more) in `visual.json`, up to 25 MB per file and
  three per map. Link to larger files or files shared by several reports (OneLake or an https host with CORS).
- **IFC and Revit files are not read by the visual.** The user converts them with the BIM to Icon Map Converter in
  the portal; there is no command-line route. Both need the Modern engine. `patterns/3d-and-bim-models.md`.

## Per-row formatting (bindings)
- **One wildcard entry per formatting object.** The visual reads only the first `dataViewWildcard` entry it finds
  per object; a second entry (another bound property) is ignored, so fill colour works and outline colour, width,
  dash array, transparency and legend description silently fall back to their defaults. `build-visual.mjs` now
  merges every wildcard entry per object into one; hand-written JSON must do the same.
- **Bound text columns aggregate with Min**, never Sum (`"agg": "min"` on a binding); Sum of a text column breaks
  the query.
- **Apostrophes in literals are raw.** `'Riverside's atlas'` is what PBIR stores (the report-author codec confirms it);
  `\'` produces a literal the visual cannot parse and the whole visual renders blank.

## Union tables and null hygiene
- **`""` is not null, and the visual routes rows by non-null-ness.** `circleCheck` returns false for any row whose
  imageWKT is non-null, so an empty-string image cell **suppresses that row's circle** and the layer vanishes. Power
  Query keeps `""` when it types a CSV column as text: the generated M ends with
  `Table.ReplaceValue(Typed, "", null, Replacer.ReplaceValue, {<text cols>})` for exactly this reason.
- **Type-sniff the whole column, not the head of the file.** In a union table the column a later row-group populates
  (Size on the circle rows, `to_lat` on the line rows) is empty for thousands of leading rows; sniffing a fixed window
  types it as text, and then every value arrives as `""`. `new-report.mjs` samples until each column has real values.
  Symptom: `probe-model.mjs` reports `SizeOK` equal to the **whole** table instead of just the circle rows.
- A row that carries two roles (Size **and** an image, Size **and** a destination) draws the wrong layer or none.
  Assert the partition with DAX before opening Desktop — see `fabric-to-powerbi.md` § Step 3.
- `map.dataMaxRows` must clear the **union** row count, not the largest group.

## Model files
- **Multi-line measures need the object form** (`{ "expr", "format" }`). The scaffold indents them as TMDL requires;
  a raw multi-line string in a hand-edited `.tmdl` gives "TMDL Format Error ... InvalidLineType".
- **A slicer that does nothing to the map** has no relationship path to the map's table. `new-report.mjs` prints a
  reachability warning per page; `interactions.md` has the fix for each case.
- **The first open is blank**: a generated PBIP ships no cached data. Refresh once in Desktop, then save.
- **Deleting a table from the spec is not enough.** Desktop loads every `.tmdl` in `SemanticModel/definition/tables`,
  not just the ones `model.tmdl` lists in `ref table`, so an orphan file's measures still collide: "Could not add
  Measure with the name 'X' because a Measure with the same name already exists in the 'Model' Model". `new-report.mjs`
  prunes table files that the spec no longer declares.

## Data limits
- **Power BI truncates a text column at 32,766 characters.** A WKT polygon longer than that is silently cut, and the
  shape renders broken or not at all. Signature: `MAXX(table, LEN(col))` returns exactly `32766`. Simplify the
  geometry for the Power BI copy (drop islands under ~1% of the largest part, then `simplify` until it fits) — the
  Fabric/lakehouse copy has no such limit, so the two exports legitimately differ. `scripts/probe-model.mjs` reports
  `GeomMaxLen` for exactly this.
- The visual's own window is 30,000 rows (`map.dataMaxRows`); the model has no such limit, so a table can load fully
  and still draw partially.

## Layout (Power BI, not the visual)
- **Overlaying cards on the map needs "Maintain layer order" on every visual** (`visualContainerObjects.general.keepLayerOrder`).
  Power BI raises a clicked visual to the front, so a panel laid over the map disappears behind it on the first map
  click. Both builders now write it on everything.
- **Shape visuals honour `shape`/`fill`/`outline` only through `selector: { id: "default" }`**; without the selector the
  shape paints in the theme's first data colour and the outline defaults to the same. `native-visual.mjs` writes the
  selector; `radius` gives rounded corners and `outline` a hairline edge.
- **Textbox heights**: Power BI adds 8 + 8 px padding and scrolls anything that does not fit; size a textbox from its
  text (wrap estimate x ~1.35 x font px + 18, floor 34) rather than a fixed height.
- **No Top-N filter condition in PBIR** (`Top` is not a valid `Where` condition; Desktop refuses the file). Reproduce a
  category limit with a `RANKX` measure and an `Advanced` visual filter `<rank> <= N` (ComparisonKind 4).
- **`slicerOutput` (Slicer only) is viewport filtering**: the `sliceLatitude/Longitude` bindings push the map's bounds into every
  visual on the table whenever the map moves, which blanks the KPI cards of a panel over the map. Leave it off unless
  the page is designed as a "what's on screen" dashboard; click and lasso selection cross-filter without it.

## Camera and chrome
- `zoom.autoZoom:false` without `defaultZoom.*` opens on the default London view.
- **Leave the zoom defaults alone**: `zoom.autoZoom` is already `true` and `zoom.onlyZoomInitial` already `false`,
  which is what you want — the map fits the data on load and re-fits when a slicer narrows it, so picking a county
  zooms to that county. Turning `onlyZoomInitial` on freezes the camera after the first render and makes the map
  feel dead under a slicer; only do it when a page must hold one fixed framing.
- `suppressDefaultTitle` is set by the visual: use a textbox above the map for a heading, or `visualContainerObjects.title`.
- The legend (`legend.enabled`, off by default) lists layers by `showInLegend` / `legendTitle` on each layer's
  formatting object; with a field-value colour column the legend cannot name the categories — add a companion chart
  or a static legend image when the colour meaning is not obvious.
- Layer stacking is `zIndex` per layer (defaults in `layer-types.md`); ties stack in registration order.

## PBIR structure (Power BI, not the visual)
- Deleting a visual: sweep `page.json` `visualInteractions` and every `*.bookmark.json` for its id, or Desktop throws
  `TypeError: Cannot read properties of undefined (reading 'name')` and the page will not render.
- A grouped visual's `position` is relative to the group; `parentGroupName` binds it, not overlap.
- Bookmark group visibility: `explorationState.sections.<page>.visualContainerGroups.<groupId>.isHidden`; keep tab
  bookmarks lean (`applyOnlyToTargetVisuals`, `suppressData`, `suppressActiveSection`).
- `syncGroup` goes **inside** the `visual` object next to `drillFilterOtherVisuals`, not at the root.
- Tooltip pages need `type: "Tooltip"`, `visibility: "HiddenInViewMode"`, `displayOption: "ActualSize"`, a
  `pageBinding` whose `boundFilter` names a `Drillthrough` filter on the page, and `visualTooltip.type: "Canvas"` on
  the source visual. `patterns/page-tooltip.md`.
- Images: file in `StaticResources/RegisteredResources`, an item under `resourcePackages`, and a
  `ResourcePackageItem` reference — all three.
- Theme JSON `name` must equal the registered file name (Desktop's theme dialog crashes otherwise). No spaces in
  resource file names.
- Dropdown slicers need height ≥ 76 px (header 28 + selector 32 + padding).
- **Measure names are unique across the whole model**, not per table. Two tables each with a `Sites` measure make Desktop refuse the project ("Could not add Measure with the name 'Sites' because a Measure with the same name already exists in the 'Model' Model"). The scaffold now rejects duplicates. A measure may also not share a name with a **column** ("The 'X' measure cannot be created because a column with the same name already exists") — names are case-insensitive, so a `Constrained` measure clashes with a `constrained` column.
- Prefer `#table(...)` over base64 `Binary.Decompress` blobs for inline lookup tables; a self-referencing
  `sortByColumn` fails model load; a "count" measure must aggregate (`COUNTROWS`), not return a literal.

## Symptom → cause

| Symptom | Likely cause |
|---|---|
| No data on the map | layer flag off; Size unbound (circles); Measure role bound as Column |
| Map shows, points elsewhere | lat/lon swapped, or Sum instead of Avg on Latitude/Longitude |
| Slicer does not filter others | missing wildcard `controls` block; `drillFilterOtherVisuals` false; bound to a different table |
| All one colour | colour block has no wildcard selector; column lacks `#`; wrong object (`wktFormatting` vs `wktConfiguration`) |
| Only part of the data drawn | `dataMaxRows` |
| Property ignored | encoding (bool/number/quote/case) |
| "Can't display this visual" | not in `publicCustomVisuals`, or a bound column missing from the model |
| Format pane blank | incomplete `catalogLayerN.config` |
| Camera on London | `autoZoom:false` and no `defaultZoom` |
| Circles or icons gone after adding 3D models | the models take every point row: bind `modelConfiguration.model` per row, blank on the other rows |
| Every model is a car | empty `modelConfiguration.modelSet`, or a Model value that names no model and no default set |
| BIM model not visible | zoomed out past `bimConfiguration.minZoom` (12), no placement (drawn at 0, 0), or rows carry lat/lon |
