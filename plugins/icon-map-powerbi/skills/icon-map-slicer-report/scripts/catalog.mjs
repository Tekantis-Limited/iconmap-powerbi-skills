#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * catalog.mjs — look up the Icon Map Slicer capability catalog (mirrors `powerbi-report-author catalog|formatting`
 * for a custom visual Microsoft's metadata provider does not know).
 *
 *   node catalog.mjs info                       visual guid / version / row cap / roles summary
 *   node catalog.mjs roles                      data roles with kind, max-per-role and what each layer needs
 *   node catalog.mjs layers                     layer kinds -> gate property + required roles (+ engine, notes)
 *   node catalog.mjs models                     the built-in 3D models (ids for the spec's "modelSet") and BIM file slots
 *   node catalog.mjs engine                     map engine(s), what a new map gets, and the basemaps each engine draws
 *   node catalog.mjs objects [regex]            object names (filtered), with property counts
 *   node catalog.mjs describe <object>          every property of one object: type, enum values, default
 *   node catalog.mjs property <object> <prop>   one property
 *   node catalog.mjs search <regex>             regex over object.property names and display names
 *   node catalog.mjs encode <object> <prop> <value>   the exact PBIR literal for a value of that property
 *   node catalog.mjs versions                   the releases this skill knows, the target, and what is newer than it
 * Add --json for machine output.
 *
 * Only what the target release has is listed (lib/visual-version.cjs: the version live on AppSource unless
 * --visual-version <version|preview> says otherwise); settings newer than it are hidden and counted.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FULL = JSON.parse(fs.readFileSync(path.resolve(HERE, "../references/generated/catalog.json"), "utf8"));
const VERSIONS = createRequire(import.meta.url)("./lib/visual-version.cjs");
const RELEASES = VERSIONS.loadReleases(path.resolve(HERE, ".."));
const argv = process.argv.slice(2);
const json = argv.includes("--json");
const TARGET = VERSIONS.resolveTarget(RELEASES, { argv });
const args = argv.filter((a, i) => a !== "--json" && a !== "--visual-version" && argv[i - 1] !== "--visual-version");
const ok = (key) => VERSIONS.allows(RELEASES, TARGET, key);
const sinceNote = (key) => { const s = VERSIONS.sinceOf(RELEASES, key); return s && s !== "unreleased" ? `  (since ${s})` : s ? "  (unreleased)" : ""; };
// the catalog as the target release has it: newer roles, properties, values and models taken out (and counted)
const hidden = [];
const C = (() => {
  const c = structuredClone(FULL), drop = (key) => (ok(key) ? false : (hidden.push(key), true));
  for (const r of Object.keys(c.roles)) if (drop(`role:${r}`)) delete c.roles[r];
  for (const [n, o] of Object.entries(c.objects)) {
    for (const [p, r] of Object.entries(o.properties)) {
      if (drop(`prop:${n}.${p}`)) { delete o.properties[p]; continue; }
      if (r.enum) r.enum = r.enum.filter((v) => !drop(`val:${n}.${p}=${v}`));
    }
    o.count = Object.keys(o.properties).length;
    if (!o.count) delete c.objects[n];
  }
  for (const id of Object.keys(c.models?.builtins ?? {})) if (drop(`model:${id}`)) delete c.models.builtins[id];
  return c;
})();
const unavailable = (key) => { const full = VERSIONS.sinceOf(RELEASES, key); return full && !ok(key) ? VERSIONS.gapMessage(RELEASES, TARGET, key) : null; };
const [cmd, a1, a2, a3] = args;
const out = (o, text) => console.log(json ? JSON.stringify(o, null, 1) : text);

function encode(obj, prop, value) {
  const rec = C.objects[obj]?.properties?.[prop];
  if (!rec) throw new Error(`unknown property ${obj}.${prop}`);
  const t = rec.type;
  if (t === "bool") return { expr: { Literal: { Value: String(value === true || value === "true") } } };
  if (t === "numeric" || t === "integer") return { expr: { Literal: { Value: `${Number(value)}${Number.isInteger(Number(value)) ? "L" : "D"}` } } };
  if (t === "fill") return { solid: { color: { expr: { Literal: { Value: `'${value}'` } } } } };
  if (t === "enum" && rec.enum && !rec.enum.includes(String(value))) throw new Error(`'${value}' is not one of ${rec.enum.join("|")} for ${obj}.${prop}`);
  return { expr: { Literal: { Value: `'${String(value).replace(/'/g, "\\'")}'` } } };
}

switch (cmd) {
  case "versions": {
    const o = { target: TARGET, live: RELEASES.live, releases: RELEASES.releases, newer: hidden };
    out(o, `writing for ${C.visual.displayName} ${TARGET.version} (${TARGET.source}); releases known: ${RELEASES.releases.join(", ")}\n` +
      (hidden.length ? `${hidden.length} settings are newer than that and hidden:\n` + hidden.map((k) => `  ${k}  (${VERSIONS.sinceOf(RELEASES, k)})`).join("\n") : "nothing newer is hidden"));
    break;
  }
  case "info": {
    const o = { visual: C.visual, target: TARGET, hidden: hidden.length, head: C.head, generatedAt: C.generatedAt, rowCap: C.rowCap, stats: C.stats, roles: Object.keys(C.roles) };
    out(o, `writing for ${C.visual.displayName} ${TARGET.version} (${TARGET.source})${hidden.length ? `: ${hidden.length} newer settings hidden (catalog.mjs versions)` : ""}
catalog from ${C.visual.displayName} ${C.visual.version} (api ${C.visual.apiVersion}) guid ${C.visual.guid}\nsource ${[C.repo, C.head].filter(Boolean).join(" @ ")} generated ${C.generatedAt}\nrow cap ${C.rowCap} · ${C.stats.objects} objects · ${C.stats.properties} properties · ${C.catalogSlots ?? "?"} catalog slots\nroles: ${Object.keys(C.roles).join(", ")}`);
    break;
  }
  case "roles": {
    const max = Object.assign({}, ...(C.conditions ?? []));
    const rows = Object.entries(C.roles).map(([n, r]) => ({ role: n, kind: r.kind, max: max[n]?.max ?? "n", displayName: r.displayName, description: r.description }));
    out(rows, rows.map(r => `${r.role.padEnd(22)} ${r.kind.padEnd(9)} max ${String(r.max).padEnd(2)} ${r.displayName} — ${r.description}`).join("\n") + "\n\nMeasure-kind roles must be bound with an aggregated projection (Lat/Long Avg, weights Sum, imageWKT/featureRef/tooltip Min). A bare Column on a Measure role blanks the whole dataview.");
    break;
  }
  case "layers": {
    out(C.layers, Object.entries(C.layers).map(([k, l]) => `${k.padEnd(12)} gate ${l.gate.padEnd(52)} needs ${l.roles.join("+")}${l.optional.length ? " (+" + l.optional.join(",") + ")" : ""}${l.engines ? "  ENGINE " + l.engines.join("|") + " only" : ""}${l.note ? "  NOTE " + l.note : ""}`).join("\n"));
    break;
  }
  case "models": {
    const m = C.models; if (!m) { out(null, "this visual has no 3D Models layer"); break; }
    const lines = Object.entries(m.builtins ?? {}).map(([id, b]) => `${id.padEnd(20)} ${b.name}${b.heightM ? ` (${b.heightM} m)` : ""}${b.animated ? ", animated" : ""}`);
    if (!m.builtins) lines.push("built-in ids were not read when the catalog was generated");
    lines.push(`a layer with no model set draws: ${m.defaultBuiltin}`);
    if (C.bim) lines.push(`BIM Models: ${C.bim.fileSlots} copies of model files per map (bimFiles); the rest are links`);
    lines.push("catalog 3D models: catalog-layer.mjs search \"<what>\" (under \"models\"), then catalog-layer.mjs model <id>");
    out({ models: m, bim: C.bim }, lines.join("\n"));
    break;
  }
  case "engine": {
    const e = C.engine ?? {}; const name = (x) => (x === "leaflet" ? "Legacy" : x === "maplibre" ? "Modern" : x);
    const lines = [e.property
      ? `${e.property}: ${e.values.map(v => `${v} (${name(v)})`).join(" | ")}; a new map gets ${name(e.defaultForNewMaps)}; a report with fields bound and no ${e.property} opens on ${name(e.unsetWithFieldsBound)}`
      : "one engine: MapLibre (Modern)"];
    if (e.newMapMarker) lines.push(`new-map marker: ${e.newMapMarker} = true (Desktop writes it when the visual is dropped with no fields; build-visual.mjs writes it)`);
    for (const [eng, s] of Object.entries(C.mapSources ?? {})) {
      lines.push(`background.mapSource on ${name(eng)}: ${s.background.join(", ")}`);
      const extra = (s.basemapList ?? []).filter(v => !s.background.includes(v));
      if (extra.length) lines.push(`  + only from a saved basemap list (basemaps.config): ${extra.join(", ")}`);
    }
    const inert = C.objects.background?.properties?.mapSource?.inert;
    if (inert?.length) lines.push(`declared in capabilities.json but drawn by no engine: ${inert.join(", ")}`);
    out({ engine: C.engine, mapSources: C.mapSources, inert }, lines.join("\n"));
    break;
  }
  case "objects": {
    const re = a1 ? new RegExp(a1, "i") : null;
    const rows = Object.entries(C.objects).filter(([n, o]) => !re || re.test(n) || re.test(o.displayName)).map(([n, o]) => ({ object: n, displayName: o.displayName, properties: o.count }));
    out(rows, rows.map(r => `${r.object.padEnd(34)} ${String(r.properties).padStart(4)}  ${r.displayName}`).join("\n"));
    break;
  }
  case "describe": {
    const o = C.objects[a1]; if (!o) { console.error(FULL.objects[a1] ? `${a1}: every property of it is newer than ${C.visual.displayName} ${TARGET.version} (catalog.mjs versions)` : `unknown object ${a1}; try: node catalog.mjs objects ${a1}`); process.exit(2); }
    out({ object: a1, ...o }, `## ${a1} — ${o.displayName} (${o.count} properties)\n` + Object.entries(o.properties).map(([p, r]) => `${p.padEnd(36)} ${r.type.padEnd(9)}${r.default !== undefined ? " = " + JSON.stringify(r.default) : ""}${r.enum ? "  [" + r.enum.join("|") + "]" : ""}${r.displayName ? "  // " + r.displayName : ""}${sinceNote(`prop:${a1}.${p}`)}`).join("\n"));
    break;
  }
  case "property": {
    const r = C.objects[a1]?.properties?.[a2]; if (!r) { console.error(unavailable(`prop:${a1}.${a2}`) ?? `unknown ${a1}.${a2}`); process.exit(2); }
    out({ object: a1, property: a2, ...r, literal: encode(a1, a2, r.default ?? (r.enum ? r.enum[0] : r.type === "bool" ? true : r.type === "fill" ? "#0266A0" : 1)) },
      `${a1}.${a2}: ${r.type}${r.enum ? " [" + r.enum.join("|") + "]" : ""}${r.default !== undefined ? " default " + JSON.stringify(r.default) : ""}${r.displayName ? " // " + r.displayName : ""}${sinceNote(`prop:${a1}.${a2}`)}\nexample literal: ${JSON.stringify(encode(a1, a2, r.default ?? (r.enum ? r.enum[0] : r.type === "bool" ? true : r.type === "fill" ? "#0266A0" : 1)))}`);
    break;
  }
  case "search": {
    const re = new RegExp(a1, "i"); const rows = [];
    for (const [n, o] of Object.entries(C.objects)) for (const [p, r] of Object.entries(o.properties)) if (re.test(`${n}.${p}`) || (r.displayName && re.test(r.displayName))) rows.push({ property: `${n}.${p}`, type: r.type, enum: r.enum, default: r.default, displayName: r.displayName });
    out(rows, rows.slice(0, 200).map(r => `${r.property.padEnd(60)} ${r.type}${r.enum ? " [" + r.enum.slice(0, 6).join("|") + (r.enum.length > 6 ? "|…" : "") + "]" : ""}${r.default !== undefined ? " =" + JSON.stringify(r.default) : ""}${r.displayName ? "  // " + r.displayName : ""}`).join("\n") + (rows.length > 200 ? `\n… ${rows.length - 200} more` : ""));
    break;
  }
  case "encode": {
    const gap = unavailable(`prop:${a1}.${a2}`) ?? unavailable(`val:${a1}.${a2}=${a3}`);
    if (gap) { console.error(gap); process.exit(2); }
    const lit = encode(a1, a2, a3); out(lit, JSON.stringify(lit)); break;
  }
  default:
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^\/\*\*?\s?/gm, "").replace(/^\s?\* ?/gm, ""));
}
