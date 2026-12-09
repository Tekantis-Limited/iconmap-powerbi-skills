#!/usr/bin/env node
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/**
 * verify.mjs — the "does it work first time" loop for a PBIP built with the Icon Map Slicer.
 *
 *   node verify.mjs <dir-or-.pbip> [--no-desktop] [--screens <dir>] [--settle <ms>] [--visual-version <v>]
 *
 * 1. pre-flight: every iconMapSlicer visual.json through validate-visual.cjs (errors stop here)
 * 2. structure:  powerbi-report-author validate <Report dir> (Microsoft's PBIR validator; custom-visual warnings are expected)
 * 3. desktop:    powerbi-desktop open <pbip> -> status (pid) -> screenshot-all (one PNG per page)
 * 4. writes <dir>/_verify.json { preflight, structure, desktop:{pid,pages:[{id,displayName,png}]} } and prints a summary.
 * Then LOOK at every PNG (Read tool) against references/verification.md before calling the report done.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2); const target = args.find((a, i) => !a.startsWith("--") && !["--settle", "--screens", "--visual-version"].includes(args[i - 1]));
if (!target) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]); process.exit(2); }
const noDesktop = args.includes("--no-desktop");
const settle = args.includes("--settle") ? args[args.indexOf("--settle") + 1] : "4000";
const versionArgs = args.includes("--visual-version") ? ["--visual-version", args[args.indexOf("--visual-version") + 1]] : [];
const dir = target.endsWith(".pbip") ? path.dirname(path.resolve(target)) : path.resolve(target);
const pbip = target.endsWith(".pbip") ? path.resolve(target) : fs.readdirSync(dir).filter(f => f.endsWith(".pbip")).map(f => path.join(dir, f))[0];
if (!pbip) { console.error(`no .pbip in ${dir}`); process.exit(2); }
const reportDir = path.join(dir, path.basename(pbip, ".pbip") + ".Report");
const screens = args.includes("--screens") ? path.resolve(args[args.indexOf("--screens") + 1]) : path.join(dir, "_screens");
const result = { pbip, reportDir, preflight: [], structure: null, desktop: null };
const GUID = "iconMapSlicer99906171E08E452C9C884530F82BBB86";
const q = (x) => /[\s"]/.test(x) ? `"${String(x).replace(/"/g, '\\"')}"` : String(x);
const run = (cmd, a, opts = {}) => spawnSync(cmd, process.platform === "win32" ? a.map(q) : a, { encoding: "utf8", shell: process.platform === "win32", windowsVerbatimArguments: true, maxBuffer: 64 * 1024 * 1024, ...opts });

// 1. pre-flight
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name === "visual.json" ? [path.join(d, e.name)] : []);
let preErrors = 0;
for (const vj of walk(path.join(reportDir, "definition/pages"))) {
  const v = JSON.parse(fs.readFileSync(vj, "utf8"));
  if (v.visual?.visualType !== GUID) continue;
  const r = run("node", [path.join(HERE, "validate-visual.cjs"), vj, "--json", ...versionArgs]);
  let parsed; try { parsed = JSON.parse(r.stdout); } catch { parsed = { ok: false, errors: [{ msg: r.stdout || r.stderr }] }; }
  const page = path.basename(path.dirname(path.dirname(path.dirname(vj))));
  result.preflight.push({ page, visual: path.basename(path.dirname(vj)), ok: parsed.ok, errors: parsed.errors ?? [], warnings: parsed.warnings ?? [] });
  if (!parsed.ok) preErrors++;
}
console.log(`pre-flight: ${result.preflight.length} Icon Map Slicer visual(s), ${preErrors} with errors, ${result.preflight.reduce((a, p) => a + p.warnings.length, 0)} warnings`);
for (const p of result.preflight) for (const e of p.errors) console.log(`  ERROR ${p.page}/${p.visual}: ${e.msg ?? JSON.stringify(e)}`);
for (const p of result.preflight) for (const w of p.warnings) console.log(`  warn  ${p.page}/${p.visual}: ${(w.msg ?? JSON.stringify(w)).slice(0, 160)}`);

// 2. structure
const sv = run("powerbi-report-author", ["validate", reportDir, "--format", "json"]);
try { result.structure = JSON.parse(sv.stdout); } catch { result.structure = { raw: (sv.stdout || sv.stderr).slice(0, 4000) }; }
const dd = result.structure?.data?.diagnostics ?? {};
const diags = Array.isArray(dd) ? dd : Object.entries(dd).flatMap(([code, g]) => (g.items ?? []).map(it => ({ code, severity: g.severity, ...it })));
const errs = diags.filter(d => /error/i.test(d.severity ?? ""));
const unknownVisual = diags.filter(d => /VISUAL_TYPE_UNKNOWN|THEME_VISUAL_UNKNOWN/.test(d.code ?? ""));
console.log(`structure: ${result.structure?.data?.result ?? "?"} — ${diags.length} diagnostic(s), ${errs.length} error(s), ${unknownVisual.length} unknown-custom-visual notice(s) (expected: Microsoft's catalog does not know the slicer)`);
for (const d of errs.slice(0, 30)) console.log(`  ERROR ${d.code}: ${(d.message ?? "").replace(/: C:\.*$/, "")}  [${path.relative(reportDir, d.file ?? "")}]`);
for (const d of diags.filter(d => !/error/i.test(d.severity ?? "") && !unknownVisual.includes(d)).slice(0, 20)) console.log(`  warn  ${d.code}: ${(d.message ?? "").slice(0, 160)}`);
if (!diags.length && result.structure?.raw) console.log(result.structure.raw.slice(0, 1500));

// 3. desktop
if (!noDesktop && preErrors === 0 && errs.length === 0) {
  console.log(`desktop: opening ${pbip} (Desktop needs Options > Preview > "external tool access" enabled)`);
  const op = run("powerbi-desktop", ["open", pbip, "--timeout", "180"]); if (op.status !== 0) console.log((op.stdout || op.stderr).slice(0, 800));
  const st = run("powerbi-desktop", ["status"]); let status = {}; try { status = JSON.parse(st.stdout); } catch { }
  const inst = (status.instances ?? []).find(i => (i.currentFilePath ?? "").toLowerCase() === pbip.toLowerCase()) ?? (status.instances ?? [])[0];
  if (!inst) { console.log("desktop: no bridge instance found — is Desktop open with the file and the preview feature on?"); result.desktop = { error: "no-bridge", status }; }
  else {
    fs.mkdirSync(screens, { recursive: true });
    const sc = run("powerbi-desktop", ["screenshot-all", "--pid", String(inst.pid), "--output-dir", screens, "--settle", String(settle), "--wait-seconds", "180"]);
    console.log((sc.stdout || sc.stderr).slice(0, 1500));
    const pages = JSON.parse(fs.readFileSync(path.join(reportDir, "definition/pages/pages.json"), "utf8")).pageOrder.map(id => ({ id, displayName: JSON.parse(fs.readFileSync(path.join(reportDir, "definition/pages", id, "page.json"), "utf8")).displayName, png: fs.readdirSync(screens).filter(f => f.includes(id)).map(f => path.join(screens, f))[0] ?? null }));
    result.desktop = { pid: inst.pid, bridge: inst.bridgeStatus ?? inst.status, pages };
    console.log(`desktop: pid ${inst.pid}; ${pages.filter(p => p.png).length}/${pages.length} page screenshots in ${screens}`);
    for (const p of pages) console.log(`  ${p.png ? "png " : "MISS"} ${p.id} ${p.displayName}`);
  }
} else if (!noDesktop) console.log("desktop: skipped because pre-flight or structure validation reported errors");
fs.writeFileSync(path.join(dir, "_verify.json"), JSON.stringify(result, null, 1));
process.exitCode = preErrors || errs.length ? 1 : 0;
