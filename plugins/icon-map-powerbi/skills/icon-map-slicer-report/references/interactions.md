<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Interactions and the model - making visuals filter each other on purpose

> Read before building any page with more than the map on it. A report where the slicer does nothing to the map, or
> where a map selection leaves a chart untouched, is almost always an interaction or relationship problem, not a map
> problem. Plan both per page: which visual drives which, and through which relationship path.

## How Power BI interactions work

When a reader clicks or selects in one visual (the **source**), every other visual on the page (the **target**) reacts
in one of three ways. PBIR stores the choice per source/target pair in the page's `page.json` `visualInteractions`:

| Spec `type` | PBIR `type` | What the target does |
|---|---|---|
| `filter` | `DataFilter` | redraws with only the selected rows |
| `highlight` | `HighlightFilter` | keeps every row, emphasises the selected ones, dims the rest |
| `none` | `NoFilter` | ignores the selection |

Defaults when no pair is written:

- A visual that supports highlighting (most native charts) is **highlighted** by charts, tables and maps.
- Native slicers always filter.
- **Icon Map Slicer does not support highlighting**, so other visuals always **filter** it, and its own selections
  (click, lasso, circle, polygon, isochrone, the map view) reach the page as a filter through the Filter API, as a
  slicer's would. Cross-highlighting is Icon Map Pro (`choosing-the-visual.md`).

So the map needs no interaction entries to be filtered. Write pairs only to switch an interaction off, or to make a
native chart filter rather than highlight another native chart.

## Spec keys

```jsonc
{ "name": "Routes",
  "mapInteraction": "default",           // "default" / "filter" write nothing for an Icon Map Slicer map;
                                         // "highlight" is an error (the Slicer cannot be highlighted)
  "interactions": [                      // explicit pairs
    { "from": "s_month", "to": "l_month", "type": "none" },     // the trend keeps every month
    { "from": "map", "to": "t_summary", "type": "none" }        // the summary table ignores the map's selection
  ],
  "visuals": [ ... ] }                   // "from"/"to" are visual `name`s on this page
```

Rules the scaffold enforces:

- An explicit `"highlight"` into the map is an error; a native **slicer** as the source always filters.
- A **card** can be a target but not a source. **Static visuals** (textbox, shape, button) can be neither; naming one
  is an error.

Relationships live at report level:

```jsonc
"relationships": [
  { "from": "faults.station_id", "to": "stations.station_id" },                          // many-to-one, single direction
  { "from": "fleet.route", "to": "routes.route", "crossFilter": "both" },                  // filters flow both ways
  { "from": "turn.slot", "to": "slots.slot", "cardinality": "manyToOne", "active": false } // used via USERELATIONSHIP
]
```

`from` is the many side; filters flow from `to` to `from` (and back when `crossFilter` is `both`).
`crossFilter` is `single` (default) or `both`. `cardinality` is `manyToOne` (default), `oneToOne` or `manyToMany`;
`active: false` writes an inactive relationship. A spec with no relationships removes a stale `relationships.tmdl`.

## The reachability check

A slicer or a chart can only affect the map, and the map can only affect a chart, if a filter on the source's table
can reach the target's table. After generating, `new-report.mjs` (`scripts/model-graph.mjs`) walks the relationships
(direction-aware, inactive ones ignored; one-to-one and many-to-many relationships carry a filter both ways) for every
pair with a map at either end, plus every pair written explicitly, and prints a warning to stderr per pair that cannot
reach its target. `node new-report.mjs <spec> --strict` exits 1 on any warning. Power BI's own default pairs between
native visuals (a chart and a slicer) are not checked.

| Warning | Fix |
|---|---|
| slicer on a dimension, map on a fact, relationship missing | add `{ from: "fact.key", to: "dim.key" }` |
| the map's selection should filter a chart on another table | the map filters its own table; relate that table (or its dimension) to the chart's table |
| slicer on the fact, map on the dimension | filters flow one to many only. Slice the dimension instead, or `crossFilter: "both"` if the dimension must shrink to matching rows (see below) |
| map on a union `view` table, slicer on a source table | the view is a calculated table with no relationship of its own. Put the slicer on a column of the view, or relate the view to a shared dimension |
| two facts that should filter each other | relate both to a shared dimension (station, route, date) and slice the dimension; never relate fact to fact |
| the pair should not interact | write `"type": "none"` for it; the check skips `none` pairs |

`slicerOutput` (filter by the map view) filters on the Latitude and Longitude columns, so the targets must reach the
map table's coordinate columns too. It needs `lat` and `lon` bound to columns, not measures; the build refuses it
otherwise.

## Designing the model for maps

- **Shared dimensions, not fact-to-fact.** Stations, routes, areas and dates each get one dimension table that every
  fact relates to (many-to-one). Slicers sit on the dimensions. This is what makes one slicer drive the map, the chart
  and the table together, and what lets a map selection reach the chart.
- **`crossFilter: "both"` sparingly.** It lets a selection on the fact shrink the dimension. Two both-direction paths
  between the same tables make the model ambiguous, and Desktop then silently deactivates one. Prefer a measure that
  tests the fact (`CALCULATE ( COUNTROWS ( fact ) ) > 0`) and binds transparency or visibility.
- **Inactive relationships** for a second date or a second key, used inside measures with `USERELATIONSHIP`.
- **Disconnected tables** for map-only geometry (a floor plan, a reference grid): the map table has no relationship,
  and measures read the slicer selection with `SELECTEDVALUE` or `TREATAS`. Mark such a table `"disconnected": true` in the report
  spec: the reachability check then leaves its pairs alone. Keep the interaction as **filter** - `none` would stop the
  slicer reaching the measures that read it.
- **Union `view` tables** (`star-schema-views.md`) feed a multi-layer map one table; give them the key columns of the
  dimensions you slice on so the slicer can sit on the view itself.

## Selection out of the map

- Clicking a point, shape or cluster selects its rows by the **`category`** role. Duplicate `category` values across
  layers of a union table select each other; prefix the id per layer.
- Large selections go through the Filter API, capped by `controls.maxSelections` (default 5,000, up to 100,000).
- `allowSelection: "no"` on **summary and reference markers** (a station donut, a badge, an "on to destination"
  line) keeps a click on them from replacing the reader's selection. Leave it on for the rows the page is about.
- `controls.backgroundClickClearsSelection` (default on) and `controls.clearSelectionsButton` give readers a way back.

## Recipes from production reports

**A badge that gives its route's figures to the cards.** The numbers live on the route rows; the badge rows carry
none. Measures scoped to the routes in view, not the rows, make a badge click behave like a route click:

```
CAA on-time % (by route) =
CALCULATE ( [CAA on-time %], REMOVEFILTERS ( 'view Routes'[row_id], 'view Routes'[layer] ), VALUES ( 'view Routes'[route] ) )
```

**Focus by measure instead of selection.** Leave a 3D map unselectable and let a table pick a flight out. A measure
tests whether the table filters the flight and fades everything else:

```
Focus =
IF ( ISFILTERED ( turn[flight] ),
    IF ( SELECTEDVALUE ( model[visit] ) IN VALUES ( turn[visit] ), 1, 0 ) )   -- blank = nothing picked

Transparency =
VAR base = SELECTEDVALUE ( model[transparency] )
RETURN IF ( [Focus] = 0, 85, base )
```

Bind `Transparency` to the layer's transparency property (`bindings` with a `measure`) and blank the card label
measures when `[Focus] = 0`.

**A trend that ignores its own slicer.** Write `{ "from": "s_month", "to": "l_month", "type": "none" }` and the line
chart keeps every month while the rest of the page follows the month slicer.

**Read a related value once, outside `FILTER ( ALL ( ... ) )`.** Inside the filter's row context a measure such as
`[Selected slot]` context-transitions through the relationship and returns each row's own slot, so every row matches:

```
Turn status =
VAR s = [Selected slot]                                   -- read once, here
VAR v = SELECTEDVALUE ( model[visit] )
RETURN CALCULATE ( MAX ( turn[status] ), FILTER ( ALL ( turn ), turn[visit] = v && turn[slot] = s ) )
```

## Checking it

The reachability check is static. Interactions are only visible by clicking: open the report in Desktop, click a
slicer value, a bar and a table row, and watch the map; then select on the map and watch the others. `verification.md`
gate 4 covers opening the report.
