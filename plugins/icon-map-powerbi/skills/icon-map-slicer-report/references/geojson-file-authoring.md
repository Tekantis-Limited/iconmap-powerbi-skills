<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# GeoJSON / KML / Shapefile file-source authoring

Use this workflow whenever a user wants Icon Map Slicer to use a GeoJSON, KML, TopoJSON, or zipped Shapefile as a Shapes (from files) source in PBIR. The geometry can be polygons, complex lines such as road or rail segments, or points.

## Choose URL vs file source

Prefer URL-hosted GeoJSON for AI-generated PBIR when possible:

- Data-bound layer: set `geoJsonConfiguration.geoJSONFileSource = 'url'` and set `geoJsonConfiguration1-5.geoJSONFileURL`.
- Static overlay: set `overlays.geoJSONFileSource = 'url'` and set `overlays.geoJSONFileURL` or `geoJSONOverlay2-5.geoJSONFileURL`.

Use file source only when the geometry must be embedded in the report, the user provides a local file, or a hosted URL is not available.

## File source rule

Do **not** set `geoJSONFileUpload* = true` and expect Power BI Desktop to process a PBIR-edited file. The upload flags only display the in-visual upload UI. The real upload flow needs a browser `File` object, then persists processed data into `geoJSONFileStore*`.

For PBIR authoring, run `scripts/process-geojson-file.ts` first and write the emitted properties into `visual.json`.

## Preprocess script

Run from the repository root:

```bash
npx -y -p tsx -p @xmldom/xmldom tsx "$S/process-geojson-file.ts" --input ./path/to/file.geojson --layer-kind data --slot 1 --simplification 0.0001 --precision 5 --output ./.tmp/iconmap-geojson.json
```

Arguments:

| Argument | Values | Use |
|----------|--------|-----|
| `--input` | file path | `.geojson`, `.json`, `.kml`, `.topojson`, or `.zip` containing `.shp` + `.dbf` (+ optional `.prj`). |
| `--layer-kind` | `data`, `overlay` | Chooses data-bound `geoJSONFileDataLayers` properties or static-overlay `geoJSONFileOverlay` properties. |
| `--slot` | `1`-`5` | File slot/layer number. |
| `--simplification` | number | Same meaning as `geoJSONFileSimplification`: Douglas-Peucker tolerance in degrees. Use `0` for no simplification. |
| `--precision` | integer | Same meaning as `geoJSONFilePrecision`: coordinate decimal places. |
| `--output` | file path | Optional JSON output path. Omit to print to stdout. |

The script mirrors the visual's file-upload persistence path:

1. Convert KML, TopoJSON, or zipped Shapefile to GeoJSON.
2. Reproject zipped Shapefile coordinates to WGS84 when a `.prj` file is present.
3. Remove null-geometry features.
4. Simplify with `simplify-geojson`.
5. Round longitude/latitude coordinates to the requested precision.
6. Collect feature property keys for formatting-pane dropdowns.
7. Run `pako.deflate(JSON.stringify(geoJSON))`.
8. Base64-encode the compressed bytes.
9. Emit the `geoJSONFileStore*`, `geoJSONFileKeys*`, and `geoJSONFilename*` properties.

## Simplification and precision rule

`geoJSONFileSimplification` and `geoJSONFilePrecision` are not cosmetic settings after upload; they are inputs to the file-processing step. Always choose them before running `scripts/process-geojson-file.ts`, pass the same values as `--simplification` and `--precision`, then write those same values into `geoJsonConfiguration` (data layers) or `overlays` (static overlays). The script emits them in `persisted.companionSettings` for this reason.

Use these defaults unless the user gives a stronger requirement:

| Geometry type | Suggested `--simplification` / `geoJSONFileSimplification` | Suggested `--precision` / `geoJSONFilePrecision` | Rationale |
|---------------|------------------------------------------------------------|--------------------------------------------------|-----------|
| Large region/country/admin boundaries | `0.0001` | `5` | Reduces file size while preserving visual shape at normal report zooms. |
| Roads, rail routes, utility networks | `0.00001` or `0` | `5` or `6` | Preserve route shape; simplify only when the file is very large and line detail is not critical. |
| Property outlines, parcels, cadastral boundaries | `0` | `6` | Do not simplify precision/legal boundary geometry. |
| Floorplans, indoor maps, buildings, engineering layouts | `0` | `6` | Small geometry changes are visible and can break alignment. |
| Points or simple centroids | `0` | `5` or `6` | Simplification has little benefit for points; precision controls coordinate rounding. |

## Data-bound layer path

Use when report rows join to file features via `featureRef`.

1. Bind the `featureRef` role.
2. Before writing PBIR, compare sample `featureRef` values from the Power BI model with candidate properties from the file. Check casing, whitespace, leading zeros, data type, and code format.
3. Set `geoJsonConfiguration.includeGeoJsonLayerMulti = true`.
4. Set `geoJsonConfiguration.geoJSONFileSource = 'file'`.
5. Choose `multiLevel = 'multiple'` to stack layers, or `multiLevel = 'drilldown'` to use standard Power BI drilldown through hierarchy levels.
6. Set `numberOfLevels` for the intended hierarchy/layer strategy, such as region -> subregion -> local boundary, or network route -> track/segment -> point details controlled by zoom ranges.
7. Choose `geoJSONFileSimplification` and `geoJSONFilePrecision` using the table above.
8. Run the script with `--layer-kind data --slot N --simplification <value> --precision <value>`.
9. Copy `persisted.properties` into the `geoJSONFileDataLayers` object.
10. Copy `persisted.companionSettings.properties` into `geoJsonConfiguration` so PBIR records the same processing values used by the script.
11. Configure layer N in `geoJsonConfigurationN`: `visible`, `propertyToMatch`, `removeUnmatched`, `includeTooltip`, `includeInZoom`, `allowSelection`, `geoJSONFileZIndex`, `minZoom`, and `maxZoom`.
12. Configure styling in `geoJsonFormattingN`; use wildcard conditional formatting to bind fill colour, line/outline colour, line/outline width, transparency, or extrusion to Power BI measures/columns.

For slot 1, the script emits:

```json
"geoJSONFileDataLayers": [{
  "properties": {
    "geoJSONFileUpload1": { "expr": { "Literal": { "Value": "false" } } },
    "geoJSONFileStore1": { "expr": { "Literal": { "Value": "'<base64-deflated-geojson>'" } } },
    "geoJSONFileKeys1": { "expr": { "Literal": { "Value": "'[\"id\",\"name\"]'" } } },
    "geoJSONFilename1": { "expr": { "Literal": { "Value": "'boundaries.geojson'" } } }
  }
}]
```

## Static overlay path

Use when the file is a visual/reference overlay rather than a data-joined layer.

1. Set `overlays.geoJSONFile = true`.
2. Set `overlays.geoJSONFileSource = 'file'`.
3. Set `overlays.geoJSONFileNumberOfLayers` to cover the active slot count.
4. Choose `geoJSONFileSimplification` and `geoJSONFilePrecision` using the table above.
5. Run the script with `--layer-kind overlay --slot N --simplification <value> --precision <value>`.
6. Copy `persisted.properties` into `geoJSONFileOverlay`.
7. Copy `persisted.companionSettings.properties` into `overlays` so PBIR records the same processing values used by the script.
8. Configure slot 1 in `overlays`, or slots 2-5 in `geoJSONOverlayN`: `geoJSONFileVisible`, `geoJSONFileZIndex`, `geoJSONFileMinZoom`, `geoJSONFileMaxZoom`, `geoJSONFormattingType`, labels, tooltips, and static/dynamic style.
9. If `geoJSONFormattingType = 'dynamic'`, configure `geoJSONOverlayFormattingN`.

Slot 1 overlay uses bare property names (`geoJSONFileStore`, `geoJSONFilename`, `geoJSONFileUpload`) but key metadata still uses `geoJSONFileKeys1`. Slots 2-5 use numeric suffixes for store/upload/filename.

## Parity notes

- The persisted payload format is intentionally the same as the visual's own GeoJSON loader: compressed with `pako.deflate` and stored as base64.
- KML parsing in Node requires `@xmldom/xmldom`; the command above provides it with `npx -p`.
- Zipped Shapefiles should include `.shp`, `.dbf`, and preferably `.prj`. Without `.prj`, the script assumes the shapefile coordinates are already WGS84.
- IMDF conversion is specialized in the visual's `imdfConverter`; do not use this script for IMDF unless it has been extended for that schema.
