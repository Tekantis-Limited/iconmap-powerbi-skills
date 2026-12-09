<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Advanced map recipes - what makes a page look unlike any other Power BI map

Recipes proven in production reports, each with the settings that matter and the trap that cost time. All need the
Modern engine (what `build-visual.mjs` writes for a new map). Property names are checked against the generated catalog;
`node scripts/catalog.mjs describe <object>` for the rest.

## Glowing 3D arcs

Origin-destination flights or flows as arcs that rise off a tilted map, fading from the origin:

```jsonc
"lat": "lat", "lon": "lon", "destLat": "to_lat", "destLon": "to_lon",
"layers": { "lines": { "linesBehavior": "3D", "arc3dGlow": true, "arc3dFade": true, "width": 2.5, "transparency": 0, "zIndex": 400 } },
"bindings": [ { "object": "linesConfiguration", "property": "color", "column": "line_color" } ],
"objects": { "defaultZoom": { "defaultPitch": 35 } }
```

- `arc3dGlow` and `arc3dFade` both default on; switch `arc3dFade` off when the direction does not matter.
- Pitch the default camera (`defaultZoom.defaultPitch` 30-50) or the arcs read as flat lines.
- Color per row (on time, late) through a column or a color measure; legend entries come from the color values.

## Flow arrows (Flow Arcs)

Curved arrows whose width carries a value, for routes or transfers:

```jsonc
"layers": { "lines": { "linesBehavior": "arc", "lineCurvature": 14, "lineMaxWidth": 3.5, "flowArrows": true,
                       "flowArrowSize": 9, "flowOutlineWidth": 0, "flowTrimStart": 0, "flowTrimEnd": 14 } },
"bindings": [ { "object": "linesConfiguration", "property": "lineWeight", "measure": "Flights" },
              { "object": "linesConfiguration", "property": "color", "measure": "Route color" } ]
```

- **Width comes from `lineWeight` scaled up to `lineMaxWidth`**, not from a `width` binding: binding `width` per row
  draws every arc at its raw value in pixels and blows the map up.
- **`flowTrimStart` defaults to 20 px**, which pushes each arc's start along the curve (eastbound arcs from London
  looked as if they began in France). Set it to 0 unless arcs share an origin marker you want clear.
- Flow Arcs select and show tooltips on the Modern engine. On Legacy, if the line must select, use `shortest` with a
  selectable badge at the destination (`dynamic-svg.md` § 3).

## Badges and charts drawn by DAX

Station donuts, percentage badges, sparklines in hover cards and status images at line ends: `dynamic-svg.md`.

## Moving day and night with the Time field

Icon Map Pro's `Time` role sets the moment the day/night line (the terminator) is drawn for, so a time slicer moves
night across the map with the data:

```jsonc
"time": "slot_utc",                                    // a UTC datetime column (or { "measure": "..." })
"objects": { "overlays": { "daylightTerminator": true, "terminatorMode": "banded", "terminatorBands": 4,
                           "terminatorColor": "#000000", "terminatorTransparency": 70 } }
```

- Put a single-select slicer on the time slot so every row carries the same time; the role is aggregated with Min.
- `terminatorMode: "banded"` draws civil, nautical and astronomical twilight as steps instead of one hard edge.
- Without a `Time` field the line shows the current time. The Slicer has no Time role (`choosing-the-visual.md`).

## Indoor and 3D buildings from WKT

WKT polygons extrude to real heights, which is enough for a terminal floor plan, a site, or a block model:

- `wktFormatting.extrusionAmount` is the **absolute top** in metres, not a height above the base;
  `wktFormatting.extrusionBaseAmount` is the base. A mezzanine slab is base 6, top 6.4.
- Both bind per row (`bindings` with a column or a measure), and so does `fillTransparency`. **Hide a row** with top 0
  and transparency 100 from a measure, so a time slicer can move people and aircraft without removing rows.
- A clean dark scene: `background.iconMapRemoveLabels: true`, `iconmapShowPOIs: false`, `iconmapShowBuildings: false`.
- Pro dims unselected extrusions 65% toward `#d0d0d0` and it is not configurable, so make the 3D layer
  `allowSelection: "no"` and pick things out with a focus measure instead (`interactions.md` § Recipes).
- Card labels on extruded rows sit on the shape's top (`labels.labelHeight`, default `top`; `base` or `ground` lower them).

Composing vehicles, aircraft, tanks and glass buildings from extruded parts is `extruded-3d-shapes.md`.
