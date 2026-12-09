<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Interactions and the model - making visuals filter each other on purpose

> Read before building any page with more than the map on it. A report where the slicer does nothing to the map, or
> where a table click leaves the map half-faded, is almost always an interaction or relationship problem, not a map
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

- A visual that supports highlighting is **highlighted** by charts, tables and maps. Icon Map Pro declares
  `supportsHighlight`, so **other visuals highlight Pro by default**.
- Native slicers always filter (a slicer has no highlight).
- A visual without highlight support (Icon Map Slicer, cards) is filtered.

## Why the skill filters into Pro maps by default

Highlighting dims some layer types and not others, so on a map that mixes them a filter reads more clearly:

- Pro does not dim **image markers** (the `images` layer and DAX SVG images) when highlighted, so they stay at full
  strength while the lines and shapes around them fade.
- **Card labels** follow the same highlight state, so unhighlighted rows keep full cards (in Desktop the
  measure-bound images and arcs are hidden, leaving title chips).
- Pro dims unselected **extrusions** 65% toward `#d0d0d0`, a fixed amount that washes out a dark 3D scene.

So `new-report.mjs` writes an explicit `DataFilter` from every other source visual on the page to each Pro map
(`"mapInteraction": "filter"`, the default). Choose `"highlight"` only for a map of plain circles, lines and shapes
where seeing the unselected rows matters, and check it in Desktop.

## Spec keys

```jsonc
{ "name": "Routes",
  "mapInteraction": "filter",            // "filter" (default) | "highlight" | "default" (write nothing for the map)
  "interactions": [                      // explicit pairs; they win over mapInteraction
    { "from": "s_month", "to": "l_month", "type": "none" },     // the trend keeps every month
    { "from": "t_routes", "to": "map", "type": "filter" }
  ],
  "visuals": [ ... ] }                   // "from"/"to" are visual `name`s on this page
```

Rules the scaffold enforces:

- A native **slicer** as the source always writes `filter` (slicers cannot highlight), even under
  `"mapInteraction": "highlight"`; an explicit `"highlight"` from a slicer is an error.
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
| slicer on the fact, map on the dimension | filters flow one to many only. Slice the dimension instead, or `crossFilter: "both"` if the dimension must shrink to matching rows (see below) |
| map on a union `view` table, slicer on a source table | the view is a calculated table with no relationship of its own. Put the slicer on a column of the view, or relate the view to a shared dimension |
| two facts that should filter each other | relate both to a shared dimension (station, route, date) and slice the dimension; never relate fact to fact |
| the pair should not interact | write `"type": "none"` for it; the check skips `none` pairs |

## Designing the model for maps

- **Shared dimensions, not fact-to-fact.** Stations, routes, areas and dates each get one dimension table that every
  fact relates to (many-to-one). Slicers sit on the dimensions. This is what makes one slicer drive the map, the chart
  and the table together.
- **`crossFilter: "both"` sparingly.** It lets a selection on the fact shrink the dimension (useful when a map of
  stations should show only stations with matching flights). Two both-direction paths between the same tables make
  the model ambiguous, and Desktop then silently deactivates one. Prefer a measure that tests the fact
  (`CALCULATE ( COUNTROWS ( fact ) ) > 0`) and binds transparency or visibility.
- **Inactive relationships** for a second date or a second key, used inside measures with `USERELATIONSHIP`.
- **Disconnected tables** for map-only geometry (a terminal floor plan, a reference grid): the map table has no
  relationship, and measures read the slicer selection with `SELECTEDVALUE` or `TREATAS`. Mark such a table `"disconnected": true` in the report
  spec: the reachability check then leaves its pairs alone. Keep the interaction as **filter** - `none` would stop the
  slicer reaching the measures that read it.
- **Union `view` tables** (`star-schema-views.md`) feed a multi-layer map one table; give them the key columns of the
  dimensions you slice on so the slicer can sit on the view itself.

## Selection out of the map

- Clicking a point, shape or cluster selects its rows by the **`category`** role; the selection filters (or
  highlights) the other visuals through the same relationships. Duplicate `category` values across layers of a union
  table select each other; prefix the id per layer.
- `allowSelection: "no"` on **summary and reference markers** (a station donut, a badge, an "on to destination"
  line) keeps a click on them from replacing the reader's selection. Leave it on for the rows the page is about.
- **Flow Arcs (`linesBehavior: "arc"`) select and show tooltips on the Modern engine** like other lines. On the
  Legacy engine use `shortest` or `straight` lines when the line itself must select, or put a selectable badge at
  the destination.
- Lasso selection (`controls.lasso`) selects the plotted points. Selecting by a boundary you did not plot is Icon Map
  Slicer (`choosing-the-visual.md`).

## Recipes from production reports

**A badge that gives its route's figures to the cards.** The numbers live on the route rows; the badge rows carry
none. Measures scoped to the routes in view, not the rows, make a badge click behave like a route click:

```
CAA on-time % (by route) =
CALCULATE ( [CAA on-time %], REMOVEFILTERS ( 'view Routes'[row_id], 'view Routes'[layer] ), VALUES ( 'view Routes'[route] ) )
```

**Focus by measure instead of selection dimming.** Leave the 3D map unselectable and let a table pick a flight out.
A measure tests whether the table filters the flight and fades everything else:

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
slicer value, a bar and a table row, and watch the map; then click the map and watch the others. `verification.md`
gate 4 covers opening the report.
