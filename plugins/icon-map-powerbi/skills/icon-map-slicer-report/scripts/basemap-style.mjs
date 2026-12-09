#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * basemap-style.mjs - a branded basemap for Icon Map Slicer: an Icon Map style recolored to the report's theme, saved
 * as a style patch inside a basemap list entry (basemaps.config), the same thing the Format pane's style editor saves.
 * Node built-ins only (global fetch); styles come from https://styles.iconmappro.com.
 *
 *   node basemap-style.mjs list [--json]                      Icon Map styles: id, light / dark / imagery, name
 *   node basemap-style.mjs inspect <style> [--json]           layers grouped by role with their colors
 *   node basemap-style.mjs theme <style> --mode match|muted|mono|dark|tint
 *        [--theme <theme.json | theme object .json | report spec>] [--primary #hex] [--accent #hex] [--ink #hex] [--bg #hex]
 *        [--hide pois,transit,minor-labels,buildings,landuse,...] [--label-scale 1.0] [--language fr]
 *        [--name "Client basemap"] [--id <entry id>] [--into <basemaps.config json>] [--keep-active]
 *        [--url <style url, when <style> is a local file>] [--kind iconMap|vector] [--out basemap.json] [--patch-only]
 *   node basemap-style.mjs check <basemap.json> [--base <style.json>] [--theme <theme.json>] [--data-colors #a,#b]
 *
 * <style> is an Icon Map style id from `list` (light, standard, dark-matter, ...), a style name ("Dark Matter"), a
 * style URL, or a local style JSON file (then --url says where the visual fetches it from).
 *
 * The patch is { root: { set, del }, layers: [ "id" | { $: "id", set, del } | { layer } ] } (a faithful port of
 * the visual's own style patch format). It is diffed against the style exactly as the visual processes it before
 * applying a patch (the entry's Icon Map options: labels, buildings, POIs, ...), it never removes a layer (hiding is
 * layout.visibility "none"), and it never rewrites label text, so labels keep following the report language. When
 * the published style later drops a layer the patch names, the visual draws the style as published (console warning):
 * re-run this script.
 *
 * Roles: land, landuse, green, water, waterway, building, aeroway, road-motorway, road-primary, road-secondary,
 * road-minor, road-path, road-casing, rail, boundary, label-place, label-road, label-water, label-poi, label-other,
 * terrain, raster. Classified from source-layer (OpenMapTiles, Protomaps, OS Zoomstack and World Map schemas), layer
 * id, type and the filter's class values; ROLE_OVERRIDES pins anything the rules miss.
 *
 * Library: import { themeBasemap, buildThemedStyle, diffStyle, patchStyle, applyPatch, classifyStyle, checkBasemap,
 *   resolveBasemapSpec, ... } from "./basemap-style.mjs"
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeTheme } from "./make-theme.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const STYLES_INDEX = "https://styles.iconmappro.com/styles/styles.json";
/** The credit line the visual falls back to for an Icon Map style. */
export const DEFAULT_ATTRIBUTION = "&copy; <a href='https://www.tekantis.com'>Tekantis</a> &copy; <a href='http://openmaptiles.org/'>OpenMapTiles</a> &copy; <a href='http://www.openstreetmap.org/copyright'>OpenStreetMap contributors</a>";
/** Above this many characters the basemaps.config text is worth a second look (it lives in visual.json). */
export const LARGE_CONFIG = 64 * 1024;

// ============================================================================================ colors
// A port of MapLibre's parseCssColor (style-spec 26), which is what the visual's style editor parses with
// (the style editor's parseColour): the same strings are colors here and on the map.
const NAMED = Object.fromEntries("aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32"
  .split(" ").map((p) => p.split(":")));
const clamp = (n, lo, hi) => Math.min(Math.max(lo, n), hi);
const RGB_RE = /^rgba?\(\s*([\de.+-]+)(%)?(?:\s+|\s*(,)\s*)([\de.+-]+)(%)?(?:\s+|\s*(,)\s*)([\de.+-]+)(%)?(?:\s*([,\/])\s*([\de.+-]+)(%)?)?\s*\)$/;
const HSL_RE = /^hsla?\(\s*([\de.+-]+)(?:deg)?(?:\s+|\s*(,)\s*)([\de.+-]+)%(?:\s+|\s*(,)\s*)([\de.+-]+)%(?:\s*([,\/])\s*([\de.+-]+)(%)?)?\s*\)$/;
const OK_ARGS = new Set(["  ", "  /", ",,", ",,,"]);
function parseCss01(input) {
  input = input.toLowerCase().trim();
  if (input === "transparent") return [0, 0, 0, 0];
  if (Object.prototype.hasOwnProperty.call(NAMED, input)) { const h = NAMED[input]; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).concat(1); }
  const hex = (h) => parseInt(h.padEnd(2, h), 16) / 255;
  const alpha = (a, pct) => clamp(pct ? a / 100 : a, 0, 1);
  if (input.startsWith("#")) {
    if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(input)) {
      const step = input.length < 6 ? 1 : 2; let i = 1;
      return [hex(input.slice(i, (i += step))), hex(input.slice(i, (i += step))), hex(input.slice(i, (i += step))), hex(input.slice(i, i + step) || "ff")];
    }
  }
  if (input.startsWith("rgb")) {
    const m = input.match(RGB_RE);
    if (m) {
      const [, r, rp, f1, g, gp, f2, b, bp, f3, a, ap] = m;
      if (OK_ARGS.has([f1 || " ", f2 || " ", f3].join(""))) {
        const vf = [rp, gp, bp].join(""); const max = vf === "%%%" ? 100 : vf === "" ? 255 : 0;
        if (max) { const out = [clamp(+r / max, 0, 1), clamp(+g / max, 0, 1), clamp(+b / max, 0, 1), a ? alpha(+a, ap) : 1]; if (!out.some(Number.isNaN)) return out; }
      }
      return undefined;
    }
  }
  const m = input.match(HSL_RE);
  if (m) {
    const [, h, f1, s, f2, l, f3, a, ap] = m;
    if (OK_ARGS.has([f1 || " ", f2 || " ", f3].join(""))) {
      const hsla = [+h, clamp(+s, 0, 100), clamp(+l, 0, 100), a ? alpha(+a, ap) : 1];
      if (!hsla.some(Number.isNaN)) {
        let hh = hsla[0] % 360; if (hh < 0) hh += 360;
        const ss = hsla[1] / 100, ll = hsla[2] / 100;
        const f = (n) => { const k = (n + hh / 30) % 12; const aa = ss * Math.min(ll, 1 - ll); return ll - aa * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
        return [f(0), f(8), f(4), hsla[3]];
      }
    }
  }
  return undefined;
}
/** [r, g, b, a] (0-255 whole numbers, alpha 0-1 to 3 places), or null: the style editor's parseColour. */
export function parseColour(css) {
  if (typeof css !== "string" || !css.trim()) return null;
  const c = parseCss01(css);
  if (!c) return null;
  return [Math.round(c[0] * 255), Math.round(c[1] * 255), Math.round(c[2] * 255), Math.round(c[3] * 1000) / 1000];
}
export const toHex = ([r, g, b]) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}
const trimNum = (n, d) => String(+n.toFixed(d));
/** [r, g, b, a] written in the notation of `like` (the value it replaces): the style editor's formatColour. */
export function formatColour([r, g, b, a], like = "#000") {
  const al = Math.round(Math.min(1, Math.max(0, a)) * 1000) / 1000;
  const s = String(like).trim().toLowerCase();
  const n = s.startsWith("rgb") ? "rgb" : s.startsWith("hsl") ? "hsl" : "hex";
  if (n === "hsl") {
    const [h, sat, l] = rgbToHsl(r, g, b);
    const body = `${trimNum(h, 1)}, ${trimNum(sat, 1)}%, ${trimNum(l, 1)}%`;
    const back = parseColour(`hsl(${body})`);
    if (back && back[0] === r && back[1] === g && back[2] === b) return al < 1 ? `hsla(${body}, ${al})` : `hsl(${body})`;
  }
  if (n === "rgb" || n === "hsl" || al < 1) return al < 1 ? `rgba(${r}, ${g}, ${b}, ${al})` : `rgb(${r}, ${g}, ${b})`;
  return toHex([r, g, b]);
}

// OKLab / OKLCH (perceptual lightness, chroma, hue) for the role rules and the contrast checks
const toLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fromLin = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export function rgbToOklab([r, g, b]) {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
function oklabToLinear([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}
export function rgbToOklch(rgb) { const [L, a, b] = rgbToOklab(rgb); const C = Math.hypot(a, b); let h = Math.atan2(b, a) * 180 / Math.PI; if (h < 0) h += 360; return { L, C, h }; }
/** OKLCH to sRGB 0-255, reducing chroma until the color is inside sRGB. */
export function oklchToRgb({ L, C, h }) {
  L = clamp(L, 0, 1);
  const lin = (c) => { const r = (h * Math.PI) / 180; return oklabToLinear([L, c * Math.cos(r), c * Math.sin(r)]); };
  const inside = (v) => v.every((x) => x >= -1e-4 && x <= 1 + 1e-4);
  let c = Math.max(0, C || 0);
  if (!inside(lin(c))) { let lo = 0, hi = c; for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inside(lin(mid))) lo = mid; else hi = mid; } c = lo; }
  return lin(c).map((v) => clamp(Math.round(fromLin(clamp(v, 0, 1))), 0, 255));
}
const hueDiff = (a, b) => ((b - a + 540) % 360) - 180;
const towards = (h, target, t) => (h + hueDiff(h, target) * t + 360) % 360;
/** WCAG relative luminance (0-1) and contrast ratio (1-21). */
export const luminance = ([r, g, b]) => 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
export const contrastRatio = (x, y) => { const a = luminance(x), b = luminance(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
/** Color difference: Euclidean distance in OKLab x 100 (about 2 = just noticeable). */
export const deltaE = (x, y) => { const p = rgbToOklab(x), q = rgbToOklab(y); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 100; };

// ============================================================================================ expression walk
// MapLibre expression operators (style-spec 26 `expressions`): what the editor's isOperator accepts.
export const OPERATORS = new Set(["==", "!=", ">", "<", ">=", "<=", "array", "at", "boolean", "case", "coalesce", "collator", "format", "image", "in", "index-of", "interpolate", "interpolate-hcl", "interpolate-lab", "interpolate-oklab", "interpolate-oklch", "length", "let", "literal", "match", "number", "number-format", "object", "semiliteral", "slice", "step", "string", "to-boolean", "to-color", "to-number", "to-string", "var", "within", "distance", "global-state", "error", "typeof", "to-rgba", "rgb", "rgba", "has", "get", "feature-state", "properties", "geometry-type", "id", "zoom", "pitch", "bearing", "heatmap-density", "elevation", "line-progress", "accumulated", "+", "*", "-", "/", "%", "ln2", "pi", "e", "^", "sqrt", "log10", "ln", "log2", "sin", "cos", "tan", "asin", "acos", "atan", "min", "max", "abs", "round", "floor", "ceil", "filter-==", "filter-id-==", "filter-type-==", "filter-<", "filter-id-<", "filter->", "filter-id->", "filter-<=", "filter-id-<=", "filter->=", "filter-id->=", "filter-has", "filter-has-id", "filter-type-in", "filter-id-in", "filter-in-small", "filter-in-large", "all", "any", "!", "is-supported-script", "upcase", "downcase", "concat", "split", "join", "resolved-locale"]);
export const isOperator = (name) => typeof name === "string" && OPERATORS.has(name);
export const isColourString = (v) => typeof v === "string" && !!parseColour(v);
// style-spec 27 properties of type "color" (the editor's isColourProp)
const COLOUR_PROPS = {
  paint_fill: ["fill-color", "fill-outline-color"], "paint_fill-extrusion": ["fill-extrusion-color", "fill-extrusion-roof-color"], paint_line: ["line-color", "line-gradient"],
  paint_circle: ["circle-color", "circle-stroke-color"], paint_heatmap: ["heatmap-color"], paint_symbol: ["icon-color", "icon-halo-color", "text-color", "text-halo-color"],
  paint_hillshade: ["hillshade-accent-color"], "paint_color-relief": ["color-relief-color"], paint_background: ["background-color"],
};
export const isColourProp = (type, bucket, key) => (COLOUR_PROPS[`${bucket}_${type}`] ?? []).includes(key);

// Operators whose arguments are never a color the style draws (the style editor's NOT_OUTPUT).
const NOT_OUTPUT = new Set(["get", "has", "in", "index-of", "slice", "==", "!=", "<", ">", "<=", ">=", "all", "any", "!", "none",
  "geometry-type", "id", "properties", "feature-state", "zoom", "literal", "var", "global-state", "within", "distance",
  "typeof", "length", "to-string", "to-number", "to-boolean", "number-format", "resolved-locale", "is-supported-script",
  "accumulated", "line-progress", "heatmap-density", "elevation", "image", "string", "number", "boolean", "object",
  "collator", "format", "concat", "downcase", "upcase", "split", "join"]);
/** Every color string a property value draws with, as [path, css]: the style editor's coloursIn. */
export function coloursIn(value, isOp = isOperator, isColour = isColourString) {
  const out = [];
  const walk = (v, p) => {
    if (typeof v === "string") { if (isColour(v)) out.push([p, v]); return; }
    if (Array.isArray(v)) {
      if (!(typeof v[0] === "string" && isOp(v[0]))) return;
      const op = v[0], last = v.length - 1;
      if (NOT_OUTPUT.has(op)) return;
      if (op === "match") { for (let i = 3; i < last; i += 2) walk(v[i], [...p, i]); walk(v[last], [...p, last]); return; }
      if (op === "case" || op === "let") { for (let i = 2; i < last; i += 2) walk(v[i], [...p, i]); walk(v[last], [...p, last]); return; }
      if (op === "step") { for (let i = 2; i < v.length; i += 2) walk(v[i], [...p, i]); return; }
      if (op.startsWith("interpolate")) { for (let i = 4; i < v.length; i += 2) walk(v[i], [...p, i]); return; }
      for (let i = 1; i < v.length; i++) walk(v[i], [...p, i]);
      return;
    }
    if (v && typeof v === "object") {
      if (Array.isArray(v.stops)) v.stops.forEach((s, i) => { if (Array.isArray(s)) walk(s[1], [...p, "stops", i, 1]); });
      if ("default" in v) walk(v.default, [...p, "default"]);
    }
  };
  walk(value, []);
  return out;
}
/** Every color use in a style: the style editor's colourUses. */
export function colourUses(style, isProp = isColourProp, isOp = isOperator, isColour = isColourString) {
  const uses = [];
  (style.layers ?? []).forEach((layer, index) => {
    for (const bucket of ["paint", "layout"]) {
      for (const [prop, value] of Object.entries(layer[bucket] ?? {})) {
        if (!isProp(layer.type, bucket, prop)) continue;
        for (const [p, css] of coloursIn(value, isOp, isColour)) uses.push({ index, id: layer.id, bucket, prop, path: p, css });
      }
    }
  });
  return uses;
}
/** A copy of `value` with the leaf at `path` replaced (only the path is copied). */
export function setIn(value, p, leaf) {
  if (!p.length) return leaf;
  const [k, ...rest] = p;
  const copy = Array.isArray(value) ? value.slice() : { ...value };
  copy[k] = setIn(value[k], rest, leaf);
  return copy;
}
/** Replace color uses with cssFor(use) in a copy of the style: the style editor's replaceColourUses. */
export function replaceColourUses(style, uses, cssFor) {
  const layers = style.layers.slice();
  const copied = new Map();
  for (const u of uses) {
    const original = style.layers[u.index];
    if (!original || original.id !== u.id) continue;
    if (!copied.has(u.index)) { copied.set(u.index, new Set()); layers[u.index] = { ...original }; }
    const layer = layers[u.index]; const done = copied.get(u.index);
    if (!done.has(u.bucket)) { layer[u.bucket] = { ...original[u.bucket] }; done.add(u.bucket); }
    layer[u.bucket][u.prop] = setIn(layer[u.bucket][u.prop], u.path, cssFor(u));
  }
  return copied.size ? { ...style, layers } : style;
}

// ============================================================================================ style patches
// A faithful port of the visual's style patch code (diffStyle / patchIsEmpty / patchStyle / applyPatch).
const stable = (v) => JSON.stringify(v === undefined ? null : v);
/** The patch that turns `base` into `doc`. */
export function diffStyle(base, doc) {
  const root = { set: {}, del: [] };
  const keys = new Set([...Object.keys(base || {}), ...Object.keys(doc || {})]);
  for (const k of keys) {
    if (k === "layers") continue;
    if (!(k in doc)) root.del.push(k);
    else if (stable(base[k]) !== stable(doc[k])) root.set[k] = doc[k];
  }
  const byId = new Map((base.layers || []).map((l) => [l.id, l]));
  const layers = (doc.layers || []).map((l) => {
    const b = byId.get(l.id);
    if (!b || b.type !== l.type) return { layer: l };
    if (b === l || stable(b) === stable(l)) return l.id;
    const set = {}; const del = [];
    const plain = (x) => Object.keys(x).filter((k) => k !== "paint" && k !== "layout");
    for (const k of new Set([...plain(b), ...plain(l)])) {
      if (!(k in l)) del.push(k); else if (stable(b[k]) !== stable(l[k])) set[k] = l[k];
    }
    for (const bucket of ["paint", "layout"]) {
      const bb = b[bucket] || {}, ll = l[bucket] || {};
      for (const k of new Set([...Object.keys(bb), ...Object.keys(ll)])) {
        if (!(k in ll)) del.push(`${bucket}.${k}`); else if (stable(bb[k]) !== stable(ll[k])) set[`${bucket}.${k}`] = ll[k];
      }
      if (b[bucket] && !l[bucket]) del.push(bucket);
    }
    const entry = { $: l.id };
    if (Object.keys(set).length) entry.set = set;
    if (del.length) entry.del = del;
    return stable(entry).length < stable(l).length ? entry : { layer: l };
  });
  return { root, layers };
}
/** True when a patch changes nothing. */
export function patchIsEmpty(base, patch) {
  if (!patch) return true;
  const layers = (base && base.layers) || [];
  return !Object.keys(patch.root.set || {}).length && !(patch.root.del || []).length
    && patch.layers.length === layers.length && patch.layers.every((e, i) => e === layers[i].id);
}
/** Rebuilds the edited style from the base and the patch. Throws on a patch that does not fit. */
export function patchStyle(base, patch) {
  if (!patch || !Array.isArray(patch.layers) || typeof patch.root !== "object") throw new Error("malformed style patch");
  const style = { ...base };
  for (const k of patch.root.del || []) delete style[k];
  Object.assign(style, patch.root.set || {});
  const byId = new Map((base.layers || []).map((l) => [l.id, l]));
  style.layers = patch.layers.map((e) => {
    if (typeof e === "string") {
      if (!byId.has(e)) throw new Error(`the base style has no layer "${e}"`);
      return byId.get(e);
    }
    if ("layer" in e) return e.layer;
    const b = byId.get(e.$);
    if (!b) throw new Error(`the base style has no layer "${e.$}"`);
    const l = { ...b, ...(b.paint ? { paint: { ...b.paint } } : {}), ...(b.layout ? { layout: { ...b.layout } } : {}) };
    for (const p of e.del || []) {
      const dot = p.indexOf(".");
      if (dot < 0) delete l[p]; else { const a = p.slice(0, dot), k = p.slice(dot + 1); if (l[a]) delete l[a][k]; }
    }
    for (const [p, v] of Object.entries(e.set || {})) {
      const dot = p.indexOf(".");
      if (dot < 0) l[p] = v; else { const a = p.slice(0, dot), k = p.slice(dot + 1); l[a] = { ...(l[a] || {}), [k]: v }; }
    }
    for (const bucket of ["paint", "layout"]) if (l[bucket] && !Object.keys(l[bucket]).length) delete l[bucket];
    return l;
  });
  return style;
}
/** The map's side: the patched style, or the base style when the patch no longer fits (warned, never thrown). */
export function applyPatch(base, patch, warn = (m) => console.warn(m)) {
  if (!patch || !base || typeof base !== "object") return base;
  try { return patchStyle(base, patch); } catch (e) {
    warn(`basemap style patch no longer fits the style, drawing the style as published: ${(e && e.message) || e}`);
    return base;
  }
}
/**
 * diffStyle, then every whole-layer entry for a layer the base still has (same id and type) written as its per-key
 * difference instead: a whole layer would freeze the label text the visual localizes, and a per-key entry follows
 * the published style's other changes. patchStyle rebuilds the same document from either form.
 */
export function stylePatch(base, doc) {
  const patch = diffStyle(base, doc);
  const byId = new Map((base.layers || []).map((l) => [l.id, l]));
  patch.layers = patch.layers.map((e) => {
    if (typeof e === "string" || !("layer" in e)) return e;
    const b = byId.get(e.layer.id);
    if (!b || b.type !== e.layer.type) return e;
    const one = diffStyle({ layers: [b] }, { layers: [e.layer] }).layers[0];
    if (typeof one === "string" || !("layer" in one)) return one;
    const set = {}; const del = []; const l = e.layer;   // diffStyle chose the whole layer as shorter: spell it out per key
    for (const k of new Set([...Object.keys(b), ...Object.keys(l)].filter((k) => k !== "paint" && k !== "layout"))) { if (!(k in l)) del.push(k); else if (stable(b[k]) !== stable(l[k])) set[k] = l[k]; }
    for (const bucket of ["paint", "layout"]) {
      const bb = b[bucket] || {}, ll = l[bucket] || {};
      for (const k of new Set([...Object.keys(bb), ...Object.keys(ll)])) { if (!(k in ll)) del.push(`${bucket}.${k}`); else if (stable(bb[k]) !== stable(ll[k])) set[`${bucket}.${k}`] = ll[k]; }
      if (b[bucket] && !l[bucket]) del.push(bucket);
    }
    return { $: l.id, ...(Object.keys(set).length ? { set } : {}), ...(del.length ? { del } : {}) };
  });
  return patch;
}

// ============================================================================================ the visual's Icon Map processing
/**
 * The visual's IconMapLayer.processStyle for one entry's Icon Map options: what the
 * patch is diffed against and applied to at run time. `language` absent = the report's language, unknown when
 * authoring: label text is never patched, so processing it as English changes nothing the patch depends on.
 */
export function processIconMapStyle(style, options = {}) {
  let styleJSON = JSON.parse(JSON.stringify(style));
  const o = { showBuildings: true, extrudeBuildings: false, showPOIs: true, showLandUse: true, showBoundaries: true, removeLabels: false, removeTransportation: false, overrideColors: false, ...options };
  const language = o.language && o.language !== "auto" ? String(o.language) : "en";
  if (language !== "en") {
    let s = JSON.stringify(styleJSON);
    s = s.replace(/name:en/g, `name:${language}`).replace(/name_en/g, `name:${language}`);
    styleJSON = JSON.parse(s);
    for (const layer of styleJSON.layers) {
      const tf = layer.layout?.["text-field"];
      if (typeof tf !== "string" || !tf.startsWith("{name:latin")) continue;
      layer.layout["text-field"] = ["case", ["has", `name:${language}`], ["get", `name:${language}`], ["get", "name:latin"]];
    }
  }
  const drop = (...sl) => { styleJSON.layers = styleJSON.layers.filter((l) => !sl.includes(l["source-layer"])); };
  if (o.removeLabels) styleJSON.layers = styleJSON.layers.filter((l) => l.type !== "symbol");
  if (o.removeTransportation) drop("transportation", "roads", "rail");
  if (o.showBuildings) {
    if (o.extrudeBuildings) {
      const b = styleJSON.layers.find((l) => l.id === "buildings" || l.id === "building");
      if (b) {
        const n = JSON.parse(JSON.stringify(b).replace(/"fill"/g, '"fill-extrusion"'));
        n.paint = { "fill-extrusion-height": ["coalesce", ["get", "height"], ["get", "render_height"]], "fill-extrusion-base": ["coalesce", ["get", "min_height"], ["get", "render_min_height"], 0] };
        if (b.paint["fill-color"]) n.paint["fill-extrusion-color"] = b.paint["fill-color"];
        if (b.paint["fill-opacity"]) n.paint["fill-extrusion-opacity"] = b.paint["fill-opacity"];
        styleJSON.layers[styleJSON.layers.indexOf(b)] = n;
      }
    }
  } else drop("building", "buildings");
  if (!o.showBoundaries) drop("boundary", "boundaries");
  if (!o.showLandUse) drop("landuse", "landcover");
  if (!o.showPOIs) drop("pois", "poi");
  if (o.overrideColors) {
    const water = styleJSON.layers.find((l) => l.id === "water"); if (water) water.paint["fill-color"] = o.waterColor || "#FFFFFF";
    const bg = styleJSON.layers.find((l) => l.id === "background"); if (bg) bg.paint["background-color"] = o.backgroundColor || "#CCCCCC";
    const earth = styleJSON.layers.find((l) => l.id === "earth"); if (earth) earth.paint["fill-color"] = o.backgroundColor || "#CCCCCC";
  }
  return styleJSON;
}

// ============================================================================================ the basemap list
/** A stable short id from a kind and a key (FNV-1a): the visual's idFor. */
export function idFor(kind, key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return kind.toLowerCase().replace(/[^a-z0-9]/g, "") + "-" + h.toString(36);
}
export const PROVIDERS = ["iconMap", "catalog", "esri", "azureMaps", "mappable", "ordnanceSurvey", "raster", "vector", "wms", "none"];
/** Entries whose style is a MapLibre style document a patch can change: the visual's canCustomise. */
export function canCustomise(entry) {
  const s = entry?.source ?? {};
  return s.kind === "iconMap" || s.kind === "catalog" || s.kind === "vector"
    || (s.kind === "esri" && (s.mode === "arcGIS" || s.mode === "osm" || s.mode === "custom"))
    || (s.kind === "ordnanceSurvey" && s.style === "vector");
}
/** The saved set, or null (empty / malformed / no usable entries): the visual's parseSet. */
export function parseSet(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  let raw; try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.entries)) return null;
  const str = (v) => (v == null ? "" : String(v));
  const entries = [];
  for (const e of raw.entries) {
    if (!e || typeof e !== "object" || !e.source || typeof e.source.kind !== "string" || !str(e.id)) continue;
    const entry = { id: str(e.id), name: str(e.name) || e.source.kind, source: e.source };
    if (str(e.thumbnail)) entry.thumbnail = str(e.thumbnail);
    if (str(e.attribution)) entry.attribution = str(e.attribution);
    if (e.patch && typeof e.patch === "object" && Array.isArray(e.patch.layers)) entry.patch = e.patch;
    entries.push(entry);
  }
  if (!entries.length) return null;
  const active = entries.some((e) => e.id === raw.active) ? String(raw.active) : entries[0].id;
  return { v: 1, active, entries };
}
export const serialiseSet = (set) => JSON.stringify({ v: 1, active: set.active, entries: set.entries });
/**
 * A basemap list from what a spec or a file holds: a set ({ v, active, entries }), one entry ({ id, name, source }),
 * or the property text. Throws on anything the visual would ignore.
 */
export function basemapSetFrom(value, where = "basemap") {
  let v = value;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { throw new Error(`${where}: not JSON (${e.message})`); } }
  if (v && typeof v === "object" && !Array.isArray(v.entries) && v.source) v = { v: 1, active: v.id, entries: [v] };
  if (!v || typeof v !== "object" || !Array.isArray(v.entries)) throw new Error(`${where}: expected a basemap list { "v": 1, "active", "entries": [...] } or one entry { "id", "name", "source" }`);
  const set = parseSet(JSON.stringify(v));
  if (!set) throw new Error(`${where}: no usable entries (each needs an "id" and a "source" with a "kind")`);
  if (set.entries.length !== v.entries.length) throw new Error(`${where}: ${v.entries.length - set.entries.length} entr${v.entries.length - set.entries.length === 1 ? "y is" : "ies are"} missing an id or a source.kind; the visual drops them`);
  if (v.active !== undefined && set.active !== String(v.active)) throw new Error(`${where}: active "${v.active}" is not one of the entries (${set.entries.map((e) => e.id).join(", ")})`);
  return set;
}

// ============================================================================================ roles
export const ROLES = ["land", "landuse", "green", "water", "waterway", "building", "aeroway", "road-motorway", "road-primary", "road-secondary",
  "road-minor", "road-path", "road-casing", "rail", "boundary", "label-place", "label-road", "label-water", "label-poi", "label-other", "terrain", "raster"];
/** Layer ids the rules below get wrong, pinned to a role. */
export const ROLE_OVERRIDES = {};
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function stringsIn(v, out = []) {
  if (typeof v === "string") out.push(v); else if (Array.isArray(v)) v.forEach((x) => stringsIn(x, out)); else if (v && typeof v === "object") Object.values(v).forEach((x) => stringsIn(x, out));
  return out;
}
const RX = {
  green: /\b(park|parks|national park|cemetery|grave yard|protected area|nature reserve|garden|allotments|village green|playground|golf course|recreation ground|grass|grassland|wood|woods|forest|scrub|meadow|wetland|greenspace|greenspaces|woodland|heath|orchard|vineyard)\b/,
  water: /\b(water|ocean|sea|lake|river|bay|strait|fjord|stream|canal|reservoir|riverbank|basin|dock|surfacewater|foreshore)\b/,
  aeroway: /\b(aerodrome|runway|taxiway|apron|helipad|airport|aeroway)\b/,
  rail: /\b(rail|railway|transit|subway|tram|funicular|monorail|light rail|narrow gauge|ferry|etl)\b/,
  casing: /\b(casing|case|outline)\b/,
  motorway: /\bmotorway\b/, primary: /\b(trunk|primary|major|a road)\b/, secondary: /\b(secondary|tertiary|medium|b road)\b/,
  minor: /\b(minor|service|residential|unclassified|living street|street|local|link)\b/,
  path: /\b(path|track|footway|cycleway|pedestrian|steps|bridleway|other|restricted|busway)\b/,
  minorPlace: /\b(neighbourhood|neighborhood|suburb|hamlet|quarter|isolated dwelling|subplace|small settlements|suburban area|village)\b/,
  otherLabel: /\b(greenspace|sites|landform|landcover|woodland|national park|junction|junctions|peak|housenumber)\b/,
};
const PLACE_LAYERS = new Set(["place", "places", "names", "centroids"]);
/** The role a layer plays, or "unclassified". */
export function classifyLayer(layer) {
  if (ROLE_OVERRIDES[layer.id]) return ROLE_OVERRIDES[layer.id];
  const t = layer.type, sl = String(layer["source-layer"] ?? "").toLowerCase(), id = norm(layer.id);
  const tokens = `${id} | ${norm(stringsIn(layer.filter ?? []).join(" "))}`;
  if (t === "background") return "land";
  if (t === "hillshade" || t === "color-relief") return "terrain";
  if (t === "raster") return /\b(shad|shaded|relief|hill|hillshade|terrain)\b|shade/.test(id + " " + norm(layer.source)) ? "terrain" : "raster";
  if (t === "fill-extrusion" && /building/.test(sl + id)) return "building";
  if (t === "symbol" || (t === "circle" && PLACE_LAYERS.has(sl))) {
    if (sl === "poi" || sl === "pois") return "label-poi";
    if (sl === "earth") return "label-place";
    if (sl === "transportation_name" || ((sl === "roads" || sl === "transportation") && !RX.rail.test(id))) return "label-road";
    if (sl === "water_name" || sl === "water" || sl === "waterway" || (PLACE_LAYERS.has(sl) && RX.water.test(tokens))) return "label-water";
    if (PLACE_LAYERS.has(sl)) return RX.otherLabel.test(id) ? "label-other" : "label-place";
    if (["housenumber", "mountain_peak", "aerodrome_label", "railwaystations", "airports", "aeroway", "rail", "boundary", "boundaries", "landuse", "landcover", "park", "building", "buildings", "geolines"].includes(sl)) return "label-other";
    if (!sl && /label|name|text/.test(id)) return "label-other";
    return "unclassified";
  }
  switch (sl) {
    case "earth": case "countries": return "land";
    case "water": case "sea": case "surfacewater": case "foreshore": return t === "line" ? "waterway" : "water";
    case "waterway": case "waterlines": return t === "fill" ? "water" : "waterway";
    case "park": case "greenspaces": case "woodland": case "national_parks": return "green";
    case "urban_areas": case "sites": return "landuse";
    case "building": case "buildings": return "building";
    case "aeroway": return "aeroway";
    case "boundary": case "boundaries": case "geolines": return "boundary";
    case "landcover": case "landuse":
      if (RX.aeroway.test(tokens)) return "aeroway";
      if (/\bpier\b/.test(tokens)) return "land";
      return RX.green.test(tokens) ? "green" : "landuse";
    case "transportation": case "roads": case "rail": case "etl": {
      // the layer id first: filters often name the classes a layer leaves OUT (["!in", "class", "pier", "rail"])
      if (t === "fill") return RX.aeroway.test(id) ? "aeroway" : "land";   // piers and bridge decks: drawn as land
      if (sl === "rail" || sl === "etl" || RX.rail.test(id)) return "rail";
      if (RX.aeroway.test(id)) return "aeroway";
      if (/\bpier\b/.test(id)) return "land";
      if (RX.casing.test(id)) return "road-casing";
      if (RX.rail.test(tokens) && !/\b(motorway|highway|trunk|primary|secondary|tertiary|minor|major|road|roads|path)\b/.test(id)) return "rail";
      // "highway" is a class only in the Protomaps schema (OpenMapTiles styles name their road layers highway_*)
      const cls = (text) => ["motorway", "primary", "secondary", "minor", "path"].find((k) => RX[k].test(text) || (k === "motorway" && sl === "roads" && /\bhighway\b/.test(text)));
      const k = cls(id) ?? cls(tokens);
      return k ? `road-${k}` : "road-minor";
    }
    default: break;
  }
  if (!sl) {
    if (/\bwater\b/.test(id)) return "water";
    if (/\b(land|earth|country|countries|crimea)\b/.test(id)) return "land";
  }
  return "unclassified";
}
/** { role: [layer ids] }, plus `unclassified`. */
export function classifyStyle(style) {
  const out = {};
  for (const l of style.layers ?? []) (out[classifyLayer(l)] ??= []).push(l.id);
  return out;
}
/**
 * A finer role for one color use inside a match / case expression (a landcover layer that draws grass, sand and
 * forest from one match): the branch's own labels or condition decide.
 */
function useRole(role, layer, use) {
  if (!["land", "landuse", "green"].includes(role) || !use.path.length) return role;
  const value = layer[use.bucket][use.prop];
  let parent = value; for (const k of use.path.slice(0, -1)) parent = parent?.[k];
  const i = use.path[use.path.length - 1];
  if (!Array.isArray(parent) || typeof i !== "number") return role;
  let selector = null;
  if (parent[0] === "match" && i < parent.length - 1) selector = parent[i - 1];
  else if (parent[0] === "case" && i < parent.length - 1) selector = parent[i - 1];
  if (selector === null) return role;
  const t = norm(stringsIn(selector).join(" "));
  if (RX.water.test(t)) return "water";
  if (RX.green.test(t)) return "green";
  if (RX.aeroway.test(t)) return "aeroway";
  return role === "green" ? "landuse" : role;
}
/** Which part of a role a color property paints. */
function propKind(prop) {
  if (prop === "text-color") return "text";
  if (prop === "text-halo-color" || prop === "icon-halo-color") return "halo";
  if (prop === "icon-color") return "icon";
  if (prop === "fill-outline-color" || prop === "circle-stroke-color") return "outline";
  if (prop === "line-gradient" || prop === "heatmap-color" || prop === "color-relief-color") return "ramp";
  if (prop === "hillshade-accent-color") return "terrain";
  return "fill";
}

// ============================================================================================ theme -> palette
/**
 * The colors the role rules use, from a Power BI theme JSON (make-theme.mjs output or any theme), a report spec
 * "theme" object ({ name, primary, ... }, built with make-theme.mjs), and/or explicit hexes.
 */
export function paletteFrom({ theme, primary, accent, ink, bg } = {}) {
  let t = theme;
  if (typeof t === "string") t = JSON.parse(fs.readFileSync(t, "utf8"));
  if (t && !Array.isArray(t.dataColors) && t.primary) t = makeTheme({ name: "Brand", ...t });
  if (!t) t = JSON.parse(fs.readFileSync(path.resolve(HERE, "../assets/themes/CleanLight.json"), "utf8"));
  const hex = (v, d) => { const c = parseColour(v ?? ""); return c ? toHex(c) : d; };
  const data = (t.dataColors ?? []).map((c) => hex(c, null)).filter(Boolean);
  const out = {
    primary: hex(primary ?? t.tableAccent ?? data[0], "#2a6ebb"),
    accent: hex(accent ?? data[1], null),
    ink: hex(ink ?? t.foreground, "#1b1f26"),
    bg: hex(bg ?? t.background, "#ffffff"),
    data: data.length ? data : [hex(primary, "#2a6ebb")],
    accentGiven: !!accent,
  };
  if (!out.accent) out.accent = out.primary;
  out.dark = luminance(parseColour(out.bg)) < 0.3;
  return out;
}

// ============================================================================================ the modes
export const MODES = ["match", "muted", "mono", "dark", "tint"];
const lch = (hex) => rgbToOklch(parseColour(hex));
const mixL = (a, b, t) => ({ L: a.L + (b.L - a.L) * t, C: a.C + (b.C - a.C) * t, h: a.C < 0.01 ? b.h : b.C < 0.01 ? a.h : towards(a.h, b.h, t) });
/**
 * Role targets for the role-based modes: per role a { fill, text, halo, ... } target in OKLCH. A use's new color is
 * the target, with the use's lightness offset from its role's average kept (scaled by `spread`), so zoom ramps and
 * class shades inside a role keep their order. Alpha is always kept.
 */
export function roleTargets(mode, pal) {
  const P = lch(pal.primary), A = lch(pal.accent), I = lch(pal.ink), B = lch(pal.bg);
  const hP = P.h, hA = pal.accentGiven ? A.h : hP;
  const waterHue = P.C > 0.03 && hP >= 170 && hP <= 270 ? hP : towards(235, hP, 0.15);
  const greenHue = towards(145, hP, 0.2);
  const dark = mode === "dark" || ((mode === "match" || mode === "muted") && pal.dark);
  const T = {};
  const set = (roles, v) => { for (const r of roles) T[r] = { ...(T[r] ?? {}), ...v }; };
  const ROADS = ["road-motorway", "road-primary", "road-secondary", "road-minor", "road-path"];
  const LABELS = ["label-place", "label-road", "label-water", "label-poi", "label-other"];
  if (!dark) {
    const muted = mode === "muted";
    const land = { L: clamp(B.L - (muted ? 0.035 : 0.03), 0.9, 0.975), C: muted ? 0.003 : 0.005, h: hP };
    const d = (dl, C, h = hP) => ({ L: land.L + dl, C, h });
    set(["land"], { fill: land });
    set(["landuse", "aeroway"], { fill: d(muted ? -0.012 : -0.022, muted ? 0.004 : 0.009) });
    set(["green"], { fill: d(muted ? -0.025 : -0.045, muted ? 0.012 : 0.03, greenHue) });
    set(["water", "waterway"], { fill: d(muted ? -0.07 : -0.11, muted ? 0.015 : 0.035, waterHue) });
    set(["building"], { fill: d(muted ? -0.035 : -0.05, muted ? 0.003 : 0.007), outline: d(muted ? -0.06 : -0.09, 0.008) });
    set(["road-minor", "road-secondary", "road-primary"], { fill: { L: 1, C: 0, h: hP } });
    set(["road-path"], { fill: d(muted ? -0.02 : -0.03, 0.004) });
    set(["road-motorway"], { fill: muted ? { L: 0.99, C: 0, h: hP } : { L: 0.935, C: 0.028, h: hA } });
    set(["road-casing"], { fill: d(muted ? -0.045 : -0.08, muted ? 0.003 : 0.008) });
    set(["rail"], { fill: d(muted ? -0.15 : -0.25, muted ? 0 : 0.01) });
    set(["boundary"], { fill: mixL(land, I, muted ? 0.3 : 0.45) });
    set(["label-place"], { text: mixL(land, I, muted ? 0.75 : 1) });
    set(["label-road", "label-other"], { text: mixL(land, I, muted ? 0.45 : 0.6) });
    set(["label-poi"], { text: mixL(land, I, muted ? 0.5 : 0.65) });
    set(["label-water"], { text: { L: muted ? 0.62 : 0.5, C: muted ? 0.03 : 0.06, h: waterHue } });
    set([...LABELS, ...ROADS, "road-casing", "rail", "boundary"], { halo: land });
    for (const r of LABELS) T[r].icon = T[r].text;
    T.spread = muted ? 0.3 : 0.5;
  } else {
    const land = { L: pal.dark ? clamp(B.L + 0.04, 0.16, 0.3) : 0.22, C: mode === "muted" ? 0.006 : 0.012, h: hP };
    const muted = mode === "muted";
    const d = (dl, C, h = hP) => ({ L: clamp(land.L + dl, 0.05, 0.95), C, h });
    const lightInk = pal.dark && I.L > 0.6 ? I : { L: 0.9, C: 0.008, h: hP };
    set(["land"], { fill: land });
    set(["landuse", "aeroway"], { fill: d(0.02, land.C) });
    set(["green"], { fill: d(0.03, muted ? 0.012 : 0.03, greenHue) });
    set(["water", "waterway"], { fill: d(-0.07, muted ? 0.015 : 0.035, waterHue) });
    set(["building"], { fill: d(0.05, 0.01), outline: d(0.08, 0.01) });
    set(["road-path"], { fill: d(0.05, 0.004) });
    set(["road-minor"], { fill: d(muted ? 0.06 : 0.08, 0.005) });
    set(["road-secondary"], { fill: d(muted ? 0.08 : 0.11, 0.006) });
    set(["road-primary"], { fill: d(muted ? 0.1 : 0.14, 0.008) });
    set(["road-motorway"], { fill: muted ? d(0.12, 0.01) : d(0.2, 0.04, hA) });
    set(["road-casing"], { fill: d(-0.03, 0.008) });
    set(["rail"], { fill: d(0.15, 0.01) });
    set(["boundary"], { fill: mixL(land, lightInk, 0.5) });
    set(["label-place"], { text: mixL(land, lightInk, muted ? 0.75 : 1) });
    set(["label-road", "label-other"], { text: mixL(land, lightInk, 0.65) });
    set(["label-poi"], { text: mixL(land, lightInk, 0.7) });
    set(["label-water"], { text: { L: 0.68, C: 0.05, h: waterHue } });
    set([...LABELS, ...ROADS, "road-casing", "rail", "boundary"], { halo: land });
    for (const r of LABELS) T[r].icon = T[r].text;
    T.spread = 0.4;
  }
  T.dark = dark;
  return T;
}

const HIDE_GROUPS = {
  pois: ["label-poi"], transit: ["rail"], buildings: ["building"], landuse: ["landuse"], green: ["green"], boundaries: ["boundary"],
  labels: ["label-place", "label-road", "label-water", "label-poi", "label-other"], "road-labels": ["label-road"], "water-labels": ["label-water"],
  "place-labels": ["label-place"], "minor-roads": ["road-minor", "road-path"], paths: ["road-path"], aeroways: ["aeroway"], terrain: ["terrain"],
};
/** Should `--hide <names>` hide this layer? */
function hiddenBy(names, role, layer) {
  for (const n of names) {
    if (n === role) return true;
    if (HIDE_GROUPS[n]?.includes(role)) return true;
    if (n === "minor-labels" && (role === "label-road" || role === "label-other" || (role === "label-place" && RX.minorPlace.test(`${norm(layer.id)} ${norm(stringsIn(layer.filter ?? []).join(" "))}`)))) return true;
  }
  return false;
}
export const HIDE_NAMES = [...Object.keys(HIDE_GROUPS), "minor-labels", ...ROLES];

/** A size value multiplied by `s`: numbers, zoom ramps (outputs), legacy stops, else ["*", value, s]. */
function scaleSize(v, s) {
  const r = (n) => Math.round(n * s * 100) / 100;
  if (typeof v === "number") return r(v);
  if (Array.isArray(v) && typeof v[0] === "string" && v[0].startsWith("interpolate") && Array.isArray(v[2]) && v[2][0] === "zoom")
    return [...v.slice(0, 3), ...v.slice(3).map((x, i) => (i % 2 === 1 ? (typeof x === "number" ? r(x) : ["*", x, s]) : x))];
  if (Array.isArray(v) && v[0] === "step" && Array.isArray(v[1]) && v[1][0] === "zoom")
    return [v[0], v[1], ...v.slice(2).map((x, i) => (i % 2 === 0 ? (typeof x === "number" ? r(x) : ["*", x, s]) : x))];
  if (v && typeof v === "object" && !Array.isArray(v) && Array.isArray(v.stops)) return { ...v, stops: v.stops.map(([z, x]) => [z, typeof x === "number" ? r(x) : x]) };
  return ["*", v, s];
}

/**
 * The style recolored for a mode. Never removes or reorders a layer: hiding is layout.visibility "none".
 *   opts: { mode, palette (paletteFrom), hide: [names], labelScale }
 */
export function buildThemedStyle(base, { mode = "match", palette, hide = [], labelScale = 1 } = {}) {
  if (!MODES.includes(mode)) throw new Error(`mode '${mode}': use one of ${MODES.join(", ")}`);
  for (const n of hide) if (!HIDE_NAMES.includes(n)) throw new Error(`--hide '${n}': use any of ${HIDE_NAMES.join(", ")}`);
  const pal = palette ?? paletteFrom();
  const roles = new Map((base.layers ?? []).map((l) => [l.id, classifyLayer(l)]));
  const uses = colourUses(base);
  let doc = base;
  if (mode === "mono" || mode === "tint") {
    const hP = lch(pal.primary).h;
    doc = replaceColourUses(base, uses, (u) => {
      const rgba = parseColour(u.css); const c = rgbToOklch(rgba);
      // tint: greys take the brand hue; colors move 65% of the way to it, so water and parks stay apart
      const next = mode === "mono" ? { L: c.L, C: 0, h: c.h } : { L: c.L, C: clamp(c.C * 0.75 + 0.01, 0, 0.11), h: c.C < 0.02 ? hP : towards(c.h, hP, 0.65) };
      return formatColour([...oklchToRgb(next), rgba[3]], u.css);
    });
  } else {
    const T = roleTargets(mode, pal);
    // each role's average lightness per part (use-weighted), the anchor the offsets are measured from
    const sums = new Map();
    const keyed = uses.map((u) => {
      const layer = base.layers[u.index]; const role = useRole(roles.get(u.id), layer, u); const kind = propKind(u.prop);
      const rgba = parseColour(u.css); const c = rgbToOklch(rgba); const k = `${role}|${kind}`;
      const s = sums.get(k) ?? { n: 0, L: 0 }; s.n++; s.L += c.L; sums.set(k, s);
      return { u, role, kind, rgba, c, k };
    });
    const byUse = new Map(keyed.map((x) => [x.u, x]));
    doc = replaceColourUses(base, uses, (u) => {
      const { role, kind, rgba, c, k } = byUse.get(u);
      const target = T[role]?.[kind === "outline" && !T[role]?.outline ? "fill" : kind === "icon" && !T[role]?.icon ? "text" : kind];
      if (!target) return u.css;   // terrain, raster, ramps and unclassified layers keep their colors
      const s = sums.get(k); const ref = s.L / s.n;
      const spread = kind === "halo" ? 0 : T.spread;
      const next = { L: clamp(target.L + (c.L - ref) * spread, 0.02, 1), C: target.C, h: target.h };
      return formatColour([...oklchToRgb(next), rgba[3]], u.css);
    });
  }
  if (hide.length || labelScale !== 1) {
    doc = { ...doc, layers: doc.layers.map((l) => {
      let out = l;
      if (hide.length && hiddenBy(hide, roles.get(l.id), l)) out = { ...out, layout: { ...(out.layout ?? {}), visibility: "none" } };
      if (labelScale !== 1 && l.type === "symbol" && l.layout?.["text-field"] !== undefined)
        out = { ...out, layout: { ...(out.layout ?? {}), "text-size": scaleSize(l.layout["text-size"] ?? 16, labelScale) } };
      return out;
    }) };
  }
  return doc;
}

// ============================================================================================ styles index + fetching
const isUrl = (s) => /^https?:\/\//i.test(String(s));
export const styleIdOf = (url) => decodeURIComponent(String(url).split("?")[0].split("/").pop() ?? "").replace(/\.json$/i, "");
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
async function fetchJson(url, what) {
  let r;
  try { r = await fetch(url); } catch (e) { throw new Error(`could not fetch ${what} ${url} (${e.cause?.code ?? e.message}). Offline? Use a local style file, or a committed basemap.json via "basemap": { "config": ... }.`); }
  if (!r.ok) throw new Error(`${what} ${url} answered HTTP ${r.status}`);
  return r.json();
}
/** styles.json: the background styles as { id, name, url, scheme, flags, attribution, thumbnail }. */
export async function listStyles(index = STYLES_INDEX) {
  const j = await fetchJson(index, "the Icon Map styles index");
  return (j.styles ?? j).filter((s) => s && s.type === "background" && s.url).map(styleInfo);
}
export function styleInfo(s) {
  const flags = {};
  for (const k of ["multilanguage", "buildingheight", "landuse", "pois"]) if (s[k] != null) flags[k] = String(s[k]);
  const name = String(s.name ?? styleIdOf(s.url));
  const scheme = /satellite/i.test(name) ? "imagery" : /dark|night|black|matter/i.test(name) ? "dark" : "light";
  return { id: styleIdOf(s.url), name, url: s.url, scheme, flags, ...(s.attribution ? { attribution: s.attribution } : {}), ...(s.thumbnail ? { thumbnail: s.thumbnail } : {}) };
}
/** The style's schema, from its source-layers. */
export function schemaOf(style) {
  const sl = new Set((style.layers ?? []).map((l) => l["source-layer"]).filter(Boolean));
  if (sl.has("transportation") || sl.has("transportation_name")) return "OpenMapTiles";
  if (sl.has("earth") || sl.has("pois") || (sl.has("roads") && sl.has("places"))) return "Protomaps";
  if (sl.has("sea") && sl.has("names")) return "OS Open Zoomstack";
  if (sl.has("countries")) return "World Map";
  return sl.size ? "other" : "raster";
}
/**
 * Resolve <style>: a local style file, an Icon Map style id / name, or a URL.
 * Returns { style (the JSON), info (styles.json entry or null), url, kind }.
 */
export async function loadStyle(ref, { url, kind, index = STYLES_INDEX } = {}) {
  if (!ref) throw new Error("name a style: an id from `list`, a style name, a URL or a style JSON file");
  if (!isUrl(ref) && fs.existsSync(ref)) {
    const style = JSON.parse(fs.readFileSync(ref, "utf8"));
    let info = null;
    if (url) { try { info = (await listStyles(index)).find((s) => s.url === url) ?? null; } catch { info = null; } }
    return { style, info, url: url ?? null, kind: kind ?? (info || /styles\.iconmappro\.com/i.test(url ?? "") ? "iconMap" : url ? "vector" : "iconMap") };
  }
  if (isUrl(ref)) {
    let info = null; try { info = (await listStyles(index)).find((s) => s.url === ref) ?? null; } catch { info = null; }
    return { style: await fetchJson(ref, "style"), info, url: ref, kind: kind ?? (info || /styles\.iconmappro\.com/i.test(ref) ? "iconMap" : "vector") };
  }
  const styles = await listStyles(index);
  const want = slug(ref);
  const info = styles.find((s) => s.id.toLowerCase() === String(ref).toLowerCase()) ?? styles.find((s) => slug(s.name) === want) ?? styles.find((s) => slug(s.id) === want);
  if (!info) throw new Error(`no Icon Map style '${ref}'. Known: ${styles.map((s) => s.id).join(", ")}`);
  return { style: await fetchJson(info.url, "style"), info, url: info.url, kind: kind ?? "iconMap" };
}

// ============================================================================================ entry + list
/**
 * The branded basemap: the base style processed as the visual will (Icon Map options), recolored, and diffed.
 *   { style (raw style JSON), url, kind, info, mode, palette | theme..., hide, labelScale, language, name, id, options }
 * Returns { entry, set, patch, doc, base, size, warnings }.
 */
export function themeBasemap(o) {
  const kind = o.kind ?? "iconMap";
  if (!o.url) throw new Error("the entry needs the style's URL (the address the visual fetches): pass --url for a local style file");
  const options = { ...(o.options ?? {}) };
  if (o.language) options.language = String(o.language);
  const base = kind === "iconMap" ? processIconMapStyle(o.style, options) : JSON.parse(JSON.stringify(o.style));
  const palette = o.palette ?? paletteFrom(o);
  const doc = buildThemedStyle(base, { mode: o.mode ?? "match", palette, hide: o.hide ?? [], labelScale: o.labelScale ?? 1 });
  const patch = stylePatch(base, doc);
  const name = o.name ?? `${o.info?.name ?? styleIdOf(o.url)} (${o.mode ?? "match"})`;
  const source = kind === "iconMap"
    ? { kind: "iconMap", url: o.url, ...(o.info?.flags && Object.keys(o.info.flags).length ? { flags: o.info.flags } : {}), ...(Object.keys(options).length ? { options } : {}) }
    : { kind, url: o.url };
  const entry = { id: o.id ?? idFor(kind, `${o.url}|${name}`), name, source };
  const attribution = o.attribution ?? o.info?.attribution ?? (kind === "iconMap" ? DEFAULT_ATTRIBUTION : "");
  if (attribution) entry.attribution = attribution;
  if (!patchIsEmpty(base, patch)) entry.patch = patch;
  let set = { v: 1, active: entry.id, entries: [entry] };
  if (o.into) {
    const prev = basemapSetFrom(o.into, "--into");
    const entries = prev.entries.some((e) => e.id === entry.id) ? prev.entries.map((e) => (e.id === entry.id ? entry : e)) : [...prev.entries, entry];
    set = { v: 1, active: o.keepActive ? prev.active : entry.id, entries };
  }
  const text = serialiseSet(set);
  const warnings = [];
  const unclassified = classifyStyle(base).unclassified ?? [];
  if (unclassified.length) warnings.push(`${unclassified.length} layer(s) kept their colors (no role): ${unclassified.slice(0, 8).join(", ")}${unclassified.length > 8 ? ", ..." : ""}`);
  if (text.length > LARGE_CONFIG) warnings.push(`basemaps.config is ${Math.round(text.length / 1024)} KB: large for a visual.json property (every recolored property is stored whole). Start from a simpler style.`);
  if (/[‘’]/.test(text)) warnings.push("the list contains curly quotes; check the names");
  return { entry, set, patch, doc, base, size: text.length, text, warnings };
}

/**
 * A spec's "basemap" key, resolved to { config: <set>, selector? }:
 *   { "config": "basemap.json" | {set or entry} }                                  offline, reproducible
 *   { "style": "light", "mode": "match", "hide": [...], "name": "...", "labelScale": 1, "language": "fr",
 *     "theme": <theme object | path>, "primary": "#hex", ... }                       fetched at build time
 * `reportTheme` (the report spec's theme object or path) is the default theme. Paths resolve from `specDir`.
 */
export async function resolveBasemapSpec(basemap, { specDir = process.cwd(), reportTheme } = {}) {
  if (!basemap || typeof basemap !== "object") throw new Error('"basemap" must be an object: { "config": "basemap.json" } or { "style": "light", "mode": "match" }');
  const { config, style, selector } = basemap;
  if (config !== undefined && style !== undefined) throw new Error('"basemap": give "config" (a saved list) or "style" (built now), not both');
  if (config !== undefined) {
    const value = typeof config === "string" && !config.trim().startsWith("{") ? JSON.parse(fs.readFileSync(path.resolve(specDir, config), "utf8")) : config;
    return { config: basemapSetFrom(value, `basemap.config${typeof config === "string" ? ` (${config})` : ""}`), ...(selector !== undefined ? { selector } : {}) };
  }
  if (!style) throw new Error('"basemap" needs "config" or "style"');
  const themeRef = basemap.theme ?? reportTheme;
  const theme = typeof themeRef === "string" ? JSON.parse(fs.readFileSync(path.resolve(specDir, themeRef), "utf8")) : themeRef;
  const loaded = await loadStyle(!isUrl(style) && fs.existsSync(path.resolve(specDir, style)) ? path.resolve(specDir, style) : style, { url: basemap.url, kind: basemap.kind });
  const r = themeBasemap({ ...loaded, mode: basemap.mode ?? "match", theme, primary: basemap.primary, accent: basemap.accent, ink: basemap.ink, bg: basemap.bg,
    hide: basemap.hide ?? [], labelScale: basemap.labelScale ?? 1, language: basemap.language, name: basemap.name, id: basemap.id, options: basemap.options });
  return { config: r.set, ...(selector !== undefined ? { selector } : {}), built: { size: r.size, warnings: r.warnings, name: r.entry.name } };
}

// ============================================================================================ contrast check
/** The dominant color of each role (use-weighted, alpha ignored) in a style. */
export function roleColors(style) {
  const roles = new Map((style.layers ?? []).map((l) => [l.id, classifyLayer(l)]));
  const tally = {};
  for (const u of colourUses(style)) {
    const layer = style.layers[u.index];
    if (layer.layout?.visibility === "none") continue;
    const role = useRole(roles.get(u.id), layer, u); const kind = propKind(u.prop);
    const rgba = parseColour(u.css); if (!rgba || rgba[3] < 0.2) continue;
    const key = `${role}|${kind}`; const hex = toHex(rgba);
    ((tally[key] ??= {})[hex] = (tally[key][hex] ?? 0) + 1);
  }
  const out = {};
  for (const [key, counts] of Object.entries(tally)) out[key] = Object.entries(counts).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
  return out;
}
/**
 * Legibility of the data over the basemap and of the basemap's own labels.
 *   - each data color vs land and water: contrast ratio (WCAG 1.4.11 asks 3:1 for graphics) and deltaE
 *   - label ink vs land (4.5:1 for text)
 *   - a basemap feature colored like a data color (deltaE < 6 on a colored, not grey, feature): readers may take it as data
 * Returns { ok, findings: [{ level: "fail"|"warn"|"info", msg }], colors }.
 */
export function checkBasemap(style, { dataColors = [] } = {}) {
  const rc = roleColors(style);
  const land = rc["land|fill"] ?? "#ffffff", water = rc["water|fill"] ?? rc["waterway|fill"] ?? null, green = rc["green|fill"] ?? null;
  const findings = [];
  const P = (h) => parseColour(h);
  const ratio = (a, b) => Math.round(contrastRatio(P(a), P(b)) * 100) / 100;
  const de = (a, b) => Math.round(deltaE(P(a), P(b)) * 10) / 10;
  for (const d of dataColors) {
    if (!P(d)) { findings.push({ level: "warn", msg: `data color '${d}' is not a color` }); continue; }
    // one line per data color: its contrast and deltaE on each surface, graded by the worst of land and water
    const on = [["land", land], ["water", water], ["parks", green]].filter(([, bg]) => bg).map(([what, bg]) => ({ what, bg, r: ratio(d, bg), e: de(d, bg) }));
    const main = on.filter((x) => x.what !== "parks");
    const lost = main.find((x) => x.r < 1.5 && x.e < 12);
    const worst = Math.min(...main.map((x) => x.r));
    const detail = on.map((x) => `${x.what} ${x.r}:1 (deltaE ${x.e})`).join(", ");
    if (lost) findings.push({ level: "fail", msg: `data color ${d} disappears on ${lost.what} ${lost.bg}: ${detail}. Pick a darker or more saturated data color, or a basemap mode with more contrast.` });
    else if (worst < 2) findings.push({ level: "warn", msg: `data color ${d} is faint on the basemap: ${detail}. Give its marks a contrasting outline (dark on a light basemap, light on a dark one) or use a deeper shade.` });
    else if (worst < 3) findings.push({ level: "info", msg: `data color ${d}: ${detail} (WCAG 1.4.11 asks 3:1 for graphics; an outline makes up the difference).` });
  }
  for (const [key, hex] of Object.entries(rc)) {
    const [role, kind] = key.split("|");
    if (kind !== "text" || !role.startsWith("label-")) continue;
    const r = ratio(hex, land);
    if (r < 3) findings.push({ level: "fail", msg: `${role} text ${hex} on land ${land}: contrast ${r}:1 - hard to read` });
    else if (r < 4.5 && (role === "label-place")) findings.push({ level: "warn", msg: `${role} text ${hex} on land ${land}: contrast ${r}:1 (4.5:1 for text)` });
  }
  for (const [key, hex] of Object.entries(rc)) {
    const [role, kind] = key.split("|");
    if (kind === "halo" || kind === "text" || role === "unclassified") continue;
    const c = rgbToOklch(P(hex)); if (c.C < 0.04) continue;
    for (const d of dataColors) { const pd = P(d); if (pd && deltaE(P(hex), pd) < 6) findings.push({ level: "warn", msg: `${role} is drawn in ${hex}, close to data color ${d} (deltaE ${de(hex, d)}): readers may take the basemap for data` }); }
  }
  return { ok: !findings.some((f) => f.level === "fail"), findings, colors: rc };
}

// ============================================================================================ CLI
function parseArgs(argv) {
  const pos = []; const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) { const k = a.slice(2); const nx = argv[i + 1]; if (nx === undefined || nx.startsWith("--")) flags[k] = true; else { flags[k] = nx; i++; } }
    else pos.push(a);
  }
  return { pos, flags };
}
const list = (v) => (v === undefined || v === true ? [] : String(v).split(",").map((s) => s.trim()).filter(Boolean));
/** --theme: a Power BI theme JSON, a spec theme object ({ name, primary, ... }), or a report spec (its "theme"). */
export function readTheme(file) {
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!(j && (Array.isArray(j.pages) || Array.isArray(j.tables)))) return j;
  if (typeof j.theme === "string") return JSON.parse(fs.readFileSync(path.resolve(path.dirname(path.resolve(file)), j.theme), "utf8"));
  return j.theme;   // an object, or undefined: the skill's neutral theme
}
const readThemeFlag = (v) => (v && v !== true ? readTheme(v) : undefined);
function summarizeRoles(style) {
  const roles = new Map(style.layers.map((l) => [l.id, classifyLayer(l)]));
  const out = {};
  for (const l of style.layers) { const r = roles.get(l.id); (out[r] ??= { layers: [], colors: {} }).layers.push(l.id); }
  for (const u of colourUses(style)) { const r = roles.get(u.id); const c = parseColour(u.css); const hex = c ? toHex(c) + (c[3] < 1 ? `@${c[3]}` : "") : u.css; out[r].colors[hex] = (out[r].colors[hex] ?? 0) + 1; }
  return out;
}

async function main(argv) {
  const { pos, flags } = parseArgs(argv);
  const cmd = pos[0];
  if (!cmd || flags.help) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[1].replace(/^\s*\/\*\*/, "")); return 2; }
  if (cmd === "list") {
    const styles = await listStyles();
    if (flags.json) { console.log(JSON.stringify(styles, null, 2)); return 0; }
    for (const s of styles) console.log(`${s.id.padEnd(34)} ${s.scheme.padEnd(8)} ${s.name}`);
    console.log(`\n${styles.length} styles. Imagery styles are photographs: a patch can only restyle their labels and roads.`);
    return 0;
  }
  if (cmd === "inspect") {
    const { style, info, url } = await loadStyle(pos[1], { url: flags.url });
    const roles = summarizeRoles(style);
    if (flags.json) { console.log(JSON.stringify({ url, schema: schemaOf(style), layers: style.layers.length, roles }, null, 2)); return 0; }
    console.log(`${info?.name ?? url ?? pos[1]}: ${style.layers.length} layers, ${schemaOf(style)} schema`);
    for (const r of [...ROLES, "unclassified"]) {
      const x = roles[r]; if (!x) continue;
      const cols = Object.entries(x.colors).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([c, n]) => `${c}${n > 1 ? ` x${n}` : ""}`).join("  ");
      console.log(`\n${r} (${x.layers.length})${cols ? `  ${cols}` : ""}\n  ${x.layers.join(", ")}`);
    }
    if (roles.unclassified) console.log(`\n${roles.unclassified.layers.length} unclassified layer(s) keep their colors in every mode; pin them in ROLE_OVERRIDES if they matter.`);
    return 0;
  }
  if (cmd === "theme") {
    const loaded = await loadStyle(pos[1], { url: flags.url, kind: flags.kind });
    const r = themeBasemap({ ...loaded, mode: flags.mode && flags.mode !== true ? flags.mode : "match", theme: readThemeFlag(flags.theme),
      primary: flags.primary, accent: flags.accent, ink: flags.ink, bg: flags.bg, hide: list(flags.hide),
      labelScale: flags["label-scale"] ? Number(flags["label-scale"]) : 1, language: flags.language && flags.language !== true ? flags.language : undefined,
      name: flags.name && flags.name !== true ? flags.name : undefined, id: flags.id && flags.id !== true ? flags.id : undefined,
      into: flags.into ? fs.readFileSync(flags.into, "utf8") : undefined, keepActive: !!flags["keep-active"] });
    const out = flags["patch-only"] ? r.patch : r.set;
    const text = JSON.stringify(out, null, 1);
    if (flags.out) { fs.writeFileSync(flags.out, text + "\n"); console.log(`wrote ${flags.out}`); } else console.log(text);
    const changed = r.patch.layers.filter((e) => typeof e !== "string").length;
    console.error(`\n${r.entry.name}: ${changed} of ${r.base.layers.length} layers changed; basemaps.config is ${r.size.toLocaleString("en-US")} characters.`);
    for (const w of r.warnings) console.error(`WARNING: ${w}`);
    console.error([
      "Next:",
      `  report spec: "basemap": { "config": "${flags.out ?? "basemap.json"}" } on the map visual (new-report.mjs / build-visual.mjs write basemaps.config,`,
      "  map.engineFirstSeenEmpty true and, on a visual with two engines, map.engine 'maplibre'; background.* is then ignored).",
      "  By hand: basemaps.config = the list as one JSON string (PBIR text literal), on a map with that marker.",
      "  Then: node basemap-style.mjs check <file> --theme <theme.json>, and look at the map in Desktop (verify.mjs).",
    ].join("\n"));
    return 0;
  }
  if (cmd === "check") {
    if (!pos[1]) throw new Error("check <basemap.json>: the list or entry basemap-style.mjs theme wrote");
    const set = basemapSetFrom(fs.readFileSync(pos[1], "utf8"), pos[1]);
    const entry = set.entries.find((e) => e.id === set.active);
    if (!canCustomise(entry)) console.error(`note: the active entry (${entry.source.kind}) is not a MapLibre style a patch can change`);
    const raw = flags.base && flags.base !== true ? JSON.parse(fs.readFileSync(flags.base, "utf8")) : await fetchJson(entry.source.url, "style");
    const base = entry.source.kind === "iconMap" ? processIconMapStyle(raw, entry.source.options ?? {}) : raw;
    let fitted = true;
    const style = entry.patch ? applyPatch(base, entry.patch, () => { fitted = false; }) : base;
    const pal = paletteFrom({ theme: readThemeFlag(flags.theme) });
    const dataColors = flags["data-colors"] ? list(flags["data-colors"]) : (flags.theme ? pal.data : []);
    const r = checkBasemap(style, { dataColors });
    if (!fitted) r.findings.unshift({ level: "fail", msg: "the patch no longer fits this style: the visual draws the style as published. Re-run basemap-style.mjs theme." });
    if (flags.json) { console.log(JSON.stringify({ ...r, ok: r.ok && fitted }, null, 2)); return r.ok && fitted ? 0 : 1; }
    console.log(`${entry.name}: land ${r.colors["land|fill"] ?? "?"}, water ${r.colors["water|fill"] ?? "?"}, parks ${r.colors["green|fill"] ?? "?"}, place labels ${r.colors["label-place|text"] ?? "?"}`);
    if (!dataColors.length) console.log("no data colors given (--theme or --data-colors): checked the labels only");
    for (const f of r.findings) console.log(`${f.level.toUpperCase().padEnd(5)} ${f.msg}`);
    if (!r.findings.length) console.log("no contrast problems found");
    return r.ok && fitted ? 0 : 1;
  }
  throw new Error(`unknown command '${cmd}' (list | inspect | theme | check)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(`basemap-style: ${e.message}`); process.exitCode = 1; });
}
