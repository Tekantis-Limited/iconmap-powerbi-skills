<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Gradient palettes for catalog layers

The catalog dialog offers a fixed set of **26 named gradient palettes**. A user (or the AI) can ask
for one by name — "colour the diabetes layer with Turbo", "use Viridis for accessibility",
"Blue-White-Red for the diverging metric" — and it's applied to a catalog layer's `fillConfig`.

- **Palette data:** [`scripts/gradient-palettes.json`](../scripts/gradient-palettes.json) — name,
  category, and ordered colour list for all 26 (the same set the UI uses).
- **Helper script:** [`scripts/apply-palette.cjs`](../scripts/apply-palette.cjs) — list / preview /
  apply.

## How a palette becomes `gradientStops`

A palette is just an ordered colour list. The visual spreads the colours **evenly** across the
selected property's `[min, max]` range (taken from `fillConfig.availableProperties` for that field):

```js
// position normalised 0–1 (matches the stored config; the UI's 0–100 percentage / 100)
stops = colors.map((color, i) => {
  const position = i / (colors.length - 1);
  return { value: min + position * (max - min), color, position };
});
```

The **palette name is not stored** in the StoredLayerConfig — only the resulting `gradientStops`.
Applying a palette keeps the config complete/editable: it only rewrites `fillConfig.fillType` →
`'gradient'`, `selectedProperty`, `propertyDescription`, and `gradientStops` (and mirrors the field
into the wrapper `colorDataField`).

## Choosing a palette

| Use case | Good palettes |
|---|---|
| Sequential metric (%, counts, rates) | **Turbo**, **Viridis**, Light Blue to Dark Blue, Plasma |
| Diverging (above/below a midpoint) | **Blue-White-Red**, Green-Yellow-Red, Brown-White-Teal |
| Accessibility / colour-blind safe | **Viridis**, **Cividis**, Blue-Orange (CVD), Purple-Green (CVD) |
| Risk / heat | **Heat Map**, Traffic Light |
| Terrain / physical | Terrain, Ocean, Cool to Warm |

Categories: `Sequential`, `Diverging`, `Color-blind Safe`, `Multi-color`, `Special`. Default to
**Viridis** when accessibility matters and **Turbo** for general multi-class choropleths.

## Using the script

```bash
# List palettes (optionally filter by category) + quick guidance
node scripts/apply-palette.cjs --list
node scripts/apply-palette.cjs --list --category "Color-blind Safe"

# Preview the stops for a field's range (paste into fillConfig, or just to sanity-check)
node scripts/apply-palette.cjs --palette "Turbo" --min 0 --max 30 --property diabetes_crudeprev

# Apply to a catalog layer in a visual.json — reads the field's min/max from the layer's
# availableProperties, rewrites fillConfig.gradientStops, mirrors colorDataField. Then validate + reload.
node scripts/apply-palette.cjs --apply <Report>/.../cmap/visual.json --slot 3 \
     --palette "Viridis" --property obesity_crudeprev
node scripts/validate-visual.cjs <Report>/.../cmap/visual.json
```

Palette names match case-insensitively and ignore punctuation (`"blue white red"` → `Blue-White-Red`).

## Notes

- `--apply` requires the field to exist in the layer's `fillConfig.availableProperties` (that's where
  the `min`/`max` come from). For a fresh layer that's the full list the MCP/catalog ships.
- This is an **even** spread. The catalog item's *default* gradient may use curated, non-even stop
  values (e.g. `5,10,11,15,…`); applying a palette replaces those with an even ramp over the field
  range. If you need custom breakpoints (quantiles etc.), compute the `value`s yourself and keep the
  palette colours — see the "Rescale the fill bands when you filter" section in
  [`catalog-layers.md`](catalog-layers.md).
- Diverging palettes assume the midpoint sits at the range centre. For a true above/below-average
  diverging map, set `min`/`max` symmetric about the average (or compute custom stop values).
