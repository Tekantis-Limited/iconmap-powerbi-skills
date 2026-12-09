#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * catalog-layer.mjs — find Icon Map Catalog layers and get the exact config Icon Map Slicer stores for one.
 * Talks to the public catalog API directly: no MCP server, no sign-in, no npm install.
 *
 *   node catalog-layer.mjs search "<what you need>" [--limit 10] [--keyword] [--region GB] [--tag boundaries]
 *   node catalog-layer.mjs config <catalogItemId> [--style <name>] [--bind <field>] [--ref <field>] [--name <title>]
 *                                 [--out <file.json>]
 *   node catalog-layer.mjs model <catalogItemId> [--name <title>] [--out <file.json>]
 *
 * search  ranked hits that Icon Map Slicer can draw: id, title, tier, geometry, join fields, style names; and, under
 *         "models", the catalog's 3D models (glTF) for the 3D Models layer.
 * config  { powerbiConfig, selectedVariant?, parquetUrl?, tier, warnings, summary } for a layer - pass powerbiConfig
 *         as a `catalogLayers` entry to build-visual.mjs (or JSON.stringify it into catalogLayerN.config) - or
 *         { powerbiTerrain, ... } for an elevation (DEM) entry, which goes into the `terrain` object instead.
 *         --bind is the catalog field your Feature Reference column matches; --ref picks the Feature Reference
 *         field when the well holds several. --style picks a named style (a layer group's opening variant).
 * model   { modelEntry, tier, ... } for a 3D model: put modelEntry in the build-visual.mjs spec's "modelSet" models,
 *         as the model picker adds it (a model that is also a built-in becomes the built-in).
 *
 * Output is JSON on stdout. Entries whose licence forbids AI use are never returned (the request says it is
 * made for an AI assistant). Standard / premium / commercial layers draw only for a licence that covers them.
 *
 * The catalog code is lib/catalog-powerbi.mjs, generated from the Icon Map AI MCP server (the same code as its
 * iconmap_search_catalog / iconmap_add_catalog_layer tools). ICONMAP_CATALOG_API overrides the API base.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PublicCatalogService, PowerBiCatalogUnsupported, powerBiCatalogLayerFromItem } from "./lib/catalog-powerbi.mjs";

const PRODUCT = "Icon Map Slicer";
const USAGE = `usage:
  node catalog-layer.mjs search "<what you need>" [--limit 10] [--keyword] [--region GB] [--tag boundaries]
  node catalog-layer.mjs config <catalogItemId> [--style <name>] [--bind <field>] [--ref <field>] [--name <title>] [--out <file.json>]
  node catalog-layer.mjs model <catalogItemId> [--name <title>] [--out <file.json>]`;

function parse(argv) {
  const pos = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { pos.push(a); continue; }
    const k = a.slice(2);
    if (k === "keyword") { flags.keyword = true; continue; }
    if (i + 1 >= argv.length) throw new Error(`--${k} needs a value\n${USAGE}`);
    (flags[k] ??= []).push(argv[++i]);
  }
  const one = (k) => flags[k]?.at(-1);
  return { pos, flags, one };
}

/** A hit trimmed to what choosing a Power BI layer needs. */
function hitForPowerBi(h) {
  return {
    id: h.id,
    title: h.title,
    ...(h.description ? { description: h.description.length > 240 ? `${h.description.slice(0, 237)}...` : h.description } : {}),
    tier: h.layerAccessType ?? "basic",
    ...(h.access ? { access: h.access } : {}),
    ...(h.geometryTypes?.length ? { geometryTypes: h.geometryTypes } : {}),
    ...(h.joinFields?.length ? { joinFields: h.joinFields } : {}),
    ...(h.styleNames?.length ? { styleNames: h.styleNames } : {}),
    ...(h.hasParquet ? { hasParquet: true } : {}),
    ...(h.regions?.length ? { regions: h.regions } : {}),
    ...(h.theme ? { theme: h.theme } : {}),
    ...(h.source ? { source: h.source } : {}),
    ...(h.attribution ? { attribution: h.attribution } : {}),
    ...(h.license ? { license: h.license } : {}),
  };
}

/** A 3D model hit, for choosing a model for the 3D Models layer. */
function hitForModel(h) {
  return {
    id: h.id,
    title: h.title,
    tier: h.layerAccessType ?? "basic",
    ...(h.modelCategory ? { category: h.modelCategory } : {}),
    ...(h.modelDimensions ? { dimensionsM: h.modelDimensions } : {}),
    ...(h.modelAnimated ? { animated: true } : {}),
    ...(h.attribution ? { attribution: h.attribution } : {}),
    ...(h.license ? { license: h.license } : {}),
  };
}

const isModelItem = (item) => Array.isArray(item?.requires) && item.requires.includes("model-gltf");
const finite = (v) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * A catalog 3D model as a model set entry, the way the visual's model picker adds it: the lead .glb with its
 * metadata (axis, unit, size, animation), or the built-in it is the catalog copy of. The id is left to the builder.
 */
export function modelEntryFromItem(item, { name } = {}) {
  const resources = Array.isArray(item.resources) ? item.resources : [];
  const lead = resources.find((r) => r?.type === "glb" && r.role !== "unit") ?? resources.find((r) => r?.type === "glb");
  if (!lead || typeof lead.url !== "string") return null;
  const t = String(item.layerAccessType ?? "basic").toLowerCase();
  const tier = ["standard", "premium", "commercial"].includes(t) ? t : "basic";
  const m = item.model ?? {};
  const d = m.dimensions;
  const meta = {
    upAxis: m["up-axis"] === "z" ? "z" : m["up-axis"] === "y" ? "y" : undefined,
    yawOffsetDeg: finite(m["yaw-offset-deg"]),
    unit: ["m", "cm", "mm", "ft"].includes(m.unit) ? m.unit : undefined,
    dimensions: d ? { lengthM: finite(d["length-m"]) ?? 0, widthM: finite(d["width-m"]) ?? 0, heightM: finite(d["height-m"]) ?? 0 } : undefined,
    originAtGround: typeof m["origin-at-ground"] === "boolean" ? m["origin-at-ground"] : undefined,
    groundOffsetM: finite(m["ground-offset-m"]),
    defaultScale: finite(m["default-scale"]),
    animated: typeof m.animated === "boolean" ? m.animated : undefined,
    clips: Array.isArray(m.clips) ? m.clips.filter((c) => typeof c === "string") : undefined,
    triangles: finite(m.triangles),
    bytes: finite(m.bytes),
  };
  for (const k of Object.keys(meta)) if (meta[k] === undefined) delete meta[k];
  const builtinId = typeof item["builtin-id"] === "string" && item["builtin-id"] ? item["builtin-id"] : null;
  return {
    name: name ?? String(item.title ?? lead.name ?? "Model"),
    source: builtinId ? { kind: "builtin", builtinId } : { kind: "catalog", entryId: String(item.id), url: lead.url, accessType: tier },
    ...(Object.keys(meta).length ? { meta } : {}),
    ...(typeof item["preview-image"] === "string" ? { thumbnail: item["preview-image"] } : {}),
    ...(typeof item.attribution === "string" ? { attribution: item.attribution } : {}),
    ...(typeof item["model-category"] === "string" ? { category: item["model-category"] } : {}),
  };
}

/**
 * Run one command. Returns { code, out } (out is the JSON to print). `fetch` and `baseUrl` are injectable for tests.
 */
export async function run(argv, { fetch: fetchImpl, baseUrl } = {}) {
  const { pos, flags, one } = parse(argv);
  const [cmd, arg] = pos;
  const catalog = new PublicCatalogService({ baseUrl: baseUrl ?? process.env.ICONMAP_CATALOG_API, ...(fetchImpl ? { fetch: fetchImpl } : {}) });

  if (cmd === "search") {
    if (!arg) return { code: 2, out: { error: `search needs a query\n${USAGE}` } };
    const limit = Number(one("limit") ?? 10);
    const res = await catalog.search({
      query: arg,
      limit,
      ...(flags.keyword ? { semantic: false } : {}),
      ...(flags.region ? { regions: flags.region } : {}),
      ...(flags.tag ? { tags: flags.tag } : {}),
    });
    // 3D tilesets are Icon Map for Fabric only; glTF models go to the 3D Models layer (the "model" command)
    const drawable = res.items.filter((h) => !h.kind || h.kind === "vector");
    const models = res.items.filter((h) => h.kind === "model");
    const skipped = res.items.length - drawable.length - models.length;
    const notes = [];
    if (res.semanticUnavailable) notes.push("Keyword-ranked: meaning-based ranking needs a signed-in Icon Map licence. If the hits look thin, try other words (place names, publisher, dataset name).");
    if (res.fellBackToKeyword) notes.push("Meaning-based ranking found nothing, so these are keyword matches.");
    if (skipped) notes.push(`${skipped} 3D tiles ${skipped === 1 ? "entry was" : "entries were"} left out: ${PRODUCT} does not draw 3D tiles.`);
    notes.push("Next: node catalog-layer.mjs config <id> [--bind <field>] for the layer you want.");
    if (models.length) notes.push("models: 3D models for the 3D Models layer. node catalog-layer.mjs model <id> gives the entry for the spec's \"modelSet\".");
    return {
      code: 0,
      out: { mode: res.mode, ...(res.rankedWindow ? {} : { totalCount: res.totalCount }), items: drawable.map(hitForPowerBi), ...(models.length ? { models: models.map(hitForModel) } : {}), notes },
    };
  }

  if (cmd === "config") {
    if (!arg) return { code: 2, out: { error: `config needs a catalogItemId (from search)\n${USAGE}` } };
    let layer;
    try {
      layer = await catalog.getLayer(arg);
    } catch (err) {
      if (err?.class === "not_found") return { code: 1, out: { error: `Catalog layer "${arg}" not found. Search again: node catalog-layer.mjs search "<words>".` } };
      throw err;
    }
    if (isModelItem(layer)) return { code: 1, out: { error: `"${arg}" is a 3D model, not a layer: node catalog-layer.mjs model ${arg} gives the entry for the 3D Models layer.` } };
    let result;
    try {
      result = powerBiCatalogLayerFromItem(layer, {
        catalogItemId: arg,
        styleName: one("style"),
        dataBindingField: one("bind"),
        dataBindingRefField: one("ref"),
        name: one("name"),
      });
    } catch (err) {
      if (err instanceof PowerBiCatalogUnsupported) return { code: 1, out: { error: err.message } };
      throw err;
    }
    const file = one("out");
    if (file) writeFileSync(file, `${JSON.stringify(result, null, 1)}\n`);
    return { code: 0, out: file ? { wrote: file, name: result.name, tier: result.tier, warnings: result.warnings, summary: result.summary } : result };
  }

  if (cmd === "model") {
    if (!arg) return { code: 2, out: { error: `model needs a catalogItemId (from search: "models")\n${USAGE}` } };
    let item;
    try {
      item = await catalog.getLayer(arg);
    } catch (err) {
      if (err?.class === "not_found") return { code: 1, out: { error: `Catalog entry "${arg}" not found. Search again: node catalog-layer.mjs search "<words>".` } };
      throw err;
    }
    const entry = isModelItem(item) ? modelEntryFromItem(item, { name: one("name") }) : null;
    if (!entry) return { code: 1, out: { error: `"${arg}" is not a 3D model${isModelItem(item) ? " with a .glb file" : ""}. For a layer use: node catalog-layer.mjs config ${arg}` } };
    const tier = entry.source.kind === "catalog" ? entry.source.accessType : "basic";
    const result = {
      modelEntry: entry,
      tier,
      ...(typeof item.license === "string" ? { license: item.license } : {}),
      summary: `${entry.name}: ${entry.source.kind === "builtin" ? `the built-in '${entry.source.builtinId}'` : `a ${tier} catalog model`}${entry.meta?.dimensions?.heightM ? `, ${entry.meta.dimensions.heightM} m tall` : ""}${entry.meta?.animated ? ", animated" : ""}.`,
      next: 'Add modelEntry to "modelSet": { "models": [...] } in the map spec, with "layers": { "models": {} }.',
    };
    const file = one("out");
    if (file) writeFileSync(file, `${JSON.stringify(result, null, 1)}\n`);
    return { code: 0, out: file ? { wrote: file, summary: result.summary } : result };
  }

  return { code: 2, out: { error: USAGE } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const { code, out } = await run(process.argv.slice(2));
    (code === 0 ? console.log : console.error)(JSON.stringify(out, null, 1));
    // exitCode, not exit(): exiting while fetch's sockets close crashes Node on Windows (libuv UV_HANDLE_CLOSING)
    process.exitCode = code;
  } catch (err) {
    console.error(JSON.stringify({ error: err?.message ?? String(err) }, null, 1));
    process.exitCode = 1;
  }
}
