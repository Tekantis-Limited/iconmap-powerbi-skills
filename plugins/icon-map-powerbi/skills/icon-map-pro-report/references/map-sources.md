<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Icon Map Pro — Map Source Reference

The base map is selected via `background.mapSource` (string enum). Most sources require additional `background` properties and/or an API key in the `apiKeys` group. Most sources also offer a `*Language` enum.

API keys live in **two places**, depending on the source:
- The legacy `background.*APIKey` properties (`background.mapboxAPIKey`, `background.googleMapsAPIKey`, etc.).
- The dedicated `apiKeys` object group (preferred — single place to manage all keys; `catalog.mjs describe apiKeys`).

The visual reads whichever is populated. ArcGIS sign-in lives in `arcGISAuthentication` (`catalog.mjs describe
arcGISAuthentication`).

**Which sources draw depends on the visual and, in Icon Map Pro, on its map engine (Modern or Legacy):**

## Quick table

| `mapSource` value | Source | API key required | Pro Modern | Pro Legacy | Slicer | Notes |
|-------------------|--------|------------------|------------|------------|--------|-------|
| `iconMap` | Tekantis / Icon Map (default) | Optional (free tier) | yes | yes | yes | Best Tekantis integration; supports building extrusion |
| `none` | No base map | No | yes | yes | yes | For purely data-driven views (WKT, indoor) |
| `esri` | Esri / ArcGIS | Yes (key or sign-in) | yes | yes | yes | ArcGIS Online styles, OSM via ArcGIS, custom styles, web maps |
| `azureMaps` | Microsoft Azure Maps | Yes (key or AAD) | yes | yes | list only | Road, dark gray, imagery |
| `mappable` | Mappable | Yes | yes | yes | list only | `mappableMap` = `map` or `driving` |
| `ordnanceSurvey` | Ordnance Survey (UK) | Yes | yes | yes | list only | EPSG:3857 or EPSG:27700 (British National Grid) |
| `wms` | OGC WMS service | No (usually) | yes | yes | list only | Configured via `overlays.wmsURL`, `wmsLayer`, `wmsCRS`, `wmsFormat` |
| `raster` | Custom raster tiles (XYZ) | No | yes | yes | yes | Bring your own tile URL |
| `vector` | Custom vector tiles (PBF) | No | yes | yes | yes | Bring your own vector tile URL |
| `googleMaps` | Google Maps | Yes | **no** | yes | no | Roadmap, satellite, hybrid, terrain |
| `mapbox` | Mapbox | Yes | **no** | yes | no | Custom Mapbox Studio styles supported |
| `mapTiler` | MapTiler | Yes | **no** | yes | no | 12 tilesets, multi-language |
| `image` | Static image | No | **no** | yes | no | Floor plans, schematics — bounds set via `map` |

"list only" means the Slicer draws that source only as an entry of a **basemap list** (`basemaps.config`, which needs
the new-map marker `map.engineFirstSeenEmpty: true`); set in `background.mapSource` directly it draws nothing. The
list's JSON is in `gotchas.md` § Basemap list; Pro's Modern engine reads the same list.

**3D terrain is not a basemap property.** It is the `terrain` object (`terrain.terrain: true`, `terrain.source`
`mapterhorn|iconmap|iconmap2|custom|catalog`, `terrain.exaggeration`), with `hillshadeOverlay`, `sky` and `light`
beside it, and it works over any basemap the map draws. In Pro it needs the Modern engine. A catalog DEM
(`terrain.source: 'catalog'`) reads its encoding from the PMTiles archive, so leave `terrain.encoding` alone for it;
`encoding` (`terrarium|mapbox|arcgis|greyscale`) applies to a `custom` DEM URL.

---

## `iconMap` (default)

```json
"background": [{ "properties": {
  "mapSource":   { "expr": { "Literal": { "Value": "'iconMap'" } } },
  "iconMapStyle":{ "expr": { "Literal": { "Value": "'{\"url\":\"https://styles.iconmappro.com/styles/standard.json\",\"attribution\":\"...\",\"landuse\":\"true\",\"pois\":\"true\"}'" } } },
  "iconMapLanguage":             { "expr": { "Literal": { "Value": "'en'" } } },
  "iconmapShowBuildings":        { "expr": { "Literal": { "Value": "true" } } },
  "iconmapExtrudeBuildings":     { "expr": { "Literal": { "Value": "false" } } },
  "iconmapShowPOIs":             { "expr": { "Literal": { "Value": "true" } } },
  "iconmapShowPlaces":           { "expr": { "Literal": { "Value": "true" } } },
  "iconmapShowLandUse":          { "expr": { "Literal": { "Value": "true" } } },
  "iconmapShowBoundaries":       { "expr": { "Literal": { "Value": "true" } } },
  "iconMapShowTransportation":   { "expr": { "Literal": { "Value": "true" } } },
  "iconMapShowLabels":           { "expr": { "Literal": { "Value": "true" } } }
}}]
```

`iconMapStyle` is a JSON-encoded string (note the escaped quotes) with:

| Key | Description |
|-----|-------------|
| `url` | MapLibre style JSON URL |
| `attribution` | Attribution HTML displayed bottom-right |
| `multilanguage` | `"true"` to use multilanguage label variant |
| `buildingheight` | `"true"` to enable height-aware buildings |
| `landuse` | `"true"` to render land-use polygons |
| `pois` | `"true"` to render POIs |

The Icon Map styles are listed in `https://styles.iconmappro.com/styles/styles.json` (entries with `"type":
"background"`): `node scripts/basemap-style.mjs list` prints their ids, names and whether each is light, dark or
imagery. Standard, Light, Positron, DataViz, Dark and Dark Matter suit most reports; the Satellite styles are imagery.

Pair with the `terrain` and `hillshadeOverlay` objects for 3D (see the note under the quick table).

### Basemap list and branded styles

On a map stamped as new (`map.engineFirstSeenEmpty: true`, written by `build-visual.mjs`) on the Modern engine, the basemap comes from
the **basemap list** in `basemaps.config` once one is saved, and `background.mapSource` with its provider fields is
ignored on that map. The list's JSON is in `gotchas.md` § Basemap list. An entry can carry the Format-pane style
editor's **patch**: recolored layers, hidden layers, changed zoom ranges. `scripts/basemap-style.mjs` writes such an
entry from an Icon Map style and the report theme (`"basemap": { "config": "basemap.json" }` in the spec), so the
basemap matches the brand: `patterns/branded-basemaps.md`. `iconMapOverrideWaterColor` (water and land colors only)
is the blunt alternative for a map without a list.

---

## `none`

```json
"mapSource": { "expr": { "Literal": { "Value": "'none'" } } }
```

No base map renders. Useful for indoor floor plans (combine with `mapSource: 'image'`) or pure WKT visualisations.

---

## `azureMaps`

```json
"background": [{ "properties": {
  "mapSource":                  { "expr": { "Literal": { "Value": "'azureMaps'" } } },
  "azureMapsStyle":             { "expr": { "Literal": { "Value": "'microsoft.base.road'" } } },
  "azureMapsLabels":            { "expr": { "Literal": { "Value": "'microsoft.base.hybrid.road'" } } },
  "azureMapsHillShade":         { "expr": { "Literal": { "Value": "false" } } },
  "azureMapsAuthenticationType":{ "expr": { "Literal": { "Value": "'subscriptionKey'" } } },
  "azureMapsAPIKey":            { "expr": { "Literal": { "Value": "'YOUR_KEY'" } } },
  "azureMapsLanguage":          { "expr": { "Literal": { "Value": "'en-GB'" } } }
}}]
```

| `azureMapsStyle` | Description |
|------------------|-------------|
| `microsoft.base.road` | Standard road map |
| `microsoft.base.darkgrey` | Dark grey |
| `microsoft.imagery` | Satellite imagery |

| `azureMapsLabels` | Description |
|-------------------|-------------|
| `none` | No labels overlay |
| `microsoft.base.hybrid.road` | Roads, boundaries, labels |
| `microsoft.base.labels.road` | Labels only |

| `azureMapsAuthenticationType` | Description |
|-------------------------------|-------------|
| `anonymous` | Public access |
| `subscriptionKey` | Use `azureMapsAPIKey` |

For AAD (Entra ID) authentication, set `azureMapsClientID` in `background`.

---

## `googleMaps`

```json
"background": [{ "properties": {
  "mapSource":         { "expr": { "Literal": { "Value": "'googleMaps'" } } },
  "googleMapsSource":  { "expr": { "Literal": { "Value": "'roadmap'" } } },
  "googleMapsAPIKey":  { "expr": { "Literal": { "Value": "'YOUR_KEY'" } } }
}}]
```

| `googleMapsSource` | Description |
|-------------------|-------------|
| `roadmap` | Standard road map |
| `satellite` | Satellite imagery |
| `hybrid` | Satellite + roads |
| `terrain` | Terrain / topographic |

---

## `mapbox`

```json
"background": [{ "properties": {
  "mapSource":       { "expr": { "Literal": { "Value": "'mapbox'" } } },
  "mapboxSource":    { "expr": { "Literal": { "Value": "'mapboxStudio'" } } },
  "mapboxStyleURL":  { "expr": { "Literal": { "Value": "'mapbox://styles/mapbox/streets-v12'" } } },
  "mapboxAPIKey":    { "expr": { "Literal": { "Value": "'pk.YOUR_KEY'" } } },
  "mapboxRemoveLabels": { "expr": { "Literal": { "Value": "false" } } }
}}]
```

| `mapboxSource` | Description |
|---------------|-------------|
| `raster` | Mapbox raster tiles |
| `vector` | Mapbox vector tiles |
| `mapboxStudio` | Custom Mapbox Studio style (provide `mapboxStyleURL`) |

`mapboxStyle` is a legacy property accepting an inline style JSON. Prefer `mapboxStyleURL`.

---

## `mapTiler`

```json
"background": [{ "properties": {
  "mapSource":         { "expr": { "Literal": { "Value": "'mapTiler'" } } },
  "mapTilerSource":    { "expr": { "Literal": { "Value": "'standard'" } } },
  "mapTilerTileset":   { "expr": { "Literal": { "Value": "'streets'" } } },
  "mapTilerLanguage":  { "expr": { "Literal": { "Value": "'ENGLISH'" } } },
  "mapTilerAPIKey":    { "expr": { "Literal": { "Value": "'YOUR_KEY'" } } }
}}]
```

| `mapTilerSource` | Description |
|------------------|-------------|
| `standard` | Standard tilesets |
| `customTiles` | Use `mapTilerTilesetId` for a self-hosted tileset |

`mapTilerTileset` values: `backdrop`, `basic`, `bright`, `dataviz`, `ocean`, `openStreetMap`, `outdoor`, `satellite`, `streets`, `toner`, `topo`, `winter`.

`mapTilerLanguage` accepts MapTiler language enums (AUTO, ALBANIAN, … WELSH — see `capabilities.json` for the full ~60-language list).

---

## `ordnanceSurvey` (UK)

```json
"background": [{ "properties": {
  "mapSource":               { "expr": { "Literal": { "Value": "'ordnanceSurvey'" } } },
  "ordnanceSurveySource":    { "expr": { "Literal": { "Value": "'road'" } } },
  "ordnanceSurveyProjection":{ "expr": { "Literal": { "Value": "'EPSG3857'" } } },
  "ordnanceSurveyAPIKey":    { "expr": { "Literal": { "Value": "'YOUR_KEY'" } } }
}}]
```

| `ordnanceSurveySource` | Description |
|------------------------|-------------|
| `road` | Standard road map |
| `outdoor` | Outdoor / leisure |
| `light` | Light / minimal |
| `vector` | Vector tiles |

| `ordnanceSurveyProjection` | Description |
|----------------------------|-------------|
| `EPSG3857` | Web Mercator (compatible with other layers) |
| `EPSG27700` | British National Grid (highest accuracy in UK) |

---

## `esri` (ArcGIS)

```json
"background": [{ "properties": {
  "mapSource":         { "expr": { "Literal": { "Value": "'esri'" } } },
  "esriSource":        { "expr": { "Literal": { "Value": "'arcGIS'" } } },
  "esriArcGISStyle":   { "expr": { "Literal": { "Value": "'arcgis/streets'" } } },
  "esriLanguage":      { "expr": { "Literal": { "Value": "'global'" } } },
  "esriAPIKey":        { "expr": { "Literal": { "Value": "'YOUR_KEY'" } } }
}}]
```

| `esriSource` | Description |
|--------------|-------------|
| `arcGIS` | ArcGIS Online basemaps (use `esriArcGISStyle`) |
| `osm` | OSM via ArcGIS (use `esriOSMStyle`) |
| `custom` | Custom ArcGIS vector style (use `esriCustomStyleURL`) |
| `customURL` | Tiled basemap URL |
| `webmap` | An ArcGIS web map (use `esriWebMap`; `esriBrowseWebMap` opens the picker). Pro only in `background.*`; the Slicer takes a web map as a basemap-list entry |

ArcGIS styles (`esriArcGISStyle`): `arcgis/outdoor`, `arcgis/community`, `arcgis/navigation`, `arcgis/streets`, `arcgis/streets-relief`, `arcgis/imagery`, `arcgis/oceans`, `arcgis/topographic`, `arcgis/light-gray`, `arcgis/dark-gray`, `arcgis/human-geography`, `arcgis/charted-territory`, `arcgis/nova`.

OSM via ArcGIS (`esriOSMStyle`): `osm/standard`, `osm/navigation`, `osm/streets`, `osm/blueprint`.

For sign-in (API key, client id + secret, username and password, or Sign in with ArcGIS) set the
`arcGISAuthentication` object group (`catalog.mjs describe arcGISAuthentication`). Content Esri owns, its basemap
styles included, is not drawn without an ArcGIS credential.

---

## `raster` (custom XYZ tiles)

```json
"background": [{ "properties": {
  "mapSource":      { "expr": { "Literal": { "Value": "'raster'" } } },
  "rasterTilesURL": { "expr": { "Literal": { "Value": "'https://tile.openstreetmap.org/{z}/{x}/{y}.png'" } } },
  "grayscale":      { "expr": { "Literal": { "Value": "0D" } } },
  "transparency":   { "expr": { "Literal": { "Value": "0D" } } }
}}]
```

Standard `{z}/{x}/{y}` URL templating. `grayscale` (0–100) converts to monochrome; `transparency` (0–100) fades the base map.

The `openStreetMapSource` property (enum `standard` / `humanitarian` / `opentopomap`) is a legacy quick-pick — equivalent to `raster` with a preset URL.

---

## `vector` (custom vector tiles)

```json
"background": [{ "properties": {
  "mapSource":       { "expr": { "Literal": { "Value": "'vector'" } } },
  "vectorTilesURL":  { "expr": { "Literal": { "Value": "'https://example.com/tiles/{z}/{x}/{y}.pbf'" } } }
}}]
```

For self-hosted MVT/PBF vector tiles.

---

## `wms` (OGC WMS)

```json
"background": [{ "properties": {
  "mapSource": { "expr": { "Literal": { "Value": "'wms'" } } }
}}],
"overlays":   [{ "properties": {
  "wmsURL":     { "expr": { "Literal": { "Value": "'https://ows.example.com/geoserver/wms'" } } },
  "wmsLayer":   { "expr": { "Literal": { "Value": "'topp:states'" } } },
  "wmsCRS":     { "expr": { "Literal": { "Value": "'EPSG:3857'" } } },
  "wmsFormat":  { "expr": { "Literal": { "Value": "'image/png'" } } },
  "wmsManual":  { "expr": { "Literal": { "Value": "true" } } }
}}]
```

The WMS endpoint, layer, projection and image format are set under `overlays` (not `background`). When `wmsManual = true` you provide them; otherwise the visual can fetch GetCapabilities and present a picker.

---

## `image` (static image base)

```json
"background": [{ "properties": {
  "mapSource":              { "expr": { "Literal": { "Value": "'image'" } } },
  "imageSource":            { "expr": { "Literal": { "Value": "'https://example.com/floorplan.png'" } } },
  "imageFileUploadButton":  { "expr": { "Literal": { "Value": "true" } } }
}}],
"map": [{ "properties": {
  "limitMap":           { "expr": { "Literal": { "Value": "true" } } },
  "westBoundLongitude": { "expr": { "Literal": { "Value": "-0.01D" } } },
  "eastBoundLongitude": { "expr": { "Literal": { "Value": " 0.01D" } } },
  "northBoundLatitude": { "expr": { "Literal": { "Value": " 0.01D" } } },
  "southBoundLatitude": { "expr": { "Literal": { "Value": "-0.01D" } } }
}}]
```

A static image used as the base (Icon Map Pro on the Legacy engine only). Constrain user panning with `map.limitMap` + the four bound properties so the image fills the visible area. For uploaded files, `imageFileUploadButton = true` exposes the upload UI in edit mode (the binary is then stored in the `backgroundImage` group — `catalog.mjs describe backgroundImage`).

---

## `mappable`

```json
"background": [{ "properties": {
  "mapSource":   { "expr": { "Literal": { "Value": "'mappable'" } } },
  "mappableMap": { "expr": { "Literal": { "Value": "'map'" } } },
  "mappableLang":{ "expr": { "Literal": { "Value": "'en'" } } }
}}]
```

| `mappableMap` | Description |
|---------------|-------------|
| `map` | Standard street map |
| `driving` | Driving / navigation view |

Mappable requires a key set via the `apiKeys.mappable` property.

---

## Common background tuning (any source)

```json
"background": [{ "properties": {
  "grayscale":                  { "expr": { "Literal": { "Value": "0D" } } },
  "transparency":               { "expr": { "Literal": { "Value": "0D" } } },
  "iconMapOverrideWaterColor":  { "expr": { "Literal": { "Value": "false" } } },
  "iconMapWaterColor":          { "solid": { "color": { "expr": { "Literal": { "Value": "'#A3CEDA'" } } } } },
  "iconMapBackgroundColor":     { "solid": { "color": { "expr": { "Literal": { "Value": "'#F2F2F2'" } } } } }
}}]
```

Use `grayscale` (0–100) and `transparency` (0–100) to mute the base map so your data layers pop. The water/background colour overrides only apply when `mapSource = 'iconMap'`.

## Showing or hiding the in-canvas map source selector

`background.showSelector` (bool, shown as "Show basemap selector") — set `true` to give readers a basemap picker on the
map. With a basemap list (`basemaps.config`) it switches between the list's entries. Default `false`.
