<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Data-driven formatting and binding

Icon Map Slicer gets much of its flexibility from **Power BI conditional formatting**, not from extra data roles. A layer is usually joined to report data with a role such as `category`, `featureRef`, `Latitude`/`Longitude`, or `imageWKT`; then visual properties such as fill colour, outline colour, transparency, width, height, image URL, labels, visibility, include-in-zoom, tooltip flags, and selection flags are read **per row** from Power BI's formatted object values.

This means conditional formatting is both:

- **Styling** — colour, size, transparency, outline width, extrusion height, label text, icons/images.
- **Runtime control** — turn layers/features on and off, include/exclude them from auto-zoom, enable/disable selection and tooltips, or let report slicers/parameters control map behaviour.

In PBIR this means: put static defaults in the first object entry, then add a second entry with a wildcard selector and bind the property to a measure/column expression or `FillRule`.

## Core pattern

```json
"geoJsonFormatting1": [
  {
    "properties": {
      "fillTransparency": { "expr": { "Literal": { "Value": "30D" } } },
      "outlineWidth":     { "expr": { "Literal": { "Value": "0.5D" } } }
    }
  },
  {
    "properties": {
      "fillColor": {
        "solid": {
          "color": {
            "expr": {
              "FillRule": {
                "Input": {
                  "Aggregation": {
                    "Expression": {
                      "Column": {
                        "Expression": { "SourceRef": { "Entity": "Areas" } },
                        "Property": "Population"
                      }
                    },
                    "Function": 0
                  }
                },
                "FillRule": {
                  "linearGradient3": {
                    "min": { "color": { "Literal": { "Value": "'#FFFFCC'" } } },
                    "mid": { "color": { "Literal": { "Value": "'#FFEDA0'" } } },
                    "max": { "color": { "Literal": { "Value": "'#800026'" } } },
                    "nullColoringStrategy": { "strategy": { "Literal": { "Value": "'asZero'" } } }
                  }
                }
              }
            }
          }
        }
      }
    },
    "selector": { "data": [{ "dataViewWildcard": { "matchingOption": 0 } }] }
  }
]
```

That wildcard entry is what turns a GeoJSON join into a choropleth: `featureRef` matches rows to features, then the `fillColor` conditional formatting measure/column supplies the colour for each matched feature.

## Data roles vs formatting bindings

| Purpose | Mechanism | Example |
|---------|-----------|---------|
| Identify rows | `category` role | Unique station/site/region ID. |
| Position point data | `Latitude` + `Longitude` roles | Circle, column, heatmap, H3, image marker positions. |
| Join rows to external features | `featureRef` role + `propertyToMatch` | GeoJSON/vector/catalog feature key. |
| Supply geometry or image URL | `imageWKT` role | WKT polygon, image marker URL/Data URL. |
| Drive visual styling per row | Conditional formatting / wildcard object entry | Choropleth colour, extrusion height, line width, icon URL, label text. |
| Drive runtime behaviour | Conditional formatting / wildcard object entry | Layer/feature visibility, include-in-zoom, allow selection, include tooltip. |

Think of data roles as the **join and geometry contract**. Think of conditional formatting as the **styling, interaction, and runtime-control contract**.

## Common data-driven properties

These properties are especially important because the visual reads them through per-category formatted object values:

| Area | Object group | Common data-driven properties |
|------|--------------|-------------------------------|
| Circles | `circlesFormatting` | `fillColor`, `outlineColor`, `fillTransparency`, `outlineTransparency`, `outlineWidth`, `dashArray`, `fillStyle`, `blur` |
| Circles behaviour | `circlesConfiguration` | `includeInZoom`, `allowSelection`, `includeTooltip` |
| 3D columns | `columnConfiguration` | `color`, `includeInZoom`, `allowSelection`, `includeTooltip` |
| WKT polygons/lines | `wktFormatting` | `fillColor`, `outlineColor`, `fillTransparency`, `outlineTransparency`, `outlineWidth`, `extrusionAmount`, `extrusionBaseAmount`, `lineSymbolText`, `lineSymbolColor`, `patternImage` |
| WKT behaviour | `wktConfiguration` | `includeInZoom`, `allowSelection`, `includeTooltip`, `imageURL`, `iconName`, `iconColor`, point/image sizes |
| Lines / flows | `linesConfiguration` | `lineWeight`, `width`, `color`, `circleLocation`, symbol and label-related properties |
| Image markers | `imageConfiguration` | `imageURL`, `imageWidth`, `imageHeight`, `imageRotation`, `imageColor`, `transparency`, `allowSelection`, `includeTooltip`, `includeInZoom` |
| Labels | `labels` | `show`, `labelText`, `fontColor`, `position`, `displayContainer`, `outlineColor`, `fillColor`, `transparency` |
| Heatmap | `heatmapConfiguration` | `includeInZoom` |
| Shapes from files data layers | `geoJsonConfiguration1-5`, `geoJsonFormatting1-5` | `visible`, `includeInZoom`, `allowSelection`, `includeTooltip`, `fillColor`, `outlineColor`, `fillTransparency`, `outlineWidth`, `extrusionAmount` |
| Vector tiles | `vectorTileConfiguration*`, `vectorTileFormatting*` | `visible`, `allowSelection`, `includeTooltip`, `includeInZoom`, `fillColor`, `outlineColor`, `outlineWidth`, `fillTransparency`, `outlineTransparency`, `circleRadius`, `extrusionAmount` |
| Catalog | `catalogLayer1`-`20` | `visible`, `filter1`-`filter5`, `fillColor`, `outlineColor`, `extrusionHeight` |

Not every conditional-format-capable property needs a `FillRule`. Text and numeric properties can bind directly to a column/measure expression; colour properties normally use `solid.color.expr.FillRule` or a direct colour measure.

## Dynamic layer and feature control

Conditional formatting can bind map behaviour to the report model, including slicers and parameter tables. This lets report users dynamically switch layers on/off, choose which features participate in auto-zoom, or control selection/tooltip behaviour without editing the visual.

Common patterns:

- **User-controlled layer visibility** — a disconnected slicer or field parameter drives a DAX measure that returns `'yes'` / `'no'` (or `true` / `false`, depending on the target property). Bind that measure to `visible`, `geoJSONFileVisible`, `rasterVisible`, or `catalogLayerN.visible`.
- **User-controlled visibility by feature** — bind a row-level measure to `visible` or use transparency/colour rules to hide or de-emphasise features that do not match a slicer selection.
- **Auto-zoom control** — bind `includeInZoom` so only selected layers/features influence the map bounds.
- **Interaction control** — bind `allowSelection` and `includeTooltip` so helper/reference layers remain visible but do not select or show tooltips.
- **Scenario controls** — parameter/slicer tables can choose colour thresholds, which DAX then turns into a hex colour, line width, extrusion height, or visibility flag.

Example: a disconnected table `Layer Toggle[Show GeoJSON]` can feed a measure:

```DAX
GeoJSON Layer Visible =
IF ( SELECTEDVALUE ( 'Layer Toggle'[Show GeoJSON], "On" ) = "On", "yes", "no" )
```

Bind that measure to a layer's `visible` property with a wildcard selector:

```json
"geoJsonConfiguration": [
  {
    "properties": {
      "includeGeoJsonLayerMulti": { "expr": { "Literal": { "Value": "true" } } },
      "geoJSONFileURL1":          { "expr": { "Literal": { "Value": "'https://example.com/areas.geojson'" } } },
      "multiLevel":               { "expr": { "Literal": { "Value": "'multiple'" } } },
      "numberOfLevels":           { "expr": { "Literal": { "Value": "1D" } } }
    }
  }
],
"geoJsonConfiguration1": [
  {
    "properties": {
      "visible": {
        "expr": {
          "Measure": {
            "Expression": { "SourceRef": { "Entity": "_Controls" } },
            "Property": "GeoJSON Layer Visible"
          }
        }
      }
    },
    "selector": { "data": [{ "dataViewWildcard": { "matchingOption": 0 } }] }
  }
]
```

For target properties that are `bool`, return `"true"` / `"false"` from the measure. For enum/text properties that use `yes`/`no`, return `"yes"` / `"no"` (matching the enum values documented in the group reference).

## Choropleth examples by layer type

### GeoJSON

1. Bind `featureRef` to the report field that matches a GeoJSON property.
2. Set `geoJsonConfiguration.matchSpecificProperty = true`.
3. Set `geoJsonConfiguration.propertyToMatch1` to the GeoJSON property name.
4. Add a wildcard `geoJsonFormatting1.fillColor` entry bound to the measure/column used for the choropleth.

See `examples/patterns/geojson-data-join.json`.

### Vector tiles / PMTiles

1. Bind `featureRef`.
2. Set `vectorTileConfiguration.propertyToMatch1` to the tile feature property for the primary level.
3. Add wildcard formatting on `vectorTileFormatting.fillColor`, `outlineColor`, `outlineWidth`, or `extrusionAmount`.

See `examples/patterns/vector-tiles.json`.

### WKT

WKT uses `imageWKT` for geometry and `category` for row identity. Use wildcard entries on `wktFormatting.fillColor` for choropleth colour, and `wktFormatting.extrusionAmount` for 3D height.

See `examples/patterns/wkt-choropleth.json` and `examples/patterns/wkt-extruded.json`.

### Catalog

Catalog layers can join curated PMTiles features to model rows with `featureRef` and `config.dataBindingField`. Data-driven colour/outline/extrusion then comes from wildcard-enabled `catalogLayerN` properties such as `fillColor`, `outlineColor`, and `extrusionHeight`, plus the `StoredLayerConfig` `fillConfig`/`extrusionConfig` metadata.

See `references/catalog-layers.md`.

## Direct colour measure

If you already have a DAX measure that returns hex colours (for example `"#D64550"`), bind the fill to that measure directly. This is especially useful for user-driven format rules where report slicers or parameter tables let viewers choose thresholds and colours, and DAX returns the final hex colour.

```json
"fillColor": {
  "solid": {
    "color": {
      "expr": {
        "Measure": {
          "Expression": { "SourceRef": { "Entity": "_Fmt" } },
          "Property": "Region Fill Color"
        }
      }
    }
  }
}
```

Use this for business-rule colours where DAX is clearer than a PBIR `FillRule`.

Example DAX shape:

```DAX
Region Fill Color =
VAR _Value = [Selected Metric]
VAR _Threshold1 = SELECTEDVALUE ( 'Threshold 1'[Value], 10 )
VAR _Threshold2 = SELECTEDVALUE ( 'Threshold 2'[Value], 50 )
RETURN
    SWITCH (
        TRUE (),
        ISBLANK ( _Value ), "#CCCCCC",
        _Value < _Threshold1, SELECTEDVALUE ( 'Colour 1'[Hex], "#118DFF" ),
        _Value < _Threshold2, SELECTEDVALUE ( 'Colour 2'[Hex], "#FFB300" ),
        SELECTEDVALUE ( 'Colour 3'[Hex], "#D64550" )
    )
```

This mirrors the Tekantis "user driven format rules" pattern: users choose thresholds/colours through regular Power BI slicers, then the measure controls the map's conditional formatting.

## References

- [User Driven Format Rules](https://icon-map.com/blog/user-driven-format-rules.html) — Tekantis example showing slicer/parameter-driven DAX colour rules for Icon Map.

## Validation checklist

- The layer's geometry/join role is bound (`Latitude`/`Longitude`, `imageWKT`, or `featureRef`).
- The layer's enable flag is `true`.
- The data-driven property lives in an object entry with `selector.data[0].dataViewWildcard.matchingOption = 0`.
- Colour properties use the `solid.color.expr` wrapper.
- Numeric properties use a numeric expression or a `FillRule` that produces numeric-compatible values.
- The fallback/static first entry is still present, so unmatched rows have predictable styling.
