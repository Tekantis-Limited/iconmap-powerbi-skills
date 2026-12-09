<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# SVG Marker Functions

Use this reference when a user wants Icon Map markers to behave like mini visualisations, for example wedge diagrams, directional coverage markers, multi-KPI icons or dynamically coloured SVG symbols.

Source blog: https://www.icon-map.com/blog/telecoms-cells.html

## Pattern

Generate SVG strings in DAX, usually with reusable DAX user-defined functions, then use the generated SVG as an image marker in Icon Map Slicer (bind to the `imageWKT` data role with the `imageConfiguration.includeImageLayer` toggle on; `catalog.mjs describe imageConfiguration`).

This is useful when a single map point needs to show more than one value:
- telecoms cell sectors
- directional assets
- asset status split by category
- mini pie/wedge charts
- operational status around a point

## Core DAX functions from the blog pattern

The blog uses DAX user-defined functions to build wedge-sector SVG paths.

### Convert degrees to radians

```DAX
ToRadians = (degrees) => degrees * PI() / 180;
```

### X coordinate on a circle

```DAX
GetXCoordinate = (angle, radius) => radius * COS(ToRadians(angle));
```

### Y coordinate on a circle

```DAX
GetYCoordinate = (angle, radius) => radius * SIN(ToRadians(angle));
```

### Build a wedge-sector path

```DAX
WedgePath = (azimuth, arc_angle, radius) =>
    VAR start_angle = azimuth - arc_angle / 2
    VAR end_angle = azimuth + arc_angle / 2
    VAR x1 = GetXCoordinate(start_angle, radius)
    VAR y1 = GetYCoordinate(start_angle, radius)
    VAR x2 = GetXCoordinate(end_angle, radius)
    VAR y2 = GetYCoordinate(end_angle, radius)
    VAR largeArcFlag = IF(arc_angle > 180, 1, 0)
    RETURN
        "M 0 0 L " & x1 & " " & y1 &
        " A " & radius & " " & radius &
        " 0 " & largeArcFlag & " 1 " &
        x2 & " " & y2 & " Z";
```

## Example SVG assembly pattern

Use `CONCATENATEX` over sector/category rows to build multiple paths into one SVG.

```DAX
SVG Marker =
VAR viewBoxSize = 100
VAR radius = 45
VAR paths =
    CONCATENATEX(
        'Sectors',
        "<path d='" &
            WedgePath('Sectors'[Azimuth], 'Sectors'[ArcAngle], radius) &
        "' fill='" & [Sector Colour] &
        "' opacity='" & FORMAT([Sector Opacity], "0.00") &
        "' />",
        ""
    )
RETURN
"data:image/svg+xml;utf8," &
"<svg xmlns='http://www.w3.org/2000/svg' viewBox='-50 -50 100 100'>" &
paths &
"<circle cx='0' cy='0' r='5' fill='#333333' />" &
"</svg>"
```

## Implementation guidance

- Keep the SVG compact, Power BI text fields and browser rendering can become fragile with very large SVG strings.
- URL-encode special characters if the raw SVG does not render.
- Use DAX measures for fill colour, opacity, radius or arc angle.
- Use a stable point/category ID so the SVG marker resolves per map point.
- Keep the coordinate system simple, for example a centred `viewBox='-50 -50 100 100'`.
- For directional markers, store azimuth/bearing in the data model rather than hard-coding it.
- For multi-KPI markers, use a child table of sectors/categories and aggregate with `CONCATENATEX`.

## When not to use this pattern

Avoid generated SVG markers when:
- a normal circle, column, heatmap or H3 layer is enough
- the marker needs to represent too many categories
- the SVG strings become too large for stable report refresh/rendering
- the user mainly needs filtering/selection rather than dense icon-level encoding
