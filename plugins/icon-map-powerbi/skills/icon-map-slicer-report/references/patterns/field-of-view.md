<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Pattern 4: Field-of-view (viewport) filtering

## What it does

The user pans or zooms the main map. Every chart in the side panel updates to summarise only the data points currently within the visible map area. Zoom in to London → bar charts show only London accidents. Pan to Manchester → charts update.

This is the "what's on my screen" filter that makes a map dashboard genuinely interactive instead of static.

## The mechanism

IconMapPro exposes two special properties under `controls`:

- `sliceLongitude` — bound to a longitude column (typically via `Sum`).
- `sliceLatitude` — bound to a latitude column.

When both are bound, IconMapPro takes over as a "filter source" for those two columns: whenever the map's viewport changes, it pushes a bounds filter (`lat BETWEEN minLat AND maxLat AND long BETWEEN minLong AND maxLong`) into the model on those columns.

Any other visual that aggregates off the **same table as the bound lat/long columns** picks up the filter automatically.

## Choosing the bound table

This is the most important decision in this pattern. The bound table is the one whose lat/long will receive the viewport filter — so it should be:

1. **Granular enough** that the bounds filter is meaningful. Binding to a `Regions` table with 10 rows would just include/exclude whole regions — too coarse.
2. **Joined to your fact table(s) by something other than lat/long.** Typically a postcode lookup, a grid-cell table, an LSOA/output-area table, etc. The fact table joins to it on the area key. Bounds filter on the lookup → propagates to facts via the relationship.
3. **A reasonable size.** Tens of thousands of rows is fine. Millions might slow down the bounds re-query.

A health services report uses `NSPL21_NOV_2024_UK` (UK postcode lookup) — every CQC Provider record joins to it via postcode, every Population record via LSOA. As the map viewport moves, NSPL21 narrows to postcodes in view, and everything cascades.

## The binding

Inside the main IconMapPro visual's `objects.controls` array:

```json
{
  "properties": {
    "sliceLongitude": {
      "expr": {
        "Aggregation": {
          "Expression": {
            "Column": {
              "Expression": { "SourceRef": { "Entity": "NSPL21_NOV_2024_UK" } },
              "Property": "long"
            }
          },
          "Function": 0
        }
      }
    },
    "sliceLatitude": {
      "expr": {
        "Aggregation": {
          "Expression": {
            "Column": {
              "Expression": { "SourceRef": { "Entity": "NSPL21_NOV_2024_UK" } },
              "Property": "lat"
            }
          },
          "Function": 0
        }
      }
    }
  },
  "selector": { "data": [ { "dataViewWildcard": { "matchingOption": 0 } } ] }
}
```

`Function: 0` is `Sum` — but the actual value doesn't matter, the binding just declares to IconMapPro which columns to attach the viewport filter to.

A copy-ready snippet is at `assets/templates/iconmap-slice-coords.json`.

## Step-by-step: adding FoV to an existing map report

1. **Identify or add the lookup table.** It must have lat and long columns at meaningful granularity, and join to your fact table.
2. **Confirm the relationship is set up correctly.** Cross-filter direction should propagate from the lookup to the fact (Single, from lookup to fact, is correct; bidirectional is fine too).
3. **Add the controls block.** Edit the main IconMapPro's `visual.json`, add the entry to `objects.controls` array.
4. **Test.** Open in Desktop, pan/zoom, watch a side chart. If charts don't update:
   - Are they aggregating off a measure that goes through the lookup table? They have to.
   - Is the visual's own filter overriding the FoV bounds? Remove any per-visual filters that would conflict.
   - Did you bind both lat AND long? You need both — one alone does nothing.

## Combining with layer slicers

FoV and layer slicers don't conflict — they're independent. The FoV filter only affects fact tables joined through the lookup; layer slicers only affect map properties. Build both.

## Anti-patterns

- **Binding sliceLat/sliceLong to the fact table's lat/long directly.** Works but slow, and a fact-table-row-level filter creates query plan churn. Use a lookup.
- **Expecting it to "filter the map".** It doesn't filter the visible markers — it filters everything *else*. The map shows everything; the side panel filters to what's visible. (If you want the map to also constrain to the bounds, that happens automatically because IconMapPro is the source of the filter.)
- **Forgetting that the filter persists across navigation.** When the user clicks through to a drillthrough page, the FoV-derived filter goes with them as a filter context. Sometimes you want this (zoomed to East Midlands → drillthrough page also limited). Sometimes you don't (drillthrough should show the whole record regardless). If you don't, set the drillthrough page's filters to override.
