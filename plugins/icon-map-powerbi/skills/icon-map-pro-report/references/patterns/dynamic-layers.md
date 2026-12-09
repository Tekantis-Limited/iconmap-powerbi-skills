<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Pattern 2: Dynamic layer slicers

## The core trick

Power BI doesn't let you directly bind a visual property (like `vectorTilesURL`) to a single text value from a slicer. But it *does* let you bind a property to an **aggregation expression**. So we exploit this: make a one-row-per-choice table, set the slicer to single-select, and bind the property to `Min(Table[URL])`. When the user picks a row, the slicer narrows the table to that row, and `Min` returns the chosen value.

This pattern applies uniformly across the layer categories. The differences are only the table shape and the property name.

## Four layer types

### 2a. Background basemap (vector tiles)

Single-select dropdown of named tile styles ("Light Grey", "OSM", "Dark"…).

**Table** (inline TMDL — template at `assets/templates/tmdl/BackgroundStyle.tmdl`):

| Name        | URL                                                            | order |
|-------------|----------------------------------------------------------------|-------|
| Light Grey  | https://styles.iconmappro.com/styles/light-grey.json           | 1     |
| OSM         | https://styles.iconmappro.com/styles/osm.json                  | 2     |
| Dark        | https://styles.iconmappro.com/styles/dark.json                 | 3     |

`Name` is sorted by `order` so the slicer order is deterministic.

**Slicer**: Single-select dropdown over `Background Style[Name]`. Set `selection.strictSingleSelect: true`. Default selection via the filter block on the slicer pointing at one row (e.g. `'Light Grey'`).

**Map binding** (inside the IconMapPro `objects.background` array):

```json
{
  "properties": {
    "vectorTilesURL": {
      "expr": {
        "Aggregation": {
          "Expression": {
            "Column": {
              "Expression": { "SourceRef": { "Entity": "Background Style" } },
              "Property": "URL"
            }
          },
          "Function": 3
        }
      }
    }
  },
  "selector": { "data": [ { "dataViewWildcard": { "matchingOption": 0 } } ] }
}
```

`"Function": 3` is `Min`. The `selector` block makes this property a "data-bound" override.

### 2b. Raster overlay (traffic, weather, seamark…)

Same pattern, different property. Single-select with a `'None'` row so the user can turn it off.

**Table** template: `assets/templates/tmdl/RealtimeTraffic.tmdl`.

**Map binding**: `rasterURL` instead of `vectorTilesURL`. Include `rasterMaxZoom` if your overlay has a max zoom (e.g. OpenSeaMap = 24).

When the user selects the `None` row (URL = empty string), IconMapPro renders no raster overlay.

### 2c. Vector overlay (custom map style for specific features)

Same pattern as background, different property: `vectorURL`. Often used in combination with `geoJSONFilterField` + `geoJSONFilterValue` to filter which features show. Template: `assets/templates/tmdl/Selector_Generic.tmdl` (for the on/off variant) or use a Named Styles table.

### 2d. Multi-checkbox feature overlays

For "show me bus lanes AND LAD boundaries AND school zones" — multi-select. Different mechanism: the slicer multi-selects rows of an Overlays table, and DAX measures detect what's selected.

**Table** (template: `assets/templates/tmdl/Overlays.tmdl`):

| Label          | Display    | Order |
|----------------|------------|-------|
| Bus Lanes      | Bus Lanes  | 1     |
| LAD Boundaries | Boundaries | 2     |

**DAX measures** (one per feature):

```dax
Show Bus Lanes =
IF(
    CONTAINSSTRING(
        CONCATENATEX(VALUES(Overlays[Label]), Overlays[Label], ","),
        "Bus Lanes"
    ),
    "yes",
    "no"
)
```

**Map binding**: each feature's visibility property (`geoJSONFileVisible` or similar) is bound to its measure — when the measure returns "yes", IconMapPro shows that layer.

## Image-style List Slicer for layer toggles

For toggle-type selectors (e.g. "Hospital Drive Times" with On/Off and a thumbnail icon), use `listSlicer` (the standard visual) with the `img` column from the selector table rendered as a card image. See `assets/templates/slicer-imagelist.json`.

The selector table has shape: `setting | order | img`:

| setting | order | img                                    |
|---------|-------|----------------------------------------|
| Off     | 1     | data:image/svg+xml,...off-icon-svg... |
| On      | 2     | data:image/svg+xml,...on-icon-svg...  |

Bound to the map property the same way: `geoJSONFileVisible = Min(Selector_HospitalDriveTimes[setting])`.

## Step-by-step: adding a layer slicer

1. **Pick the layer type.** Background, Raster, Vector, or Feature toggle.
2. **Choose source data.** What URLs or feature sets are available? Build the row list.
3. **Add the TMDL table.** Use a template from `assets/templates/tmdl/`. Drop into `<Report>.SemanticModel/definition/tables/`. Refresh in Power BI Desktop. If using inline data (recommended for small tables), base64-encode the row data and paste into `Table.FromRows(Json.Document(Binary.Decompress(Binary.FromText("...", BinaryEncoding.Base64), Compression.Deflate)), ...)`. The templates show the exact M syntax; just substitute the base64 payload for your rows.
4. **Add the slicer visual.** Use `assets/templates/slicer-singleselect.json` or `slicer-imagelist.json`. Default-filter it to your starting choice so the map has a defined state on load.
5. **Add the map binding.** In the IconMapPro visual.json, locate the property block for the layer category. Add a second entry in that block's array with the `data` selector wildcard and the `Min(Table[URL])` expression. Use `assets/templates/iconmap-layer-binding.json` as a starting point.
6. **Test.** Switch slicer values and confirm the map updates. Add an `Order` sort column to the slicer if values need a deterministic order.

## Why the aggregation function matters

- `Function: 3` = `Min` — most common for single-select. Returns the only row's value when one is selected; for multi-select, returns alphabetic/numeric minimum.
- `Function: 1` = `Sum` — used for numeric properties (e.g. `defaultZoom`).
- `Function: 0` = `Count` — rarely used here.
- `Function: 5` = `CountDistinct`.

If the user wants `First` semantics instead of `Min` (e.g. URL strings where alphabetic min would pick the wrong one with multi-select), wrap with a measure: `Selected URL = SELECTEDVALUE(Table[URL], BLANK())` and bind to that measure instead. But with `strictSingleSelect`, `Min` is fine.

## Anti-patterns

- **Forgetting `strictSingleSelect`.** Without it, the user can deselect everything, and `Min` returns blank — your map vanishes. Either default to a row OR have an explicit "None" row.
- **Putting the layer table in the same query group as your facts.** Move them to a `Parameters` or `Slicers` query group to keep the model navigation pane clean.
- **One giant table with all URL types.** Don't do this — the `Min` trick relies on the slicer narrowing to one row, which only works if each layer category has its own table.
