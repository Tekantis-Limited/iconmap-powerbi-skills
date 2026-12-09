#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * make-theme.mjs — a client theme from a handful of brand hexes, built on assets/themes/CleanLight.json so the
 * calm visual-level styling (white cards, hairline borders, no shadows, Segoe UI) is kept and only the colours move.
 *
 *   node make-theme.mjs --name CivicTeal --primary #007f80 [--deep #014b51] [--warning #ffb81f] [--critical #da3a2f]
 *                       [--mid #5cc4c0] [--light #b2ebe9] [--ink #1f2a2a] [--muted #5f7a7a] [--border #d9dede]
 *                       [--palette "#007f80,#ffb81f,..."] --out ./CivicTeal.json
 *   import { makeTheme } from "./make-theme.mjs"   -> makeTheme({ name, primary, ... }) returns the theme object
 *
 * new-report.mjs accepts the same keys as a "theme" object in the report spec and writes the file for you:
 *   "theme": { "name": "CivicTeal", "primary": "#007f80", "deep": "#014b51", "warning": "#ffb81f" }
 * The file name is <name>.json and the theme's "name" matches it, as Desktop requires.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = path.resolve(HERE, "../assets/themes/CleanLight.json");

// CleanLight's colours and the brand slot each one plays
const SLOTS = {
  "#2A6EBB": "primary", "#1F3C6E": "deep", "#E08A1E": "warning", "#C0392B": "critical", "#17816B": "success",
  "#2FA3D1": "mid", "#DCE8F5": "light", "#6F4BA8": "purple", "#D4B106": "accent2", "#8E44AD": "purple2",
  "#1B1F26": "ink", "#5C6B7A": "muted", "#8A96A3": "muted2", "#F3F6F9": "panel", "#E3E8EE": "border",
};

export function makeTheme(o) {
  if (!o.name || !o.primary) throw new Error("makeTheme needs name and primary");
  const v = {
    primary: o.primary, deep: o.deep ?? shade(o.primary, -0.4), warning: o.warning ?? "#e08a1e", critical: o.critical ?? "#c0392b",
    success: o.success ?? "#17816b", mid: o.mid ?? shade(o.primary, 0.35), light: o.light ?? shade(o.primary, 0.75),
    purple: o.purple ?? "#6f4ba8", accent2: o.accent2 ?? o.warning ?? "#d4b106", purple2: o.purple2 ?? "#8e44ad",
    ink: o.ink ?? "#1f2a2a", muted: o.muted ?? "#5f7a7a", muted2: o.muted2 ?? "#8fa3a3", panel: o.panel ?? "#fafafa", border: o.border ?? "#d9dede",
  };
  let s = fs.readFileSync(BASE, "utf8");
  for (const [hex, slot] of Object.entries(SLOTS)) s = s.split(hex).join(v[slot]);
  const t = JSON.parse(s);
  t.name = `${o.name}.json`;
  t.dataColors = o.palette ? String(o.palette).split(",").map((x) => x.trim()) : [v.primary, v.warning, v.critical, v.mid, v.deep, "#e8813a", "#b48ad6", "#2d90d2", v.success, "#8a9a9a"];
  return t;
}

/** Lighten (t > 0, towards white) or darken (t < 0, towards black) a hex colour. */
function shade(hex, t) {
  const n = parseInt(hex.slice(1), 16); const ch = (i) => (n >> (16 - 8 * i)) & 255;
  const mix = (x) => Math.round(t > 0 ? x + (255 - x) * t : x * (1 + t));
  return "#" + [0, 1, 2].map((i) => mix(ch(i)).toString(16).padStart(2, "0")).join("");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2); const o = {};
  for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, "")] = a[i + 1];
  if (!o.name || !o.primary) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]); process.exit(2); }
  const t = makeTheme(o); const out = o.out ?? `${o.name}.json`;
  fs.writeFileSync(out, JSON.stringify(t, null, 2)); console.log(`wrote ${out}`);
}
