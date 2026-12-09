<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Semantic model for a map report

> Read when preparing data or when a card shows 0 / a column is "not found" in Desktop.

## What the scaffold writes

`new-report.mjs` produces a TMDL model with one import table per CSV:

```
table substations_lv
	lineageTag: <guid>
	measure Substations = COUNTROWS ( substations_lv )
	column lat
		dataType: double
		formatString: 0.000000
		dataCategory: Latitude
		summarizeBy: none
		sourceColumn: lat
	...
	partition substations_lv = m
		mode: import
		source =
				let
				    Source = Csv.Document(File.Contents(DataFolder & "substations_lv.csv"), [Delimiter=",", Columns=17, Encoding=65001, QuoteStyle=QuoteStyle.Csv]),
				    Headers = Table.PromoteHeaders(Source, [PromoteAllScalars=true]),
				    Typed = Table.TransformColumnTypes(Headers, {{"lat", type number}, ...})
				in
				    Typed
```

plus `expressions.tmdl` with `DataFolder` (a text parameter ending in `\`) and `model.tmdl` with a `ref table` per
table. On first open Desktop needs one refresh; save afterwards so `.pbi/cache.abf` holds the data.

## Preparing the CSVs

- UTF-8 with BOM, comma-separated, header row. Headers become column names and `sourceColumn`s — use short
  snake_case names and keep them stable.
- One row per feature the map draws; a unique id column (the `category` role).
- `lat`, `lon` as decimal degrees; a `wkt` column for polygons/lines (`POLYGON((lon lat, ...))`, WGS84);
  simplify big polygons (0.002° ≈ 200 m) — a 31-county file is 800 KB, fine; a 3,000-ward file is not.
- A `color` column of `#rrggbb` per row for anything colour-coded. Computing colour in pandas keeps the DAX trivial
  and the legend predictable.
- A `size` column when circles should be uniform (Size is required for circles).
- Numbers that must not be summed (ids, years, codes) get `summarizeBy: none` by naming them in `"key"` or by
  overriding `"types"` to `string`.
- Row counts: the visual's default window is 30,000 rows. A page can show more with `map.dataMaxRows`, but a
  table of 100k+ points is better pre-aggregated (H3 cells, or a page slicer such as county) — the meter-status page
  in a power network build carries 109,629 rows and relies on a single-select time slicer to show 8,433 at once.

## Measures

Define them in the spec (`tables[].measures`); they land in the table's TMDL. Patterns that recur:

```
Substations   = COUNTROWS ( substations_lv )
Constrained % = DIVIDE ( SUM ( substations_lv[constrained] ), COUNTROWS ( substations_lv ) )
Exhausted by 2030 = CALCULATE ( COUNTROWS ( hv_exhaustion ), hv_exhaustion[year_exhausted] <= 2030 )
Colour = SWITCH ( SELECTEDVALUE ( t[status] ), "Constrained upstream", "#c62828", "Headroom available", "#2e7d32", "#9e9e9e" )
```

A colour **measure** can drive the map instead of a column (`"color": {"measure": "Colour"}`), useful when the rule
depends on slicer state.

Long measures use the object form, `{ "expr": "<DAX over several lines>", "format": "0.0%" }`: the scaffold puts a
multi-line expression on its own lines with the indentation TMDL requires (a multi-line string in the one-line form
used to make Desktop refuse the model with "TMDL Format Error ... InvalidLineType") and writes `format` as the
measure's `formatString`. Measures that draw SVG for the map are in `patterns/dynamic-svg.md`.

## Lookup and selector tables

Small tables that drive layer pickers or toggles (see `patterns/dynamic-layers.md`) are best written as inline
`#table` partitions rather than CSVs, e.g. a background-style picker:

```
partition 'Background Style' = m
	mode: import
	source =
			let
			    Source = #table( type table [Name = text, URL = text, order = number],
			        { {"Light", "https://styles.iconmappro.com/styles/light.json", 1},
			          {"Dark",  "https://styles.iconmappro.com/styles/dark.json",  2} } )
			in
			    Source
```

Bind the map property to `Min('Background Style'[URL])` in a wildcard block and put a single-select slicer on
`Name` (`strictSingleSelect`, otherwise clearing the slicer blanks the map).

## Relationships

`"relationships": [{ "from": "faults.county", "to": "counties.county" }]` writes `relationships.tmdl` (`from` is the
many side; options `crossFilter`, `cardinality`, `active`). Keep map tables independent unless a slicer must drive
several of them; then relate them through a shared dimension (county, station) rather than relating fact to fact.
`new-report.mjs` warns when a page's slicer or chart cannot reach the map's table through the relationships.
`interactions.md` has the model design for maps and the fix for each warning.

## Themes

The scaffold registers `assets/themes/CleanLight.json` (light ground, white cards, thin neutral borders, no drop
shadows, Segoe UI) unless the report spec names another with `"theme": "MyTheme.json"`, resolved relative to the
spec file. A theme's `name` **must** equal its file name or Desktop's theme dialog crashes, and the scaffold
refuses to register a mismatch. Keep client branding to `dataColors`, the accent colours and `textClasses`;
the visual-level blocks in the template are what make the report look calm, so start from a copy rather than a
blank file. Microsoft's PBIR validator rejects theme objects/properties it does not know
(`outspacePane`, `filterCard`, `slicer.header.fontSize`, `tableEx.columnHeaders.outline`) - run gate 3 after
editing a theme, and use `textSize` where a visual expects it rather than `fontSize`.
