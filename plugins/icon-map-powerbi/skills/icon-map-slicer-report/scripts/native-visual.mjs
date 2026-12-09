#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * native-visual.mjs — minimal, valid visual.json for the core Power BI visuals a map report needs around the map.
 *
 *   import { buildNative } from "./native-visual.mjs"
 *   node native-visual.mjs <spec.json> [--out visual.json]
 *
 * Kinds and their spec keys (position: {x,y,width,height}; title optional; table required except textbox):
 *   textbox   { "text": "Title", "fontSize": 18, "align": "left", "color": "#111C2C", "bold": true }
 *             or { "paragraphs": [ "line", { "text": "heading", "bold": true, "fontSize": 12 }, "" ] } for a block of copy
 *             a textbox with no position.height is sized from its text so it never scrolls (fabric-panel.mjs textHeight)
 *   card      { "table", "measure": "Substations" }   or   { "table", "column": "kva", "agg": "sum" }
 *             + "color" (callout hex), "decimals", "valueName" (display name; defaults to the measure name)
 *             value text size follows the tile height (<=80px -> 14pt); override with "fontSize"/"titleFontSize".
 *             The visual title never wraps unless you pass "titleWrap": true — a wrapped title clips the number.
 *   clusteredBarChart | clusteredColumnChart | lineChart
 *             { "table", "category": "status", "measure": "Substations" | "column": "x", "agg": "count", "sort": "value|category" }
 *   tableEx   { "table", "columns": [ "fault_id", { "column": "name", "name": "Station" }, { "column": "customers", "agg": "sum" }, { "measure": "Faults" } ] }
 *             (an object column without agg is the raw column renamed; give agg to aggregate it)
 *   slicer    { "table", "column": "county", "mode": "Dropdown|VerticalList|Between", "singleSelect": false, "default": ["Fingal"] }
 *             + "tile": true for a button grid (Basic style, horizontal, no header, no Select-all)
 *   charts take "valueName" for the value axis display name
 *   actionButton { "text": "Status", "bookmark": "<bookmark name>", "fill": "#fff", "textColor": "#0266A0" }   // tab button
 *   shape     { "shape": "rectangle", "fill": "#0266A0" }                                                  // active-tab marker
 *   shape also takes "radius" (rounded corners, px) and "outline" (hex) + "outlineWeight" for a hairline edge.
 * Every visual is written with "Maintain layer order" on, so cards overlaid on the map stay on top when clicked.
 * Aggregation names: sum avg count min max countnonnull. Native property names are checked with
 * `powerbi-report-author formatting describe-object <kind> <object>` when in doubt; keep the objects here minimal
 * and let the theme style them.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { textHeight } from "./fabric-panel.mjs";
const SCHEMA = "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.9.0/schema.json";
const AGG = { sum: 0, avg: 1, count: 2, min: 3, max: 4, countnonnull: 5 };
const AGG_NAME = { 0: "Sum", 1: "Avg", 2: "Count", 3: "Min", 4: "Max", 5: "CountNonNull" };
const col = (t, c) => ({ Column: { Expression: { SourceRef: { Entity: t } }, Property: c } });
const meas = (t, m) => ({ Measure: { Expression: { SourceRef: { Entity: t } }, Property: m } });
const lit = (v) => ({ expr: { Literal: { Value: v } } });
// PBIR string literals carry apostrophes raw (verified against `powerbi-report-author expr encode`); escaping
// them as \' produces a literal Power BI cannot parse
const str = (s) => lit(`'${String(s)}'`);
const num = (n) => lit(Number.isInteger(n) ? `${n}L` : `${n}D`);
const bool = (b) => lit(b ? "true" : "false");
const color = (hex) => ({ solid: { color: lit(`'${hex}'`) } });
function field(t, f) {
  if (typeof f === "string") return { field: col(t, f), queryRef: `${t}.${f}`, nativeQueryRef: f };
  if (f.measure) return { field: meas(f.table ?? t, f.measure), queryRef: `${f.table ?? t}.${f.measure}`, nativeQueryRef: f.measure, ...(f.name ? { displayName: f.name } : {}) };
  // agg "none": the raw column, renamed — what a table column of text needs (Sum over text is an invalid query)
  if (f.agg === "none") return { field: col(f.table ?? t, f.column), queryRef: `${f.table ?? t}.${f.column}`, nativeQueryRef: f.column, ...(f.name ? { displayName: f.name } : {}) };
  const fn = AGG[(f.agg ?? "sum").toLowerCase()]; const tt = f.table ?? t;
  if (fn === undefined) throw new Error(`unknown agg ${f.agg}`);
  return { field: { Aggregation: { Expression: col(tt, f.column), Function: fn } }, queryRef: `${AGG_NAME[fn]}(${tt}.${f.column})`, nativeQueryRef: f.name ?? `${AGG_NAME[fn]} of ${f.column}`, ...(f.name ? { displayName: f.name } : {}) };
}
// the value field's display name: "valueName" (or the measure name) — never the visual's own name, which the
// scaffold replaces with the visual id
const valueField = (s) => s.measure ? { measure: s.measure, name: s.valueName } : { column: s.column, agg: s.agg ?? "sum", name: s.valueName };

export function buildNative(spec) {
  const pos = { ...(spec.position ?? {}) };
  if (spec.kind === "textbox" && !pos.height && spec.text) pos.height = textHeight(spec.text, spec.fontSize ?? 16, (pos.width ?? 300) - 16, spec.bold !== false);
  const base = { $schema: SCHEMA, name: spec.name, position: { x: pos.x ?? 0, y: pos.y ?? 0, z: pos.z ?? 0, height: pos.height ?? 100, width: pos.width ?? 300, tabOrder: 0 } };
  const T = spec.table;
  // A visual title is 12pt Semibold by default and WRAPS, so on a short tile it eats the room the value needs and the
  // number is clipped. Titles here are small and single-line; `titleFontSize`/`titleWrap` override per visual.
  const vco = spec.title
    ? { title: [{ properties: { show: bool(true), text: str(spec.title), fontSize: num(spec.titleFontSize ?? 10), titleWrap: bool(spec.titleWrap ?? false) } }] }
    : { title: [{ properties: { show: bool(false) } }] };
  let visual;
  switch (spec.kind) {
    case "textbox": {
      // "text" for a one-line heading; "paragraphs" for a block of copy (each entry a string, or
      // { text, bold, fontSize, color, align }). An empty string gives a blank spacing line.
      const mkPara = (para) => {
        const q = typeof para === "string" ? { text: para } : para;
        const style = { fontFamily: (q.bold ?? spec.bold) === true ? "Segoe UI Semibold" : "Segoe UI",
          fontSize: `${q.fontSize ?? spec.fontSize ?? 10}pt`, ...((q.color ?? spec.color) ? { color: q.color ?? spec.color } : {}) };
        return { textRuns: [{ value: q.text ?? "", textStyle: style }], horizontalTextAlignment: q.align ?? spec.align ?? "left" };
      };
      const paragraphs = spec.paragraphs
        ? spec.paragraphs.map(mkPara)
        : [{ textRuns: [{ value: spec.text, textStyle: { fontFamily: spec.bold === false ? "Segoe UI" : "Segoe UI Semibold", fontSize: `${spec.fontSize ?? 16}pt`, ...(spec.color ? { color: spec.color } : {}) } }], horizontalTextAlignment: spec.align ?? "left" }];
      visual = { visualType: "textbox", objects: { general: [{ properties: { paragraphs } }] }, visualContainerObjects: { title: [{ properties: { show: bool(false) } }] }, drillFilterOtherVisuals: true };
      return keepLayerOrder({ ...base, visual });
    }
    case "card": {
      const f = field(T, valueField(spec));
      // Fit the callout to the tile: title (~1.6 x its pt size) + value must clear the height, or Power BI clips the
      // number and you get "45.87K" sliced in half. A 70-80 px KPI tile takes a 10pt title and a 14pt value.
      const h = pos.height ?? 100;
      const auto = h <= 80 ? 14 : h <= 110 ? 18 : h <= 150 ? 24 : 28;
      visual = { visualType: "card", query: { queryState: { Values: { projections: [f] } } },
        objects: { labels: [{ properties: { fontSize: num(spec.fontSize ?? auto), ...(spec.color ? { color: color(spec.color) } : {}),
            ...(spec.decimals !== undefined ? { labelPrecision: num(spec.decimals), labelDisplayUnits: num(spec.displayUnits ?? 0) } : {}) } }],
          categoryLabels: [{ properties: { show: bool(spec.label === true), fontSize: num(spec.categoryFontSize ?? 9) } }] },
        visualContainerObjects: vco, drillFilterOtherVisuals: true };
      break;
    }
    case "clusteredBarChart": case "clusteredColumnChart": case "lineChart": {
      const y = field(T, valueField(spec)); const cat = field(T, spec.category);
      const sortField = spec.sort === "category" ? cat.field : y.field;
      visual = { visualType: spec.kind, query: { queryState: { Category: { projections: [{ ...cat, active: true }] }, Y: { projections: [y] } }, sortDefinition: { sort: [{ field: sortField, direction: spec.sort === "category" ? "Ascending" : "Descending" }], isDefaultSort: true } },
        objects: { categoryAxis: [{ properties: { showAxisTitle: bool(false) } }], valueAxis: [{ properties: { showAxisTitle: bool(false) } }], legend: [{ properties: { show: bool(false) } }], ...(spec.color ? { dataPoint: [{ properties: { fill: color(spec.color) } }] } : {}) },
        visualContainerObjects: vco, drillFilterOtherVisuals: true };
      break;
    }
    case "tableEx": {
      // { column, name } without agg is a renamed raw column, like a bare string; aggregate only when agg is given
      const cols = spec.columns.map(c => field(T, typeof c === "string" ? c : c.measure ? c : { ...c, agg: c.agg ?? "none" }));
      visual = { visualType: "tableEx", query: { queryState: { Values: { projections: cols } } }, objects: { grid: [{ properties: { textSize: num(spec.fontSize ?? 9) } }] }, visualContainerObjects: vco, drillFilterOtherVisuals: true };
      break;
    }
    case "slicer": {
      const objects = { data: [{ properties: { mode: str(spec.mode ?? "Dropdown") } }], selection: [{ properties: { singleSelect: bool(!!spec.singleSelect), selectAllCheckboxEnabled: bool(!spec.singleSelect) } }], header: [{ properties: { show: bool(true), text: str(spec.title ?? spec.column) } }] };
      if (spec.default?.length) {
        const where = { Condition: { In: { Expressions: [{ Column: { Expression: { SourceRef: { Source: "c" } }, Property: spec.column } }], Values: spec.default.map(v => [{ Literal: { Value: typeof v === "number" ? `${v}L` : `'${v}'` } }]) } } };
        objects.general = [{ properties: { filter: { filter: { Version: 2, From: [{ Name: "c", Entity: T, Type: 0 }], Where: [where] } } } }];
      }
      if (spec.tile) {
        // a button grid (Fabric's "buttons" slicer): Basic style laid out horizontally, small tiles, no Select-all tile
        objects.data = [{ properties: { mode: str("Basic") } }];
        // merged, not replaced: general also carries the default selection (spec.default) - replacing it dropped it
        objects.general = [{ properties: { ...(objects.general?.[0]?.properties ?? {}), orientation: num(1) } }];
        objects.header[0].properties.show = bool(false);
        objects.items = [{ properties: { textSize: num(spec.itemTextSize ?? 11), padding: num(6) } }];
        objects.selection[0].properties.selectAllCheckboxEnabled = bool(false);
      }
      visual = { visualType: "slicer", query: { queryState: { Values: { projections: [{ ...field(T, spec.column), active: true }] } } }, objects, visualContainerObjects: { title: [{ properties: { show: bool(false) } }] }, drillFilterOtherVisuals: true };
      break;
    }
    case "actionButton": {
      // a tab button: fires a bookmark. `bookmark` is the bookmark's PBIR name (new-report.mjs resolves spec names to ids)
      visual = { visualType: "actionButton", objects: {
        shape: [{ properties: { tileShape: str("rectangleRoundedByPixel"), rectangleRoundedCurve: num(spec.radius ?? 4) }, selector: { id: "default" } }],
        text: [{ properties: { show: bool(true) } }, { properties: { text: str(spec.text), fontSize: num(spec.fontSize ?? 10), horizontalAlignment: str("center"), ...(spec.textColor ? { fontColor: color(spec.textColor) } : {}) }, selector: { id: "default" } }],
        outline: [{ properties: { show: bool(false) } }],
        fill: [{ properties: { show: bool(true), ...(spec.fill ? { fillColor: color(spec.fill) } : {}) }, selector: { id: "default" } }] },
        visualContainerObjects: { visualLink: [{ properties: { show: bool(true), type: str("Bookmark"), bookmark: str(spec.bookmark) } }] }, drillFilterOtherVisuals: true };
      return keepLayerOrder({ ...base, visual });
    }
    case "shape": {
      // a static rectangle/line, e.g. the active-tab underline placed inside a tab's group
      // shape/fill/outline apply only through the "default" selector; without it Power BI paints the shape in the
      // theme's first data colour and ignores the outline
      const dflt = { selector: { id: "default" } };
      const shapeProps = spec.radius ? { tileShape: str("rectangleRoundedByPixel"), rectangleRoundedCurve: num(spec.radius) } : { tileShape: str(spec.shape ?? "rectangle") };
      visual = { visualType: "shape", objects: { shape: [{ properties: shapeProps, ...dflt }], fill: [{ properties: { show: bool(true), fillColor: color(spec.fill ?? "#0266A0"), transparency: num(spec.transparency ?? 0) }, ...dflt }],
        outline: [{ properties: spec.outline ? { show: bool(true), lineColor: color(spec.outline), weight: num(spec.outlineWeight ?? 1), transparency: num(0) } : { show: bool(false) }, ...dflt }] },
        visualContainerObjects: { title: [{ properties: { show: bool(false) } }] }, drillFilterOtherVisuals: false };
      return keepLayerOrder({ ...base, visual });
    }
    default: throw new Error(`unknown native kind ${spec.kind}`);
  }
  return keepLayerOrder({ ...base, visual });
}

// 1) Power BI raises a clicked visual to the front unless "Maintain layer order" is on, so a card laid over the
// map disappears behind it on the first click. Every visual this skill writes keeps its layer order.
export function keepLayerOrder(v) {
  v.visual.visualContainerObjects = { ...(v.visual.visualContainerObjects ?? {}), general: [{ properties: { keepLayerOrder: bool(true) } }] };
  return v;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); if (!a[0]) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]); process.exit(2); }
  const v = buildNative(JSON.parse(fs.readFileSync(a[0], "utf8")));
  const out = a.includes("--out") ? a[a.indexOf("--out") + 1] : null;
  if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(v, null, 2)); console.log(`wrote ${out}`); } else console.log(JSON.stringify(v, null, 2));
}
