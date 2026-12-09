<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Verification — make it work before anyone opens it

> Read before running `scripts/verify.mjs` and before reporting a report as complete.

The MCP authoring server for Icon Map for Fabric renders a candidate config headlessly and returns per-layer
diagnostics. Power BI has no headless renderer, so the equivalent is three gates plus a screenshot review:

```
1. Edit spec / PBIR
2. Pre-flight     node scripts/validate-visual.cjs <visual.json>     errors -> fix, go to 1
3. Structure      powerbi-report-author validate <dir>.Report        errors -> fix, go to 1
4. Desktop        powerbi-desktop open | status | screenshot-all      bridge errors -> table below
5. Review         read every PNG against the checklist                issues -> fix, go to 1
6. Done           only now
```

`node scripts/verify.mjs <dir>` runs 2–4 and writes `_verify.json` + `_screens/*.png`. Use `--no-desktop` for the
two static gates only.

## Gate 2 — pre-flight (`validate-visual.cjs`)

Mirrors the checks the visual runs at update time, so the "blank map" is caught on disk. Tiers:

| Tier | Severity | Catches |
|---|---|---|
| A field/layer | error | an enabled layer without its required roles — the exact overlay message the visual would show |
| B projections | error/warn | a Measure role bound with a bare Column (poisons the whole dataview); Lat/Long not Avg; >1 projection on a single-value role; `category` not `active` |
| C enums | warn | literal outside the allowed set (case-sensitive), including text-typed runtime enums (`h3Source`, `linesBehavior`, `imageSource`, `legendMode`) |
| D encoding | warn | bool not `"true"/"false"`, numeric without `D`/`L`, text/enum not single-quoted, colour not wrapped in `solid.color` |
| E binding hygiene | warn | a FillRule/Measure/Aggregation colour in a block with no `dataViewWildcard` selector |
| F row cap | warn | point layer on and `map.dataMaxRows` unset |
| G registration | error | GUID missing from `report.json` `publicCustomVisuals` |
| H catalog config | error | a `catalogLayerN.config` that is not a complete StoredLayerConfig (renders, but blanks the Format pane) |

Rules come from `scripts/iconmap-rules.json`, generated from the visual's own definition.

## Gate 3 — Microsoft's PBIR validator

`powerbi-report-author validate "<name>.Report" --format json`. Its `data.diagnostics` is a map of code →
`{ severity, items[] }`. Expected and harmless for this visual: `PBIR_VISUAL_TYPE_UNKNOWN` and
`PBIR_THEME_VISUAL_UNKNOWN` (Microsoft's catalog covers core visuals only). Real errors it has caught on this skill's
own output: `PBIR_THEME_FILE_NAME_MISMATCH` (theme `name` must equal the registered file name),
`PBIR_SLICER_HEIGHT_BELOW_FLOOR` (dropdown slicers need ≥ 76 px). Fix everything with severity `error`.

## Gate 4 — Desktop bridge

Prerequisite, once per machine: Power BI Desktop → File → Options and settings → Options → Preview features →
**Enable external tool access to Power BI Desktop through secure local APIs** → restart Desktop.

```bash
powerbi-desktop open "<path>.pbip" --timeout 180     # launches Desktop with the file
powerbi-desktop status                               # instances[].pid, bridgeStatus, currentFilePath
powerbi-desktop reload --pid <pid>                   # after editing PBIR on disk (PBIP only)
powerbi-desktop screenshot-all --pid <pid> --output-dir _screens --settle 4000
powerbi-desktop screenshot <page-id> --pid <pid> --output page.png   # page-id = PBIR page name, not display name
```

| Status / error | Meaning | Do |
|---|---|---|
| `not_connected`, `instances: []` | no bridge; Desktop not running, or the preview feature is off | enable the preview feature, restart Desktop, `open` again |
| `NO_BRIDGE` / `connect ENOENT \\.\pipe\pbi-desktop-bridge-<pid>` | Desktop up, pipe absent | same as above |
| `AMBIGUOUS_DESKTOP_INSTANCE` | several Desktops open | pick the PID whose `currentFilePath` is your report |
| `HostNotReady`, `Timeout` | report still loading | CLI retries; rerun once; raise `--wait-seconds` |
| `Cancelled` | two operations on one PID at once | run reload/screenshot serially |
| `ReportDefinitionValidationFailed` | Desktop rejected the PBIR | run gate 3, fix, reload |
| A modal dialog in Desktop (data source credentials, "apply changes") | bridge stalls | the model needs its CSV folder: set the `DataFolder` parameter or move the files; refresh once in Desktop |

First open of a CSV-backed model asks Desktop to load data (Home → Refresh) — the scaffold writes a `DataFolder`
parameter so the path is one edit. Save (Ctrl+S) after the refresh so the cache persists. **A generated PBIP ships no
cached data**, so every map is blank until that first refresh; a blank map on first open is not a map bug.

- **Regenerating while Desktop has the report open:** Desktop keeps its own copy of the visual state in memory and
  writes it back on save (on Pro it also stamps the engine it opened with). Close the report **without saving**, then
  regenerate, then reopen.
- **Never regenerate over a PBIP the user has edited in Desktop** without diffing first. Desktop edits (camera
  positions, column widths, a slicer default, a title height) live only in their saved files and a rebuild replaces
  them. Generate into a scratch folder, diff the two definitions (JSON-aware; ignore `.pbi/` and `CustomVisuals/`),
  carry the user's changes into the spec, and back up their copy before rebuilding in place.

## Gate 4b — data probe (the render-diagnostics stand-in)

`node scripts/probe-model.mjs <dir>` emits one DAX query covering every map visual's bindings; run it through the
Power BI modeling MCP (`dax_query_operations` Execute) against the open Desktop instance. Read the row per page:

| Column | Fails when | Means |
|---|---|---|
| `Rows` | 0 | the map will be empty |
| `Rows` > `RowCap` | | silent truncation — raise `map.dataMaxRows` (or rely on a default slicer, deliberately) |
| `LatOK`/`LonOK` | < `Rows` | missing coordinates |
| `LatMin..LonMax` | outside the study area | swapped lat/lon, wrong CRS, or stray rows |
| `SizeOK` | 0 with circles on | circles will not draw |
| `GeomMaxLen` | = 32766 | Power BI truncated the geometry text; simplify it |
| `ColourOK` | < `Rows` | features fall back to the static colour |

On a **union table** the plain probe is not enough: add the layer-partition query from
`fabric-to-powerbi.md` § Step 3. `SizeOK` equal to the whole table (rather than just the circle rows) means the
sparse columns were typed as text and every "empty" cell is really `""` — the layers will not route.

This catches most of what a screenshot would show, and it works whether or not the Desktop bridge is available.

## Gate 5 — screenshot review

For every page PNG, in this order:

1. **The map drew data.** Points/shapes visible, in the right country, at the expected extent. A grey map with no
   data = role binding or `includeXxxLayer` problem (pre-flight would normally have caught it; if not, the column
   name is wrong in the model — check TMDL `sourceColumn`).
2. **"Can't display this visual"** or a blank card with an error icon = visual not registered, or a data role bound to
   a column that does not exist in the model.
3. **Colours match the intent.** Grey everything = the colour column is not bound as a wildcard, or the hex values
   are missing `#`.
4. **Legend and title present**, legend categories ≤ 8.
5. **Layout.** Nothing overlapping the map; nothing off the 1280×720 canvas; slicer headers not clipped; cards show a
   number, not "(Blank)".
6. **Cross-filtering.** Not visible in a still — click a point in Desktop, or trust the pre-flight `controls` check.
7. **Row cap.** If only one region of a large table is drawn, `dataMaxRows` is too low.

Symptom table:

| Symptom | Likely cause | Fix |
|---|---|---|
| Map loads, no points | layer flag off, or Size unbound for circles | `catalog.mjs layers`; bind the roles it lists |
| Points but all one grey | colour block lacks the wildcard selector; column not hex | see `pbir-encoding.md` § Field-value colour |
| Only one city or region drawn | row cap | `map.dataMaxRows` |
| Camera opens on London | `autoZoom:false` without `defaultZoom` | set `defaultZoom.*` or `autoZoom:true` |
| Lines missing | destination roles unbound or `linesBehavior` unknown value | `catalog.mjs property linesConfiguration linesBehavior` |
| WKT polygons missing | `imageWKT` bound with Sum, or WKT not `POLYGON(...)` text | bind with Min; check the column |
| Slicer text cut off | height < 76 | resize |
| Cards show 0 | measure over the wrong table, or CSV column typed as text | check TMDL dataType |
