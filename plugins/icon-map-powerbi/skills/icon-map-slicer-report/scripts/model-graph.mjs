/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * model-graph.mjs — relationships and visual interactions for a generated report (used by new-report.mjs).
 *
 *   relationshipTmdl(rel, id)            one relationship block for relationships.tmdl
 *   visualKind(visualJson)               "map" | "slicer" | "chart" | "table" | "card" | "static"
 *   pageInteractions(page, product)      page.json `visualInteractions` from the spec's `interactions` + `mapInteraction`
 *   unreachable(pairs, relationships)    the interacting pairs no relationship path carries a filter across
 *
 * Relationships (`relationships[]` in the report spec):
 *   { "from": "faults.county", "to": "counties.county",       // from = the many side, to = the one side
 *     "crossFilter": "single" | "both", "cardinality": "manyToOne" | "oneToOne" | "manyToMany", "active": false }
 * A single-direction relationship carries a filter from the `to` table to the `from` table only; "both" (and every
 * one-to-one relationship) carries it either way; an inactive relationship carries nothing until a measure calls
 * USERELATIONSHIP.
 *
 * Interactions (per page):
 *   "interactions": [ { "from": "<visual name>", "to": "<visual name>", "type": "filter" | "highlight" | "none" } ]
 *   "mapInteraction": "filter" | "highlight" | "default"
 * Every other data visual on the page that can select (slicers, charts, tables) gets the `mapInteraction` type
 * towards the map unless an `interactions` entry names that pair. "filter" is the default for Icon Map Pro: Pro
 * accepts highlights, but card labels and image markers do not follow the highlight state. "default" writes nothing
 * (Power BI's own default: charts highlight, slicers filter). Icon Map Slicer takes filters only, so for it the
 * default writes nothing and "highlight" is an error.
 */

const TYPE = { filter: "DataFilter", highlight: "HighlightFilter", none: "NoFilter" };
const CARDINALITY = { manyToOne: [], oneToOne: ["\tfromCardinality: one"], manyToMany: ["\ttoCardinality: many"] };

function quote(n) { return /^[A-Za-z_][A-Za-z0-9_]*$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`; }

/** Split "table.column" on the LAST dot, so a table name may itself contain dots. */
export function splitRef(ref, where) {
  const i = String(ref).lastIndexOf(".");
  if (i <= 0 || i === ref.length - 1) throw new Error(`${where}: "${ref}" is not "table.column"`);
  return [ref.slice(0, i), ref.slice(i + 1)];
}

/** The TMDL block for one spec relationship (lines, ending with a blank line). */
export function relationshipTmdl(r, id) {
  const where = `relationship ${r.from} -> ${r.to}`;
  const [ft, fc] = splitRef(r.from, where), [tt, tc] = splitRef(r.to, where);
  const card = r.cardinality ?? "manyToOne";
  if (!(card in CARDINALITY)) throw new Error(`${where}: cardinality "${card}" is not ${Object.keys(CARDINALITY).join(" | ")}`);
  const cf = r.crossFilter ?? "single";
  if (cf !== "single" && cf !== "both") throw new Error(`${where}: crossFilter "${cf}" is not single | both`);
  return [`relationship ${id}`,
    ...(cf === "both" ? ["\tcrossFilteringBehavior: bothDirections"] : []),
    ...CARDINALITY[card],
    ...(r.active === false ? ["\tisActive: false"] : []),
    `\tfromColumn: ${quote(ft)}.${quote(fc)}`, `\ttoColumn: ${quote(tt)}.${quote(tc)}`, ""];
}

/** What part a generated visual.json plays in interactions. */
export function visualKind(v) {
  const t = v?.visual?.visualType ?? "";
  if (/^iconMap/.test(t)) return "map";
  if (t === "slicer") return "slicer";
  if (t === "tableEx" || t === "pivotTable") return "table";
  if (/Chart$|^lineChart$|^pieChart$|^donutChart$|^treemap$/.test(t)) return "chart";
  if (t === "card" || t === "cardVisual" || t === "multiRowCard" || t === "kpi") return "card";
  return "static";   // textbox, shape, actionButton, image: neither source nor target
}
const isSource = (k) => k === "map" || k === "slicer" || k === "chart" || k === "table";
const isTarget = (k) => k !== "static";

/**
 * page.json `visualInteractions` for one page.
 * visuals: [{ name: "<spec name>", id: "<visual id>", json: <visual.json> }]; product: "pro" | "slicer".
 */
export function pageInteractions(pg, visuals, product) {
  const byName = new Map(visuals.map((v) => [String(v.name), v]));
  const where = `page ${pg.name}`;
  const pairs = new Map();   // "src|tgt" -> type
  const mapNames = visuals.filter((v) => visualKind(v.json) === "map").map((v) => String(v.name));
  const mode = pg.mapInteraction ?? (product === "pro" ? "filter" : "default");
  if (!["filter", "highlight", "default"].includes(mode)) throw new Error(`${where}: mapInteraction "${mode}" is not filter | highlight | default`);
  if (product === "slicer" && mode === "highlight") throw new Error(`${where}: mapInteraction "highlight" - Icon Map Slicer takes filters only; use "filter" or "default"`);
  if (mode !== "default") {
    for (const m of mapNames) for (const v of visuals) {
      const k = visualKind(v.json);
      if (String(v.name) === m || !isSource(k) || k === "map") continue;
      // a slicer only ever filters: a highlight from it is not an interaction Power BI offers
      pairs.set(`${v.name}|${m}`, k === "slicer" ? "filter" : mode);
    }
  }
  for (const [i, it] of (pg.interactions ?? []).entries()) {
    const src = byName.get(String(it.from)), tgt = byName.get(String(it.to));
    if (!src) throw new Error(`${where}: interactions[${i}] from unknown visual "${it.from}"`);
    if (!tgt) throw new Error(`${where}: interactions[${i}] to unknown visual "${it.to}"`);
    if (!(it.type in TYPE)) throw new Error(`${where}: interactions[${i}] type "${it.type}" is not filter | highlight | none`);
    const sk = visualKind(src.json), tk = visualKind(tgt.json);
    if (!isSource(sk)) throw new Error(`${where}: interactions[${i}] "${it.from}" (${src.json.visual?.visualType}) cannot filter or highlight other visuals`);
    if (!isTarget(tk)) throw new Error(`${where}: interactions[${i}] "${it.to}" (${tgt.json.visual?.visualType}) shows no data to filter`);
    if (it.type === "highlight" && sk === "slicer") throw new Error(`${where}: interactions[${i}] a slicer only filters; use "filter" or "none"`);
    if (it.type === "highlight" && tk === "map" && product === "slicer") throw new Error(`${where}: interactions[${i}] Icon Map Slicer takes filters only; use "filter" or "none"`);
    pairs.set(`${it.from}|${it.to}`, it.type);
  }
  return [...pairs].map(([k, type]) => {
    const [s, t] = k.split("|");
    return { source: byName.get(s).id, target: byName.get(t).id, type: TYPE[type] };
  });
}

// ---------------------------------------------------------------- reachability

function walk(node, fn, inAgg = false) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { for (const n of node) walk(n, fn, inAgg); return; }
  if (node.Column?.Expression?.SourceRef?.Entity) fn({ kind: inAgg ? "aggColumn" : "column", table: node.Column.Expression.SourceRef.Entity });
  if (node.Measure?.Expression?.SourceRef?.Entity) fn({ kind: "measure", table: node.Measure.Expression.SourceRef.Entity });
  for (const [k, v] of Object.entries(node)) walk(v, fn, inAgg || k === "Aggregation");
}

/**
 * The tables a visual selects BY (its identity: slicer values, chart categories, table rows, the map's category)
 * and the tables its data comes FROM (every column and the home table of every measure).
 */
export function visualTables(v) {
  const qs = v?.visual?.query?.queryState ?? {};
  const by = new Set(), from = new Set(), measureHomes = new Set();
  const kind = visualKind(v);
  for (const [role, st] of Object.entries(qs)) {
    walk(st, (f) => {
      from.add(f.table);
      if (f.kind === "measure") measureHomes.add(f.table);
      const identity = kind === "map" ? role === "category" : f.kind === "column";
      if (identity && f.kind === "column") by.add(f.table);
    });
  }
  return { by: [...by], from: [...from], measureHomes: [...measureHomes] };
}

/** Directed edges a filter can travel along: to-side -> from-side, plus the reverse for "both" and one-to-one. */
function edges(relationships) {
  const out = new Map();
  const add = (a, b) => { (out.get(a) ?? out.set(a, new Set()).get(a)).add(b); };
  for (const r of relationships ?? []) {
    if (r.active === false) continue;
    const [ft] = splitRef(r.from, "relationship"), [tt] = splitRef(r.to, "relationship");
    add(tt, ft);
    if (r.crossFilter === "both" || r.cardinality === "oneToOne") add(ft, tt);
  }
  return out;
}
function reach(from, g) {
  const seen = new Set([from]), todo = [from];
  while (todo.length) for (const n of g.get(todo.pop()) ?? []) if (!seen.has(n)) { seen.add(n); todo.push(n); }
  return seen;
}

/**
 * Interacting pairs whose filter cannot reach the target. pairs: [{ page, source: {name, json}, target: {name, json},
 * type }] (type "NoFilter" pairs are skipped). `disconnected`: names of tables the spec marks `"disconnected": true` -
 * read by measures (SELECTEDVALUE / TREATAS), never through a relationship - so a pair whose source or target uses
 * only such tables is left alone. Returns warnings: { page, source, target, sourceTables, targetTables, viaMeasure }.
 */
export function unreachable(pairs, relationships, disconnected = []) {
  const g = edges(relationships);
  const loose = new Set(disconnected);
  const warnings = [];
  for (const p of pairs) {
    if (p.type === "NoFilter") continue;
    const s = visualTables(p.source.json), t = visualTables(p.target.json);
    if (!s.by.length || !t.from.length) continue;
    if (s.by.every((tb) => loose.has(tb)) || t.from.every((tb) => loose.has(tb))) continue;
    const reached = new Set(s.by.flatMap((tb) => [...reach(tb, g)]));
    if (t.from.some((tb) => reached.has(tb))) continue;
    warnings.push({ page: p.page, source: p.source.name, target: p.target.name, sourceTables: s.by, targetTables: t.from,
      viaMeasure: t.measureHomes.length > 0 });
  }
  return warnings;
}

/**
 * The interacting pairs worth checking on a page, for `unreachable`: every pair with a map at either end, plus every
 * pair the spec (or the map default) wrote explicitly. NoFilter pairs come back typed and are skipped by `unreachable`.
 */
export function interactingPairs(pg, visuals, written) {
  const byId = new Map(visuals.map((v) => [v.id, v]));
  const explicit = new Map(written.map((w) => [`${w.source}|${w.target}`, w.type]));
  const pairs = [];
  for (const s of visuals) for (const t of visuals) {
    if (s === t || !isSource(visualKind(s.json)) || !isTarget(visualKind(t.json))) continue;
    const type = explicit.get(`${s.id}|${t.id}`);
    // checked: every pair with the map at either end, and every pair the spec declared. Power BI's default
    // native-to-native interactions are left alone - a chart that cannot filter an unrelated slicer is usually fine.
    const involvesMap = visualKind(s.json) === "map" || visualKind(t.json) === "map";
    if (!involvesMap && !type) continue;
    pairs.push({ page: pg.name, source: byId.get(s.id), target: byId.get(t.id), type: type ?? "default" });
  }
  return pairs;
}

/** One line per warning, with what to do about it. */
export function formatUnreachable(w) {
  return `WARNING page "${w.page}": "${w.source}" (selects by ${w.sourceTables.join(", ")}) cannot filter "${w.target}"` +
    ` (data from ${w.targetTables.join(", ")}${w.viaMeasure ? "; measures counted by their home table" : ""}): no relationship carries the filter.` +
    ` Relate the tables through a shared dimension, set crossFilter "both" where the filter must flow back, set this interaction to "none",` +
    ` or - when measures read the selection on purpose - mark the table "disconnected": true.`;
}
