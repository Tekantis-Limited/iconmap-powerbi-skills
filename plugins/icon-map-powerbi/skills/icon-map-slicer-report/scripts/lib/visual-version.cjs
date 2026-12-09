/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/*
 * visual-version.cjs - which release of the visual a report is written for, and what that release has.
 *
 * Customers get the visual from AppSource, and the skill's catalog is generated from the visual's newest code, which
 * is ahead of AppSource. So everything the skill writes is checked against a TARGET release:
 *
 *   1. --visual-version <version|live|preview> on the command line, or ICONMAP_VISUAL_VERSION
 *      ("preview" = everything in the catalog, for trying unreleased work with a privately imported visual);
 *   2. otherwise the release live on AppSource, read from the published platform file
 *      (ICONMAP_PLATFORM_URL, default https://www.icon-map.com/platform.json; cached for an hour; ICONMAP_OFFLINE=1
 *      skips it);
 *   3. otherwise `live` in references/generated/releases.json (the newest live release when the skill was built).
 *
 * references/generated/releases.json (scripts/gen-visual-releases.mjs) dates every role, property, value and
 * built-in model by the release it arrived in. Keys missing there are older than its baseline: always available.
 *
 * Shared, byte for byte, by both Power BI report skills (a test checks the copies match).
 */
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const DEFAULT_PLATFORM_URL = "https://www.icon-map.com/platform.json";
const CACHE_MS = 60 * 60 * 1000;

function compareVersions(a, b) {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

function loadReleases(skillDir) {
  return JSON.parse(fs.readFileSync(path.join(skillDir, "references", "generated", "releases.json"), "utf8"));
}

/** Which visual this skill is for, as the platform file names it. */
const platformKey = (releases) => (/slicer/i.test(releases.visual.guid) ? "slicer" : "pro");

/** The platform file's JSON, from the cache or the network (synchronously: the validator is a plain script). */
function readPlatform(env) {
  if (env.ICONMAP_OFFLINE === "1") return null;
  const url = env.ICONMAP_PLATFORM_URL || DEFAULT_PLATFORM_URL;
  const cache = path.join(os.tmpdir(), "iconmap-platform-" + crypto.createHash("sha256").update(url).digest("hex").slice(0, 16) + ".json");
  try {
    if (Date.now() - fs.statSync(cache).mtimeMs < CACHE_MS) return JSON.parse(fs.readFileSync(cache, "utf8"));
  } catch { /* no cache yet */ }
  try {
    const script = "fetch(process.argv[1],{signal:AbortSignal.timeout(4000)}).then(r=>r.ok?r.text():Promise.reject(r.status))" +
      ".then(t=>{JSON.parse(t);process.stdout.write(t)}).catch(()=>process.exitCode=1)";
    const text = execFileSync(process.execPath, ["-e", script, url], { encoding: "utf8", timeout: 6000, stdio: ["ignore", "pipe", "ignore"] });
    try { fs.writeFileSync(cache, text); } catch { /* read-only temp: fine */ }
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * The release to write for: { version, source, preview }.
 * source: "flag" | "env" | "platform" | "bundled". `preview` means every catalog key is allowed.
 */
function resolveTarget(releases, { argv = process.argv, env = process.env } = {}) {
  const i = argv.indexOf("--visual-version");
  const asked = i >= 0 ? argv[i + 1] : env.ICONMAP_VISUAL_VERSION;
  const source = i >= 0 ? "flag" : "env";
  if (asked && asked !== "live") {
    if (asked === "preview") return { version: "preview", source, preview: true };
    if (!/^\d+(\.\d+){1,3}$/.test(asked)) throw new Error(`--visual-version "${asked}": expected a version such as 1.1.0.12, "live" or "preview"`);
    return { version: asked, source, preview: false };
  }
  const platform = readPlatform(env);
  const live = platform && platform.visuals && platform.visuals[platformKey(releases)] && platform.visuals[platformKey(releases)].appsource;
  if (live && /^\d+(\.\d+){1,3}$/.test(live)) return { version: live, source: "platform", preview: false };
  return { version: releases.live, source: "bundled", preview: false };
}

/** The release a key arrived in: a version, "unreleased", or null (older than the baseline: always there). */
const sinceOf = (releases, key) => (releases.since && releases.since[key]) || null;

function allows(releases, target, key) {
  if (target.preview) return true;
  const since = sinceOf(releases, key);
  if (!since) return true;
  if (since === "unreleased") return false;
  return compareVersions(since, target.version) <= 0;
}

/**
 * A property's type in the target release: the catalog's, unless the property changed type after that release
 * (releases.json typeBefore), in which case the type the target release reads.
 */
function typeFor(releases, target, objProp, catalogType) {
  const before = releases.typeBefore && releases.typeBefore[objProp];
  if (!before || !target || target.preview) return catalogType;
  return compareVersions(target.version, before.until) <= 0 ? before.type : catalogType;
}

/**
 * A spec value in the form a property's type takes, where the two forms mean the same thing: a checkbox (bool) that
 * became a yes/no list takes true/false or yes/no either way.
 */
function coerceValue(type, enumValues, value) {
  const yesNo = Array.isArray(enumValues) && enumValues.includes("yes") && enumValues.includes("no");
  if (type === "bool" && (value === "yes" || value === "no")) return value === "yes";
  if (type === "enum" && yesNo && (value === true || value === false || value === "true" || value === "false"))
    return value === true || value === "true" ? "yes" : "no";
  return value;
}

/** Why a key is not available in the target release, in words a report author can act on. */
function gapMessage(releases, target, key, label) {
  const product = releases.visual.displayName;
  const since = sinceOf(releases, key);
  const what = label || key.replace(/^(prop|val|role|model):/, "");
  const newest = releases.releases[releases.releases.length - 1];
  const behind = compareVersions(target.version, newest) > 0
    ? ` This skill only knows releases up to ${newest}: update the Icon Map Power BI skills, it may be available now.` : "";
  const arrives = since === "unreleased" ? "is not in any released version yet" : `arrives in ${product} ${since}`;
  return `${what} ${arrives}, and reports are written for ${product} ${target.version} (${describeSource(target)}): ` +
    `leave it out, or write for a later version with --visual-version.${behind}`;
}

function describeSource(target) {
  return { flag: "--visual-version", env: "ICONMAP_VISUAL_VERSION", platform: "the version live on AppSource",
    bundled: "the live AppSource version when this skill was built" }[target.source] || target.source;
}

const stripQuotes = (v) => (typeof v !== "string" ? v : v.replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1"));

/**
 * Every role, property, value and built-in model a visual.json uses that the target release does not have:
 * [{ key, message }]. Values are checked only where the release map dates them (enumerations and code choices).
 */
function versionProblems(visual, releases, target) {
  if (target.preview) return [];
  const out = [], seen = new Set();
  const check = (key, label) => {
    if (seen.has(key)) return;
    seen.add(key);
    if (!allows(releases, target, key)) out.push({ key, message: gapMessage(releases, target, key, label) });
  };
  const v = visual.visual || visual;
  for (const role of Object.keys((v.query && v.query.queryState) || {})) check(`role:${role}`, `The "${role}" field well`);
  for (const [obj, entries] of Object.entries(v.objects || {})) {
    for (const entry of entries || []) {
      for (const [prop, val] of Object.entries((entry && entry.properties) || {})) {
        check(`prop:${obj}.${prop}`);
        const lit = val && val.expr && val.expr.Literal && val.expr.Literal.Value;
        if (typeof lit === "string") {
          const value = stripQuotes(lit);
          if (sinceOf(releases, `val:${obj}.${prop}=${value}`)) check(`val:${obj}.${prop}=${value}`, `${obj}.${prop} '${value}'`);
          if (obj === "modelConfiguration" && prop === "modelSet") {
            for (const id of builtinModelIds(value)) check(`model:${id}`, `The built-in 3D model '${id}'`);
          }
        }
      }
    }
  }
  return out;
}

/** Built-in model ids a saved model set (modelConfiguration.modelSet, as the model picker saves it) draws. */
function builtinModelIds(text) {
  let set;
  try { set = JSON.parse(text.replace(/''/g, "'")); } catch { return []; }
  return ((set && set.entries) || [])
    .filter((e) => e && e.source && e.source.kind === "builtin" && e.source.builtinId)
    .map((e) => String(e.source.builtinId));
}

module.exports = { compareVersions, loadReleases, resolveTarget, sinceOf, allows, gapMessage, versionProblems, typeFor, coerceValue,
  readPlatform, DEFAULT_PLATFORM_URL };
