<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Synced catalog maps — a main map drives several catalog maps (field-of-view)

**Goal:** a dashboard with one main map plus a column of smaller maps. Each small map shows a different **catalog
layer** (e.g. health, employment, deprivation). As the user pans and zooms the main map, the small maps **follow** to
the same area, so they always show the demographics for whatever the main map is looking at.

> **The main map must be Icon Map Slicer.** Broadcasting the viewport as a filter (`controls.sliceLatitude` /
> `sliceLongitude`) is a Slicer feature; Icon Map Pro has no geometry filter output. The followers can be Icon Map
> Pro or Slicer. Build the leader with the `icon-map-slicer-report` skill (see `choosing-the-visual.md`).

## Why catalog layers can't sync on their own

A catalog layer is **static**: vector tiles, not Power BI data. It has no rows to filter and nothing to drive
auto-zoom, so it ignores cross-filtering and won't follow anything. The trick is to give each follower a tiny bit of
**real Power BI data** that *is* filterable and zoomable, hide it, and let the catalog layer ride along on top.

## The pattern

**Each follower map** carries an **invisible H3 layer** as the data carrier, plus the catalog layer:

- Bind `category` = your **H3 cell-ID column** and `H3Weight` = a count column. *No `Latitude`/`Longitude` needed*:
  `h3Source: 'indexes'` builds the hexagon straight from the cell ID.
- `h3Configuration`: `includeH3Layer: true`, `h3Source: 'indexes'`, `allowSelection: 'no'`,
  `outlineTransparency: 100`, `fillTransparency: 100` (the hexes exist but are invisible).
- No circles (`build-visual.mjs` turns the circle layer off when the spec names other layers).
- `zoom`: `autoZoom: true`, `onlyZoomInitial: false`. This re-frames to the *currently visible* cells every time the
  filter changes, not just on load.
- The catalog layer from `node scripts/catalog-layer.mjs config <catalogItemId>`. Leave its wrapper
  `includeInZoom` at the default `'no'` so the layer doesn't take part in the zoom; the H3 cells frame it.

Follower spec for `build-visual.mjs` (paste the script's `powerbiConfig` into `catalogLayers`):

```json
{
  "name": "follower_health", "table": "Crimes", "id": "h3_r9", "weight": "crime_count",
  "layers": { "h3": { "h3Source": "indexes", "allowSelection": "no", "outlineTransparency": 100, "fillTransparency": 100 } },
  "objects": { "zoom": { "autoZoom": true, "onlyZoomInitial": false } },
  "catalogLayers": [ { "...": "powerbiConfig from catalog-layer.mjs config", "zIndex": 1 } ]
}
```

**The main map (leader)** broadcasts its viewport as a filter on the lat/long columns the followers' cells come from,
here the **H3 cell centroids**. In a Slicer spec that is `lat` / `lon` set to those centroid columns plus
`"slicerOutput": true`. The build adds the wildcard `controls` entry binding `sliceLatitude` / `sliceLongitude` to
them:

```json
{ "name": "leader", "table": "Crimes", "id": "h3_r9", "lat": "centroid_lat", "lon": "centroid_lon",
  "weight": "crime_count", "layers": { "h3": { "h3Source": "indexes" } }, "slicerOutput": true }
```

## How the "follow" works (the data path)

1. The user pans or zooms the **leader**. Its `sliceLatitude/sliceLongitude` push a bounds filter
   (`lat BETWEEN … AND long BETWEEN …`) onto the centroid columns in the shared fact table.
2. Each **follower** groups its invisible H3 cells off that same table, so the filter narrows the set of cells to
   those in view.
3. `zoom.autoZoom` re-frames each follower to the remaining cells' extent.
4. The static catalog layer simply renders over that new view, so it "follows".

All maps must read from the **same fact table** (the one whose centroid columns the leader filters). In the crime
demo every map binds the `Crimes` H3 fact (`h3_r9` + `centroid_lat/lon`).

## Gotchas

- **Followers need data, not just a catalog layer.** A catalog-only map (no `category`/`H3Weight`) renders the tiles
  but won't filter or auto-zoom; it just sits at its opening extent. The invisible H3 layer is what makes it
  interactive.
- **Keep the catalog layer out of the zoom.** `includeInZoom` is `'no'` by default. Set it to `'yes'` (or
  conditionally format it) only for features you *want* framed, or the follower frames the layer's matched features
  instead of the leader's view.
- **Bind the leader's `sliceLat/Long` to the columns the followers actually group on.** If the followers' cells derive
  from `centroid_lat/lon`, the leader must filter `centroid_lat/lon`, not some other lat/long, or the filter won't
  reach them.
- This is **field-of-view filtering**, not Power BI `syncGroup`. `syncGroup` shares pan and zoom between maps
  directly but does nothing for static catalog tiles; FoV + auto-zoom is what moves them. (To sync two *data* maps'
  viewports without filtering, `syncGroup` is still the tool; see `synced-maps.md`.)
- Keep it to **2–3 followers**. Each re-queries on every viewport change, so more maps means more lag.
