#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * fabric-panel.mjs — the "Icon Map for Fabric" page style for a Power BI report: the map fills the page and a white,
 * rounded, hairline-edged card sits over its top-left corner carrying the page's story — brand line, "Report N of M",
 * title, the question the page answers, the headline figure, two KPI cards, an optional tile slicer, a caption and
 * the one chart that answers the question — with a "Layers" list slicer top-right standing in for Fabric's layer
 * control. It is what a migrated Icon Map for Fabric report looks like when each bookmark becomes a page.
 *
 * Used by new-report.mjs when a page carries "panel"; the page still names its map visual in "visuals" (its position
 * defaults to the full page). Every textbox is sized from its text so nothing scrolls; members stack from a running
 * y, so a two-line title pushes everything below it down and the card's height follows.
 *
 *   { "name": "1. Where need concentrates",
 *     "panel": {
 *       "table": "view P1 Need",                        // defaults to the map visual's table
 *       "brand": "CITY COUNCIL  |  SOCIAL NEEDS ATLAS",
 *       "kicker": "Report 1 of 13",
 *       "title": "Where need concentrates",
 *       "question": "Which neighbourhoods carry the most households on a low income?",
 *       "headline": "20 neighborhoods have more than half their households in the lowest 40% of national incomes.",
 *       "cards": [ { "measure": "RESIDENTS", "color": "#007f80" }, { "measure": "AVG % LOW INCOME", "color": "#ffb81f", "decimals": 0 } ],
 *       "slicer": { "caption": "FILTER BY CLUSTER", "column": "cluster", "height": 150, "tile": true },   // optional
 *       "caption": "LOW-INCOME HOUSEHOLDS BY WIJK - CLICK TO FILTER",
 *       "chart": { "kind": "clusteredBarChart", "title": "Low-income households (%) by district", "category": "district",
 *                  "column": "value", "agg": "avg", "valueName": "% low income", "color": "#007f80", "height": 360,
 *                  "filters": [ { "column": "layer", "in": ["Households with a low income (%)"] } ] },
 *       "extra": [ ...native visual specs placed under the chart, positions relative to the panel's inner origin... ],
 *       "layers": { "column": "layer" },                // the top-right Layers slicer; omit to drop it
 *       "colors": { "primary": "#007f80", "deep": "#014b51", "ink": "#1f2a2a", "muted": "#5f7a7a" } },
 *     "visuals": [ { "kind": "iconMapSlicer", "name": "map", "table": "view P1 Need", ... } ] }
 *
 * Geometry is designed for the 1920 x 1080 (Full HD) default page and scales with the page width.
 */

export const PANEL = { x: 72, y: 15, width: 480, pad: 15, cardHeight: 90, radius: 12, outline: "#d9dede" };

/** Height a textbox needs so its text never scrolls (Segoe UI; wider glyphs when bold or all-caps), floor 34 px. */
export function textHeight(text, size, width, bold = true) {
  const caps = text.toUpperCase() === text;
  const glyph = size * 1.333 * (caps ? 0.62 : bold ? 0.55 : 0.5);
  const perLine = Math.max(8, Math.floor(width / glyph));
  let lines = 0;
  for (const para of String(text).split("\n")) {
    let cur = 0; lines += 1;
    for (const w of para.split(/\s+/).filter(Boolean)) {
      if (cur && cur + 1 + w.length > perLine) { lines += 1; cur = w.length; } else cur += (cur ? 1 : 0) + w.length;
    }
  }
  return Math.max(34, Math.round(lines * Math.round(size * 1.333 * 1.35) + 18));
}

export function expandPanel(page, mapSpec) {
  const p = page.panel;
  const W = page.width ?? 1920;
  const k = W / 1920;                                   // everything below is designed at Full HD
  const s = (n) => Math.round(n * k);
  const c = { primary: "#007f80", deep: "#014b51", ink: "#1f2a2a", muted: "#5f7a7a", ...(p.colors ?? {}) };
  const table = p.table ?? mapSpec?.table;
  if (!table) throw new Error(`page ${page.name}: panel needs "table" (or a map visual to take it from)`);
  const PX = s(PANEL.x), PY = s(PANEL.y), PW = s(PANEL.width), PAD = s(PANEL.pad);
  const IX = PX + PAD, IY = PY + PAD, IW = PW - 2 * PAD;
  const pos = (x, y, w, h, z = 20) => ({ x: IX + x, y: IY + y, width: w, height: h, z });
  const out = [];
  let y = -4;
  const tb = (name, text, size, color, bold = true, dy = 2) => {
    const h = textHeight(text, size, IW - 16, bold);
    out.push({ kind: "textbox", name, position: pos(0, y, IW, h), text, fontSize: size, color, bold });
    y += h - dy;
  };
  if (p.brand) tb("brand", p.brand, 11, c.primary, true, 14);
  if (p.kicker) tb("kicker", p.kicker, 11, c.muted, false, 14);
  if (p.title) tb("title", p.title, 19, c.ink);
  if (p.question) tb("question", p.question, 12, c.muted, false);
  if (p.headline) tb("headline", p.headline, 12, c.deep);
  y += 12;
  const cards = p.cards ?? [];
  if (cards.length) {
    const gap = s(12), cw = Math.floor((IW - gap * (cards.length - 1)) / cards.length);
    cards.forEach((cd, i) => out.push({ kind: "card", name: `card${i}`, position: pos((cw + gap) * i, y, cw, s(PANEL.cardHeight)), table,
      ...(cd.measure ? { measure: cd.measure } : { column: cd.column, agg: cd.agg }), label: true, fontSize: 24, categoryFontSize: 10,
      ...(cd.color ? { color: cd.color } : {}), ...(cd.decimals !== undefined ? { decimals: cd.decimals } : {}), ...(cd.valueName ? { valueName: cd.valueName } : {}) }));
    y += s(PANEL.cardHeight) + s(10);
  }
  if (p.slicer) {
    if (p.slicer.caption) tb("slicer_caption", p.slicer.caption, 11, c.primary, true, 8);
    const h = s(p.slicer.height ?? 150);
    out.push({ kind: "slicer", name: "panel_slicer", position: pos(0, y, IW, h), table, column: p.slicer.column,
      mode: p.slicer.tile === false ? "Dropdown" : "Basic", tile: p.slicer.tile !== false, title: p.slicer.title ?? p.slicer.column });
    y += h + s(12);
  }
  if (p.caption) tb("caption", p.caption, 11, c.primary, true, 8);
  if (p.chart) {
    const ch = p.chart; const h = s(ch.height ?? 360);
    out.push({ ...ch, kind: ch.kind ?? "clusteredBarChart", name: ch.name ?? "chart", position: pos(0, y, IW, h), table: ch.table ?? table,
      titleFontSize: ch.titleFontSize ?? 13, sort: ch.sort ?? "value" });
    y += h;
  }
  for (const ex of p.extra ?? []) {
    const ep = ex.position ?? {};
    out.push({ ...ex, position: pos(ep.x ?? 0, y + (ep.y ?? 0), ep.width ?? IW, ep.height ?? 100) });
    y = Math.max(y, y + (ep.y ?? 0) + (ep.height ?? 100));
  }
  const panelH = y + s(30);
  out.unshift({ kind: "shape", name: "panel", shape: "rectangle", fill: p.background ?? "#ffffff", radius: s(PANEL.radius), outline: p.outline ?? PANEL.outline,
    position: { x: PX, y: PY, width: PW, height: panelH, z: 1 } });
  if (p.layers) {
    const n = p.layers.count ?? 4; const lw = s(360);
    out.push({ kind: "slicer", name: "layers", position: { x: W - PY - lw, y: PY, width: lw, height: s(56 + 40 * n), z: 20 }, table,
      column: p.layers.column ?? "layer", mode: "VerticalList", title: p.layers.title ?? "Layers" });
  }
  return out;
}
