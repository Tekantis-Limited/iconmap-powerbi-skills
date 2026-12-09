<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# 3D models and BIM models (1.1.0.12)

Two data layers draw real 3D objects from glTF files. **3D Models** puts a model at each point row: vehicles in a
depot, aircraft at their altitude, turbines on a hillside. **BIM Models** places a building or asset model once and
binds its named parts to rows through Feature Reference, so a table of parts and the model on the map select and
filter each other. Icon Map Slicer draws both on its one engine; Icon Map Pro has them too, on its Modern engine.

Examples: `examples/patterns/3d-models.json` (a depot fleet, a model per vehicle type, turned by bearing, tinted by
status) and `examples/patterns/bim-models.json` (a linked BIM model, parts colored by status).

## Which 3D technique

| Need | Use | Why |
|---|---|---|
| A recognizable object at each row's location (vehicle, aircraft, turbine, mast), turned, raised, sized, tinted or animated by the data | **3D Models** | One row is one model. The model comes from a file; the row says where, which model and how it is posed. |
| One detailed building or asset (a plant room, a lift, a whole building) whose parts take the report's data | **BIM Models** | The geometry comes from one part-tree file; rows carry part names and values, never geometry. |
| Blocks built from the data itself (site plans, stands, queues, glass offices, simple vehicles), or a 3D scene with no model files to host | **Extruded 3D shapes** (`patterns/extruded-3d-shapes.md`) | Every part is an ordinary WKT row: filterable, editable in the data, no files, no hosting, no CORS. |
| A column whose height is a value | 3D columns (`ColumnHeight`) | |

Model files bring detail that extrusions cannot (curves, textures, wheels and wings), but they have to be hosted or
kept in the report, and their shape is fixed. Extrusions are coarser but fully data-driven. A page can combine them:
WKT blocks for the site, 3D models for the vehicles on it.

## 3D Models

### Rows and roles

| Role | |
|---|---|
| `category` | One value per model |
| `Latitude`, `Longitude` | Where it stands (Avg) |
| `Size` | Optional: sizes each model (see Size below) |
| `tooltip` | Optional |

There is no model field well. With `modelConfiguration.includeModelLayer` on, the layer claims the **point rows**
(rows with longitude and latitude and none of the fields of lines, shapes, cells, heatmaps or Feature Reference):

| The row | Drawn as |
|---|---|
| `modelConfiguration.model` is bound per row and the row's value is not blank | a model |
| `imageWKT` holds an image and Model is not bound per row | an image |
| Model is not bound per row | a model, ahead of circles, 3D columns and icon / URL images |
| Model is bound per row and the row's value is blank | a circle, column or image, as usual |

So on a page that mixes models with circles or icons, bind Model to a column that is blank on the circle and icon
rows. The validator warns when the models would take every row from another layer that is on.

### The spec

```json
{ "kind": "iconMapSlicer", "table": "fleet", "id": "vehicle_id", "lat": "lat", "lon": "lon",
  "layers": { "models": { "sizeUnits": "metres", "minPixels": 16 } },
  "modelSet": { "models": [ "van", "lorry", "bus", { "name": "Sweeper", "url": "https://files.example.com/models/sweeper.glb" } ],
                "default": "van", "byValue": { "HGV": "lorry", "Coach": "bus" } },
  "bindings": [ { "object": "modelConfiguration", "property": "model", "column": "vehicle_type" },
                { "object": "modelConfiguration", "property": "heading", "column": "bearing_deg" },
                { "object": "modelConfiguration", "property": "tint", "column": "status_color" } ],
  "objects": { "defaultZoom": { "defaultPitch": 55 } } }
```

`modelSet` becomes `modelConfiguration.modelSet`, the JSON the model picker saves. Each model is one of:

- **A built-in id** (a string): `car`, `van`, `bus`, `truck`, `lorry`, `train`, `tram`, `plane`, `latticeTower400`,
  `monopole`, `distributionPole`, `jointBay`, `valveStation`, `substationBlock`, `windTurbineOnshore`,
  `windTurbineOffshore` (the turbines have an animated rotor). `node scripts/catalog.mjs models` lists them with
  their heights. A layer with no model set draws a `car` on every row.
- **An Icon Map Catalog model.** `node scripts/catalog-layer.mjs search "crane"` lists catalog 3D models under
  `models`; `node scripts/catalog-layer.mjs model <id>` prints the `modelEntry` to put in the list as it is. It
  carries the model's axis, unit and real size, so it stands the right way at its real height.
- **A link**: `{ "name": "...", "url": "https://.../x.glb" }`. A self-contained glTF 2.0 binary (`.glb`, not `.gltf`
  with side files), up to 25 MB, on a server that allows other sites to load it (CORS), without Draco, meshopt or
  KTX2 compression. Every viewer loads it from there. A OneLake link to a `.glb` in a lakehouse works the same way
  and is signed for each viewer (layer-types.md § Files in OneLake).
- `"overrides"` calibrates a linked model, as **Calibrate** in the picker does: `upAxis` (`y` / `z`),
  `yawOffsetDeg` (turn it until it faces north at heading 0), `unit` (`m`, `cm`, `mm`, `ft`), `defaultScale`,
  `groundOffsetM`.

`"default"` is the model every row draws unless Model is bound per row. `"byValue"` maps values of the bound Model
column to models (the picker's "Values in your data"). A row's value picks its model in this order: a `byValue`
mapping, a model's name (any case), a built-in id, an `https://` `.glb` link, else the default. So a column that
already holds `lorry`, `plane` or a model's name needs no mapping, and a column of `.glb` links needs no model set.

### Per row

Bind any of these through `bindings` (they are the Format pane's fx settings):

| Property | Meaning |
|---|---|
| `modelConfiguration.model` | Which model (text, Min) |
| `modelConfiguration.heading`, `pitch`, `roll` | Degrees: heading clockwise from north, pitch nose-up positive, roll right-wing-down positive, applied in that order |
| `modelConfiguration.heightAboveGround` | Height above the terrain, or above sea level with `clampToTerrain: false` (aircraft) |
| `modelConfiguration.modelHeight` | Scales the model to exactly this tall (a hub height, a building height); 0 or blank uses the size |
| `modelConfiguration.tint` | A color per row (needs `tintModels: true`; the build switches it on) |
| `modelConfiguration.animationSpeed` | Animation speed (needs `animate: true`; the build switches it on). With `animationSpeedBehaviour: 'relative'`, values from `animationInMin` to `animationInMax` map to `animationSpeedMin`..`animationSpeedMax`, and values outside stop the animation, as a turbine below cut-in |

`"color": { "column": "..." }` on the visual tints the models too. `heightUnits` (`metres` / `feet`) applies to both
heights.

### Size

- `sizeUnits: 'metres'` (default): drawn to scale; size 1 is the model's real size. With `scaleWithZoom` off (the
  default) a model is never drawn smaller than `minPixels` (12) on screen, so a fleet stays visible across a
  country. `sizeUnits: 'pixels'`: the size is the model's height on screen.
- Per row the size is `modelHeight` when it has a value, else the `Size` role (`sizeBehaviour` `explicit`, or
  `relative` between `minSize` and `maxSize`), else `scale`.
- `Column Height` is not read on a model row.

### Selection, tooltips, zoom

Clicking a model selects its row and filters the page; the lasso and the circle select models where they are drawn
on screen, and travel-time and select-within-a-shape selection take each model by the point it stands on. Tooltips show the `tooltip` fields. Auto zoom frames the models at their height, so
aircraft stay on screen. `allowSelection`, `includeTooltip`, `includeInZoom`, `minZoom`, `maxZoom` and `zIndex`
(default 450) work as on the other layers. Models carry no data labels. Up to 200 rows of each model animate; the
rest are drawn still.

## BIM Models

### What the author needs

A **part-tree GLB**: a `.glb` or `.glb.gz` whose nodes have names. The **BIM to Icon Map Converter** in the Icon Map
Customer Portal (Tools) turns an IFC file (`.ifc`, `.ifczip`; a Revit model exported to IFC) into `<name>.glb.gz` plus
a parts table `<name>-parts.csv` (PartId, ParentId, Key, Level1..LevelN, Path, Family, Type, IfcType, GlobalId,
ElementId). It runs in the browser; there is no command-line route, so ask the user for the two files. Any other GLB
with named nodes works too, matched by part name and placed by hand.

### Rows and roles

| Role | |
|---|---|
| `category` | One value per row, e.g. the part id |
| `featureRef` | The part names, outermost level first (the parts table's `Level1`, `Level2`, ...); one field is enough when every part has its own name |
| `tooltip` | Optional |

A row is a BIM row when it has a Feature Reference value and **no** Longitude, Latitude or Image / WKT. The layer
does not take rows from Shapes from files, vector tiles or ArcGIS layers: each matches its own features, so one row
can color a footprint and the model at once. Matching: a row binds the parts named by its last value inside the part
named by the value before it, trimmed and ignoring case; a row's settings apply to its parts and everything below
them unless a lower part has a row of its own. `bimConfiguration.fieldsToMatch` (`Level1|Level2`) picks which
Feature Reference fields are matched, by name.

### The spec

```json
{ "kind": "iconMapSlicer", "table": "parts", "id": "part_id", "featureRef": ["Level1", "Level2"],
  "layers": { "bim": { "unmatchedParts": "ghost", "minZoom": 15 } },
  "bimSet": { "models": [ { "name": "Plant room", "file": "plant-room.glb.gz" } ] },
  "bindings": [ { "object": "bimConfiguration", "property": "fillColor", "column": "status_color" } ],
  "objects": { "defaultZoom": { "defaultPitch": 60 } } }
```

`"featureRef"` takes a list for the levels, outermost first; one column is enough when the part names are unique.

`bimSet` becomes `bimConfiguration.bimSet` (and `bimFiles` for copies). Each model is:

- `{ "file": "x.glb.gz" }`: the file is read at build time (path relative to the spec's folder) and **kept in the
  report** (`bimFiles.bimFileStoreN`): no hosting, no access to anything else, up to 25 MB and three per map. The
  report grows by the file's size, and a changed model needs a rebuild.
- `{ "url": "https://..." }`: every viewer loads it from there. A OneLake link (a lakehouse `Files/` path) is signed
  with each viewer's own access; any other host must allow CORS. Use a lasting link. Add `"file"` with a local copy
  too, so the build can read its parts and placement.
- `"placement": { "lat", "lon", "heading", "altitude": "ground" | "explicit", "height" }`: where the model's center
  goes, the heading its north points to, and its base on the ground (plus `height`, negative to sink it) or at
  `height` metres above sea level. Without it, a converted or georeferenced IFC file is placed where the file says;
  a link with no local copy, or a file with no georeference, needs one.
- `"matchBy"`: what rows match. `"key"` (the converter's key, else the part name; the default), `"name"` (the node
  name; the default for a file without converter keys) or attribute names such as `["Family", "Type"]`.

With several models in one layer, rows match every model; bind `bimConfiguration.model` to a column holding the
model's name to say which model a row's parts are in (blank matches all).

### Per row and per layer

Bindings (fx): `bimConfiguration.fillColor` (needs `colorParts`; the build switches it on), `transparency`,
`showPart` (`'no'` hides the parts), `allowSelection`, `includeTooltip`, `includeInZoom`. Layer settings:
`colorMode` (`replace` / `tint`), `unmatchedParts` (`show` / `ghost` / `hide`), `colorUnmatched` + `unmatchedColor`,
`addPartAttributesToTooltip`, `tooltipForUnmatched`, `includeUnmatchedInZoom`, `hideBelowGround` (on: foundations
and basements are cut at the ground), `heightUnits`, `minZoom` (**12 by default**: the layer is hidden when zoomed
further out), `maxZoom`, `zIndex` (460).

Clicking a part selects its row (a part with no row selects the nearest part above it). Auto zoom and zoom to
selected frame the parts themselves.

## What a report author cannot set from PBIR

| In the Format pane only | In PBIR instead |
|---|---|
| The model and BIM pickers (`chooseModels`, `chooseBimModels` are buttons) | `modelSet` / `bimSet` in the spec |
| Placement boxes, Reset to IFC location, Use the IFC elevation (`placement*`, `resetPlacement`, `useIfcElevation` are inputs the visual moves into the BIM set) | `"placement"` in `bimSet` |
| Move models on the map (dragging, edit mode only) | `"placement"`; turn `moveOnMap` on only for a hand-over where the user will drag |
| Models from an organizational catalog (they need the reader's sign-in and the picker's catalog details) | a OneLake link to the same file, or a copy in the report |
| Converting IFC or Revit files | the BIM to Icon Map Converter in the portal, by the user |
| The match report ("34 of 36 rows match") | check the parts table against the data before building; the picker shows it after the first render |
| Which models failed to load and why | **3D Models - Models** / **BIM Models - Models** in the Format pane name the model and the reason |

The validator writes a warning for any of those inputs found in a visual.json.

## Verify

Tilt the map (`defaultZoom.defaultPitch` 45-60) or the models read as dots. For BIM, open at or past `minZoom`.
Screenshot after the models load: a model that is still loading or failed draws nothing, and the Format pane says
which. Check the colors against the rows (`verification.md`).
