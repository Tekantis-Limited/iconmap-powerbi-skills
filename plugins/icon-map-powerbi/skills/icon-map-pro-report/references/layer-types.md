<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Icon Map Pro — Layer Types Reference

Icon Map Pro is a multi-layer visual. Layers fall into three categories:

1. **Data layers** — driven by bound data roles. Each has an `includeXxxLayer` enable flag.
2. **Overlay layers** — purely visual (raster, vector, WMS, GeoJSON file, ArcGIS reference layers, traffic, weather, terminator, hillshade, terrain).
3. **Controls** — click and lasso selection (cross-filter or cross-highlight the page), Clear Selections, distance tool.

Any number of layers can be active simultaneously. Layer order is controlled by `zIndex` on each layer's config group.

Data roles establish geometry and joins; conditional formatting provides much of the per-row styling. For example, `featureRef` joins report rows to GeoJSON/vector/catalog features, then wildcard formatting on `fillColor`, `outlineColor`, `outlineWidth`, `extrusionAmount`, or catalog `extrusionHeight` colours and sizes the matched features. See `data-driven-formatting.md`.

## Layer overview

| Layer | Enable flag | Config group | Formatting group | Required data roles | Optional roles |
|-------|------------|--------------|------------------|---------------------|----------------|
| Circles | `circlesConfiguration.includeCircleLayer` | `circlesConfiguration` | `circlesFormatting` | `Latitude`, `Longitude` | `Size`, `tooltip` |
| WKT polygons / lines / points | `wktConfiguration.includeWktLayer` | `wktConfiguration` | `wktFormatting` | `imageWKT` | `tooltip` |
| 3D Columns (Modern) | `columnConfiguration.includeColumnLayer` | `columnConfiguration` | *(inline)* | `Latitude`, `Longitude`, `ColumnHeight` | `tooltip` |
| Flow / Lines | `linesConfiguration.includeLinesLayer` | `linesConfiguration` | *(inline)* | `Latitude`, `Longitude`, `DestinationLatitude`, `DestinationLongitude` | `Size`, `tooltip` |
| Heatmap | `heatmapConfiguration.includeHeatmapLayer` | `heatmapConfiguration` | *(inline)* | `Latitude`, `Longitude` | `HeatmapWeight` |
| Image markers | `imageConfiguration.includeImageLayer` | `imageConfiguration` | *(inline)* | `Latitude`, `Longitude`, `imageWKT` | `tooltip` |
| Cells (H3 / S2 / A5 / Geohash / custom shapes) | `h3Configuration.includeH3Layer` | `h3Configuration` | *(inline)* | `Latitude`, `Longitude` | `H3Weight` |
| Shapes from files data layer | `geoJsonConfiguration.includeGeoJsonLayerMulti` | `geoJsonConfiguration`, `geoJsonConfiguration1-5` | `geoJsonFormatting1-5`, `geoJSONFormatting1-5` | `featureRef` | `tooltip` |
| Vector tile data layer | `vectorTileConfiguration.includeVectorTileLayer` | `vectorTileConfiguration` (+ 1–5) | `vectorTileFormatting` (+ 1–5) | `featureRef` | `tooltip` |
| ArcGIS feature layers | `esriFeatureConfiguration.includeEsriFeatureLayer` | `esriFeatureConfiguration` (+ 2–5) | `esriFeatureFormatting` | none (static) or `featureRef` (joined) | `tooltip` |
| 3D Models (Modern) | `modelConfiguration.includeModelLayer` | `modelConfiguration` (models in `modelSet`) | *(inline)* | `Latitude`, `Longitude` | `Size`, `tooltip` |
| BIM Models (Modern) | `bimConfiguration.includeBimLayer` | `bimConfiguration` (models in `bimSet`), `bimFiles` | *(inline)* | `featureRef` (part names, outermost first) | `tooltip` |
| Catalog (premium PMTiles) | `catalog.noOfLayers` ≥ 1 + per-layer `catalogLayerN.visible='yes'` | `catalog`, `catalogLayer1`–`20` | inline in serialized `config` blob | optional join via `dataBindingField` in stored config | — |

## Overlay layers (no data binding)

| Overlay | Enable flag | Group |
|---------|------------|-------|
| Hillshade (Modern) | `hillshadeOverlay.hillshade` | `hillshadeOverlay` |
| Terrain elevation (Modern) | `terrain.terrain` | `terrain` |
| Sky and light (Modern) | `sky.enabled`, `light` | `sky`, `light` |
| Map labels (override) | `overlays.mapLabels` | `overlays`, `overlayLabels` |
| Traffic | `overlays.traffic` (Azure Maps on Modern; Google on Legacy) | `overlays` |
| Weather | `overlays.weather` | `overlays` |
| Daylight terminator | `overlays.daylightTerminator` | `overlays` |
| Open Sea Map | `overlays.openSeaMap` | `overlays` |
| Open Rail Map | `overlays.openRailMap` | `overlays` |
| GeoJSON file overlay (1) | `overlays.geoJSONFile` | `overlays`, `geoJSONFileOverlay`, `geoJSONOverlayFormatting1` |
| Additional GeoJSON overlays (2-5) | `geoJSONOverlay2-5.geoJSONFileVisible` | `geoJSONOverlay2-5`, `geoJSONOverlayFormatting2-5` |
| Additional raster overlays (2-5) | `rasterOverlay2-5.rasterVisible` | `rasterOverlay2-5` |
| ArcGIS reference layers (1-5) | `esriOverlay1-5` (`catalog.mjs describe esriOverlay1`) | `esriOverlay1-5` |
| Additional WMS overlays (1-5) | `wmsOverlay1-5.wmsVisible` | `wmsOverlay1-5` |
| Custom raster overlay | `overlays.rasterLayer` | `overlays` |
| Custom vector overlay | `overlays.vector` | `overlays` |
| ESRI overlay | `overlays.esriLayer` | `overlays` |

## Z-Index defaults

Layers render bottom-up; higher `zIndex` draws on top.

| Default zIndex | Layer | Property |
|----------------|-------|----------|
| 255 / 344 | WMS overlay / WMS overlays 2-5 | `overlays.wmsZIndex`, `wmsOverlayN.wmsZIndex` |
| 300 | Catalog layers | `catalogLayerN` config `zIndex` |
| 344 / 354 | Raster overlays 2-5 / raster overlay | `rasterOverlayN.rasterZIndex`, `overlays.rasterZIndex` |
| 345 | ArcGIS reference layers | `esriOverlayN.zIndex`, `overlays.esriZIndex` |
| 350 | Traffic (Pro) | `overlays.trafficZIndex` |
| 355 | Custom vector overlay | `overlays.vectorZIndex` |
| 360 | Shapes from files (data layer), weather (Pro) | `geoJsonConfiguration.geoJSONFileZIndex`, `overlays.weatherZIndex` |
| 365 | GeoJSON file overlays | `overlays.geoJSONFileZIndex`, `geoJSONOverlayN.geoJSONFileZIndex` |
| 370 | Reference-layer labels | `referenceLabelsConfiguration1-5.zIndex` |
| 390 | Hillshade | `hillshadeOverlay.zIndex` |
| 400 | WKT, heatmap, cells, ArcGIS feature layers | `wktConfiguration`, `heatmapConfiguration`, `h3Configuration`, `esriFeatureConfiguration` `.zIndex` |
| 405 | Circles | `circlesConfiguration.zIndex` |
| 409 | Lines / flows | `linesConfiguration.zIndex` |
| 410 | Images | `imageConfiguration.zIndex` |
| 440 | Map labels overlay | `overlays.labelsZIndex` |
| 450 | Vector tile data layer (labels 451), daylight terminator | `vectorTileConfiguration.zIndex`, `overlays.terminatorZIndex` |
| 450 / 460 | 3D models / BIM models | `modelConfiguration.zIndex`, `bimConfiguration.zIndex` |
| 500 | 3D columns | `columnConfiguration.zIndex` |
| 950 | Data labels | `labels.zIndex` |

Set each layer's `zIndex` property (numeric) to override the order. Layers with the same `zIndex` are drawn in the registration order. Values are the visual's defaults at 1.1.0.12. On Legacy with `map.glDataLayer` off the Leaflet layers barely honor `zIndex`.

---

## Per-layer guidance

### Circles
Standard dot map. Radius driven by `Size` role (mapped between `minSize` and `maxSize`). Supports clustering (`circlesConfiguration.cluster = true`) with rich cluster styling via `clusterConfiguration`, `clusterColors`, `clusterValues`, `secondaryCluster*` (`catalog.mjs describe clusterConfiguration`). Bind `ClusterGroup` to split pie and bar clusters by category; `clusterColors.order` orders the groups. On the Modern engine, clusters split and merge with an animation as the zoom crosses a whole level (`clusterConfiguration.animateZoom`, on by default; `animateDuration` in milliseconds, default 700). Take screenshots after it settles.

### WKT
Renders Well-Known Text geometries from the `imageWKT` role. Supports POINT, LINESTRING, POLYGON, MULTIPOLYGON, GEOMETRYCOLLECTION. Polygons can be 3D-extruded via `wktFormatting.extrusionAmount`. POINT geometries may render as Pin / Icon (from Icon Library) / Image (URL) / Circle — set via `wktConfiguration.showPointsAs`. Lines support dashed/animated styles, gradient (`lineGradient*`), and line symbols (`lineSymbolText` + `lineSymbolRepeat`). LINESTRING rows take an image at either end (`startImage`, `imageAtDestination`; raw SVG from a measure works): `patterns/dynamic-svg.md` § 3. Extrusion heights are absolute (`extrusionAmount` is the top, `extrusionBaseAmount` the base); composed vehicles, aircraft and glass buildings are `patterns/extruded-3d-shapes.md`, indoor plans `patterns/advanced-map-recipes.md`. Coordinates with heights (`LINESTRING Z (...)`, `ZM`, three numbers with no tag, or GeoJSON altitudes) draw in 3D space with `wktConfiguration.useZ: true`: `zReference` is `sea` (sea level) or `ground`, `zUnits` is `metres` or `feet`. It is off by default, rows without heights stay flat in the same layer, and the map must be tilted (`defaultZoom.defaultPitch`) to show the heights. Pro needs the Modern engine for it.

### 3D Columns
Vertical bars at each point, height driven by `ColumnHeight`. Modern engine only (the switch is disabled on Legacy). A row that also carries a Size draws nothing, so keep column rows separate. Width is set in metres (`columnConfiguration.width`). Use `colorStyle: 'Gradient'` and a `FillRule.linearGradient3` on `color` (wildcard selector) for data-driven colour. Combine with `terrain` + `hillshadeOverlay` + `light` for a realistic 3D scene.

### 3D Models
A glTF model at each point row (vehicles, aircraft, turbines, masts), turned by `heading` / `pitch` / `roll`, raised by `heightAboveGround`, scaled to `modelHeight` or sized by `Size`, tinted and animated, each per row through bindings. Modern engine only. The models come from `modelConfiguration.modelSet` (built-ins, Icon Map Catalog models, `https://` or OneLake `.glb` links; `"modelSet"` in the spec); binding `modelConfiguration.model` picks one per row. With the layer on and Model not bound per row, **every point row is a model**, so circles, columns and icon images draw nothing. `patterns/3d-and-bim-models.md`.

### BIM Models
A building or asset model (a part-tree `.glb` / `.glb.gz` from the BIM to Icon Map Converter) placed once, whose named parts bind to rows through `featureRef` (the part names, outermost level first). Rows carry no coordinates and no geometry; per row they color (`fillColor` with `colorParts`), fade (`transparency`), hide (`showPart`) and select their parts. Modern engine only. The files and placements are `bimConfiguration.bimSet` (`"bimSet"` in the spec: a copy kept in the report, up to 25 MB and three per map, or a link). Hidden below zoom 12 by default (`minZoom`). `patterns/3d-and-bim-models.md`.

### Lines / Flow
Origin → destination lines. `linesBehavior` picks the Line Shape: `straight` (rhumb), `shortest` (great circle), `flow`, `flowmap` (Smoothed Flow), `arc` (Flow Arcs), `3D` (3D Arcs rising off the map), `flowtree` (Sankey-style trunks that split towards their destinations) and `routes` (lines that share a street drawn side by side, as on a bus map). `3D`, `flowtree` and `routes` are Modern-only; on Legacy they draw as `flow` / `straight`. Bind `Size` for variable line width. `lineSymbolInclude: 'Yes'` adds repeated arrow/symbol glyphs along the line (`lineSymbolText`, `lineSymbolSize`, `lineSymbolRepeat`). Origin/destination decorations via `imageAtOrigin` / `imageAtDestination` (images, including SVG from a DAX measure: `patterns/dynamic-svg.md` § 3). Glowing 3D arcs and flow arrows sized by value: `patterns/advanced-map-recipes.md`.

### Heatmap
Kernel density surface. Up to 5 gradient colour stops (`color1`–`color5`, `noOfColors`). `units = 'Meters'` (zoom-dependent) or `'Pixels'` (constant on-screen). Enable `advancedHeatmap` for zoom-interpolated radius/intensity.

### Images
Custom icons/photos at each point. Source from `imageWKT` role (URL or `data:` URL per row) — or static `imageConfiguration.imageURL`. `pitchAlignment` and `rotationAlignment` control whether images tilt/rotate with the map (`'map'`) or stay screen-aligned (`'viewport'`). The role can also be bound to a DAX **measure that returns `<svg>` markup**, drawn per row (donuts, badges): `patterns/dynamic-svg.md` § 2.

### Cells (H3 / S2 / A5 / Geohash / custom shapes)
Aggregates points into H3 hexagons, S2, A5 or Geohash cells, or polygons from an uploaded shapes file, via `h3Source`. Source may be computed from coordinates (`coordinates`, `s2Coordinates`, `a5Coordinates`, `geohashCoordinates`, `customShapesCoordinates`) or read from existing cell IDs in `category` (`indexes`, `indexesInt`, `s2Indexes`, `s2Tokens`, `a5Indexes`, `geohashIndexes`). Custom shapes are Modern-only. H3 resolution range is 0–15; S2/A5 coordinate modes allow 0–30 in the UI. Use `resolutionType: 'fixed'` or `'zoom'` with `startResolution`/`endResolution` + zoom range for adaptive cell size. Colour gradient via `startColor`/`midColor`/`endColor`. Enable `extrudeHexagons` for 3D.

### GeoJSON data layer
Up to 5 independent layers (`geoJsonConfiguration` + `geoJsonConfiguration1-5`). Source is a URL (or one of the uploaded files in `geoJSONFileDataLayers`). Match data rows to GeoJSON features via `propertyToMatch` and the bound `featureRef`. Formatting lives in **three** related groups depending on the layer slot (`geoJsonFormatting1-5`, `geoJSONFormatting1-5`, `geoJSONOverlayFormatting1-5`; `gotchas.md` § Layers). `zoomedOutSimplification` (`auto|on|off`) controls Simplify When Zoomed Out per slot; set `off` if short lines or small shapes disappear when zoomed out (same property on `wktConfiguration`).

### Vector tile data layer
Up to 5 layers (`vectorTileConfiguration` + 1–5). Source is a PMTiles or MVT URL. Match data via `propertyToMatch1-5` (multiple match levels supported). Authentication via `pmTilesAuthentication`.

### Catalog (premium PMTiles)
Up to 20 layers (`catalogLayer1`–`catalogLayer20`). Each layer's full configuration is a serialized JSON blob stored in `catalogLayerN.config`. See `references/catalog-layers.md` for the `StoredLayerConfig` schema.

---

## Layer combination patterns

| Use case | Layers to enable |
|----------|------------------|
| Dot map / spatial slicer | `circlesConfiguration` |
| Proportional symbol map | `circlesConfiguration` + `Size` role |
| Clustered map | `circlesConfiguration.cluster = true` + `clusterConfiguration` |
| Choropleth (custom geometry) | `wktConfiguration` |
| Choropleth (external GeoJSON) | `geoJsonConfiguration` |
| 3D buildings | `wktConfiguration` + `wktFormatting.extrusionAmount` |
| 3D landscape | `terrain` + `hillshadeOverlay` + `light` + (any layer) |
| 3D bar map | `columnConfiguration` (+ optional `terrain`) |
| Vehicles, aircraft, turbines as real 3D objects | `modelConfiguration` (+ `modelSet`, model per row via `bindings`) |
| Building or plant model colored by its parts' data | `bimConfiguration` (+ `bimSet`) with `featureRef` = part names |
| 3D blocks drawn from the data (no model files) | `wktConfiguration` extrusions (`patterns/extruded-3d-shapes.md`) |
| Flow / route map | `linesConfiguration` (linesBehavior `'flow'`) |
| Density / heatmap | `heatmapConfiguration` |
| Hexbin density | `h3Configuration` |
| Custom icon map | `imageConfiguration` with `imageWKT` Data URLs |
| GeoJSON reference + data points | `geoJsonConfiguration` (data join) + `circlesConfiguration` |
| Indoor floor plan | `mapSource: 'image'` + `wktConfiguration` (Legacy engine only; on Modern use `mapSource: 'none'` + WKT) |

When combining layers, make sure unused layers are **explicitly disabled** (`includeXxxLayer: false`). Default state varies by layer; explicit `false` keeps behaviour predictable.

## Layer-level common properties

Most layer configuration groups share these properties — set them per layer for consistent behaviour:

| Property | Type | Purpose |
|----------|------|---------|
| `includeXxxLayer` | bool | Master enable flag |
| `zIndex` | numeric | Layer stack order |
| `minZoom` / `maxZoom` | numeric | Visibility zoom range (hide at low/high zooms) |
| `includeInZoom` | enum (`Yes`/`No`) | Whether layer participates in auto-zoom bounds |
| `includeTooltip` | enum (`Yes`/`No`) | Whether hovering shows tooltip |
| `allowSelection` | enum (`Yes`/`No`) | Whether clicking selects (drives cross-filter) |
| `epsg` | text | CRS override (default Web Mercator EPSG:3857) |

For layer-by-layer property listings, run `node scripts/catalog.mjs describe <object>` (or read `generated/objects.md`).

## Modern engine only

3D columns (`ColumnHeight` + `columnConfiguration`), 3D models and BIM models, terrain, hillshade, sky and lighting, tilt/rotate and the globe,
3D Arcs, Flow Tree and Routes line shapes, custom-shape cells, card label styles, and the basemap list need
`map.engine: 'maplibre'` (the build's default). On a Legacy map they are unavailable or replaced by the nearest Legacy
shape. Geometry-based filter output (radius, reference polygon, isochrone, map view) is not in Pro on either engine:
that is **Icon Map Slicer**; `choosing-the-visual.md` has the wording.

## Controls

`controls` holds the on-map buttons (`catalog.mjs describe controls`). `controls.homeButton: true` adds a Home button
that returns the map to the view it opened with: the data's extent while Auto Zoom is on, otherwise the default view
(`defaultZoom`). Add it to any map a reader is likely to pan or zoom away from. It is off by default. It works on both engines.

## Files in OneLake

A file in the **Files** section of a Microsoft Fabric lakehouse works wherever the visual takes a link: image URL
columns and fields (images, the images at line and WKT ends), reference layer and Shapes (from files) links, PMTiles
archives for vector tiles, and `.glb` models. Write its OneLake URL
(`https://onelake.dfs.fabric.microsoft.com/<workspace>/<lakehouse>/Files/...`) as you would any other link. In Pro, OneLake image links need the Modern engine.

- Each viewer loads the file with their own sign-in, so they need **Read** access to the lakehouse and its folder.
- The tenant must allow it once: OneLake user-delegated SAS tokens (Fabric admin), custom visuals signing in (Power BI
  admin) and admin consent for the Icon Map app (Entra admin). Say so at hand-over.
- The `toggleButtons.oneLake*` switches only show a OneLake file browser in the Format pane. Leave them off.

## Labels

- **Data labels** (`labels`): `labels.labelStyle` is `classic` (default), `halo` (Halo Text) or a card style
  (`glass`, `glassDark`, `card`, `neon`). Card styles add `labelDisplay` (`always|hover|selected`), `pointer`, title,
  footer and image options; they draw on the WebGL path (always on Modern). `catalog.mjs describe labels` lists them. Card titles, text, footers and images bind per row to measures, and the image can be a DAX-drawn SVG chart (sparkline, day strip, progress bar); set `fontSize` and `fontSize2` together or the cards shrink. `patterns/dynamic-svg.md` § 1.
- **Reference-layer labels** (`referenceLabelsConfiguration1-5`): per-layer labels for the GeoJSON file overlays (reference layers 1-5),
  with their own `labelStyle` (`halo` or a card style), `pointer`, font, colors, `minZoom`/`maxZoom`
  (`useParentLayerZoom`) and `zIndex` (default 370). Modern only; Legacy keeps the one shared `referenceLabelsConfiguration`.

## Pre-aggregate H3 instead of shipping every point

`h3Source: "coordinates"` makes the visual bin your points on every render, and on a union table it also costs a
second copy of every row (Size and H3Weight cannot both be set on one row). `h3Source: "indexes"` takes cells you
aggregated at build time:

- the **cell id goes in the category column** (`processH3IndexRow` reads `dataLayerFields.values[point]`), and
- lat, lon, Size, imageWKT, featureRef and HeatmapWeight must all be **null** on that row, or `h3Check` rejects it.

So a cell row carries an id and a weight, nothing else, and it coexists with point rows in the same union table.
Aggregate once in the build (`h3.latlng_to_cell(lat, lon, res)` then group), and set `aggregationType` to match what
you already computed — with one row per cell it is a pass-through.

Worked example: a power network demo went from 45,868 duplicated point rows to **1,996 cells** at resolution 6, cutting one
page from 91,736 rows to 47,864 and another from 139,963 to 93,873. Verify with DAX that every weighted row has a
null coordinate and a 15-character id, and that the weights total what you expect.
