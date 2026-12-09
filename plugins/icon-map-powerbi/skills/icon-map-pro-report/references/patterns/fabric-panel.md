<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Pattern 6: the Icon Map for Fabric page style ("panel" pages)

## What it reproduces

An Icon Map for Fabric report is one map with a bookmark per question; each bookmark shows its own panel over the
map's top-left corner (brand line, "Report N of M", title, the question, the headline figure, two KPI cards, a caption
and the one chart that answers the question), a legend bottom-right and a layer control top-right. The Power BI copy
keeps that composition page for page: every bookmark becomes a report page, the map fills the page, and the panel is
a white rounded card of native visuals laid over it.

Proven on a 13-page municipal social-domain report, which reads as the same report in
both products.

## The recipe

1. **Model**: dims + one `view P<n>` calculated table per page (`star-schema-views.md`, `fabric-to-powerbi.md`).
   Polygon rows carry **no** lat/lon; per-row style columns (`color`, `outline`, `outline_w`, `fill_t`, `dash`,
   `legend`, `label`) ride the map's `bindings`.
2. **Theme**: `"theme": { "name": "<Client>", "primary": "#…", "deep": "#…", "warning": "#…", "critical": "#…" }`.
3. **Pages**: one per bookmark, `"panel": { … }` + the map visual in `visuals`. `scripts/fabric-panel.mjs` does the
   layout; the map's `objects` carry the Fabric camera (`zoom.autoZoom: false`, `defaultZoom.*`), the legend
   (`legend.enabled/position/startCollapsed:false`), labels and controls (lasso and search; circle select, isochrone select and geometry filter output are
   Slicer-only — `choosing-the-visual.md`).
4. **Keep the Fabric numbers**: a card that Fabric computed over an unfiltered source (all residents, all 800
   facilities) needs the same rows in the view — carry them as invisible rows (no geometry) rather than changing the
   figure.
5. **Category limits**: no Top-N in PBIR — a `RANKX` measure per chart and an `Advanced` filter `<rank> <= N`.

## What the panel expands to (Full HD; scales with page width)

| Member | Geometry |
|---|---|
| card (`shape`) | x 72, y 15, w 480, rounded 12 px, hairline `#d9dede`, no shadow, "Maintain layer order" on |
| brand / kicker | 11 pt, primary / muted |
| title | 19 pt semibold ink |
| question | 12 pt muted |
| headline | 12 pt semibold deep |
| cards | 90 px tall, 24 pt callout in the card's colour, 10 pt category label |
| slicer (optional) | button grid, 11 pt tiles |
| caption | 11 pt primary, all caps |
| chart | 360 px, 13 pt title, 10 pt axes, value name from `valueName` |
| Layers | list slicer 360 wide top-right, `56 + 40 × layers` tall |

Every textbox is sized from its text and the members stack, so nothing scrolls and the card's height follows its
content. All positions scale by `page.width / 1920`.

## What does not carry over from Fabric

Tours (no player), bookmark hover descriptions, per-row label sizes and per-layer zoom thresholds (one WKT layer per
page), Fabric's isochrone *control* (Pro has no isochrone select), a national aerial imagery style entry, non-system fonts.
Say so in the hand-over.
