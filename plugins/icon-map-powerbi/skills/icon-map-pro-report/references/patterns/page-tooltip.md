<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Pattern 3: Page tooltip with embedded mini-map

## The model

A page tooltip is a hidden page that Power BI displays as a floating overlay when the user hovers a visual. The hover context (e.g. a hexagon, a marker) is passed as a filter into the tooltip page, which then renders any visuals it likes — including another IconMapPro showing a more detailed view of just that point/area.

## Anatomy

### The tooltip page

Three things distinguish a tooltip page from a normal page:

1. `displayOption: "ActualSize"` — fixed size, no auto-scaling. Typical sizes: 320×240, 460×240, 460×320.
2. `visibility: "HiddenInViewMode"` — not shown in the page navigator.
3. `type: "Tooltip"` — declares its role.

### The pageBinding block

This is what makes the page receive context from hovering:

```json
"pageBinding": {
  "name": "<binding-name>",
  "type": "Tooltip",
  "parameters": [
    {
      "name": "<param-name>",
      "boundFilter": "<filter-name-on-this-page>",
      "fieldExpr": {
        "Column": {
          "Expression": { "SourceRef": { "Entity": "CQC Providers" } },
          "Property": "CQC Location ID"
        }
      }
    }
  ],
  "acceptsFilterContext": "None"
}
```

The `boundFilter` points to a filter declared in this page's own `filterConfig.filters` array. That filter must have `howCreated: "Drillthrough"` and be `Categorical` over the same field as `fieldExpr`.

When the user hovers a visual on another page that has the same field in its query, Power BI:
1. Pulls the hover row's value for that field.
2. Sets the tooltip page's drillthrough filter to that value.
3. Renders the tooltip page at the cursor.

### The trigger visual

On the source visual (the main map, a table, anything that provides the matching field):

```json
"visualContainerObjects": {
  "visualTooltip": [
    {
      "properties": {
        "type": {
          "expr": { "Literal": { "Value": "'Canvas'" } }
        }
      }
    }
  ]
}
```

`type: "Canvas"` means "use a page tooltip" (vs the default `"Auto"` which shows the standard data-driven tooltip). Power BI auto-matches the trigger to a tooltip page whose `pageBinding.parameters.fieldExpr` overlaps the source visual's projections.

### Explicit page binding

If auto-routing is unreliable (multiple tooltip pages with overlapping bindings), explicitly point at one:

```json
"visualTooltip": [
  {
    "properties": {
      "section": {
        "expr": { "Literal": { "Value": "'<tooltip-page-id>'" } }
      }
    }
  }
]
```

This is how the Maritime report does it.

## Step-by-step: adding a page tooltip with embedded mini-map

1. **Build the tooltip page as a regular page first.** Make it the right size (320–460 wide). Add the mini-map, identity card, rating image, whatever belongs.

2. **Add the binding filter.** In the page's `filterConfig.filters` array, add a Categorical filter over your key field (e.g. the location ID). Set `howCreated: "Drillthrough"`. Take note of its `name` — that's the `boundFilter` value.

3. **Add the pageBinding block.** Reference the filter by name and supply the matching `fieldExpr`.

4. **Convert to tooltip.** Set page-level `visibility: "HiddenInViewMode"` and `type: "Tooltip"`. Set `displayOption: "ActualSize"`.

5. **Wire the trigger visual.** In the main map's `visualContainerObjects`, add `visualTooltip` with `type: "Canvas"` (or `section` for explicit binding).

6. **Test by hovering.** If the tooltip doesn't appear, the most common causes:
   - The source visual doesn't project the field that the tooltip page expects.
   - The tooltip page's drillthrough filter isn't actually wired to the pageBinding (typo in `boundFilter` name).
   - The tooltip page has competing visuals that filter the hovered context out.

## Mini-map composition

For the embedded mini-map (IconMapPro inside the tooltip page):

- **Strip down to essentials.** Disable zoom controls (`controls.zoom: false`), the scale bar, attribution — the user can't interact with a tooltip.
- **Use a contrasting layer.** If the main map shows points, the tooltip mini-map can show the catchment polygon (WKT layer with `wktConfiguration.includeWktLayer: true`) so the spatial extent is obvious.
- **Auto-zoom to the bound feature.** With `zoom.autoZoom: true` and the filter applied, the map fits to just the bound row.
- **Show an identity marker.** If your row has lat/long, bind them; the map will plot a marker at the hovered location regardless of the WKT polygon.

A health services report built this way shows a WKT isochrone polygon on its tooltip page, plus the provider name and a care-rating SVG card.

## Anti-patterns

- **Putting heavy queries on the tooltip page.** It runs on every hover — keep it cheap. No row-by-row aggregations across large fact tables.
- **Forgetting `HiddenInViewMode`.** Otherwise the tooltip page shows up in the page navigator like a regular page.
- **Using `acceptsFilterContext: "All"`.** Tooltip pages should ignore inbound filter context — set to `"None"` so the hover row is the *only* filter applied.
