#!/usr/bin/env tsx
/*!
 * Copyright (c) 2026 Tekantis Limited. All rights reserved.
 * Licensed under the Icon Map for Power BI Plugin Licence: see LICENSE.md at the root of this repository.
 */
/*
 * Pre-process GeoJSON/KML/TopoJSON/Shapefile files into the persisted payload
 * format expected by Icon Map Slicer's file-source GeoJSON layers.
 *
 * This mirrors the visual's own GeoJSON loader:
 * - convert supported inputs to GeoJSON
 * - filter null geometries
 * - simplify with simplify-geojson
 * - round coordinate precision
 * - collect property keys
 * - pako.deflate(JSON.stringify(geoJSON)) then base64 encode
 *
 * Run from the repository root, for example:
 *   npx -y -p tsx -p @xmldom/xmldom tsx scripts/process-geojson-file.ts --input ./boundaries.geojson --layer-kind data --slot 1
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import JSZip from "jszip";
import * as pako from "pako";
import { kml } from "@tmcw/togeojson";
import * as shapefile from "shapefile";
import * as topojson from "topojson-client";
import proj4 from "proj4";

type FeatureCollection = {
  type: "FeatureCollection";
  features: Array<{ type?: string; geometry?: any; properties?: Record<string, any> }>;
  [key: string]: any;
};

type Args = {
  input: string;
  layerKind: "data" | "overlay";
  slot: number;
  simplification: number;
  precision: number;
  output?: string;
  pretty: boolean;
};

function usage(): never {
  console.error(`Usage:
  npx -y -p tsx -p @xmldom/xmldom tsx scripts/process-geojson-file.ts --input <file> [options]

Options:
  --layer-kind data|overlay   Property naming to emit. Default: data
  --slot 1..5                 File slot/layer number. Default: 1
  --simplification <number>   Douglas-Peucker tolerance. Default: 0.0001
  --precision <integer>       Coordinate decimal places. Default: 5
  --output <file>             Write result JSON to this path instead of stdout
  --compact                   Emit compact JSON

Supported inputs:
  .geojson, .json, .kml, .topojson, .zip containing .shp + .dbf (+ optional .prj)
`);
  process.exit(1);
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    input: "",
    layerKind: "data",
    slot: 1,
    simplification: 0.0001,
    precision: 5,
    pretty: true,
  };

  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const value = argv[i + 1];
    switch (key) {
      case "--input":
        args.input = value;
        i++;
        break;
      case "--layer-kind":
        if (value !== "data" && value !== "overlay") usage();
        args.layerKind = value;
        i++;
        break;
      case "--slot":
        args.slot = Number(value);
        i++;
        break;
      case "--simplification":
        args.simplification = Number(value);
        i++;
        break;
      case "--precision":
        args.precision = Number(value);
        i++;
        break;
      case "--output":
        args.output = value;
        i++;
        break;
      case "--compact":
        args.pretty = false;
        break;
      case "--help":
      case "-h":
        usage();
        break;
      default:
        console.error(`Unknown argument: ${key}`);
        usage();
    }
  }

  if (!args.input || !Number.isFinite(args.slot) || args.slot < 1 || args.slot > 5) usage();
  if (!Number.isFinite(args.simplification) || !Number.isFinite(args.precision)) usage();
  return args;
}

async function parseKml(text: string): Promise<FeatureCollection> {
  let DOMParserCtor = (globalThis as any).DOMParser;
  if (!DOMParserCtor) {
    try {
      const importRuntime = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<{ DOMParser: any }>;
      const xmldom = await importRuntime("@xmldom/xmldom");
      DOMParserCtor = xmldom.DOMParser;
    } catch {
      throw new Error("KML input requires a DOMParser. Run with: npx -y -p tsx -p @xmldom/xmldom tsx ...");
    }
  }
  const dom = new DOMParserCtor().parseFromString(text, "text/xml");
  return kml(dom) as FeatureCollection;
}

function parseJsonLike(text: string): FeatureCollection {
  const parsed = JSON.parse(text);
  if (parsed?.type === "Topology") {
    const objectName = Object.keys(parsed.objects || {})[0];
    if (!objectName) throw new Error("TopoJSON contains no objects.");
    return topojson.feature(parsed, parsed.objects[objectName]) as FeatureCollection;
  }
  return parsed as FeatureCollection;
}

async function parseShapefileZip(inputPath: string): Promise<FeatureCollection> {
  const zip = await JSZip.loadAsync(fs.readFileSync(inputPath) as any);
  const names = Object.keys(zip.files);
  const shpName = names.find((name) => name.toLowerCase().endsWith(".shp"));
  const dbfName = names.find((name) => name.toLowerCase().endsWith(".dbf"));
  const prjName = names.find((name) => name.toLowerCase().endsWith(".prj"));

  if (!shpName || !dbfName) {
    throw new Error("ZIP input must contain .shp and .dbf files. A .prj file is recommended for reprojection to WGS84.");
  }

  const shpBuffer = await zip.files[shpName].async("uint8array");
  const dbfBuffer = await zip.files[dbfName].async("uint8array");
  const geoJSON = await shapefile.read(shpBuffer as any, dbfBuffer as any) as FeatureCollection;

  if (prjName) {
    const prj = await zip.files[prjName].async("text");
    transformCoordinates(geoJSON, (x, y) => {
      const converted = proj4.transform(proj4.Proj(prj), proj4.Proj("WGS84"), { x, y }, false);
      if (!converted) throw new Error("Failed to reproject shapefile coordinate.");
      return [converted.x, converted.y];
    });
  }

  return geoJSON;
}

async function loadGeoJson(inputPath: string): Promise<FeatureCollection> {
  const ext = path.extname(inputPath).toLowerCase();
  if (ext === ".zip") return parseShapefileZip(inputPath);

  const text = fs.readFileSync(inputPath, "utf8");
  if (ext === ".kml" || text.substring(0, 100).toLowerCase().includes("<kml")) {
    return parseKml(text);
  }
  return parseJsonLike(text);
}

function filterNullGeometries(geoJSON: FeatureCollection): FeatureCollection {
  if (Array.isArray(geoJSON.features)) {
    geoJSON.features = geoJSON.features.filter((feature) => feature.geometry != null);
  }
  return geoJSON;
}

function transformCoordinates(value: any, transform: (x: number, y: number) => [number, number]): void {
  if (!Array.isArray(value)) return;
  if (typeof value[0] === "number" && typeof value[1] === "number") {
    const [x, y] = transform(value[0], value[1]);
    value[0] = x;
    value[1] = y;
    return;
  }
  for (const item of value) transformCoordinates(item, transform);
}

function roundCoordinates(value: any, precision: number): void {
  if (!Array.isArray(value)) return;
  if (typeof value[0] === "number" && typeof value[1] === "number") {
    value[0] = Number(value[0].toFixed(precision));
    value[1] = Number(value[1].toFixed(precision));
    return;
  }
  for (const item of value) roundCoordinates(item, precision);
}

function applyCoordinatePrecision(geoJSON: FeatureCollection, precision: number): FeatureCollection {
  for (const feature of geoJSON.features || []) {
    roundCoordinates(feature.geometry?.coordinates, precision);
  }
  return geoJSON;
}

function collectPropertyKeys(geoJSON: FeatureCollection): string[] {
  const keys = new Set<string>();
  for (const feature of geoJSON.features || []) {
    for (const key of Object.keys(feature.properties || {})) {
      keys.add(key);
    }
  }
  return Array.from(keys);
}

function encodeForPowerBI(geoJSON: FeatureCollection): string {
  const outputText = JSON.stringify(geoJSON);
  const compressed = pako.deflate(outputText) as Uint8Array;
  return Buffer.from(compressed).toString("base64");
}

function propertiesFor(args: Args, encoded: string, keys: string[], filename: string) {
  const keysText = JSON.stringify(keys);

  if (args.layerKind === "data") {
    return {
      objectName: "geoJSONFileDataLayers",
      properties: {
        [`geoJSONFileUpload${args.slot}`]: false,
        [`geoJSONFileStore${args.slot}`]: encoded,
        [`geoJSONFileKeys${args.slot}`]: keysText,
        [`geoJSONFilename${args.slot}`]: filename,
      },
      companionSettings: {
        objectName: "geoJsonConfiguration",
        properties: {
          geoJSONFileSource: "file",
          geoJSONFileSimplification: args.simplification,
          geoJSONFilePrecision: args.precision,
        },
      },
    };
  }

  const suffix = args.slot === 1 ? "" : String(args.slot);
  return {
    objectName: "geoJSONFileOverlay",
    properties: {
      [`geoJSONFileUpload${suffix}`]: false,
      [`geoJSONFileStore${suffix}`]: encoded,
      [`geoJSONFileKeys${args.slot}`]: keysText,
      [`geoJSONFilename${suffix}`]: filename,
    },
    companionSettings: {
      objectName: "overlays",
      properties: {
        geoJSONFile: true,
        geoJSONFileSource: "file",
          geoJSONFileSimplification: args.simplification,
          geoJSONFilePrecision: args.precision,
      },
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const inputPath = path.resolve(args.input);
  const simplifyModule = await import("simplify-geojson");
  const simplify = simplifyModule.default || simplifyModule;

  let geoJSON = await loadGeoJson(inputPath);
  geoJSON = filterNullGeometries(geoJSON);
  geoJSON = simplify(geoJSON, args.simplification, true) as FeatureCollection;
  geoJSON = applyCoordinatePrecision(geoJSON, args.precision);

  const keys = collectPropertyKeys(geoJSON);
  const encoded = encodeForPowerBI(geoJSON);
  const result = {
    input: inputPath,
    layerKind: args.layerKind,
    slot: args.slot,
    featureCount: geoJSON.features?.length ?? 0,
    propertyKeys: keys,
    persisted: propertiesFor(args, encoded, keys, path.basename(inputPath)),
  };

  const text = JSON.stringify(result, null, args.pretty ? 2 : 0);
  if (args.output) {
    fs.writeFileSync(args.output, `${text}\n`, "utf8");
  } else {
    console.log(text);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
