#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * extrude-shapes.mjs — extruded 3D shapes ("block models") for Icon Map Slicer: turn a library of models made of
 * extruded parts, placed at points with a heading, into WKT rows the WKT layer extrudes. Each output row is one part:
 * a footprint polygon in lon/lat plus its own base and top height, colour and transparency, so a model can float parts
 * (wings above a fuselage belly, a glazed band above a solid base) and see-through glass works per part.
 * See references/patterns/extruded-3d-shapes.md.
 *
 *   node extrude-shapes.mjs --place <placements.csv|json> [--library <lib.json>] [--out shapes.csv] [--json]
 *   node extrude-shapes.mjs --building <buildings.csv|json> [--out shapes.csv] [--json]       footprint-driven glass buildings
 *   node extrude-shapes.mjs --list [--library <lib.json>]                                     models, params, parts
 *   (--place and --building can be combined; the library defaults to shapes/library.json next to this script)
 *
 * Placements: id, model, lon, lat, heading (degrees clockwise from north; 0 = the model's +x points north), scale
 *   (uniform, default 1), elevation (metres added to every part, default 0), any model param by name (overrides its
 *   default), and any other column, which is passed through to every output row of that placement.
 * Buildings: id, wkt (POLYGON / MULTIPOLYGON in lon/lat), floors (3), floor_height (3.5), base_height (solid band at
 *   ground level, default = floor_height), glass_transparency (55), wall_thickness (0.3), wall_color, glass_color,
 *   slab_color, roof_color; other columns pass through.
 * Output columns: row_id, id, model, part, base, top, color, transparency, wkt, <passthrough...>. Bind the WKT layer:
 *   wkt role <- wkt, category <- row_id, wktFormatting.extrusionAmount <- top (the ABSOLUTE top height),
 *   wktFormatting.extrusionBaseAmount <- base, wktFormatting.fillTransparency <- transparency, colour <- color.
 *
 * Library JSON: { "models": { "<name>": { "description": "...", "params": { "<p>": 12 | "#hex" | "<expr>" },
 *   "parts": [ { "name": "body", "shape": { "box": { "length": "length", "width": "width" } }, "base": 0, "top": "height",
 *                "color": "#c9ced6" | "$param", "transparency": 0, "repeat"?: { "count": "floors - 1", "var": "k" } } ] } } }
 * Numbers anywhere in a part may be expressions over the params: + - * / ( ), unary minus, min(a, b, ...),
 * max(a, b, ...), abs(a). Nothing else is evaluated. A param that is a string not starting with "#" is an expression
 * over the params before it; a "#hex" param is a colour a part can use as "$name".
 * Shapes, in local metres (x forward along the heading, y to the left, origin = the placement point):
 *   box { cx, cy, length, width, angle }   polygon { points: [[x, y], ...] }   cylinder { cx, cy, radius, segments }
 *   racetrack { cx, cy, length, width, segments }   ring { outer: <shape>, thickness }   (a hollow band: walls, glazing)
 *   walls { outline: <shape>, thickness, edges: "all" | [edge indexes] }   (one strip inside each chosen edge)
 *   glazing - the same as walls (a name for intent: give the part a glass colour and a transparency)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_LIBRARY = path.join(HERE, "shapes", "library.json");
const R = 6378137;                    // metres; local tangent plane around each placement
const WKT_CELL_LIMIT = 32766;         // Power BI text cell limit: longer WKT is split across rows
const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------------------------------------------
// expressions: numbers, names, + - * / ( ), unary minus, min/max/abs. A hand-written parser; never eval().
// ---------------------------------------------------------------------------------------------------------------
const FUNCS = { min: Math.min, max: Math.max, abs: Math.abs };

export function evalExpr(src, vars = {}) {
  if (typeof src === "number") return src;
  if (typeof src !== "string") throw new Error(`expression must be a number or a string, got ${JSON.stringify(src)}`);
  const toks = [];
  const re = /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z_][A-Za-z0-9_]*)|([-+*/(),]))/y;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new Error(`expression "${src}": unexpected "${src.slice(i).trim()[0]}"`);
    toks.push(m[1] !== undefined ? { t: "num", v: Number(m[1]) } : m[2] !== undefined ? { t: "name", v: m[2] } : { t: m[3] });
    i = re.lastIndex;
  }
  let p = 0;
  const peek = () => toks[p];
  const take = (t) => { const k = toks[p]; if (!k || (t && k.t !== t)) throw new Error(`expression "${src}": expected ${t ?? "a value"}`); p++; return k; };
  const expr = () => { let v = term(); while (peek() && (peek().t === "+" || peek().t === "-")) v = take().t === "+" ? v + term() : v - term(); return v; };
  const term = () => { let v = unary(); while (peek() && (peek().t === "*" || peek().t === "/")) v = take().t === "*" ? v * unary() : v / unary(); return v; };
  const unary = () => { if (peek()?.t === "-") { take(); return -unary(); } if (peek()?.t === "+") { take(); return unary(); } return atom(); };
  const atom = () => {
    const k = take();
    if (k.t === "num") return k.v;
    if (k.t === "(") { const v = expr(); take(")"); return v; }
    if (k.t === "name") {
      if (peek()?.t === "(") {
        const f = FUNCS[k.v];
        if (!f) throw new Error(`expression "${src}": unknown function ${k.v}()`);
        take("(");
        const args = [expr()];
        while (peek()?.t === ",") { take(","); args.push(expr()); }
        take(")");
        return f(...args);
      }
      if (!Object.prototype.hasOwnProperty.call(vars, k.v)) throw new Error(`expression "${src}": unknown name "${k.v}"`);
      const v = vars[k.v];
      if (typeof v !== "number") throw new Error(`expression "${src}": "${k.v}" is not a number`);
      return v;
    }
    throw new Error(`expression "${src}": unexpected "${k.t}"`);
  };
  const v = expr();
  if (p !== toks.length) throw new Error(`expression "${src}": unexpected "${toks[p].t === "name" || toks[p].t === "num" ? toks[p].v : toks[p].t}"`);
  if (!Number.isFinite(v)) throw new Error(`expression "${src}" is not a finite number`);
  return v;
}

/** A model's params: its defaults (evaluated in order) with the overrides applied. */
export function resolveParams(defs = {}, overrides = {}) {
  const out = {};
  for (const [k, d] of Object.entries(defs)) {
    const o = overrides[k];
    const raw = o !== undefined && o !== null && o !== "" ? o : d;
    if (typeof raw === "string" && raw.startsWith("#")) out[k] = raw;
    else if (typeof raw === "string" && raw.trim() !== "" && !Number.isNaN(Number(raw))) out[k] = Number(raw);
    else out[k] = evalExpr(raw, out);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// geometry in local metres. A polygon is an array of rings; a ring is [[x, y], ...] without the closing point.
// ---------------------------------------------------------------------------------------------------------------
const signedArea = (ring) => { let a = 0; for (let i = 0; i < ring.length; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length]; a += x1 * y2 - x2 * y1; } return a / 2; };
const ccw = (ring) => (signedArea(ring) < 0 ? [...ring].reverse() : ring);
const cw = (ring) => (signedArea(ring) > 0 ? [...ring].reverse() : ring);
const rot = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

function lineIntersect(p1, d1, p2, d2) {
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-12) return [p1[0], p1[1]];
  const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den;
  return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
}

/** The ring offset inwards by `d` (mitred). Right for convex and gently concave outlines. */
export function insetRing(ring, d) {
  const r = ccw(ring);
  const n = r.length;
  const lines = r.map((p, i) => {
    const q = r[(i + 1) % n];
    const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;                       // inward normal of a CCW ring (interior on the left)
    return { p: [p[0] + nx * d, p[1] + ny * d], dir: [dx, dy] };
  });
  return lines.map((l, i) => { const prev = lines[(i - 1 + n) % n]; return lineIntersect(prev.p, prev.dir, l.p, l.dir); });
}

/** One strip inside each chosen edge of the outline: walls or glazing panels. */
export function wallStrips(ring, thickness, edges = "all") {
  const r = ccw(ring);
  const n = r.length;
  const pick = edges === "all" || edges === undefined ? r.map((_, i) => i) : edges;
  return pick.filter((i) => i >= 0 && i < n).map((i) => {
    const p = r[i], q = r[(i + 1) % n];
    const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * thickness, ny = (dx / len) * thickness;
    return [[p, q, [q[0] + nx, q[1] + ny], [p[0] + nx, p[1] + ny]]];
  });
}

/** A shape (see the header) to a list of polygons in local metres. */
export function buildShape(shape, vars = {}) {
  const [kind, raw] = Object.entries(shape ?? {})[0] ?? [];
  if (!kind) throw new Error(`shape must be an object like { "box": { ... } }, got ${JSON.stringify(shape)}`);
  const s = raw ?? {};
  const num = (k, d) => (s[k] === undefined ? d : evalExpr(s[k], vars));
  switch (kind) {
    case "box": {
      const cx = num("cx", 0), cy = num("cy", 0), L = num("length"), W = num("width"), a = num("angle", 0) * DEG;
      if (!(L > 0 && W > 0)) throw new Error(`box needs a positive length and width`);
      const ring = [[L / 2, W / 2], [-L / 2, W / 2], [-L / 2, -W / 2], [L / 2, -W / 2]].map((p) => rot(p, a)).map(([x, y]) => [x + cx, y + cy]);
      return [[ccw(ring)]];
    }
    case "polygon": {
      const pts = (s.points ?? []).map(([x, y]) => [evalExpr(x, vars), evalExpr(y, vars)]);
      if (pts.length < 3) throw new Error(`polygon needs at least 3 points`);
      return [[ccw(pts)]];
    }
    case "cylinder": {
      const cx = num("cx", 0), cy = num("cy", 0), r = num("radius"), seg = Math.max(6, Math.round(num("segments", 24)));
      if (!(r > 0)) throw new Error(`cylinder needs a positive radius`);
      return [[Array.from({ length: seg }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / seg), cy + r * Math.sin((2 * Math.PI * i) / seg)])]];
    }
    case "racetrack": {
      const cx = num("cx", 0), cy = num("cy", 0), L = num("length"), W = num("width"), seg = Math.max(4, Math.round(num("segments", 10)));
      if (!(L >= W && W > 0)) throw new Error(`racetrack needs width > 0 and length >= width`);
      const r = W / 2, half = L / 2 - r, ring = [];
      for (let i = 0; i <= seg; i++) { const a = -Math.PI / 2 + (Math.PI * i) / seg; ring.push([cx + half + r * Math.cos(a), cy + r * Math.sin(a)]); }
      for (let i = 0; i <= seg; i++) { const a = Math.PI / 2 + (Math.PI * i) / seg; ring.push([cx - half + r * Math.cos(a), cy + r * Math.sin(a)]); }
      return [[ccw(ring)]];
    }
    case "ring": {
      const t = num("thickness");
      if (!(t > 0)) throw new Error(`ring needs a positive thickness`);
      return buildShape(s.outer, vars).map((poly) => [ccw(poly[0]), cw(insetRing(poly[0], t))]);
    }
    case "walls":
    case "glazing": {
      const t = num("thickness", 0.3);
      const outline = s.outline ? buildShape(s.outline, vars) : vars.__footprint;
      if (!outline) throw new Error(`${kind} needs an outline shape`);
      const edges = Array.isArray(s.edges) ? s.edges.map((e) => evalExpr(e, vars)) : "all";
      return outline.flatMap((poly) => wallStrips(poly[0], t, edges));
    }
    default:
      throw new Error(`unknown shape "${kind}" (box, polygon, cylinder, racetrack, ring, walls, glazing)`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// local metres <-> lon/lat, WKT
// ---------------------------------------------------------------------------------------------------------------
/** Local (x forward, y left) metres of a model at lon/lat with a heading (degrees clockwise from north) to lon/lat. */
export function placePoint([x, y], { lon, lat, heading = 0, scale = 1 }) {
  const h = heading * DEG;
  const east = scale * (x * Math.sin(h) - y * Math.cos(h));
  const north = scale * (x * Math.cos(h) + y * Math.sin(h));
  return [lon + (east / (R * Math.cos(lat * DEG))) / DEG, lat + north / R / DEG];
}
const toLocal = ([lon, lat], o) => [(lon - o[0]) * DEG * R * Math.cos(o[1] * DEG), (lat - o[1]) * DEG * R];
const fromLocal = ([x, y], o) => [o[0] + x / (R * Math.cos(o[1] * DEG)) / DEG, o[1] + y / R / DEG];

const fmt = (v) => Number(v.toFixed(7)).toString();
const ringWkt = (ring) => `(${[...ring, ring[0]].map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join(", ")})`;
/** Polygons (lon/lat, rings without the closing point) to POLYGON / MULTIPOLYGON WKT, outer rings CCW, holes CW. */
export function polygonsToWkt(polys) {
  const norm = polys.map((p) => [ccw(p[0]), ...p.slice(1).map(cw)]);
  const body = (p) => `(${p.map(ringWkt).join(", ")})`;
  return norm.length === 1 ? `POLYGON ${body(norm[0])}` : `MULTIPOLYGON (${norm.map(body).join(", ")})`;
}

/** Parse POLYGON / MULTIPOLYGON WKT (lon/lat) to polygons of rings (closing point dropped). */
export function parseWktPolygons(wkt) {
  const s = String(wkt).trim();
  const type = s.match(/^(MULTIPOLYGON|POLYGON)\s*(Z|M|ZM)?\s*\(/i)?.[1]?.toUpperCase();
  if (!type) throw new Error(`building wkt must be a POLYGON or MULTIPOLYGON, got "${s.slice(0, 40)}"`);
  const body = s.slice(s.indexOf("("));
  const rings = (txt) => [...txt.matchAll(/\(([^()]+)\)/g)].map((m) => m[1].split(",").map((pt) => pt.trim().split(/\s+/).slice(0, 2).map(Number)))
    .map((r) => (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1] ? r.slice(0, -1) : r));
  if (type === "POLYGON") return [rings(body)];
  // split the multipolygon body into its polygons by depth
  const polys = []; let depth = 0, start = -1;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "(") { depth++; if (depth === 2) start = i; }
    else if (body[i] === ")") { if (depth === 2) polys.push(rings(body.slice(start, i + 1))); depth--; }
  }
  return polys;
}

// ---------------------------------------------------------------------------------------------------------------
// models and buildings to rows
// ---------------------------------------------------------------------------------------------------------------
const RESERVED = new Set(["id", "model", "lon", "lat", "heading", "scale", "elevation"]);
/** Output columns: an input column of the same name is never passed through over them. */
const OUTPUT = new Set(["row_id", "id", "model", "part", "base", "top", "color", "transparency", "wkt"]);

function colorOf(c, params) {
  if (typeof c !== "string" || c === "") return "#c9ced6";
  if (c.startsWith("$")) {
    const v = params[c.slice(1)];
    if (typeof v !== "string") throw new Error(`color "${c}": no colour param "${c.slice(1)}"`);
    return v;
  }
  return c;
}

/** Rows (one per part, before WKT splitting) for one placement of a library model. */
export function placeModel(library, placement) {
  const name = placement.model;
  const model = library.models?.[name];
  if (!model) throw new Error(`placement ${placement.id ?? "?"}: unknown model "${name}" (${Object.keys(library.models ?? {}).join(", ")})`);
  const lon = Number(placement.lon), lat = Number(placement.lat);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw new Error(`placement ${placement.id ?? "?"}: lon/lat must be numbers`);
  const heading = Number(placement.heading ?? 0) || 0, scale = Number(placement.scale ?? 1) || 1, elevation = Number(placement.elevation ?? 0) || 0;
  const params = resolveParams(model.params, placement);
  const pass = Object.fromEntries(Object.entries(placement).filter(([k]) => !RESERVED.has(k) && !OUTPUT.has(k) && !(k in (model.params ?? {}))));
  const rows = [];
  for (const part of model.parts ?? []) {
    const count = part.repeat ? Math.max(0, Math.round(evalExpr(part.repeat.count, params))) : 1;
    for (let k = 0; k < count; k++) {
      const vars = part.repeat ? { ...params, [part.repeat.var ?? "i"]: k } : params;
      const polys = buildShape(part.shape, vars).map((poly) => poly.map((ring) => ring.map((p) => placePoint(p, { lon, lat, heading, scale }))));
      const base = evalExpr(part.base ?? 0, vars) * scale + elevation;
      const top = evalExpr(part.top, vars) * scale + elevation;
      if (!(top > base)) throw new Error(`model "${name}" part "${part.name}": top (${top}) must be above base (${base})`);
      rows.push({ id: placement.id ?? "", model: name, part: part.repeat ? `${part.name} ${k + 1}` : part.name, base, top,
        color: colorOf(part.color, params), transparency: evalExpr(part.transparency ?? 0, vars), polys, pass });
    }
  }
  return rows;
}

/** Rows for one footprint-driven glass building: ground slab, solid base band, glazing, floor slabs, roof. */
export function buildingRows(b) {
  const footprint = parseWktPolygons(b.wkt);
  const all = footprint.flatMap((p) => p[0]);
  const origin = [all.reduce((s, p) => s + p[0], 0) / all.length, all.reduce((s, p) => s + p[1], 0) / all.length];
  const local = footprint.map((poly) => poly.map((ring) => ring.map((p) => toLocal(p, origin))));
  const n = (v, d) => (v === undefined || v === null || v === "" ? d : Number(v));
  const floors = Math.max(1, Math.round(n(b.floors, 3))), fh = n(b.floor_height, 3.5), baseH = Math.min(n(b.base_height, fh), floors * fh);
  const H = floors * fh, t = n(b.wall_thickness, 0.3), glass = n(b.glass_transparency, 55);
  const color = { wall: b.wall_color || "#c9ced6", glass: b.glass_color || "#8fc4e8", slab: b.slab_color || "#e6e8ec", roof: b.roof_color || "#b9bec7" };
  const pass = Object.fromEntries(Object.entries(b).filter(([k]) => !["id", "wkt", "floors", "floor_height", "base_height", "glass_transparency", "wall_thickness", "wall_color", "glass_color", "slab_color", "roof_color"].includes(k) && !OUTPUT.has(k)));
  const toLL = (polys) => polys.map((poly) => poly.map((ring) => ring.map((p) => fromLocal(p, origin))));
  const strips = local.flatMap((poly) => wallStrips(poly[0], t));
  const inner = local.map((poly) => [insetRing(poly[0], t), ...poly.slice(1)]);
  const row = (part, polys, base, top, c, tr) => ({ id: b.id ?? "", model: "building", part, base, top, color: c, transparency: tr, polys: toLL(polys), pass });
  const rows = [row("ground slab", local, 0, 0.2, color.slab, 0)];
  if (baseH > 0) rows.push(row("base band", strips, 0, baseH, color.wall, 0));
  if (H > baseH) rows.push(row("glazing", strips, baseH, H, color.glass, glass));
  for (let k = 1; k < floors; k++) rows.push(row(`floor slab ${k}`, inner, k * fh - 0.3, k * fh, color.slab, 0));
  rows.push(row("roof", local, H - 0.3, H + 0.2, color.roof, 0));
  return rows;
}

/** Final rows: WKT (split across rows when longer than a Power BI text cell allows), row ids, passthrough columns. */
export function finishRows(rows, { prefix = "S" } = {}) {
  const out = [];
  for (const r of rows) {
    const chunks = [];
    let cur = [];
    for (const poly of r.polys) {
      const next = [...cur, poly];
      if (cur.length && polygonsToWkt(next).length > WKT_CELL_LIMIT) { chunks.push(cur); cur = [poly]; } else cur = next;
    }
    if (cur.length) chunks.push(cur);
    chunks.forEach((polys, i) => {
      const wkt = polygonsToWkt(polys);
      if (wkt.length > WKT_CELL_LIMIT) throw new Error(`part "${r.part}" of "${r.id}" has a single polygon over ${WKT_CELL_LIMIT} characters of WKT; simplify it`);
      out.push({ row_id: "", id: r.id, model: r.model, part: chunks.length > 1 ? `${r.part} (${i + 1}/${chunks.length})` : r.part,
        base: Math.round(r.base * 100) / 100, top: Math.round(r.top * 100) / 100, color: r.color, transparency: r.transparency, wkt, ...r.pass });
    });
  }
  out.forEach((r, i) => { r.row_id = `${prefix}${String(i + 1).padStart(6, "0")}`; });
  return out;
}

/** Everything: placements of library models plus footprint buildings, as output rows. */
export function generate({ library = { models: {} }, placements = [], buildings = [] } = {}) {
  return finishRows([...placements.flatMap((p) => placeModel(library, p)), ...buildings.flatMap(buildingRows)]);
}

// ---------------------------------------------------------------------------------------------------------------
// CSV / JSON I/O
// ---------------------------------------------------------------------------------------------------------------
export function parseCsv(text) {
  const rows = []; let row = [], field = "", q = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(field); field = ""; if (row.some((v) => v !== "")) rows.push(row); row = []; }
    else field += c;
  }
  if (field !== "" || row.length) { row.push(field); if (row.some((v) => v !== "")) rows.push(row); }
  const [head, ...body] = rows;
  return (body ?? []).map((r) => Object.fromEntries((head ?? []).map((h, i) => [h.trim(), r[i] ?? ""])));
}
const csvCell = (v) => { const s = v === undefined || v === null ? "" : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCsv(rows) {
  const cols = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  return [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";
}
const readTable = (file) => (file.toLowerCase().endsWith(".json") ? JSON.parse(fs.readFileSync(file, "utf8")) : parseCsv(fs.readFileSync(file, "utf8")));

function list(library) {
  return Object.entries(library.models ?? {}).map(([name, m]) => ({ model: name, description: m.description ?? "", params: m.params ?? {},
    parts: (m.parts ?? []).map((p) => (p.repeat ? `${p.name} x (${p.repeat.count})` : p.name)) }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
  try {
    const library = JSON.parse(fs.readFileSync(opt("library") ?? DEFAULT_LIBRARY, "utf8"));
    if (argv.includes("--list")) {
      console.log(JSON.stringify(list(library), null, 1));
    } else {
      if (!opt("place") && !opt("building")) throw new Error("pass --place <placements> and/or --building <buildings> (or --list); see the header of this script");
      const rows = generate({ library, placements: opt("place") ? readTable(opt("place")) : [], buildings: opt("building") ? readTable(opt("building")) : [] });
      const text = argv.includes("--json") ? `${JSON.stringify(rows, null, 1)}\n` : toCsv(rows);
      if (opt("out")) { fs.writeFileSync(opt("out"), text); console.error(`wrote ${rows.length} rows to ${opt("out")}`); } else process.stdout.write(text);
    }
  } catch (err) {
    console.error(`extrude-shapes: ${err.message}`);
    process.exitCode = 1;
  }
}
