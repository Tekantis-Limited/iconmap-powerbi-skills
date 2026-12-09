<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Data roles, aggregations and the spatial slicer output

> Read when binding fields by hand or when pre-flight reports a role error. `node scripts/catalog.mjs roles` prints
> the live list from the visual's capabilities.

## The twelve roles (Icon Map Slicer 1.1.0.12)

| Role | Kind | Max | Aggregation to use | Used by |
|---|---|---|---|---|
| `category` | Grouping | many (drill levels) | none (Column) | every layer — the unique row id; drives cross-filtering |
| `Latitude`, `Longitude` | Measure | 1 | Avg (1) | circles, images, 3D models, lines origin, columns, H3 coordinates, heatmap; leave blank on BIM rows |
| `DestinationLatitude`, `DestinationLongitude` | Measure | 1 | Avg (1) | lines / flow |
| `Size` | Measure | 1 | Sum (0) | circles (**required**), line weight, 3D model size (optional) |
| `ColumnHeight` | Measure | 1 | Sum (0) | 3D columns; a row with Size **and** Column Height draws a circle, not a column |
| `H3Weight` | Measure | 1 | Sum (0) | cells: H3 / S2 / A5 / Geohash / custom shapes ("Cell Weight" in the field well) |
| `HeatmapWeight` | Measure | 1 | Sum (0) | heatmap (role added Mar 2026) |
| `imageWKT` | Measure | many | Min (3) | WKT / inline GeoJSON geometry, image URL or data URI |
| `featureRef` | Measure | many | Min (3) | join key for GeoJSON files, vector tiles, ArcGIS feature layers, catalog layers; BIM model part names, one field per level, outermost first |
| `tooltip` | Measure | many | Min for text, Sum/Max for numbers | extra tooltip rows, each with a `displayName` |

Measure-kind roles **must** carry an aggregated projection. A bare `Column` on a Measure role poisons the dataview
and every layer reports "not populated". Text columns aggregate with Min (3) or CountNonNull (5).

"Max" is the `conditions` limit in `capabilities.json`; "many" means the visual sets none, but bind one field per
geometry role anyway (the layers read the first). Latent defects in the visual's own capabilities (do not copy):
`values.select` binds a `FeatureWeight` role that is not declared; `tooltips.roles` says `tooltips` while the role
is `tooltip`. There is no `ClusterGroup` role, so cluster pies cannot split by category (Icon Map Pro can).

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

## The spatial slicer output — two `controls` entries

The map filters other visuals by broadcasting the lat/long of what the user lassoed or clicked. That binding is not a
role; it is a wildcard property block:

```json
"controls": [
  { "properties": { "lasso": { "expr": { "Literal": { "Value": "true" } } } } },
  { "properties": {
      "sliceLongitude": { "expr": { "Aggregation": { "Expression": { "Column": { "Expression": { "SourceRef": { "Entity": "t" } }, "Property": "lon" } }, "Function": 0 } } },
      "sliceLatitude":  { "expr": { "Aggregation": { "Expression": { "Column": { "Expression": { "SourceRef": { "Entity": "t" } }, "Property": "lat" } }, "Function": 0 } } } },
    "selector": { "data": [ { "dataViewWildcard": { "matchingOption": 0 } } ] } }
]
```

Both entries are required; without the wildcard entry the map renders but nothing else filters. Sum (as above) or
Avg both work. Bind the **same columns** the other visuals filter on, and set `drillFilterOtherVisuals: true` on the container (the builder does).
`build-visual.mjs` writes this when `"slicerOutput": true`.

## Row cap

`dataViewMappings` windows the category at 30,000 rows. Set `map.dataMaxRows` (numeric, e.g. `"60000L"`) above the
table size; the builder always writes it (default 30,000 unless `rowCap` or `objects.map.dataMaxRows` is given).
