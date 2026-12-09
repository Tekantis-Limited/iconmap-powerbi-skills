<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Extruded 3D shapes (block models)

Build recognizable 3D objects on the map, such as buildings with clear glass, tanks, turbines, vehicles, containers,
aircraft and people, out of the WKT layer's extrusions. Each object is a handful of **parts**. A part is a footprint
polygon with its own base height, top height, color and transparency. Stack and float the parts and a box becomes a
lorry, a tube and two swept polygons become an aircraft, and a glazed band over a solid ground floor becomes an office
you can see the floors through.

Script: `scripts/extrude-shapes.mjs`. Starter library: `scripts/shapes/library.json`.
Example: `examples/patterns/extruded-shapes.spec.json`, with data in `examples/patterns/extruded-shapes/` and the
built map visual in `examples/patterns/extruded-shapes.json`.

## What it is, and when to use it

- Use it for context and objects that need a shape, color and a few metres of accuracy: site plans, terminals,
  depots, yards, plant, stands, queues. An airline terminal page was built this way: aircraft by type on
  their stands, the terminal with glazed frontages, lounges on a mezzanine, desks, security lanes and people.
- Everything is ordinary Power BI rows. Parts filter, cross-filter, take tooltips and conditional formatting, and can
  be shown or hidden by measures.
- It is not a mesh renderer. There are no curves in height, no textures and no rotation out of the horizontal plane.
- Detailed objects from glTF files are the **3D Models** layer (a model per point row: vehicles, aircraft, turbines)
  and the **BIM Models** layer (one building or asset model whose parts take the rows' data), both since 1.1.0.12:
  `patterns/3d-and-bim-models.md`. Block models stay the choice when the shapes come from the data itself, when
  there are no model files to host or keep in the report, or when every part has to filter and change with the data
  like any other row. A page can use both: blocks for the site, models for the vehicles on it.

## How an extrusion works

The WKT layer extrudes a polygon row when its height is above 0:

| Property | Meaning |
|---|---|
| `wktFormatting.extrusionAmount` | The **absolute** top of the part, in metres above the ground. It is not the part's own height. A part from 4.5 m to 22.5 m has `extrusionAmount` 22.5. |
| `wktFormatting.extrusionBaseAmount` | The bottom of the part. Above 0 the part floats, which is how wings, slabs, canopies and upper floors work. |
| `wktFormatting.fillTransparency` | Per row, 0-100. Glass is 55-60; solid is 0. |
| per-row color | `"color": { "column": "color" }` in the build-visual spec (the WKT fill color). |

- A row whose `extrusionAmount` is 0 is drawn flat, not extruded. Together with transparency 100 that hides it (see
  "Showing and hiding shapes without losing them").
- Transparency is drawn as one layer per distinct value: up to 12 distinct values are exact, more are grouped into 5%
  bands. Keep to a few values (0, 45, 55, 100).
- Extrusions draw on the WebGL map, `map.threeDMode` (default true; leave it on). Readers tilt the map to see height
  (`map.allowTilt`, on by default); set a starting pitch with `defaultZoom.defaultPitch` (45-60 suits a site).
- A negative `extrusionBaseAmount` is treated as 0.
- Small parts (people, desks) can drop out when zoomed out because of geometry simplification. Set
  `wktConfiguration.zoomedOutSimplification` to `'off'` for a layer of small parts.

## Composing a shape from parts

Work in local metres around the object's anchor point: x forward, y to the left. Then:

1. Draw each part's footprint as a box, polygon, cylinder or racetrack.
2. Give it a base and a top. Parts that touch share a height (a roof's base is the walls' top). Parts that sit above
   the ground float (an aircraft's fuselage starts at its belly height; its engines hang below the wing).
3. Use thin rings and wall strips for anything you look through or into: curtain walls, shopfronts, bus windows,
   railings. A solid box hides everything inside it; a ring 0.1-0.4 m thick reads as a wall.
4. Pick a few neutral colors and one accent; let transparency do the work for glass.

## The shape library and extrude-shapes.mjs

```bash
node $S/extrude-shapes.mjs --list                                   # the models in the library, with their params
node $S/extrude-shapes.mjs --place placements.csv --out shapes.csv  # models placed at points
node $S/extrude-shapes.mjs --building buildings.csv --out shapes.csv   # glass buildings from footprints
node $S/extrude-shapes.mjs --place p.csv --building b.csv --library my-library.json --out shapes.csv
```

The output has one row per part: `row_id, id, model, part, base, top, color, transparency, wkt`, plus every
passthrough column from the input. It is ready to load as a table. A part whose WKT would pass Power BI's 32,766
character cell limit is split across rows (`part (1/2)`, `part (2/2)`).

Starter models (`scripts/shapes/library.json`): `glass-office`, `warehouse`, `storage-tank`, `silo`,
`wind-turbine-tower`, `truck`, `bus`, `shipping-container`, `aircraft-narrowbody`, `aircraft-widebody`, `person`,
`kiosk`, `desk`. Copy the file and add your own; the format is below.

### Library format

```json
{ "models": {
  "kiosk": {
    "description": "Small kiosk with a canopy. Origin = centre.",
    "params": { "length": 3, "width": 2, "body": "#dcdfe3", "canopy": "#3a4264" },
    "parts": [
      { "name": "booth",  "shape": { "box": { "length": "length", "width": "width" } }, "base": 0, "top": 2.6, "color": "$body" },
      { "name": "canopy", "shape": { "box": { "length": "length + 0.6", "width": "width + 0.6" } }, "base": 2.6, "top": 2.8, "color": "$canopy" }
    ] } } }
```

- **Numbers** anywhere in a part may be expressions over the params: `+ - * / ( )`, unary minus, `min(...)`,
  `max(...)`, `abs(...)`. Nothing else is evaluated.
- **Params** are numbers, colors (`"#hex"`, used by a part as `"$name"`) or expressions over the params listed
  before them (`"half": "w / 2"`). A placement overrides any param by a column of the same name.
- **`repeat`** draws a part several times: `"repeat": { "count": "floors - 1", "var": "k" }` makes `k` = 0, 1, ...
  available to that part's expressions (floor slabs, doors, axles, seats in a row).

### Shapes

All in local metres; `cx`/`cy` default to 0.

| Shape | Fields | Use |
|---|---|---|
| `box` | `cx, cy, length, width, angle` | most parts; `length` runs along x |
| `polygon` | `points: [[x, y], ...]` | any outline: fuselages, swept wings, L-shaped rooms |
| `cylinder` | `cx, cy, radius, segments` | tanks, towers, columns, people |
| `racetrack` | `cx, cy, length, width, segments` | rounded ends: buses, pods, running tracks |
| `ring` | `outer: <shape>, thickness` | a hollow band: curtain walls, shopfronts, window bands, railings |
| `walls` / `glazing` | `outline: <shape>, thickness, edges` | one strip inside each edge of the outline (or only the listed edge indexes) |

`ring` insets the outline with mitred corners, which is right for convex and gently concave outlines. For a complex
footprint use `walls`, or the building mode.

### Placements

CSV or JSON rows:

| Column | Meaning |
|---|---|
| `id` | the object's id (carried to every part row) |
| `model` | a library model name |
| `lon`, `lat` | the anchor point |
| `heading` | degrees clockwise from north that the model's +x axis points to (a vehicle's direction of travel, an aircraft's nose) |
| `scale` | uniform scale for the footprint and the heights (default 1) |
| `elevation` | metres added to every part (stacked containers, people on a mezzanine, objects on a roof) |
| any param name | overrides that param for this placement (`floors`, `length`, `color`) |
| anything else | passed through to the output rows (site, status, time windows, card text) |

### Footprint buildings with clear glass

`--building` takes real footprints (`wkt` as a POLYGON or MULTIPOLYGON in lon/lat, e.g. from OSM or a survey) and
produces the clear-glass look:

- a ground slab;
- a solid **base band** from 0 to `base_height` (`wall_color`);
- a **glazing** band above it to the full height (`glass_color`, `glass_transparency`, default 55);
- a **floor slab** per upper floor, visible through the glass;
- a roof.

Columns: `id, wkt, floors (3), floor_height (3.5), base_height (= floor_height), glass_transparency (55),
wall_thickness (0.3), wall_color, glass_color, slab_color, roof_color`, plus passthrough columns.

Mezzanines and lounges are floating slabs: a `box` or `polygon` part with `base` at the floor level, plus a glazed
`ring` round it.

## Binding it in the report

Load the output as a table and bind the WKT layer (`examples/patterns/extruded-shapes.spec.json`):

```json
{ "kind": "iconMapSlicer", "table": "shapes", "id": "row_id", "wkt": "wkt", "layers": { "wkt": {} },
  "color": { "column": "color" },
  "bindings": [
    { "object": "wktFormatting", "property": "extrusionAmount",     "column": "top" },
    { "object": "wktFormatting", "property": "extrusionBaseAmount", "column": "base" },
    { "object": "wktFormatting", "property": "fillTransparency",    "column": "transparency" } ],
  "objects": { "defaultZoom": { "defaultPitch": 58, "defaultBearing": -25 } } }
```

- `row_id` is the category: one row per part, so every part is drawn even when two parts of an object share a
  footprint.
- Numeric bindings take Sum by default. Each `row_id` is one row, so the sum is the row's own value.
- Bind `top` and `transparency` to measures instead of columns when shapes must hide in place (next section).

## Showing and hiding shapes without losing them

A slicer that filters the shapes table removes rows, and the map may re-zoom. To keep the scene still and only hide
objects (a time slider over arrivals and departures, a "show only my site" toggle), keep the driving table
**disconnected** and bind the height and transparency to measures:

```dax
Shape top =
VAR t = SELECTEDVALUE ( 'time slots'[minute] )
VAR onMap = ISBLANK ( t ) || ( t >= MIN ( shapes[t_on] ) && t < MAX ( shapes[t_off] ) )
RETURN IF ( onMap, SELECTEDVALUE ( shapes[top] ), 0 )

Shape transparency = IF ( [Shape top] = 0, 100, SELECTEDVALUE ( shapes[transparency] ) )
```

Bind `wktFormatting.extrusionAmount` to `[Shape top]` and `wktFormatting.fillTransparency` to
`[Shape transparency]`. A row with top 0 is drawn flat, and at transparency 100 it disappears.

- Read values from related tables into a VAR **outside** any `FILTER ( ALL ( ... ) )`. Inside it, context transition
  returns every row's value.
- Leave the slicer's interaction to the map as **filter**; `none` would hide the slicer from the measure. Mark the
  driving table `"disconnected": true` in the report spec so the relationship check knows the measures read it on
  purpose and does not warn about the slicer and the map.
- To fade rather than hide (focus one object, dim the rest), return a higher transparency (e.g. 85) instead of 100
  and keep the top.

## Selection, tooltips and cards

- With `row_id` as the category a click selects one part. To select whole objects, use `id` as the category instead.
  This works when no two parts of one object need different colors or heights; otherwise keep `row_id` and add `id`
  to a slicer or table for selection.
- Set `wktConfiguration.allowSelection` to `'no'` for context-only layers (walls, slabs, apron) so they do not take
  clicks from the objects that matter.
- Tooltips: pass `id`, `part` and any passthrough column. Card labels (`references/patterns/dynamic-svg.md`) can sit
  on one part per object: give the other parts a blank card text.
- Selection dims unselected extrusions toward a fixed light grey. On a dark scene prefer a measure that fades the
  others (above) and make the map non-selectable.

## Size and performance

- Rows = parts x objects. A 6-part aircraft on 40 stands is 240 rows; a terminal with walls, desks, lanes, seating and
  crowds was 1,395. Keep a page under the row cap (`map.dataMaxRows`, 30,000 by default).
- Prefer fewer, multi-polygon parts to many tiny rows: the building mode writes all of a building's wall strips as one
  row per band.
- Crowds: place people in groups (one `person` per placement is fine for hundreds; for thousands, aggregate into
  blocks).
- Keep polygons simple. Cylinders default to 24 segments (32 for tanks); 8 is enough for people.

## Icon Map Pro differences

Icon Map Pro extrudes the same way, with the same properties and the same transparency handling, on its **Modern**
engine only (`map.engine = 'maplibre'`, which its `build-visual.mjs` writes for a new map; the Legacy engine cannot
tilt, so extrusions are seen from straight above). Selecting parts in Pro cross-filters or cross-highlights the rest
of the report; Icon Map Slicer filters it, and can also filter by geometry (circle, polygon, isochrone), which is
useful for "everything inside this terminal zone".
