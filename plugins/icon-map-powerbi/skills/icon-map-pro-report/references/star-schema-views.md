<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Modelling for production: a star schema plus DAX view tables

> **This is the default shape for a multi-layer map report.** The union table the map needs is a *presentation*
> shape; derive it inside the model, not at build time. A flat, script-built table is for throwaway drafts only.

## The problem with a flat table per page

Generating one wide CSV per page works and is the fastest way to a first draft. It stops being right when the report
has to live:

- the same substation is copied into five tables, so a correction has to be made five times;
- presentation (marker image, status colour, H3 bin) is frozen into the data, so changing a colour means re-running
  a build script;
- nothing states how the tables relate, so nobody can answer a question the pages did not anticipate;
- the row duplication is invisible — a page can carry a second copy of a table purely to feed a second layer.

## The shape that fixes it

```
dim <Thing>      one row per real thing              dim Substation, dim Station, dim County, dim TimeStep
fact <Event>     one row per event or measurement    fact Fault, fact MeterReading, fact Headroom
view <Page ...>  a DAX table shaped for one map      view Page1 Network, view Page4 Faults
```

The naming prefix is the point: the field list sorts into three blocks and reads as an explanation. Dimensions and
facts are loaded from source. Every `view` is a **calculated table** that assembles the union rows the visual expects.

## Calculated tables in TMDL

`new-report.mjs` writes this when a table spec has `dax` instead of `csv`:

```
table 'view Page9 Counties'
	lineageTag: <guid>

	measure Counties = COUNTROWS ( 'view Page9 Counties' )

	column row_id
		dataType: string
		isNameInferred
		isDataTypeInferred
		sourceColumn: [row_id]          <- brackets: the column comes from the expression, not a source table

	partition 'view Page9 Counties' = calculated
		mode: import
		source = UNION ( ... )
```

Declare the columns in the spec (`"columns": [...]`) even though they are inferred: it is what lets the scaffold
catch a measure that would collide with a column name.

## The three rules that will bite you

**1. A calculated table is a snapshot, not a view.** It has no relationship back to the tables it was built from, so
a measure that filters the fact does nothing to a `COUNTROWS` over the view:

```dax
-- wrong: the filter never reaches the view, and the card ignores map selections
Exhausted by 2030 = CALCULATE ( COUNTROWS ( 'view Page3 Exhaustion' ), 'fact Exhaustion'[year_exhausted] <= 2030 )
-- right
Exhausted by 2030 = CALCULATE ( COUNTROWS ( 'view Page3 Exhaustion' ), 'view Page3 Exhaustion'[year_exhausted] <= 2030 )
```

This matters twice over: the map sits on the view, so a measure written over the fact will not respond when the
reader selects on the map. **Every measure a page uses should filter that page's view**, and any column it needs
must therefore be *in* the view.

**2. `UNION` matches columns by position, not name.** Every branch must emit the same columns in the same order. A
helper that fills a fixed contract and defaults the rest to `BLANK ()` is worth writing once. Extra columns beyond
the contract are fine, but only if every branch carries them in the same position.

**3. Null hygiene is the same as before.** The visual routes each row by which fields are non-null, so each branch
fills exactly one of Size, image, destination or H3 weight and leaves the others `BLANK ()`. Verify with the
partition DAX in `fabric-to-powerbi.md` before looking at the map.

## What still cannot move into DAX

- **H3 cell ids.** There is no DAX function for them, so precompute the cell as an ordinary column on the dimension
  (`dim Substation[h3_r6]`) and let the view `GROUPBY` it. That is a legitimate derived attribute, not presentation.
- **Geometry.** Simplified boundary WKT and marker SVGs are inputs, though *which* marker a row gets is a `SWITCH`
  in the view, which is where it belongs.

## What a star schema will tell you about your data

It refuses to load a dimension with a duplicate key, which is a free data-quality audit. On this report it caught two
things a flat build had hidden:

- a physical site can host more than one transformation tier, so the site name is not a key — the site became its own
  dimension with the tier rows hanging off it;
- two of the network operator's publications name the same stations differently, so 42 of 554 development-plan stations have no counterpart in the
  capacity heatmap. Rather than invent a crosswalk, the development-plan stations became their own dimension with a
  `matched_site` column that makes the gap visible.

Neither is a modelling inconvenience. Both are findings worth telling the customer about.

## Proving the port

Rebuild the star copy alongside the flat one and compare every measure and every view row count. They should agree
exactly; where they do not, the star version is usually right and the flat one had a bug. Worked example in
`esb-demo/pbi-star`: 7 dimensions, 9 facts, 10 views, 7 relationships, and all nine pages matching the flat build
measure for measure.
