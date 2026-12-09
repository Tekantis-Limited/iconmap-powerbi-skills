<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Data roles and aggregations

> Read when binding fields by hand or when pre-flight reports a role error. `node scripts/catalog.mjs roles` prints
> the live list from the visual's capabilities.

## The fifteen roles (Icon Map Pro 1.1.0.12)

| Role | Kind | Max | Aggregation to use | Used by |
|---|---|---|---|---|
| `category` | Grouping | many (drill levels) | none (Column) | every layer — the unique row id; drives cross-filtering |
| `Latitude`, `Longitude` | Measure | 1 | Avg (1) | circles, images, 3D models, lines origin, columns, H3 coordinates, heatmap; leave blank on BIM rows |
| `DestinationLatitude`, `DestinationLongitude` | Measure | 1 | Avg (1) | lines / flow |
| `Size` | Measure | 1 | Sum (0) | circles (**required**), line weight, 3D model size (optional) |
| `ClusterGroup` | Measure | 2 | Min (3) | splits pie and bar clusters by category (Pro only) |
| `ColumnHeight` | Measure | 1 | Sum (0) | 3D columns (Modern engine); a row with Size **and** Column Height draws nothing |
| `H3Weight` | Measure | 1 | Sum (0) | cells: H3 / S2 / A5 / Geohash / custom shapes ("Cell Weight" in the field well) |
| `HeatmapWeight` | Measure | 1 | Sum (0) | heatmap (role added Mar 2026) |
| `imageWKT` | Measure | many | Min (3) | WKT / inline GeoJSON geometry, image URL or data URI |
| `featureRef` | Measure | many | Min (3) | join key for GeoJSON files, vector tiles, ArcGIS feature layers, catalog layers; BIM model part names, one field per level, outermost first |
| `FeatureWeight` | Measure | 1 | Sum (0) | weights features joined through `featureRef` (Pro only) |
| `Time` | Measure | many | Max (4) | "Daylight Date & Time": the moment the daylight terminator shows (Pro only) |
| `tooltip` | Measure | many | Min for text, Sum/Max for numbers | extra tooltip rows, each with a `displayName` |

Measure-kind roles **must** carry an aggregated projection. A bare `Column` on a Measure role poisons the dataview
and every layer reports "not populated". Text columns aggregate with Min (3) or CountNonNull (5).

"Max" is the `conditions` limit in `capabilities.json`; "many" means the visual sets none, but bind one field per
geometry role anyway (the layers read the first). Latent defect in the visual's own capabilities (do not copy):
`tooltips.roles` says `tooltips` while the role is `tooltip`.

## PBIR aggregation `Function` codes

`0` Sum · `1` Avg · `2` Count · `3` Min · `4` Max · `5` CountNonNull · `6` Median · `7` StDev · `8` Var
(from Microsoft's PBIR expressions reference; older notes that said 2 = Max were wrong).

## Projection shapes

Column (category):
```json
{ "field": { "Column": { "Expression": { "SourceRef": { "Entity": "t" } }, "Property": "id" } }, "queryRef": "t.id", "nativeQueryRef": "id", "active": true }
```
Aggregated column (every Measure role):
```json
{ "field": { "Aggregation": { "Expression": { "Column": { "Expression": { "SourceRef": { "Entity": "t" } }, "Property": "lat" } }, "Function": 1 } }, "queryRef": "Avg(t.lat)", "nativeQueryRef": "Average of lat" }
```
Model measure (tooltip or Size):
```json
{ "field": { "Measure": { "Expression": { "SourceRef": { "Entity": "t" } }, "Property": "Faults" } }, "queryRef": "t.Faults", "nativeQueryRef": "Faults", "displayName": "Faults" }
```
Sort: `sortDefinition.sort[0].field` = the Longitude aggregation, `Descending`, `isDefaultSort: true` (stable render
order; the visual expects a sort).

## Cross-filtering

Pro cross-filters (or cross-highlights) other visuals by **selection**: clicking a point, shape or cluster emits
that row's selection id, and `drillFilterOtherVisuals: true` (the default the build writes) passes it on. With
`interactivity.filterMode` on, the selection is applied as a basic In filter on the ID column instead.
`controls.clearSelectionsButton` adds a Clear Selections button (both engines). `controls.lasso` extends the same
mechanism to a dragged outline: everything plotted inside it is selected. There is no geometry-based filter
*output* — emitting the drawn shape as a lat/long filter, or selecting against a reference polygon the report did
not plot, is an Icon Map Slicer feature. See `choosing-the-visual.md`.

## Row cap

`dataViewMappings` windows the category at 30,000 rows. Set `map.dataMaxRows` (numeric, e.g. `"60000L"`) above the
table size; the builder always writes it (default 30,000 unless `rowCap` or `objects.map.dataMaxRows` is given).
