<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Catalog layers reference

The **Icon Map Catalog** puts thousands of hosted reference layers into Icon Map Pro: boundaries, transport and
utility networks, demographics, environment rasters, elevation. A catalog entry is one of:

- a **vector layer** (PMTiles: polygons, lines, points),
- a **value-encoded raster** (BESI species scores, the Environmental Equity Index, Natural England habitat maps),
- a **full map style** (OpenRailwayMap, Open Infrastructure Map), or
- a **layer group**: several of the above as variants, switched by zoom or by the reader.

Each layer the report shows is one **JSON-encoded `StoredLayerConfig`** in the `config` property of a
`catalogLayer1`…`catalogLayer20` slot. **Elevation entries are different**: a DEM is the source of the map's 3D
terrain or hillshade, not a layer (see [Catalog terrain](#catalog-terrain-dem-entries)).

This reference covers how to get that config, the shape of the object, and the thin wrapper properties around it.

## Get the config from the MCP server — do not hand-author it

The visual's own catalog dialog writes a config with every block filled in. Hand-written configs render but tend
to diverge from that shape, and then the dialog can't open them for editing. `scripts/catalog-layer.mjs` builds the
same config the dialog writes, from the live catalog. It calls the public catalog API directly: no MCP server, no
sign-in, no npm install. (With the Icon Map MCP server connected, `iconmap_search_catalog` and
`iconmap_add_catalog_layer` with `target: "powerbi"` run the same code and return the same JSON.)

1. **Find the entry:**

   ```bash
   node $S/catalog-layer.mjs search "<what you need>" [--region GB] [--tag boundaries] [--limit 10]
   ```

   Each hit carries its `id`, `title`, `tier` and `access`, `joinFields` (the stable codes you can join your rows
   on), `styleNames` and `hasParquet`. 3D Tiles entries are left out (the visual does not draw them); 3D models come
   back apart, under `models`, for the 3D Models layer (`catalog-layer.mjs model <id>`, `patterns/3d-and-bim-models.md`).
   Entries whose licence forbids AI use are left out too, so a dataset the user can see in the dialog may be missing here. In that
   case, ask the user to add it through the dialog. Without an Icon Map sign-in the ranking may be by keyword; if
   the hits look thin, try other words (place names, publisher, dataset name).
2. **Build the config:**

   ```bash
   node $S/catalog-layer.mjs config <hit id> [--style "<one of the hit's styleNames, e.g. a layer-group variant>"] \
        [--bind <one of the hit's joinFields, to drive the layer from your rows>] \
        [--ref <the Feature Reference field to join on when the well holds several>] \
        [--name "<display name>"] [--out layer.json]
   ```

   It returns:
   - `powerbiConfig`: the `StoredLayerConfig`.
   - `selectedVariant` (toggle layer groups): the variant the layer opens on.
   - `parquetUrl`: the entry's attribute table, for join-key and value-range lookups.
   - `tier`, `warnings` and a one-paragraph `summary`.

   For an elevation entry it returns `powerbiTerrain` instead of `powerbiConfig`.
3. **Write it into the report.** Either pass `powerbiConfig` as an entry of the `catalogLayers` array in the
   `build-visual.mjs` spec (add `zIndex`, and `"visible": false` to start it hidden), or `JSON.stringify` it into
   `catalogLayerN.config` yourself (see [Encoding](#encoding-the-config-property-inside-visualjson)).

The tool applies the same access rules as the dialog:
- **Tiers:** an entry above the licence's catalog tier is refused at build time, naming the price and where to
  upgrade.
- **Commercial datasets:** these are purchased in the data store, never reached by upgrading.
- **Refused outright:** 3D entries (3D Tiles / I3S, which only Icon Map for Fabric draws) and Organizational Catalog
  entries.

> **No MCP server?** In a downloaded skill bundle without the server, do not guess tile URLs or layer names.
> Build the rest of the report, ask the user to add the layer through the visual's catalog dialog (Format pane >
> Catalog > Configure Layers), and edit the saved `config` afterwards if needed.

## How the catalog dialog writes PBIR

The dialog is a layer-config editor. Its output is an array of `StoredLayerConfig` objects. When the author applies
changes, the visual:

1. Sets `catalog.configureLayers = false`.
2. Keeps `catalog.noOfLayers` aligned with the layer count (for the UI and telemetry).
3. Persists each layer as `catalogLayerN.config = JSON.stringify(configuredLayers[N - 1])`.
4. Mirrors selected values into wrapper properties so the Format pane can show and override them:
   - `filter1`–`filter5` from `config.filterConfig.filters[*].value`
   - `colorDataField` from `config.fillConfig.selectedProperty`
   - `extrusionDataField` from `config.extrusionConfig.heightProperty`
   - `fillColor` from `config.fillConfig.singleColor`
   - `outlineColor` from `config.outlineConfig.singleColor`
   - `zIndex` from `config.zIndex`
5. Clears unused `catalogLayerN.config` slots above the layer count.

Generated PBIR follows the same model: the full config in `catalogLayerN.config`, plus the small wrapper properties
for overrides and Power BI conditional formatting. The renderer walks all twenty slots and skips empty ones. A
non-empty `config`, not `noOfLayers`, is what makes a layer appear (Power BI Desktop itself has been seen saving
`noOfLayers = 0` with a layer still rendering), but keep `noOfLayers` accurate.

Do not set `catalog.configureLayers = true` in generated PBIR. It opens the dialog; it is not part of the layer.

## Authoring flow

1. **Find and build** the layer with the two MCP tools above.
2. **Decide whether it is model-bound.** To colour, filter, extrude or zoom catalog features by report data:
   - pass `dataBindingField` (a `joinFields` value) to the tool;
   - bind the matching key column to the `featureRef` role;
   - check that sample `featureRef` values match the tile values (see [Data binding](#data-binding-joining-tile-features-to-your-power-bi-data)).
3. **Adjust styling inside `config`** if needed. Fill, line, point, label, outline, extrusion, visibility, filter
   and raster settings all live in the serialized config, not as loose PBIR objects.
4. **Set wrapper properties** where you need them: `visible`, `zIndex`, `includeInZoom`, `selectedVariant`, filter
   values, and the fallback colours and height. Conditional formatting on `fillColor`, `outlineColor`,
   `extrusionHeight`, `visible`, `includeInZoom` and `selectedVariant` gives model-driven control.
5. **Check the companions** ([Required companion settings](#required-companion-settings)): licence, rendering
   engine, terrain for extrusions over real ground.

## Wrapper groups

### `catalog`

| Property | Type | Description |
|----------|------|-------------|
| `noOfLayers` | numeric | Count of catalog slots in use (1–20). Keep it accurate; rendering is driven by non-empty `catalogLayerN.config` values. |
| `configureLayers` | bool | UI only: opens the catalog dialog. Leave it `false`. |

### `catalogLayer1`–`catalogLayer20`

Each slot has the **same** property set:

| Property | Type | Description |
|----------|------|-------------|
| `config` | text | **The serialized `StoredLayerConfig`** (schema below). Required; it drives the whole layer. |
| `visible` | text (`'yes'` / `'no'`, lower case) | Layer visibility. Conditional formatting can drive it. |
| `filter1`…`filter5` | text | Runtime values for the first five entries of `config.filterConfig.filters`. On dialog save they mirror those values; at render time they override them, and they accept conditional formatting. |
| `layerNames` | text | Comma-separated tile layer names within the source. Usually mirrors `config.layerName`. |
| `colorDataField` | text | Format-pane override for `config.fillConfig.selectedProperty`: a **tile feature property**, not a Power BI field. |
| `extrusionDataField` | text | Format-pane override for `config.extrusionConfig.heightProperty`: a tile feature property. |
| `sizeDataField` | text | Reserved helper for point sizing; only use it where the config and visual expose it. |
| `zIndex` | numeric | Layer order against the other layers. |
| `fillColor` | fill | Fallback or model-driven fill. Conditional formatting can vary it per matched `featureRef` row; it only overrides the tile styling when `config.fillConfig.fillType = 'single-color'`. |
| `outlineColor` | fill | Fallback or model-driven outline colour, per matched row. |
| `extrusionHeight` | numeric | Fallback or model-driven extrusion height, per matched row. |
| `includeInZoom` | text (`'yes'` / `'no'`) | Whether **matched** features count towards auto-zoom. Default `'no'`. Read per row, so conditional formatting can include only some features. It only acts with `zoom.autoZoom` on and `config.autoZoomToMatched` not `false`. |
| `selectedVariant` | text | Toggle layer groups: the variant shown, by variant `id` or `label` (case-insensitive). A constant or a measure (so a slicer can switch species or city). Empty = `layerGroup.defaultVariant`. |

> `colorDataField` and `extrusionDataField` choose **tile** properties. Power BI model binding happens through
> `featureRef` + `config.dataBindingField`, then conditional formatting of `fillColor`, `outlineColor`,
> `extrusionHeight`, `visible` and `includeInZoom`.

---

## `StoredLayerConfig` schema (top level)

What the dialog writes (the catalog dialog's `ConfiguredLayerData`) and the visual reads. `catalog-layer.mjs config`
fills every block below that applies to the entry.

```ts
{
  name: string,                 // Display name (e.g. "UK Parcels")
  catalogLayerId?: string,      // The catalog entry id: the tile token, metering and pricing key
  tilesUrl: string,             // "pmtiles://https://catalog.icon-map.com/…/layer.pmtiles" (WITH the pmtiles:// prefix);
                                // "" for a full map style entry (see selectedStyle)
  layerName: string,            // Source layer inside the PMTiles archive ("" for rasters)
  types?: string[],             // The entry's own `types`, copied as-is (often []). Don't invent it.
  layerAccessType?: 'basic' | 'standard' | 'premium' | 'commercial',  // Which tile token tier is requested
  catalogTier?: string,         // Display only: the tier when the layer was added (never trusted for pricing)
  attribution?: string,         // Shown in the map's attribution

  selectedStyle?: CatalogStyle, // The catalog style this layer was configured from (see "selectedStyle")
  predefinedStyleConfig?: { showLegend?: boolean },  // Full map style entries: legend switch (absent = show)

  fillConfig: FillConfig,
  extrusionConfig: ExtrusionConfig,
  outlineConfig: OutlineConfig,
  lineConfig?: LineConfig,
  pointConfig?: PointConfig,
  labelConfig?: LabelConfig,
  visibilityConfig: VisibilityConfig,
  filterConfig?: FilterConfig,

  rasterConfig?: RasterConfig,  // Value-encoded raster: when present, the vector blocks are ignored
  rasterLegend?: { showLegend?: boolean, showLayerTitle?: boolean },  // Raster legend; absent = no legend

  boundingBox?: { minLon: number, minLat: number, maxLon: number, maxLat: number },

  // Data join to Power BI
  dataBindingField?: string,    // Tile property matched against featureRef; 'none' (as the dialog writes) = not bound
  dataBindingRefField?: string, // Which Feature Reference field to join on (its queryName, e.g. "Min(Areas.code)"),
                                // when the well holds several; absent = the first
  hideUnmatchedFeatures?: boolean,
  autoZoomToMatched?: boolean,
  dataBindingMaxZoom?: number,  // From the entry: binding works up to this zoom

  zIndex: number,

  // Layer groups & variants
  layerGroup?: LayerGroupConfig,
  variants?: VariantConfig[]
}
```

Organizational Catalog layers also carry `orgCatalog`, `orgRepo`, `parquetUrl`, `geometryTypes`, `storeEndsOn` and
`catalogRaster`. Only the dialog writes those, and the MCP server does not build them for Power BI.

---

## `selectedStyle`: the catalog style, in two forms

`selectedStyle` is the catalog's own style object, copied verbatim (kebab-case keys). The dialog always stores the
style the layer was configured from, and so does the tool. Preserve it.

1. **Customization template (the usual case).** It has a `tiles-url` and a `customization` object listing the
   configurable `fills`, `outlines`, `extrusions`, `lines`, `points`, `labels` and `filterFields` (kebab-case:
   `fill-type`, `value-property`, `min-value`), or a `raster-customization` block for a raster. This is editor
   metadata the dialog uses to rebuild its controls. The layer renders from `tilesUrl` + the config blocks, and
   `tilesUrl` is populated.
2. **Full map style.** `selectedStyle.url` is a complete MapLibre style and `tilesUrl` is **empty**. That empty
   `tilesUrl` is how the renderer knows to load the style's own sources and layers instead of building fill, line
   and point layers. Wrapper overrides are limited in this mode. The legend switch is
   `predefinedStyleConfig.showLegend`.

> Don't assume "`selectedStyle` present ⟹ `tilesUrl` empty". In form 1 both are set; only form 2 empties `tilesUrl`.

---

## `fillConfig`

Polygon fill. Drives the legend.

```ts
{
  fillType: 'gradient' | 'rule-based' | 'single-color' | 'none',
  selectedProperty: string,     // Tile property driving the fill (gradient / rule-based)
  propertyDescription?: string, // Its label in the legend
  gradientStops: GradientStop[],
  singleColor: string,          // Hex colour for single-color mode
  opacity: number,              // 0–1
  fillRules?: FillRule[],       // Rule-based mode
  pattern?: object,             // Optional hatch pattern over the fill (older builds ignore it)
  picture?: object,             // Optional repeating picture fill; wins over pattern

  showLegend?: boolean,
  showLayerTitle?: boolean,
  showFieldDescription?: boolean,
  showPropertySelector?: boolean, // A reader dropdown to switch the fill property
  availableProperties?: Array<{ field: string, description: string, minValue: number, maxValue: number }>
}
```

- `GradientStop`: `{ value: number, color: string, position?: number }`. At least two stops, ascending values.
- `FillRule`: `{ field?: string, operator: string, value: string|number, color: string, name?: string }`. The first
  matching rule wins. Operators: `equals`, `not-equals`, `contains`, `starts-with`, `ends-with`.

> **Named palettes:** to apply one of the 26 catalog palettes by name (Turbo, Viridis, Blue-White-Red, Heat Map, …)
> instead of hand-writing stops, see [`gradient-palettes.md`](gradient-palettes.md). It spreads the palette over the
> field's `[min,max]` and writes `gradientStops` (`scripts/apply-palette.cjs --apply … --slot N --palette "Turbo"`).

---

## `extrusionConfig`

3D height extrusion.

```ts
{
  extrusionType: 'data-driven' | 'fixed-height' | 'height-stops' | 'none',
  heightProperty: string,       // Tile property for data-driven heights
  heightMultiplier: number,     // Multiplier on the property value (e.g. 500)
  baseHeight: number,           // Bottom of the extrusion (default 0)
  baseProperty?: string,        // Optional tile property for the bottom instead
  fixedHeight: number,          // extrusionType = 'fixed-height'
  minValue?: number,            // data-driven: input range
  maxValue?: number,
  heightStops: HeightStop[]     // height-stops: [{ value, height, position? }]
}
```

> Extrusions need the **Modern** map engine (`map.engine = 'maplibre'`, what `build-visual.mjs` writes for a new map).
> There, readers tilt the map to see the height (`map.allowTilt`, default on). Add terrain (`terrain.terrain = true`)
> to extrude over real ground. On the Legacy engine the map cannot tilt, so extrusions are seen from straight above.

---

## `outlineConfig`

Polygon outlines.

```ts
{
  outlineType: 'gradient' | 'single-color' | 'none',
  singleColor: string,
  widthStops: WidthStop[],      // [{ zoom, width, position? }]; present even when outlineType = 'none'
  transparency?: number,        // 0–100
  lineCap?: 'butt' | 'round' | 'square',
  lineJoin?: 'bevel' | 'round' | 'miter',
  dashArray?: number[],
  dashEnabled?: boolean
}
```

The dialog writes all eight keys. `outlineType`, `singleColor` and `widthStops` are the ones that matter for a
default layer.

When `outlineType = 'gradient'`, the renderer reuses `fillConfig.selectedProperty` and `fillConfig.gradientStops`.
With extrusion on, polygon outline layers are not added.

---

## `lineConfig`

Line-geometry layers (roads, rivers, networks). Separate from `outlineConfig`, which outlines polygons.

```ts
{
  lineType: 'gradient' | 'rule-based' | 'single-color' | 'none',
  singleColor: string,
  lineWidth: number,            // pixels
  opacity: number,              // 0–1
  lineRules?: LineRule[],
  selectedProperty?: string,
  propertyDescription?: string,
  lineCap?: 'butt' | 'round' | 'square',
  lineJoin?: 'bevel' | 'round' | 'miter',
  dashArray?: number[],
  dashEnabled?: boolean,
  ruleDefaultColor?: string,
  ruleDefaultWidth?: number,
  widthStops?: WidthStop[],
  gradientStops?: GradientStop[],
  minValue?: number,
  maxValue?: number,
  availableProperties?: Array<{ field, description, minValue, maxValue }>,
  showLegend?: boolean,
  showLayerTitle?: boolean,
  showFieldDescription?: boolean,
  showPropertySelector?: boolean
}
```

- `LineRule`: `{ field: string, operator: string, value: string|number, color: string, width?: number, name?: string }`.

---

## `pointConfig`

Point-geometry layers: icons or circles.

```ts
{
  pointType: 'icon' | 'circle' | 'none',

  // Icon mode
  iconField: string,              // Tile property whose value selects the icon
  iconMapping: IconMapping[],     // [{ value, icon, description?, color?, backgroundColor?, size? }]
  defaultIcon: string,
  defaultIconColor: string,
  defaultIconBackgroundColor: string,
  defaultIconSize: number,
  iconTransparency: number,       // 0–100
  backgroundTransparency: number, // 0–100

  // Circle mode
  circleColor: string,
  circleStrokeColor: string,
  circleStrokeWidth: number,
  circleRadius: number,
  circleRules?: Array<{ field, operator, value, color, radius?, strokeWidth?, strokeColor? }>,
  circleRuleField?: string,
  circleRuleDefaultColor?: string,
  pointShape?: string,            // Marker shape refinement of the circle branch (default circle)
  picture?: object,               // Picture marker; preferred over circle/shape when set

  showLegend?: boolean,
  showLayerTitle?: boolean,
  showFieldDescription?: boolean
}
```

`pointType` comes from the catalog style's default (`point-type`). A point entry whose style names none comes back
as `'none'`, as it does from the dialog, and draws nothing until you set `'circle'` or `'icon'`. Check
`pointConfig.pointType` on point layers. Slices for geometry the entry doesn't have are written with their type
`'none'`.

---

## `labelConfig`

```ts
{
  labelType: 'field' | 'none',
  labelField: string,             // Tile property used as the label text
  fontSize: number,               // pixels
  color: string,
  haloColor: string,
  haloWidth: number,
  offsetX: number,
  offsetY: number                 // negative = above the feature
}
```

---

## `visibilityConfig`

```ts
{ minZoom: number, maxZoom: number }   // 0–22
```

---

## `filterConfig`

```ts
{
  filters: Array<{
    field: {
      name: string,               // Tile property
      description: string,
      type: 'text' | 'number' | 'boolean' | 'enum',
      value?: string | number | boolean,
      'allow-blank'?: boolean
    },
    value: string | number | boolean
  }>
}
```

The Nth filter's value can be driven from Power BI through `catalogLayerN.filterN` (N = 1–5).

### Rescale the fill bands when you filter to a sub-area

> **A gradient scaled to the whole layer goes flat when you filter to a small area.** `fillConfig.gradientStops`
> come from the whole layer's range (`availableProperties[].minValue` / `maxValue`). Filter the features down to,
> say, Dorset, and the ramp still spans the national range, so the area collapses into one or two colours.

**Don't rescale automatically; ask first.** When you apply or change a *static* filter on a gradient catalog layer,
ask before touching the bands, e.g. *"Filtering to Dorset: recompute the colour bands for just that area (more local
contrast), or keep the national bands (colours stay comparable with other regions)?"* Keeping the national bands is
a legitimate default.

**If the user opts in,** rebuild `gradientStops` over the filtered range from the entry's **attribute parquet** (the
`parquetUrl` that `catalog-layer.mjs config` returns; search hits say `hasParquet`). Keep the colours and move only
the `value` breakpoints (and `position`s):

1. **Get the filtered range** with DuckDB over the parquet, filtered on the *same* field and values as the layer
   filter. Use the parquet, **not** the PMTiles: the values are in the tiles too, but clipping, zoom levels and MVT
   decoding make that not worth it. The `parquetUrl` is valid when the tool returns it; read it then, don't store it.
2. **Re-distribute the stops** across the new range, reusing the colour list `c[0..N-1]`:
   - *Linear:* `value_i = min + (max − min) · i/(N−1)`.
   - *Quantile* (more differentiation for skewed data such as densities and counts): `value_i =` the `i/(N−1)`
     quantile of the filtered values.
   - Leave `c[i]` unchanged.
3. **Sync the metadata:** set `availableProperties[selectedProperty].minValue/maxValue` to the filtered range so the
   legend and property selector match.

```sql
-- Filtered range for the bands, e.g. Dorset
SELECT min(l14_never_worked_pct) AS lo,
       max(l14_never_worked_pct) AS hi,
       quantile_cont(l14_never_worked_pct, [0,0.25,0.5,0.75,1]) AS breaks
FROM read_parquet('<parquetUrl>')
WHERE LAD25NM IN ('Bournemouth, Christchurch and Poole','Dorset');
-- map `breaks` -> gradientStops[].value, then recompute position
```

> **Only for static, author-time filters.** If the filter is slicer-bound (`filterN` driven by a Power BI field), the
> visible range changes per selection and can't be precomputed. Say so rather than offering to rescale.

---

## `rasterConfig` and `rasterLegend` (value-encoded rasters)

A raster entry's pixels encode a value (`value-in-rgb`), and the visual colours them live from a palette. When
`rasterConfig` is present, the vector blocks are ignored.

```ts
rasterConfig: {
  encoding: 'value-in-rgb',
  valueMin: number,               // Data range the legend spans
  valueMax: number,
  preset: string,                 // Built-in palette: viridis, magma, plasma, inferno, cividis, reds, greens, blues, red-blue, grey
  presets?: string[],             // Palettes the dialog offers for this entry
  gradientStops?: Array<{ value: number, color: string }>,  // Explicit stops; absent = derived from preset
  schemaDefaultStops?: Array<{ value: number, color: string }>,  // The catalog's stops, for "Reset"
  reversed?: boolean,             // Reverse colours (read when stops come from preset)
  classes?: Array<{ value: number, label: string, color: string }>,  // Categorical rasters: named swatches
  opacity: number,                // 0–1
  minValueCutoff: number,         // Pixels below are not drawn
  maxValueCutoff?: number,        // Pixels above are not drawn
  editable?: boolean              // false hides the stop editor in the dialog
},
rasterLegend: { showLegend?: boolean, showLayerTitle?: boolean }   // absent or showLegend false = no legend
```

- **Categorical rasters** (the Natural England habitat maps) carry `classes` from the catalog style's `legend`. The
  legend then shows named swatches (Grassland, Woodland, …) instead of a 1..N gradient bar. The tool copies them.
- **The legend is off by default**, as in the dialog. Set `rasterLegend.showLegend: true` to show one.
- **Raster layer groups** store one `rasterConfig` per variant (below). `rasterLegend` stays at layer level so one
  switch covers every variant.

---

## `boundingBox`

Used for auto-zoom and to skip fetches outside the layer's footprint:

```ts
{ minLon: -180, minLat: -85, maxLon: 180, maxLat: 85 }
```

---

## Data binding (joining tile features to your Power BI data)

> **Want several catalog maps to follow a main map as you pan and zoom?** A catalog layer is static and can't sync on
> its own. See [`synced-catalog-maps.md`](patterns/synced-catalog-maps.md) for the invisible-H3 + field-of-view
> pattern.

To recolour, outline, extrude, show/hide or zoom to catalog features by your model data:

1. Bind your join key column to the `featureRef` role. The well can hold several fields; a layer joins on the first
   unless `config.dataBindingRefField` names another (its queryName, then display name). That lets two catalog
   layers on one map join on different keys.
2. Set `config.dataBindingField` to the **tile feature property** matched against those values. Pass it to
   `catalog-layer.mjs config` as `--bind` (pick one of the search hit's `joinFields`). An unbound layer
   says `'none'`.
3. Check samples from both sides first: values must match after string conversion, including casing, whitespace,
   leading zeros and code format. The `parquetUrl` that `config` returns has every feature's attributes, so you can
   check without loading tiles.
4. Optionally set `hideUnmatchedFeatures: true` to hide features without a row. Existing catalog filters stay active
   and merge with the binding filter.
5. Drive the wrapper properties with conditional formatting (wildcard selector):
   - `catalogLayerN.fillColor`: model-driven fill. It only overrides the tile styling when
     `config.fillConfig.fillType = 'single-color'`. Gradient and rule-based fills keep their catalog styling.
   - `catalogLayerN.outlineColor`: model-driven outlines.
   - `catalogLayerN.extrusionHeight`: model-driven 3D height.
   - `catalogLayerN.visible`: runtime layer control.
   - `catalogLayerN.includeInZoom`: which matched features auto-zoom frames (with `autoZoomToMatched` and
     `zoom.autoZoom`).
6. Use `colorDataField` / `extrusionDataField` only to change which **tile property** drives the catalog's own
   gradient or extrusion. They are not Power BI bindings.

The usual model-driven choropleth over catalog geometry:

1. `node $S/catalog-layer.mjs config <id> --bind <join field>`
2. `config.fillConfig.fillType = 'single-color'`
3. `catalogLayerN.fillColor` conditionally formatted from a measure or a fill rule
4. Optionally `hideUnmatchedFeatures = true` and `autoZoomToMatched = true` with `includeInZoom = 'yes'`

---

## Layer groups & variants

One catalog slot can hold N **variants** (separate tile sources), chosen by zoom or by the reader:

```ts
layerGroup: {
  mode: 'zoom-based' | 'toggle',
  description?: string,
  defaultVariant?: string,        // Variant id the layer opens on (toggle)
  toggleLabel?: string,           // Label of the reader's variant control
  showVariantSelector?: boolean,  // Show the in-map variant picker (dialog default false)
  applyFormattingToAll?: boolean  // Raster groups: one palette for every variant ("Apply changes to all variants")
},
variants: [
  {
    id: 'county',
    label: 'County',
    tilesUrl: 'pmtiles://https://catalog.icon-map.com/…/county.pmtiles',
    layerName: 'county',
    minZoom: 0,
    maxZoom: 8,
    enabled: true,                // false = left out of the group
    // This variant's own styling, FLAT on the variant (not under a `style` key):
    fillConfig?, extrusionConfig?, outlineConfig?, lineConfig?, pointConfig?, labelConfig?, filterConfig?,
    visibilityConfig?,
    rasterConfig?,                // Raster groups: this variant's palette / classes
    parquetUrl?                   // Variants that are each their own geometry set (the habitat grids)
  }
]
```

- `mode: 'zoom-based'`: every enabled variant draws within its own zoom band (e.g. CDC PLACES county, then tract).
  The top-level `tilesUrl` / `layerName` are the first variant's.
- `mode: 'toggle'`: one variant at a time. The visual shows the variant named by the `selectedVariant` wrapper
  property, else `layerGroup.defaultVariant`, else the first enabled one. The top-level slices are the styling of
  the variant it opens on. BESI is a toggle group of 236 species, EEI one of 19 layers, the habitat maps one per
  city.
- **Raster groups** carry a `rasterConfig` per variant. When every variant ships the same palette (BESI),
  `applyFormattingToAll` is `true` and an edit to one palette applies to all. When each variant has its own ramp or
  class table (EEI, habitat maps), it is `false`.
- **Size:** a large group is a large config. BESI with all 236 variants is around 200 KB of JSON in `visual.json`,
  which is the same as the dialog writes. Don't prune variants unless the user wants a subset; set `enabled: false`
  on the ones to hide instead.
- Pick the opening variant with the tool's `styleName` (a variant id), or set `selectedVariant` on the wrapper.

---

## Catalog terrain (DEM entries)

Elevation entries (`types` includes `dem`, e.g. *Icon Map Terrain - Global Ocean & Land (GEBCO)*) are the source of
the map's 3D terrain, or of a hillshade overlay. They are not catalog layers. `catalog-layer.mjs config` returns
them as `powerbiTerrain`, the same properties the visual's DEM picker writes:

```json
"terrain": { "terrain": true, "source": "catalog",
             "catalogTilesUrl": "pmtiles://https://catalog.icon-map.com/standard/bathymetry/bathymetry-terrain.pmtiles",
             "catalogAccessType": "standard", "catalogLayerId": "<entry id>", "catalogLabel": "<entry title>" }
```

- **Leave `terrain.encoding` unset.** For a catalog DEM, the visual reads the encoding (Terrarium or Mapbox) from the
  archive's own metadata. GEBCO is Terrarium. `encoding` only applies to `source: 'custom'`.
- `terrain.catalogPick` is the Format-pane button that opens the picker. Don't write it.
- **Hillshade overlay:** the same `source` / `catalog*` properties on `hillshadeOverlay`, with
  `hillshadeOverlay.hillshade = true` instead of `terrain.terrain`.
- Access works as for layers: `catalogAccessType` picks the token tier, and a standard or premium DEM needs a
  licence that covers it.
- In Icon Map Pro, terrain needs the **Modern** engine (`map.engine = 'maplibre'`).

---

## Encoding the `config` property inside `visual.json`

`config` is a **text** property: the whole `StoredLayerConfig` is JSON-stringified and embedded as one single-quoted
string literal (`'…'`; apostrophes inside are carried raw, as `powerbi-report-author expr encode` writes them).
`build-visual.mjs` does this when you pass the config in `catalogLayers`. Prefer that to hand-escaping.

> ⚠️ The snippet below is **abbreviated to show the encoding only**. A real `config` is the complete object
> `catalog-layer.mjs config` returns.

```json
"catalogLayer1": [{
  "properties": {
    "config":       { "expr": { "Literal": { "Value": "'{\"name\":\"UK Parcels\",\"catalogLayerId\":\"…\",\"tilesUrl\":\"pmtiles://https://catalog.icon-map.com/…/parcels.pmtiles\",\"layerName\":\"parcels\",\"fillConfig\":{…},\"outlineConfig\":{…},\"visibilityConfig\":{\"minZoom\":10,\"maxZoom\":22},\"dataBindingField\":\"none\",\"zIndex\":1}'" } } },
    "visible":      { "expr": { "Literal": { "Value": "'yes'" } } },
    "zIndex":       { "expr": { "Literal": { "Value": "600D" } } }
  }
}],
"catalog": [{
  "properties": {
    "noOfLayers": { "expr": { "Literal": { "Value": "1D" } } }
  }
}]
```

---

## Licence key

Basic-tier entries draw for everyone. Above basic, the catalog API issues a tile token only to a licensed caller.
In Icon Map Pro, the token request carries the licence key from `iconMapProVersion.apikey` if the report has one.
Otherwise it carries the signed-in user's AppSource plan, and the API works out the tier that plan includes. Commercial layers
also pass the key for the commercial container.

`iconMapProVersion.apikey` is the Format pane's *License Key (for non-user based licensing)*. It is for environments
where user-based licensing does not work, such as Power BI Embedded and Publish to Web.

- **Leave it out by default.** With user-based licensing the report needs no key. A key written into the report
  is readable by anyone who has the `.pbip` files.
- **Write it only when the user gives you a key for one of those environments,** and write `apikey` alone. The visual
  stamps `version` and `instanceID` itself.
- **Say so at hand-over** when the report uses standard, premium or commercial layers. Readers need a licence that
  covers the tier, or the layer silently does not draw.

## Required companion settings

| Companion | When |
|-----------|------|
| `map.engine = 'maplibre'` (Modern) | Always for a new map (`build-visual.mjs` writes it). Catalog layers also draw on the Legacy engine, but only with `map.glDataLayer = true`. |
| `iconMapProVersion.apikey` | Only for non-user-based licensing of above-basic layers (see [Licence key](#licence-key)). |
| `terrain.terrain = true` + `terrain.source` | Optional: extrusions over real terrain. A catalog DEM is `source: 'catalog'` ([Catalog terrain](#catalog-terrain-dem-entries)). |
| `zoom.autoZoom = true` | For `autoZoomToMatched` / `includeInZoom` to frame bound features. |

## Reference geometry without a catalog licence

A catalog layer is the tidy way to draw boundaries or infrastructure, but above basic tier it needs a licence. When
there is none, carry the geometry **in the model as WKT rows** instead:

- No licence, no hosting, no network call at render time, and it works on both engines.
- The rows cross-filter and tooltip like any other row.
- `imageWKT` is one role, so on a page that also has image markers, the geometry goes in the **same column** as
  the marker data URIs. The visual routes by content: the WKT layer tests `isWKT()` per row inside a try/catch,
  and the image layer's `isAnImage()` rejects a `LINESTRING`. Rows carrying WKT must leave Size, destination and
  weight null, or `circleCheck` claims them first.
- Colour a line through **`wktFormatting.outlineColor`**, not `fillColor`. A fill does nothing on a LINESTRING. The
  builder binds both from `color`, so one column serves polygons and lines.
- Watch the 32,766-character text limit per cell. Split or simplify anything longer, and check with
  `MAXX(t, LEN(t[geom]))`.

Worked example: a power network demo replaces the Open Infrastructure Map catalog layer with 2,218 OpenStreetMap transmission
line segments (longest geometry 10,764 characters), coloured by voltage band to match the catalog layer's legend.
Attribution travels with it: OpenStreetMap is ODbL, so credit it on the page or in an About panel.

### GeoJSON overlays: reference geometry with no rows and no hosting

The visual stores an **uploaded** GeoJSON overlay as `base64(zlib(text))` in the `geoJSONFileOverlay` object's store
property (`geoJSONFileStore`, then `geoJSONFileStore2` to `geoJSONFileStore5`). So the file can be generated and
embedded straight into the report: no URL, no server, no licence key. It renders on **both** engines, which is
what makes it the right answer when a catalog layer is unavailable.

**Three switches gate it, and every one of them is off (or 1) by default.** Miss any and the overlay silently does
not exist: no error, no empty layer, nothing in the Format pane.

| Property | Default | What it is |
|---|---|---|
| `overlays.geoJSONFile` | `false` | The master toggle, shown as "GeoJSON / Shape / KML File" under **Layer Selection**. It gates every render path. |
| `overlays.geoJSONFileNumberOfLayers` | `1` | How many slots the renderer walks, so slot 2+ is invisible until it is raised. |
| `<slot>.geoJSONFileVisible` | `yes` | Per-slot visibility. |

The pre-flight validator errors on the first two. If an overlay "isn't there", check them before suspecting the file.

Wiring (the build's `geoJsonOverlays` spec key does all of it):
- content plus `geoJSONFileUploadN` and `geoJSONFilenameN` on `geoJSONFileOverlay`;
- visibility, z-index and static styling on `overlays` for slot 1, and on `geoJSONOverlayN` for slots 2-5;
- point styling on `geoJSONOverlayFormattingN`.

Five slots maximum.

Colour per feature by baking **simplestyle** keys into the file (`stroke`, `stroke-width`, `fill`, `fill-opacity`).
The renderer reads them through a coalesce chain before falling back to the layer's static colours. That beats the
three-value rule-based colouring the Format pane offers.

Worked example: a power network demo replaces the Open Infrastructure Map catalog layer with 8,082 OpenStreetMap features
(transmission lines coloured by voltage, substation and power-plant areas, wind turbines) in a 620 KB embedded
overlay, plus a 98 KB counties overlay. Watch the size: the base64 lands in `visual.json`, so simplify geometry and
round coordinates (5 decimal places is about a metre) before embedding.
