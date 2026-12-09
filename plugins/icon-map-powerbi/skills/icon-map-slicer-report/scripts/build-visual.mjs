#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * build-visual.mjs — generate an Icon Map Slicer visual.json from a compact spec.
 *
 *   node build-visual.mjs <spec.json> [--out <visual.json>] [--validate] [--visual-version <version|live|preview>]
 *   import { buildVisual } from "./build-visual.mjs"   (returns the visual.json object)
 *
 * Spec (all keys optional except name, table, id):
 * {
 *   "name": "map_network", "position": { "x": 8, "y": 52, "width": 900, "height": 660, "z": 0 },
 *   "table": "substations_lv", "id": "sub_id",              // category role; id may be an array (drill levels)
 *   "lat": "lat", "lon": "lon",                              // Latitude/Longitude roles (Avg)
 *   "destLat": "to_lat", "destLon": "to_lon",                // lines layer destinations (Avg)
 *   "size": "kva", "height": "mva", "weight": "n", "heat": "w",   // Size / ColumnHeight / H3Weight / HeatmapWeight (Sum)
 *   "wkt": "wkt", "featureRef": "code",                     // imageWKT / featureRef (Min); featureRef may be a list (BIM levels)
 *   "time": "seen_at",                                       // Time (Min) - Icon Map Pro only: the day/night line follows it
 *       any role above may be a measure instead of a column: "wkt": { "measure": "Station badge", "table"?: "t", "name"?: "Badge" }
 *       (a measure returning raw <svg> markup in imageWKT draws it as the row's image; no data: URI needed)
 *   "tooltips": [ { "column": "name", "name": "Substation" }, { "measure": "Faults", "name": "Faults" }, { "column": "kva", "agg": "sum" } ],
 *   "layers": { "circles": { "minSize": 3, "maxSize": 9 }, "lines": { "linesBehavior": "straight" }, "wkt": {} },
 *             // circles | images | wkt | lines | h3 | heatmap | columns | geojson | vectorTiles | esriFeature | models | bim
 *   "engine": "modern",                                      // Icon Map Pro only: "modern" (default) | "legacy"; see below
 *   "color": { "column": "status_color" }                   // per-row hex column -> fill colour of every enabled data layer
 *          | { "gradient": { "column": "pct", "agg": "sum", "min": "#fff", "mid": "#f90", "max": "#900" } },
 *   "objects": { "background": { "mapSource": "iconMap" }, "map": { "dataMaxRows": 120000 }, "legend": { "enabled": true } },
 *   "catalogLayers": [ { "name": "Counties", "tilesUrl": "pmtiles://...", "layerName": "ireland", "layerAccessType": "basic",
 *                        "outlineConfig": { "outlineType": "single-color", "singleColor": "#5c6b7a" }, "zIndex": 1 } ],   // reference layers, up to the visual's slot count (20)
 *   "bindings": [ { "object": "imageConfiguration", "property": "imageWidth", "column": "img_w" } ],  // any per-row formatting property; agg defaults to sum (numeric) or min (fill/text)
 *   "geoJsonOverlays": [ { "name": "Counties", "store": "<base64(zlib(geojson))>", "zIndex": 360,
 *                          "style": { "geoJSONFileFillTransparency": 100 }, "formatting": { "showPointsAs": "circle" } } ],
 *   "modelSet": { "models": [ "car", "lorry", { "name": "Crane", "url": "https://host/crane.glb" }, <catalog-layer.mjs model output> ],
 *                 "default": "car", "byValue": { "HGV": "lorry" } },   // layers.models: the models the 3D Models layer draws
 *       (modelConfiguration.modelSet, as the model picker saves it). A built-in id is a string; "url" is a self-contained
 *       https:// .glb (CORS-enabled, or a OneLake link); "overrides" calibrates one ({ upAxis, yawOffsetDeg, unit,
 *       defaultScale, groundOffsetM }). "default" draws on every row unless modelConfiguration.model is bound per row
 *       (a binding); "byValue" maps that field's values to models. A row value that names a model or a built-in id, or
 *       is an https .glb link, needs no mapping.
 *   "bimSet": { "models": [ { "name": "Plant room", "file": "plant-room.glb.gz" },        // a copy kept in the report
 *                           { "name": "Lift", "url": "https://host/lift.glb.gz", "file"?: "lift.glb.gz",   // a link
 *                             "placement": { "lat": 51.5, "lon": -0.12, "heading": 30, "altitude": "ground", "height": 0 },
 *                             "matchBy": "key" | "name" | ["Family", "Type"] } ] },   // layers.bim: the part-tree models
 *       (bimConfiguration.bimSet, bimFiles). "file" (relative to the spec's folder) is read for its parts, attributes and
 *       IFC placement; without "url" the file itself is kept in the report (up to 25 MB, as many as the visual has
 *       bimFiles slots). A model with no "placement" goes where the file's georeference says, and needs one.
 *       "matchBy" is what rows match: the converter's key (the default, else the part name), the part name, or attributes.
 *   "slicerOutput": true,                                    // controls wildcard binding sliceLatitude/Longitude to lat/lon
 *   "basemap": { "config": "basemap.json" },                 // a basemap list (basemaps.config): a branded style from
 *                                                            // basemap-style.mjs, a saved list, or one entry; or
 *              { "style": "light", "mode": "match", "hide": ["pois"], "name": "Client" },   // themed now (CLI only: it
 *                                                            // fetches the style); + "selector": true = background.showSelector
 *   "sort": { "column": "lon", "direction": "Descending" },
 *   "drillFilterOtherVisuals": true, "title": "Optional header text"
 * }
 * Every property value is encoded from the catalog (bool -> "true", numeric -> "4L"/"0.5D", text/enum -> "'x'",
 * fill -> solid.color). Enum values are checked. Unknown object/property names throw.
 *
 * New-map stamps. Power BI saves a property only when it differs from the default, and the visual tells a NEW map
 * from an existing report by `map.engineFirstSeenEmpty`, which Desktop writes when a visual is dropped on the canvas
 * with no fields. A generated report arrives with fields already bound, so the builder writes what Desktop would:
 *   - every visual with the marker: map.engineFirstSeenEmpty = true (new-map defaults: the basemap list, zoom padding 50,
 *     world copies on, the Basemaps window instead of the Map Type dropdown)
 *   - Icon Map Pro: map.engine = 'maplibre' (Modern). Without it Pro reads the report as an existing map and opens it
 *     on Legacy. Modern always renders through WebGL, so map.glDataLayer is not written.
 *     "engine": "legacy" writes map.engine = 'leaflet' instead (for an estate without WebGL 2): map.glDataLayer is then
 *     written true (catalog and PMTiles layers need it) unless an ArcGIS feature layer is on, which Legacy draws only
 *     with it off.
 * Basemaps and layers the chosen engine does not draw throw, from the catalog's mapSources / layer engines.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { basemapSetFrom, resolveBasemapSpec, serialiseSet } from "./basemap-style.mjs";
import { createRequire } from "node:module";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CATALOG = JSON.parse(fs.readFileSync(path.resolve(HERE, "../references/generated/catalog.json"), "utf8"));
const GUID = CATALOG.visual.guid;
const VERSIONS = createRequire(import.meta.url)("./lib/visual-version.cjs");
const RELEASES = VERSIONS.loadReleases(path.resolve(HERE, ".."));
const SCHEMA = "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.9.0/schema.json";

// Power BI PBIR aggregation Function codes (verified against Microsoft's expressions reference)
export const AGG = { sum: 0, avg: 1, count: 2, min: 3, max: 4, countnonnull: 5, median: 6, stdev: 7, var: 8 };
const AGG_NAME = { 0: "Sum", 1: "Avg", 2: "Count", 3: "Min", 4: "Max", 5: "CountNonNull", 6: "Median", 7: "StDev", 8: "Var" };

const LAYER_GATE = {
  circles: ["circlesConfiguration", "includeCircleLayer"], images: ["imageConfiguration", "includeImageLayer"],
  wkt: ["wktConfiguration", "includeWktLayer"], lines: ["linesConfiguration", "includeLinesLayer"],
  h3: ["h3Configuration", "includeH3Layer"], heatmap: ["heatmapConfiguration", "includeHeatmapLayer"],
  columns: ["columnConfiguration", "includeColumnLayer"], geojson: ["geoJsonConfiguration", "includeGeoJsonLayerMulti"],
  vectorTiles: ["vectorTileConfiguration", "includeVectorTileLayer"], esriFeature: ["esriFeatureConfiguration", "includeEsriFeatureLayer"],
  models: ["modelConfiguration", "includeModelLayer"], bim: ["bimConfiguration", "includeBimLayer"],
};
// where each layer's per-row fill colour lives
const LAYER_FILL = { circles: [["circlesFormatting", "fillColor"]], wkt: [["wktFormatting", "fillColor"], ["wktFormatting", "outlineColor"]],
  lines: [["linesConfiguration", "color"]], columns: [["columnConfiguration", "color"]], images: null,
  h3: [["h3Configuration", "fillColor"]], heatmap: null, esriFeature: null,
  models: [["modelConfiguration", "tint"]], bim: [["bimConfiguration", "fillColor"]] };
// a per-row value the visual reads only while a switch is on: binding the value turns the switch on (unless the spec sets it)
const READ_WHEN = { "modelConfiguration.tint": "tintModels", "modelConfiguration.animationSpeed": "animate", "bimConfiguration.fillColor": "colorParts" };

for (const [name, gate] of Object.entries(LAYER_GATE)) {
  if (!CATALOG.objects[gate[0]] || (CATALOG.layers && !CATALOG.layers[name])) delete LAYER_GATE[name];   // not a layer in this visual
}
const ENGINE_NAMES = { modern: "maplibre", maplibre: "maplibre", legacy: "leaflet", leaflet: "leaflet" };
const engineLabel = (e) => (e === "leaflet" ? "Legacy" : "Modern");

export function literal(obj, prop, value) {
  const rec = CATALOG.objects[obj]?.properties?.[prop];
  if (!rec) throw new Error(`unknown property ${obj}.${prop} (node catalog.mjs search ${prop})`);
  if (value !== null && typeof value === "object" && (value.expr || value.solid)) return value; // already encoded
  // the type the target release reads (a property can change type between releases) and the value in that form
  const t = VERSIONS.typeFor(RELEASES, BUILD_TARGET, `${obj}.${prop}`, rec.type);
  value = VERSIONS.coerceValue(t, rec.enum, value);
  if (t === "bool") {
    if (typeof value === "string" && !["true", "false"].includes(value)) throw new Error(`${obj}.${prop} is bool; got '${value}'`);
    return { expr: { Literal: { Value: String(value === true || value === "true") } } };
  }
  if (t === "numeric" || t === "integer") {
    const n = Number(value); if (Number.isNaN(n)) throw new Error(`${obj}.${prop} is numeric; got '${value}'`);
    return { expr: { Literal: { Value: Number.isInteger(n) ? `${n}L` : `${n}D` } } };
  }
  if (t === "fill") return { solid: { color: { expr: { Literal: { Value: `'${value}'` } } } } };
  if (t === "enum" && rec.enum && !rec.enum.includes(String(value))) throw new Error(`${obj}.${prop}: '${value}' is not one of ${rec.enum.join("|")}`);
  if (t.startsWith("formatting:")) return { expr: { Literal: { Value: typeof value === "number" ? `${value}D` : `'${value}'` } } };
  // PBIR string literals carry apostrophes raw (verified against `powerbi-report-author expr encode`)
  return { expr: { Literal: { Value: `'${String(value)}'` } } };
}

const col = (table, column) => ({ Column: { Expression: { SourceRef: { Entity: table } }, Property: column } });
const meas = (table, name) => ({ Measure: { Expression: { SourceRef: { Entity: table } }, Property: name } });
const agg = (table, column, fn) => ({ Aggregation: { Expression: col(table, column), Function: fn } });
function projection(table, column, fn, display) {
  if (fn === undefined || fn === null) return { field: col(table, column), queryRef: `${table}.${column}`, nativeQueryRef: column, ...(display ? { displayName: display } : {}) };
  return { field: agg(table, column, fn), queryRef: `${AGG_NAME[fn]}(${table}.${column})`, nativeQueryRef: display ?? `${AGG_NAME[fn]} of ${column}`, ...(display ? { displayName: display } : {}) };
}
function measureProjection(table, name, display) {
  return { field: meas(table, name), queryRef: `${table}.${name}`, nativeQueryRef: name, ...(display ? { displayName: display } : {}) };
}

// A StoredLayerConfig with every block the visual's formatting model reads (see references/catalog-layers.md). Values
// mirror the catalog dialog's defaults; pass only what differs (tilesUrl/layerName/layerAccessType/fill/outline/...).
// Blocks the dialog writes beyond these (rasterConfig, rasterLegend, layerGroup, ...) pass through as given; add a
// block here when the dialog starts writing it on every layer.
export const CATALOG_CONFIG_DEFAULTS = {
  name: "", catalogLayerId: "", tilesUrl: "", layerName: "", types: [], layerAccessType: "basic", selectedStyle: {},
  fillConfig: { fillType: "none", selectedProperty: "", propertyDescription: "", gradientStops: [], singleColor: "#117865", opacity: 0.7, fillRules: [], availableProperties: [], showLegend: false, showLayerTitle: true, showFieldDescription: true, showPropertySelector: false },
  extrusionConfig: { extrusionType: "none", heightProperty: "", heightMultiplier: 500, baseHeight: 0, fixedHeight: 1000, minValue: 0, maxValue: 10, heightStops: [] },
  outlineConfig: { outlineType: "none", singleColor: "#333333", widthStops: [{ zoom: 0, width: 0.5, position: 0 }, { zoom: 22, width: 3, position: 100 }], transparency: 0, lineCap: "round", lineJoin: "round", dashArray: [4, 4], dashEnabled: false },
  lineConfig: { lineType: "none", singleColor: "#0078d4", lineWidth: 2, opacity: 1, lineRules: [], lineCap: "round", lineJoin: "round", dashArray: [], dashEnabled: false },
  pointConfig: { pointType: "none", iconField: "", iconMapping: [], defaultIcon: "", defaultIconColor: "#323130", defaultIconBackgroundColor: "#ffffff", defaultIconSize: 24, iconTransparency: 0, backgroundTransparency: 10, circleColor: "#0078d4", circleStrokeColor: "#ffffff", circleStrokeWidth: 2, circleRadius: 6 },
  labelConfig: { labelType: "none", labelField: "", fontSize: 12, color: "#333333", haloColor: "#ffffff", haloWidth: 1, offsetX: 0, offsetY: -15 },
  visibilityConfig: { minZoom: 0, maxZoom: 22 }, filterConfig: { filters: [] },
  dataBindingField: "none", hideUnmatchedFeatures: false, autoZoomToMatched: false, zIndex: 1,
};
export function completeCatalogConfig(c) {
  const d = CATALOG_CONFIG_DEFAULTS;
  const out = structuredClone(d);
  for (const [k, v] of Object.entries(c)) {
    if (k === "visible" || k === "selectedVariant") continue;
    out[k] = (v && typeof v === "object" && !Array.isArray(v) && d[k] && typeof d[k] === "object" && !Array.isArray(d[k])) ? { ...d[k], ...v } : v;
  }
  return out;
}

// ---------------------------------------------------------------- 3D Models and BIM Models
// Both layers draw from hidden JSON the Format pane's pickers write: the model set (modelConfiguration.modelSet) and the
// BIM set (bimConfiguration.bimSet, with copies of files in bimFiles). These build the same JSON from a short list.
const HTTPS_GLB = /^https:\/\/[^\s?#]+\.glb(?:[?#].*)?$/i;
const ONELAKE_URL = /^https:\/\/(?:[a-z0-9-]+-)?onelake\.(?:dfs|blob)\.fabric\.microsoft\.com\//i;
const MODEL_OVERRIDES = ["upAxis", "yawOffsetDeg", "unit", "defaultScale", "groundOffsetM"];
const MAX_BIM_BYTES = 25 * 1024 * 1024;   // the BIM model picker's limit for a copy kept in the report
const BLOCKED_GLB = { KHR_draco_mesh_compression: "Draco compression", KHR_texture_basisu: "KTX2 textures" };
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "model";
const uniqueId = (base, used) => { let id = base; for (let n = 2; used.has(id); n++) id = `${base}-${n}`; used.add(id); return id; };
const niceName = (file) => { const n = String(file).split(/[\\/?#]/).filter(Boolean).pop()?.replace(/\.glb(\.gz)?$/i, "").replace(/[-_]+/g, " ").trim() || "Model"; return n.charAt(0).toUpperCase() + n.slice(1); };

/**
 * The model set the 3D Models layer draws, from { models, default?, byValue? } (or a list of models). A model set
 * already in the picker's shape ({ entries: [...] }) is returned as it is.
 */
export function modelSetFrom(input) {
  if (!CATALOG.models) throw new Error(`"modelSet": ${CATALOG.visual.displayName} has no 3D Models layer`);
  const s = typeof input === "string" ? JSON.parse(input) : input;
  if (Array.isArray(s?.entries)) return s;
  const items = Array.isArray(s) ? s : s?.models;
  if (!Array.isArray(items) || !items.length)
    throw new Error('"modelSet" needs "models": built-in ids, { "url": "https://.../x.glb" } links or entries from catalog-layer.mjs model <id>');
  const builtins = CATALOG.models.builtins;
  const used = new Set();
  const entries = items.map((raw, i) => {
    const item = typeof raw === "string" ? { builtin: raw } : { ...raw };
    let entry;
    if (item.source) entry = { ...item };   // a whole entry (catalog-layer.mjs model <id>): kept as it is
    else if (item.builtin) {
      const id = builtins ? Object.keys(builtins).find((k) => k.toLowerCase() === String(item.builtin).toLowerCase()) : String(item.builtin);
      if (!id) throw new Error(`modelSet: '${item.builtin}' is not a built-in model (${Object.keys(builtins).join(", ")}). For anything else search the Icon Map Catalog (catalog-layer.mjs search) or link a .glb.`);
      entry = { name: item.name ?? builtins?.[id]?.name ?? id, source: { kind: "builtin", builtinId: id } };
    } else if (item.url) {
      const url = String(item.url).trim();
      if (!HTTPS_GLB.test(url)) throw new Error(`modelSet: '${url}' is not an https:// link to a .glb file (a self-contained glTF 2.0 binary; .gltf with side files is not read)`);
      entry = { name: item.name ?? niceName(url), source: { kind: "url", url } };
    } else throw new Error(`modelSet: models[${i}] needs "builtin", "url", or a whole entry with "source" (catalog-layer.mjs model <id>)`);
    delete entry.builtin; delete entry.url;
    if (item.overrides) {
      const bad = Object.keys(item.overrides).filter((k) => !MODEL_OVERRIDES.includes(k));
      if (bad.length) throw new Error(`modelSet: '${entry.name}' overrides ${bad.join(", ")}; a model can be calibrated by ${MODEL_OVERRIDES.join(", ")}`);
      entry.overrides = item.overrides;
    }
    entry.id = uniqueId(entry.id ?? slug(entry.name), used);
    return entry;
  });
  const find = (v, what) => {
    const f = String(v).trim().toLowerCase();
    const e = entries.find((x) => x.id.toLowerCase() === f) ?? entries.find((x) => String(x.name).trim().toLowerCase() === f)
      ?? entries.find((x) => x.source.kind === "builtin" && String(x.source.builtinId).toLowerCase() === f);
    if (!e) throw new Error(`modelSet: ${what} '${v}' is none of the models (${entries.map((x) => x.name).join(", ")})`);
    return e.id;
  };
  const out = { entries, defaultId: s?.default !== undefined ? find(s.default, '"default"') : entries[0].id };
  if (s?.byValue) out.byCategoryId = Object.fromEntries(Object.entries(s.byValue).map(([value, m]) => [value, find(m, `byValue '${value}' ->`)]));
  return out;
}

/**
 * What the BIM layer reads from a part-tree GLB (.glb, or .glb.gz as the BIM to Icon Map Converter writes it): its
 * named parts, the converter's keys, the part attributes and the placement written into the file. Throws on a file
 * the layer cannot draw, with the reason the picker gives.
 */
export function readBimFile(bytes, label = "BIM model") {
  let buf = Buffer.from(bytes);
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    try { buf = zlib.gunzipSync(buf); } catch { throw new Error(`${label}: this compressed file could not be unpacked`); }
  }
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${label}: not a GLB model (.glb or .glb.gz)`);
  const length = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a || 20 + length > buf.length) throw new Error(`${label}: the GLB has no readable JSON chunk`);
  const json = JSON.parse(buf.subarray(20, 20 + length).toString("utf8"));
  const blocked = [...new Set([...(json.extensionsUsed ?? []), ...(json.extensionsRequired ?? [])].filter((e) => BLOCKED_GLB[e]).map((e) => BLOCKED_GLB[e]))];
  if (blocked.length) throw new Error(`${label}: the model uses ${blocked.join(" and ")}, which the visual cannot read. Convert it with the BIM to Icon Map Converter.`);
  if ((json.buffers ?? []).some((b) => typeof b?.uri === "string" && !b.uri.startsWith("data:"))) throw new Error(`${label}: the model refers to separate files; use a self-contained .glb`);
  // a part is a node with a name or the converter's extras.iconmap, kept in its tree
  const nodes = json.nodes ?? [];
  const scene = (json.scenes ?? [])[typeof json.scene === "number" ? json.scene : 0] ?? { nodes: nodes.map((_, i) => i) };
  const attributes = new Set(); const seen = new Set();
  let parts = 0, hasKeys = false;
  const visit = (i) => {
    if (seen.has(i) || !nodes[i]) return;
    seen.add(i);
    const n = nodes[i]; const info = n.extras?.iconmap;
    if ((typeof n.name === "string" && n.name) || info) {
      parts++;
      if (info?.key) hasKeys = true;
      for (const k of Object.keys(info?.attrs ?? {})) attributes.add(k);
    }
    for (const c of n.children ?? []) visit(c);
  };
  for (const r of scene.nodes ?? []) visit(r);
  if (!parts) throw new Error(`${label}: the model has no named parts to match rows to`);
  return { partCount: parts, attributes: [...attributes], hasKeys, meta: scene.extras?.iconmapBim ?? {} };
}

/**
 * The BIM set the BIM Models layer draws, and the copies to keep in the report ({ slot: { base64, name } }), from
 * { models: [...] } (or a list). A BIM set already in the picker's shape ({ entries: [...] }) is returned as it is.
 */
export function bimSetFrom(input, { baseDir = process.cwd() } = {}) {
  if (!CATALOG.bim) throw new Error(`"bimSet": ${CATALOG.visual.displayName} has no BIM Models layer`);
  const s = typeof input === "string" ? JSON.parse(input) : input;
  if (Array.isArray(s?.entries)) return { set: s, files: {} };
  const items = Array.isArray(s) ? s : s?.models;
  if (!Array.isArray(items) || !items.length) throw new Error('"bimSet" needs "models": each a "file" (a .glb or .glb.gz) and/or a "url"');
  const files = {}; const used = new Set();
  let slot = 0;
  const entries = items.map((m, i) => {
    const where = `bimSet.models[${i}]`;
    if (!m.file && !m.url) throw new Error(`${where} needs "file" (a .glb or .glb.gz kept in the report) or "url" (an https:// or OneLake link)`);
    let info = null, bytes = null, fileName = null;
    if (m.file) {
      const p = path.resolve(baseDir, m.file);
      bytes = fs.readFileSync(p); fileName = path.basename(p);
      info = readBimFile(bytes, `${where} (${fileName})`);
    }
    const name = m.name ?? niceName(fileName ?? m.url);
    const id = uniqueId(m.id ?? slug(name), used);
    let source;
    if (m.url) {
      const url = String(m.url).trim();
      if (!/^https:\/\//i.test(url)) throw new Error(`${where}: "url" must be an https:// link that every viewer can load`);
      source = ONELAKE_URL.test(url) ? { kind: "onelake", url } : { kind: "url", url };
    } else {
      if (bytes.length > MAX_BIM_BYTES) throw new Error(`${where}: ${fileName} is ${(bytes.length / 1048576).toFixed(1)} MB; a copy kept in the report is at most 25 MB. Link to it instead ("url": a OneLake or https:// link).`);
      if (++slot > CATALOG.bim.fileSlots) throw new Error(`${where}: the visual keeps at most ${CATALOG.bim.fileSlots} model copies in a report; link to the others with "url"`);
      const fileId = `${slot}:${id}`;
      files[slot] = { base64: bytes.toString("base64"), name: fileName };
      source = { kind: "embedded", fileId, fileName, bytes: bytes.length };
    }
    // placement: the spec's, else the file's own georeference (as the picker places a converted or georeferenced IFC)
    const g = info?.meta?.georef && Array.isArray(info.meta.georef.lngLat) ? info.meta.georef : null;
    const ifc = g ? { lngLat: [g.lngLat[0], g.lngLat[1]], headingDeg: g.headingDeg || 0, elevationM: g.elevationM || 0 } : null;
    let placement;
    if (m.placement) {
      const p = m.placement;
      if (!Number.isFinite(Number(p.lat)) || !Number.isFinite(Number(p.lon))) throw new Error(`${where}: "placement" needs "lat" and "lon"`);
      if (p.altitude !== undefined && !["ground", "explicit"].includes(p.altitude)) throw new Error(`${where}: placement "altitude" is "ground" or "explicit"`);
      placement = { method: "manual", lngLat: [Number(p.lon), Number(p.lat)], headingDeg: ((Number(p.heading ?? 0) % 360) + 360) % 360,
        altitudeMode: p.altitude ?? "ground", heightM: Number(p.height ?? 0), ifc };
    } else if (ifc) placement = { method: "ifc", lngLat: ifc.lngLat, headingDeg: ifc.headingDeg, altitudeMode: "ground", heightM: 0, ifc };
    else throw new Error(`${where}: "placement" ({ "lat", "lon", "heading"? }) is needed: ${info ? "the file carries no georeference" : "the file is not read without \"file\" (give a local copy to take its placement)"}`);
    const mb = m.matchBy ?? (info && !info.hasKeys ? "name" : "key");
    const partKey = mb === "key" || mb === "name" ? { kind: mb } : { kind: "attr", names: Array.isArray(mb) ? mb : [mb] };
    if (info && partKey.kind === "attr") {
      const missing = partKey.names.filter((n) => n !== "Name" && !info.attributes.includes(n));
      if (missing.length) throw new Error(`${where}: the parts carry no ${missing.join(", ")} attribute (they carry ${info.attributes.join(", ") || "none"})`);
    }
    const meta = info ? Object.fromEntries(Object.entries({ partCount: info.partCount, triangleCount: info.meta.triangleCount, units: info.meta.units, upAxis: info.meta.upAxis, attributes: info.attributes }).filter(([, v]) => v !== undefined)) : undefined;
    return { id, name, source, placement, partKey, ...(meta ? { meta } : {}) };
  });
  return { set: { entries }, files };
}

/**
 * The release a report is written for (lib/visual-version.cjs): `visualVersion` ("1.1.0.12", "live", "preview"),
 * else --visual-version / ICONMAP_VISUAL_VERSION, else the version live on AppSource.
 */
export function targetVersion(visualVersion) {
  return VERSIONS.resolveTarget(RELEASES, visualVersion ? { argv: ["--visual-version", visualVersion] } : {});
}

let BUILD_TARGET = null;   // the release literal() encodes for while a build runs

export function buildVisual(spec, { baseDir = process.cwd(), visualVersion } = {}) {
  const target = targetVersion(visualVersion);
  let v;
  try { BUILD_TARGET = target; v = buildVisualUnchecked(spec, { baseDir }); } finally { BUILD_TARGET = null; }
  const problems = VERSIONS.versionProblems(v, RELEASES, target);
  if (problems.length) throw new Error(problems.map((p) => p.message).join("\n"));
  return v;
}

function buildVisualUnchecked(spec, { baseDir }) {
  const T = spec.table; if (!spec.name || !T || !spec.id) throw new Error("spec needs name, table, id");
  const qs = {};
  const ids = Array.isArray(spec.id) ? spec.id : [spec.id];
  qs.category = { projections: ids.map((c, i) => ({ ...projection(T, c), active: i === 0 })) };
  const roleMap = [["lat", "Latitude", AGG.avg], ["lon", "Longitude", AGG.avg], ["destLat", "DestinationLatitude", AGG.avg], ["destLon", "DestinationLongitude", AGG.avg],
    ["size", "Size", AGG.sum], ["height", "ColumnHeight", AGG.sum], ["weight", "H3Weight", AGG.sum], ["heat", "HeatmapWeight", AGG.sum], ["wkt", "imageWKT", AGG.min], ["featureRef", "featureRef", AGG.min],
    ["time", "Time", AGG.min]];
  for (const [k, role, fn] of roleMap) {
    if (!spec[k]) continue;
    if (!CATALOG.roles[role]) throw new Error(`"${k}": ${CATALOG.visual.displayName} has no ${role} role` + (role === "Time" ? " (a Time field is Icon Map Pro only; see references/choosing-the-visual.md)" : ""));
    // a role may take a measure: { "measure": "M", "table"?: "t", "name"?: "display" } (e.g. DAX that returns raw <svg> for imageWKT),
    // and featureRef a list, outermost first (the levels a BIM model's parts are matched along)
    const list = Array.isArray(spec[k]) ? spec[k] : [spec[k]];
    if (list.length > 1 && k !== "featureRef") throw new Error(`"${k}" takes one field; only "featureRef" takes a list (levels, outermost first)`);
    qs[role] = { projections: list.map((r) => (typeof r === "object" && r.measure ? measureProjection(r.table ?? T, r.measure, r.name ?? r.measure) : projection(T, r, fn))) };
  }
  if (spec.tooltips?.length) qs.tooltip = { projections: spec.tooltips.map(t => t.measure ? measureProjection(t.table ?? T, t.measure, t.name ?? t.measure) : projection(t.table ?? T, t.column, AGG[(t.agg ?? "min").toLowerCase()], t.name ?? t.column)) };

  const objects = {};
  const setProp = (obj, prop, value) => { (objects[obj] ??= [{ properties: {} }]); objects[obj][0].properties[prop] = literal(obj, prop, value); };
  // layers: enable exactly what the spec names, disable circles unless asked (its default is ON)
  const layers = spec.layers ?? { circles: {} };
  if (!("circles" in layers)) setProp("circlesConfiguration", "includeCircleLayer", false);
  for (const [layer, props] of Object.entries(layers)) {
    const gate = LAYER_GATE[layer]; if (!gate) throw new Error(`unknown layer '${layer}' (${Object.keys(LAYER_GATE).join("|")})`);
    setProp(gate[0], gate[1], true);
    if (layer === "geojson") setProp("geoJsonConfiguration", "includeGeoJsonLayer", true);
    for (const [p, v] of Object.entries(props ?? {})) {
      const obj = CATALOG.objects[gate[0]]?.properties?.[p] ? gate[0] : (Object.keys(CATALOG.objects).find(o => o.startsWith(gate[0].replace("Configuration", "")) && CATALOG.objects[o].properties[p]));
      if (!obj) throw new Error(`layer ${layer}: property '${p}' not found on ${gate[0]} or its formatting object`);
      setProp(obj, p, v);
    }
  }
  // raw objects (row cap is always explicit: the visual silently truncates at 30,000 otherwise)
  if (!spec.objects?.map?.dataMaxRows) setProp("map", "dataMaxRows", spec.rowCap ?? 30000);
  // new-map stamps (header): the marker everywhere, the Modern engine on Icon Map Pro
  const engineProp = CATALOG.engine?.property;   // "map.engine" on Icon Map Pro, null on the Slicer
  const requested = spec.engine ?? spec.objects?.map?.engine;
  if (requested !== undefined && !engineProp)
    throw new Error(`"engine" is an Icon Map Pro setting; ${CATALOG.visual.displayName} has one engine (MapLibre). Drop it.`);
  const engine = engineProp ? ENGINE_NAMES[String(requested ?? "modern").toLowerCase()] : "maplibre";
  if (!engine) throw new Error(`engine '${requested}': use "modern" or "legacy"`);
  if (CATALOG.engine?.newMapMarker && spec.objects?.map?.engineFirstSeenEmpty === undefined) setProp("map", "engineFirstSeenEmpty", true);
  if (engineProp) setProp("map", "engine", engine);
  if (engineProp && engine === "leaflet" && spec.objects?.map?.glDataLayer === undefined)
    setProp("map", "glDataLayer", !("esriFeature" in layers));   // Legacy draws ArcGIS feature layers only with it off
  for (const [obj, props] of Object.entries(spec.objects ?? {})) for (const [p, v] of Object.entries(props)) if (!(obj === "map" && p === "engine")) setProp(obj, p, v);
  // a basemap list (basemaps.config), e.g. a branded style from basemap-style.mjs. The visual reads it only on a map
  // with the new-map marker (and, on Icon Map Pro, the Modern engine); background.* is then ignored on that map.
  if (spec.basemap) {
    const bm = spec.basemap;
    if (spec.objects?.basemaps?.config !== undefined) throw new Error('"basemap" and objects.basemaps.config are the same property: use one');
    if (bm.config === undefined)
      throw new Error('"basemap": { "style": ... } is themed when the report is built (new-report.mjs, or build-visual.mjs on the command line, fetch the style). '
        + 'From code, resolve it first with basemap-style.mjs resolveBasemapSpec, or pass "config" (the file basemap-style.mjs theme --out wrote).');
    if (engineProp && engine === "leaflet") throw new Error('"basemap": a basemap list is drawn only on the Modern engine; drop "engine": "legacy"');
    if (CATALOG.engine?.newMapMarker && spec.objects?.map?.engineFirstSeenEmpty === false)
      throw new Error('"basemap": the visual reads basemaps.config only on a map with map.engineFirstSeenEmpty true');
    const cfg = bm.config;
    const set = basemapSetFrom(typeof cfg === "string" && !cfg.trim().startsWith("{") ? fs.readFileSync(path.resolve(cfg), "utf8") : cfg, `basemap.config${typeof cfg === "string" ? ` (${cfg})` : ""}`);
    setProp("basemaps", "config", serialiseSet(set));
    if (bm.selector !== undefined) setProp("background", "showSelector", !!bm.selector);
  }
  // what this engine draws (catalog.json: mapSources per engine, layers[].engines)
  const sources = CATALOG.mapSources?.[engine];
  const mapSource = spec.objects?.background?.mapSource ?? "iconMap";
  if (sources && !sources.background.includes(mapSource)) {
    const listOnly = (sources.basemapList ?? []).includes(mapSource);
    if (!(listOnly && (spec.objects?.basemaps?.config || spec.basemap))) {
      const other = Object.entries(CATALOG.mapSources).filter(([e, s]) => e !== engine && s.background.includes(mapSource)).map(([e]) => e);
      throw new Error(`background.mapSource '${mapSource}' is not drawn by ${CATALOG.visual.displayName}${engineProp ? ` on the ${engineLabel(engine)} engine` : ""}`
        + (listOnly ? " except from a saved basemap list (objects.basemaps.config)" : "")
        + (other.length ? `; the ${engineLabel(other[0])} engine draws it ("engine": "${other[0] === "leaflet" ? "legacy" : "modern"}")` : "")
        + `. Use one of: ${sources.background.join(", ")}.`);
    }
  }
  for (const name of Object.keys(layers))
    if (CATALOG.layers?.[name]?.engines && !CATALOG.layers[name].engines.includes(engine))
      throw new Error(`layer '${name}' is drawn only on the ${CATALOG.layers[name].engines.map(engineLabel).join("/")} engine; this spec asks for ${engineLabel(engine)}.`);
  // catalog reference layers: each entry is a StoredLayerConfig (partial is fine; completeCatalogConfig fills every block the
  // Format pane reads), stringified into catalogLayerN.config. Not data-bound: these are the "reference layers" of a Fabric map.
  if (spec.catalogLayers?.length) {
    const slots = CATALOG.catalogSlots ?? 10;
    if (spec.catalogLayers.length > slots)
      throw new Error(`${spec.catalogLayers.length} catalog layers: ${CATALOG.visual.displayName} has ${slots} catalog slots (catalogLayer1-${slots}). Split the layers across maps or pages, or merge layers into one catalog layer group.`);
    if (engine === "leaflet" && "esriFeature" in layers && spec.objects?.map?.glDataLayer !== true)
      throw new Error("Legacy engine: catalog layers need map.glDataLayer ON and the ArcGIS feature layer needs it OFF, so they cannot share one map. Use the Modern engine (the default), which draws both.");
    setProp("catalog", "noOfLayers", spec.catalogLayers.length);
    spec.catalogLayers.forEach((c, i) => {
      const cfg = completeCatalogConfig(c); const g = `catalogLayer${i + 1}`;
      setProp(g, "config", JSON.stringify(cfg)); setProp(g, "visible", c.visible === false ? "no" : "yes");
      if (c.selectedVariant) setProp(g, "selectedVariant", c.selectedVariant);
      if (cfg.zIndex != null) setProp(g, "zIndex", cfg.zIndex);
    });
  }
  // GeoJSON file overlays: reference geometry embedded in the report, no rows and no hosting. The visual stores an
  // uploaded file as base64(zlib(geojson)) and renders it on BOTH the GL and Leaflet paths, which is what makes it a
  // working substitute for a catalog layer when there is no licence key or no WebGL. Per-feature colour comes from
  // simplestyle keys (stroke, stroke-width, fill) baked into the file itself.
  // Slot 1 lives on the `overlays` object; slots 2-5 on `geoJSONOverlayN`. Content always on `geoJSONFileOverlay`.
  if (spec.geoJsonOverlays?.length) {
    if (spec.geoJsonOverlays.length > 5) throw new Error("at most 5 GeoJSON overlays");
    // The renderer loops `for (layerNumber = 1; layerNumber <= overlays.geoJSONFileNumberOfLayers; ...)`, and that
    // count DEFAULTS TO 1 — so slot 2 and beyond are never even looked at unless this is raised. Nothing errors; the
    // extra overlays simply do not exist as far as the visual is concerned.
    // THREE switches are needed, and all three default to off/1:
    //   overlays.geoJSONFile              master toggle for the whole GeoJSON overlay family ("Layer Selection" in
    //                                     the Format pane) — gates every render path, GL and Leaflet
    //   overlays.geoJSONFileNumberOfLayers how many slots the renderer walks (defaults to 1)
    //   <slot>.geoJSONFileVisible          per-slot visibility
    setProp("overlays", "geoJSONFile", true);
    setProp("overlays", "geoJSONFileNumberOfLayers", spec.geoJsonOverlays.length);
    spec.geoJsonOverlays.forEach((o, i) => {
      const n = i + 1, sfx = n === 1 ? "" : String(n);
      const slot = n === 1 ? "overlays" : `geoJSONOverlay${n}`;
      if (!o.store) throw new Error(`geoJsonOverlay '${o.name}': 'store' must be base64(zlib(geojson))`);
      setProp("geoJSONFileOverlay", `geoJSONFileStore${sfx}`, o.store);
      setProp("geoJSONFileOverlay", `geoJSONFileUpload${sfx}`, true);
      setProp("geoJSONFileOverlay", `geoJSONFilename${sfx}`, o.name ?? `overlay${n}.geojson`);
      setProp(slot, "geoJSONFileVisible", o.visible === false ? "no" : "yes");
      if (n === 1) setProp("overlays", "geoJSONFileSource", "file");
      if (o.zIndex != null) setProp(slot, "geoJSONFileZIndex", o.zIndex);
      for (const [k, v] of Object.entries(o.style ?? {})) setProp(slot, k, v);
      for (const [k, v] of Object.entries(o.formatting ?? {})) setProp(`geoJSONOverlayFormatting${n}`, k, v);
    });
  }
  // 3D Models and BIM Models: the sets their pickers would save (see modelSetFrom / bimSetFrom)
  if (spec.modelSet !== undefined) {
    if (!("models" in layers)) throw new Error('"modelSet" is for the 3D Models layer: add "models": {} to "layers"');
    setProp("modelConfiguration", "modelSet", JSON.stringify(modelSetFrom(spec.modelSet)));
  }
  if (spec.bimSet !== undefined) {
    if (!("bim" in layers)) throw new Error('"bimSet" is for the BIM Models layer: add "bim": {} to "layers"');
    const { set, files } = bimSetFrom(spec.bimSet, { baseDir });
    setProp("bimConfiguration", "bimSet", JSON.stringify(set));
    for (const [slot, f] of Object.entries(files)) { setProp("bimFiles", `bimFileStore${slot}`, f.base64); setProp("bimFiles", `bimFileName${slot}`, f.name); }
  }
  // a per-row value read only while its switch is on (a model tint, an animation speed, a part color): switch it on
  const readWhen = (obj, prop) => {
    const sw = READ_WHEN[`${obj}.${prop}`];
    if (sw && objects[obj]?.[0]?.properties?.[sw] === undefined) setProp(obj, sw, true);
  };
  // extra per-row bindings: any formatting property driven by a column/measure through the wildcard selector
  // e.g. { "object": "imageConfiguration", "property": "imageWidth", "column": "img_w" } sizes each image marker from the row
  for (const b of spec.bindings ?? []) {
    const t = b.table ?? T; const rec = CATALOG.objects[b.object]?.properties?.[b.property];
    if (!rec) throw new Error(`binding: unknown property ${b.object}.${b.property}`);
    // numeric properties (imageWidth, outlineWidth…) default to Sum; colour and text properties read a text column
    // (a hex colour, a URL), and Sum over text is an invalid query ("Something's wrong with one or more fields")
    const numeric = rec.type === "numeric" || rec.type === "integer";
    const e = b.measure ? meas(t, b.measure) : agg(t, b.column, AGG[(b.agg ?? (numeric ? "sum" : "min")).toLowerCase()]);
    const val = rec.type === "fill" ? { solid: { color: { expr: e } } } : { expr: e };
    (objects[b.object] ??= [{ properties: {} }]);
    objects[b.object].push({ properties: { [b.property]: val }, selector: { data: [{ dataViewWildcard: { matchingOption: 0 } }] } });
    readWhen(b.object, b.property);
  }
  // per-row colour
  if (spec.color) {
    for (const layer of Object.keys(layers)) {
      const targets = LAYER_FILL[layer]; if (!targets) continue;
      for (const [obj, prop] of targets) {
      // an explicit binding for the same property wins over the derived per-row colour (the merge below would
      // otherwise let the colour silently overwrite it)
      if ((spec.bindings ?? []).some((b) => b.object === obj && b.property === prop)) continue;
      const t = spec.color.table ?? T;
      let expr;
      if (spec.color.column) expr = { solid: { color: { expr: agg(t, spec.color.column, AGG.min) } } };
      else if (spec.color.measure) expr = { solid: { color: { expr: meas(t, spec.color.measure) } } };
      else if (spec.color.gradient) {
        const g = spec.color.gradient; const stops = { min: { color: { Literal: { Value: `'${g.min}'` } } }, max: { color: { Literal: { Value: `'${g.max}'` } } } };
        if (g.mid) stops.mid = { color: { Literal: { Value: `'${g.mid}'` } } };
        expr = { solid: { color: { expr: { FillRule: { Input: agg(t, g.column, AGG[(g.agg ?? "sum").toLowerCase()]), FillRule: { [g.mid ? "linearGradient3" : "linearGradient2"]: { ...stops, nullColoringStrategy: { strategy: { Literal: { Value: "'asZero'" } } } } } } } } } };
      }
      (objects[obj] ??= [{ properties: {} }]);
      objects[obj].push({ properties: { [prop]: expr }, selector: { data: [{ dataViewWildcard: { matchingOption: 0 } }] } });
      readWhen(obj, prop);
      }
    }
  }
  // spatial slicer output: both controls entries are required
  if (spec.slicerOutput && !CATALOG.objects.controls?.properties?.sliceLatitude)
    throw new Error("slicerOutput is an Icon Map Slicer feature (controls.sliceLatitude/sliceLongitude); "
      + "this visual has no geometry filter output. Drop it, or build the page with the icon-map-slicer-report "
      + "skill — see references/choosing-the-visual.md.");
  if (spec.slicerOutput) {
    objects.controls ??= [{ properties: {} }];
    if (!objects.controls[0].properties.lasso) objects.controls[0].properties.lasso = literal("controls", "lasso", true);
    const lat = spec.lat, lon = spec.lon; if (typeof lat !== "string" || typeof lon !== "string") throw new Error("slicerOutput needs lat and lon bound to columns");
    objects.controls.push({ properties: { sliceLongitude: { expr: agg(T, lon, AGG.sum) }, sliceLatitude: { expr: agg(T, lat, AGG.sum) } }, selector: { data: [{ dataViewWildcard: { matchingOption: 0 } }] } });
  }
  // The visual reads only the FIRST wildcard entry per formatting object, so every bound property of an object
  // (bindings + per-row colour + the controls slice) must share one entry; merge whatever the steps above pushed.
  for (const [obj, entries] of Object.entries(objects)) {
    const wild = entries.filter((e) => e.selector?.data);
    if (wild.length > 1) {
      const merged = { properties: Object.assign({}, ...wild.map((e) => e.properties)), selector: wild[0].selector };
      objects[obj] = [...entries.filter((e) => !e.selector?.data), merged];
    }
  }
  const lonCol = typeof spec.lon === "string" ? spec.lon : undefined;   // a measure-bound lon is not a sort column
  const sortCol = spec.sort?.column ?? lonCol ?? ids[0];
  const sortDefinition = { sort: [{ field: lonCol && sortCol === lonCol ? agg(T, sortCol, AGG.avg) : col(T, sortCol), direction: spec.sort?.direction ?? "Descending" }], isDefaultSort: true };
  // "Maintain layer order": cards overlaid on the map keep their z-order when the map is clicked
  const vco = { general: [{ properties: { keepLayerOrder: { expr: { Literal: { Value: "true" } } } } }] };
  if (spec.title) vco.title = [{ properties: { show: { expr: { Literal: { Value: "true" } } }, text: { expr: { Literal: { Value: `'${spec.title}'` } } } } }];
  else vco.title = [{ properties: { show: { expr: { Literal: { Value: "false" } } } } }];
  const pos = spec.position ?? {};
  return {
    $schema: SCHEMA, name: spec.name,
    position: { x: pos.x ?? 0, y: pos.y ?? 0, z: pos.z ?? 0, height: pos.height ?? 720, width: pos.width ?? 1280, tabOrder: pos.tabOrder ?? 0 },
    visual: { visualType: GUID, query: { queryState: qs, sortDefinition }, objects, visualContainerObjects: vco, drillFilterOtherVisuals: spec.drillFilterOtherVisuals ?? true },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const specPath = a[0];
  if (!specPath) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]); process.exit(2); }
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  if (spec.basemap) spec.basemap = await resolveBasemapSpec(spec.basemap, { specDir: path.dirname(path.resolve(specPath)) });
  const vv = a.includes("--visual-version") ? a[a.indexOf("--visual-version") + 1] : undefined;
  const v = buildVisual(spec, { baseDir: path.dirname(path.resolve(specPath)), visualVersion: vv });
  const out = a.includes("--out") ? a[a.indexOf("--out") + 1] : null;
  if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(v, null, 2)); console.log(`wrote ${out}`); }
  else console.log(JSON.stringify(v, null, 2));
  if (a.includes("--validate") && out) {
    const { execFileSync } = await import("node:child_process");
    try { console.log(execFileSync("node", [path.join(HERE, "validate-visual.cjs"), out, ...(vv ? ["--visual-version", vv] : [])], { encoding: "utf8" })); } catch (e) { console.log(e.stdout ?? e.message); process.exitCode = 1; }
  }
}
