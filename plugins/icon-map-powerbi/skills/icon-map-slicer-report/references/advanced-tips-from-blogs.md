<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Advanced Tips from Icon Map Blog Posts

Use this reference to prompt more advanced, creative thinking when configuring Icon Map Slicer or related Icon Map reports. These patterns come from Tekantis blog posts that show less obvious techniques, often combining Power BI modelling, DAX, Power Query, Python, hosted assets, spatial data preparation and map configuration.

This file is intentionally concise. Treat each item as a design prompt, not a full tutorial.

## Spatial filtering against static overlays — the `selectShapesWithin` shortcut

Not from a blog — but the highest-leverage interaction pattern in Icon Map Slicer and the agent's first instinct whenever the user asks for click-region-to-filter behaviour.

Think along these lines when a user asks:
- "Can I click a postcode/region/sales-territory polygon to filter the rest of the report?"
- "Can the user lasso an area on the map and have everything else respond?"
- "Can I use boundaries as a slicer without putting all the geometry into Power BI?"
- "How do I avoid building two data-bound layers when I just need a clickable map?"

Pattern:
- Add the boundary geometry as a *static* overlay (`geoJSONFileOverlay`, `geoJSONOverlay2-5`, `esriOverlay1-5`, vector tile overlay) — the geometry lives in a hosted file or an ArcGIS service, never in the semantic model.
- Add a single data-bound layer (typically circles) for the points/values to filter.
- Set `controls.selectShapesWithin = true`, optionally `selectMode` (`intersect`/`contain`) and a `selectBuffer`.
- Bind `controls.sliceLatitude` / `sliceLongitude` (in the wildcard-selector entry) so the spatial selection broadcasts as a cross-filter.
- Set `drillFilterOtherVisuals: true` on the visual container.

This is "half data-binding": geometry is static, interaction is fully data-bound. Always evaluate this option *before* recommending a true multi-data-bound-layer design — it's an order of magnitude less work to author and avoids bloating the model with boundary geometry.

Reach for true multi-data-bound layers (see `references/combining-data-layers.md`) only when the user genuinely needs data-driven boundary colour, measure-bound tooltips on the boundary, or slicer-controlled boundary visibility.

Properties: `node scripts/catalog.mjs describe controls` (`selectShapesWithin`, `selectMode`, `selectBuffer`, `sliceLatitude`, `sliceLongitude`).

## User-driven and dynamic report behaviour

### User-driven format rules
Blog: https://www.icon-map.com/blog/user-driven-format-rules.html

Let report users influence conditional formatting thresholds or rules from slicers or disconnected tables, instead of hard-coding visual formatting.

Think along these lines when a user asks:
- “Can the user choose the thresholds?”
- “Can the colour rules be interactive?”
- “Can business users control the map styling?”

Pattern:
- Create a disconnected parameter/rules table.
- Use slicers to select rule values.
- Create DAX measures that output colour, size, opacity or category values.
- Bind these measures to Icon Map formatting fields or conditional formatting.

### User-selectable background maps
Blog: https://www.icon-map.com/blog/backgroundmap-selector.html

Allow report users to switch basemaps at runtime by storing map style names and style URLs in the semantic model, then using a slicer to select the active style.

Think along these lines when a user asks:
- “Can users choose the background map?”
- “Can I switch between satellite, light, dark or custom basemaps?”
- “Can the map style be controlled by the report?”

Pattern:
- Load available map styles into a table.
- Let the user select a style with a slicer.
- Use the selected style URL in the map/vector tile style setting.
- Keep the basemap choice inside the report UX rather than requiring visual edit mode.

## Dynamic styling and legends

### Shared gradient colour logic for map and legend
Blog: https://www.icon-map.com/blog/multi-stop-gradient-colour-schemes-power-bi-icon-map-conditional-formatting.html

Avoid mismatches between map colours and legends by driving both from the same stops table and DAX logic.

Think along these lines when a user asks:
- “Why does my legend not match the map?”
- “How do I create a custom colour ramp?”
- “Can I make a multi-stop choropleth gradient?”

Pattern:
- Create a disconnected colour stops table.
- Use DAX to interpolate or select colours from the same stops.
- Use the same logic for map fill colours and SVG/custom legend output.
- Prefer one shared colour definition rather than separately configured visual and legend colours.

### SVG markers and wedge diagrams
Blog: https://www.icon-map.com/blog/telecoms-cells.html

Generate SVG dynamically with DAX to represent multiple KPIs, directional coverage, sectors, categories or status values inside a single point marker.

Think along these lines when a user asks:
- “Can each point show several values?”
- “Can I show sectors or directional coverage?”
- “Can markers be mini charts?”

Pattern:
- Build SVG strings in DAX.
- Use measures or DAX user-defined functions to generate reusable shapes.
- Encode KPI values as wedge size, colour, opacity or rotation.
- Use image/SVG marker capabilities to place the generated SVG on the map.
- If implementation detail is needed, read `references/svg-marker-functions.md`.

## Spatial analysis inside Power BI

### Circular buffer zones around points
Blog: https://www.icon-map.com/blog/circular-buffer-zones-around-points-icon-map.html

Use circles or generated geometries to show fixed-distance zones around stores, assets, service points or incidents.

Think along these lines when a user asks:
- “Can I draw a 5 km radius around each location?”
- “Can I show customers within a distance of a site?”
- “Can I create simple catchment areas without GIS software?”

Pattern:
- Use circle layers for simple distance visualisation.
- Use configurable radius values where possible.
- Consider disconnected parameters if users should choose the radius.
- Use this for straight-line distance awareness, not road-network travel time.

### Drive-time and isochrone polygons
Blogs:
- https://www.icon-map.com/blog/firestation-response-times.html
- https://www.icon-map.com/blog/an-introduction-to-our-new-geocoding-tools.html

Use a routing/isochrone API (Azure Maps Route Range, Mapbox Isochrone, HERE Isoline, OpenRouteService, Valhalla, OSRM, geoapify, or any equivalent) to generate travel-time polygons during data preparation, then render them as WKT/polygon layers.

Think along these lines when a user asks:
- “Who is within 15 minutes?”
- “Can I show service coverage?”
- “Can I compare catchments by travel time rather than radius?”

Pattern:
- Generate isochrones outside the visual via an API call (Azure Maps Route Range, Mapbox Isochrone, OpenRouteService, Valhalla, etc.) — typically from Power Query M, Python, or another preparation layer.
- Store the resulting polygon geometry in the dataset.
- Render as WKT/polygon layers.
- Use slicers for travel mode, time bands, site type or scenario.

### Routes along roads
Blog: https://www.icon-map.com/blog/routes-by-road.html

Use a routing API to generate road-following lines, rather than drawing straight origin-destination lines.

Think along these lines when a user asks:
- “Can routes follow roads?”
- “Can I map actual vehicle journeys?”
- “Can I show planned routes rather than straight lines?”

Pattern:
- Call a routing API, such as Azure Maps, during data preparation.
- Convert returned route geometry to WKT or GeoJSON.
- Render the geometry as a line/WKT layer.
- Simplify or reduce coordinate precision if needed for Power BI field limits.

## Large or complex geography

### PMTiles for large static boundaries or reference layers
Blog: https://www.icon-map.com/blog/creating-pmtiles.html

Convert large GeoJSON/shapefile boundary datasets into PMTiles/vector tiles so the report references a tiled asset rather than loading all geometry into the dataset.

Think along these lines when a user asks:
- “My boundary file is too large.”
- “Can I show detailed geography without bloating the model?”
- “How do I make large reference layers perform well?”

Pattern:
- Prefer the `freestiler` Python package when generating PMTiles from common geospatial sources.
- Convert source geography into vector tiles/PMTiles.
- Ask the user for an Azure Blob Storage account, S3 bucket, or other HTTPS-accessible storage location where the generated `.pmtiles` file can be hosted.
- Ensure hosted files have suitable CORS settings for Power BI.
- Add the hosted PMTiles file as a vector tile/reference layer.
- Keep attributes needed for filtering in the dataset, keep heavy geometry outside it.

Agent guidance:
- If the user provides source geography and wants a one-off transformation, generate the PMTiles file during the session using Python if possible.
- Do not assume you can publish the file. Ask for the target storage account/bucket/container and access method if upload is required.
- If no storage destination is available, return the `.pmtiles` file and explain that it needs to be hosted over HTTPS before Power BI can use it reliably.

### Overture Maps, DuckDB and GeoParquet
Blog: https://www.icon-map.com/blog/overturedata-duckdb.html

Use DuckDB and spatial extensions to read cloud-native geospatial data, filter it, simplify it, and convert it to WKT or another Icon Map compatible format.

Think along these lines when a user asks:
- “Can I use Overture Maps data?”
- “How do I get GeoParquet into Power BI?”
- “Can I prepare spatial data without a full GIS stack?”

Pattern:
- Use DuckDB with spatial and HTTPFS extensions.
- Read GeoParquet directly from cloud storage.
- Filter early to the area/theme needed.
- Convert geometry to WKT, GeoJSON or another suitable output.
- Simplify geometry before loading into Power BI.

Important Power BI warning:
- DuckDB inside Power Query may work in Power BI Desktop, but it is not usually suitable for Power BI Service refresh unless a gateway server is configured with the required driver and dependencies.
- For production refresh in the Service, prefer Fabric, SQL, Databricks, a proper ETL pipeline, or pre-generated files where possible.
- DuckDB is still an excellent agent-side pattern for one-off transformations during a ChatGPT/Claude-style session. In that case, use DuckDB from Python, generate the transformed output once, then hand back CSV, Parquet, GeoJSON, WKT or PMTiles.

Agent setup guidance:
- If using Python, install DuckDB in the execution environment:
  - `pip install duckdb`
- If spatial or remote file access is needed, install and load DuckDB extensions:
  - `INSTALL spatial; LOAD spatial;`
  - `INSTALL httpfs; LOAD httpfs;`
- Use Python DuckDB for one-off conversions when the result can be saved and reused, rather than requiring Power BI to repeat the transformation at refresh time.

### Power BI WKT string length and geometry simplification
Blog: https://www.icon-map.com/blog/overturedata-duckdb.html

When WKT geometries are too large for Power BI, simplify them and ensure string columns are cast wide enough before import.

Think along these lines when a user asks:
- “My polygons are truncated.”
- “Why is my WKT not rendering?”
- “How can I reduce geometry size?”

Pattern:
- Use spatial simplification, ideally preserving topology.
- Reduce coordinate precision where acceptable.
- Cast WKT output to a sufficiently wide text type before loading.
- Prefer vector tiles/PMTiles if geometry remains too large.

## External map assets and services

### Azure Blob Storage with CORS for map assets
Blog: https://www.icon-map.com/blog/hosting-with-cors.html

Host GeoJSON, PMTiles, images and other map assets in Azure Blob Storage with CORS configured so Power BI’s sandboxed visual can fetch them.

Think along these lines when a user asks:
- “Where should I host my GeoJSON?”
- “Why does my image or reference layer not load?”
- “Do I need CORS for hosted map files?”

Pattern:
- Host files in a stable HTTPS-accessible location.
- Configure CORS to allow requests from Power BI contexts.
- Ensure correct content types where possible.
- Use hosted assets for reusable reference layers, icons, images and tile files.

### WMS overlays
Blog: https://www.icon-map.com/blog/meteomatics-wms.html

Use WMS layers to add external contextual overlays such as weather, radar, environmental data or other GIS services.

Think along these lines when a user asks:
- “Can I overlay weather data?”
- “Can I use our WMS service?”
- “Can I combine Power BI points with live map service layers?”

Pattern:
- Configure WMS URL, layer name, version and parameters carefully.
- Check authentication method, token-in-URL may be required for some services.
- Use WMS for contextual background/overlay data, not usually for row-level Power BI filtering.
- Confirm coordinate reference system and WMS version compatibility.

## Indoor, specialist and non-standard maps

### Indoor mapping from OpenStreetMap
Blog: https://www.icon-map.com/blog/osm-indoors.html

Extract indoor features from OpenStreetMap and render them with WKT polygons, levels/floors and slicer-driven filtering.

Think along these lines when a user asks:
- “Can I map inside buildings?”
- “Can I show floors or indoor spaces?”
- “Can Icon Map be used for a digital twin?”

Pattern:
- Extract building/indoor geometry from OSM, commonly via Overpass.
- Convert geometry to WKT.
- Include level/floor attributes for filtering.
- Use slicers to switch floors.
- Use zoom-dependent styling or reference layers for detail management.

### Image, raster and non-standard backgrounds
Related blogs:
- https://www.icon-map.com/blog/30-day-map-challenge-day-9-analog.html
- https://www.icon-map.com/blog/30-day-map-challenge-day-29-raster.html
- https://www.icon-map.com/blog/30-day-map-challenge-day-18-out-of-this-world.html

Icon Map Slicer can be used creatively with raster overlays, images, COG/GeoTIFF-style imagery, scanned maps, drone imagery, satellite imagery or even non-Earth backgrounds.

Think along these lines when a user asks:
- “Can I overlay a scanned map?”
- “Can I show drone imagery?”
- “Can this work with non-standard map imagery?”

Pattern:
- Use raster/image overlay capabilities where the imagery is georeferenced or can be aligned.
- Host imagery somewhere accessible with correct CORS.
- Combine raster context with Power BI data layers.
- Consider whether a static image background, raster tiles or COG-style approach is most appropriate.

## Data preparation and enrichment

### Geocoding in Power Query
Blog: https://www.icon-map.com/blog/geocoding-with-powerquery.html

Geocode addresses before they reach the visual, rather than expecting the map visual to geocode dynamically.

Think along these lines when a user asks:
- “I only have addresses, not coordinates.”
- “Can Icon Map geocode my data?”
- “How should I convert postcodes or addresses to lat/long?”

Pattern:
- Use Power Query (built-in geocoding), or call a geocoding API (Azure Maps Search, Google Geocoding, Mapbox Geocoding, HERE Geocoding, Nominatim/OSM, geoapify, or any equivalent).
- Store latitude and longitude in the dataset.
- Cache/enrich during refresh, not per visual render.
- Check API limits, privacy and refresh implications.

### Star schema and map visuals
Blog: https://www.icon-map.com/blog/starschema-hierarchies.html

Do not assume map reports need a single flat table. Use proper fact/dimension modelling where appropriate, with geometry or location attributes in dimensions and measures in fact tables.

Think along these lines when a user asks:
- “Can Icon Map work with a star schema?”
- “Where should lat/long or WKT live?”
- “Do I need to flatten my model?”

Pattern:
- Keep stable location attributes in dimensions.
- Keep transactional values in fact tables.
- Use relationships and measures to drive map size, colour and tooltips.
- Ensure the category/ID used by the map resolves to the intended grain.

## General advanced-design heuristics

When answering advanced Icon Map Slicer questions, consider whether the right answer involves one or more of these moves:

- Move heavy spatial processing out of the visual and into Power Query, DuckDB, Fabric, SQL, Python, or any preparation layer that can call the relevant APIs (routing, isochrone, geocoding, tiling, etc.).
- Store user choices in disconnected Power BI tables, then use DAX measures to drive visual behaviour.
- Use hosted assets, such as PMTiles, GeoJSON, SVGs or images, where geometry or media is too large or reusable.
- Use API calls at refresh/preparation time, not interactive render time, for geocoding, routing and isochrones.
- Use WKT/GeoJSON for data-driven geometry, but use reference layers, vector tiles or WMS for contextual geography.
- Use generated SVG when a point marker needs to become a small, data-driven graphic.
- Use slicers and report parameters to turn hidden visual settings into report-level user controls.
