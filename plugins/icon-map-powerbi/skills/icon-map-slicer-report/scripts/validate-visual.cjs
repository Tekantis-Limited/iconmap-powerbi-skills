#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/*
 * validate-visual.cjs — pre-flight validator for an Icon Map Slicer visual.json
 *
 * Replicates the checks the visual runs at update time + the encoding rules from the
 * skill's references, so the agent can fix a visual.json BEFORE loading Power BI Desktop.
 *
 *   A. Field / layer validation   (errors)   — exact port of the visual's own field checks.
 *   B. Role projection well-formedness (err/warn) — measure roles must aggregate; right agg
 *      function per role (Lat/Long=Avg…); ≤1 projection for single-value roles.
 *   C. Enum membership            (warnings) — Literal values vs capabilities enumerations.
 *   D. Value encoding             (warnings) — bool "true"/"false", numeric "<n>D"/"<n>L",
 *      text/enum single-quoted, fill via solid.color wrapper (pbir-encoding.md).
 *   E. Data-driven binding hygiene (warnings) — FillRule/Measure outside a wildcard selector
 *      won't apply per row; conversely literal-only blocks shouldn't carry a wildcard.
 *   F. Row cap                    (warnings) — point layer enabled + map.dataMaxRows unset
 *      (default 30000 silently truncates).
 *   G. Registration               (error)    — if the parent report.json is found, the visual
 *      GUID must be in publicCustomVisuals (else the custom visual won't load).
 *   H. Catalog config completeness (error)   — a populated catalogLayerN.config (every slot the
 *      visual has, 1..20) must be a COMPLETE StoredLayerConfig; a missing sub-block (lineConfig/
 *      pointConfig/extrusionConfig/labelConfig/selectedStyle/fillConfig.fillRules…) renders OK but
 *      blanks the Format pane.
 *   J. Map engine and basemap     (err/warn) — Icon Map Pro: a report with fields bound and no
 *      map.engine opens on Legacy; Modern cannot draw Google/Mapbox/MapTiler/image basemaps;
 *      Legacy-only and Modern-only layers. Icon Map Slicer: basemaps it only draws from a saved
 *      basemap list. All read from the generated rules (engine, mapSources, layer engines).
 *   K. Basemap list               (err/warn) - basemaps.config parsed as the visual's parseSet does:
 *      malformed JSON, no usable entries, `active` not an entry; a style patch on a source a patch
 *      cannot change, an Icon Map entry with no credit line, the hillshade a patch drops; and a list
 *      the visual ignores (no new-map marker, or Icon Map Pro on the Legacy engine).
 *   M. 3D Models                  (err/warn) - the fields the layer needs, the model set parsed as the
 *      visual parses it (built-in ids, https .glb links, default and value mapping), and the point
 *      layers the models take rows from.
 *   N. BIM Models                 (err/warn) - Feature Reference bound, the BIM set parsed as the visual
 *      parses it, embedded copies present in their bimFiles slot, placements, Fields to match.
 *   V. Visual version             (error)    - every field well, property, value and built-in model is in the
 *      release the report is written for (lib/visual-version.cjs: the version live on AppSource unless
 *      --visual-version says otherwise), so a report never relies on a setting customers do not have yet.
 *
 * NOT covered (documented): licensing (runtime/API-key) and the per-row "how did rows map to
 * layers" diagnostic (needs the actual data rows). This validator checks the CONFIG.
 *
 * Usage:   node validate-visual.cjs <path-to-visual.json> [--json] [--visual-version <version|live|preview>]
 * Exit:    0 = no errors (warnings allowed), 1 = errors, 2 = bad input.
 */

const fs = require("fs");
const path = require("path");

const RULES = JSON.parse(fs.readFileSync(path.join(__dirname, "iconmap-rules.json"), "utf8"));
const CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, "../references/generated/catalog.json"), "utf8"));
const VERSIONS = require("./lib/visual-version.cjs");
const RELEASES = VERSIONS.loadReleases(path.join(__dirname, ".."));
const VISUAL_GUID = RULES.guid ?? CATALOG.visual.guid;
const PRODUCT = CATALOG.visual.displayName;

// Defaults the checks below fall back on: the visual's own (via the generated rules),
// then these for anything the generator could not read. Layer switches not found default off.
const FALLBACK_DEFAULTS = {
  "circlesConfiguration.includeCircleLayer": true, // circles default ON
  "imageConfiguration.imageSource": "data",
  "h3Configuration.h3Source": "coordinates",
};
const DEFAULTS = new Proxy({}, { get: (_, key) => {
  const [g, p] = String(key).split(".");
  const d = RULES.defaults?.[g]?.[p];
  if (d !== undefined) return d;
  if (FALLBACK_DEFAULTS[key] !== undefined) return FALLBACK_DEFAULTS[key];
  return /\.include\w*Layer\w*$/.test(String(key)) ? false : undefined;
} });

// PBIR aggregation Function codes (Microsoft expressions reference): 0=Sum 1=Avg 2=Count 3=Min 4=Max 5=CountNonNull 6=Median 7=StDev 8=Var
const AGG = { 0: "Sum", 1: "Avg", 2: "Count", 3: "Min", 4: "Max", 5: "CountNonNull", 6: "Median", 7: "StDev", 8: "Var" };
const RECOMMENDED_AGG = {
  Latitude: 1, Longitude: 1, DestinationLatitude: 1, DestinationLongitude: 1,
  Size: 0, ColumnHeight: 0, H3Weight: 0, HeatmapWeight: 0,
  imageWKT: 3, featureRef: 3,
};
// Roles capped at one projection by capabilities.json's conditions. category and tooltip take many, and so do the
// roles the conditions leave uncapped (featureRef, imageWKT).
const SINGLE_PROJECTION_ROLES = new Set(Object.entries(Object.assign({}, ...(CATALOG.conditions ?? []))).filter(([, c]) => c?.max === 1).map(([r]) => r));
// "...Coordinates" cell sources aggregate lon/lat rows; the others take a cell ID per row
const isCoordinateSource = (src) => String(src ?? "").toLowerCase().endsWith("coordinates");
const POINT_LAYERS = [ // layers whose rows are subject to the dataMaxRows window
  ["circlesConfiguration", "includeCircleLayer"], ["imageConfiguration", "includeImageLayer"],
  ["heatmapConfiguration", "includeHeatmapLayer"], ["columnConfiguration", "includeColumnLayer"],
  ["linesConfiguration", "includeLinesLayer"], ["h3Configuration", "includeH3Layer"],
  ["modelConfiguration", "includeModelLayer"],
];

// ---------- helpers ----------
const stripQuotes = (v) => (typeof v !== "string" ? v : v.replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1"));

function getSetting(visual, group, prop, def) {
  const entries = visual?.visual?.objects?.[group];
  if (!Array.isArray(entries)) return def;
  for (const e of entries) { if (e.selector) continue; const lit = e?.properties?.[prop]?.expr?.Literal?.Value; if (lit !== undefined) return lit; }
  for (const e of entries) { const lit = e?.properties?.[prop]?.expr?.Literal?.Value; if (lit !== undefined) return lit; }
  return def;
}
const getBool = (v, g, p) => { const x = getSetting(v, g, p, undefined); return x === undefined ? DEFAULTS[`${g}.${p}`] : stripQuotes(String(x)) === "true"; };
const getStr = (v, g, p) => { const x = getSetting(v, g, p, undefined); return x === undefined ? DEFAULTS[`${g}.${p}`] : stripQuotes(String(x)); };

// ---------- load ----------
const args = process.argv.slice(2);
const asJson = args.includes("--json");
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--visual-version");
if (!file) { console.error("usage: node validate-visual.cjs <visual.json> [--json] [--visual-version <version|live|preview>]"); process.exit(2); }
let TARGET;
try { TARGET = VERSIONS.resolveTarget(RELEASES, { argv: args }); }
catch (e) { console.error(e.message); process.exit(2); }

let visual;
try { visual = JSON.parse(fs.readFileSync(file, "utf8")); }
catch (e) { console.error(`Cannot read/parse ${file}: ${e.message}`); process.exit(2); }

const errors = [], warnings = [];
const err = (group, title, msg) => errors.push({ group, title, msg });
const warn = (group, title, msg) => warnings.push({ group, title, msg });

const vt = visual?.visual?.visualType || visual?.visualType;
if (vt !== VISUAL_GUID) { console.error(`Not an ${PRODUCT} visual (visualType=${vt || "missing"}). Expected ${VISUAL_GUID}.`); process.exit(2); }

// ---------- parse queryState roles ----------
const queryState = visual?.visual?.query?.queryState || {};
const roleProjs = {}; // role -> [{kind, func, active}]
for (const role of Object.keys(queryState)) {
  roleProjs[role] = (queryState[role]?.projections || []).map((p) => {
    const kind = Object.keys(p.field || {})[0];
    const func = p.field?.Aggregation?.Function;
    return { kind, func, active: p.active === true };
  });
}
const has = (role) => Array.isArray(roleProjs[role]) && roleProjs[role].length > 0;

// =================================================================
// TIER B — projection well-formedness, aggregation convention, count
// =================================================================
for (const role of Object.keys(roleProjs)) {
  if (!RULES.roles[role]) { warn("query", role, `Unknown data role "${role}" — not one of: ${Object.keys(RULES.roles).join(", ")}. It will be ignored.`); continue; }
  const kind = RULES.roles[role].kind;
  const projs = roleProjs[role];
  if (SINGLE_PROJECTION_ROLES.has(role) && projs.length > 1)
    warn("query", role, `Role "${role}" has ${projs.length} projections but accepts only one. Extra projections are ignored.`);
  for (const pr of projs) {
    if (kind === "Measure" && pr.kind === "Column")
      err("query", role, `Role "${role}" is a Measure-kind role but is bound with a bare "Column" projection. It must be an "Aggregation" (Avg for Latitude/Longitude, Min/CountNonNull for imageWKT/featureRef, Sum for Size/H3Weight) or a "Measure". A bare Column makes Power BI reject the dataview, so EVERY layer reports "required fields are not populated".`);
    if (kind === "Grouping" && (pr.kind === "Aggregation" || pr.kind === "Measure"))
      warn("query", role, `Role "${role}" is a Grouping role (row ID) but is bound as ${pr.kind}. It should be a plain Column.`);
    // aggregation function convention
    if (pr.kind === "Aggregation" && RECOMMENDED_AGG[role] !== undefined && pr.func !== undefined && pr.func !== RECOMMENDED_AGG[role])
      warn("query", role, `Role "${role}" uses aggregation ${AGG[pr.func] || pr.func} but ${AGG[RECOMMENDED_AGG[role]]} is expected (data-roles.md). e.g. summing Latitude/Longitude misplaces points; geometry/ref fields use Min/CountNonNull.`);
  }
}
if (has("category") && !roleProjs.category.some((p) => p.active))
  warn("query", "category", `The "category" (ID) projection should set "active": true.`);

// =================================================================
// TIER A — field / layer validation (replicates minimumFieldValidation)
// =================================================================
let layerMsgs = 0;
if (Object.keys(queryState).length === 0) {
  err("dataLayers", "Not enough fields", "The map requires the ID field and at least one other field to be populated");
} else {
  if (getBool(visual, "circlesConfiguration", "includeCircleLayer") && (!has("Longitude") || !has("Latitude") || !has("category") || !has("Size"))) {
    err("dataLayers", "Circles", "The Circle layer is currently enabled but the required fields are not populated. In order to draw circles on the map you need to have the ID, Longitude (X), Latitude (Y), and Circle Size fields populated."); layerMsgs++;
  }
  if (!has("featureRef") && (getBool(visual, "geoJsonConfiguration", "includeGeoJsonLayerMulti") || getBool(visual, "vectorTileConfiguration", "includeVectorTileLayer") || getBool(visual, "esriFeatureConfiguration", "includeEsriFeatureLayer"))) {
    err("dataLayers", "Feature Reference", "The Feature Reference field is required to draw shapes from files, ArcGIS feature layers or vector tiles. This field is used to join your shape data to the data in your Power BI dataset."); layerMsgs++;
  }
  if (getBool(visual, "heatmapConfiguration", "includeHeatmapLayer") && (!has("category") || !has("HeatmapWeight") || !has("Longitude") || !has("Latitude"))) {
    err("dataLayers", "Heatmap", "The Heatmap layer is currently enabled but the required fields are not populated. In order to draw a heatmap on the map you need to have the ID, Longitude (X), Latitude (Y) and Heatmap Weight fields populated."); layerMsgs++;
  }
  if (getBool(visual, "linesConfiguration", "includeLinesLayer") && (!has("category") || !has("Longitude") || !has("Latitude") || !has("DestinationLongitude") || !has("DestinationLatitude"))) {
    err("dataLayers", "Lines", "The Lines layer is currently enabled but the required fields are not populated. In order to draw lines on the map you need to have the ID, Longitude (X), Latitude (Y), Destination Longitude and Destination Latitude fields populated."); layerMsgs++;
  }
  if (getBool(visual, "wktConfiguration", "includeWktLayer") && (!has("imageWKT") || !has("category"))) {
    err("dataLayers", "WKT", "The WKT / GeoJSON (from data) layer is currently enabled but the required fields are not populated. In order to draw WKT or GeoJSON shapes from your Power BI dataset on the map you need to have the ID and Images / WKT / GeoJSON fields populated."); layerMsgs++;
  }
  if (getBool(visual, "imageConfiguration", "includeImageLayer")) {
    const src = getStr(visual, "imageConfiguration", "imageSource");
    if ((!has("imageWKT") && src === "data") || !has("category") || !has("Longitude") || !has("Latitude")) {
      err("dataLayers", "Images", "The Images layer is currently enabled but the required fields are not populated. In order to place images on the map you need to have the ID, Longitude (X), Latitude(Y) and Images / WKT / GeoJSON fields populated, unless you set the image source as 'Custom URL' or 'Icon Library'."); layerMsgs++;
    }
  }
  if (getBool(visual, "h3Configuration", "includeH3Layer")) {
    // Cells: H3, S2, A5, Geohash or custom shapes, chosen by h3Source
    const src = getStr(visual, "h3Configuration", "h3Source");
    const s = String(src).toLowerCase();
    const lt = s.startsWith("s2") ? "S2 cells" : s.startsWith("a5") ? "A5 cells" : s.startsWith("geohash") ? "Geohash cells" : s.startsWith("customshapes") ? "custom shapes" : "H3 hexagons";
    if (isCoordinateSource(src) && (!has("H3Weight") || !has("category") || !has("Longitude") || !has("Latitude"))) {
      err("dataLayers", "H3", `The Cells layer is currently enabled but the required fields are not populated. In order to draw ${lt} from longitude and latitude coordinates on the map you need to have the ID, Longitude (X), Latitude (Y) and Cell Weight (H3Weight) fields populated.`); layerMsgs++;
    }
    if (!isCoordinateSource(src) && (!has("H3Weight") || !has("category"))) {
      err("dataLayers", "H3", `The Cells layer is currently enabled but the required fields are not populated. In order to draw ${lt} on the map using cell IDs, you need to have the ID and Cell Weight (H3Weight) fields populated. The ID field carries the cell ID.`); layerMsgs++;
    }
  }
  // a row with both a Size and a Column Height draws neither a circle nor a column
  if (getBool(visual, "columnConfiguration", "includeColumnLayer") && getBool(visual, "circlesConfiguration", "includeCircleLayer") && has("Size") && has("ColumnHeight"))
    warn("dataLayers", "Columns", "Circles and Columns are both on and both Size and Column Height are bound. A row carrying BOTH values draws nothing: give circle rows a Size and a null Column Height, and column rows the reverse.");
  if (layerMsgs > 1)
    err("dataLayers", "Multiple layers", "To display multiple data-bound layers on the map, it is necessary to ensure that each row of data only provides values for the fields required by the intended layer. For example if you have a shape layer (from file) and a circle layer, the rows of data relating to the circles should contain a null value for the Feature Reference field, and the rows relating to the shape layer should have null values for the Longitude, Latitude and Circle Size fields.");
}

// =================================================================
// TIER C/D/E — per object property: enum, encoding, binding hygiene
// =================================================================
const objects = visual?.visual?.objects || {};
const numLiteral = /^-?\d+(\.\d+)?[DLM]$/; // 10D, 240000L, 1.5D, decimal M
for (const group of Object.keys(objects)) {
  const entries = Array.isArray(objects[group]) ? objects[group] : [];
  for (const entry of entries) {
    const props = entry?.properties || {};
    const hasWildcard = !!entry?.selector?.data?.some?.((d) => d?.dataViewWildcard);
    for (const prop of Object.keys(props)) {
      const key = `${group}.${prop}`;
      const type = VERSIONS.typeFor(RELEASES, TARGET, key, RULES.types[key]);   // as the target release reads it
      const pv = props[prop];
      const literal = pv?.expr?.Literal?.Value;            // bool/numeric/text/enum literal
      const isFillRule = !!(pv?.expr?.FillRule || pv?.solid?.color?.expr?.FillRule);
      const isMeasure = !!(pv?.expr?.Measure || pv?.solid?.color?.expr?.Measure);
      const isThemeColor = !!pv?.solid?.color?.expr?.ThemeDataColor;
      const isSolid = pv?.solid !== undefined;

      // E — data-driven (FillRule/Measure) must sit in a wildcard block
      if ((isFillRule || isMeasure) && !hasWildcard)
        warn(group, prop, `Data-driven binding (${isFillRule ? "FillRule" : "Measure"}) on ${key} is in a block without a wildcard selector — it will not apply per row. Move it to a second block with "selector":{"data":[{"dataViewWildcard":{"matchingOption":0}}]}.`);

      // C — enum membership
      if (type === "enum" && literal !== undefined) {
        const allowed = RULES.enums[key]; const val = stripQuotes(String(literal));
        if (allowed && !["true", "false"].includes(val) && !allowed.includes(val))
          warn(group, prop, `Value "${val}" is not a recognised option for ${key} — the visual will silently fall back to its default. Allowed: ${allowed.map((x) => `'${x}'`).join(", ")}.`);
      }

      // C2 — fixed-value text props (h3Source, linesBehavior, labelStyle…): the generator reads their choices from
      // the visual's source into RULES.enums, since capabilities.json types them as plain text
      if (type === "text" && literal !== undefined && RULES.enums[key]) {
        const allowed = RULES.enums[key]; const val = stripQuotes(String(literal));
        if (!allowed.some((v) => v.toLowerCase() === val.toLowerCase()))
          warn(group, prop, `Value "${val}" is not one of the choices the visual offers for ${key}. Allowed: ${allowed.map((v) => `'${v}'`).join(", ")}.`);
      }

      // D — value encoding (only when bound to a Literal)
      if (literal !== undefined) {
        if (typeof literal !== "string") {
          warn(group, prop, `${key} Literal Value must be a STRING (got ${typeof literal}). e.g. bool → "true", number → "10D", text → "'x'".`);
        } else if (type === "bool" && !["true", "false"].includes(literal)) {
          warn(group, prop, `${key} is boolean — Value must be "true" or "false" (string), got "${literal}".`);
        } else if ((type === "numeric" || type === "integer") && !numLiteral.test(literal)) {
          warn(group, prop, `${key} is numeric — Value must be a number with a D (double) or L (integer) suffix, e.g. "10D" / "240000L". Got "${literal}" — without the suffix it is parsed as text and ignored.`);
        } else if ((type === "text" || type === "enum") && !/^'.*'$/.test(literal)) {
          warn(group, prop, `${key} is text/enum — Value must be single-quoted inside the string, e.g. "'iconMap'". Got "${literal}" — unquoted, it is treated as a column reference and ignored.`);
        }
      }
      // D — fill must use the solid.color (or FillRule) wrapper, not a bare Literal/expr
      if (type === "fill" && !isSolid && !isFillRule) {
        if (pv?.expr !== undefined)
          warn(group, prop, `${key} is a colour property — wrap it as {"solid":{"color":{"expr":…}}} (or a FillRule), not a bare expr.`);
      }
    }
  }
}

// =================================================================
// TIER F — dataMaxRows truncation
// =================================================================
const pointLayerOn = POINT_LAYERS.some(([g, p]) => getBool(visual, g, p));
if (pointLayerOn) {
  const dmr = getSetting(visual, "map", "dataMaxRows", undefined);
  if (dmr === undefined)
    warn("map", "dataMaxRows", "A point-based layer is enabled but map.dataMaxRows is not set — the visual defaults to 30000 rows and silently truncates larger layers (you'd see only the top-sorted region). Set it to the next multiple of 30000 above your distinct row count, e.g. \"240000L\".");
}

// =================================================================
// Card labels: a card draws at fontSize / max(fontSize, fontSize2) of its typeset size (image included), and
// fontSize2 (the zoomed-in size) defaults to 16 - so fontSize 11 on its own shrinks every card to ~69%.
// =================================================================
{
  const style = stripQuotes(String(getSetting(visual, "labels", "labelStyle", "'classic'")));
  const fs1 = getSetting(visual, "labels", "fontSize", undefined), fs2 = getSetting(visual, "labels", "fontSize2", undefined);
  if (["glass", "glassDark", "card", "neon"].includes(style) && fs1 !== undefined && fs2 === undefined)
    warn("labels", "fontSize2", `labels.labelStyle is the '${style}' card style and labels.fontSize is set (${fs1}) but labels.fontSize2 is not: cards draw at fontSize / max(fontSize, fontSize2) and fontSize2 defaults to 16, so the whole card (image included) shrinks. Set fontSize2 too, usually to the same value.`);
}

// =================================================================
// TIER G — custom-visual registration (if the report.json can be found)
// =================================================================
try {
  let dir = path.dirname(path.resolve(file));
  let reportJson = null;
  for (let i = 0; i < 7 && dir; i++) {
    const cand = path.join(dir, "report.json");
    if (fs.existsSync(cand)) { reportJson = cand; break; }
    const parent = path.dirname(dir); if (parent === dir) break; dir = parent;
  }
  if (reportJson) {
    const rep = JSON.parse(fs.readFileSync(reportJson, "utf8"));
    const reg = rep.publicCustomVisuals || rep?.resourcePackages || [];
    const list = Array.isArray(reg) ? reg : [];
    if (!list.includes(VISUAL_GUID))
      err("report.json", "publicCustomVisuals", `${path.basename(reportJson)} does not list "${VISUAL_GUID}" in publicCustomVisuals — the custom visual will not load. Add it to the publicCustomVisuals array.`);
  }
} catch { /* registration check is best-effort */ }

// =================================================================
// TIER I — GeoJSON overlay slots vs the layer count
//   The renderer loops slots 1..overlays.geoJSONFileNumberOfLayers, and that
//   count DEFAULTS TO 1. Embedding a file in geoJSONFileStore2..5 without
//   raising it means the overlay is never looked at: no error, no empty layer,
//   nothing in the Format pane. Same silent-failure family as tier H.
// =================================================================
{
  const declared = Number(String(getSetting(visual, "overlays", "geoJSONFileNumberOfLayers", 1)).replace(/[LD]$/, "")) || 1;
  const master = String(getSetting(visual, "overlays", "geoJSONFile", "false")) === "true";
  const anyStore = [1, 2, 3, 4, 5].some(n => stripQuotes(String(getSetting(visual, "geoJSONFileOverlay", n === 1 ? "geoJSONFileStore" : `geoJSONFileStore${n}`, "") ?? "")));
  if (anyStore && !master) {
    err("overlays", "geoJSONFile",
      "an embedded GeoJSON overlay is present but overlays.geoJSONFile is false — that is the master 'Layer Selection' toggle and it gates every render path, GL and Leaflet. Set it true.");
  }
  for (let n = 1; n <= 5; n++) {
    const prop = n === 1 ? "geoJSONFileStore" : `geoJSONFileStore${n}`;
    const store = stripQuotes(String(getSetting(visual, "geoJSONFileOverlay", prop, "") ?? ""));
    if (!store) continue;
    if (n > declared) {
      err("overlays", "geoJSONFileNumberOfLayers",
        `geoJSONFileOverlay.${prop} holds an embedded file but overlays.geoJSONFileNumberOfLayers is ${declared}, so the renderer never reaches slot ${n}. Set it to at least ${n}.`);
    }
    const slot = n === 1 ? "overlays" : `geoJSONOverlay${n}`;
    const visible = stripQuotes(String(getSetting(visual, slot, "geoJSONFileVisible", "yes") ?? "yes")).toLowerCase();
    if (visible !== "yes") warn(slot, "geoJSONFileVisible", `slot ${n} has an embedded file but geoJSONFileVisible is '${visible}'.`);
  }
}

// =================================================================
// TIER H — catalog StoredLayerConfig completeness
//   A populated catalogLayerN.config that omits sub-config blocks RENDERS fine
//   but BLANKS the visual's Format pane: the formatting model reads
//   config.lineConfig.*, config.pointConfig.*, config.extrusionConfig.*,
//   config.labelConfig.*, config.selectedStyle.* etc. and throws when absent.
//   The catalog dialog always writes the full shape; build_catalog_layer_config
//   historically emitted a subset. This catches it before Desktop is opened.
// =================================================================
const CATALOG_REQUIRED = [
  "fillConfig", "extrusionConfig", "outlineConfig", "lineConfig", "pointConfig",
  "labelConfig", "visibilityConfig", "filterConfig", "selectedStyle",
  "dataBindingField", "hideUnmatchedFeatures", "autoZoomToMatched",
];
for (let n = 1; n <= (RULES.catalogSlots ?? 10); n++) {
  const group = `catalogLayer${n}`;
  const raw = getSetting(visual, group, "config", undefined);
  if (raw === undefined) continue;
  const s = stripQuotes(String(raw));
  if (s === "") continue;                       // empty slot — nothing to render
  let cfg;
  try { cfg = JSON.parse(s); }
  catch (e) { err(group, "config", `${group}.config is not valid JSON (${e.message}). It must be a JSON-stringified StoredLayerConfig.`); continue; }
  const missing = CATALOG_REQUIRED.filter((k) => !(k in cfg));
  if (missing.length) {
    err(group, "config", `${group}.config is an INCOMPLETE StoredLayerConfig — missing block(s): ${missing.join(", ")}. The layer will RENDER but the visual's Format pane goes blank (the formatting model reads these blocks and throws when they are absent). Embed a COMPLETE config — every one of: ${CATALOG_REQUIRED.join(", ")} (each present, even if its type is 'none'). The catalog dialog and a fixed build_catalog_layer_config write the full shape.`);
  } else if (cfg.fillConfig && typeof cfg.fillConfig === "object") {
    // The catalog dialog writes these fillConfig fields on EVERY fill type (even
    // single-color / none). Omitting them blanks the Format pane AND makes the layer
    // un-editable in the catalog UI (the edit form reads availableProperties etc.).
    const FILL_REQUIRED = ["fillRules", "selectedProperty", "propertyDescription", "gradientStops", "availableProperties"];
    const fmiss = FILL_REQUIRED.filter((k) => !(k in cfg.fillConfig));
    if (fmiss.length)
      err(group, "config", `${group}.config.fillConfig is missing field(s): ${fmiss.join(", ")}. The catalog dialog writes all of these regardless of fillType — without them the layer can't be opened/edited in the catalog UI (and the Format pane may blank). Add each (empty [] / "" where not applicable).`);
  }
}

// =================================================================
// TIER J — map engine and basemap (rules generated from the visual's source)
// =================================================================
{
  const sources = RULES.mapSources ?? {};
  const mapSource = getStr(visual, "background", "mapSource") ?? "iconMap";
  const fieldsBound = Object.keys(queryState).length > 0;
  const layerOn = (name) => { const l = CATALOG.layers?.[name]; if (!l) return false; const [g, p] = l.gate.split("."); return getBool(visual, g, p.split(" ")[0]); };
  const marker = stripQuotes(String(getSetting(visual, "map", "engineFirstSeenEmpty", "false"))) === "true";
  if (RULES.engine?.property) {
    // Two engines: map.engine maplibre (Modern) / leaflet (Legacy). Power BI writes a property only when it differs
    // from the default, so a report with fields bound and NO engine is read as an existing map: it opens on Legacy
    // and saves engine 'leaflet' the first time it is edited.
    const stored = getSetting(visual, "map", "engine", undefined);
    const engine = stored !== undefined ? stripQuotes(String(stored)) : (marker ? "maplibre" : "leaflet");
    const engineName = (e) => (e === "maplibre" ? "Modern" : "Legacy");
    if (stored === undefined && fieldsBound && !marker)
      warn("map", "engine", `map.engine is not set and map.engineFirstSeenEmpty is absent, so ${PRODUCT} treats this as an existing report and opens it on the LEGACY engine (and saves engine 'leaflet' the first time it is edited). For the Modern engine a new map gets, write map.engine 'maplibre' and map.engineFirstSeenEmpty true (build-visual.mjs does).`);
    else if (stored === undefined && marker)
      warn("map", "engine", "map.engine is not set: the visual picks Modern from the new-map marker, but an author without WebGL 2 gets (and saves) Legacy. Write map.engine 'maplibre' to pin it.");
    const drawn = sources[engine]?.background ?? [];
    if (drawn.length && !drawn.includes(mapSource)) {
      const other = Object.entries(sources).filter(([e, s]) => e !== engine && s.background.includes(mapSource)).map(([e]) => e);
      err("background", "mapSource", `background.mapSource '${mapSource}' is not drawn on the ${engineName(engine)} engine. ${other.length ? `Only ${engineName(other[0])} draws it: set map.engine '${other[0]}', or ` : ""}pick one of: ${drawn.join(", ")}.`);
    }
    if (engine === "leaflet") {
      const gl = getSetting(visual, "map", "glDataLayer", undefined);
      // a NEW Legacy map (marker) starts with the GL data layer on; an existing one keeps it off
      const glOn = gl !== undefined ? stripQuotes(String(gl)) === "true" : marker;
      for (const [name, l] of Object.entries(CATALOG.layers ?? {}))
        if (l.engines && !l.engines.includes("leaflet") && layerOn(name))
          err("dataLayers", name, `The ${name} layer is drawn only on the Modern engine and this report is on Legacy, so nothing draws. Set map.engine 'maplibre'.`);
      const lb = String(getStr(visual, "linesConfiguration", "linesBehavior") ?? "").toLowerCase();
      if (layerOn("lines") && ["3d", "flowtree", "routes"].includes(lb))
        warn("linesConfiguration", "linesBehavior", `Line Shape '${lb}' is Modern-only; on Legacy the visual draws ${lb === "flowtree" ? "Flow" : lb === "routes" ? "Straight" : "flat lines"} instead.`);
      if (layerOn("esriFeature") && glOn)
        err("esriFeatureConfiguration", "includeEsriFeatureLayer", `On the Legacy engine the ArcGIS feature layer is drawn only with map.glDataLayer OFF${gl === undefined ? " (a new Legacy map defaults it ON)" : ""}. Set map.glDataLayer false (catalog and PMTiles layers then stop drawing), or use the Modern engine, which draws both.`);
      const catalogUsed = Array.from({ length: RULES.catalogSlots ?? 10 }, (_, i) => stripQuotes(String(getSetting(visual, `catalogLayer${i + 1}`, "config", "") ?? ""))).some(Boolean);
      if (catalogUsed && !glOn)
        err("map", "glDataLayer", "Catalog layers are drawn only with map.glDataLayer ON on the Legacy engine. Set it true, or use the Modern engine.");
    }
  } else if (sources.maplibre) {
    // one engine: background.* draws a fixed set, the other providers only from a saved basemap list
    const s = sources.maplibre;
    const list = stripQuotes(String(getSetting(visual, "basemaps", "config", "") ?? ""));
    if (!s.background.includes(mapSource)) {
      if ((s.basemapList ?? []).includes(mapSource)) {
        if (!(marker && list))
          err("background", "mapSource", `background.mapSource '${mapSource}' is drawn by ${PRODUCT} only from a saved basemap list (map.engineFirstSeenEmpty true + basemaps.config). Without one the map is blank: use ${s.background.join(", ")}, or save a basemap list.`);
      } else {
        err("background", "mapSource", `background.mapSource '${mapSource}' is not drawn by ${PRODUCT} at all (capabilities.json lists it, no code path renders it). Use one of: ${s.background.join(", ")}.`);
      }
    }
  }
}

// =================================================================
// TIER K - basemap list (basemaps.config), read as the visual's parseSet reads it
// =================================================================
{
  const raw = getSetting(visual, "basemaps", "config", undefined);
  const text = raw === undefined ? "" : stripQuotes(String(raw));
  if (text.trim()) {
    const KINDS = ["iconMap", "catalog", "esri", "azureMaps", "mappable", "ordnanceSurvey", "raster", "vector", "wms", "none"];
    // entries whose style is a MapLibre style document a patch can change (the visual's canCustomise)
    const canCustomise = (s) => s.kind === "iconMap" || s.kind === "catalog" || s.kind === "vector"
      || (s.kind === "esri" && ["arcGIS", "osm", "custom"].includes(s.mode)) || (s.kind === "ordnanceSurvey" && s.style === "vector");
    let set;
    try { set = JSON.parse(text); }
    catch (e) { err("basemaps", "config", `basemaps.config is not valid JSON (${e.message}): the visual ignores the list and draws background.*. Write it with basemap-style.mjs or the "basemap" spec key.`); }
    if (set !== undefined) {
      if (!set || typeof set !== "object" || !Array.isArray(set.entries)) {
        err("basemaps", "config", `basemaps.config must be { "v": 1, "active": "<entry id>", "entries": [ ... ] }; the visual ignores anything else and draws background.*.`);
      } else {
        const usable = set.entries.filter((e) => e && typeof e === "object" && e.source && typeof e.source.kind === "string" && String(e.id ?? ""));
        if (!usable.length) err("basemaps", "config", `basemaps.config has no usable entries (each needs an "id" and a "source" with a "kind"): the visual ignores the list and draws background.*.`);
        else {
          if (usable.length < set.entries.length) warn("basemaps", "config", `${set.entries.length - usable.length} basemaps.config entr${set.entries.length - usable.length === 1 ? "y has" : "ies have"} no id or source.kind; the visual drops them.`);
          if (!usable.some((e) => String(e.id) === String(set.active))) err("basemaps", "config", `basemaps.config "active" ('${set.active}') is not one of the entries (${usable.map((e) => e.id).join(", ")}): the map opens on '${usable[0].id}' instead.`);
          const ids = usable.map((e) => String(e.id));
          const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
          if (dup.length) warn("basemaps", "config", `basemaps.config repeats entry id(s) ${[...new Set(dup)].join(", ")}: the picker and the default use the first.`);
          for (const e of usable) {
            const s = e.source;
            if (!KINDS.includes(s.kind)) warn("basemaps", "config", `basemaps.config entry '${e.id}': source kind '${s.kind}' is not one the visual draws (${KINDS.join(", ")}).`);
            if (e.patch !== undefined) {
              if (!(e.patch && typeof e.patch === "object" && Array.isArray(e.patch.layers))) warn("basemaps", "config", `basemaps.config entry '${e.id}': "patch" is not a style patch ({ root, layers: [...] }); the visual ignores it.`);
              else if (!canCustomise(s)) warn("basemaps", "config", `basemaps.config entry '${e.id}': a style patch on a '${s.kind}' source. Patches change MapLibre vector styles (Icon Map, catalog, vector, ArcGIS styles, OS vector); this one will not fit and the basemap draws as published.`);
            }
            if (s.kind === "iconMap" && !String(s.url ?? "")) err("basemaps", "config", `basemaps.config entry '${e.id}': an Icon Map entry needs source.url (a style from styles.iconmappro.com).`);
            if (s.kind === "iconMap" && !String(e.attribution ?? "")) warn("basemaps", "config", `basemaps.config entry '${e.id}' has no "attribution": the map loses the Icon Map credit line. Copy it from styles.json (basemap-style.mjs writes it).`);
          }
          const active = usable.find((e) => String(e.id) === String(set.active)) ?? usable[0];
          if (active.patch && getBool(visual, "background", "iconMapHillShade"))
            warn("background", "iconMapHillShade", `the default basemap '${active.id}' carries a style patch, and the visual adds the hillshade layer before applying it: the patch lists only the style's own layers, so the hillshade is dropped. Use terrain (the terrain object) or an unpatched entry for relief.`);
        }
      }
    }
    // the gate (the visual's usesBasemapSet): the marker, and on Icon Map Pro the Modern engine
    const marker = stripQuotes(String(getSetting(visual, "map", "engineFirstSeenEmpty", "false"))) === "true";
    if (!marker) warn("basemaps", "config", "basemaps.config is set but map.engineFirstSeenEmpty is not true: the visual reads a basemap list only on a map stamped as new, so it ignores the list and draws background.*. Write map.engineFirstSeenEmpty true (build-visual.mjs does).");
    else if (RULES.engine?.property && stripQuotes(String(getSetting(visual, "map", "engine", "'maplibre'"))) === "leaflet")
      warn("basemaps", "config", "basemaps.config is set but map.engine is 'leaflet' (Legacy): the basemap list is drawn only on the Modern engine. Write map.engine 'maplibre'.");
  }
}

// =================================================================
// TIERS M and N - 3D Models and BIM Models: the fields each needs and the hidden JSON sets their pickers write
// =================================================================
// a property bound per row (conditional formatting: a wildcard entry whose value is not a literal)
const boundPerRow = (group, prop) => (objects[group] ?? []).some((e) => e?.selector?.data?.some?.((d) => d?.dataViewWildcard)
  && e.properties?.[prop] !== undefined && e.properties[prop]?.expr?.Literal === undefined);
function jsonProp(group, prop) {
  const raw = getSetting(visual, group, prop, undefined);
  const text = raw === undefined ? "" : stripQuotes(String(raw));
  if (!text.trim()) return { text: "" };
  try { return { text, value: JSON.parse(text) }; } catch (e) { return { text, error: e.message }; }
}
const HTTPS_GLB = /^https:\/\/[^\s?#]+\.glb(?:[?#].*)?$/i;
// Format pane buttons and input boxes: the visual acts on them while the report is edited (opens a picker, moves the
// typed placement into the BIM set) and clears them. Saved in a report, they act again on the next edit.
for (const [g, props, instead] of [
  ["modelConfiguration", ["chooseModels"], 'write the models in modelConfiguration.modelSet ("modelSet" in the spec)'],
  ["bimConfiguration", ["chooseBimModels"], 'write the models in bimConfiguration.bimSet ("bimSet" in the spec)'],
  ["bimConfiguration", ["placementLatitude", "placementLongitude", "placementHeading", "placementAltitudeMode", "placementHeight", "resetPlacement", "useIfcElevation"], 'write each model\'s placement in bimConfiguration.bimSet ("placement" in the spec)'],
]) {
  for (const p of props) {
    const v = getSetting(visual, g, p, undefined);
    if (v !== undefined && stripQuotes(String(v)) !== "false" && stripQuotes(String(v)) !== "")
      warn(g, p, `${g}.${p} is a Format pane button or input box, not a setting: the visual acts on it when the report is next edited and clears it. Leave it out and ${instead}.`);
  }
}
if (CATALOG.layers?.models && getBool(visual, "modelConfiguration", "includeModelLayer")) {
  const G = "modelConfiguration";
  const fallback = CATALOG.models?.defaultBuiltin ?? "car";
  if (!has("category") || !has("Longitude") || !has("Latitude"))
    err(G, "includeModelLayer", "The 3D Models layer is on but the fields it needs are not bound: a model is drawn at each row's ID, Longitude (X) and Latitude (Y). Bind all three (Circle Size is optional and sizes the models).");
  const ms = jsonProp(G, "modelSet");
  const builtins = CATALOG.models?.builtins;
  if (ms.error) err(G, "modelSet", `modelConfiguration.modelSet is not valid JSON (${ms.error}): the visual reads it as no models and draws a ${fallback} on every row.`);
  else if (!ms.text) warn(G, "modelSet", `No models are chosen (modelConfiguration.modelSet is empty), so every row draws the built-in '${fallback}'. Give the spec a "modelSet", or choose models in the Format pane (3D Models - Models > Choose models).`);
  else {
    const set = ms.value;
    const entries = Array.isArray(set?.entries) ? set.entries : null;
    if (!entries) err(G, "modelSet", `modelConfiguration.modelSet must be { "entries": [...], "defaultId"?, "byCategoryId"? }; the visual reads anything else as no models and draws a ${fallback} on every row.`);
    else {
      const usable = entries.filter((e) => e && typeof e.id === "string" && typeof e.name === "string" && e.source && typeof e.source.kind === "string");
      if (usable.length < entries.length) warn(G, "modelSet", `${entries.length - usable.length} model set entr${entries.length - usable.length === 1 ? "y has" : "ies have"} no id, name or source.kind; the visual drops them.`);
      if (!usable.length) err(G, "modelSet", `modelConfiguration.modelSet has no usable entries, so every row draws a ${fallback}.`);
      for (const e of usable) {
        const s = e.source;
        if (s.kind === "builtin") {
          if (builtins && !builtins[s.builtinId]) err(G, "modelSet", `Model '${e.name}': '${s.builtinId}' is not a built-in model (${Object.keys(builtins).join(", ")}), so it draws nothing.`);
        } else if (s.kind === "url") {
          if (!HTTPS_GLB.test(String(s.url ?? ""))) err(G, "modelSet", `Model '${e.name}': '${s.url}' is not an https:// link to a .glb file, so it draws nothing.`);
        } else if (s.kind === "catalog" || s.kind === "org") {
          if (!/^https:\/\//i.test(String(s.url ?? ""))) err(G, "modelSet", `Model '${e.name}': a ${s.kind} model needs its durable https:// url (catalog-layer.mjs model <id> writes it).`);
        } else warn(G, "modelSet", `Model '${e.name}': source kind '${s.kind}' is not one the visual loads (builtin, catalog, org, url).`);
      }
      const ids = usable.map((e) => e.id);
      const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
      if (dup.length) warn(G, "modelSet", `The model set repeats entry id(s) ${[...new Set(dup)].join(", ")}: the first wins.`);
      if (usable.length && set.defaultId !== undefined && !ids.includes(set.defaultId)) warn(G, "modelSet", `defaultId '${set.defaultId}' is not an entry: rows draw '${usable[0].name}' instead.`);
      for (const [v, id] of Object.entries(set.byCategoryId ?? {}))
        if (!ids.includes(id)) warn(G, "modelSet", `byCategoryId maps '${v}' to '${id}', which is not an entry: those rows fall back to a model by name, a built-in id or the default.`);
    }
  }
  // the point rows the models take: every one, unless Model is bound per row (then rows with a blank value are left)
  if (!boundPerRow(G, "model")) {
    const taken = [["circlesConfiguration", "includeCircleLayer", "Circles"], ["columnConfiguration", "includeColumnLayer", "3D columns"]].filter(([g, p]) => getBool(visual, g, p)).map((x) => x[2]);
    const imageSource = getStr(visual, "imageConfiguration", "imageSource");
    if (getBool(visual, "imageConfiguration", "includeImageLayer") && imageSource !== "data") taken.push(`Images ('${imageSource}')`);
    if (taken.length) warn(G, "model", `The 3D Models layer is on and modelConfiguration.model is not bound per row, so every point row is drawn as a model and ${taken.join(", ")} ${taken.length > 1 ? "draw" : "draws"} nothing. Bind modelConfiguration.model to a column that is blank on the rows the other layers should draw, or turn ${taken.length > 1 ? "those layers" : "that layer"} off.`);
  }
  for (const [prop, sw] of [["tint", "tintModels"], ["animationSpeed", "animate"]])
    if (boundPerRow(G, prop) && !getBool(visual, G, sw)) warn(G, sw, `modelConfiguration.${prop} is bound per row but modelConfiguration.${sw} is off, so the visual does not read it. Set ${sw} true.`);
}
if (CATALOG.layers?.bim && getBool(visual, "bimConfiguration", "includeBimLayer")) {
  const G = "bimConfiguration";
  if (!has("category") || !has("featureRef"))
    err(G, "includeBimLayer", "The BIM Models layer is on but the fields it needs are not bound: it binds each row's ID to the model parts named in Feature Reference (outermost part first). Bind ID and Feature Reference, and leave Longitude, Latitude and Image / WKT blank on those rows.");
  const bs = jsonProp(G, "bimSet");
  if (bs.error) err(G, "bimSet", `bimConfiguration.bimSet is not valid JSON (${bs.error}): the visual reads it as no models and draws nothing.`);
  else if (!bs.text) warn(G, "bimSet", `No BIM models are in the layer (bimConfiguration.bimSet is empty), so nothing draws. Give the spec a "bimSet" (a .glb or .glb.gz kept in the report, or a link), or add one in the Format pane (BIM Models - Models > Choose BIM models).`);
  else {
    const entries = Array.isArray(bs.value?.entries) ? bs.value.entries : null;
    if (!entries) err(G, "bimSet", `bimConfiguration.bimSet must be { "entries": [...] }; the visual reads anything else as no models and draws nothing.`);
    else {
      const usable = entries.filter((e) => e && typeof e.id === "string" && e.source && typeof e.source.kind === "string");
      if (usable.length < entries.length) warn(G, "bimSet", `${entries.length - usable.length} BIM set entr${entries.length - usable.length === 1 ? "y has" : "ies have"} no id or source.kind; the visual drops them.`);
      if (!usable.length) err(G, "bimSet", "bimConfiguration.bimSet has no usable entries, so nothing draws.");
      const usedSlots = new Set();
      for (const e of usable) {
        const s = e.source; const name = e.name ?? e.id;
        if (s.kind === "embedded") {
          const slot = String(s.fileId ?? "").split(":")[0];
          usedSlots.add(slot);
          if (!stripQuotes(String(getSetting(visual, "bimFiles", `bimFileStore${slot}`, "") ?? "")))
            err(G, "bimSet", `BIM model '${name}' is a copy kept in the report (file id '${s.fileId}'), but bimFiles.bimFileStore${slot} is empty, so it draws nothing. Rebuild with "bimSet" from the file, or add the model in the Format pane.`);
        } else if (["url", "onelake", "org"].includes(s.kind)) {
          if (!/^https:\/\//i.test(String(s.url ?? ""))) err(G, "bimSet", `BIM model '${name}': '${s.url}' is not an https:// link, so it draws nothing.`);
        } else warn(G, "bimSet", `BIM model '${name}': source kind '${s.kind}' is not one the visual loads (embedded, onelake, org, url).`);
        const ll = e.placement?.lngLat;
        if (!Array.isArray(ll) || !Number.isFinite(+ll[0]) || !Number.isFinite(+ll[1]) || (+ll[0] === 0 && +ll[1] === 0))
          warn(G, "bimSet", `BIM model '${name}' has no placement, so it is drawn at longitude 0, latitude 0. Give it "placement" in the spec, or drag it into place with Move models on the map.`);
        if (e.partKey && !["key", "name", "attr"].includes(e.partKey.kind)) warn(G, "bimSet", `BIM model '${name}': partKey kind '${e.partKey.kind}' is not key, name or attr; parts are matched by the converter's key.`);
      }
      for (let n = 1; n <= (CATALOG.bim?.fileSlots ?? 3); n++)
        if (!usedSlots.has(String(n)) && stripQuotes(String(getSetting(visual, "bimFiles", `bimFileStore${n}`, "") ?? "")))
          warn("bimFiles", `bimFileStore${n}`, `bimFiles.bimFileStore${n} holds a file no BIM model uses: it only makes the report larger. Clear it.`);
    }
  }
  const wanted = String(getStr(visual, G, "fieldsToMatch") ?? "").split("|").map((x) => x.trim()).filter(Boolean);
  if (wanted.length && has("featureRef")) {
    const names = (queryState.featureRef?.projections ?? []).flatMap((p) => [p.queryRef, p.nativeQueryRef, p.displayName]).filter(Boolean);
    const missing = wanted.filter((w) => !names.includes(w));
    if (missing.length === wanted.length) warn(G, "fieldsToMatch", `bimConfiguration.fieldsToMatch names ${wanted.join(", ")}, none of which is a Feature Reference field (${names.join(", ")}), so the visual matches every Feature Reference field instead.`);
    else if (missing.length) warn(G, "fieldsToMatch", `bimConfiguration.fieldsToMatch names ${missing.join(", ")}, which ${missing.length === 1 ? "is not a Feature Reference field" : "are not Feature Reference fields"}; they are skipped.`);
  }
  if (boundPerRow(G, "fillColor") && !getBool(visual, G, "colorParts")) warn(G, "colorParts", "bimConfiguration.fillColor is bound per row but bimConfiguration.colorParts is off, so the parts keep the model's own colors. Set colorParts true.");
}

// ---------- V. visual version ----------
// Settings the release customers have does not know are dropped by Power BI or show nothing, so they are errors.
for (const p of VERSIONS.versionProblems(visual, RELEASES, TARGET)) err("version", p.key.replace(/^\w+:/, ""), p.message);

// ---------- report ----------
const target = { version: TARGET.version, source: TARGET.source };
if (asJson) { console.log(JSON.stringify({ file, ok: errors.length === 0, target, errors, warnings }, null, 2)); process.exit(errors.length ? 1 : 0); }
const fmt = (list) => list.map((m) => `  • [${m.group} › ${m.title}] ${m.msg}`).join("\n");
console.log(`\n${PRODUCT} pre-flight validation — ${path.basename(file)} (for ${PRODUCT} ${TARGET.version})`);
console.log("=".repeat(64));
if (errors.length) { console.log(`\n❌ ${errors.length} ERROR(S) — the visual would not render correctly:\n`); console.log(fmt(errors)); }
if (warnings.length) { console.log(`\n⚠️  ${warnings.length} WARNING(S):\n`); console.log(fmt(warnings)); }
if (!errors.length && !warnings.length) console.log("\n✓ No issues found.");
console.log(`\n${errors.length ? "FAIL" : "PASS"} — ${errors.length} error(s), ${warnings.length} warning(s).\n`);
process.exit(errors.length ? 1 : 0);
