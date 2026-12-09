#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/*
 * apply-palette.cjs — apply an Icon Map Slicer gradient palette to a catalog layer.
 *
 * Palettes live in gradient-palettes.json (the same 26 the catalog UI offers). A palette is
 * just an ordered colour list; the visual spreads the colours EVENLY across the selected
 * property's [min,max] range to build fillConfig.gradientStops. This script reproduces that.
 *
 * gradientStops shape (matches the dialog / MCP output): { value, color, position } with
 * position normalised 0–1 across the value range (the UI's 0–100 percentage / 100).
 *
 * Usage:
 *   node apply-palette.cjs --list [--category Sequential]
 *   node apply-palette.cjs --palette "Turbo" --min 0 --max 30 [--property diabetes_crudeprev]
 *   node apply-palette.cjs --apply <visual.json> --slot 3 --palette "Viridis" [--property obesity_crudeprev]
 *
 * --apply reads the field's min/max from the layer's fillConfig.availableProperties (the values
 * the catalog item ships), sets fillType:'gradient' + selectedProperty + gradientStops, mirrors
 * the property into the wrapper colorDataField, and writes the file back. Run validate-visual.cjs
 * afterwards.
 *
 * Exit: 0 ok, 1 error, 2 bad input.
 */
const fs = require("fs");
const path = require("path");

const PAL = JSON.parse(fs.readFileSync(path.join(__dirname, "gradient-palettes.json"), "utf8"));
const PALETTES = PAL.palettes;

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true) : undefined; };
const die = (msg, code = 1) => { console.error(msg); process.exit(code); };

function findPalette(name) {
  if (!name) return null;
  const lc = String(name).toLowerCase();
  return PALETTES.find((p) => p.name.toLowerCase() === lc)
      || PALETTES.find((p) => p.name.toLowerCase().replace(/[^a-z0-9]/g, "") === lc.replace(/[^a-z0-9]/g, ""));
}
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const r2 = (x) => Math.round(x * 1e2) / 1e2;

// Even spread of colours across [min,max]; position 0–1 (matches stored config).
function paletteToStops(colors, min, max) {
  const n = colors.length;
  return colors.map((color, i) => {
    const position = n === 1 ? 0 : i / (n - 1);
    return { value: r2(min + position * (max - min)), color, position: r4(position) };
  });
}

// ---- --list ----
if (flag("list")) {
  const cat = flag("category");
  const cats = cat ? [cat] : PAL.categories;
  for (const c of cats) {
    const ps = PALETTES.filter((p) => p.category.toLowerCase() === c.toLowerCase());
    if (!ps.length) continue;
    console.log(`\n${c}`);
    for (const p of ps) console.log(`  ${p.name.padEnd(28)} ${p.colors.length} colours  ${p.colors.join(" ")}`);
  }
  console.log("\nGuidance: sequential metrics → Turbo / Viridis / Light Blue to Dark Blue · diverging → Blue-White-Red / Green-Yellow-Red · accessibility → Viridis / Cividis / Blue-Orange (CVD) · risk/heat → Heat Map / Traffic Light.");
  process.exit(0);
}

// ---- --apply <file> ----
const applyFile = flag("apply");
if (applyFile) {
  const slot = parseInt(flag("slot"), 10);
  if (!slot || slot < 1 || slot > 20) die("--apply requires --slot <1..20>", 2);
  const pal = findPalette(flag("palette"));
  if (!pal) die(`Unknown palette "${flag("palette")}". Run --list.`, 2);
  let visual;
  try { visual = JSON.parse(fs.readFileSync(applyFile, "utf8")); } catch (e) { die(`Cannot read ${applyFile}: ${e.message}`, 2); }
  const layer = visual?.visual?.objects?.[`catalogLayer${slot}`];
  const props = layer && layer[0] && layer[0].properties;
  const raw = props?.config?.expr?.Literal?.Value;
  if (!raw || raw.replace(/^'(.*)'$/, "$1") === "") die(`catalogLayer${slot} has no config in ${applyFile}.`, 1);
  const cfg = JSON.parse(raw.replace(/^'(.*)'$/, "$1"));
  const field = flag("property") || cfg.fillConfig?.selectedProperty;
  if (!field) die("No --property given and fillConfig.selectedProperty is empty.", 2);
  const ap = (cfg.fillConfig?.availableProperties || []).find((p) => p.field === field);
  if (!ap) die(`Field "${field}" not in fillConfig.availableProperties. Available: ${(cfg.fillConfig?.availableProperties || []).map((p) => p.field).join(", ")}`, 2);
  const stops = paletteToStops(pal.colors, ap.minValue, ap.maxValue);
  cfg.fillConfig.fillType = "gradient";
  cfg.fillConfig.selectedProperty = field;
  cfg.fillConfig.propertyDescription = ap.description || cfg.fillConfig.propertyDescription || "";
  cfg.fillConfig.gradientStops = stops;
  props.config.expr.Literal.Value = "'" + JSON.stringify(cfg) + "'";
  if (props.colorDataField?.expr?.Literal) props.colorDataField.expr.Literal.Value = "'" + field + "'";
  fs.writeFileSync(applyFile, JSON.stringify(visual, null, 2));
  console.log(`Applied "${pal.name}" to catalogLayer${slot} on ${field} [${ap.minValue}–${ap.maxValue}]: ${stops.length} stops. Run validate-visual.cjs, then reload.`);
  process.exit(0);
}

// ---- preview: --palette --min --max ----
const pal = findPalette(flag("palette"));
if (!pal) die(`Unknown palette "${flag("palette")}". Run with --list to see all 26.`, 2);
const min = parseFloat(flag("min")), max = parseFloat(flag("max"));
if (Number.isNaN(min) || Number.isNaN(max)) die("Preview needs --min and --max (the field's value range).", 2);
const stops = paletteToStops(pal.colors, min, max);
const property = flag("property");
if (property) {
  console.log(JSON.stringify({ fillType: "gradient", selectedProperty: property, gradientStops: stops }, null, 2));
} else {
  console.log(JSON.stringify(stops, null, 2));
}
