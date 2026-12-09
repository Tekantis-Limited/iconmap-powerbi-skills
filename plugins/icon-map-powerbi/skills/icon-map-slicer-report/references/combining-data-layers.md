<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Combining multiple data-bound layers in a single Icon Map Slicer visual

> Mechanics only. For the *decision procedure* — which layers to merge, what to do with two layers of one kind,
> reference layers, tabs — read `fabric-to-powerbi.md` first.

This reference covers the **single-table-with-nulls** model that lets one Icon Map Slicer visual host multiple data-bound layer types simultaneously (circles, lines, WKT shapes, H3 cells, heatmap, images, GeoJSON-joined choropleths, vector tiles). The same approach used by Icon Map Pro applies here — the visual interprets each row by which fields are populated.

> **Read `advanced-tips-from-blogs.md` § "Spatial filtering against static overlays" FIRST.** If the requirement is "click a region to filter points", a single data-bound layer plus `selectShapesWithin` against a static overlay is almost always the right answer. Reach for true multi-data-bound-layer authoring (this reference) only when you genuinely need data-driven boundary colour, measure-bound boundary tooltips, or slicer-controlled boundary visibility.

Source pattern: <https://icon-map.com/documentation/pro/data/combining/> — the same model applies to Icon Map Slicer.

## The Power BI constraint

Power BI does not let a single visual consume multiple unrelated tables from the semantic model unless they can be projected as a single flat table. Icon Map Slicer works within this constraint by **using one data view** and inferring layer membership *per row* from which fields are populated.

Each row's pattern of populated vs. null fields determines which layer that row contributes to.

## The single-table-with-nulls model

Build (or shape, in Power Query / DAX) a single table where each row represents one item to render. Required fields per layer are populated; **all other fields must be `null` / `BLANK()` / unmapped**. If a row matches more than one layer's pattern, the visual chooses based on enabled layers and field precedence — typically the layer with the most-specific match wins.

### Field-presence matrix

`*` = required, `?` = optional, blank = must be null/blank.

| Layer type | category (ID) | Latitude | Longitude | DestLat | DestLong | Size | ColumnHeight | HeatmapWeight | H3Weight | imageWKT | featureRef |
|------------|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Circles | * | * | * |  |  | ? |  |  |  |  |  |
| Circles (clustered) | * | * | * |  |  | ? |  |  |  |  |  |
| 3D Columns | * | * | * |  |  |  | * |  |  |  |  |
| Heatmap | * | * | * |  |  |  |  | * |  |  |  |
| H3/S2/A5 from coordinates | * | * | * |  |  |  |  |  | * |  |  |
| H3/S2/A5 from cell index | * |  |  |  |  |  |  |  | * |  |  |
| Images (markers from URL/data URI) | * | * | * |  |  |  |  |  |  | * |  |
| Lines (origin → destination) | * | * | * | * | * |  |  |  |  |  |  |
| Lines + Circles (combined) | * | * | * | * | * | * |  |  |  |  |  |
| WKT shapes from data | * |  |  |  |  |  |  |  |  | * |  |
| Shapes from GeoJSON / file (data-joined) | * |  |  |  |  |  |  |  |  |  | * |
| Vector tiles (data-joined) | * |  |  |  |  |  |  |  |  |  | * |

`tooltip` (additional tooltip fields) and any time/animation roles do **not** affect which layer a row joins — they're additive.

### Worked example

A clinics dataset shows two kinds of geometry plus point markers:

| ID | Longitude | Latitude | imageWKT | featureRef | Size |
|----|----------:|---------:|---------|------------|-----:|
| Clinic-A | -2.576 | 51.481 | (null) | (null) | 50 |
| Clinic-B | -2.955 | 51.332 | (null) | (null) | 100 |
| HealthArea-1 | (null) | (null) | `POLYGON ((...))` | (null) | (null) |
| LocalAuthArea-1 | (null) | (null) | `POLYGON ((...))` | (null) | (null) |
| GeoJoin-Region-7 | (null) | (null) | (null) | `Region-7` | (null) |

With `circlesConfiguration.includeCircleLayer`, `wktConfiguration.includeWktLayer`, and `geoJsonConfiguration.includeGeoJsonLayerMulti` all `true`, the visual renders:
- Clinic-A and Clinic-B as **circles** (Lat+Long+Size populated, no shape, no featureRef).
- HealthArea-1 and LocalAuthArea-1 as **WKT polygons** (only `imageWKT` populated).
- GeoJoin-Region-7 as a **data-joined file feature** (only `featureRef` populated).

If a stray Lat/Long appeared on the WKT row, that row would no longer match the WKT pattern and the polygon wouldn't render — null hygiene matters.

## How to build the unioned table

The single table is almost never how data lives in the source — you compose it during modelling.

### Pattern 1: `UNION` in Power Query / DAX

For each layer type, build a query that selects the right columns from the relevant source table, fills the unused columns with `null`, then `UNION` all of them. Conform the column list across all branches.

Power Query M sketch:

```m
Circles =
    Table.SelectColumns(Source.Clinics, {"ClinicID", "Longitude", "Latitude", "PatientCount"})
    |> Table.RenameColumns(...)
    |> Table.AddColumn("imageWKT", each null)
    |> Table.AddColumn("featureRef", each null)
    |> Table.AddColumn("DestinationLatitude", each null)
    |> Table.AddColumn("DestinationLongitude", each null);

Polygons =
    Table.SelectColumns(Source.HealthAreas, {"AreaID", "WktGeometry"})
    |> Table.RenameColumns({{"AreaID", "ID"}, {"WktGeometry", "imageWKT"}})
    |> Table.AddColumn("Longitude", each null)
    |> Table.AddColumn("Latitude", each null)
    |> Table.AddColumn("Size", each null)
    |> Table.AddColumn("featureRef", each null)
    |> Table.AddColumn("DestinationLatitude", each null)
    |> Table.AddColumn("DestinationLongitude", each null);

MapData = Table.Combine({Circles, Polygons});
```

The `category` (ID) column needs unique values across the union — prefix per-layer if necessary (`"Clinic-" & ClinicID`, `"Area-" & AreaID`).

### Pattern 2: Calculated table in DAX

```DAX
MapData =
UNION(
    SELECTCOLUMNS(
        Clinics,
        "ID",        "Clinic-" & Clinics[ClinicID],
        "Longitude", Clinics[Longitude],
        "Latitude",  Clinics[Latitude],
        "Size",      Clinics[PatientCount],
        "imageWKT",  BLANK(),
        "featureRef", BLANK(),
        "DestinationLatitude",  BLANK(),
        "DestinationLongitude", BLANK()
    ),
    SELECTCOLUMNS(
        HealthAreas,
        "ID",        "Area-" & HealthAreas[AreaID],
        "Longitude", BLANK(),
        "Latitude",  BLANK(),
        "Size",      BLANK(),
        "imageWKT",  HealthAreas[WktGeometry],
        "featureRef", BLANK(),
        "DestinationLatitude",  BLANK(),
        "DestinationLongitude", BLANK()
    )
)
```

### Pattern 3: Source-side composition (preferred for large data)

For sizeable datasets push the union to SQL/Fabric/Snowflake/Databricks before Power BI imports it. Keeps the model lean and refresh fast.

## Slicer-driven layer control via the same table

Because layer membership is decided per-row at render time, **a Power BI slicer that filters out rows of a particular shape effectively turns that layer off**. Two flavours:

### Direct: a Type column on the unioned table

Add a `Type` column to your unioned table (`"Clinic"`, `"HealthArea"`, `"LocalAuthArea"`). Drop a slicer on `Type`. The user picks which sub-types render. Combinations work naturally.

```
| ID         | Longitude | Latitude | imageWKT     | Size | Type            |
| Clinic-A   | -2.576    | 51.481   | null         | 50   | Clinic          |
| Area-1     | null      | null     | POLYGON(...) | null | HealthArea      |
| Area-2     | null      | null     | POLYGON(...) | null | LocalAuthArea   |
```

Slicer on `Type` = `["Clinic", "HealthArea"]` → clinics + health areas render, local authority areas don't.

### Indirect: a join table for "always show X, optionally Y"

If clinics should always render and the user only chooses between Health Areas vs Local Authority Areas, drive the slicer from a separate options table joined via a bridge table. The slicer table holds the user-facing labels, the bridge maps each label to the rows it should expose, and the unioned data table inherits the filter through the relationship. Set the slicer to **Single Select** so the user picks exactly one polygon type at a time while clinics remain unfiltered.

Sketch:

```
SlicerOptions table:    PolygonChoice ∈ { "Health Areas", "Local Authority Areas" }
Bridge table:           PolygonChoice → Type
                        "Health Areas"           → "HealthArea"
                        "Local Authority Areas"  → "LocalAuthArea"
                        (also rows mapping every choice → "Clinic", so clinics always pass)
MapData table:          rows tagged with Type, joined to Bridge on Type
```

The user clicks "Health Areas" in the slicer → bridge passes only `Type ∈ {"HealthArea","Clinic"}` → clinics + health areas render.

This is the same model the Icon Map Pro combining doc demonstrates with the join table screenshots.

## Choosing layer combinations — guidance for the agent

When a user asks for multiple data layers, ask:

1. **Is the secondary geometry static?** If yes, prefer a static overlay + `selectShapesWithin` (`advanced-tips-from-blogs.md` § Spatial filtering against static overlays). One data-bound layer; no union table needed.
2. **Is the secondary geometry data-driven (colour/tooltip/visibility)?** Then yes, you need the unioned table model in this file.
3. **Are the layer types compatible?** Circles + Lines + WKT shapes is fine. Heatmap + circles competes for the same coordinate space — usually pick one. Vector tiles and GeoJSON data layers can coexist (each has its own configuration group).
4. **Will the unioned table be huge?** Push the union to the source. Don't materialise giant geometry columns into the model — for boundaries, prefer hosted PMTiles + the catalog/vector-tile data layer with `featureRef` joins.
5. **Does each layer need its own slicer behaviour?** Use the join-table pattern above, or separate `Type` filters per layer.

## Common pitfalls

- **Stray non-null values** on rows that should belong to a different layer cause that row to drop out (or render as the wrong layer). Validate column nullability after the union.
- **Duplicate `category` values across layers** cause cross-filter collisions. Prefix the ID per layer (`"Clinic-..."`, `"Area-..."`).
- **Mixing aggregations** — Lat/Long use `Avg`, `Size` uses `Sum`, `imageWKT` uses `Min` or `CountNonNull`. The aggregation choice per role (see `references/data-roles.md`) still applies; use `Avg` of `null` returning `null` to your advantage.
- **Forgetting to enable the layer toggle** for each pattern present in the data — `includeCircleLayer`, `includeWktLayer`, `includeColumnLayer`, `includeLinesLayer`, `includeImageLayer`, `includeHeatmapLayer`, `includeH3Layer`, `includeGeoJsonLayerMulti`, `includeVectorTileLayer`. Rows with no enabled matching layer are silently dropped from rendering.
- **Layer ordering** — set `zIndex` on each layer's configuration to control stacking. Without it, the default order applies (see `references/layer-types.md`).
- **Tooltip fields** get aggregated across all layers — ensure tooltip projections make sense for every row pattern in the union.

## Related references

- `references/advanced-tips-from-blogs.md` § Spatial filtering against static overlays — `selectShapesWithin` (consider this first; it often replaces the need for multi-data-bound layers).
- `references/data-roles.md` — full role definitions and aggregation conventions.
- `references/layer-types.md` — z-index defaults, layer compatibility.
- `references/data-driven-formatting.md` — per-row colour/size/etc. via conditional formatting (works inside the unioned-table pattern).
- `node scripts/catalog.mjs describe <object>` (`geoJsonConfiguration1`, `wktConfiguration`, `circlesConfiguration`, ...) — per-layer property reference.
