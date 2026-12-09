<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Icon Map Slicer or Icon Map Pro - and when to hand the job to the other one

> Two Power BI custom visuals from Tekantis, same lineage, **different feature sets**. This file is the referee.
> Sources: both visuals' `capabilities.json` **and their source** (Slicer 1.1.0.12 @ 88f4c9a, Pro 1.1.0.12 @ 2e4d724).
> Since 1.1.0.11 the two have converged a long way: Pro gained the MapLibre ("Modern") engine with 3D, terrain and the
> newer grids; the Slicer gained ArcGIS, the Basemaps dialog and the Layer Manager. What still separates them is
> **filtering** (Slicer) versus **highlighting, Legacy compatibility and a handful of integrations** (Pro).
> Companion skills: `icon-map-pro-report`, `icon-map-slicer-report`.
> You are in the **Pro** skill: "Only the Slicer can do these" is your hand-over list.

| | Icon Map Slicer | Icon Map Pro |
|---|---|---|
| `visualType` | `iconMapSlicer99906171E08E452C9C884530F82BBB86` | `iconMapProE938B1CED4834168A55864E1F8E7242E` |
| Data roles | 12 | 15 (adds `ClusterGroup`, `FeatureWeight`, `Time`) |
| Renderer | MapLibre only; `map.glDataLayer` is effectively always on | two engines in `map.engine`: **Modern** (`maplibre`, the default for new maps) and **Legacy** (`leaflet`, kept for reports built before 1.1.0.11 and for clients without WebGL 2) |
| New-map marker | `map.engineFirstSeenEmpty: true` turns on the basemap list | `map.engine: 'maplibre'` **and** `map.engineFirstSeenEmpty: true`; without them a report that arrives with fields bound opens on **Legacy** |
| In one line | the map that **filters your report** | the map that **highlights your report and connects to the most services** |

> **Capabilities.json is not the feature list.** Both visuals ship settings for things only one of them renders. The
> Slicer carries `overlays.weather`, `overlays.traffic` and `controls.measureTool`, and its `background.mapSource` enum
> offers `googleMaps`, `mapbox`, `mapTiler` and `image`; none of them draw. Pro's Modern engine does not draw
> `googleMaps`, `mapbox`, `mapTiler` or `image` either (Legacy only). Bind those and you get silence, not an error.
> The generated catalog records the inert values, so trust the generated catalog over the raw capabilities file.

## Shared ground

These behave the same in both (on Pro, items marked *Modern* need `map.engine: 'maplibre'`), so a page built only on
them ports by changing `visualType` and the engine stamp:

- Data layers: circles and clusters (including clustered images), WKT, lines and flows (Straight, Shortest, Flow,
  Smoothed Flow, Flow Arcs; *Modern*: 3D Arcs, Flow Tree, Routes), H3 / S2 / A5 / Geohash / custom-shape cells,
  heatmap, image markers, Shapes from files, vector tiles, catalog layers (20 slots), and **3D columns**
  (`ColumnHeight`, *Modern*), **3D models** (a glTF model per point row) and **BIM models** (a part-tree model
  whose parts bind to rows through `featureRef`), both *Modern* (`patterns/3d-and-bim-models.md`).
- 3D: polygon and cell extrusion, **terrain, hillshade, sky and lighting**, tilt and rotate (`map.allowTilt`,
  `map.maxPitch`, `defaultZoom.defaultPitch/defaultBearing`) and the globe (`controls.projection`), all *Modern*.
- **ArcGIS**: feature layers (static and data-bound), ArcGIS reference layers (`esriOverlay1-5`, including web map
  links), ArcGIS basemaps, Browse ArcGIS, ArcGIS sign-in (API key, client id + secret, username and password, or
  "Sign in with ArcGIS" through the on-map sign-in surface), and the credential policy (no Esri-owned content is
  browsed or drawn without an ArcGIS credential). ArcGIS **Enterprise** rejects the null origin the Power BI sandbox
  sends, so it needs a customer-hosted reverse proxy; ArcGIS Online works directly.
- Basemaps: Icon Map, Esri, Azure Maps, Mappable, Ordnance Survey, WMS, raster and vector tiles, none, and the
  **basemap list** with a reader-facing picker (`basemaps.config` + `background.showSelector`, needs the new-map marker).
- WMS and raster overlays with Basic, token-in-URL and token-in-header auth; the Tekantis CORS proxy for services that
  block browser access (licence-validated; not in air-gapped mode).
- Labels: data labels with the card styles (`labels.labelStyle` `classic|glass|glassDark|card|neon|halo`), per-layer
  reference labels (`referenceLabelsConfiguration1-5`), the daylight terminator, "Simplify When Zoomed Out"
  (`zoomedOutSimplification`), the Layer Manager, legends (including catalog raster legends), the lasso, a Clear
  Selections button, and limit-to-bounds (`map.limitMap`).
- The union-table routing model, per-row color, tooltips and click-to-select.

## Only the Slicer can do these

Selection that **filters** other visuals by geometry.

| Capability | If the user needs it |
|---|---|
| **Geometry-based selection**: circle radius (`controls.circleSelect`), select within a reference polygon (`controls.selectShapesWithin`, `selectMode`, `selectBuffer`), and travel-time isochrone selection (`controls.isochroneSelect`) | use the Slicer. **Pro does have a plain lasso** (`controls.lasso`), which selects the data points it plotted; what it lacks is selection against geometry it did not plot |
| **Filter other visuals by map zoom and location** (`controls.sliceLatitude` / `sliceLongitude`, `slicerOutput` in the spec) | use the Slicer |
| **Selecting very large numbers of items** through the Filter API, limit set by `controls.maxSelections` (default 5,000, up to 100,000) | use the Slicer; Pro selects through the selection manager or a basic In filter |
| **Click the background to clear** (`controls.backgroundClickClearsSelection`) | use the Slicer (both have the Clear Selections button) |

## Only Pro can do these

| Capability | If the user needs it |
|---|---|
| **Cross-highlighting**, both to and from other visuals | use Pro; the Slicer filters rather than highlights |
| **Cluster breakdown** by category (`ClusterGroup` role, up to two levels) and its order (`clusterColors.order`) | use Pro; Slicer clusters show totals only |
| **Weather and traffic overlays** (OpenWeatherMap / Azure Maps weather; Azure Maps traffic on Modern, Google traffic on Legacy) | use Pro |
| **A `Time` field** driving the daylight terminator, plus banded terminator styles (`overlays.terminatorMode`) | use Pro; the Slicer's terminator shows the current time only |
| **Feature weighting on GeoJSON joins** (`FeatureWeight`) | use Pro |
| **Distance measure tool** (`controls.measureTool`; metric, imperial, nautical) | use Pro |
| **An ArcGIS web map as the basemap set directly** in `background.esriSource: 'webmap'` + `background.esriWebMap` | Pro; the Slicer takes a web map only as a basemap-list entry or an ArcGIS reference layer |
| **Authenticated WMS with OAuth2** (`wmsAuthenticationType: 'oAuth2'`) | use Pro (both do Basic, token-in-URL, token-in-header and ArcGIS tokens) |
| **Google Maps, Mapbox, MapTiler and a static image as the basemap**, and **a client with no WebGL 2** | Pro on the **Legacy** engine (`"engine": "legacy"` in the spec). Legacy loses columns, terrain, 3D arcs, Flow Tree, Routes, custom-shape cells and the basemap list; see `gotchas.md` |
| Basemaps such as Azure Maps, Mappable, Ordnance Survey and WMS set directly in `background.*` | Pro draws them from `background.*`; the Slicer draws them only as entries of a basemap list |

## How to recommend

When the ask needs something the visual in front of you cannot do, say so in one line, name the other visual, say what
changes, and do not silently approximate it.

> "Pro's lasso selects the points you have plotted, and those selections cross-filter the page. What it cannot do is
> filter by what falls inside a boundary you have not plotted as data - that is Icon Map Slicer. Two options: rebuild
> this page on the Slicer, or keep Pro and plot the boundaries as a selectable WKT layer."

> "Splitting clusters into pies by fault type needs Icon Map Pro's Cluster Group field. The Slicer can cluster but
> only shows totals; if this page also has to filter by a drawn radius, those two wants are in different visuals and
> we should split the pages."

Both visuals can live in one report on different pages, registered the same way in `report.json`
`publicCustomVisuals`. Two maps on one page is usually a mistake: only one can be the page's spatial filter.

**A page ports cleanly** when it uses only shared features. Change `visualType`, re-run the pre-flight validator
against the other skill's catalog, then check: the engine stamp (Pro needs `map.engine: 'maplibre'` +
`map.engineFirstSeenEmpty: true`, the Slicer only the marker), any enum whose list is narrower in the target, any
basemap the target draws differently (the table above), and `slicerOutput` (Slicer only).

## Neither visual does these

No reader drawing or editing of features, no write-back, no server-side rendering of a map image, and no routing
beyond the Slicer's in-browser isochrone. No time slider, 3D Tiles or live GFS weather (those are Icon Map for
Fabric); 3D and BIM models are in both visuals since 1.1.0.12. Row cap is 30,000 by default, raised in 30,000 steps to 480,000 in both, and a Power BI data view is capped
at 100 MB regardless. For authoring and publishing maps at Fabric scale, that is Icon Map for Fabric - a different
product with its own MCP authoring server.
