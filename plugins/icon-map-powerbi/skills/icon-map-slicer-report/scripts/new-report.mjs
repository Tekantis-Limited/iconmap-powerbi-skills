#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * new-report.mjs — scaffold a PBIP report with the Icon Map Slicer registered, from one report spec.
 *
 *   node new-report.mjs <report-spec.json> [--strict]   create/overwrite the report described by the spec
 *                                                       (--strict: a relationship warning fails the build)
 *   node new-report.mjs <report-spec.json> --visual-version <version|live|preview>
 *                                                       write for that release of the visual (default: the one
 *                                                       live on AppSource; SKILL.md § Versions)
 *
 * Report spec:
 * {
 *   "name": "Grid Network",                 // project name -> <dir>/<name>.pbip, <name>.Report, <name>.SemanticModel
 *   "dir": "C:/path/to/output",
 *   "dataFolder": "C:/path/to/csv",         // CSV sources (a DataFolder parameter is written so it can be repointed)
 *   "tables": [ { "name": "substations_lv", "csv": "substations_lv.csv", "key": "sub_id", "measures": { "Substations": "COUNTROWS ( substations_lv )",
 *                   "Share": { "expr": "VAR n = [Substations]\nRETURN DIVIDE ( n, 100 )", "format": "0.0%" } },   // multi-line DAX + formatString
 *                 "descriptions": { "kva": "Installed kVA" }, "types": { "time": "dateTime" }, "dataCategories": { "photo_url": "ImageUrl" } },
 *               { "name": "time slots", "csv": "slots.csv", "disconnected": true },   // read by measures only: no reachability warning
 *               { "name": "view Page1", "dax": "UNION ( ... )", "columns": [ { "name": "lat", "type": "double" }, "layer" ] } ],
 *                 // a table with "dax" is a CALCULATED table derived from the others, not loaded from a CSV
 *   "relationships": [ { "from": "faults.county", "to": "counties.county" } ],   // from = many side; + "crossFilter": "single"|"both",
 *                                           // "cardinality": "manyToOne"|"oneToOne"|"manyToMany", "active": false (see model-graph.mjs)
 *   "theme": "ESBNetworks.json",            // optional custom theme (path relative to this spec; its "name" must equal the file name)
 *   "theme": { "name": "Client", "primary": "#007f80" },   // or a theme JSON path; the object form is built by make-theme.mjs
 *   "basemap": { "config": "basemap.json" },  // a branded basemap list for every map (a page or a map visual may carry its
 *                                           // own; "basemap": false on a visual opts out). Or { "style": "light", "mode":
 *                                           // "match", "hide": ["pois"] }: themed from the report theme at build time
 *                                           // (fetches the style). basemap-style.mjs, references/patterns/branded-basemaps.md
 *   "pages": [ { "name": "Network", "width": 1920, "height": 1080, "filters": [ { "table": "t", "column": "page", "in": ["r1"] } ],
 *                "interactions": [ { "from": "bars", "to": "trend", "type": "filter|highlight|none" } ],   // page.json visualInteractions
 *                "mapInteraction": "filter",     // what every slicer/chart/table does to the map: filter (Pro default) | highlight | default
 *                "panel": { "title": "...", "question": "...", "cards": [...], "chart": {...} },   // the Icon Map for Fabric page style, see fabric-panel.mjs
 *                "groups": [ { "name": "status", "displayName": "Status", "position": { "x": 916, "y": 100, "width": 356, "height": 612 } } ],
 *                "bookmarks": [ { "name": "status", "displayName": "Status", "show": ["status"], "affects": ["overview","status"] } ],
 *                                                        // one per tab; first = initial state; "affects" scopes it to some groups
 *                "visuals": [ <slicer spec with "kind":"iconMapSlicer"> | <native spec with "kind":"card|clusteredBarChart|tableEx|slicer|textbox|lineChart|actionButton|shape">,
 *                             ... each may carry "group": "status" (position relative to the group) and
 *                             "filters": [ { "column": "layer", "in": ["Faults"] } ] (visual-level, for union tables) ] } ]
 * }
 * Tabs = groups + bookmarks + actionButtons (`patterns/bookmarks-and-tabs.md`): every visual in a group hides with it.
 * Column types are inferred from the CSV (int64 / double / dateTime / string) unless overridden in "types".
 * Latitude/longitude columns named lat/latitude/lon/lng/longitude get their dataCategory set and summarizeBy: none.
 * Every id is a fresh 20-hex page/visual name; lineage tags are GUIDs. Re-running overwrites the definition but keeps ids stable via <dir>/.ids.json.
 * After writing, every interacting pair of visuals is checked against the relationships: a slicer/chart/table/map
 * whose selection no relationship can carry to a target prints a WARNING (model-graph.mjs `unreachable`).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { buildVisual } from "./build-visual.mjs";
import { buildNative } from "./native-visual.mjs";
import { expandPanel } from "./fabric-panel.mjs";
import { makeTheme } from "./make-theme.mjs";
import { resolveBasemapSpec } from "./basemap-style.mjs";
import { formatUnreachable, interactingPairs, pageInteractions, relationshipTmdl, unreachable } from "./model-graph.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BLANK = path.resolve(HERE, "../assets/blank-pbip");
const VISUAL = JSON.parse(fs.readFileSync(path.resolve(HERE, "../references/generated/catalog.json"), "utf8")).visual;
const GUID = VISUAL.guid;
const PRODUCT = VISUAL.name === "iconMapSlicer" ? "slicer" : "pro";   // decides the default map interaction
const hex20 = () => crypto.randomBytes(10).toString("hex");
const guid = () => crypto.randomUUID();

const STRICT = process.argv.includes("--strict");
const specPath = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--visual-version"); if (!specPath) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]); process.exit(2); }
const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
const NAME = spec.name.replace(/[\\/:*?"<>|]/g, "-");
const DIR = path.resolve(spec.dir); fs.mkdirSync(DIR, { recursive: true });
const idsPath = path.join(DIR, ".ids.json");
const ids = fs.existsSync(idsPath) ? JSON.parse(fs.readFileSync(idsPath, "utf8")) : {};
const stableId = (key, gen) => (ids[key] ??= gen());
// A measure is "DAX" or { "expr": "DAX", "format": "0.0%" }. A multi-line expression starts on its own line with every
// line indented deeper than the measure: TMDL rejects a continuation line at the measure's own depth (Desktop:
// "TMDL Format Error ... InvalidLineType - Unexpected line type: Other").
// the expression's lines with their common leading whitespace removed (relative indentation kept), blank lines dropped
function dedent(expr) {
  const ls = expr.split(/\r?\n/).map((l) => l.replace(/\s+$/, "")).filter((l) => l.trim());
  const pad = Math.min(...ls.map((l) => l.match(/^[ \t]*/)[0].length));
  return ls.map((l) => l.slice(pad));
}
function measureLines(tn, mn, mv) {
  const expr = String(typeof mv === "string" ? mv : mv?.expr ?? "").trim();
  if (!expr) throw new Error(`measure '${mn}' on ${tn} has no expression`);
  const head = expr.includes("\n")
    ? [`\tmeasure ${quote(mn)} =`, ...dedent(expr).map((l) => `\t\t\t${l}`)]
    : [`\tmeasure ${quote(mn)} = ${expr}`];
  return [...head, ...(typeof mv === "object" && mv.format ? [`\t\tformatString: ${mv.format}`] : []),
    `\t\tlineageTag: ${stableId(`measure:${tn}.${mn}`, guid)}`, ""];
}
// A categorical filter, used for both page-level filters and visual-level ones. `in` may hold strings or numbers;
// set `not: true` to exclude instead of include.
const mkFilter = (f, key) => ({
  name: stableId(key, hex20),
  field: { Column: { Expression: { SourceRef: { Entity: f.table } }, Property: f.column } },
  type: "Categorical",
  filter: { Version: 2, From: [{ Name: "t", Entity: f.table, Type: 0 }],
    Where: [{ Condition: { [f.not ? "Not" : "In"]: f.not
      ? { Expression: { In: { Expressions: [{ Column: { Expression: { SourceRef: { Source: "t" } }, Property: f.column } }], Values: f.in.map(v => [{ Literal: { Value: typeof v === "number" ? `${v}L` : `'${v}'` } }]) } } }
      : { Expressions: [{ Column: { Expression: { SourceRef: { Source: "t" } }, Property: f.column } }], Values: f.in.map(v => [{ Literal: { Value: typeof v === "number" ? `${v}L` : `'${v}'` } }]) } } }] },
});

const REPORT = path.join(DIR, `${NAME}.Report`), MODEL = path.join(DIR, `${NAME}.SemanticModel`);
const copyTree = (src, dst) => { fs.mkdirSync(dst, { recursive: true }); for (const e of fs.readdirSync(src, { withFileTypes: true })) { const s = path.join(src, e.name), d = path.join(dst, e.name); e.isDirectory() ? copyTree(s, d) : fs.copyFileSync(s, d); } };

// ---------------------------------------------------------------- scaffold (fresh definition each run; keeps .pbi caches if present)
if (!fs.existsSync(REPORT)) copyTree(path.join(BLANK, "BlankPBIPTemplate.Report"), REPORT);
if (!fs.existsSync(MODEL)) copyTree(path.join(BLANK, "BlankPBIPTemplate.SemanticModel"), MODEL);
fs.writeFileSync(path.join(DIR, `${NAME}.pbip`), JSON.stringify({ $schema: "https://developer.microsoft.com/json-schemas/fabric/pbip/pbipProperties/1.0.0/schema.json", version: "1.0", artifacts: [{ report: { path: `${NAME}.Report` } }], settings: { enableAutoRecovery: true } }, null, 2));
const platform = (type, disp, key) => JSON.stringify({ $schema: "https://developer.microsoft.com/json-schemas/fabric/gitIntegration/platformProperties/2.0.0/schema.json", metadata: { type, displayName: disp }, config: { version: "2.0", logicalId: stableId(key, guid) } }, null, 2);
fs.writeFileSync(path.join(REPORT, ".platform"), platform("Report", NAME, "report-logicalId"));
fs.writeFileSync(path.join(MODEL, ".platform"), platform("SemanticModel", NAME, "model-logicalId"));
fs.writeFileSync(path.join(REPORT, "definition.pbir"), JSON.stringify({ $schema: "https://developer.microsoft.com/json-schemas/fabric/item/report/definitionProperties/2.0.0/schema.json", version: "4.0", datasetReference: { byPath: { path: `../${NAME}.SemanticModel` } } }, null, 2));
const reportJson = JSON.parse(fs.readFileSync(path.join(REPORT, "definition/report.json"), "utf8"));
reportJson.publicCustomVisuals = Array.from(new Set([...(reportJson.publicCustomVisuals ?? []), GUID]));
// custom theme: a Power BI theme JSON whose `name` equals its file name (Desktop's theme dialog crashes otherwise)
if (spec.theme) {
  // "theme": "Client.json" (a file next to the spec) or { "name": "Client", "primary": "#hex", ... } built by make-theme.mjs
  let src;
  if (typeof spec.theme === "object") {
    src = path.resolve(path.dirname(path.resolve(specPath)), `${spec.theme.name}.json`);
    fs.writeFileSync(src, JSON.stringify(makeTheme(spec.theme), null, 2));
  } else src = path.resolve(path.dirname(path.resolve(specPath)), spec.theme);
  const theme = JSON.parse(fs.readFileSync(src, "utf8"));
  const fname = path.basename(src); if (theme.name !== fname) throw new Error(`theme '${src}': its "name" (${theme.name}) must equal the file name (${fname})`);
  const rr = path.join(REPORT, "StaticResources/RegisteredResources"); fs.mkdirSync(rr, { recursive: true }); fs.copyFileSync(src, path.join(rr, fname));
  reportJson.themeCollection.customTheme = { ...(reportJson.themeCollection.customTheme ?? { reportVersionAtImport: reportJson.themeCollection.baseTheme.reportVersionAtImport }), name: fname, type: "RegisteredResources" };
  const pkg = reportJson.resourcePackages.find(p => p.type === "RegisteredResources");
  for (const old of pkg.items.filter(i => i.type === "CustomTheme" && i.name !== fname)) fs.rmSync(path.join(rr, old.path), { force: true });
  pkg.items = [...pkg.items.filter(i => i.type !== "CustomTheme"), { name: fname, path: fname, type: "CustomTheme" }];
}
fs.writeFileSync(path.join(REPORT, "definition/report.json"), JSON.stringify(reportJson, null, 2));

// ---------------------------------------------------------------- semantic model from CSVs
// Sniff each column from the FIRST NON-EMPTY values it actually has, scanning on until every column has samples
// (or the file ends). A fixed head-of-file window is wrong for a union table: a column only the last tier populates
// (Size on the circle rows, to_lat on the line rows) looks all-empty at the top, gets typed as text, and then Power
// Query loads "" instead of null — which silently breaks per-row layer routing, because the visual treats a
// NON-NULL Size or destination as "this row is a circle / a line". See combining-data-layers.md.
const SAMPLE_TARGET = 200;
const sniff = (csvPath, overrides = {}) => {
  const text = fs.readFileSync(csvPath, "utf8").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/).filter(l => l.length); const header = parseCsvLine(lines[0]);
  const samples = header.map(() => []);
  for (let r = 1; r < lines.length; r++) {
    const row = parseCsvLine(lines[r]); let done = true;
    for (let i = 0; i < header.length; i++) {
      if (samples[i].length >= SAMPLE_TARGET) continue;
      const v = row[i]; if (v !== undefined && v !== "") samples[i].push(v);
      if (samples[i].length < SAMPLE_TARGET) done = false;
    }
    if (done) break;
  }
  return header.map((h, i) => {
    if (overrides[h]) return { name: h, type: overrides[h] };
    const vals = samples[i];
    const isInt = vals.length && vals.every(v => /^-?\d{1,15}$/.test(v));
    const isNum = vals.length && vals.every(v => /^-?\d*\.?\d+(e-?\d+)?$/i.test(v));
    const isDate = vals.length && vals.every(v => /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?Z?)?$/.test(v));
    return { name: h, type: isInt ? "int64" : isNum ? "double" : isDate ? "dateTime" : "string" };
  });
};
function parseCsvLine(line) { const out = []; let cur = "", q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c; } out.push(cur); return out; }
const M_TYPE = { int64: "Int64.Type", double: "type number", dateTime: "type datetime", string: "type text" };
const TMDL_TYPE = { int64: "int64", double: "double", dateTime: "dateTime", string: "string" };
const geoCat = (n) => /^(lat|latitude|.*_lat)$/i.test(n) ? "Latitude" : /^(lon|lng|longitude|.*_lon|.*_lng)$/i.test(n) ? "Longitude" : null;

fs.mkdirSync(path.join(MODEL, "definition/tables"), { recursive: true });
const tableRefs = [];
// measure names are unique across the WHOLE model in Power BI (Desktop: "Could not add Measure ... already exists in the 'Model' Model")
const seenMeasures = new Map();
// tables measures read on purpose without a relationship (a disconnected time-slot or "focus" table): no reachability warning
const DISCONNECTED = (spec.tables ?? []).filter((t) => t.disconnected === true).map((t) => t.name);
for (const r of spec.relationships ?? []) for (const end of [r.from, r.to]) {
  const tb = String(end).slice(0, String(end).lastIndexOf("."));
  if (DISCONNECTED.includes(tb)) console.warn(`WARNING: table "${tb}" is marked "disconnected" but relationship ${r.from} -> ${r.to} uses it`);
}
for (const t of spec.tables ?? []) for (const m of Object.keys(t.measures ?? {})) { const k = m.toLowerCase(); if (seenMeasures.has(k)) throw new Error(`measure '${m}' is defined on both ${seenMeasures.get(k)} and ${t.name}; measure names must be unique across the model`); seenMeasures.set(k, t.name); }
// and a measure may not share a name with any column (Desktop: "The '<m>' measure cannot be created because a column with the same name already exists")
const allColumns = new Map();
const columnTypes = new Map();   // "table.column" -> sniffed type, for the text-aggregation guard below
for (const t of spec.tables ?? []) {
  const cols = t.dax ? (t.columns ?? []).map(c => ({ name: typeof c === "string" ? c : c.name }))
                     : sniff(path.join(spec.dataFolder, t.csv), t.types ?? {});
  for (const c of cols) { allColumns.set(c.name.toLowerCase(), `${t.name}.${c.name}`); if (c.type) columnTypes.set(`${t.name}.${c.name}`, c.type); }
}
// Sum (0) or Avg (1) over a text column validates clean but Desktop renders "Something's wrong with one or more
// fields" — typically a renamed table column or a hex-colour binding that fell back to a numeric default
function assertNoTextSums(node, where) {
  if (!node || typeof node !== "object") return;
  const a = node.Aggregation;
  if (a && (a.Function === 0 || a.Function === 1) && a.Expression?.Column) {
    const key = `${a.Expression.Column.Expression?.SourceRef?.Entity}.${a.Expression.Column.Property}`;
    if (columnTypes.get(key) === "string") throw new Error(`${where}: ${a.Function === 0 ? "Sum" : "Avg"} over text column ${key}; use agg "min" (or "none" for a table column)`);
  }
  for (const v of Array.isArray(node) ? node : Object.values(node)) assertNoTextSums(v, where);
}
for (const [k, tn] of seenMeasures) if (allColumns.has(k)) throw new Error(`measure '${k}' on ${tn} collides with column ${allColumns.get(k)}; rename the measure`);
for (const t of spec.tables ?? []) {
  // ---- calculated table: `dax` instead of `csv`. Columns are inferred from the expression (isNameInferred +
  // isDataTypeInferred, sourceColumn in brackets), and the partition is `= calculated` rather than `= m`. This is
  // how a view table is derived from the star schema inside the model instead of being unioned at build time.
  if (t.dax) {
    const tn = t.name;
    const lines = [];
    if (t.description) lines.push(`/// ${t.description}`);
    lines.push(`table ${quote(tn)}`, `\tlineageTag: ${stableId(`table:${tn}`, guid)}`, "");
    for (const [mn, mv] of Object.entries(t.measures ?? {})) lines.push(...measureLines(tn, mn, mv));
    for (const c of t.columns ?? []) {
      const name = typeof c === "string" ? c : c.name;
      const type = typeof c === "string" ? "string" : (c.type ?? "string");
      const cat = geoCat(name);
      lines.push(`\tcolumn ${quote(name)}`, `\t\tdataType: ${TMDL_TYPE[type]}`, `\t\tisNameInferred`, `\t\tisDataTypeInferred`,
        `\t\tlineageTag: ${stableId(`column:${tn}.${name}`, guid)}`);
      if (cat) lines.push(`\t\tdataCategory: ${cat}`);
      const summ = (type === "int64" || type === "double") && !cat ? "sum" : "none";
      lines.push(`\t\tsummarizeBy: ${summ}`, `\t\tsourceColumn: [${name}]`, "", `\t\tannotation SummarizationSetBy = Automatic`, "");
    }
    const dax = String(t.dax).trim().split("\n").map(l => `\t\t\t\t${l}`).join("\n");
    lines.push(`\tpartition ${quote(tn)} = calculated`, `\t\tmode: import`, `\t\tsource =`, dax, "",
      `\tannotation PBI_ResultType = Table`, "");
    fs.writeFileSync(path.join(MODEL, `definition/tables/${tn}.tmdl`), lines.join("\n"));
    tableRefs.push(tn);
    continue;
  }
  const cols = sniff(path.join(spec.dataFolder, t.csv), t.types ?? {});
  const tn = t.name;
  const lines = [];
  if (t.description) lines.push(`/// ${t.description}`);
  lines.push(`table ${quote(tn)}`, `\tlineageTag: ${stableId(`table:${tn}`, guid)}`, "");
  for (const [mn, mv] of Object.entries(t.measures ?? {})) lines.push(...measureLines(tn, mn, mv));
  for (const c of cols) {
    const cat = geoCat(c.name);
    if (t.descriptions?.[c.name]) lines.push(`\t/// ${t.descriptions[c.name]}`);
    lines.push(`\tcolumn ${quote(c.name)}`, `\t\tdataType: ${TMDL_TYPE[c.type]}`);
    if (c.type === "double") lines.push(`\t\tformatString: ${cat ? "0.000000" : "#,0.00"}`);
    if (c.type === "int64") lines.push(`\t\tformatString: 0`);
    lines.push(`\t\tlineageTag: ${stableId(`column:${tn}.${c.name}`, guid)}`);
    const dc = t.dataCategories?.[c.name] ?? cat;   // e.g. { "photo_url": "ImageUrl" } renders thumbnails in a table
    if (dc) lines.push(`\t\tdataCategory: ${dc}`);
    const summ = (c.type === "int64" || c.type === "double") && !cat && c.name !== t.key ? "sum" : "none";
    lines.push(`\t\tsummarizeBy: ${summ}`, `\t\tsourceColumn: ${c.name}`, "", `\t\tannotation SummarizationSetBy = Automatic`, "");
  }
  const typed = cols.map(c => `{"${c.name}", ${M_TYPE[c.type]}}`).join(", ");
  // NULL HYGIENE: Csv.Document loads an empty text field as "" and typing it as text KEEPS the "". An empty string is
  // not null, and the visual routes each row by which fields are NON-NULL — so a "" in the image/WKT column suppresses
  // that row's circle (circleCheck returns false on any non-null imageWKT) and a union table silently loses a layer.
  // Numeric/date columns already come back null, so only text columns need the replace.
  const textCols = cols.filter(c => c.type === "string").map(c => `"${c.name}"`).join(", ");
  const steps = [
    `\t\t\t\t    Source = Csv.Document(File.Contents(DataFolder & "${t.csv}"), [Delimiter=",", Columns=${cols.length}, Encoding=65001, QuoteStyle=QuoteStyle.Csv]),`,
    `\t\t\t\t    Headers = Table.PromoteHeaders(Source, [PromoteAllScalars=true]),`,
    `\t\t\t\t    Typed = Table.TransformColumnTypes(Headers, {${typed}})` + (textCols ? "," : ""),
  ];
  if (textCols) steps.push(`\t\t\t\t    Blanks = Table.ReplaceValue(Typed, "", null, Replacer.ReplaceValue, {${textCols}})`);
  lines.push(`\tpartition ${quote(tn)} = m`, `\t\tmode: import`, `\t\tsource =`, `\t\t\t\tlet`, ...steps,
    `\t\t\t\tin`, `\t\t\t\t    ${textCols ? "Blanks" : "Typed"}`, "", `\tannotation PBI_ResultType = Table`, "");
  fs.writeFileSync(path.join(MODEL, `definition/tables/${tn}.tmdl`), lines.join("\n"));
  tableRefs.push(tn);
}
// prune table files the spec no longer declares: Desktop loads EVERY .tmdl in definition/tables, not just the
// `ref table` list in model.tmdl, so a removed table's measures still collide ("a Measure with the same name
// already exists in the 'Model' Model") long after the table left the spec.
for (const f of fs.readdirSync(path.join(MODEL, "definition/tables"))) {
  if (f.endsWith(".tmdl") && !tableRefs.includes(path.basename(f, ".tmdl"))) {
    fs.rmSync(path.join(MODEL, "definition/tables", f)); console.log(`  pruned stale table ${f}`);
  }
}
const dataFolder = spec.dataFolder.replace(/\//g, "\\").replace(/\\?$/, "\\");
fs.writeFileSync(path.join(MODEL, "definition/expressions.tmdl"), [`expression DataFolder = "${dataFolder}" meta [IsParameterQuery=true, Type="Text", IsParameterQueryRequired=true]`, `\tlineageTag: ${stableId("expr:DataFolder", guid)}`, "", `\tannotation PBI_ResultType = Text`, ""].join("\n"));
const relPath = path.join(MODEL, "definition/relationships.tmdl");
if (spec.relationships?.length) {
  const rl = spec.relationships.flatMap((r) => relationshipTmdl(r, stableId(`rel:${r.from}->${r.to}`, guid)));
  fs.writeFileSync(relPath, rl.join("\n"));
} else fs.rmSync(relPath, { force: true });   // a spec that dropped its relationships must not keep the old file
const modelTmdl = ["model Model", "\tculture: en-GB", "\tdefaultPowerBIDataSourceVersion: powerBI_V3", "\tsourceQueryCulture: en-GB", "\tdataAccessOptions", "\t\tlegacyRedirects", "\t\treturnErrorValuesAsNull", "", "annotation __PBI_TimeIntelligenceEnabled = 0", "", 'annotation PBI_ProTooling = ["DevMode"]', "", ...tableRefs.map(t => `ref table ${quote(t)}`), "", "ref cultureInfo en-GB", ""].join("\n");
fs.writeFileSync(path.join(MODEL, "definition/model.tmdl"), modelTmdl);
function quote(n) { return /^[A-Za-z_][A-Za-z0-9_]*$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`; }

// ---------------------------------------------------------------- pages and visuals
const pagesDir = path.join(REPORT, "definition/pages");
fs.rmSync(pagesDir, { recursive: true, force: true }); fs.mkdirSync(pagesDir, { recursive: true });
const bookmarksDir = path.join(REPORT, "definition/bookmarks"); fs.rmSync(bookmarksDir, { recursive: true, force: true });
const SCHEMA_VC = "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.9.0/schema.json";
// branded basemaps: "basemap" on a map visual, its page or the report (nearest wins; false opts out), resolved once each:
// a saved list read from disk, or an Icon Map style fetched now and themed from the report theme (basemap-style.mjs)
const basemapCache = new Map();
for (const pg of spec.pages ?? []) for (const vs of pg.visuals ?? []) {
  if (!(vs.kind === "iconMapSlicer" || vs.kind === "iconMapPro")) continue;
  const want = vs.basemap !== undefined ? vs.basemap : pg.basemap !== undefined ? pg.basemap : spec.basemap;
  if (!want) { delete vs.basemap; continue; }
  const key = JSON.stringify(want);
  if (!basemapCache.has(key)) {
    const r = await resolveBasemapSpec(want, { specDir: path.dirname(path.resolve(specPath)), reportTheme: spec.theme })
      .catch((e) => { throw new Error(`page ${pg.name}: map '${vs.name ?? "map"}': ${e.message}`); });
    if (r.built) { console.log(`  basemap '${r.built.name}': ${r.built.size.toLocaleString("en-US")} characters`); for (const w of r.built.warnings) console.warn(`WARNING: basemap '${r.built.name}': ${w}`); }
    basemapCache.set(key, r);
  }
  vs.basemap = basemapCache.get(key);
}
const bookmarkItems = [];
const pageOrder = [];
const relWarnings = [];
for (const [pi, pg] of (spec.pages ?? []).entries()) {
  const pid = stableId(`page:${pg.name}`, hex20); pageOrder.push(pid);
  const pdir = path.join(pagesDir, pid, "visuals"); fs.mkdirSync(pdir, { recursive: true });
  const page = { $schema: "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/page/2.1.0/schema.json", name: pid, displayName: pg.name, displayOption: pg.displayOption ?? "FitToPage", height: pg.height ?? 1080, width: pg.width ?? 1920 };
  if (pg.filters?.length) page.filterConfig = { filters: pg.filters.map(f => mkFilter(f, `pagefilter:${pg.name}:${f.table}.${f.column}`)) };
  if (pg.tooltip) Object.assign(page, { type: "Tooltip", visibility: "HiddenInViewMode", displayOption: "ActualSize" });
  const built = [];   // { name, id, json } per visual, for interactions and the relationship check
  // visual groups (tab panels): a group is its own visual.json with a visualGroup block; members carry parentGroupName
  // and positions RELATIVE to the group. Groups not listed in the first bookmark's `show` start hidden.
  const groupIds = {}; const firstShow = pg.bookmarks?.[0]?.show ?? null;
  for (const g of pg.groups ?? []) {
    const gid = stableId(`group:${pg.name}:${g.name}`, hex20); groupIds[g.name] = gid; const gp = g.position ?? {};
    const firstScope = pg.bookmarks?.[0]?.affects ?? (pg.bookmarks?.[0] ? Object.keys(Object.fromEntries((pg.groups ?? []).map(x => [x.name, 1]))) : null);
    const hidden = g.hidden ?? (firstShow && firstScope?.includes(g.name) ? !firstShow.includes(g.name) : (g.hidden ?? false));
    fs.mkdirSync(path.join(pdir, gid), { recursive: true });
    fs.writeFileSync(path.join(pdir, gid, "visual.json"), JSON.stringify({ $schema: SCHEMA_VC, name: gid, position: { x: gp.x ?? 0, y: gp.y ?? 0, z: gp.z ?? 0, height: gp.height ?? 100, width: gp.width ?? 100, tabOrder: 0 }, visualGroup: { displayName: g.displayName ?? g.name, groupMode: "ScaleMode" }, ...(hidden ? { isHidden: true } : {}) }, null, 2));
  }
  const bookmarkId = (n) => stableId(`bookmark:${pg.name}:${n}`, hex20);
  const membersOf = {}; const buttonIds = [];
  // a "panel" page (fabric-panel.mjs): the map fills the page and the story card sits over its top-left corner
  if (pg.panel) {
    const isMap = (v) => v.kind === "iconMapSlicer" || v.kind === "iconMapPro";
    const map = (pg.visuals ?? []).find(isMap);
    if (map && !map.position) map.position = { x: 0, y: 0, width: pg.width ?? 1920, height: pg.height ?? 1080, z: 0 };
    pg.visuals = [...(pg.visuals ?? []).filter(isMap), ...expandPanel(pg, map), ...(pg.visuals ?? []).filter((v) => !isMap(v))];
  }
  for (const [vi, vs] of (pg.visuals ?? []).entries()) {
    const vname = stableId(`visual:${pg.name}:${vs.name ?? vi}`, hex20);
    const vspec = { ...vs, name: vname };
    if (vs.kind === "actionButton" && vs.bookmark) { if (!(pg.bookmarks ?? []).some(b => b.name === vs.bookmark)) throw new Error(`page ${pg.name}: button '${vs.name}' fires unknown bookmark '${vs.bookmark}'`); vspec.bookmark = bookmarkId(vs.bookmark); buttonIds.push(vname); }
    // "iconMapSlicer" and "iconMapPro" both mean "the map visual"; which one gets built is decided by the
    // catalog this skill carries, so one spec can be pointed at either skill.
    const v = (vs.kind === "iconMapSlicer" || vs.kind === "iconMapPro") ? buildVisual(vspec, { baseDir: path.dirname(path.resolve(specPath)) }) : buildNative(vspec);
    assertNoTextSums(v, `page ${pg.name}: visual '${vs.name ?? vi}'`);
    v.position.tabOrder = vi * 1000; v.position.z = vs.position?.z ?? vi;
    if (vs.group) { const gid = groupIds[vs.group]; if (!gid) throw new Error(`page ${pg.name}: visual '${vs.name}' names unknown group '${vs.group}'`); v.parentGroupName = gid; (membersOf[vs.group] ??= []).push(vname); }
    // visual-level filters: on a union table this is how a chart scopes itself to one row-group
    // ("filters": [{ "column": "layer", "in": ["Faults"] }]) instead of charting every tier's nulls.
    const vfilters = vs.filters ?? (vs.filter ? [vs.filter] : []);
    if (vfilters.length) v.filterConfig = { filters: vfilters.map((f, i) => mkFilter({ table: f.table ?? vs.table, ...f }, `visfilter:${pg.name}:${vs.name ?? vi}:${i}`)) };
    fs.mkdirSync(path.join(pdir, vname), { recursive: true });
    fs.writeFileSync(path.join(pdir, vname, "visual.json"), JSON.stringify(v, null, 2));
    built.push({ name: String(vs.name ?? vi), id: vname, json: v });
  }
  // visual interactions: the spec's own entries plus the map default (filter for Icon Map Pro), then the relationship check
  const visualInteractions = pageInteractions(pg, built, PRODUCT);
  if (visualInteractions.length) page.visualInteractions = visualInteractions;
  fs.writeFileSync(path.join(pagesDir, pid, "page.json"), JSON.stringify(page, null, 2));
  relWarnings.push(...unreachable(interactingPairs(pg, built, visualInteractions), spec.relationships, DISCONNECTED));
  // tab bookmarks: { "name": "status", "displayName": "Status", "show": ["status"] } -> hides every other group, keeps data
  if (pg.bookmarks?.length) {
    fs.mkdirSync(bookmarksDir, { recursive: true });
    for (const b of pg.bookmarks) {
      const bid = bookmarkId(b.name);
      for (const g of b.show ?? []) if (!groupIds[g]) throw new Error(`page ${pg.name}: bookmark '${b.name}' shows unknown group '${g}'`);
      // `affects` limits the bookmark to some groups; the rest keep whatever state they are in. Without it a bookmark
      // states EVERY group, so an overlay toggle would also close whichever tab was open.
      const scope = b.affects ?? Object.keys(groupIds);
      for (const g of scope) if (!groupIds[g]) throw new Error(`page ${pg.name}: bookmark '${b.name}' affects unknown group '${g}'`);
      const groups = Object.fromEntries(scope.map(n => [groupIds[n], { isHidden: !(b.show ?? []).includes(n) }]));
      const targets = [...scope.map(n => groupIds[n]), ...scope.flatMap(n => membersOf[n] ?? []), ...buttonIds];
      const bm = { $schema: "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/bookmark/2.1.0/schema.json", name: bid, displayName: b.displayName ?? b.name,
        options: { applyOnlyToTargetVisuals: true, targetVisualNames: targets, suppressActiveSection: true, suppressData: true },
        explorationState: { version: "1.5", activeSection: pid, sections: { [pid]: { visualContainers: {}, visualContainerGroups: groups } } } };
      fs.writeFileSync(path.join(bookmarksDir, `${bid}.bookmark.json`), JSON.stringify(bm, null, 2));
      bookmarkItems.push({ name: bid });
    }
  }
}
if (bookmarkItems.length) fs.writeFileSync(path.join(bookmarksDir, "bookmarks.json"), JSON.stringify({ $schema: "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/bookmarksMetadata/1.0.0/schema.json", items: bookmarkItems }, null, 2));
fs.writeFileSync(path.join(pagesDir, "pages.json"), JSON.stringify({ $schema: "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/pagesMetadata/1.0.0/schema.json", pageOrder, activePageName: pageOrder[0] }, null, 2));
fs.writeFileSync(idsPath, JSON.stringify(ids, null, 1));
console.log(`scaffolded ${NAME}: ${spec.tables?.length ?? 0} tables, ${spec.pages?.length ?? 0} pages, ${(spec.pages ?? []).reduce((a, p) => a + (p.visuals?.length ?? 0), 0)} visuals -> ${DIR}`);
for (const w of relWarnings) console.warn(formatUnreachable(w));
if (STRICT && relWarnings.length) { console.error(`--strict: ${relWarnings.length} relationship warning(s)`); process.exitCode = 1; }
