<!--
Copyright (c) 2026 Tekantis Limited. All rights reserved.
Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
-->

# Pattern 1: Bookmark-driven side-panel tabs

## The model

In PBIR, "tabs" aren't a built-in widget. They're implemented by:

1. **Wrapping each tab's content in a visual container group** — Power BI lets you select multiple visuals and "Group" them. The group is a separate object in the page that has its own ID. Visuals inside a group inherit visibility from the group.
2. **One bookmark per tab.** Each bookmark sets `isHidden: true` on all the *other* groups and `isHidden: false` on its own group.
3. **One action button per tab** that fires its corresponding bookmark on click.
4. **A visible-vs-active visual treatment** for the buttons themselves (usually a stripe under the active tab) — done with a "marker" image/shape inside each group that's only visible when that group is.

The bookmarks must NOT mess with filter state. The key options:

```json
"options": {
  "applyOnlyToTargetVisuals": true,
  "targetVisualNames": [ ... ALL visuals affected, including tab buttons ... ],
  "suppressActiveSection": true,
  "suppressData": true
}
```

`suppressData: true` is critical — without it the bookmark snapshots and re-applies whatever filter state was active when it was saved, which feels broken to the user when they switch tabs.

## Bookmark structure

The bookmark JSON has two main blocks:

- `options` — what to apply and to whom
- `explorationState.sections.<pageId>` — what state to apply. For tab bookmarks, this contains:
  - `visualContainers` — the per-visual state (mostly unchanged across tabs; just records each visual's current configuration as a snapshot)
  - `visualContainerGroups` — **the key for tabs**: a dict of `{ "<groupId>": { "isHidden": true|false } }`

Example excerpt from a Vehicles tab bookmark (Accident Analysis):

```json
"visualContainerGroups": {
  "2a2753974daae3409ea4": { "isHidden": true },
  "92a9659d2ba94652e3cc": { "isHidden": false },
  "4c4c629fb2b20a4382c0": { "isHidden": true },
  "7d1a8f0983520e000843": { "isHidden": true },
  "ebb5bef8667dc40db34c": { "isHidden": true },
  "445410c7067001a626e6": { "isHidden": false }
}
```

The Collisions tab bookmark flips these so a different group's `isHidden: false`. Note that two groups stay visible across tabs (`445410c7...` and the active-content one) — that's the persistent layout (e.g. the map and the global filter strip).

A copy-ready template is at `assets/templates/bookmark-tab.json`.

## Step-by-step: adding tabs to an existing report

1. **Decide tab names and content allocation.** What lives on each tab? What stays persistent (map, master slicers)?

2. **Lay out all tab content in its final position first**, on the same page. Don't worry about overlap yet — when only one group is visible at a time, overlapping content is fine.

3. **Select each tab's visuals and Group them** (in Power BI Desktop: select → right-click → Group). Record each group's ID by inspecting the resulting `page.json` — group IDs appear in `visualContainerGroups` of the page's exploration state, or simply note them as you build via `bookmarks/<id>.bookmark.json` after creating the first bookmark.

4. **Create the action buttons** — one per tab, styled the same. Position them in a vertical or horizontal strip outside the groups (they need to stay visible across all bookmarks). Set each button's `visualLink` to `Bookmark` type and bind it to its bookmark name (see `assets/templates/tab-action-button.json`).

5. **Capture each tab's bookmark.** In Power BI Desktop:
   - Show only the group you want active (hide the others manually).
   - View → Bookmarks → Add. Name it after the tab.
   - On the bookmark, right-click → uncheck Data, uncheck Display, leave "Selected visuals" checked.
   - Right-click again → "Update" if needed after fine-tuning the visibility.

   The resulting bookmark file in `definition/bookmarks/<id>.bookmark.json` should have `suppressData: true` and `applyOnlyToTargetVisuals: true`.

6. **Wire buttons → bookmarks.** Each button's `visualContainerObjects.visualLink.bookmark` points at the bookmark ID.

7. **Add the active-state marker.** Inside each group, place a small shape/image (e.g. a coloured underline) at the corresponding button's location. Because it's inside the group, it only shows when that group is visible — which is when the matching tab is "active".

8. **Test all transitions.** Apply a few slicer selections, switch tabs, confirm selections persist. If they reset, your bookmarks have `suppressData: false` — fix.

## Common variants

- **Map mode bookmarks** (e.g. Hexagons vs Heatmap). Same mechanism but targeting different *property selectors* on the IconMapPro itself (toggling `circlesConfiguration.includeCircleLayer`, `h3Configuration.includeH3Layer`, `imageConfiguration.includeImageLayer`) instead of toggling groups. Target visual list narrows to just the map and the mode-switch buttons.
- **Outspace pane collapse.** Add `"objects": { "merge": { "outspacePane": [ { "properties": { "expanded": { "expr": { "Literal": { "Value": "false" } } } } } ] } }` to the bookmark to ensure the filter pane is collapsed when entering the page (the Accident Analysis report does this on every tab bookmark).

## Anti-patterns

- **Putting all content in one giant group and toggling individual visuals.** Works but is brittle — adding a new visual means updating every bookmark's `targetVisualNames`. Groups solve this: add visuals to the group, no bookmark edits needed.
- **Re-creating bookmarks after every edit.** If you renamed a visual or moved one in/out of a group, just edit the bookmark JSON directly — the `visualContainerGroups` block is straightforward to hand-edit.

## Variant: a toggled overlay panel ("About this map")

The Fabric map's collapsible info panel has no Power BI equivalent, so build it as a group that two bookmarks show
and hide:

1. A group holding the panel — a white `shape` as its background, a `textbox` with the copy, and a **close button**.
2. Two bookmarks, `about_show` (`show: ["about"]`) and `about_hide` (`show: []`), both scoped with
   `"affects": ["about"]` so they leave the tab groups exactly as the reader left them.
3. An **open** button outside the group (always visible), and the **close** button *inside* the group positioned at
   the same page coordinates. Showing the panel drops the close button precisely over the open button, so the reader
   clicks the same spot twice to toggle. With the scaffold, the group's position is the offset: a close button at
   group-relative `(btn.x - group.x, btn.y - group.y)` lands back on the opener.
4. Scope the tab bookmarks too (`"affects": ["overview", "status", "sites"]`), or switching tabs will also state the
   overlay group and close it.

Without `affects`, every bookmark states every group on the page — the reason an overlay toggle silently resets the
active tab.
