<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Pattern 5: Synced multi-map (syncGroup)

## What it does

Two (or more) IconMapPro visuals stay in lockstep — pan/zoom on one, the others follow. Useful for:

- **Context + detail.** A small overview map showing the whole country plus a detail map zoomed to the user's area; both stay aligned.
- **Drillthrough continuity.** The drillthrough page's map enters at the same zoom/centre as the source page's, so the user doesn't lose orientation.
- **Side-by-side comparison.** Two maps showing different layers (e.g. one with deprivation, one with health outcomes) for the same view extent.

## The mechanism

Power BI's `syncGroup` is a top-level property on a visual container (next to `position`, `visual`, etc.) — the same mechanism that lets a slicer be shared across pages. IconMapPro registers as syncable, so map state propagates through the group.

```json
{
  "name": "<visual-id>",
  "position": { ... },
  "visual": { ... },
  "syncGroup": {
    "groupName": "<unique-group-name>",
    "fieldChanges": true,
    "filterChanges": true
  }
}
```

Both maps that should sync get the **same `groupName`**. `fieldChanges: true` and `filterChanges: true` enable propagation of both selection/projection changes and filter/viewport changes.

## Naming the group

Pick a name that's specific to the pair (or set) of maps you're syncing. Avoid generic names like `"map"` — if you ever add another synced pair, they'd conflict. Good names:

- `"providers-overview-sync"` — for context map ↔ detail map on the Summary page.
- `"summary-to-detail-sync"` — for source page ↔ drillthrough page.

The name doesn't appear anywhere user-visible, so optimise for clarity in the JSON.

## Step-by-step: syncing two maps

1. **Build both maps independently.** Make sure each works on its own — same data binding, similar visual config (so the user doesn't see jarring style differences).
2. **Pick a `groupName`** for the pair.
3. **Edit both maps' visual.json.** Add the `syncGroup` block at the same nesting level as `visual` and `position`. Use the same `groupName` in both.
4. **Test pan/zoom.** Move one, the other should follow. If it doesn't:
   - Check the group names match exactly (typo).
   - Confirm both maps are the same visual (both Icon Map Pro or both Icon Map Slicer) — mixing slicer + display map types in one sync group is unsupported.
   - Ensure neither map has `zoom.lockZoom: true` — locked maps can't sync zoom changes.

## Combining with FoV filtering

If both maps are bound to the same lookup table's lat/long via `sliceLatitude`/`sliceLongitude`, they'll naturally show the same content even without `syncGroup`, because they share filter context. `syncGroup` adds the actual viewport (pan/zoom centre + zoom level) to the sync, not just the resulting data filter.

You usually want both — FoV for filtering, syncGroup for visual alignment.

## Combining with drillthrough

When a syncGroup spans two pages and the second page is a drillthrough target, set the second map's `zoom.zoomToHighlighted: false` and `zoom.autoZoom: false` so it doesn't override the synced viewport with its drillthrough filter's bounding box.

## Anti-patterns

- **Sharing a groupName with an unrelated slicer.** `syncGroup` is normally for slicers. If you accidentally pick a name already used by a slicer elsewhere in the report, weird behaviour follows. Inspect existing `syncGroup` blocks across all visuals first.
- **Putting more than two maps in one sync group.** Technically works, but pan/zoom storms can cause noticeable lag as each map echoes the others' changes. Keep groups to 2 maps.
- **Forgetting `filterChanges: true`.** Without it, sync only propagates field/projection changes — not viewport. The maps will respond to selection but not zoom.
