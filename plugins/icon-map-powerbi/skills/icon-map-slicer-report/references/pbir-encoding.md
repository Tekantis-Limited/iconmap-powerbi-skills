<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# PBIR value encoding for the Icon Map Slicer

> Read before hand-editing any `visual.objects.<object>[].properties.<property>`. Getting this wrong is the single
> most common "visual loads but the property is ignored" failure. `node scripts/catalog.mjs encode <object> <prop>
> <value>` prints the exact literal for any property.

## The wrapper

```json
"propertyName": { "expr": { "Literal": { "Value": "<encoded>" } } }
```

`Value` is always a **string** whose contents encode the type:

| Property type (catalog) | `Value` | Example |
|---|---|---|
| bool | `"true"` / `"false"` | `"Value": "true"` |
| numeric / integer | `"<n>L"` integer, `"<n>D"` decimal | `"4L"`, `"0.5D"` |
| text, enum | single-quoted inside the string | `"Value": "'iconMap'"` |
| fill (colour) | wrapped: `{ "solid": { "color": { "expr": { "Literal": { "Value": "'#0266A0'" } } } } }` | |

Silent failures: JSON booleans (`true`), numbers without `L`/`D` (parsed as text), unquoted text (treated as a
column reference), colours without the `solid.color` wrapper, enum values in the wrong case (`'Yes'` ≠ `'yes'`).

Theme colour instead of a hex: `{ "solid": { "color": { "expr": { "ThemeDataColor": { "ColorId": 0, "Percent": 0 } } } } }`
(`ColorId` 0–7 = theme dataColors, `Percent` −50…50 shade).

## Objects are arrays of blocks

`visual.objects.<object>` is an **array**. The first block carries static literals; further blocks carry
data-driven bindings with a selector. The visual merges them.

```json
"circlesFormatting": [
  { "properties": { "outlineWidth": { "expr": { "Literal": { "Value": "1L" } } } } },
  { "properties": { "fillColor": { "solid": { "color": { "expr": { "Aggregation": { "Expression": { "Column": { "Expression": { "SourceRef": { "Entity": "t" } }, "Property": "color" } }, "Function": 3 } } } } } },
    "selector": { "data": [ { "dataViewWildcard": { "matchingOption": 0 } } ] } }
]
```

## Field-value colour (per-row hex column) — the workhorse

A column holding `#rrggbb` per row, bound as `Min(column)` (Function 3) in a wildcard block, colours each feature.
This is what `build-visual.mjs` emits for `"color": {"column": ...}`; it works for circles (`circlesFormatting.fillColor`),
WKT (`wktFormatting.fillColor`), lines (`linesConfiguration.color`), columns (`columnConfiguration.color`), H3
(`h3Configuration.fillColor`). A DAX measure returning a hex string binds the same way with a `Measure` expression.

## Gradient (FillRule)

```json
"fillColor": { "solid": { "color": { "expr": { "FillRule": {
  "Input": { "Aggregation": { "Expression": { "Column": { "Expression": { "SourceRef": { "Entity": "t" } }, "Property": "pct" } }, "Function": 4 } },
  "FillRule": { "linearGradient3": {
    "min": { "color": { "Literal": { "Value": "'#fde0dd'" } } },
    "mid": { "color": { "Literal": { "Value": "'#f57c00'" } } },
    "max": { "color": { "Literal": { "Value": "'#7f0000'" } } },
    "nullColoringStrategy": { "strategy": { "Literal": { "Value": "'asZero'" } } } } } } } } } }
```
Omit `mid` and use `linearGradient2` for two stops. Rule-based (`"rule"` with `Rules[]`) works the same way. Always
inside a wildcard block.

`Function` codes: `0` Sum, `1` Avg, `2` Count, `3` Min, `4` Max, `5` CountNonNull, `6` Median, `7` StDev, `8` Var.

## Wildcard selectors

`{ "selector": { "data": [ { "dataViewWildcard": { "matchingOption": 0 } } ] } }` — `0` all data rows (the usual),
`1` category instances, `2` series. A data-driven expression placed in a block **without** a selector becomes a single
static value. Wildcard and `metadata` selectors are mutually exclusive in one block.

## Properties that take a field, not a literal

`controls.sliceLatitude` / `sliceLongitude` (spatial slicer output), `labels.labelText`, `background.vectorTilesURL`
/ `overlays.rasterURL` (layer pickers via `Min(Table[URL])`), `overlays.geoJSONFileVisible` (a measure returning
`'yes'`/`'no'`). All go in a wildcard block as `Aggregation` or `Measure` expressions. For enum-typed properties the
measure must return the exact enum text; for bool properties `"true"`/`"false"`.

## Layer switches are explicit

Binding Latitude/Longitude does not enable a layer. Set `circlesConfiguration.includeCircleLayer`,
`wktConfiguration.includeWktLayer`, `linesConfiguration.includeLinesLayer`, … to `"true"`, and set the ones you
do **not** want to `"false"` (circles default to on). `geoJsonConfiguration` needs both `includeGeoJsonLayer`
(UI) and `includeGeoJsonLayerMulti` (runtime).

## Validation

`node scripts/validate-visual.cjs <visual.json>` checks all of the above against the generated rules. Microsoft's
`powerbi-report-author validate` checks structure and the core-visual properties but does not know this visual's
objects, so both are needed.
