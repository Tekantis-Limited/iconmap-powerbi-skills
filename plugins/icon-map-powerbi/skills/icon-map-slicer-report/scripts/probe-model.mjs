#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * probe-model.mjs — generate a DAX probe for every Icon Map Slicer visual in a report.
 *
 *   node probe-model.mjs <report dir or .pbip>            print the DAX
 *   node probe-model.mjs <report dir> --out probe.dax     write it
 *
 * Power BI has no headless renderer, so this is the nearest equivalent of the Icon Map MCP's render diagnostics
 * (rowsFetched / rowsRendered / coordValidPct / emptyReason): it reads each map visual's bindings out of the PBIR and
 * emits one DAX query that, per visual, returns
 *   Rows          distinct values of the category column      -> 0 means the map will be empty
 *   RowCap        map.dataMaxRows from the visual             -> Rows > RowCap means silent truncation
 *   LatOK/LonOK   non-blank coordinate counts                 -> far below Rows means missing coordinates
 *   LatMin..LonMax bounding box                               -> sanity-check the country; swapped lat/lon shows here
 *   SizeOK        non-blank size values (circles need Size)
 *   GeomOK        rows whose geometry text is non-trivial
 *   GeomMaxLen    longest geometry string    -> exactly 32766 means Power BI TRUNCATED it (text column limit);
 *                                               simplify the geometry, do not ship it
 *   ColourOK      values matching '#rrggbb'                   -> 0 means every feature draws in the fallback colour
 * Run it through the Power BI modeling MCP (dax_query_operations Execute) against the open Desktop instance, or in
 * DAX Studio. Any row that fails its check is a page that will look wrong before you ever screenshot it.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const GUID = JSON.parse(fs.readFileSync(path.resolve(HERE, "../references/generated/catalog.json"), "utf8")).visual.guid;
const args = process.argv.slice(2); const target = args[0];
if (!target) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]); process.exit(2); }
const dir = target.endsWith(".pbip") ? path.dirname(path.resolve(target)) : path.resolve(target);
const pbip = fs.readdirSync(dir).find(f => f.endsWith(".pbip"));
const reportDir = path.join(dir, path.basename(pbip, ".pbip") + ".Report");
const pagesDir = path.join(reportDir, "definition/pages");

const q = (n) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`;
const colOf = (proj) => { const f = proj?.field; const c = f?.Column ?? f?.Aggregation?.Expression?.Column; return c ? { table: c.Expression?.SourceRef?.Entity, column: c.Property } : null; };
const litNum = (p) => { const v = p?.expr?.Literal?.Value; return v ? Number(String(v).replace(/[LD]$/, "")) : null; };

const rows = [];
for (const pid of JSON.parse(fs.readFileSync(path.join(pagesDir, "pages.json"), "utf8")).pageOrder) {
  const page = JSON.parse(fs.readFileSync(path.join(pagesDir, pid, "page.json"), "utf8"));
  const vdir = path.join(pagesDir, pid, "visuals"); if (!fs.existsSync(vdir)) continue;
  for (const vn of fs.readdirSync(vdir)) {
    const vp = path.join(vdir, vn, "visual.json"); if (!fs.existsSync(vp)) continue;
    const v = JSON.parse(fs.readFileSync(vp, "utf8"));
    if (v.visual?.visualType !== GUID) continue;
    const qs = v.visual.query?.queryState ?? {};
    const cat = colOf(qs.category?.projections?.[0]); if (!cat) continue;
    const lat = colOf(qs.Latitude?.projections?.[0]), lon = colOf(qs.Longitude?.projections?.[0]);
    const size = colOf(qs.Size?.projections?.[0]), wkt = colOf(qs.imageWKT?.projections?.[0]);
    const objs = v.visual.objects ?? {};
    const cap = litNum((objs.map ?? []).find(b => b.properties?.dataMaxRows)?.properties?.dataMaxRows) ?? 30000;
    // per-row colour: the wildcard block on any *Formatting object
    let colour = null;
    for (const blocks of Object.values(objs)) for (const b of blocks) {
      const e = b.properties?.fillColor?.solid?.color?.expr ?? b.properties?.color?.solid?.color?.expr;
      const c = e?.Aggregation?.Expression?.Column ?? e?.Column;
      if (c) colour = { table: c.Expression?.SourceRef?.Entity, column: c.Property };
    }
    const T = q(cat.table);
    const n = (x) => x ? `${q(x.table)}[${x.column}]` : null;
    const parts = [
      `"Page", "${page.displayName.replace(/"/g, "'")}"`,
      `"Table", "${cat.table}"`,
      `"Rows", DISTINCTCOUNT ( ${T}[${cat.column}] )`,
      `"RowCap", ${cap}`,
      lat ? `"LatOK", COUNTROWS ( FILTER ( ${T}, NOT ISBLANK ( ${n(lat)} ) ) )` : `"LatOK", BLANK()`,
      lon ? `"LonOK", COUNTROWS ( FILTER ( ${T}, NOT ISBLANK ( ${n(lon)} ) ) )` : `"LonOK", BLANK()`,
      lat ? `"LatMin", MIN ( ${n(lat)} ), "LatMax", MAX ( ${n(lat)} )` : `"LatMin", BLANK(), "LatMax", BLANK()`,
      lon ? `"LonMin", MIN ( ${n(lon)} ), "LonMax", MAX ( ${n(lon)} )` : `"LonMin", BLANK(), "LonMax", BLANK()`,
      size ? `"SizeOK", COUNTROWS ( FILTER ( ${T}, NOT ISBLANK ( ${n(size)} ) ) )` : `"SizeOK", BLANK()`,
      wkt ? `"GeomOK", COUNTROWS ( FILTER ( ${T}, LEN ( ${n(wkt)} ) > 10 ) ), "GeomMaxLen", MAXX ( ${T}, LEN ( ${n(wkt)} ) )` : `"GeomOK", BLANK(), "GeomMaxLen", BLANK()`,
      colour ? `"ColourOK", COUNTROWS ( FILTER ( ${T}, LEFT ( ${n(colour)}, 1 ) = "#" && LEN ( ${n(colour)} ) = 7 ) )` : `"ColourOK", BLANK()`,
    ];
    rows.push(`    ROW ( ${parts.join(", ")} )`);
  }
}
const dax = `EVALUATE\nUNION (\n${rows.join(",\n")}\n)`;
const out = args.includes("--out") ? args[args.indexOf("--out") + 1] : null;
if (out) { fs.writeFileSync(out, dax); console.error(`wrote ${out} (${rows.length} map visuals)`); } else console.log(dax);
